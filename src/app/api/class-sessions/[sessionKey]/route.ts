import { NextResponse } from "next/server";
import { getServerSession, getSessionWithGuestContext, GUEST_SESSION_COOKIE_NAME, SESSION_COOKIE_NAME, encodeSessionToken, guestSessionCookieOptions, sessionCookieOptions } from "@/lib/auth";
import { readLocalDb } from "@/lib/db";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import type { SessionPayload } from "@/lib/types";
import { isHttpsRequest } from "@/lib/request-security";
import type { NextRequest } from "next/server";
import { resolveGuestEntry } from "@/lib/class-session";
import { closeExpiredClassSessions } from "@/lib/close-expired-class-sessions";
import { getRequestIp } from "@/lib/api-rate-limit";
import { getIpFailureLimitStatus, rateLimitResponse, recordIpFailure } from "@/lib/ip-failure-rate-limit";
import { clearClassSessionAccessCookie, getClassSessionAccessContext, setClassSessionAccessCookie } from "@/lib/class-session-access";
import { mapSessionJoinError, resolveParticipant } from "@/lib/class-session-participant";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { SupabaseClient } from "@supabase/supabase-js";

async function getPublicSession(request: NextRequest, context: { params: Promise<{ code: string }> }) {
  await closeExpiredClassSessions();
  const { code: rawCode } = await context.params;
  const code = rawCode.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const session = await getSessionWithGuestContext();
  const staff = Boolean(session && ["admin", "pengurus", "developer", "tutor"].includes(session.role));
  const viewerType = staff ? "staff" : session?.role === "guest" ? "guest" : session ? "regular" : "visitor";
  const participant = resolveParticipant(session);
  const participantKind = participant.participantType;
  const supabase = await getSupabaseServerClient();
  if (staff && supabase) {
    const { data, error } = await supabase.rpc("get_class_session_info", { p_code: code });
    const row = Array.isArray(data) ? data[0] : data;
    if (error || !row) return NextResponse.json({ error: "Kode sesi tidak ditemukan." }, { status: 404 });
    return NextResponse.json({ session: { id: row.id, code: row.code, title: row.title, status: row.status, viewerType: "staff", staffHref: `/admin?tab=sessions&view=aktif&sessionId=${encodeURIComponent(row.id)}` } });
  }
  if (supabase) {
    const registrationId = session?.guestSessionId && session.guestRegistrationId ? session.guestRegistrationId : null;
    if (registrationId) {
      if (!session) {
        return NextResponse.json({ error: "Sesi peserta tidak ditemukan. Silakan masuk kembali." }, { status: 401 });
      }
      const { data, error } = await supabase.rpc("get_guest_class_session", { p_code: code, p_registration_id: registrationId });
      const guestData = Array.isArray(data) ? data[0] : data;
      if (!error && guestData) {
        const { data: linkedGame } = await supabase.from("class_session_games").select("live_pin,live_status").eq("session_id", guestData.id).not("live_pin", "is", null).or("live_status.is.null,live_status.neq.closed").limit(1).maybeSingle();
        const { data: guestClass } = guestData.registration_status === "approved" && guestData.class_id
          ? await supabase.from("classes").select("slug,is_published").eq("id", guestData.class_id).maybeSingle()
          : { data: null };
        const classSlug = guestClass?.is_published ? guestClass.slug : undefined;
        if (guestData.id !== session.guestSessionId) return NextResponse.json({ error: "Pendaftaran ini tidak terhubung ke sesi yang sedang dibuka." }, { status: 404 });
        const response = NextResponse.json({ session: { id: guestData.id, code: guestData.code, title: guestData.title, status: guestData.status, registrationStatus: guestData.registration_status, classId: guestData.class_id, classTitle: guestData.class_title, classSlug, startsAt: guestData.starts_at, activeGamePin: guestData.status === "open" && linkedGame?.live_status !== "closed" ? linkedGame?.live_pin || null : null, participantName: session.name || "Guest", participantKind: guestData.participant_type || participantKind, canAttendAsMember: guestData.participant_type === "resident", viewerType: session.role === "guest" ? "guest" : "regular" } });
        if (classSlug) {
          const updated: SessionPayload = { ...session, guestClassHref: `/kelas/${encodeURIComponent(classSlug)}` };
          const cookieName = session.role === "guest" ? GUEST_SESSION_COOKIE_NAME : SESSION_COOKIE_NAME;
          response.cookies.set(cookieName, encodeSessionToken(updated), session.role === "guest" ? guestSessionCookieOptions(isHttpsRequest(request)) : sessionCookieOptions(updated, isHttpsRequest(request)));
        }
        return response;
      }
      // Keep the attendee on the pending screen if the summary RPC is stale or unavailable.
      const [{ data: guest }, { data: parent }] = await Promise.all([
        supabase.from("class_session_guests").select("id,session_id,full_name,status,participant_type").eq("id", registrationId).eq("session_id", session.guestSessionId ?? "").maybeSingle(),
        supabase.from("class_sessions").select("id,code,title,status,class_id,starts_at").eq("id", session.guestSessionId ?? "").eq("code", code).maybeSingle(),
      ]);
      if (guest && parent) {
        const { data: klass } = guest.status === "approved" && parent.class_id
          ? await supabase.from("classes").select("title,slug,is_published").eq("id", parent.class_id).maybeSingle()
          : { data: null };
        const classSlug = klass?.is_published ? klass.slug : undefined;
        const response = NextResponse.json({ session: { id: parent.id, code: parent.code, title: parent.title, status: parent.status, registrationStatus: guest.status, classId: parent.class_id, classTitle: klass?.title, classSlug, startsAt: parent.starts_at, participantName: guest.full_name, participantKind: guest.participant_type || participantKind, canAttendAsMember: guest.participant_type === "resident", viewerType: session.role === "guest" ? "guest" : "regular" } });
        if (classSlug) {
          const updated: SessionPayload = { ...session, guestClassHref: `/kelas/${encodeURIComponent(classSlug)}` };
          const cookieName = session.role === "guest" ? GUEST_SESSION_COOKIE_NAME : SESSION_COOKIE_NAME;
          response.cookies.set(cookieName, encodeSessionToken(updated), session.role === "guest" ? guestSessionCookieOptions(isHttpsRequest(request)) : sessionCookieOptions(updated, isHttpsRequest(request)));
        }
        return response;
      }
      return NextResponse.json({ error: "Status pendaftaran belum dapat dimuat. Coba periksa kembali sebentar lagi." }, { status: 503 });
    }
    if (session?.guestSessionId && session.guestRegistrationId) {
      const [{ data: guest }, { data: parent }] = await Promise.all([
        supabase.from("class_session_guests").select("id,session_id,full_name,status,participant_type").eq("id", session.guestRegistrationId).eq("session_id", session.guestSessionId).maybeSingle(),
        supabase.from("class_sessions").select("id,code,title,status,class_id,starts_at").eq("id", session.guestSessionId).eq("code", code).maybeSingle(),
      ]);
      if (guest && parent) {
        const { data: klass } = parent.class_id ? await supabase.from("classes").select("title,slug,is_published").eq("id", parent.class_id).maybeSingle() : { data: null };
        return NextResponse.json({ session: { id: parent.id, code: parent.code, title: parent.title, status: parent.status, registrationStatus: guest.status, classId: parent.class_id, classTitle: klass?.title, classSlug: klass?.is_published ? klass.slug : undefined, startsAt: parent.starts_at, participantName: guest.full_name, participantKind: guest.participant_type || participantKind, canAttendAsMember: guest.participant_type === "resident", viewerType: "regular" } });
      }
      return NextResponse.json({ error: "Status pendaftaran warga belum dapat dimuat. Coba periksa kembali sebentar lagi." }, { status: 503 });
    }
    if (session?.guestSessionId) {
      const { data, error } = await supabase.rpc("get_member_class_session", { p_code: code, p_participant_key: resolveParticipant(session).participantKey });
      const memberData = Array.isArray(data) ? data[0] : data;
      if (!error && memberData?.id === session.guestSessionId) return NextResponse.json({ session: { ...memberData, registrationStatus: "approved", viewerType: "regular" } });
    }
    const { data, error } = await supabase.rpc("get_class_session_info", { p_code: code });
    const row = Array.isArray(data) ? data[0] : data;
    if (error || !row) return NextResponse.json({ error: "Kode sesi tidak ditemukan." }, { status: 404 });
    return NextResponse.json({ session: { id: row.id, code: row.code, title: row.title, status: row.status, requireApproval: row.require_approval, attendeeCount: row.attendee_count, classId: row.class_id, classTitle: row.class_title, classSlug: row.class_slug, startsAt: row.starts_at, canAttendAsMember: Boolean(session?.origin === "warga_kode"), participantKind, canEditSessionName: Boolean(session?.origin === "warga_kode" && !session.email), participantName: session?.name, viewerType, ...(staff ? { staffHref: `/admin?tab=sessions&view=aktif&sessionId=${encodeURIComponent(row.id)}` } : {}) } });
  }
  const db = await readLocalDb();
  const local = db.classSessions?.find((item) => item.code === code);
  if (staff && local) return NextResponse.json({ session: { id: local.id, code: local.code, title: local.title, status: local.status, viewerType: "staff", staffHref: `/admin?tab=sessions&view=aktif&sessionId=${encodeURIComponent(local.id)}` } });
  if (!local) return NextResponse.json({ error: "Kode sesi tidak ditemukan." }, { status: 404 });
  if (session?.guestSessionId === local.id && session.guestRegistrationId) {
      const guest = db.classSessionGuests?.find((item) => item.id === session.guestRegistrationId && item.sessionId === local.id);
    if (guest) {
      const linkedGame = db.classSessionGames?.find((item) => item.sessionId === local.id && item.livePin && item.liveStatus !== "closed");
      const guestClass = db.classes?.find((item) => item.id === local.classId && item.isPublished);
      const classSlug = guestClass?.slug;
      const response = NextResponse.json({ session: { id: local.id, code: local.code, title: local.title, status: local.status, registrationStatus: guest.status, classId: local.classId, classTitle: db.classes?.find((item) => item.id === local.classId)?.title, classSlug, activeGamePin: local.status === "open" ? linkedGame?.livePin || null : null, participantName: guest.name || session.name, participantKind: guest.participantType || participantKind, canAttendAsMember: guest.participantType === "resident", viewerType: session.role === "guest" ? "guest" : "regular" } });
      if (guest.status === "approved" && classSlug) {
        const updated: SessionPayload = { ...session, guestClassHref: `/kelas/${encodeURIComponent(classSlug)}` };
        const cookieName = session.role === "guest" ? GUEST_SESSION_COOKIE_NAME : SESSION_COOKIE_NAME;
        response.cookies.set(cookieName, encodeSessionToken(updated), session.role === "guest" ? guestSessionCookieOptions(isHttpsRequest(request)) : sessionCookieOptions(updated, isHttpsRequest(request)));
      }
      return response;
    }
  }
  if (session?.guestSessionId === local.id && db.classSessionAttendance?.some((item) => item.sessionId === local.id && item.participantKey === resolveParticipant(session).participantKey)) {
    return NextResponse.json({ session: { id: local.id, code: local.code, title: local.title, status: local.status, registrationStatus: "approved", classId: local.classId, classTitle: db.classes?.find((item) => item.id === local.classId)?.title, classSlug: db.classes?.find((item) => item.id === local.classId)?.slug, viewerType: "regular" } });
  }
  return NextResponse.json({ session: { id: local.id, code: local.code, title: local.title, status: local.status, requireApproval: local.requireApproval, classId: local.classId, classTitle: db.classes?.find((item) => item.id === local.classId)?.title, classSlug: db.classes?.find((item) => item.id === local.classId)?.slug, canAttendAsMember: Boolean(session?.origin === "warga_kode"), participantKind, canEditSessionName: Boolean(session?.origin === "warga_kode" && !session.email), participantName: session?.name, viewerType, ...(staff ? { staffHref: `/admin?tab=sessions&view=aktif&sessionId=${encodeURIComponent(local.id)}` } : {}) } });
}

