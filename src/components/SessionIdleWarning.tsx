"use client";

import { useCallback, useEffect, useState } from "react";
import type { SessionPayload } from "@/lib/types";
import { getSessionIdleLimitMs, isPrivilegedSession, SESSION_IDLE_WARNING_LEAD_MS } from "@/lib/session-timeout";

export default function SessionIdleWarning({ session }: { session: SessionPayload | null }) {
  const [warning, setWarning] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(SESSION_IDLE_WARNING_LEAD_MS / 1000);

  const privileged = isPrivilegedSession(session);
  const guest = session?.role === "guest" || session?.origin === "guest";
  const limitMs = getSessionIdleLimitMs(session);

  const redirectToLogin = useCallback(() => {
    window.location.replace(privileged ? "/admin/masuk?expired=1" : "/masuk?expired=1");
  }, [privileged]);

  useEffect(() => {
    if (!session) return;
    let lastActivityAt = session.lastActivityAt || Date.now();
    let lastPingAt = 0;
    let timer: number | undefined;

    const ping = async (renew: boolean) => {
      const response = await fetch(`/api/auth/session${guest ? "?scope=guest" : ""}`, {
        cache: "no-store",
        headers: renew ? { "x-sapen-session-activity": "1" } : undefined,
      });
      const data = await response.json().catch(() => ({}));
      if (!data?.session) {
        redirectToLogin();
        return false;
      }
      if (typeof data.session.lastActivityAt === "number") lastActivityAt = data.session.lastActivityAt;
      return true;
    };

    const schedule = () => {
      if (timer) window.clearTimeout(timer);
      const elapsed = Date.now() - lastActivityAt;
      const remaining = Math.max(0, limitMs - elapsed);
      if (remaining <= 0) {
        setWarning(false);
        void ping(false).then((active) => { if (active) schedule(); }).catch(redirectToLogin);
        return;
      }
      if (remaining <= SESSION_IDLE_WARNING_LEAD_MS) {
        setWarning(true);
        setSecondsLeft(Math.ceil(remaining / 1000));
        timer = window.setTimeout(schedule, Math.min(1000, remaining));
        return;
      }
      setWarning(false);
      timer = window.setTimeout(schedule, remaining - SESSION_IDLE_WARNING_LEAD_MS);
    };

    const onActivity = () => {
      lastActivityAt = Date.now();
      setWarning(false);
      schedule();
      if (Date.now() - lastPingAt >= 15_000) {
        lastPingAt = Date.now();
        void ping(true).catch(() => undefined);
      }
    };

    schedule();
    window.addEventListener("pointerdown", onActivity, { passive: true });
    window.addEventListener("keydown", onActivity);
    window.addEventListener("touchstart", onActivity, { passive: true });
    window.addEventListener("scroll", onActivity, { passive: true, capture: true });
    return () => {
      if (timer) window.clearTimeout(timer);
      window.removeEventListener("pointerdown", onActivity);
      window.removeEventListener("keydown", onActivity);
      window.removeEventListener("touchstart", onActivity);
      window.removeEventListener("scroll", onActivity, true);
    };
  }, [guest, limitMs, redirectToLogin, session]);

  if (!session || !warning) return null;

  const minutes = Math.max(1, Math.ceil(secondsLeft / 60));
  return <div className="fixed inset-0 z-[10000] grid place-items-center bg-[#152b20]/70 p-4" role="presentation">
    <section role="dialog" aria-modal="true" aria-labelledby="session-idle-title" aria-describedby="session-idle-message" className="w-full max-w-md rounded-2xl border border-[#d4c7b0] bg-white p-6 text-center text-[#20251f] shadow-2xl sm:p-8">
      <h2 id="session-idle-title" className="font-display text-2xl font-bold text-[#183b2d]">Sesi akan berakhir</h2>
      <p id="session-idle-message" className="mt-3 text-base leading-7 text-[#3d4038]">Sesi Anda akan berakhir dalam sekitar {minutes} menit karena tidak ada aktivitas.</p>
      <button type="button" autoFocus onClick={() => {
        setWarning(false);
        void fetch(`/api/auth/session${guest ? "?scope=guest" : ""}`, { cache: "no-store", headers: { "x-sapen-session-activity": "1" } })
          .then(async (response) => { const data = await response.json().catch(() => ({})); if (!data?.session) redirectToLogin(); })
          .catch(redirectToLogin);
      }} className="mt-6 inline-flex min-h-14 w-full items-center justify-center rounded-xl bg-[#244b3a] px-6 text-lg font-extrabold text-white shadow-sm hover:bg-[#183b2d] focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-[#ba472f] touch-manipulation">Tetap masuk</button>
    </section>
  </div>;
}
