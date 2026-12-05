import { NextRequest, NextResponse } from "next/server";
import { createHmac } from "node:crypto";
import {
  encodeSessionToken,
  clearAuthCookies,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  supabaseAccessCookieOptions,
  supabaseRefreshCookieOptions,
  revokeSupabaseSession,
} from "@/lib/auth";
import { getActiveSubscriptionForEmail } from "@/lib/db";
import { SessionPayload } from "@/lib/types";
import { createPublicSupabaseClient, getSupabaseProjectUrl } from "@/lib/supabase";
import { checkApiRateLimit, getRequestIp } from "@/lib/api-rate-limit";
import { checkEmailRateLimit } from "@/lib/email-rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isHttpsRequest } from "@/lib/request-security";
import { SUPABASE_ACCESS_TOKEN_COOKIE, SUPABASE_REFRESH_TOKEN_COOKIE } from "@/lib/supabase-server";

const LOGIN_LIMIT = 5;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_WINDOW_SECONDS = LOGIN_WINDOW_MS / 1000;

function rateKey(value: string) {
  const secret = process.env.APP_SESSION_SECRET?.trim() || "sapen-member-login-rate-limit";
  return createHmac("sha256", secret).update(value).digest("hex");
}

async function authEmailExists(admin: ReturnType<typeof createSupabaseAdminClient>, email: string) {
  let page = 1;
  let found = false;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    found = data.users.some((user) => String(user.email || "").trim().toLowerCase() === email) || found;
    if (data.users.length < 1000) return found;
    page += 1;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const requestIp = getRequestIp(req);
    const previousAccessToken = typeof body.previousAccessToken === "string" ? body.previousAccessToken : "";
    if (body.mode === "register") {
      return NextResponse.json({ error: "Gunakan alur pendaftaran peserta umum." }, { status: 400 });
    }

    if (!email || !email.includes("@") || password.length < 4) {
      return NextResponse.json(
        { error: "Masukkan email yang valid dan kata sandi minimal 4 karakter." },
        { status: 400 }
      );
    }

    const emailLimit = checkApiRateLimit(`member-email:${rateKey(email)}`, LOGIN_LIMIT, LOGIN_WINDOW_MS);
    const ipLimit = checkApiRateLimit(`member-ip:${rateKey(requestIp)}`, LOGIN_LIMIT, LOGIN_WINDOW_MS);
    if (!emailLimit.allowed || !ipLimit.allowed) {
      const retryAfterSec = Math.max(emailLimit.retryAfterSec, ipLimit.retryAfterSec);
      const retryMinutes = Math.max(1, Math.ceil(retryAfterSec / 60));
      return NextResponse.json({ error: `Terlalu banyak percobaan. Coba lagi dalam ${retryMinutes} menit.` }, { status: 429, headers: { "Retry-After": String(retryAfterSec) } });
    }

    const adminReady = Boolean(getSupabaseProjectUrl() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
    let admin: ReturnType<typeof createSupabaseAdminClient> | null = null;
    if (adminReady) {
      try { admin = createSupabaseAdminClient(); } catch { admin = null; }
    }
    const sharedLimitAllowed = await checkEmailRateLimit(admin, email, requestIp, LOGIN_LIMIT, LOGIN_LIMIT, LOGIN_WINDOW_SECONDS);
    if (!sharedLimitAllowed) {
      const retryAfterSec = LOGIN_WINDOW_SECONDS;
      return NextResponse.json({ error: `Terlalu banyak percobaan. Coba lagi dalam ${Math.ceil(retryAfterSec / 60)} menit.` }, { status: 429, headers: { "Retry-After": String(retryAfterSec) } });
    }

    const authClient = createPublicSupabaseClient();
    if (!authClient) {
      return NextResponse.json({ error: "Layanan login belum tersedia." }, { status: 503 });
    }
    const { data: authData, error: authError } = await authClient.auth.signInWithPassword({ email, password });
    if (authError || !authData.user) {
      if (authError?.code === "email_not_confirmed" || authError?.message?.toLowerCase().includes("email not confirmed")) {
        return NextResponse.json({ error: "Email belum diverifikasi. Cek kotak masuk atau folder Spam.", errorKind: "verification", verificationRequired: true }, { status: 403 });
      }
      const invalidCredentials = authError?.code === "invalid_credentials" || authError?.message?.toLowerCase().includes("invalid login credentials");
      if (!invalidCredentials) {
        console.warn("[auth/member] Login tidak dapat diselesaikan", { code: authError?.code || "AUTH_FAILED" });
        return NextResponse.json({ error: "Login belum dapat diproses. Periksa koneksi lalu coba lagi." }, { status: 503 });
      }
      if (!admin) return NextResponse.json({ error: "Login belum dapat memeriksa status akun. Silakan coba lagi nanti." }, { status: 503 });
      try {
        if (!(await authEmailExists(admin, email))) {
          return NextResponse.json({ error: "Akun belum terdaftar. Silakan daftar terlebih dahulu.", errorKind: "unregistered" }, { status: 404 });
        }
      } catch (lookupError) {
        console.error("[auth/member] Pemeriksaan email gagal", { code: (lookupError as { code?: string })?.code || "AUTH_LOOKUP_FAILED" });
        return NextResponse.json({ error: "Login belum dapat memeriksa status akun. Silakan coba lagi nanti." }, { status: 503 });
      }
      return NextResponse.json({ error: "Kata sandi salah. Coba lagi atau atur ulang kata sandi.", errorKind: "password" }, { status: 401 });
    }
    if (!authData.user.email_confirmed_at) {
      return NextResponse.json({ error: "Email belum diverifikasi. Cek kotak masuk atau folder Spam.", errorKind: "verification", verificationRequired: true }, { status: 403 });
    }

    const profile = await authClient.from("profiles").select("full_name,role,origin_type").eq("id", authData.user.id).maybeSingle();
    const role = profile.data?.role || authData.user.user_metadata?.role;
    if (role !== "umum" && role !== "peserta" && role !== "tutor") {
      return NextResponse.json({ error: "Akun ini tidak dapat masuk melalui Peserta Umum." }, { status: 403 });
    }
    const authName = profile.data?.full_name || String(authData.user.user_metadata?.full_name || email.split("@")[0]);

    const isWargaAccount = profile.data?.origin_type === "warga" || authData.user.user_metadata?.origin_type === "warga_kode";
    const wargaId = typeof authData.user.user_metadata?.warga_id === "string" ? authData.user.user_metadata.warga_id : undefined;
    const activeSub = isWargaAccount ? null : await getActiveSubscriptionForEmail(email);
    const metadataRw = String(authData.user.user_metadata?.rw || "");
    const rw = ["RW 06", "RW 07", "RW 08"].includes(metadataRw) ? metadataRw as SessionPayload["rw"] : undefined;

    const session: SessionPayload = {
      id: isWargaAccount && wargaId ? wargaId : authData.user.id,
      authUserId: authData.user.id,
      name: authName,
      email,
      role,
      emailVerified: Boolean(authData.user.email_confirmed_at),
      lastActivityAt: Date.now(),
      origin: role === "tutor" ? "tutor" : isWargaAccount ? "warga_kode" : activeSub ? "luar_langganan" : "luar_belum_aktif",
      ...(isWargaAccount ? {
        wargaLegacyParticipantName: typeof authData.user.user_metadata?.warga_session_participant_name === "string" ? authData.user.user_metadata.warga_session_participant_name : undefined,
        wargaLegacyParticipantDeviceToken: typeof authData.user.user_metadata?.warga_session_participant_device_token === "string" ? authData.user.user_metadata.warga_session_participant_device_token : undefined,
      } : {}),
      ...(isWargaAccount ? { rw, rtRw: typeof authData.user.user_metadata?.rt_rw === "string" ? authData.user.user_metadata.rt_rw : undefined } : {}),
      expiresAt: activeSub?.expiresAt,
      watermarkText: `${authName} • ${email}`,
    };

    const res = NextResponse.json({
      ok: true,
      session,
      hasActiveSubscription: Boolean(activeSub),
    });
    await revokeSupabaseSession(req, authData.session?.access_token, previousAccessToken, authData.user.id);
    clearAuthCookies(res, req);
    res.cookies.set(SESSION_COOKIE_NAME, encodeSessionToken(session), sessionCookieOptions(session, isHttpsRequest(req)));
    if (authData.session?.access_token) {
      res.cookies.set(SUPABASE_ACCESS_TOKEN_COOKIE, authData.session.access_token, supabaseAccessCookieOptions(session, isHttpsRequest(req)));
    }
    if (authData.session?.refresh_token) {
      res.cookies.set(SUPABASE_REFRESH_TOKEN_COOKIE, authData.session.refresh_token, supabaseRefreshCookieOptions(session, isHttpsRequest(req)));
    }
    return res;
  } catch (err) {
    console.error("[auth/member] Login gagal diproses", { code: (err as { code?: string })?.code || "LOGIN_FAILED" });
    return NextResponse.json(
      { error: "Login belum dapat diproses. Periksa koneksi lalu coba lagi." },
      { status: 500 }
    );
  }
}
