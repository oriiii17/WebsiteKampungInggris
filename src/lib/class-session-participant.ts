export type ParticipantIdentityKind = "guest" | "regular" | "warga_kode" | "warga_akun_permanen" | "pengurus";

export type ParticipantSession = {
  id: string;
  authUserId?: string;
  name?: string;
  email?: string;
  role?: string;
  origin?: string;
  participantDeviceToken?: string;
  wargaLegacyParticipantName?: string;
  wargaLegacyParticipantDeviceToken?: string;
  guestRegistrationId?: string;
};

export type ParticipantIdentity = {
  kind: ParticipantIdentityKind;
  participantType: "guest" | "regular" | "resident";
  participantKey: string;
  legacyParticipantKey?: string;
  displayName: string;
  userId: string | null;
  isStaff: boolean;
  isAccount: boolean;
};

function nameKey(value: string) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "warga";
}

export function resolveParticipant(
  session: ParticipantSession | null,
  options: { displayName?: string; deviceToken?: string; guestRegistrationId?: string } = {},
): ParticipantIdentity {
  if (!session || session.role === "guest" || session.origin === "guest") {
    const registrationId = options.guestRegistrationId || session?.guestRegistrationId;
    return { kind: "guest", participantType: "guest", participantKey: registrationId ? `guest:${registrationId}` : "guest:pending", displayName: options.displayName?.trim() || session?.name?.trim() || "Tamu", userId: null, isStaff: false, isAccount: false };
  }

  if (["admin", "pengurus", "developer", "tutor"].includes(session.role || "") || ["admin", "tutor"].includes(session.origin || "")) {
    return { kind: "pengurus", participantType: "regular", participantKey: `staff:${session.authUserId || session.id}`, displayName: session.name?.trim() || "Pengurus", userId: session.authUserId || session.id, isStaff: true, isAccount: true };
  }

  if (session.origin === "warga_kode") {
    const permanent = Boolean(session.authUserId && session.email);
    if (permanent) {
      const legacyParticipantKey = session.wargaLegacyParticipantName && session.wargaLegacyParticipantDeviceToken
        ? `warga_kode:${nameKey(session.wargaLegacyParticipantName)}:${session.wargaLegacyParticipantDeviceToken}`
        : undefined;
      return { kind: "warga_akun_permanen", participantType: "resident", participantKey: `warga_akun_permanen:${session.authUserId}`, legacyParticipantKey, displayName: options.displayName?.trim() || session.name?.trim() || "Warga", userId: session.authUserId!, isStaff: false, isAccount: true };
    }
    const displayName = options.displayName?.trim() || session.name?.trim() || "";
    const deviceToken = options.deviceToken || session.participantDeviceToken;
    const participantKey = deviceToken
      ? `warga_kode:${nameKey(displayName)}:${deviceToken}`
      : `warga_kode:${session.id}`;
    return { kind: "warga_kode", participantType: "resident", participantKey, displayName, userId: null, isStaff: false, isAccount: false };
  }

  const authId = session.authUserId || session.id;
  return { kind: "regular", participantType: "regular", participantKey: `${session.origin || "luar_belum_aktif"}:${authId}`, displayName: options.displayName?.trim() || session.name?.trim() || "Peserta", userId: authId, isStaff: false, isAccount: true };
}

export function mapSessionJoinError(code?: string | null, message?: string | null) {
  const reason = `${code || ""} ${message || ""}`.toUpperCase();
  if (reason.includes("SESSION_NOT_STARTED")) return { status: 425, message: "Sesi belum dimulai." };
  if (reason.includes("SESSION_CLOSED")) return { status: 410, message: "Sesi sudah ditutup." };
  if (reason.includes("SESSION_FULL")) return { status: 409, message: "Kuota sesi penuh." };
  if (reason.includes("INVALID_PARTICIPANT")) return { status: 400, message: "Data peserta tidak valid." };
  if (reason.includes("ALREADY_REGISTERED") || (code === "23505" && /class_session_(?:attendance_session_id_participant_key|guests_session_(?:user|participant))_unique/i.test(message || ""))) {
    return { status: 409, message: "Anda sudah tercatat di sesi ini." };
  }
  if (reason.includes("SESSION_NOT_FOUND")) return { status: 404, message: "Kode sesi tidak ditemukan. Periksa kembali kode dari pengelola." };
  if (reason.includes("AUTH_REQUIRED") || reason.includes("AUTH_SESSION_REQUIRED") || reason.includes("UNAUTHORIZED")) return { status: 403, message: "Anda tidak punya izin mendaftar pada sesi ini." };
  return { status: 503, message: "Pendaftaran sesi belum berhasil. Coba lagi beberapa saat." };
}
