import { db } from "@/lib/db";
import { decryptSecret } from "@/lib/secrets";

const AI_KEY = "platform.ai";
const ANTHROPIC_VERSION = "2023-06-01";
const DEFAULT_MAX_TOKENS = 16_000;
const MODELS_CACHE_MS = 60 * 60 * 1000;

export const REQUEST_TIMEOUT_MS = 120_000;

export type AiConfig = { provider: string; model: string; apiKey: string };

export type ProviderAttachment = {
    bytes: Uint8Array;
    mimeType: string;
    fileName: string;
};

export type ProviderImage = { bytes: Uint8Array; mimeType: string };

export type ProviderCall =
    | {
          ok: true;
          text: string;
          tokensUsed: number | null;
          /** Pictures the model returned, when `imageOutput` was asked for. */
          images?: ProviderImage[];
          /** True only when the request that answered actually carried a search tool. */
          webSearchUsed?: boolean;
          /** Set when search was asked for but the provider could not run it. */
          notice?: string;
      }
    | { ok: false; error: string };

export const WEB_SEARCH_FALLBACK_NOTICE =
    "Web search was not available for this model, so the questions came from its own knowledge.";

export type PdfEngine = "native" | "ocr";

export type ProviderRequest = {
    prompt: string;
    /** Overrides the configured model for this one call. */
    model?: string;
    attachment?: ProviderAttachment;
    /** One image per page, in page order. Takes precedence over `attachment`. */
    attachments?: ProviderAttachment[];
    maxTokens?: number;
    /** Today's `response_format: { type: "json_object" }`. */
    jsonMode?: boolean;
    /**
     * Books pin the parser: a model that cannot read the pages themselves would
     * otherwise come back as flat OCR text with bold and headings gone.
     */
    pdfEngine?: PdfEngine;
    /** Anthropic and OpenRouter can ground the answer in live web results. */
    webSearch?: boolean;
    /** Asks an image-capable OpenRouter model to return a picture too. */
    imageOutput?: boolean;
};

/** Chat replies arrive as a string, or as parts when the model can emit images. */
function readChatText(content: unknown): string {
    if (typeof content === "string") return content;
    if (!Array.isArray(content)) return "";
    return content
        .map((part) => {
            if (typeof part === "string") return part;
            if (part && typeof part === "object") {
                const text = (part as Record<string, unknown>).text;
                if (typeof text === "string") return text;
            }
            return "";
        })
        .join("");
}

const DATA_URL = /^data:([^;,]+)((?:;[^,]*)?),([\s\S]*)$/;

function imageBytes(mimeType: string, base64Payload: string): ProviderImage | null {
    const type = mimeType.trim().toLowerCase();
    if (!type.startsWith("image/")) return null;
    const bytes = new Uint8Array(Buffer.from(base64Payload, "base64"));
    return bytes.length ? { bytes, mimeType: type } : null;
}

function readImageValue(value: unknown): ProviderImage | null {
    if (typeof value === "string") {
        const match = DATA_URL.exec(value);
        return match ? imageBytes(match[1], match[3]) : null;
    }
    if (!value || typeof value !== "object") return null;

    const record = value as Record<string, unknown>;
    if (typeof record.b64_json === "string") {
        const type =
            typeof record.mime_type === "string"
                ? record.mime_type
                : typeof record.media_type === "string"
                  ? record.media_type
                  : "image/png";
        return imageBytes(type, record.b64_json);
    }

    const nested = record.image_url;
    const url =
        typeof nested === "string"
            ? nested
            : nested && typeof nested === "object"
              ? (nested as Record<string, unknown>).url
              : (record.url ?? nested);
    return typeof url === "string" ? readImageValue(url) : null;
}

/** Reads `message.images`, OpenRouter's shape for a model that draws a reply. */
function readChatImages(value: unknown): ProviderImage[] {
    if (!Array.isArray(value)) return [];
    const images: ProviderImage[] = [];
    for (const raw of value) {
        const image = readImageValue(raw);
        if (image) images.push(image);
        if (images.length >= 4) break;
    }
    return images;
}

