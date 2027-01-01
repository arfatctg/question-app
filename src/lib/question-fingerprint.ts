import { createHash } from "node:crypto";
import {
  isCqPayload,
  isGroupPayload,
  isMcqPayload,
  normalizeForCompare,
  type QuestionPayload,
  type QuestionTypeValue,
} from "@/lib/questions";

export type FingerprintQuestionType = QuestionTypeValue | "GROUP";

/**
 * Identity of a question's content, used to detect duplicates. Answers,
 * explanations, marks and the marked option are excluded on purpose: the same
 * question with a different answer key is still the same question.
 */
export function buildFingerprint(
  type: FingerprintQuestionType,
  payload: QuestionPayload,
) {
  if (isGroupPayload(payload)) {
    const canonical = [payload.groupKind]
      .concat(payload.items.map((item) => normalizeForCompare(item.prompt)))
      .join("\u0001");
    if (!canonical.replace(/\u0001/g, "").trim()) return null;
    return createHash("sha256").update(canonical).digest("hex");
  }

  const stemNorm = normalizeForCompare(payload.stem);
  const stemImgFallback =
    !stemNorm && payload.stem
      ? (payload.stem.match(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi) ?? []).join("|")
      : "";
  const pieces = [stemNorm || stemImgFallback];

  if (type === "CQ" && isCqPayload(payload) && payload.passage) {
    pieces.push(normalizeForCompare(payload.passage));
  }

  if (type === "MCQ" && isMcqPayload(payload)) {
    pieces.push(...payload.options.map((option) => normalizeForCompare(option)));
    if (Array.isArray(payload.stimulusMcqs) && payload.stimulusMcqs.length > 0) {
      for (const sub of payload.stimulusMcqs) {
        pieces.push(normalizeForCompare(sub.stem));
        if (Array.isArray(sub.statements)) {
          pieces.push(...sub.statements.map((st) => normalizeForCompare(st)));
        }
        pieces.push(...sub.options.map((option) => normalizeForCompare(option)));
      }
    }
  } else if (type === "CQ" && isCqPayload(payload)) {
    for (const part of payload.parts) {
      pieces.push(normalizeForCompare(part.text));
      if (part.options) {
        pieces.push(...part.options.map((option) => normalizeForCompare(option)));
      }
    }
    for (const row of payload.matchingColumns?.rows ?? []) {
      pieces.push(...row.map((cell) => normalizeForCompare(cell)));
    }
    // The printed order is not part of a story's identity, only its sentences.
    for (const sentence of (payload.sentenceOrder?.sentences ?? [])
      .map((sentence) => normalizeForCompare(sentence))
      .sort()) {
      pieces.push(sentence);
    }
  }

  const canonical = pieces.join("\u0001");
  if (!canonical.replace(/\u0001/g, "").trim()) return null;

  return createHash("sha256").update(canonical).digest("hex");
}