async function joinPublicSession(request: Request, context: { params: Promise<{ code: string }> }) {
  const { code: rawCode } = await context.params;
  const code = rawCode.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const current = await getServerSession();
  const currentIdentity = resolveParticipant(current);
  const supabase = await getSupabaseServerClient();
  const staff = Boolean(current && currentIdentity.isStaff);
  if (staff) return NextResponse.json({ error: "Pengelola sesi tidak perlu bergabung sebagai peserta.", redirectTo: "/admin?tab=sessions&view=aktif" }, { status: 403 });
  const eligibleAccount = Boolean(current && (current.origin === "warga_kode" || ["member", "peserta", "umum"].includes(current.role)));
  const participantType = eligibleAccount && currentIdentity.participantType !== "guest" ? currentIdentity.participantType : null;
  if (current && !participantType) return NextResponse.json({ error: "Akun ini tidak dapat bergabung sebagai peserta sesi." }, { status: 403 });
  const guestFailure = (status: number, error: string) => NextResponse.json({ error }, { status });
  if (!/^[A-Z0-9]{6}$/.test(code)) return guestFailure(400, "Kode sesi tidak valid. Periksa kembali kode dari pengelola.");
  if (supabase) {
    const { data, error } = await supabase.rpc("get_class_session_info", { p_code: code });
    const row = Array.isArray(data) ? data[0] : data;
    if (error) return NextResponse.json({ error: "Server sedang mengalami kendala. Coba lagi beberapa saat." }, { status: 503 });
    if (!row) return guestFailure(404, "Kode sesi tidak ditemukan. Periksa kembali kode dari pengelola.");
    if (row.status !== "open") return guestFailure(410, "Sesi sudah ditutup. Pendaftaran tidak lagi tersedia.");
    if (row.starts_at && new Date(row.starts_at).getTime() > Date.now()) return guestFailure(425, "Sesi belum dibuka sesuai jadwal.");
  } else {
    const db = await readLocalDb();
    const local = db.classSessions?.find((item) => item.code === code);
    if (!local) return guestFailure(404, "Kode sesi tidak ditemukan. Periksa kembali kode dari pengelola.");
    if (local.status !== "open") return guestFailure(410, "Sesi sudah ditutup. Pendaftaran tidak lagi tersedia.");
    if (local.startsAt && new Date(local.startsAt).getTime() > Date.now()) return guestFailure(425, "Sesi belum dibuka sesuai jadwal.");
  }

  const { validateGuestRegistration } = await import("@/lib/class-session");
  const body = await request.json().catch(() => ({}));
  const payloadCode = String(body.code ?? code).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (payloadCode !== code) return guestFailure(400, "Kode sesi pada formulir tidak sesuai dengan halaman ini.");
  // RW-code users stay on the account-session path even if their role label changes.
  // Session approval is attached to their existing account token; it must never mint a Guest token.
  const deviceToken = current?.origin === "warga_kode" ? current.participantDeviceToken || crypto.randomUUID() : undefined;
  const identity = resolveParticipant(current, { displayName: String(body.name || ""), deviceToken });
  const isAccountParticipant = Boolean(current && identity.kind !== "guest");
  const isRegularAccount = identity.kind === "regular";
  if (!isRegularAccount && body.consent !== true) return guestFailure(400, "Setujui penggunaan data untuk pendaftaran dan presensi terlebih dahulu.");
  const usesAccountName = identity.kind === "regular" || identity.kind === "warga_akun_permanen";
  const guest = validateGuestRegistration(usesAccountName && current ? current.name : body.name, usesAccountName ? "" : body.whatsapp);
  if (!guest) return guestFailure(400, isRegularAccount ? "Nama akun belum tersedia. Perbarui profil sebelum bergabung." : "Periksa nama (2–80 karakter) dan pastikan nomor WhatsApp berisi 9–15 digit jika diisi.");
  const participantName = usesAccountName && current ? current.name : guest.name;
  if (isAccountParticipant && current) {
    let sessionId = "";
    let title = "";
    let registrationId: string | undefined;
    let memberStatus: "pending" | "approved" = "approved";
    const participantKey = identity.participantKey;
    if (supabase) {
      let rpcError: { code?: string; message?: string } | null = null;
      let memberRow: { registration_id?: string | null; session_id: string; session_title: string; registration_status: string } | null = null;
      try {
        const userSessionClient = identity.kind === "regular" ? await getSupabaseServerClient({ userSession: true }) : supabase;
        if (!userSessionClient) throw Object.assign(new Error("Authenticated Supabase session unavailable"), { code: "AUTH_SESSION_REQUIRED" });
        const { data, error } = await userSessionClient.rpc("register_class_session_member", {
          p_code: code,
          p_user_id: identity.userId,
          p_participant_type: identity.participantType,
          p_participant_key: identity.legacyParticipantKey ? `${participantKey}|${identity.legacyParticipantKey}` : participantKey,
          p_name: participantName,
          p_whatsapp: identity.kind === "warga_kode" ? (guest.whatsapp || null) : null,
        });
        rpcError = error;
        memberRow = Array.isArray(data) ? data[0] || null : data || null;
      } catch (error) {
        const cause = error as { code?: string; message?: string };
        rpcError = { code: cause.code || "SERVICE_ROLE_UNAVAILABLE", message: cause.message || "Service role client unavailable" };
      }
      if (rpcError || !memberRow) {
        const { data: failedSession } = await supabase.from("class_sessions").select("id").eq("code", code).maybeSingle();
        const message = rpcError?.message || "";
        const diagnosticMessage = message
          .replace(/Key \([^)]+\)=\([^)]*\)/gi, "Key ([kolom])=([disamarkan])")
          .replace(/'[^']*'/g, "'[disamarkan]'")
          .slice(0, 240);
        console.error("[RPC register_class_session_member] gagal", {
          id: memberRow?.session_id ?? failedSession?.id ?? null,
          result: rpcError ? "error" : "empty",
          code: rpcError?.code || "EMPTY_RESULT",
          message: diagnosticMessage || "RPC tidak mengembalikan data.",
        });
        const mapped = mapSessionJoinError(rpcError?.code, message);
        return NextResponse.json({ error: mapped.message }, { status: mapped.status });
      }
      registrationId = memberRow.registration_id || undefined;
      sessionId = memberRow.session_id;
      title = memberRow.session_title;
      memberStatus = memberRow.registration_status === "pending" ? "pending" : "approved";
    } else {
      const db = await readLocalDb();
      const target = db.classSessions?.find((item) => item.code === code && item.status === "open");
      if (!target) return guestFailure(404, "Kode sesi tidak ditemukan. Periksa kembali kode dari pengelola.");
      if (target.startsAt && new Date(target.startsAt).getTime() > Date.now()) return guestFailure(425, "Sesi belum dibuka sesuai jadwal.");
      sessionId = target.id;
      title = target.title;
      memberStatus = target.requireApproval ? "pending" : "approved";
      const attendance = db.classSessionAttendance ||= [];
      if (memberStatus === "pending") {
        const guests = db.classSessionGuests ||= [];
        let existing = guests.find((item) => item.sessionId === sessionId && item.participantKey === participantKey);
        if (!existing) {
          existing = { id: crypto.randomUUID(), sessionId, name: participantName, whatsapp: guest.whatsapp, status: "pending", registeredAt: new Date().toISOString(), participantType: identity.participantType, participantKey, userId: identity.userId || undefined };
          guests.push(existing);
        }
        registrationId = existing.id;
      } else {
        const existing = attendance.find((row) => row.sessionId === sessionId && row.participantKey === participantKey);
        const attendanceType = identity.participantType;
        if (existing) { existing.participantName = participantName; existing.participantType = attendanceType; }
        else attendance.push({ id: crypto.randomUUID(), sessionId, participantKey, participantName, participantType: attendanceType, attendedAt: new Date().toISOString() });
      }
      const { writeLocalDb } = await import("@/lib/db"); await writeLocalDb(db);
    }
    let guestClassHref: string | undefined;
    if (memberStatus === "approved") {
      if (supabase) {
        const { data: target } = await supabase.from("class_sessions").select("class_id").eq("id", sessionId).maybeSingle();
        if (target?.class_id) {
          const { data: klass } = await supabase.from("classes").select("slug,is_published").eq("id", target.class_id).maybeSingle();
          if (klass?.is_published && klass.slug) guestClassHref = "/kelas/" + encodeURIComponent(klass.slug);
        }
      } else {
        const db = await readLocalDb();
        const target = db.classSessions?.find((item) => item.id === sessionId);
        const klass = db.classes?.find((item) => item.id === target?.classId && item.isPublished);
        if (klass) guestClassHref = "/kelas/" + encodeURIComponent(klass.slug || klass.id);
      }
    }
    const updatedMember: SessionPayload = { ...current, ...(identity.kind === "warga_kode" ? { participantDeviceToken: deviceToken } : {}), name: participantName, guestSessionId: sessionId, guestRegistrationId: memberStatus === "pending" ? registrationId : undefined, guestClassHref, lastActivityAt: Date.now() };
    const response = NextResponse.json({ ok: true, status: memberStatus, sessionId, title, participantType: identity.participantType, participantName });
    if (memberStatus === "approved") setClassSessionAccessCookie(response, { sessionId, participantKey, participantType: identity.participantType, userId: identity.userId }, isHttpsRequest(request));
    response.cookies.set(SESSION_COOKIE_NAME, encodeSessionToken(updatedMember), sessionCookieOptions(updatedMember, isHttpsRequest(request)));
    return response;
  }
  let result: { registrationId: string; sessionId: string; title: string; status: "pending" | "approved" | "rejected" } | null = null;
  if (supabase) {
    const { data, error } = await supabase.rpc("register_class_session_guest", { p_code: code, p_name: guest.name, p_whatsapp: guest.whatsapp });
    let row = Array.isArray(data) ? data[0] : data;
    let rpcError = error;
    if (error?.code === "42702") {
      console.warn("[class-session guest registration] RPC ambiguity; using direct Supabase fallback", { sessionCode: code, rpcCode: error.code });
      const { data: target, error: targetError } = await supabase
        .from("class_sessions")
        .select("id, code, title, status, starts_at, require_approval")
        .eq("code", code)
        .maybeSingle();
      if (targetError) throw new Error(`Tidak dapat memeriksa sesi untuk fallback: ${targetError.message}`);
      if (!target || target.status !== "open") return NextResponse.json({ ok: false, error: "Sesi sudah ditutup atau kode tidak ditemukan." }, { status: 410 });
      if (target.starts_at && new Date(target.starts_at).getTime() > Date.now()) return NextResponse.json({ ok: false, error: "Sesi belum dibuka sesuai jadwal." }, { status: 425 });

      const fallbackStatus = target.require_approval ? "pending" : "approved";
      const { data: savedGuest, error: guestError } = await supabase
        .from("class_session_guests")
      .upsert({ session_id: target.id, full_name: guest.name, whatsapp: guest.whatsapp || null, status: fallbackStatus }, { onConflict: "session_id,whatsapp" })
        .select("id, status")
        .single();
      if (guestError || !savedGuest) throw new Error(`Pendaftaran tamu belum tersimpan: ${guestError?.message || "data peserta tidak dikembalikan"}`);
      const guestIdentity = resolveParticipant(null, { displayName: guest.name, guestRegistrationId: savedGuest.id });

      if (savedGuest.status === "approved") {
        const { error: attendanceError } = await supabase
          .from("class_session_attendance")
          .upsert({ session_id: target.id, participant_key: guestIdentity.participantKey, participant_name: guest.name, participant_type: guestIdentity.participantType, guest_registration_id: savedGuest.id }, { onConflict: "session_id,participant_key" });
        if (attendanceError) throw new Error(`Pendaftaran tersimpan tetapi presensi belum tercatat: ${attendanceError.message}`);
      }
      row = { registration_id: savedGuest.id, session_id: target.id, session_title: target.title, registration_status: savedGuest.status };
      rpcError = null;
    }
    if (rpcError || !row) {
      const message = rpcError?.message || "";
      const diagnostic = rpcError ? { code: rpcError.code, message: rpcError.message, details: rpcError.details, hint: rpcError.hint } : { message: "RPC pendaftaran tidak mengembalikan data." };
      console.error("[class-session guest registration] Supabase RPC failed", { sessionCode: code, ...diagnostic });
      const mapped = mapSessionJoinError(rpcError?.code, message);
      const statusCode = rpcError ? mapped.status : 502;
      const friendly = rpcError ? mapped.message : "Pendaftaran belum tersimpan karena kendala server. Coba lagi beberapa saat atau hubungi pengelola.";
      return guestFailure(statusCode, friendly);
    } else {
      result = { registrationId: row.registration_id, sessionId: row.session_id, title: row.session_title, status: row.registration_status };
    }
  } else {
    const db = await readLocalDb(); const local = db.classSessions?.find((item) => item.code === code && item.status === "open");
    if (!local) return guestFailure(404, "Kode sesi tidak ditemukan. Periksa kembali kode dari pengelola.");
    const attendance = db.classSessionAttendance ||= []; const guests = db.classSessionGuests ||= [];
    const entryState = resolveGuestEntry(local.status, local.requireApproval);
    if (entryState === "closed") return guestFailure(410, "Sesi sudah ditutup. Pendaftaran tidak lagi tersedia.");
    const status = entryState;
    let existing = guest.whatsapp ? guests.find((item) => item.sessionId === local.id && item.whatsapp === guest.whatsapp) : undefined;
    if (!existing) { existing = { id: crypto.randomUUID(), sessionId: local.id, name: guest.name, whatsapp: guest.whatsapp, status, registeredAt: new Date().toISOString() }; guests.push(existing); }
    else { existing.name = guest.name; }
    const guestIdentity = resolveParticipant(null, { displayName: existing.name, guestRegistrationId: existing.id });
    if (existing.status === "approved" && !attendance.some((item) => item.guestRegistrationId === existing?.id)) attendance.push({ id: crypto.randomUUID(), sessionId: local.id, participantKey: guestIdentity.participantKey, participantName: existing.name, participantType: guestIdentity.participantType, guestRegistrationId: existing.id, whatsapp: existing.whatsapp, attendedAt: new Date().toISOString() });
    const { writeLocalDb } = await import("@/lib/db"); await writeLocalDb(db);
    result = { registrationId: existing.id, sessionId: local.id, title: local.title, status: existing.status };
  }
  let guestClassHref: string | undefined;
  if (result.status === "approved") {
    if (supabase) {
      const { data: parent } = await supabase.from("class_sessions").select("class_id").eq("id", result.sessionId).maybeSingle();
      if (parent?.class_id) {
        const { data: guestClass } = await supabase.from("classes").select("slug,is_published").eq("id", parent.class_id).maybeSingle();
        if (guestClass?.is_published && guestClass.slug) guestClassHref = `/kelas/${encodeURIComponent(guestClass.slug)}`;
      }
    } else {
      const db = await readLocalDb();
      const parent = db.classSessions?.find((item) => item.id === result?.sessionId);
      const guestClass = db.classes?.find((item) => item.id === parent?.classId && item.isPublished);
      if (guestClass) guestClassHref = `/kelas/${encodeURIComponent(guestClass.slug || guestClass.id)}`;
    }
  }
  const guestSession: SessionPayload = { id: result.registrationId, name: guest.name, role: "guest", origin: "guest", lastActivityAt: Date.now(), guestRegistrationId: result.registrationId, guestSessionId: result.sessionId, guestClassHref, watermarkText: guest.name };
  let activeGamePin: string | null = null;
  if (result.status === "approved") {
    if (supabase) {
      const { data: liveGame } = await supabase.from("class_session_games").select("live_pin,live_status").eq("session_id", result.sessionId).not("live_pin", "is", null).or("live_status.is.null,live_status.neq.closed").limit(1).maybeSingle();
      if (liveGame?.live_status !== "closed") activeGamePin = liveGame?.live_pin || null;
    } else {
      const db = await readLocalDb();
      activeGamePin = db.classSessionGames?.find((item) => item.sessionId === result?.sessionId && item.livePin && item.liveStatus !== "closed")?.livePin || null;
    }
  }
  const response = NextResponse.json({ ok: true, title: result.title, status: result.status, sessionId: result.sessionId, activeGamePin, participantName: guest.name }, { status: 200 });
  if (result.status === "approved") {
    const guestIdentity = resolveParticipant(null, { displayName: guest.name, guestRegistrationId: result.registrationId });
    setClassSessionAccessCookie(response, { sessionId: result.sessionId, registrationId: result.registrationId, participantKey: guestIdentity.participantKey, participantType: guestIdentity.participantType }, isHttpsRequest(request));
  }
  response.cookies.set(GUEST_SESSION_COOKIE_NAME, encodeSessionToken(guestSession), guestSessionCookieOptions(isHttpsRequest(request)));
  return response;
}

