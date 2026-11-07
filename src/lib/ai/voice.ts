import { db } from "@/lib/db";
import { decryptSecret } from "@/lib/secrets";

const VOICE_KEY = "platform.voice";
const REQUEST_TIMEOUT_MS = 90_000;
const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const MAX_AUDIO_BYTES = 8 * 1024 * 1024;

export type VoiceConfig = {
  provider: "openai" | "google" | "gemini";
  model: string;
  apiKey: string;
};

export type VoiceRequest = {
  bytes: Buffer;
  mimeType: string;
  language?: "BN" | "EN" | "MIXED";
};

export type VoiceResult =
  | { ok: true; text: string; provider: string; model: string }
  | { ok: false; error: string; provider?: string; model?: string };

export async function loadVoiceConfig(): Promise<
  { ok: true; config: VoiceConfig } | { ok: false; error: string }
> {
  const row = await db.platformSetting.findUnique({ where: { key: VOICE_KEY } });
  const value = (row?.value ?? {}) as {
    provider?: string;
    model?: string;
    apiKeyEnc?: string;
  };

  if (!value.apiKeyEnc) {
    return {
      ok: false,
      error: "Voice input is not set up yet. Ask the platform team to add a transcription key in Master settings.",
    };
  }

  const provider =
    value.provider === "google" || value.provider === "gemini"
      ? value.provider
      : "openai";
  const model =
    value.model ??
    (provider === "google"
      ? "latest_long"
      : provider === "gemini"
        ? DEFAULT_GEMINI_MODEL
        : "whisper-1");

  try {
    return {
      ok: true,
      config: { provider, model, apiKey: decryptSecret(value.apiKeyEnc) },
    };
  } catch {
    return {
      ok: false,
      error: "The saved transcription key could not be read. Enter it again in Master settings.",
    };
  }
}

export async function transcribeAudio(request: VoiceRequest): Promise<VoiceResult> {
  const loaded = await loadVoiceConfig();
  if (!loaded.ok) return { ok: false, error: loaded.error };

  const { config } = loaded;

  try {
    const call =
      config.provider === "google"
        ? await callGoogle(config, request)
        : config.provider === "gemini"
          ? await callGemini(config, request)
          : await callOpenAi(config, request);

    if (!call.ok) {
      return {
        ok: false,
        error: call.error,
        provider: config.provider,
        model: config.model,
      };
    }

    if (!call.text.trim()) {
      return {
        ok: false,
        error: "Nothing was heard in that recording. Try again, a little closer to the microphone.",
        provider: config.provider,
        model: config.model,
      };
    }

    return { ok: true, text: call.text.trim(), provider: config.provider, model: config.model };
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return {
      ok: false,
      error: timedOut
        ? "Transcription took too long. Try a shorter recording."
        : "The transcription service could not be reached. Check the connection and try again.",
      provider: config.provider,
      model: config.model,
    };
  }
}

/* ------------------------------------------------------------------ */
/* Providers                                                           */
/* ------------------------------------------------------------------ */

type ProviderCall = { ok: true; text: string } | { ok: false; error: string };

function extensionFor(mimeType: string) {
  if (mimeType.includes("ogg")) return "ogg";
  if (mimeType.includes("mp4") || mimeType.includes("m4a")) return "m4a";
  if (mimeType.includes("mpeg") || mimeType.includes("mp3")) return "mp3";
  if (mimeType.includes("wav")) return "wav";
  return "webm";
}

function languageCode(language: VoiceRequest["language"]) {
  if (language === "EN") return "en-US";
  return "bn-BD";
}

async function callOpenAi(
  config: VoiceConfig,
  request: VoiceRequest,
): Promise<ProviderCall> {
  const body = new FormData();
  body.append(
    "file",
    new Blob([new Uint8Array(request.bytes)], { type: request.mimeType }),
    `dictation.${extensionFor(request.mimeType)}`,
  );
  body.append("model", config.model);
  body.append("response_format", "json");
  if (request.language === "EN") body.append("language", "en");
  if (request.language === "BN") body.append("language", "bn");

  const response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { authorization: `Bearer ${config.apiKey}` },
    body,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    return { ok: false, error: await describeFailure(response) };
  }

  const data = (await response.json()) as { text?: string };
  return { ok: true, text: data.text ?? "" };
}

