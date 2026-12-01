export const CLASS_SESSION_RETURN_CONTEXT_KEY = "sapen_class_session_return";
const CONTEXT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type ClassSessionReturnContext = {
  sessionId: string;
  code: string;
  classId: string;
  classSlug?: string;
  gamePin?: string;
  classHref: string;
  expiresAt: number;
};

export function saveClassSessionReturnContext(input: Pick<ClassSessionReturnContext, "sessionId" | "code" | "classId" | "classSlug"> & { gamePin?: string | null }) {
  if (typeof window === "undefined" || !input.sessionId || !input.code || !input.classId) return;
  const classSegment = input.classSlug || input.classId;
  const classHref = `/kelas/${encodeURIComponent(classSegment)}`;
  const existing = getClassSessionReturnContext();
  const gamePin = input.gamePin === undefined && existing?.sessionId === input.sessionId ? existing.gamePin : input.gamePin || undefined;
  const context: ClassSessionReturnContext = { ...input, gamePin, classHref, expiresAt: Date.now() + CONTEXT_MAX_AGE_MS };
  try { window.sessionStorage.setItem(CLASS_SESSION_RETURN_CONTEXT_KEY, JSON.stringify(context)); } catch { /* Storage can be unavailable in private browsing. */ }
}

export function getClassSessionReturnContext(): ClassSessionReturnContext | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(CLASS_SESSION_RETURN_CONTEXT_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<ClassSessionReturnContext>;
    const safeHref = typeof value.classHref === "string" && /^\/kelas\/[^/?#]+$/.test(value.classHref);
    if (!value.sessionId || !value.code || !value.classId || !safeHref || typeof value.expiresAt !== "number" || value.expiresAt <= Date.now()) {
      window.sessionStorage.removeItem(CLASS_SESSION_RETURN_CONTEXT_KEY);
      return null;
    }
    return value as ClassSessionReturnContext;
  } catch {
    return null;
  }
}

export function clearClassSessionReturnContext(sessionId?: string) {
  if (typeof window === "undefined") return;
  try {
    if (!sessionId) {
      window.sessionStorage.removeItem(CLASS_SESSION_RETURN_CONTEXT_KEY);
      return;
    }
    const context = getClassSessionReturnContext();
    if (context?.sessionId === sessionId) window.sessionStorage.removeItem(CLASS_SESSION_RETURN_CONTEXT_KEY);
  } catch { /* Ignore unavailable storage. */ }
}
