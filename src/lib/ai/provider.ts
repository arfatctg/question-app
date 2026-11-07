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

export type ProviderCall =
    | { ok: true; text: string; tokensUsed: number | null }
    | { ok: false; error: string };

export type PdfEngine = "native" | "ocr";

export type ProviderRequest = {
    prompt: string;
    attachment?: ProviderAttachment;
    maxTokens?: number;
    /** Today's `response_format: { type: "json_object" }`. */
    jsonMode?: boolean;
    /**
     * Books pin the parser: a model that cannot read the pages themselves would
     * otherwise come back as flat OCR text with bold and headings gone.
     */
    pdfEngine?: PdfEngine;
};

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
/* PDF capability                                                      */
/* ------------------------------------------------------------------ */

export type PdfCapability = "native" | "ocr" | "none";

type ModelListing = {
    data?: {
        id?: string;
        architecture?: { input_modalities?: string[] };
    }[];
};

let modelsCache: { at: number; models: Map<string, boolean> } | null = null;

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
                (entry.architecture?.input_modalities ?? []).includes("file"),
            );
        }
        modelsCache = { at: Date.now(), models };
        return models;
    } catch {
        return modelsCache?.models ?? null;
    }
}

/**
 * Whether the configured model reads PDF pages itself. `ocr` means OpenRouter
 * would fall back to a text-only parser and lose bold and heading structure.
 */
export async function pdfCapability(
    config: AiConfig,
): Promise<PdfCapability> {
    if (config.provider === "anthropic") return "native";
    if (config.provider !== "openrouter") return "none";

    const models = await openRouterModels();
    if (!models) return "native";

    const native = models.get(config.model);
    if (native === undefined) return "native";
    return native ? "native" : "ocr";
}

/* ------------------------------------------------------------------ */
/* Providers                                                           */
/* ------------------------------------------------------------------ */

function base64(bytes: Uint8Array) {
    return Buffer.isBuffer(bytes)
        ? bytes.toString("base64")
        : Buffer.from(bytes).toString("base64");
}

async function callAnthropic(
    config: AiConfig,
    request: ProviderRequest,
    maxTokens: number,
): Promise<ProviderCall> {
    const attachment = request.attachment;
    const content: unknown[] = [];

    if (attachment) {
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

    const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
            "content-type": "application/json",
            "x-api-key": config.apiKey,
            "anthropic-version": ANTHROPIC_VERSION,
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        body: JSON.stringify({
            model: config.model,
            max_tokens: maxTokens,
            stream: true,
            messages: [{ role: "user", content }],
        }),
    });

    if (!response.ok || !response.body) {
        return { ok: false, error: await describeFailure(response) };
    }

    const reader = response.body.getReader();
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
                    ok: false,
                    error: event.error?.message
                        ? `The AI provider returned an error: ${event.error.message}`
                        : "The AI provider returned an error.",
                };
            }
        }
    }

    if (stopReason === "refusal") {
        return {
            ok: false,
            error: "The AI provider refused to read this file.",
        };
    }
    if (stopReason === "max_tokens") {
        return {
            ok: false,
            error: "The file holds more questions than one pass can return. Split the paper and try again.",
        };
    }
    if (!text.trim()) {
        return { ok: false, error: "The AI provider returned an empty reply." };
    }

    return { ok: true, text, tokensUsed: outputTokens };
}

async function callOpenAi(
    config: AiConfig,
    request: ProviderRequest,
    maxTokens: number,
): Promise<ProviderCall> {
    if (request.attachment?.mimeType === "application/pdf") {
        return {
            ok: false,
            error: "OpenAI extraction does not accept PDFs here. Upload page images, or use Anthropic in Settings.",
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
    if (request.attachment?.mimeType === "application/pdf") {
        return {
            ok: false,
            error: "DeepSeek extraction accepts page images only. Upload images, or use Anthropic in Settings.",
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
};

async function callChatCompletions(
    url: string,
    config: AiConfig,
    request: ProviderRequest,
    options: ChatOptions,
): Promise<ProviderCall> {
    const jsonMode = request.jsonMode ?? true;
    const body = chatBody(config, request, options, jsonMode);

    let response = await sendChat(url, config, options, body);
    if (!response.ok && jsonMode && response.status === 400) {
        // Some models reject `response_format`; `readJson` tolerates prose and fences.
        const retry = chatBody(config, request, options, false);
        response = await sendChat(url, config, options, retry);
    }
    if (!response.ok) {
        return { ok: false, error: await describeFailure(response) };
    }

    const payload = (await response.json()) as {
        choices?: { message?: { content?: string }; finish_reason?: string }[];
        usage?: { total_tokens?: number };
    };

    const choice = payload.choices?.[0];
    const text = choice?.message?.content ?? "";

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
    if (!text.trim()) {
        return { ok: false, error: "The AI provider returned an empty reply." };
    }

    return { ok: true, text, tokensUsed: payload.usage?.total_tokens ?? null };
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
): Record<string, unknown> {
    const attachment = request.attachment;
    const content: unknown[] = [{ type: "text", text: request.prompt }];

    if (attachment) {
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

    const plugins = options.pdfEngine
        ? [{ id: "file-parser", pdf: { engine: options.pdfEngine } }]
        : undefined;

    return {
        model: config.model,
        ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
        messages: [{ role: "user", content }],
        ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
        ...(plugins ? { plugins } : {}),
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