export async function loadAiConfig(): Promise<
    { ok: true; config: AiConfig } | { ok: false; error: string }
> {
    const row = await db.platformSetting.findUnique({ where: { key: AI_KEY } });
    const value = (row?.value ?? {}) as {
        provider?: string;
        model?: string;
        apiKeyEnc?: string;
    };

    if (!value.apiKeyEnc) {
        return {
            ok: false,
            error: "Add an AI provider API key in Settings before extracting questions.",
        };
    }

    const provider = value.provider ?? "anthropic";
    const model = value.model ?? "claude-sonnet-5-5";

    if (provider === "google") {
        return {
            ok: false,
            error: "Google models are not supported directly yet. Use OpenRouter with a Gemini model, or choose Anthropic, OpenAI or DeepSeek in Settings.",
        };
    }

    try {
        return {
            ok: true,
            config: { provider, model, apiKey: decryptSecret(value.apiKeyEnc) },
        };
    } catch {
        return {
            ok: false,
            error: "The saved AI key could not be read. Enter it again in Settings.",
        };
    }
}

export async function callProvider(
    config: AiConfig,
    request: ProviderRequest,
): Promise<ProviderCall> {
    const maxTokens = request.maxTokens ?? DEFAULT_MAX_TOKENS;

    switch (config.provider) {
        case "openai":
            return callOpenAi(config, request, maxTokens);
        case "openrouter":
            return callOpenRouter(config, request, maxTokens);
        case "deepseek":
            return callDeepSeek(config, request, maxTokens);
        default:
            return callAnthropic(config, request, maxTokens);
    }
}

/** Keeps a transport failure readable without leaking provider internals. */
export function describeTransportError(error: unknown) {
    return error instanceof Error && error.name === "TimeoutError"
        ? "The AI provider did not answer in time. Try a smaller file."
        : "The AI provider could not be reached. Check the connection and try again.";
}

/* ------------------------------------------------------------------ */
/* Image capability                                                    */
/* ------------------------------------------------------------------ */

export type ImageCapability = "image" | "none";

type ModelListing = {
    data?: {
        id?: string;
        architecture?: { input_modalities?: string[] };
    }[];
};

let modelsCache: { at: number; models: Map<string, boolean> } | null = null;

/** Model id → whether it accepts image input. */
async function openRouterModels(): Promise<Map<string, boolean> | null> {
    if (modelsCache && Date.now() - modelsCache.at < MODELS_CACHE_MS) {
        return modelsCache.models;
    }

    try {
        const response = await fetch("https://openrouter.ai/api/v1/models", {
            signal: AbortSignal.timeout(15_000),
        });
        if (!response.ok) return modelsCache?.models ?? null;

        const body = (await response.json()) as ModelListing;
        const models = new Map<string, boolean>();
        for (const entry of body.data ?? []) {
            if (!entry.id) continue;
            models.set(
                entry.id,
                (entry.architecture?.input_modalities ?? []).includes("image"),
            );
        }
        modelsCache = { at: Date.now(), models };
        return models;
    } catch {
        return modelsCache?.models ?? null;
    }
}

/**
 * Whether the configured model reads page images. Every provider the app calls
 * accepts image parts; OpenRouter is the one where a text-only model can refuse
 * them, so its model listing is the only source worth asking.
 */
export async function imageCapability(
    config: AiConfig,
): Promise<ImageCapability> {
    if (config.provider !== "openrouter") return "image";

    const models = await openRouterModels();
    const acceptsImages = models?.get(config.model);
    if (acceptsImages === undefined) return "image";
    return acceptsImages ? "image" : "none";
}

/* ------------------------------------------------------------------ */
/* Web search capability                                               */
/* ------------------------------------------------------------------ */

export type WebCapability = { supported: boolean; reason?: string };

/**
 * Anthropic and OpenRouter both search on the server. OpenAI's chat endpoint
 * and DeepSeek expose no search tool, so the request is never sent there.
 */