import { DELETE as deleteTutorSession, GET as getTutorSession, PATCH as updateTutorSession } from "./admin-route";

export async function GET(request: NextRequest, context: { params: Promise<{ sessionKey: string }> }) {
  const { sessionKey } = await context.params;
  if (/^[A-Z0-9]{6}$/i.test(sessionKey)) {
    const ip = getRequestIp(request);
    let limiter: SupabaseClient | null = null;
    try { limiter = createSupabaseAdminClient(); } catch { /* Keep a process-local fallback. */ }
    const rateLimitScope = "class-session";
    const limit = await getIpFailureLimitStatus(limiter, rateLimitScope, ip);
    if (!limit.allowed) {
      const result = rateLimitResponse(limit.retryAfterSec);
      return NextResponse.json({ error: result.error }, { status: 429, headers: { "Retry-After": String(result.retryAfterSec) } });
    }
    const response = await getPublicSession(request, { params: Promise.resolve({ code: sessionKey }) });
    const session = await getSessionWithGuestContext();
    const accessCookie = await getClassSessionAccessContext();
    if (session?.guestSessionId || accessCookie) {
      const { getApprovedActiveClassSession } = await import("@/lib/active-class-session");
      const access = await getApprovedActiveClassSession(session);
      if (access) {
        if (session) {
          const identity = resolveParticipant(session);
          setClassSessionAccessCookie(response, { sessionId: access.sessionId, registrationId: session.guestRegistrationId, participantKey: identity.participantKey, participantType: identity.participantType, userId: identity.userId }, isHttpsRequest(request));
        } else if (accessCookie) {
          setClassSessionAccessCookie(response, { sessionId: access.sessionId, registrationId: accessCookie.guestRegistrationId, participantKey: accessCookie.classSessionParticipantKey || accessCookie.id, participantType: accessCookie.classSessionParticipantType || "guest", userId: accessCookie.authUserId }, isHttpsRequest(request));
        }
      } else clearClassSessionAccessCookie(response, isHttpsRequest(request));
    }
    if (response.status >= 400 && response.status < 500) {
      const recorded = await recordIpFailure(limiter, rateLimitScope, ip);
      if (!recorded.allowed) {
        const result = rateLimitResponse(recorded.retryAfterSec);
        return NextResponse.json({ error: result.error }, { status: 429, headers: { "Retry-After": String(result.retryAfterSec) } });
      }
    }
    return response;
  }
  return getTutorSession(request, { params: Promise.resolve({ id: sessionKey }) });
}

