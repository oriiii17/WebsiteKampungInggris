"use client";

import { useMemo } from "react";
import { ArrowRight, Check, Copy, Crown, Medal, Trophy, XCircle } from "lucide-react";

export interface FinalResultPlayer {
  id: string;
  name: string;
  score: number;
}

type FinalResultsProps = {
  title?: string;
  players: FinalResultPlayer[];
  currentPlayerId?: string;
  hostActions?: {
    copied: boolean;
    onCopy: () => void;
    onClose: () => void;
  };
  playerAction?: {
    label: string;
    onBack: () => void;
    status?: string;
    onRetry?: () => void;
  };
};

const podiumStyle = [
  { block: "bg-[#d9bd72]", text: "Juara pertama", height: "h-[clamp(5.5rem,13dvh,8rem)]" },
  { block: "bg-[#c8ced0]", text: "Juara kedua", height: "h-[clamp(4.25rem,10dvh,6.25rem)]" },
  { block: "bg-[#bd805d]", text: "Juara ketiga", height: "h-[clamp(3.25rem,8dvh,5rem)]" },
];

export default function FinalResults({ title, players, currentPlayerId, hostActions, playerAction }: FinalResultsProps) {
  const rankedPlayers = useMemo(() => [...players].sort((a, b) => b.score - a.score), [players]);
  const podiumPlayers = rankedPlayers.length >= 3
    ? [rankedPlayers[1], rankedPlayers[0], rankedPlayers[2]]
    : rankedPlayers;

  return (
    <section aria-labelledby="final-results-title" className="final-results relative z-10 flex h-full min-h-0 w-full flex-col overflow-hidden rounded-2xl border border-[#d8cfbd] bg-[#fffdf7] p-3 text-[#1a3626] shadow-sm sm:rounded-3xl sm:p-5">
      <div className="shrink-0 bg-transparent text-center">
        <div className="mx-auto mb-1.5 grid h-9 w-9 place-items-center rounded-full bg-[#f5e8bf] text-[#533b12] sm:h-10 sm:w-10">
          <Trophy aria-hidden="true" className="h-5 w-5 sm:h-6 sm:w-6" />
        </div>
        <h2 id="final-results-title" className="font-display text-[clamp(1.25rem,3vw,2rem)] font-extrabold leading-tight">
          Selamat Kepada Para Pemenang!
        </h2>
        {title && <p className="mt-1 text-xs font-medium text-[#536257] sm:text-sm">{title} selesai</p>}
      </div>

      <div aria-label="Podium peserta teratas" className="flex shrink-0 items-end justify-center gap-2 border-b border-[#ded8ca] px-1 pb-2 pt-3 sm:gap-5 sm:pt-4">
        {podiumPlayers.map((player) => {
          const rank = rankedPlayers.findIndex((entry) => entry.id === player.id) + 1;
          const style = podiumStyle[rank - 1];
          const isCurrentPlayer = player.id === currentPlayerId;
          const nameSize = player.name.length > 26 ? "text-[10px] sm:text-xs" : player.name.length > 17 ? "text-xs sm:text-sm" : "text-sm sm:text-base";
          return (
            <div key={player.id} className="flex w-[min(29%,11rem)] min-w-0 flex-col items-center text-center">
              <span className="mb-0.5 grid h-5 w-5 place-items-center text-[#604a1f]" aria-hidden="true">
                {rank === 1 ? <Crown className="h-5 w-5" /> : <Medal className="h-4 w-4" />}
              </span>
              <span
                title={player.name}
                className={`min-h-[2.2em] w-full break-words font-bold leading-[1.1] text-[#1a3626] ${nameSize}`}
                style={{ overflowWrap: "anywhere" }}
              >
                {player.name}{isCurrentPlayer ? " (kamu)" : ""}
              </span>
              <span className="mb-1 text-xs font-bold tabular-nums text-[#34483a] sm:text-sm">{player.score} poin</span>
              <div className={`grid w-full place-items-center rounded-t-xl ${style.block} ${style.height} text-[#27352b]`} aria-label={style.text}>
                <span className="font-display text-3xl font-black sm:text-4xl">#{rank}</span>
              </div>
            </div>
          );
        })}
        {rankedPlayers.length === 0 && <p className="py-7 text-sm text-[#536257]">Belum ada skor peserta.</p>}
      </div>

      <section aria-label="Peringkat seluruh peserta" className="mt-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[#ded8ca] bg-white sm:mt-3">
        <h3 className="shrink-0 px-3 pt-2 text-sm font-bold text-[#1a3626] sm:px-4 sm:pt-3">Peringkat seluruh peserta</h3>
        {rankedPlayers.length > 0 ? (
          <ol className="mt-1 min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-2 pb-2 sm:px-3">
            {rankedPlayers.map((player, index) => {
              const isCurrentPlayer = player.id === currentPlayerId;
              return (
                <li key={player.id} className={`flex min-h-10 items-center gap-2 rounded-lg border px-2.5 py-1.5 ${isCurrentPlayer ? "border-[#285c40] bg-[#e8f0e8] ring-1 ring-[#285c40]/30" : "border-transparent bg-[#f7f5ee]"}`}>
                  <span className="w-8 shrink-0 font-mono text-sm font-bold text-[#536257]">#{index + 1}</span>
                  <span title={player.name} className="min-w-0 flex-1 break-words text-sm font-semibold text-[#1a3626]">{player.name}{isCurrentPlayer && <span className="ml-1 font-bold text-[#285c40]">(kamu)</span>}</span>
                  <span className="shrink-0 text-sm font-bold tabular-nums text-[#34483a]">{player.score} poin</span>
                </li>
              );
            })}
          </ol>
        ) : <p className="px-3 py-2 text-sm text-[#536257]">Peringkat akan muncul setelah peserta mendapatkan skor.</p>}
      </section>

      {playerAction?.status && <p role="status" className="mt-1 shrink-0 text-center text-xs font-semibold text-[#536257]">{playerAction.status}</p>}
      <footer className="mt-2 flex shrink-0 flex-wrap items-center justify-center gap-2 sm:mt-3">
        {hostActions ? <>
          <button type="button" onClick={hostActions.onCopy} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#285c40] bg-white px-4 text-sm font-bold text-[#1a3626] hover:bg-[#f1f4ed] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#285c40]">
            {hostActions.copied ? <Check aria-hidden="true" className="h-4 w-4" /> : <Copy aria-hidden="true" className="h-4 w-4" />}{hostActions.copied ? "Tautan tersalin" : "Salin tautan"}
          </button>
          <button type="button" onClick={hostActions.onClose} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#a93727] px-4 text-sm font-bold text-white hover:bg-[#912d20] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#285c40]">
            <XCircle aria-hidden="true" className="h-4 w-4" />Tutup proyektor
          </button>
        </> : playerAction && <>
          {playerAction.onRetry && <button type="button" onClick={playerAction.onRetry} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[#285c40] bg-white px-4 text-sm font-bold text-[#1a3626] hover:bg-[#f1f4ed]">Coba simpan lagi</button>}
          <button type="button" onClick={playerAction.onBack} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#a93727] px-5 text-sm font-bold text-white hover:bg-[#912d20] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#285c40]">
            {playerAction.label}<ArrowRight aria-hidden="true" className="h-4 w-4" />
          </button>
        </>}
      </footer>
    </section>
  );
}
