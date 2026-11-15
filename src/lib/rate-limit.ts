/**
 * Fixed-window counters held in process memory. Good enough for a single
 * instance; a multi-instance deploy should move these to a shared store.
 */

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 5_000;

export type RateLimitRule = { limit: number; windowMs: number };

export const RATE_LIMITS = {
    /** Starting a textbook extraction is expensive; three an hour per admin. */
    bookStart: { limit: 3, windowMs: 60 * 60 * 1000 },
    bookStep: { limit: 10, windowMs: 60 * 1000 },
    bookReport: { limit: 10, windowMs: 60 * 60 * 1000 },
    /** One AI call per uploaded page image; a whole chapter can be a hundred. */
    bookPage: { limit: 300, windowMs: 60 * 60 * 1000 },
    /** A generation run reads up to 90k characters and writes many questions. */
    generation: { limit: 6, windowMs: 60 * 60 * 1000 },
    /** A platform backup walks every institution; three an hour is plenty. */
    backupStart: { limit: 3, windowMs: 60 * 60 * 1000 },
    /** A restore replaces rows; two an hour per admin. */
    restoreStart: { limit: 2, windowMs: 60 * 60 * 1000 },
    /** A step writes a chunk, so polling must not hammer the database. */
    transferStep: { limit: 20, windowMs: 60 * 1000 },
    /** Every shared PDF launches Chrome; a print shop needs only a couple. */
    sharePdf: { limit: 5, windowMs: 60 * 1000 },
} satisfies Record<string, RateLimitRule>;

export type RateLimitResult =
    | { ok: true }
    | { ok: false; retryAfterMs: number };

function prune(now: number) {
    for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(key);
    }
}

export function checkRateLimit(
    key: string,
    rule: RateLimitRule,
): RateLimitResult {
    const now = Date.now();
    if (buckets.size > MAX_BUCKETS) prune(now);

    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + rule.windowMs });
        return { ok: true };
    }
    if (bucket.count >= rule.limit) {
        return { ok: false, retryAfterMs: bucket.resetAt - now };
    }
    bucket.count += 1;
    return { ok: true };
}

export function retryAfterSeconds(result: RateLimitResult) {
    return result.ok ? 0 : Math.max(1, Math.ceil(result.retryAfterMs / 1000));
}
