import "server-only";
import { createHmac, createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getApiRateLimitStatus, recordApiRateLimitFailure } from "@/lib/api-rate-limit";

const WINDOW_SECONDS = 10 * 60;

function hashedSubject(scope: string, value: string) {
  const secret = process.env.APP_SESSION_SECRET?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const input = `${scope}:${value}`;
  return secret
    ? createHmac("sha256", secret).update(input).digest("hex")
    : createHash("sha256").update(input).digest("hex");
}

function fallbackKey(scope: string, ip: string) {
  return `ip-failure:${hashedSubject(scope, ip)}`;
}

export function rateLimitResponse(retryAfterSec: number) {
  const minutes = Math.max(1, Math.ceil(retryAfterSec / 60));
  return { error: `Terlalu banyak percobaan. Coba lagi dalam ${minutes} menit.`, retryAfterSec };
}

export async function getIpFailureLimitStatus(client: SupabaseClient | null, scope: string, ip: string, limit = 10, windowSeconds = WINDOW_SECONDS) {
  const key = fallbackKey(scope, ip);
  if (!client) return getApiRateLimitStatus(key, limit);

  const ipHash = hashedSubject(scope, ip);
  try {
    const { data, error } = await client.rpc("check_auth_ip_rate_limit", {
      p_ip_hash: ipHash,
      p_ip_limit: limit,
      p_window_seconds: windowSeconds,
    });
    const row = Array.isArray(data) ? data[0] : data;
    if (!error && typeof row?.allowed === "boolean") {
      return { allowed: row.allowed, retryAfterSec: Number(row.retry_after_seconds) || 0 };
    }
  } catch { /* Fall through to the existing table read. */ }

  try {
    const { data, error } = await client.from("auth_email_rate_limits")
      .select("window_started_at,request_count")
      .eq("scope", "ip")
      .eq("subject_hash", ipHash)
      .maybeSingle();
    if (!error && !data) return { allowed: true, retryAfterSec: 0 };
    if (!error && data) {
      const elapsed = Math.floor((Date.now() - new Date(data.window_started_at).getTime()) / 1000);
      if (elapsed >= windowSeconds) return { allowed: true, retryAfterSec: 0 };
      const retryAfterSec = Math.max(1, windowSeconds - elapsed);
      return Number(data.request_count) >= limit ? { allowed: false, retryAfterSec } : { allowed: true, retryAfterSec: 0 };
    }
  } catch { /* The in-process fallback below is used until the shared table is available. */ }

  return getApiRateLimitStatus(key, limit);
}

/** Call only after a rejected request. Successful requests never consume the failure budget. */
export async function recordIpFailure(client: SupabaseClient | null, scope: string, ip: string, limit = 10, windowSeconds = WINDOW_SECONDS) {
  const key = fallbackKey(scope, ip);
  if (client) {
    const ipHash = hashedSubject(scope, ip);
    const shadowHash = hashedSubject(`${scope}:shadow`, ip);
    try {
      const { data, error } = await client.rpc("consume_auth_email_rate_limit", {
        p_email_hash: shadowHash,
        p_ip_hash: ipHash,
        p_email_limit: 2147483647,
        p_ip_limit: limit,
        p_window_seconds: windowSeconds,
      });
      if (!error && typeof data === "boolean") {
        const status = await getIpFailureLimitStatus(client, scope, ip, limit, windowSeconds);
        return { allowed: data, retryAfterSec: data ? 0 : status.retryAfterSec };
      }
    } catch { /* Use the process limiter while shared storage is unavailable. */ }
  }
  return recordApiRateLimitFailure(key, limit, windowSeconds * 1000);
}