export function webCapability(config: AiConfig): WebCapability {
    if (config.provider === "anthropic" || config.provider === "openrouter") {
        return { supported: true };
    }
    if (config.provider === "openai") {
        return {
            supported: false,
            reason: "OpenAI web search needs a different API, so the questions come from the model's own knowledge.",
        };
    }
    if (config.provider === "deepseek") {
        return {
            supported: false,
            reason: "DeepSeek has no web search, so the questions come from the model's own knowledge.",
        };
    }
    return {
        supported: false,
        reason: "This provider cannot search the web, so the questions come from the model's own knowledge.",
    };
}

/* ------------------------------------------------------------------ */
/* Providers                                                           */
/* ------------------------------------------------------------------ */

function base64(bytes: Uint8Array) {
    return Buffer.isBuffer(bytes)
        ? bytes.toString("base64")
        : Buffer.from(bytes).toString("base64");
}

function requestAttachments(request: ProviderRequest): ProviderAttachment[] {
    if (request.attachments?.length) return request.attachments;
    return request.attachment ? [request.attachment] : [];
}

async function callAnthropic(
    config: AiConfig,
    request: ProviderRequest,
    maxTokens: number,
): Promise<ProviderCall> {
    const content: unknown[] = [];

    for (const attachment of requestAttachments(request)) {
        const data = base64(attachment.bytes);
        content.push(
            attachment.mimeType === "application/pdf"
                ? {
                      type: "document",
                      source: {
                          type: "base64",
                          media_type: "application/pdf",
                          data,
                      },
                  }
                : {
                      type: "image",
                      source: {
                          type: "base64",
                          media_type: attachment.mimeType,
                          data,
                      },
                  },
        );
    }
    content.push({ type: "text", text: request.prompt });

    return sendAnthropicAttempts(config, request, maxTokens, content);
}

/** Newer models name the server tool differently; older ones keep the first form. */
const ANTHROPIC_SEARCH_TOOLS = ["web_search_20260209", "web_search_20250305"];

type AnthropicReply =
    | { kind: "text"; text: string; tokensUsed: number | null }
    | { kind: "error"; error: string }
    | { kind: "paused" };

/**
 * Tries each search tool in turn, then a plain call, so an older model still
 * answers instead of failing the whole generation.
 */
async function sendAnthropicAttempts(
    config: AiConfig,
    request: ProviderRequest,
    maxTokens: number,
    content: unknown[],
): Promise<ProviderCall> {
    const attempts: (string | null)[] = request.webSearch
        ? [...ANTHROPIC_SEARCH_TOOLS, null]
        : [null];

    for (let index = 0; index < attempts.length; index += 1) {
        const tool = attempts[index];
        const response = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "x-api-key": config.apiKey,
                "anthropic-version": ANTHROPIC_VERSION,
            },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            body: JSON.stringify({
                model: request.model ?? config.model,
                max_tokens: maxTokens,
                stream: true,
                messages: [{ role: "user", content }],
                ...(tool
                    ? { tools: [{ type: tool, name: "web_search", max_uses: 4 }] }
                    : {}),
            }),
        });

        if (!response.ok || !response.body) {
            // A model that does not know this tool version answers 400; try the next form.
            if (response.status === 400 && index < attempts.length - 1) {
                await response.body?.cancel();
                continue;
            }
            return { ok: false, error: await describeFailure(response) };
        }

        const reply = await readAnthropicStream(response);
        if (reply.kind === "error") return { ok: false, error: reply.error };
        if (reply.kind === "paused") {
            // The server wants another round trip to finish its search. Fall back
            // to a plain call rather than looping on a long search.
            const plain = attempts.indexOf(null);
            if (plain > index) {
                index = plain - 1;
                continue;
            }
            return {
                ok: false,
                error: "The web search took too long. Try again, or turn web search off.",
            };
        }

        const call: ProviderCall = {
            ok: true,
            text: reply.text,
            tokensUsed: reply.tokensUsed,
            webSearchUsed: Boolean(tool),
        };
        if (request.webSearch && !tool) call.notice = WEB_SEARCH_FALLBACK_NOTICE;
        return call;
    }

    return { ok: false, error: "The AI provider returned an error." };
}

