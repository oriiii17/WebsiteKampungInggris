export const SESSION_IDLE_LIMIT_MS = 120 * 60 * 1000;
export const PRIVILEGED_SESSION_IDLE_LIMIT_MS = 30 * 60 * 1000;
export const SESSION_IDLE_WARNING_LEAD_MS = 2 * 60 * 1000;

export type SessionIdleIdentity = { role?: string | null; origin?: string | null } | null | undefined;

export function isPrivilegedSession(session: SessionIdleIdentity) {
  return Boolean(session && (["admin", "pengurus", "developer", "tutor"].includes(session.role || "") || session.origin === "admin" || session.origin === "tutor"));
}

export function getSessionIdleLimitMs(session: SessionIdleIdentity) {
  return isPrivilegedSession(session) ? PRIVILEGED_SESSION_IDLE_LIMIT_MS : SESSION_IDLE_LIMIT_MS;
}
