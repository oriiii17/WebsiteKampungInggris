"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Gamepad2, CheckCircle2, XCircle, Clock, Trophy, Loader2, ArrowRight, Send, Volume2, Crown, Medal, LogOut, Circle, Triangle, Square, Diamond, X } from "lucide-react";
import confetti from "canvas-confetti";
import { markGuestGameCompleted } from "@/lib/guest-game-progress";
import { useConfirm } from "@/components/ui/ConfirmDialog";

type Q = any;
interface PlayerInfo { id: string; name: string; score: number; }
interface SessionState { pin: string; gameId?: string; templateTitle: string; status: "lobby" | "question" | "reveal" | "podium" | "closed"; currentQuestionIndex: number; totalQuestions: number; questionStartedAt: number; timeLimitSec: number; currentQuestion: Q | null; playersList: PlayerInfo[]; }

const SHAPES = [
  { Icon: Circle, bg: "bg-red-500 hover:bg-red-600" },
  { Icon: Triangle, bg: "bg-blue-500 hover:bg-blue-600" },
  { Icon: Square, bg: "bg-amber-700 hover:bg-amber-800" },
  { Icon: Diamond, bg: "bg-emerald-600 hover:bg-emerald-700" },
];

function shuffle<T>(arr: T[]): T[] { const a = [...arr]; for (let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];} return a; }

