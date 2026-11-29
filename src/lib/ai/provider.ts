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

/** Reads a JSON reply, tolerating code fences and a sentence wrapped around it. */
export function readJson(text: string): unknown {
    const cleaned = text
        .trim()
        .replace(/^```(?:json)?/i, "")
        .replace(/```$/, "")
        .trim();

    try {
        return JSON.parse(cleaned);
    } catch {
        // Models sometimes wrap the object in a sentence; take the first balanced block.
    }

    const start = cleaned.search(/[[{]/);
    if (start === -1) return null;

    const opening = cleaned[start];
    const closing = opening === "{" ? "}" : "]";
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let index = start; index < cleaned.length; index += 1) {
        const char = cleaned[index];

        if (inString) {
            if (escaped) escaped = false;
            else if (char === "\\") escaped = true;
            else if (char === '"') inString = false;
            continue;
        }

        if (char === '"') inString = true;
        else if (char === opening) depth += 1;
        else if (char === closing) {
            depth -= 1;
            if (depth === 0) {
                try {
                    return JSON.parse(cleaned.slice(start, index + 1));
                } catch {
                    return null;
                }
            }
        }
    }

    return null;
}