function googleEncoding(mimeType: string) {
  if (mimeType.includes("ogg")) return "OGG_OPUS";
  if (mimeType.includes("webm")) return "WEBM_OPUS";
  return "LINEAR16";
}

async function callGoogle(
  config: VoiceConfig,
  request: VoiceRequest,
): Promise<ProviderCall> {
  const response = await fetch(
    `https://speech.googleapis.com/v1/speech:recognize?key=${encodeURIComponent(config.apiKey)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      body: JSON.stringify({
        config: {
          encoding: googleEncoding(request.mimeType),
          languageCode: languageCode(request.language),
          alternativeLanguageCodes: request.language === "EN" ? ["bn-BD"] : ["en-US"],
          model: config.model,
          enableAutomaticPunctuation: true,
        },
        audio: { content: request.bytes.toString("base64") },
      }),
    },
  );

  if (!response.ok) {
    return { ok: false, error: await describeFailure(response) };
  }

  const data = (await response.json()) as {
    results?: { alternatives?: { transcript?: string }[] }[];
  };
  const text = (data.results ?? [])
    .map((result) => result.alternatives?.[0]?.transcript ?? "")
    .join(" ")
    .trim();

  return { ok: true, text };
}

const GEMINI_PROMPT: Record<NonNullable<VoiceRequest["language"]>, string> = {
  BN: "Transcribe this Bangla (Bengali) audio verbatim. Reply with the transcript only — no translation, no commentary, no quotation marks.",
  EN: "Transcribe this English audio verbatim. Reply with the transcript only — no translation, no commentary, no quotation marks.",
  MIXED:
    "Transcribe this audio verbatim. It may mix Bangla (Bengali) and English, so keep each word in the language it was spoken and in its own script. Reply with the transcript only — no translation, no commentary, no quotation marks.",
};

// Gemini documents audio/mp3, audio/wav and audio/mp4; browsers may label the
// same recordings differently and Gemini rejects the undocumented spellings.
function geminiMimeType(mimeType: string) {
  if (mimeType === "audio/mpeg") return "audio/mp3";
  if (mimeType === "audio/x-wav") return "audio/wav";
  if (mimeType === "audio/m4a") return "audio/mp4";
  return mimeType;
}

async function callGemini(
  config: VoiceConfig,
  request: VoiceRequest,
): Promise<ProviderCall> {
  const model = config.model.replace(/^models\//, "");

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: GEMINI_PROMPT[request.language ?? "MIXED"] },
              {
                inline_data: {
                  mime_type: geminiMimeType(request.mimeType),
                  data: request.bytes.toString("base64"),
                },
              },
            ],
          },
        ],
        generationConfig: { temperature: 0 },
      }),
    },
  );

  if (!response.ok) {
    return { ok: false, error: await describeFailure(response) };
  }

  const data = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = (data.candidates?.[0]?.content?.parts ?? [])
    .map((part) => part.text ?? "")
    .join("")
    .trim();

  return { ok: true, text };
}

async function describeFailure(response: Response) {
  let detail = "";
  try {
    const parsed = (await response.json()) as {
      error?: { message?: string } | string;
    };
    detail =
      typeof parsed.error === "string"
        ? parsed.error
        : (parsed.error?.message ?? "");
  } catch {
    detail = "";
  }

  if (response.status === 401 || response.status === 403) {
    return "The transcription service rejected the API key. Update it in Master settings.";
  }
  if (response.status === 429) {
    return "The transcription service is busy right now. Wait a moment and try again.";
  }
  return detail
    ? `Transcription failed (${response.status}): ${detail.slice(0, 300)}`
    : `Transcription failed (${response.status}). Check the voice settings.`;
}