async function readAnthropicStream(response: Response): Promise<AnthropicReply> {
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let text = "";
    let stopReason: string | null = null;
    let outputTokens: number | null = null;

    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (!payload) continue;

            let event: {
                type?: string;
                delta?: {
                    type?: string;
                    text?: string;
                    stop_reason?: string | null;
                };
                usage?: { output_tokens?: number };
                error?: { message?: string };
            };
            try {
                event = JSON.parse(payload);
            } catch {
                continue;
            }

            if (
                event.type === "content_block_delta" &&
                event.delta?.type === "text_delta"
            ) {
                text += event.delta.text ?? "";
            } else if (event.type === "message_delta") {
                stopReason = event.delta?.stop_reason ?? stopReason;
                outputTokens = event.usage?.output_tokens ?? outputTokens;
            } else if (event.type === "error") {
                return {
                    kind: "error",
                    error: event.error?.message
                        ? `The AI provider returned an error: ${event.error.message}`
                        : "The AI provider returned an error.",
                };
            }
        }
    }

    if (stopReason === "pause_turn") {
        return { kind: "paused" };
    }
    if (stopReason === "refusal") {
        return {
            kind: "error",
            error: "The AI provider refused to read this file.",
        };
    }
    if (stopReason === "max_tokens") {
        return {
            kind: "error",
            error: "The file holds more questions than one pass can return. Split the paper and try again.",
        };
    }
    if (!text.trim()) {
        return { kind: "error", error: "The AI provider returned an empty reply." };
    }

    return { kind: "text", text, tokensUsed: outputTokens };
}

async function callOpenAi(
    config: AiConfig,
    request: ProviderRequest,
    maxTokens: number,
): Promise<ProviderCall> {
    if (
        requestAttachments(request).some(
            (attachment) => attachment.mimeType === "application/pdf",
        )
    ) {
        return {
            ok: false,
            error: "OpenAI reads page images only, not PDFs. Choose another provider in Settings.",
        };
    }

    return callChatCompletions(
        "https://api.openai.com/v1/chat/completions",
        config,
        request,
        // Newer OpenAI models want `max_completion_tokens`; leave it out unless asked.
        { maxTokens: request.maxTokens },
    );
}

async function callOpenRouter(
    config: AiConfig,
    request: ProviderRequest,
    maxTokens: number,
): Promise<ProviderCall> {
    return callChatCompletions(
        "https://openrouter.ai/api/v1/chat/completions",
        config,
        request,
        {
            maxTokens,
            // Shown on the OpenRouter dashboard and app rankings. Both are optional.
            headers: {
                "HTTP-Referer": appOrigin(),
                "X-Title": "Question Paper",
            },
            imageDetail: "high",
            pdfFile: true,
            pdfEngine: request.pdfEngine,
            webSearch: request.webSearch,
        },
    );
}

function appOrigin() {
    const configured = process.env.APP_URL?.trim();
    return configured ? configured.replace(/\/$/, "") : "http://localhost:3000";
}

async function callDeepSeek(
    config: AiConfig,
    request: ProviderRequest,
    maxTokens: number,
): Promise<ProviderCall> {
    if (
        requestAttachments(request).some(
            (attachment) => attachment.mimeType === "application/pdf",
        )
    ) {
        return {
            ok: false,
            error: "DeepSeek reads page images only, not PDFs. Choose another provider in Settings.",
        };
    }

    return callChatCompletions(
        "https://api.deepseek.com/chat/completions",
        config,
        request,
        {
            maxTokens,
            imageDetail: "high",
            // Thinking would spend the token budget before the JSON answer is written.
            extra: { thinking: { type: "disabled" } },
        },
    );
}

