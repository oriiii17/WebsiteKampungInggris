import React from "react";
import { loadLiveGame } from "@/lib/live-game-store";
import { notFound } from "next/navigation";
import PlayerLiveGameClient from "@/components/game/PlayerLiveGameClient";
import { getSessionWithGuestContext } from "@/lib/auth";
import { canSavePersonalGameHistory } from "@/lib/game-score-history";
import { getApprovedActiveClassSession } from "@/lib/active-class-session";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import type { ClassSessionReturnContext } from "@/lib/class-session-return";

export default async function PlayerGamePage({
  params,
}: {
  params: Promise<{ pin: string }>;
}) {
  const { pin } = await params;
  const session = await loadLiveGame(pin);
  const participantSession = await getSessionWithGuestContext();

  if (!session) {
    notFound();
  }

  // Trust a server-side class destination only when this player is approved in
  // the active class session that owns this live-game PIN.
  let sessionReturnContext: Pick<ClassSessionReturnContext, "sessionId" | "code" | "classId" | "classSlug" | "classHref"> | undefined;
  try {
    const activeClassSession = await getApprovedActiveClassSession(participantSession);
    const supabase = activeClassSession ? await getSupabaseServerClient() : null;
    if (activeClassSession && supabase) {
      const { data: linkedGame } = await supabase.from("class_session_games")
        .select("session_id")
        .eq("live_pin", pin)
        .eq("session_id", activeClassSession.sessionId)
        .maybeSingle();
      if (linkedGame) {
        const [{ data: classRow }, { data: sessionRow }] = await Promise.all([
          supabase.from("classes").select("slug").eq("id", activeClassSession.classId).maybeSingle(),
          supabase.from("class_sessions").select("code,class_id").eq("id", activeClassSession.sessionId).maybeSingle(),
        ]);
        const classSegment = classRow?.slug || activeClassSession.classId;
        if (sessionRow?.code && sessionRow.class_id === activeClassSession.classId) {
          sessionReturnContext = {
            sessionId: activeClassSession.sessionId,
            code: String(sessionRow.code),
            classId: activeClassSession.classId,
            classSlug: classRow?.slug || undefined,
            classHref: `/kelas/${encodeURIComponent(classSegment)}`,
          };
        }
      }
    }
  } catch {
    // The player can still use the validated sessionStorage context on return.
  }

  return (
    <div className="workbook-page flex min-h-screen w-full justify-center text-ink">
      <div className="w-full max-w-[1200px] min-w-0 px-2 sm:px-4 lg:px-6">
        <PlayerLiveGameClient pin={pin} guestMode={participantSession?.role === "guest"} sessionMode={Boolean(participantSession?.guestSessionId)} guestParticipantId={participantSession?.role === "guest" ? participantSession.guestRegistrationId : undefined} saveHistory={canSavePersonalGameHistory(participantSession)} sessionReturnContext={sessionReturnContext} />
      </div>
    </div>
  );
}