export default function PlayerLiveGameClient({ pin, guestMode: initialGuestMode = false, guestParticipantId, saveHistory = false }: { pin: string; guestMode?: boolean; sessionMode?: boolean; guestParticipantId?: string; saveHistory?: boolean }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [playerId, setPlayerId] = useState("");
  const [playerName, setPlayerName] = useState("");
  const [guestMode, setGuestMode] = useState(initialGuestMode);
  const [scanEntry, setScanEntry] = useState(false);
  const [closeFallback, setCloseFallback] = useState(false);
  const [scoreHistoryStatus, setScoreHistoryStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [scoreHistoryAttempt, setScoreHistoryAttempt] = useState(0);
  const [state, setState] = useState<SessionState | null>(null);
  const [remainingTime, setRemainingTime] = useState(20);
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [showFullQuestion, setShowFullQuestion] = useState(false);
  const [lastPoints, setLastPoints] = useState<number | null>(null);
  const [lastCorrect, setLastCorrect] = useState<boolean | null>(null);
  const [flash, setFlash] = useState<"correct" | "wrong" | null>(null);
  // answer states
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [selectedOptions, setSelectedOptions] = useState<number[]>([]);
  const [textAnswer, setTextAnswer] = useState("");
  const [pairSel, setPairSel] = useState<Record<string,string>>({});
  const [wordOrder, setWordOrder] = useState<string[]>([]);
  const [wordPool, setWordPool] = useState<string[]>([]);
  const questionStartTimeRef = useRef(Date.now());
  const currentQIndexRef = useRef(-1);
  const revealedForRef = useRef<number>(-1);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const savedLiveScoreRef = useRef<string | null>(null);


  function playTone(ok: boolean) {
    try {
      const Ctx = (window.AudioContext || (window as any).webkitAudioContext);
      if (!Ctx) return;
      if (!audioCtxRef.current) audioCtxRef.current = new Ctx();
      const ctx = audioCtxRef.current;
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.connect(g); g.connect(ctx.destination);
      o.type = ok ? "triangle" : "sawtooth"; o.frequency.value = ok ? 880 : 220;
      g.gain.setValueAtTime(0.0001, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + (ok ? 0.25 : 0.35));
      o.start(); o.stop(ctx.currentTime + (ok ? 0.26 : 0.36));
    } catch {}
  }

  useEffect(() => {
    const raw = sessionStorage.getItem(`sapen_game_${pin}`);
    if (!raw) { router.push(`/game/join?pin=${pin}`); return; }
    try { const p = JSON.parse(raw); setPlayerId(p.playerId); setPlayerName(p.playerName); setGuestMode(initialGuestMode || p.guestMode === true); setScanEntry(p.entry === "scan"); } catch { router.push(`/game/join?pin=${pin}`); }
  }, [initialGuestMode, pin, router]);

  useEffect(() => {
    const evtSource = new EventSource(`/api/game/live/${pin}/stream`);
    evtSource.onmessage = (event) => {
      try {
        const data: SessionState = JSON.parse(event.data);
        setState(data);
        if (data.status === "question" && data.currentQuestionIndex !== currentQIndexRef.current) {
          currentQIndexRef.current = data.currentQuestionIndex;
          setHasSubmitted(false); setLastPoints(null); setLastCorrect(null); setFlash(null);
          setSelectedOption(null); setSelectedOptions([]); setTextAnswer(""); setPairSel({});
          const q = data.currentQuestion;
          const words = (q?.words || (q?.sentence ? String(q.sentence).split(/\s+/) : [])).filter(Boolean);
          setWordPool(shuffle(words)); setWordOrder([]);
          questionStartTimeRef.current = Date.now();
        }
      } catch {}
    };
    return () => evtSource.close();
  }, [pin]);

  useEffect(() => {
    if (!state || state.status !== "question") return;
    const limit = state.timeLimitSec || 20;
    const tick = () => setRemainingTime(Math.max(0, Math.ceil(limit - (Date.now() - state.questionStartedAt) / 1000)));
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [state?.status, state?.questionStartedAt, state?.timeLimitSec]);

  useEffect(() => {
    if (!state || state.status !== "reveal" || !state.currentQuestion) return;
    if (revealedForRef.current === state.currentQuestionIndex) return;
    revealedForRef.current = state.currentQuestionIndex;
    if (lastCorrect == null) return;
    setFlash(lastCorrect ? "correct" : "wrong");
    playTone(lastCorrect);
    if (lastCorrect) confetti({ particleCount: 80, spread: 70, origin: { y: 0.7 }, colors: ["#22c55e", "#14532D", "#F59E0B", "#ffffff"] });
    const t = setTimeout(() => setFlash(null), 900);
    return () => clearTimeout(t);
  }, [state?.status, state?.currentQuestionIndex, state?.currentQuestion, lastCorrect]);

  useEffect(() => {
    if (state?.status === "podium") {
      if (guestMode && guestParticipantId && state.gameId) markGuestGameCompleted(guestParticipantId, state.gameId);
      const ownScore = state.playersList.find((player) => player.id === playerId);
      const scoreKey = `${pin}:${playerId}:${state.gameId || ""}:${scoreHistoryAttempt}`;
      if (saveHistory && ownScore && state.gameId && savedLiveScoreRef.current !== scoreKey) {
        savedLiveScoreRef.current = scoreKey;
        setScoreHistoryStatus("saving");
        void fetch("/api/game/score", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ gameId: state.gameId, gameTitle: state.templateTitle || "Kuis sesi", score: ownScore.score }),
        }).then(async (response) => {
          const result = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(result.error || "Skor belum tersimpan.");
          setScoreHistoryStatus("saved");
        }).catch(() => setScoreHistoryStatus("error"));
      }
      confetti({ particleCount: 140, spread: 100, origin: { y: 0.6 }, colors: ["#F59E0B", "#14532D", "#ffffff"] });
      setTimeout(() => confetti({ particleCount: 80, spread: 120, origin: { y: 0.5 } }), 400);
    }
  }, [guestMode, guestParticipantId, playerId, pin, saveHistory, scoreHistoryAttempt, state?.gameId, state?.playersList, state?.status, state?.templateTitle]);

  async function submit(payload: any) {
    if (hasSubmitted || !state || state.status !== "question") return;
    setHasSubmitted(true);
    const timeTakenMs = Date.now() - questionStartTimeRef.current;
    try {
      const res = await fetch(`/api/game/live/${pin}/answer`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ playerId, questionIndex: state.currentQuestionIndex, timeTakenMs, ...payload }) });
      const data = await res.json();
      if (res.ok && data.ok) { if (typeof data.points === "number") setLastPoints(data.points); setLastCorrect(Boolean(data.isCorrect)); }
      else { setLastCorrect(false); }
    } catch { setLastCorrect(false); }
  }

  const q = state?.currentQuestion;
  const qType = q?.type || "kuis_live";
  const myPlayerInfo = state?.playersList.find((p) => p.id === playerId);
  const rankedPlayers = useMemo(() => [...(state?.playersList || [])].sort((a, b) => b.score - a.score), [state?.playersList]);
  const remainingRankedPlayers = rankedPlayers.length >= 3 ? rankedPlayers.slice(3) : rankedPlayers;
  const myRank = rankedPlayers.findIndex((p) => p.id === playerId) + 1;

  const returnFromGame = () => {
    if (!scanEntry) { router.push("/"); return; }
    window.close();
    window.setTimeout(() => { if (!window.closed) setCloseFallback(true); }, 250);
  };

  async function confirmExitGame() {
    const accepted = await confirm({ title: "Keluar dari kuis?", description: "Anda akan meninggalkan permainan yang sedang berlangsung.", confirmLabel: "Keluar", variant: "danger" });
    if (accepted) returnFromGame();
  }

  const revealCorrectText = useMemo(() => {
    if (!q) return "";
    if (q.correctAnswer) return String(q.correctAnswer);
    if (Array.isArray(q.correctIndexes) && q.correctIndexes.length && Array.isArray(q.options)) return q.correctIndexes.map((i:number)=>q.options[i]).filter(Boolean).join(", ");
    if (q.correctIndex != null && Array.isArray(q.options)) return q.options[q.correctIndex] || "";
    if (q.correctPairs) return (q.correctPairs||[]).map((p:any)=>`${p.left}?${p.right}`).join(", ");
    if (q.correctWords) return (q.correctWords||[]).join(" ");
    return "";
  }, [q]);

  if (!state || !playerId) return (<div className="workbook-page flex min-h-screen items-center justify-center p-6 text-center"><div><Loader2 className="mx-auto mb-3 h-8 w-8 animate-spin text-leaf" /><p className="text-sm font-semibold text-body">Menghubungkan ke ruang kelas #{pin}...</p></div></div>);

  const isChoice = qType === "kuis_live" || (qType === "tebak_gambar" && Array.isArray(q?.options) && q.options.filter(Boolean).length > 0);
  const isMulti = isChoice && q?.choiceMode === "multiple";
  const lefts = (q?.pairs||[]).map((p:any)=>p.left);
  const rights = Array.from(new Set((q?.pairs||[]).map((p:any)=>p.right)));

  return (
    <div className={`workbook-live flex h-[100dvh] max-h-[100dvh] min-h-0 w-full max-w-none select-none flex-col overflow-hidden bg-paper transition-all ${flash === "correct" ? "bg-emerald-900/40 ring-4 ring-emerald-400/60" : ""} ${flash === "wrong" ? "animate-[shake_.35s_ease]" : ""}`}>
      <header className="flex h-14 min-h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/80 px-2.5 backdrop-blur sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <div aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-700 text-white"><Gamepad2 className="h-4 w-4" /></div>
          <div className="min-w-0">
            <p className="max-w-[min(38vw,240px)] truncate text-sm font-bold leading-tight text-white">{playerName}</p>
            <p className="text-sm leading-tight text-slate-300">PIN: {state.pin}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {myPlayerInfo && <span className="rounded-full border border-slate-700 bg-slate-800 px-2 py-1 text-sm font-bold tabular-nums text-amber-300 sm:px-2.5">{myPlayerInfo.score} pt</span>}
          {myRank > 0 && <span aria-label={`Peringkat ${myRank}`} className="rounded-full border border-slate-700 bg-slate-800 px-2 py-1 text-sm font-bold text-white">#{myRank}</span>}
          <button type="button" onClick={() => void confirmExitGame()} className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-slate-600 px-2 text-sm font-bold text-white hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 sm:px-3" aria-label="Keluar dari kuis" title="Keluar dari kuis"><LogOut aria-hidden="true" className="h-4 w-4" /><span className="hidden sm:inline">Keluar</span></button>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden p-2 sm:p-3">
        {state.status === "lobby" && (
          <div className="flex h-full min-h-0 flex-col items-center justify-center space-y-4 overflow-auto p-3 text-center animate-[fadeIn_.4s_ease] sm:space-y-5 sm:p-6">
            <div className="h-24 w-24 rounded-3xl bg-emerald-600/20 border-2 border-emerald-400 flex items-center justify-center text-emerald-300 animate-pulse shadow-[0_0_40px_rgba(16,185,129,.25)]"><Gamepad2 className="h-12 w-12" /></div>
            <div><h1 className="text-3xl font-black text-white">Kamu Sudah Masuk!</h1><p className="text-sm text-slate-300 mt-2 leading-relaxed">Tunggu sebentar ya, <strong className="text-white">{playerName}</strong>. Host akan segera memulai.</p></div>
            <div className="w-full max-w-xl rounded-xl border border-slate-700 bg-slate-900/70 p-4 text-xs text-slate-300">Kuis: <span className="font-bold text-emerald-400">{state.templateTitle}</span><br/>Peserta: <span className="font-bold text-white">{state.playersList.length} orang</span></div>
          </div>
        )}

        {state.status === "question" && q && (
          <div className="grid h-full min-h-0 grid-rows-[minmax(144px,30%)_minmax(0,1fr)] gap-2">
            <section aria-label="Soal dan waktu" className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-1.5">
              <div className="px-1">
                <div className="flex h-8 items-center justify-between gap-3 text-base font-bold text-slate-200 sm:text-lg"><span>Soal {state.currentQuestionIndex + 1} / {state.totalQuestions}</span><span role="timer" aria-label={`Sisa waktu ${remainingTime} detik`} className={`tabular-nums text-2xl font-black sm:text-3xl ${remainingTime <= 5 ? "animate-pulse text-red-400 motion-reduce:animate-none" : "text-emerald-300"}`}>{remainingTime}s</span></div>
                <div aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-slate-700"><div className={`h-full rounded-full transition-[width] duration-200 ${remainingTime <= 5 ? "bg-red-400" : "bg-emerald-400"}`} style={{ width: `${Math.max(0, Math.min(100, (remainingTime / (state.timeLimitSec || 20)) * 100))}%` }} /></div>
              </div>
              <div className="flex min-h-0 items-center justify-center gap-2 overflow-hidden rounded-xl border border-slate-700 bg-slate-900/80 px-3 py-1.5 text-center text-white">
                {q.imageUrl && <img src={String(q.imageUrl)} alt="Ilustrasi soal" className="max-h-[7dvh] max-w-[22%] shrink-0 rounded-lg object-contain sm:max-h-[10dvh]" />}
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-3 text-[clamp(1.25rem,3vw,2.5rem)] font-extrabold leading-tight">{q.question || q.prompt}</p>
                  {q.sentence && <p className="mt-0.5 line-clamp-1 text-sm font-semibold text-emerald-200 sm:text-base">{q.sentence}</p>}
                  {q.hint && <p className="line-clamp-1 text-xs text-slate-300 sm:text-sm">Petunjuk: {q.hint}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {q.audioText && <button type="button" aria-label="Putar audio soal" onClick={() => { if ("speechSynthesis" in window) { window.speechSynthesis.cancel(); const utterance = new SpeechSynthesisUtterance(String(q.audioText)); utterance.lang = "en-US"; window.speechSynthesis.speak(utterance); } }} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-emerald-400/40 text-emerald-200 hover:bg-emerald-400/10"><Volume2 className="h-5 w-5" /></button>}
                  <button type="button" onClick={() => setShowFullQuestion(true)} className="inline-flex min-h-11 items-center rounded-lg px-2 text-xs font-bold text-emerald-200 underline underline-offset-2 hover:text-white">Baca soal</button>
                </div>
              </div>
            </section>

            {!hasSubmitted ? (
              <div className="flex min-h-0 flex-col gap-2">
                {isChoice && (
                  <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-4 gap-2 landscape:grid-cols-2 landscape:grid-rows-2 md:grid-cols-2 md:grid-rows-2 md:gap-3">
                    {(q.options||[]).slice(0,4).map((opt:string, idx:number) => {
                      if (opt == null) return null;
                      const btn = SHAPES[idx];
                      const active = isMulti ? selectedOptions.includes(idx) : selectedOption===idx;
                      const isLongAnswer = String(opt).length > 40;
                      return (
                        <button key={idx} type="button" onClick={() => { if(isMulti){ setSelectedOptions(s=> s.includes(idx)? s.filter(x=>x!==idx): [...s,idx]); } else { setSelectedOption(idx); } }} className={`${btn.bg} ${active?"ring-4 ring-white/80":""} flex min-h-0 min-w-0 items-center justify-start gap-3 rounded-xl p-2.5 text-white shadow-lg transition focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-white landscape:flex-col landscape:justify-center landscape:gap-1 md:flex-col md:justify-center md:gap-1 md:rounded-2xl md:p-3`}>
                          <btn.Icon aria-hidden="true" className="h-9 w-9 shrink-0 stroke-[3] text-white sm:h-10 sm:w-10 landscape:h-10 landscape:w-10 md:h-[clamp(2.5rem,7vh,4.5rem)] md:w-[clamp(2.5rem,7vh,4.5rem)]" />
                          <span className={`line-clamp-3 min-w-0 text-left font-extrabold leading-tight landscape:text-center md:text-center ${isLongAnswer ? "text-[clamp(1.125rem,2vw,1.5rem)]" : "text-[clamp(1.25rem,2.5vw,2.75rem)]"}`}>{opt || `Opsi ${idx+1}`}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
                {(qType === "tebak_kata" || qType === "duel_kata_cepat" || qType === "kata_hilang" || (qType === "tebak_gambar" && !isChoice)) && (
                  <div className="space-y-2">
                    <input value={textAnswer} onChange={e=>setTextAnswer(e.target.value)} placeholder="Ketik jawabanmu..." className="w-full rounded-xl border border-slate-600 bg-slate-900 px-4 py-3 text-white focus:outline-none focus:border-emerald-400"/>
                  </div>
                )}
                {qType === "pasangkan_kata" && (
                  <div className="space-y-2">
                    {lefts.map((l:string)=> (
                      <div key={l} className="flex items-center gap-2">
                        <div className="flex-1 rounded-lg bg-slate-800 px-3 py-2 text-xs font-bold text-white border border-slate-700">{l}</div>
                        <select value={pairSel[l]||""} onChange={e=>setPairSel(s=>({...s,[l]:e.target.value}))} className="flex-1 rounded-lg border border-slate-600 bg-slate-900 px-2 py-2 text-xs text-white">
                          <option value="">Pilih pasangan</option>
                          {rights.map((r:any)=> <option key={r} value={r}>{r}</option>)}
                        </select>
                      </div>
                    ))}
                  </div>
                )}
                {qType === "susun_kalimat" && (
                  <div className="space-y-2">
                    <div className="min-h-[56px] rounded-xl border border-emerald-500/40 bg-slate-900 p-2 flex flex-wrap gap-2">
                      {wordOrder.length===0 && <span className="text-xs text-slate-500">Ketuk kata di bawah untuk menyusun...</span>}
                      {wordOrder.map((w,i)=> (<button key={`${w}-${i}`} type="button" onClick={()=>{ setWordOrder(o=>o.filter((_,idx)=>idx!==i)); setWordPool(p=>[...p,w]); }} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white">{w}</button>))}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {wordPool.map((w,i)=> (<button key={`${w}-${i}`} type="button" onClick={()=>{ setWordPool(p=>p.filter((_,idx)=>idx!==i)); setWordOrder(o=>[...o,w]); }} className="rounded-lg bg-slate-700 px-3 py-1.5 text-xs font-bold text-white">{w}</button>))}
                    </div>
                  </div>
                )}
                <button type="button" disabled={isChoice ? (isMulti? selectedOptions.length===0 : selectedOption==null) : (qType==="pasangkan_kata"? lefts.some((l:string)=>!pairSel[l]) : (qType==="susun_kalimat"? wordOrder.length===0 : textAnswer.trim().length===0))} onClick={()=>{
                  if (isChoice) { if(isMulti) submit({ optionIndexes: selectedOptions }); else submit({ optionIndex: selectedOption }); }
                  else if (qType === "pasangkan_kata") submit({ pairs: lefts.map((l:string)=>({left:l,right:pairSel[l]||""})) });
                  else if (qType === "susun_kalimat") submit({ words: wordOrder, textAnswer: wordOrder.join(" ") });
                  else submit({ textAnswer });
                }} className="inline-flex h-12 min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#14532D] px-4 text-sm font-extrabold text-white disabled:opacity-40"><Send className="h-4 w-4"/>Kirim Jawaban</button>
              </div>
            ) : (
              <div className="flex min-h-0 flex-col items-center justify-center gap-2 rounded-2xl border border-slate-700 bg-slate-900/80 p-3 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400"><CheckCircle2 className="h-6 w-6" /></div>
                <div><h3 className="text-lg font-bold text-white">Jawaban Terkirim!</h3><p className="text-sm text-slate-300">Menunggu host membuka jawaban...</p></div>
              </div>
            )}
          </div>
        )}

        {state.status === "reveal" && q && (
          <div className="flex min-h-0 flex-1 flex-col justify-center space-y-3 overflow-auto p-3 text-center animate-[fadeIn_.3s_ease] sm:space-y-5 sm:p-4">
            {lastCorrect == null ? (
              <div className="rounded-3xl bg-slate-900 border border-slate-700 p-8 space-y-3"><Clock className="h-12 w-12 text-slate-400 mx-auto" /><h3 className="text-xl font-bold text-white">Waktu Habis</h3><p className="text-xs text-slate-400">Kamu tidak sempat menjawab.</p></div>
            ) : lastCorrect ? (
              <div className="rounded-3xl bg-emerald-950/70 border-2 border-emerald-400 p-8 space-y-4 shadow-[0_0_40px_rgba(34,197,94,.25)]"><div className="h-20 w-20 rounded-full bg-emerald-500 flex items-center justify-center text-white mx-auto shadow-lg"><CheckCircle2 className="h-12 w-12" /></div><h2 className="text-3xl font-black text-white">BENAR!</h2>{lastPoints != null && <div className="inline-block rounded-2xl bg-emerald-600 px-6 py-2.5 text-lg font-black text-white animate-[floatUp_.6s_ease]">+{lastPoints} Poin</div>}</div>
            ) : (
              <div className="rounded-3xl bg-red-950/70 border-2 border-red-400 p-8 space-y-4 animate-[shake_.35s_ease]"><div className="h-20 w-20 rounded-full bg-red-500 flex items-center justify-center text-white mx-auto shadow-lg"><XCircle className="h-12 w-12" /></div><h2 className="text-3xl font-black text-white">BELUM TEPAT</h2><p className="text-xs text-red-200">Tetap semangat!</p></div>
            )}
            {revealCorrectText && <div className="rounded-xl border border-emerald-600/40 bg-emerald-950/40 p-4 text-left text-xs text-emerald-100"><p className="font-bold text-emerald-300 mb-1">Jawaban benar:</p><p className="leading-relaxed font-semibold">{revealCorrectText}</p></div>}
            {q.explanation && <div className="rounded-xl border border-slate-700 bg-slate-900/90 p-4 text-left text-xs text-slate-200"><p className="font-bold text-amber-300 mb-1">Penjelasan:</p><p className="leading-relaxed">{q.explanation}</p></div>}
            <p className="text-xs text-slate-400 animate-pulse">Menunggu host melanjutkan...</p>
          </div>
        )}

        {state.status === "podium" && (
          <div className="surface-dark relative isolate my-auto flex max-h-full w-full flex-col overflow-hidden rounded-3xl bg-[radial-gradient(ellipse_at_top,#28523d_0%,#173627_42%,#10251c_100%)] px-3 py-2 text-center sm:px-6 sm:py-3 animate-[fadeIn_.4s_ease]">
            <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full border border-amber-200/10" />
            <div className="relative mx-auto w-full max-w-4xl space-y-2">
              <header className="flex shrink-0 items-center justify-center gap-2 text-left">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-amber-200/30 bg-amber-300/15 text-amber-200 sm:h-11 sm:w-11"><Trophy className="h-6 w-6" /></div>
                <div className="min-w-0"><p className="text-xs font-bold uppercase tracking-[.14em] text-amber-200">Kuis selesai</p><h2 className="truncate font-display text-xl font-bold leading-tight sm:text-2xl">Kerja bagus, {playerName}!</h2><p className="truncate text-xs sm:text-sm"><span className="surface-dark-muted">Peringkat akhir · {state.templateTitle}</span></p></div>
              </header>

              {rankedPlayers.length >= 3 && <div aria-label="Podium tiga peserta teratas" className="grid h-[clamp(108px,19dvh,156px)] shrink-0 grid-cols-3 items-end gap-2 border-b border-white/15 px-1 pb-1">
                {[{ player: rankedPlayers[1], rank: 2, medal: "bg-[#d7dde0]", height: "h-12" }, { player: rankedPlayers[0], rank: 1, medal: "bg-[#f3c969]", height: "h-16" }, { player: rankedPlayers[2], rank: 3, medal: "bg-[#bd7048]", height: "h-10" }].map(({ player, rank, medal, height }) => <div key={player.id} className={`flex min-w-0 flex-col items-center justify-end rounded-t-xl border border-white/10 px-1 pt-1 ${player.id === playerId ? "ring-2 ring-white" : ""}`}>
                  <span title={player.name} className="line-clamp-2 max-w-full break-words text-[11px] font-extrabold leading-tight sm:text-sm">{player.name}{player.id === playerId ? " (kamu)" : ""}</span><span className="text-xs font-bold tabular-nums">{player.score} pt</span>
                  <span className={`mt-1 grid w-full place-items-center rounded-t-lg ${height} ${medal} text-sm font-black sm:text-base`}><span className="surface-medal-ink">#{rank}</span></span>
                </div>)}
              </div>}

              <div className="grid grid-cols-[minmax(0,.72fr)_minmax(0,1.28fr)] gap-2 text-left">
                <section className="flex flex-col justify-center rounded-xl border border-white/15 bg-white/[.07] p-2 sm:p-3"><div className="flex items-center gap-1.5 text-xs font-bold sm:text-sm"><Crown aria-hidden="true" className="h-4 w-4 shrink-0 text-amber-200" />Pencapaianmu</div><p className="mt-1 font-display text-3xl font-bold leading-none text-amber-200">#{myRank || "—"}</p><p className="text-sm font-bold tabular-nums">{myPlayerInfo?.score || 0} poin</p><p className="surface-dark-muted mt-1 hidden text-xs leading-snug sm:block">Skor dihitung dari ketepatan dan kecepatan.</p></section>
                <section aria-label="Leaderboard akhir" className="flex flex-col rounded-xl border border-white/15 bg-[#0d1d17]/70 p-2 sm:p-3"><h3 className="flex shrink-0 items-center gap-1.5 text-sm font-bold"><Medal aria-hidden="true" className="h-4 w-4 text-amber-200" />Peringkat pemain</h3>{remainingRankedPlayers.length ? <ol className="mt-1 max-h-[28dvh] space-y-1 overflow-y-auto pr-1">{remainingRankedPlayers.map((player, index) => { const rank = rankedPlayers.length >= 3 ? index + 4 : index + 1; return <li key={player.id} className={`flex min-h-9 items-center gap-2 rounded-lg border px-2 py-1 ${player.id === playerId ? "border-amber-200/80 bg-amber-200/15 ring-1 ring-amber-100/70" : "border-transparent bg-white/[.05]"}`}><span className="surface-dark-muted w-7 shrink-0 font-mono text-xs font-bold">#{rank}</span><span title={player.name} className="min-w-0 flex-1 truncate text-sm font-semibold">{player.name}{player.id === playerId && <span className="surface-dark-muted ml-1 text-xs">(kamu)</span>}</span><span className="shrink-0 text-xs font-bold tabular-nums sm:text-sm">{player.score} pt</span></li>; })}</ol> : rankedPlayers.length ? <p className="surface-dark-muted mt-2 text-sm">Semua peserta sudah tampil di podium.</p> : <p className="surface-dark-muted mt-2 text-sm">Belum ada skor peserta.</p>}</section>
              </div>

              {saveHistory && scoreHistoryStatus !== "idle" && <div className="shrink-0"><p role="status" className={`truncate text-xs font-semibold ${scoreHistoryStatus === "error" ? "text-amber-100" : "text-emerald-100"}`}>{scoreHistoryStatus === "saving" ? "Menyimpan skor ke Riwayat Kuis…" : scoreHistoryStatus === "saved" ? "Skor tersimpan di Riwayat Kuis akun Anda." : "Skor belum tersimpan. Periksa koneksi lalu coba lagi."}</p>{scoreHistoryStatus === "error" && <button type="button" onClick={() => { savedLiveScoreRef.current = null; setScoreHistoryAttempt((attempt) => attempt + 1); }} className="mt-1 inline-flex min-h-11 items-center rounded-lg border border-white/40 px-3 text-sm font-bold hover:bg-white/10">Coba simpan lagi</button>}</div>}
              {closeFallback && <p role="status" className="shrink-0 rounded-lg border border-amber-200/25 bg-amber-100/10 px-3 py-1.5 text-xs">Browser tidak mengizinkan halaman ini menutup tab. Silakan tutup tab secara manual.</p>}
              <button type="button" onClick={returnFromGame} className="inline-flex h-11 min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#c24a31] px-5 text-sm font-bold shadow-lg transition hover:bg-[#a83d2a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-100">{scanEntry ? "Selesai · tutup halaman" : "Kembali ke beranda"}{!scanEntry && <ArrowRight className="h-4 w-4" />}</button>
            </div>
          </div>
        )}

        {state.status === "closed" && (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center space-y-4 overflow-auto p-3 text-center"><h2 className="text-xl font-bold text-white">Sesi Kuis Ditutup</h2><p className="text-sm text-slate-300">Pengajar telah menutup sesi ini.</p>{closeFallback && <p role="status" className="text-sm text-amber-100">Browser tidak mengizinkan halaman ini menutup tab. Silakan tutup tab secara manual.</p>}<button type="button" onClick={returnFromGame} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-bold text-white hover:bg-emerald-500">{scanEntry ? "Tutup halaman" : "Kembali ke beranda"}{!scanEntry && <ArrowRight className="h-4 w-4" />}</button></div>
        )}
      </main>

      <div aria-live="polite" className="flex h-12 min-h-12 shrink-0 items-center justify-center border-t border-slate-700 bg-slate-950/90 px-3 text-center text-sm font-semibold text-slate-200">
        {state.status === "question" ? (hasSubmitted ? "Jawaban terkirim · Menunggu host" : remainingTime === 0 ? "Waktu menjawab habis" : "Pilih jawaban sebelum waktu habis") : state.status === "lobby" ? "Menunggu host memulai kuis" : state.status === "reveal" ? "Menunggu host melanjutkan" : state.status === "closed" ? "Sesi kuis ditutup" : "Kuis selesai"}
      </div>

      {showFullQuestion && q && <div className="fixed inset-0 z-[110] grid place-items-center bg-[#10251c]/80 p-4" role="presentation" onKeyDown={(event) => { if (event.key === "Escape") setShowFullQuestion(false); }} onMouseDown={(event) => { if (event.target === event.currentTarget) setShowFullQuestion(false); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="full-question-title" className="max-h-[85dvh] w-full max-w-2xl overflow-auto rounded-2xl border border-[#d2c5ad] bg-[#fdf9f0] p-5 text-[#20251f] shadow-2xl sm:p-7">
          <div className="flex items-start justify-between gap-4"><h2 id="full-question-title" className="text-xl font-extrabold leading-tight sm:text-2xl">Soal lengkap</h2><button type="button" autoFocus onClick={() => setShowFullQuestion(false)} aria-label="Tutup soal lengkap" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#244b3a] hover:bg-[#e6eadf] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ba472f]"><X aria-hidden="true" className="h-5 w-5" /></button></div>
          <p className="mt-4 whitespace-pre-wrap break-words text-lg leading-relaxed">{q.question || q.prompt}</p>
          {q.sentence && <p className="mt-3 whitespace-pre-wrap break-words text-base leading-relaxed">{q.sentence}</p>}
          {q.hint && <p className="mt-3 text-sm text-[#625f54]">Petunjuk: {q.hint}</p>}
        </section>
      </div>}

      <style jsx global>{`
        @keyframes fadeIn { from { opacity: 0 } to { opacity: 1 } }
        @keyframes pop { from { opacity: 0; transform: scale(.96) } to { opacity: 1; transform: scale(1) } }
        @keyframes shake { 0%,100%{transform:translateX(0)} 20%{transform:translateX(-6px)} 40%{transform:translateX(6px)} 60%{transform:translateX(-4px)} 80%{transform:translateX(4px)} }
        @keyframes floatUp { from { opacity:0; transform: translateY(10px) scale(.98) } to { opacity:1; transform: translateY(0) scale(1) } }
        @keyframes trophy { from { transform: rotate(-4deg) scale(1) } to { transform: rotate(4deg) scale(1.05) } }
      `}</style>
    </div>
  );
}
