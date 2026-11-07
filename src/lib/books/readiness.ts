import { loadAiConfig, pdfCapability, type PdfCapability } from "@/lib/ai/provider";

export type BookAiReadiness =
  | {
      ok: true;
      provider: string;
      model: string;
      capability: PdfCapability;
    }
  | { ok: false; error: string };

/** What Settings → AI provider would do with a textbook PDF right now. */
export async function bookAiReadiness(): Promise<BookAiReadiness> {
  const loaded = await loadAiConfig();
  if (!loaded.ok) return { ok: false, error: loaded.error };

  return {
    ok: true,
    provider: loaded.config.provider,
    model: loaded.config.model,
    capability: await pdfCapability(loaded.config),
  };
}
