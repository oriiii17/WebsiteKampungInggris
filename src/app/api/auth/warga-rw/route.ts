import { NextRequest, NextResponse } from "next/server";
import { clearAuthCookies, encodeSessionToken, SESSION_COOKIE_NAME, sessionCookieOptions, revokeSupabaseSession } from "@/lib/auth";
import { createPublicSupabaseClient } from "@/lib/supabase";
import { getRequestIp } from "@/lib/api-rate-limit";
import { getIpFailureLimitStatus, rateLimitResponse, recordIpFailure } from "@/lib/ip-failure-rate-limit";
import { isHttpsRequest } from "@/lib/request-security";
import type { SessionPayload } from "@/lib/types";
import { SUPABASE_ACCESS_TOKEN_COOKIE } from "@/lib/supabase-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { SupabaseClient } from "@supabase/supabase-js";

type VerifiedCode = { id: string; label: string; rt_rw: string; holder_type: "keluarga" | "individu" };

function normalizeCode(value: unknown): string {
  const input = String(value || "").trim().toUpperCase().replace(/\s+/g, "");
  const compact = input.replace(/-/g, "");
  if (/^[A-Z0-9]{6}$/.test(compact)) return `${compact.slice(0, 3)}-${compact.slice(3)}`;
  if (/^[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(input)) return input;
  if (/^[A-Z0-9]{3,4}-RW0[678]-RT\d{2}$/.test(input)) return input;
  return "";
}

async function handleWargaLogin(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Data kode akses tidak dapat dibaca. Periksa kembali lalu coba lagi." }, { status: 400 });
    }
    const previousAccessToken = typeof body.previousAccessToken === "string" ? body.previousAccessToken : "";
    const code = normalizeCode(body.code);
    if (!code) return NextResponse.json({ error: "Masukkan kode warga lama enam karakter atau kode baru berformat AWALAN-RW-RT." }, { status: 400 });

    const supabase = createPublicSupabaseClient();
    if (!supabase) return NextResponse.json({ error: "Layanan login warga belum dikonfigurasi." }, { status: 503 });

    const { data, error } = await supabase.rpc("verify_access_code", { p_code: code });
    if (error) {
      console.error("[auth/warga-rw] Supabase RPC verify_access_code", { code: error.code, message: error.message, details: error.details, hint: error.hint });
      return NextResponse.json({ error: "Server belum dapat memverifikasi kode. Coba lagi sebentar." }, { status: 502 });
    }

    const verified = (Array.isArray(data) ? data[0] : data) as VerifiedCode | null;
    if (!verified?.id) return NextResponse.json({ error: "Kode tidak valid atau sudah tidak aktif." }, { status: 403 });

    const rw = String(verified.rt_rw || "").match(/RW\s*0?([0-9]+)/i)?.[1];
    const rwLabel = rw ? `RW ${rw.padStart(2, "0")}` : verified.rt_rw;
    const name = verified.label || "Warga Sapen";
    if (rwLabel === "RW 06" || rwLabel === "RW 07" || rwLabel === "RW 08") {
      try {
        const admin = createSupabaseAdminClient();
        const accessCodeId = String(verified.id);
        const { error: codeError } = await admin.from("rw_access_codes").upsert({ id: accessCodeId, rw: rwLabel }, { onConflict: "id" });
        if (codeError) throw codeError;
        const { error: metricsError } = await admin.from("rw_access_login_events").insert({ rw_access_code_id: accessCodeId, rw: rwLabel });
        if (metricsError) console.warn("[auth/warga-rw] Login metric was not recorded", metricsError.code);
      } catch (metricsError) {
        console.warn("[auth/warga-rw] RW login metric setup/write failed", metricsError);
        // Login remains available if metrics migration/service credentials are not configured yet.
      }
    }
    const session: SessionPayload = {
      id: String(verified.id),
      name,
      lastActivityAt: Date.now(),
      role: "peserta",
      origin: "warga_kode",
      participantDeviceToken: crypto.randomUUID(),
      codeUsed: code,
      rtRw: verified.rt_rw,
      ...(rwLabel === "RW 06" || rwLabel === "RW 07" || rwLabel === "RW 08" ? { rw: rwLabel } : {}),
      watermarkText: `${name} · ${verified.rt_rw || "Warga Sapen"}`,
    };

    const response = NextResponse.json({ ok: true, session });
    await revokeSupabaseSession(req, undefined, previousAccessToken);
    clearAuthCookies(response, req);
    response.cookies.set(SESSION_COOKIE_NAME, encodeSessionToken(session), sessionCookieOptions(session, isHttpsRequest(req)));
    response.cookies.set(SUPABASE_ACCESS_TOKEN_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0, expires: new Date(0), secure: isHttpsRequest(req) });
    return response;
  } catch (error) {
    console.error("[auth/warga-rw] Request failed", error);
    return NextResponse.json({ error: "Server belum dapat memproses login. Coba lagi beberapa saat." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const ip = getRequestIp(req);
  let limiter: SupabaseClient | null = null;
  try { limiter = createSupabaseAdminClient(); } catch { /* Process-local fallback keeps the route available. */ }
  const scope = "warga-access";
  const limit = await getIpFailureLimitStatus(limiter, scope, ip);
  if (!limit.allowed) {
    const result = rateLimitResponse(limit.retryAfterSec);
    return NextResponse.json({ error: result.error }, { status: 429, headers: { "Retry-After": String(result.retryAfterSec) } });
  }

  const response = await handleWargaLogin(req);
  if (response.status >= 400 && response.status < 500) {
    const recorded = await recordIpFailure(limiter, scope, ip);
    if (!recorded.allowed) {
      const result = rateLimitResponse(recorded.retryAfterSec);
      return NextResponse.json({ error: result.error }, { status: 429, headers: { "Retry-After": String(result.retryAfterSec) } });
    }
  }
  return response;
}
