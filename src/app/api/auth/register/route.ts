import { NextRequest, NextResponse } from "next/server";
import { readLocalDb, writeLocalDb } from "@/lib/db";
import { checkApiRateLimit, getRequestIp } from "@/lib/api-rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseProjectUrl } from "@/lib/supabase";
import { sendAppEmail } from "@/lib/email";
import { getSiteUrl } from "@/lib/site";

const EMAIL_ALREADY_REGISTERED = "Email ini sudah terdaftar. Silakan masuk atau atur ulang kata sandi.";

function isEmailConflict(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return message.includes("external_users_email_key") || message.includes("duplicate key") || message.includes("23505");
}

async function cleanOrphanedAccountRows(admin: ReturnType<typeof createSupabaseAdminClient>, email: string, newUserId: string) {
  const [{ data: externalRows, error: externalError }, { data: profileRows, error: profileError }] = await Promise.all([
    admin.from("external_users").select("id,email").ilike("email", email),
    admin.from("profiles").select("id,email").ilike("email", email),
  ]);
  if (externalError) throw externalError;
  if (profileError) throw profileError;

  const exactExternalRows = (externalRows || []).filter((row) => String(row.email || "").trim().toLowerCase() === email && String(row.id) !== newUserId);
  const exactProfileRows = (profileRows || []).filter((row) => String(row.email || "").trim().toLowerCase() === email && String(row.id) !== newUserId);
  const candidates = [...new Set([...exactExternalRows.map((row) => String(row.id)), ...exactProfileRows.map((row) => String(row.id))])];
  const orphanIds: string[] = [];

  for (const id of candidates) {
    // Non-UUID identifiers cannot exist in auth.users; UUIDs must return a definitive 404 before cleanup.
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
    if (!isUuid) {
      orphanIds.push(id);
      continue;
    }
    const { data, error } = await admin.auth.admin.getUserById(id);
    if (data.user) {
      if (String(data.user.email || "").trim().toLowerCase() === email) return { emailAlreadyRegistered: true as const };
      throw new Error("Email ini terkait dengan data akun aktif lain.");
    }
    if (Number((error as { status?: number } | null)?.status) !== 404) throw error || new Error("Status akun lama belum dapat diverifikasi.");
    orphanIds.push(id);
  }

  if (orphanIds.length) {
    const { data: enrollments, error: enrollmentsError } = await admin.from("enrollments").select("id,user_email").ilike("user_email", email);
    if (enrollmentsError) throw enrollmentsError;
    const orphanEnrollmentIds = (enrollments || []).filter((row) => String(row.user_email || "").trim().toLowerCase() === email).map((row) => String(row.id));
    if (orphanEnrollmentIds.length) {
      const { error } = await admin.from("enrollments").delete().in("id", orphanEnrollmentIds);
      if (error) throw error;
    }

    const profileIds = exactProfileRows.map((row) => String(row.id)).filter((id) => orphanIds.includes(id));
    if (profileIds.length) {
      const { error } = await admin.from("profiles").delete().in("id", profileIds);
      if (error) throw error;
    }
    const externalIds = exactExternalRows.map((row) => String(row.id)).filter((id) => orphanIds.includes(id));
    if (externalIds.length) {
      const { error } = await admin.from("external_users").delete().in("id", externalIds);
      if (error) throw error;
    }
  }
  return { emailAlreadyRegistered: false as const };
}

async function authEmailExists(admin: ReturnType<typeof createSupabaseAdminClient>, email: string): Promise<boolean> {
  const perPage = 1000;
  for (let page = 1; ; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    if (data.users.some((user) => String(user.email || "").trim().toLowerCase() === email)) return true;
    if (data.users.length < perPage) return false;
  }
}