type ChatOptions = {
    maxTokens?: number;
    imageDetail?: string;
    extra?: Record<string, unknown>;
    headers?: Record<string, string>;
    pdfFile?: boolean;
    pdfEngine?: PdfEngine;
    /** OpenRouter's `web` plugin; the only OpenRouter-specific caller sets it. */
    webSearch?: boolean;
};

async function callChatCompletions(
    url: string,
    config: AiConfig,
    request: ProviderRequest,
    options: ChatOptions,
): Promise<ProviderCall> {
    // `response_format` and image output cannot be asked for together.
    const jsonMode = (request.jsonMode ?? true) && !request.imageOutput;
    const wantsWeb = options.webSearch === true;
    let webSearchUsed = wantsWeb;

    let response = await sendChat(
        url,
        config,
        options,
        chatBody(config, request, options, jsonMode, wantsWeb),
    );
    if (!response.ok && response.status === 400 && (jsonMode || wantsWeb)) {
        // Some models reject `response_format` or plugins; `readJson` tolerates
        // prose and fences, and an unsearched answer is better than no answer.
        await response.body?.cancel();
        webSearchUsed = false;
        response = await sendChat(
            url,
            config,
            options,
            chatBody(config, request, options, false, false),
        );
    }
    if (!response.ok) {
        return { ok: false, error: await describeFailure(response) };
    }

    const payload = (await response.json()) as {
        choices?: {
            message?: { content?: unknown; images?: unknown };
            finish_reason?: string;
        }[];
        usage?: { total_tokens?: number };
    };

    const choice = payload.choices?.[0];
    const text = readChatText(choice?.message?.content);
    const images = request.imageOutput
        ? readChatImages(choice?.message?.images)
        : [];

    if (choice?.finish_reason === "content_filter") {
        return {
            ok: false,
            error: "The AI provider refused to read this file.",
        };
    }
    if (choice?.finish_reason === "length") {
        return {
            ok: false,
            error: "The file holds more questions than one pass can return. Split the paper and try again.",
        };
    }
    if (!text.trim() && !images.length) {
        return { ok: false, error: "The AI provider returned an empty reply." };
    }

    return {
        ok: true,
        text,
        tokensUsed: payload.usage?.total_tokens ?? null,
        ...(images.length ? { images } : {}),
        webSearchUsed,
        ...(wantsWeb && !webSearchUsed
            ? { notice: WEB_SEARCH_FALLBACK_NOTICE }
            : {}),
    };
}

