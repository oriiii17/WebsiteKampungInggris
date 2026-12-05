import "server-only";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { decodeSessionToken, encodeSessionToken, guestSessionCookieOptions } from "@/lib/auth";
import type { SessionPayload } from "@/lib/types";

export const CLASS_SESSION_ACCESS_COOKIE = "sapen_class_session_access";

export type ClassSessionAccessInput = {
  sessionId: string;
  participantKey: string;
  participantType: "guest" | "resident" | "regular";
  registrationId?: string | null;
  userId?: string | null;
};

export async function getClassSessionAccessContext(): Promise<SessionPayload | null> {
  const token = (await cookies()).get(CLASS_SESSION_ACCESS_COOKIE)?.value;
  const payload = decodeSessionToken(token);
  return payload?.classSessionAccess && payload.guestSessionId && payload.classSessionParticipantKey
    ? payload
    : null;
}

export function setClassSessionAccessCookie(response: NextResponse, input: ClassSessionAccessInput, secure: boolean) {
  const payload: SessionPayload = {
    id: input.userId || input.registrationId || input.participantKey,
    name: "Peserta sesi",
    role: "guest",
    origin: "guest",
    lastActivityAt: Date.now(),
    guestSessionId: input.sessionId,
    guestRegistrationId: input.registrationId || undefined,
    authUserId: input.userId || undefined,
    classSessionAccess: true,
    classSessionParticipantKey: input.participantKey,
    classSessionParticipantType: input.participantType,
    watermarkText: "Peserta sesi",
  };
  response.cookies.set(CLASS_SESSION_ACCESS_COOKIE, encodeSessionToken(payload), {
    ...guestSessionCookieOptions(secure),
    maxAge: 24 * 60 * 60,
  });
}

export function clearClassSessionAccessCookie(response: NextResponse, secure: boolean) {
  response.cookies.set(CLASS_SESSION_ACCESS_COOKIE, "", {
    ...guestSessionCookieOptions(secure),
    maxAge: 0,
    expires: new Date(0),
  });
}
