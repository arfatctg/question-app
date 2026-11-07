import { createHash } from "node:crypto";
import {
  isCqPayload,
  isMcqPayload,
  normalizeForCompare,
  type QuestionPayload,
  type QuestionTypeValue,
} from "@/lib/questions";

/**
 * Identity of a question's content, used to detect duplicates. Answers,
 * explanations, marks and the marked option are excluded on purpose: the same
 * question with a different answer key is still the same question.
 */
export function buildFingerprint(
  type: QuestionTypeValue,
  payload: QuestionPayload,
) {
  const pieces = [normalizeForCompare(payload.stem)];

  if (type === "MCQ" && isMcqPayload(payload)) {
    pieces.push(...payload.options.map((option) => normalizeForCompare(option)));
  } else if (type === "CQ" && isCqPayload(payload)) {
    for (const part of payload.parts) {
      pieces.push(normalizeForCompare(part.text));
      if (part.options) {
        pieces.push(...part.options.map((option) => normalizeForCompare(option)));
      }
    }
  }

  const canonical = pieces.join("\u0001");
  if (!canonical.replace(/\u0001/g, "").trim()) return null;

  return createHash("sha256").update(canonical).digest("hex");
}