function sendChat(
    url: string,
    config: AiConfig,
    options: ChatOptions,
    body: Record<string, unknown>,
) {
    return fetch(url, {
        method: "POST",
        headers: {
            "content-type": "application/json",
            authorization: `Bearer ${config.apiKey}`,
            ...options.headers,
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        body: JSON.stringify(body),
    });
}

function chatBody(
    config: AiConfig,
    request: ProviderRequest,
    options: ChatOptions,
    jsonMode: boolean,
    web: boolean,
): Record<string, unknown> {
    const content: unknown[] = [{ type: "text", text: request.prompt }];

    for (const attachment of requestAttachments(request)) {
        const dataUrl = `data:${attachment.mimeType};base64,${base64(attachment.bytes)}`;
        const isPdf = attachment.mimeType === "application/pdf" && options.pdfFile;

        content.push(
            isPdf
                ? {
                      type: "file",
                      file: {
                          filename: attachment.fileName
                              .toLowerCase()
                              .endsWith(".pdf")
                              ? attachment.fileName
                              : "paper.pdf",
                          file_data: dataUrl,
                      },
                  }
                : {
                      type: "image_url",
                      image_url: {
                          url: dataUrl,
                          ...(options.imageDetail
                              ? { detail: options.imageDetail }
                              : {}),
                      },
                  },
        );
    }

    const plugins = [
        ...(options.pdfEngine
            ? [{ id: "file-parser", pdf: { engine: options.pdfEngine } }]
            : []),
        ...(web ? [{ id: "web", max_results: 5 }] : []),
    ];

    return {
        model: request.model ?? config.model,
        ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
        ...(request.imageOutput ? { modalities: ["image", "text"] } : {}),
        messages: [{ role: "user", content }],
        ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
        ...(plugins.length ? { plugins } : {}),
        ...options.extra,
    };
}

async function describeFailure(response: Response) {
    let detail = "";
    try {
        const text = await response.text();
        const parsed = JSON.parse(text) as { error?: { message?: string } };
        detail = parsed.error?.message ?? "";
    } catch {
        detail = "";
    }

    const status = `${response.status}`;
    if (response.status === 401 || response.status === 403) {
        return "The AI provider rejected the API key. Update it in Settings.";
    }
    if (response.status === 429) {
        return "The AI provider is rate limiting requests. Wait a moment and try again.";
    }
    return detail
        ? `The AI provider returned ${status}: ${detail.slice(0, 300)}`
        : `The AI provider returned ${status}. Check the model name in Settings.`;
}

/* ------------------------------------------------------------------ */
/* Reply parsing                                                       */
/* ------------------------------------------------------------------ */

/** Removes trailing commas before `}` or `]` outside JSON string literals. */
function stripTrailingCommas(input: string): string {
    let out = "";
    let inString = false;
    let escaped = false;

    for (let i = 0; i < input.length; i += 1) {
        const ch = input[i];
        if (inString) {
            out += ch;
            if (escaped) escaped = false;
            else if (ch === "\\") escaped = true;
            else if (ch === '"') inString = false;
            continue;
        }
        if (ch === '"') {
            inString = true;
            out += ch;
            continue;
        }
        if (ch === ",") {
            let look = i + 1;
            while (look < input.length && /\s/.test(input[look])) look += 1;
            if (input[look] === "}" || input[look] === "]") {
                continue;
            }
        }
        out += ch;
    }

    return out;
}

/**
 * Fixes common LLM JSON syntax errors without altering valid JSON:
 * - Unescaped LaTeX backslashes (\sqrt, \alpha, \Omega, \frac, \beta, \{, \_)
 * - Raw control characters (newlines/tabs) inside string literals
 * - JS-style // or /* comments outside strings
 * - Trailing commas before } or ]
 */
function repairJsonSyntax(input: string): string {
    let out = "";
    let inString = false;
    let i = 0;

    while (i < input.length) {
        const ch = input[i];

        if (inString) {
            if (ch === "\\") {
                const next = input[i + 1];
                if (next === undefined) {
                    out += "\\\\";
                    i += 1;
                    continue;
                }
                if (next === '"' || next === "\\" || next === "/") {
                    out += "\\" + next;
                    i += 2;
                    continue;
                }
                if (next === "n" || next === "r" || next === "t") {
                    out += "\\" + next;
                    i += 2;
                    continue;
                }
                if (
                    next === "u" &&
                    /^[0-9a-fA-F]{4}$/.test(input.slice(i + 2, i + 6))
                ) {
                    out += input.slice(i, i + 6);
                    i += 6;
                    continue;
                }
                // Any other escape (invalid JSON escapes like \sqrt, \alpha, \_, \{
                // or \b / \f which in exam text are LaTeX \beta, \frac, \begin).
                out += "\\\\" + next;
                i += 2;
                continue;
            }
            if (ch === '"') {
                inString = false;
                out += ch;
                i += 1;
                continue;
            }
            const code = ch.charCodeAt(0);
            if (code < 0x20) {
                if (ch === "\n") out += "\\n";
                else if (ch === "\r") out += "\\r";
                else if (ch === "\t") out += "\\t";
                i += 1;
                continue;
            }
            out += ch;
            i += 1;
            continue;
        }

        if (ch === '"') {
            inString = true;
            out += ch;
            i += 1;
            continue;
        }
        if (ch === "/" && input[i + 1] === "/") {
            const nl = input.indexOf("\n", i + 2);
            i = nl === -1 ? input.length : nl;
            continue;
        }
        if (ch === "/" && input[i + 1] === "*") {
            const end = input.indexOf("*/", i + 2);
            i = end === -1 ? input.length : end + 2;
            continue;
        }
        out += ch;
        i += 1;
    }

    return stripTrailingCommas(out);
}

/**
 * Fallback pass for unescaped double quotes inside JSON string values
 * (e.g. `"stem": "Write an essay on "My Country"."`). Only called after
 * normal and syntax-repaired JSON.parse fail.
 */
function repairUnescapedQuotes(input: string): string {
    let out = "";
    let inString = false;
    let escaped = false;

    for (let i = 0; i < input.length; i += 1) {
        const ch = input[i];
        if (!inString) {
            if (ch === '"') inString = true;
            out += ch;
            continue;
        }
        if (escaped) {
            escaped = false;
            out += ch;
            continue;
        }
        if (ch === "\\") {
            escaped = true;
            out += ch;
            continue;
        }
        if (ch === '"') {
            let look = i + 1;
            while (look < input.length && /\s/.test(input[look])) look += 1;
            const next = input[look];
            let closes =
                next === undefined ||
                next === ":" ||
                next === "}" ||
                next === "]";
            if (!closes && next === ",") {
                let afterComma = look + 1;
                while (
                    afterComma < input.length &&
                    /\s/.test(input[afterComma])
                ) {
                    afterComma += 1;
                }
                const after = input[afterComma];
                closes =
                    after === undefined ||
                    after === '"' ||
                    after === "{" ||
                    after === "[" ||
                    after === "}" ||
                    after === "]" ||
                    after === "-" ||
                    (after >= "0" && after <= "9") ||
                    input.startsWith("true", afterComma) ||
                    input.startsWith("false", afterComma) ||
                    input.startsWith("null", afterComma);
            }
            if (closes) {
                inString = false;
                out += '"';
            } else {
                out += '\\"';
            }
            continue;
        }
        out += ch;
    }

    return stripTrailingCommas(out);
}

/**
 * Salvages a JSON object/array truncated near the end of an LLM response by
 * closing open strings/brackets or trimming back to the last complete array element.
 */
function parseTruncatedJson(input: string): unknown {
    const stack: ("{" | "[")[] = [];
    let inString = false;
    let escaped = false;
    let lastArrayItemEnd = -1;
    let lastArrayItemStack: ("{" | "[")[] = [];

    for (let i = 0; i < input.length; i += 1) {
        const ch = input[i];
        if (inString) {
            if (escaped) escaped = false;
            else if (ch === "\\") escaped = true;
            else if (ch === '"') inString = false;
            continue;
        }
        if (ch === '"') {
            inString = true;
        } else if (ch === "{" || ch === "[") {
            stack.push(ch);
        } else if (ch === "}" || ch === "]") {
            const top = stack[stack.length - 1];
            if ((ch === "}" && top === "{") || (ch === "]" && top === "[")) {
                stack.pop();
                // Completed an element inside an array (e.g. one question in `questions: [...]`).
                if (stack[stack.length - 1] === "[") {
                    lastArrayItemEnd = i + 1;
                    lastArrayItemStack = [...stack];
                }
            }
        }
    }

    if (stack.length === 0 && !inString) return null;

    const closeStack = (frames: ("{" | "[")[]) =>
        frames
            .slice()
            .reverse()
            .map((open) => (open === "{" ? "}" : "]"))
            .join("");

    // First try closing the current tail directly.
    let tail = input;
    if (inString) {
        if (escaped) tail = tail.slice(0, -1);
        tail += '"';
    }
    tail = tail.replace(/[,:\s]+$/, "");
    try {
        return JSON.parse(stripTrailingCommas(tail + closeStack(stack)));
    } catch {
        // Fall through to trimming back to the last completed array element.
    }

    if (lastArrayItemEnd > 0) {
        const cut = input.slice(0, lastArrayItemEnd);
        try {
            return JSON.parse(
                stripTrailingCommas(cut + closeStack(lastArrayItemStack)),
            );
        } catch {
            return null;
        }
    }
    return null;
}

function tryParseJsonCandidate(candidate: string): unknown {
    const trimmed = candidate.trim();
    if (!trimmed) return null;

    try {
        return JSON.parse(trimmed);
    } catch {
        // Continue to repair passes.
    }

    const syntaxFixed = repairJsonSyntax(trimmed);
    try {
        return JSON.parse(syntaxFixed);
    } catch {
        // Continue to quote repair.
    }

    const quotesFixed = repairUnescapedQuotes(syntaxFixed);
    try {
        return JSON.parse(quotesFixed);
    } catch {
        // Continue to truncation salvage.
    }

    return parseTruncatedJson(quotesFixed) ?? parseTruncatedJson(syntaxFixed);
}

/** Collects balanced top-level `{...}` and `[...]` slices from arbitrary text. */
function findBalancedJsonBlocks(text: string): string[] {
    const blocks: string[] = [];
    let cursor = 0;

    while (cursor < text.length) {
        const rel = text.slice(cursor).search(/[[{]/);
        if (rel === -1) break;
        const start = cursor + rel;
        const opening = text[start];
        const closing = opening === "{" ? "}" : "]";
        let depth = 0;
        let inString = false;
        let escaped = false;
        let closedAt = -1;

        for (let i = start; i < text.length; i += 1) {
            const ch = text[i];
            if (inString) {
                if (escaped) escaped = false;
                else if (ch === "\\") escaped = true;
                else if (ch === '"') inString = false;
                continue;
            }
            if (ch === '"') inString = true;
            else if (ch === opening) depth += 1;
            else if (ch === closing) {
                depth -= 1;
                if (depth === 0) {
                    closedAt = i;
                    break;
                }
            }
        }

        if (closedAt !== -1) {
            blocks.push(text.slice(start, closedAt + 1));
            cursor = closedAt + 1;
        } else {
            // Unclosed block (likely truncated): keep tail as candidate and stop.
            blocks.push(text.slice(start));
            break;
        }
    }

    return blocks.sort((a, b) => b.length - a.length);
}

/**
 * Reads a JSON reply, tolerating code fences, surrounding prose, unescaped
 * LaTeX backslashes, raw newlines inside strings, trailing commas, unescaped
 * inner quotes, and mid-array truncation.
 */
export function readJson(text: string): unknown {
    const raw = text.replace(/^\uFEFF/, "").trim();
    if (!raw) return null;

    const direct = tryParseJsonCandidate(raw);
    if (direct !== null && typeof direct === "object") return direct;

    const candidates: string[] = [];

    // 1. Any fenced code block anywhere in the reply (longest first).
    const fenced: string[] = [];
    const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
    let match: RegExpExecArray | null;
    while ((match = fenceRegex.exec(raw)) !== null) {
        if (match[1]?.trim()) fenced.push(match[1].trim());
    }
    fenced.sort((a, b) => b.length - a.length);
    candidates.push(...fenced);

    // Handle an unclosed opening ```json fence (e.g. truncated reply).
    const unclosedFence = raw.match(/```(?:json)?\s*([\s\S]+)$/i);
    if (unclosedFence?.[1]?.trim()) {
        candidates.push(unclosedFence[1].trim());
    }

    // 2. Balanced top-level {...} or [...] blocks (longest first).
    candidates.push(...findBalancedJsonBlocks(raw));

    // 3. Raw slice from the first { or [ to the end (handles broken quotes confusing the balancer).
    const firstObj = raw.indexOf("{");
    if (firstObj !== -1) candidates.push(raw.slice(firstObj));
    const firstArr = raw.indexOf("[");
    if (firstArr !== -1) candidates.push(raw.slice(firstArr));

    const seen = new Set<string>();
    for (const candidate of candidates) {
        if (!candidate || seen.has(candidate)) continue;
        seen.add(candidate);
        const parsed = tryParseJsonCandidate(candidate);
        if (parsed !== null && typeof parsed === "object") {
            return parsed;
        }
    }

    return direct;
}
