type AttemptBucket = { count: number; resetAt: number };

const buckets = new Map<string, AttemptBucket>();

/** Per-process throttle for sensitive endpoints. Use a shared edge limiter in multi-instance production. */
export function checkApiRateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  if (buckets.size > 5000) {
    for (const [bucketKey, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(bucketKey);
    }
  }
  if (buckets.size >= 5000 && !buckets.has(key)) {
    const oldestKey = buckets.keys().next().value as string | undefined;
    if (oldestKey) buckets.delete(oldestKey);
  }
  const entry = buckets.get(key);
  if (!entry || entry.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= limit) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  entry.count++;
  return { allowed: true, retryAfterSec: 0 };
}

/** Read a failure bucket without incrementing it; successful requests stay free of penalties. */
export function getApiRateLimitStatus(key: string, limit: number) {
  const entry = buckets.get(key);
  if (!entry || entry.resetAt <= Date.now()) return { allowed: true, retryAfterSec: 0 };
  return entry.count >= limit
    ? { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - Date.now()) / 1000)) }
    : { allowed: true, retryAfterSec: 0 };
}

/** Record a rejected request in a bucket, without counting successful or server-error responses. */
export function recordApiRateLimitFailure(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  if (buckets.size > 5000) {
    for (const [bucketKey, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(bucketKey);
    }
  }
  if (buckets.size >= 5000 && !buckets.has(key)) {
    const oldestKey = buckets.keys().next().value as string | undefined;
    if (oldestKey) buckets.delete(oldestKey);
  }
  const entry = buckets.get(key);
  if (!entry || entry.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= limit) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  entry.count++;
  return { allowed: true, retryAfterSec: 0 };
}

export function clearApiRateLimit(key: string) {
  buckets.delete(key);
}

export function getRequestIp(request: Request) {
  return request.headers.get("x-real-ip")?.trim()
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || "unknown";
}
