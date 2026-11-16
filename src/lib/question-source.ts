const AI_MARKER = /^ai[\s-]*generated\b[\s·|,–—-]*/i;

/**
 * Sources starting with "AI generated · " are written by the platform's
 * generator; institutions see only the real source behind the marker, while
 * platform admins see the stored string unchanged.
 */
export function instituteQuestionSource(
  source: string | null | undefined,
): string | null {
  if (!source) return null;
  const stripped = source.trim().replace(AI_MARKER, "").trim();
  return stripped || null;
}