export async function POST(request: NextRequest) {
  const limit = checkApiRateLimit(`register:${getRequestIp(request)}`, 5, 10 * 60 * 1000);
  if (!limit.allowed) return NextResponse.json({ error: "Terlalu banyak permintaan pendaftaran. Coba lagi nanti." }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } });
  try {
    const body = await request.json();
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");

    if (!name || !email || !email.includes("@") || password.length < 6) {
      return NextResponse.json({ error: "Lengkapi data dengan email valid dan password minimal 6 karakter." }, { status: 400 });
    }

    if (!getSupabaseProjectUrl() || !process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
      return NextResponse.json({ error: "Pendaftaran belum dapat diproses. Konfigurasi Supabase belum lengkap." }, { status: 503 });
    }

    const supabase = createSupabaseAdminClient();
    try {
      if (await authEmailExists(supabase, email)) return NextResponse.json({ error: EMAIL_ALREADY_REGISTERED }, { status: 409 });
    } catch (authLookupError) {
      console.error("[auth/register] Gagal memeriksa email Auth", { code: (authLookupError as { code?: string })?.code || "AUTH_LOOKUP_FAILED", message: authLookupError instanceof Error ? authLookupError.message : "Error Auth tidak diketahui." });
      return NextResponse.json({ error: "Email belum dapat diperiksa. Silakan coba lagi." }, { status: 503 });
    }
    const callbackUrl = new URL("/auth/callback?type=signup", `${getSiteUrl()}/`).toString();
    const { data, error } = await supabase.auth.admin.generateLink({
      type: "signup",
      email,
      password,
      options: { redirectTo: callbackUrl, data: { full_name: name, role: "umum" } },
    });

    if (error) {
      const message = `${error.message} ${error.code || ""}`.toLowerCase();
      if (message.includes("already") || message.includes("registered") || message.includes("exists") || error.code === "user_already_exists") {
        return NextResponse.json({ error: EMAIL_ALREADY_REGISTERED }, { status: 409 });
      }
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (!data.user || !data.properties?.action_link) return NextResponse.json({ error: "Pendaftaran gagal." }, { status: 500 });

    let cleanup: Awaited<ReturnType<typeof cleanOrphanedAccountRows>>;
    try {
      cleanup = await cleanOrphanedAccountRows(supabase, email, data.user.id);
    } catch (cleanupError) {
      console.error("[auth/register] Gagal membersihkan data akun yatim", {
        code: (cleanupError as { code?: string })?.code || "ACCOUNT_CLEANUP_FAILED",
        message: cleanupError instanceof Error ? cleanupError.message : "Error Supabase tidak diketahui.",
      });
      await supabase.auth.admin.deleteUser(data.user.id);
      return NextResponse.json({ error: "Data akun lama belum dapat dibersihkan. Silakan coba lagi nanti." }, { status: 503 });
    }
    if (cleanup.emailAlreadyRegistered) {
      await supabase.auth.admin.deleteUser(data.user.id);
      return NextResponse.json({ error: EMAIL_ALREADY_REGISTERED }, { status: 409 });
    }

    const db = await readLocalDb();

    const { error: profileError } = await supabase.from("profiles").insert({
      id: data.user.id,
      email,
      full_name: name,
      role: "umum",
      origin_type: "luar",
    });

    if (profileError) {
      console.error("[auth/register] Gagal menyimpan profile", { code: profileError.code, message: profileError.message });
      await supabase.auth.admin.deleteUser(data.user.id);
      return NextResponse.json({ error: profileError.code === "23505" ? EMAIL_ALREADY_REGISTERED : "Data profil belum dapat disimpan. Silakan coba lagi." }, { status: profileError.code === "23505" ? 409 : 500 });
    }

    try {
      db.externalUsers.push({
        id: data.user.id,
        name,
        email,
        passwordHash: "",
        createdAt: data.user.created_at || new Date().toISOString(),
      });
      await writeLocalDb(db);
    } catch (saveError) {
      await supabase.from("profiles").delete().eq("id", data.user.id);
      await supabase.auth.admin.deleteUser(data.user.id);
      return NextResponse.json({ error: isEmailConflict(saveError) ? EMAIL_ALREADY_REGISTERED : "Data akun belum dapat disimpan. Silakan coba lagi." }, { status: isEmailConflict(saveError) ? 409 : 500 });
    }

    try {
      await sendAppEmail({ to: email, subject: "Verifikasi email akun Sapen English", heading: "Verifikasi email Anda", intro: `Halo ${name}, klik tombol berikut untuk mengaktifkan akun Anda.`, actionUrl: data.properties.action_link, actionLabel: "Verifikasi email" });
    } catch {
      db.externalUsers = db.externalUsers.filter((user) => user.id !== data.user?.id);
      await writeLocalDb(db).catch(() => undefined);
      await supabase.from("profiles").delete().eq("id", data.user.id);
      await supabase.auth.admin.deleteUser(data.user.id);
      return NextResponse.json({ error: "Layanan email belum siap. Akun belum dibuat; silakan coba lagi nanti." }, { status: 503 });
    }

    // Return no auth session; the user signs in manually on /masuk.
    return NextResponse.json({ ok: true, message: "Akun dibuat. Cek email Anda untuk verifikasi." }, { status: 201 });
  } catch (error) {
    console.error("[auth/register] Pendaftaran gagal", { code: (error as { code?: string })?.code || "REGISTER_FAILED", message: error instanceof Error ? error.message : "Error tidak diketahui." });
    return NextResponse.json({ error: "Gagal memproses pendaftaran." }, { status: 500 });
  }
}
