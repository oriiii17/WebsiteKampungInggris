import { getSupabaseServerClient } from "@/lib/supabase-server";
import { readLocalDb } from "@/lib/db";
import { getClassSessionAccessContext } from "@/lib/class-session-access";
import type { SessionPayload } from "@/lib/types";
import { resolveParticipant } from "@/lib/class-session-participant";

/** Returns the class attached to a participant's currently open, approved session. */
export async function getApprovedActiveClassSession(session: SessionPayload | null) {
  const identity = resolveParticipant(session);
  const accessCookie = await getClassSessionAccessContext();
  if (accessCookie && session && !session.guestSessionId) {
    const sameAccount = Boolean(accessCookie.authUserId && accessCookie.authUserId === session.authUserId);
    const sameGuest = accessCookie.classSessionParticipantType === "guest" && session.role === "guest" && accessCookie.guestRegistrationId === session.guestRegistrationId;
    const sameResident = accessCookie.classSessionParticipantType === "resident" && accessCookie.classSessionParticipantKey === identity.participantKey;
    const sameRegular = accessCookie.classSessionParticipantType === "regular" && accessCookie.classSessionParticipantKey === identity.participantKey;
    if (!sameAccount && !sameGuest && !sameResident && !sameRegular) return null;
  }
  const participant = session?.guestSessionId ? session : accessCookie;
  if (!participant?.guestSessionId) return null;
  const supabase = await getSupabaseServerClient();
  if (supabase) {
    const { data: parent } = await supabase.from("class_sessions").select("id,class_id,status,auto_close_at,title").eq("id", participant.guestSessionId).maybeSingle();
    const autoCloseExpired = parent?.auto_close_at && Date.parse(parent.auto_close_at) <= Date.now();
    if (!parent || parent.status !== "open" || autoCloseExpired || !parent.class_id) return null;
    if (participant.guestRegistrationId) {
      const { data: guest } = await supabase.from("class_session_guests").select("session_id,status,user_id,participant_type,participant_key").eq("id", participant.guestRegistrationId).maybeSingle();
      const userMatches = !participant.authUserId || guest?.user_id === participant.authUserId;
      if (guest?.status === "approved" && guest.session_id === parent.id && userMatches) {
        return { sessionId: parent.id, classId: parent.class_id, title: parent.title, participantType: guest.participant_type || participant.classSessionParticipantType || "guest", userId: guest.user_id || null };
      }
      const participantKey = guest?.participant_key || participant.classSessionParticipantKey || resolveParticipant(participant).participantKey;
      const { data: attendance } = await supabase.from("class_session_attendance").select("session_id,participant_type,user_id").eq("session_id", parent.id).eq("participant_key", participantKey).maybeSingle();
      const attendanceUserMatches = !participant.authUserId || attendance?.user_id === participant.authUserId;
      return attendance && attendanceUserMatches
        ? { sessionId: parent.id, classId: parent.class_id, title: parent.title, participantType: attendance.participant_type || guest?.participant_type || "guest", userId: attendance.user_id || null }
        : null;
    }
    const participantKey = participant.classSessionParticipantKey || resolveParticipant(participant).participantKey;
    const { data: attendance } = await supabase.from("class_session_attendance").select("session_id,participant_type,user_id").eq("session_id", parent.id).eq("participant_key", participantKey).maybeSingle();
    const userMatches = !participant.authUserId || attendance?.user_id === participant.authUserId;
    return attendance && userMatches
      ? { sessionId: parent.id, classId: parent.class_id, title: parent.title, participantType: attendance.participant_type || participant.classSessionParticipantType || "regular", userId: attendance.user_id || null }
      : null;
  }
  const db = await readLocalDb();
  const parent = db.classSessions?.find((item) => item.id === participant.guestSessionId && item.status === "open" && !(item.autoCloseAt && Date.parse(item.autoCloseAt) <= Date.now()));
  if (!parent?.classId) return null;
  if (participant.guestRegistrationId) {
    const guest = db.classSessionGuests?.find((item) => item.id === participant.guestRegistrationId && item.sessionId === parent.id && item.status === "approved");
    if (guest && (!participant.authUserId || guest.userId === participant.authUserId)) return { sessionId: parent.id, classId: parent.classId, title: parent.title, participantType: guest.participantType || participant.classSessionParticipantType || "guest", userId: guest.userId || null };
  }
  const participantKey = participant.classSessionParticipantKey || resolveParticipant(participant).participantKey;
  const attendance = db.classSessionAttendance?.find((item) => item.sessionId === parent.id && item.participantKey === participantKey);
  return attendance ? { sessionId: parent.id, classId: parent.classId, title: parent.title, participantType: attendance.participantType || participant.classSessionParticipantType || "regular", userId: null } : null;
}