export async function POST(request: Request, context: { params: Promise<{ sessionKey: string }> }) {
  const { sessionKey } = await context.params;
  const ip = getRequestIp(request);
  let limiter: SupabaseClient | null = null;
  try { limiter = createSupabaseAdminClient(); } catch { /* Keep a process-local fallback. */ }
  const rateLimitScope = "class-session";
  const limit = await getIpFailureLimitStatus(limiter, rateLimitScope, ip);
  if (!limit.allowed) {
    const result = rateLimitResponse(limit.retryAfterSec);
    return NextResponse.json({ error: result.error }, { status: 429, headers: { "Retry-After": String(result.retryAfterSec) } });
  }
  try {
    const response = await joinPublicSession(request, { params: Promise.resolve({ code: sessionKey }) });
    if (response.status >= 400 && response.status < 500) {
      const recorded = await recordIpFailure(limiter, rateLimitScope, ip);
      if (!recorded.allowed) {
        const result = rateLimitResponse(recorded.retryAfterSec);
        return NextResponse.json({ error: result.error }, { status: 429, headers: { "Retry-After": String(result.retryAfterSec) } });
      }
    }
    return response;
  } catch (reason) {
    const diagnostic = reason instanceof Error ? { name: reason.name, message: reason.message } : { message: String(reason) };
    console.error("[class-session guest registration] Request failed", { sessionCode: sessionKey.toUpperCase(), ...diagnostic });
    return NextResponse.json({ ok: false, error: "Server belum dapat menyimpan pendaftaran. Coba lagi beberapa saat.", ...(process.env.NODE_ENV !== "production" ? { diagnostic } : {}) }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ sessionKey: string }> }) {
  const { sessionKey } = await context.params;
  return updateTutorSession(request, { params: Promise.resolve({ id: sessionKey }) });
}

export async function DELETE(request: Request, context: { params: Promise<{ sessionKey: string }> }) {
  const { sessionKey } = await context.params;
  if (/^[A-Z0-9]{6}$/i.test(sessionKey)) return NextResponse.json({ error: "Kode sesi tidak valid untuk penghapusan." }, { status: 400 });
  return deleteTutorSession(request, { params: Promise.resolve({ id: sessionKey }) });
}
