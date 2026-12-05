"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Loader2, Trophy, Volume2, X } from "lucide-react";
import { GAME_TEMPLATES, type GameBlueprint, type GameBlueprintItem } from "@/lib/game-blueprint";
import { evaluateBlueprintAnswer, initialGameProgress, submitBlueprintAnswer, type GameProgress } from "@/lib/game-engine";
import TagInput from "@/components/ui/TagInput";
import { markGuestGameCompleted } from "@/lib/guest-game-progress";
import GameCardHeader from "@/components/game/GameCardHeader";

function shuffled<T>(values: T[]): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  if (result.length > 1 && result.every((value, index) => value === values[index])) result.push(result.shift() as T);
  return result;
}

export default function BlueprintGameClient({ gameId, classId, guestParticipantId, playerName = "Tamu", saveHistory = false }: { gameId: string; classId?: string; guestParticipantId?: string; playerName?: string; saveHistory?: boolean }) {
  const [game, setGame] = useState<GameBlueprint | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [itemIndex, setItemIndex] = useState(0);
  const [progress, setProgress] = useState<GameProgress | null>(null);
  const [answer, setAnswer] = useState<unknown>(null);
  const [outcome, setOutcome] = useState<boolean | null>(null);
  const [finished, setFinished] = useState(false);
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [sentenceWords, setSentenceWords] = useState<string[]>([]);
  const [sentenceOptions, setSentenceOptions] = useState<string[]>([]);
  const [wordGuess, setWordGuess] = useState<string[]>([]);
  const [bankIndex, setBankIndex] = useState(0);
  const [scoreSaveStatus, setScoreSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [scoreSaveAttempt, setScoreSaveAttempt] = useState(0);
  const scoreSavedForGame = useRef<string | null>(null);
  const [answerReady, setAnswerReady] = useState(false);
  const answerSubmitted = useRef(false);
  const item = game?.items[itemIndex];
  const isPublicMode = !classId;
  const questionTimeLimitSec = isPublicMode ? (item?.timeLimitSec ?? game?.settings.timeLimitSec ?? 0) : (game?.settings.timeLimitSec ?? 0);
  const options = useMemo(() => item?.options ? game?.settings.randomizeOptions ? shuffled(item.options) : item.options : [], [game?.settings.randomizeOptions, item]);

  const answerComplete = useMemo(() => {
    if (!game || !item) return false;
    switch (game.template) {
      case "multiple-choice-quiz":
      case "listen-and-choose":
        return typeof answer === "number" && Number.isInteger(answer);
      case "sentence-builder":
        return sentenceWords.length === (item.words?.length || 0) && sentenceWords.length > 0;
      case "drag-and-sort":
        return Array.isArray(answer) && answer.length === (item.sortItems?.length || 0) && answer.every((value) => typeof value === "string" && value.length > 0);
      case "matching":
        return Array.isArray(answer) && answer.length === (item.pairs?.length || 0) && answer.every((value) => Boolean(value && typeof value === "object" && "right" in value && String((value as { right?: unknown }).right || "").trim()));
      case "word-bank":
        return answer === "reviewed";
      case "word-search":
        return Boolean(item.words?.length) && item.words!.every((word) => wordGuess.some((found) => found.trim().toLocaleLowerCase() === word.toLocaleLowerCase()));
      default:
        return false;
    }
  }, [answer, game, item, sentenceWords, wordGuess]);

  useEffect(() => {
    if (guestParticipantId && game && finished) markGuestGameCompleted(guestParticipantId, game.id);
  }, [finished, game, guestParticipantId]);

  useEffect(() => {
    if (!finished || !saveHistory || !game || !progress || scoreSavedForGame.current === `${game.id}:${scoreSaveAttempt}`) return;
    scoreSavedForGame.current = `${game.id}:${scoreSaveAttempt}`;
    setScoreSaveStatus("saving");
    void fetch("/api/game/score", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ gameId: game.id, gameTitle: game.title, score: progress.score }),
    }).then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Hasil kuis belum tersimpan.");
      setScoreSaveStatus("saved");
    }).catch(() => setScoreSaveStatus("error"));
  }, [finished, game, progress, saveHistory, scoreSaveAttempt]);

  useEffect(() => {
    const gamesUrl = classId ? `/api/games?purpose=independent&classId=${encodeURIComponent(classId)}` : "/api/games";
    fetch(gamesUrl, { cache: "no-store" }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Kuis belum tersedia.");
      const selected = (data.games as GameBlueprint[]).find((candidate) => candidate.id === gameId);
      if (!selected) throw new Error("Kuis tidak ditemukan atau belum diterbitkan.");
      const ready = selected.settings.randomizeQuestions ? { ...selected, items: shuffled(selected.items) } : selected;
      setGame(ready); setProgress(initialGameProgress(ready));
      setSentenceOptions(ready.template === "sentence-builder" ? shuffled(ready.items[0]?.words || []) : []);
      void fetch(`/api/games/${encodeURIComponent(ready.id)}/play`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(classId ? { classId } : {}) }).catch(() => undefined);
    }).catch((reason) => setError(reason instanceof Error ? reason.message : "Kuis belum tersedia.")).finally(() => setLoading(false));
  }, [classId, gameId]);

  useEffect(() => {
    if (questionTimeLimitSec > 0) setTimeLeft(questionTimeLimitSec);
    else setTimeLeft(null);
  }, [game?.id, item?.id, questionTimeLimitSec, itemIndex]);

  useEffect(() => {
    if (!item) return;
    answerSubmitted.current = false;
    setAnswerReady(false);
    const timer = window.setTimeout(() => setAnswerReady(true), 400);
    return () => window.clearTimeout(timer);
  }, [item?.id]);

  useEffect(() => {
    if (!game || !item || !progress || outcome !== null || timeLeft === null) return;
    if (timeLeft === 0) {
      if (answerSubmitted.current) return;
      answerSubmitted.current = true;
      const result = submitBlueprintAnswer(game, progress, false);
      setProgress(result.progress); setFinished(result.finished); setOutcome(false);
      return;
    }
    const timer = window.setTimeout(() => setTimeLeft((current) => current === null ? null : Math.max(0, current - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [game, item, itemIndex, outcome, progress, timeLeft]);

  const speak = useCallback((text: string) => {
    if (!("speechSynthesis" in window)) { setError("Audio pengucapan tidak tersedia. Anda tetap dapat membaca teksnya."); return; }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = game?.language === "id" ? "id-ID" : "en-US";
    window.speechSynthesis.speak(utterance);
  }, [game?.language]);

  const submit = useCallback((answerOverride?: unknown) => {
    if (!game || !item || !progress || answerSubmitted.current || outcome !== null) return;
    if (isPublicMode && !answerComplete && answerOverride === undefined) return;
    answerSubmitted.current = true;
    let normalizedAnswer = answerOverride === undefined ? answer : answerOverride;
    if (game.template === "sentence-builder") normalizedAnswer = sentenceWords;
    if (game.template === "word-search") normalizedAnswer = wordGuess;
    const correct = evaluateBlueprintAnswer(game, item, normalizedAnswer);
    setOutcome(correct);
    const speedBonus = timeLeft !== null && questionTimeLimitSec > 0
      ? Math.floor((Math.max(0, timeLeft) / questionTimeLimitSec) * 100)
      : 0;
    const result = submitBlueprintAnswer(game, progress, correct, speedBonus);
    setProgress(result.progress);
    setFinished(result.finished);
  }, [answer, answerComplete, game, isPublicMode, item, outcome, progress, questionTimeLimitSec, sentenceWords, timeLeft, wordGuess]);

  useEffect(() => {
    if (!game || game.template !== "multiple-choice-quiz" && game.template !== "listen-and-choose" || outcome !== null) return;
    const handleKey = (event: KeyboardEvent) => {
      const key = Number(event.key);
      if (key >= 1 && key <= Math.min(5, options.length)) {
        const displayedOption = options[key - 1];
        const originalIndex = item?.options?.findIndex((entry) => entry.id === displayedOption?.id) ?? key - 1;
        chooseOption(originalIndex);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [answer, answerComplete, answerReady, game, item?.options, options, outcome, submit]);

  function advance() {
    if (finished || !game || itemIndex >= game.items.length - 1) { setFinished(true); setOutcome(null); return; }
    const nextIndex = itemIndex + 1;
    setAnswerReady(false);
    setSentenceOptions(game.template === "sentence-builder" ? shuffled(game.items[nextIndex]?.words || []) : []);
    answerSubmitted.current = false;
    setItemIndex(nextIndex); setAnswer(null); setOutcome(null); setSentenceWords([]); setWordGuess([]); setBankIndex(0); setTimeLeft((isPublicMode ? game.items[nextIndex]?.timeLimitSec : game.settings.timeLimitSec) ?? null);
  }
  function restartGame() {
    if (!game) return;
    answerSubmitted.current = false;
    setAnswerReady(false);
    setItemIndex(0); setProgress(initialGameProgress(game)); setAnswer(null); setOutcome(null); setFinished(false); setTimeLeft((isPublicMode ? game.items[0]?.timeLimitSec : game.settings.timeLimitSec) ?? null); setSentenceOptions(game.template === "sentence-builder" ? shuffled(game.items[0]?.words || []) : []); setSentenceWords([]); setWordGuess([]); setBankIndex(0); setScoreSaveStatus("idle"); scoreSavedForGame.current = null;
  }
  function chooseOption(index: number) {
    if (!answerReady || answerSubmitted.current || outcome !== null) return;
    setAnswer(index);
    if (game?.template === "multiple-choice-quiz" || game?.template === "listen-and-choose") submit(index);
  }

  if (loading) return <main className="grid min-h-screen place-items-center bg-[#f3e9d5] text-[#244b3a]"><p className="flex items-center gap-3"><Loader2 className="h-5 w-5 animate-spin" />memuat kuis…</p></main>;
  if (error || !game || !progress || !item) return <main className="grid min-h-screen place-items-center bg-[#f3e9d5] px-4 text-center"><div><h1 className="text-2xl font-bold text-[#183b2d]">Kuis belum bisa dibuka</h1><p role="alert" className="mt-2 text-sm text-[#625f54]">{error || "Silakan coba lagi."}</p><Link href="/games" className="mt-5 inline-flex min-h-11 items-center gap-2 font-bold text-[#244b3a] underline"><ArrowLeft className="h-4 w-4" />Kembali ke katalog</Link></div></main>;

  if (finished && outcome === null && saveHistory && scoreSaveStatus !== "idle") return <main className="grid min-h-dvh place-items-center bg-[#183b2d] px-4 py-10 text-[#20251f]"><section aria-live="polite" className="w-full max-w-lg rounded-2xl border border-[#c9bda7] bg-white p-6 text-center shadow-sm sm:p-8"><Trophy className="mx-auto h-10 w-10 text-[#ba472f]" /><h1 className="mt-4 font-display text-3xl font-bold text-[#183b2d]">Bagus, kamu sudah berlatih!</h1><p className="mt-2 text-sm text-[#4e4a40]">Skor {progress.score} · {game.title}</p><p role="status" className={`mt-4 text-sm font-semibold ${scoreSaveStatus === "error" ? "text-[#943520]" : "text-[#244b3a]"}`}>{scoreSaveStatus === "saving" ? "Menyimpan skor ke riwayat akun…" : scoreSaveStatus === "saved" ? "Skor tersimpan di Riwayat Kuis akun Anda." : "Skor belum tersimpan. Periksa koneksi lalu coba lagi."}</p>{scoreSaveStatus === "error" && <button type="button" onClick={() => setScoreSaveAttempt((attempt) => attempt + 1)} className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-[#244b3a] px-5 text-sm font-bold text-white">Coba simpan lagi</button>}<div className="mt-5 flex flex-col justify-center gap-3 sm:flex-row"><button type="button" onClick={restartGame} className="inline-flex min-h-12 items-center justify-center rounded-lg bg-[#ba472f] px-5 text-sm font-bold text-white hover:bg-[#943520]">Main lagi</button><Link href="/games" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-[#244b3a] px-5 font-bold text-[#244b3a]"><ArrowLeft className="h-4 w-4" />Kembali ke Kuis</Link></div></section></main>;

  const templateTitle = GAME_TEMPLATES.find((entry) => entry.id === game.template)?.title;
  const practicedWords = (entry: GameBlueprintItem) => entry.vocabulary?.map((word) => word.term)
    || entry.pairs?.flatMap((pair) => [pair.left, pair.right])
    || entry.sortItems?.map((sortItem) => sortItem.text)
    || entry.words
    || entry.options?.map((option) => option.text)
    || [entry.prompt];
  const correctAnswerSummary = () => {
    if (game.template === "multiple-choice-quiz" || game.template === "listen-and-choose") return item.options?.[item.correctIndex ?? -1]?.text || "Tinjau kembali pilihan jawaban.";
    if (game.template === "sentence-builder") return (item.words || []).join(" ");
    if (game.template === "matching") return (item.pairs || []).map((pair) => `${pair.left} → ${pair.right}`).join(" · ");
    if (game.template === "drag-and-sort") return (item.sortItems || []).map((entry) => `${entry.text}: ${item.categories?.find((category) => category.id === entry.categoryId)?.label || "—"}`).join(" · ");
    if (game.template === "word-search") return (item.words || []).join(" · ");
    return item.vocabulary?.[Math.min(bankIndex, (item.vocabulary?.length || 1) - 1)]?.translation || "Kartu sudah dipelajari.";
  };
  const feedbackExplanation = item.explanation?.trim() || (timeLeft === 0 && outcome === false
    ? `Waktu habis. Jawaban yang benar: ${correctAnswerSummary()}`
    : outcome ? "Jawabanmu sudah diperiksa." : `Jawaban yang benar: ${correctAnswerSummary()}`);

  if (finished && outcome === null) return <main className="min-h-dvh bg-[#183b2d] px-4 py-8 text-white sm:px-8 sm:py-12"><section className="mx-auto max-w-3xl rounded-2xl border border-white/20 bg-white p-5 text-[#20251f] shadow-lg sm:p-8"><div className="border-b border-[#d2c5ad] py-4"><p className="text-sm font-semibold text-[#625f54]">Hasil Kuis · {playerName}</p><h1 className="mt-2 font-display text-3xl font-bold text-[#183b2d] sm:text-4xl">Bagus, kamu sudah berlatih!</h1><p className="mt-3 text-[#3d4038]">{game.title} · {progress.correct} dari {progress.answered} jawaban benar</p><div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm font-bold"><span>Skor {progress.score}</span><span>Akurasi {progress.answered ? Math.round((progress.correct / progress.answered) * 100) : 0}%</span></div></div><section className="mt-7"><h2 className="text-xl font-bold text-[#183b2d]">Kata yang dilatih</h2><ul className="mt-3 divide-y divide-[#d2c5ad]">{game.items.map((entry, index) => <li key={entry.id} className="py-3"><p className="text-sm font-bold text-[#244b3a]">{index + 1}. {entry.prompt}</p><p className="mt-1 text-sm text-[#3d4038]">{practicedWords(entry).filter(Boolean).join(" · ")}</p></li>)}</ul></section><div className="mt-7 flex flex-col gap-3 sm:flex-row"><button type="button" onClick={restartGame} className="inline-flex min-h-12 items-center justify-center rounded-lg bg-[#ba472f] px-6 text-sm font-bold text-white hover:bg-[#943520]">Main lagi</button><Link href="/games" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-[#244b3a] px-6 text-sm font-bold text-[#244b3a]"><ArrowLeft className="h-4 w-4" />Kembali ke Kuis</Link></div></section></main>;

  return <main className="grid h-dvh min-h-dvh grid-rows-[minmax(0,1fr)] overflow-hidden bg-[#183b2d] px-3 py-2 text-white sm:px-6 sm:py-3"><div className="mx-auto grid h-full min-h-0 w-full max-w-5xl grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-2 sm:gap-3">
    <header className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-white/15 bg-[#10271e] px-3 py-1.5"><Link href="/games" className="inline-flex min-h-11 shrink-0 items-center gap-2 text-sm font-bold text-white"><ArrowLeft className="h-4 w-4" />Keluar</Link><div className="min-w-0 flex-1 text-center"><h1 className="truncate text-sm font-bold text-white sm:text-base">{game.title}</h1><p className="truncate text-xs text-[#d5e0d4]">{templateTitle} · {game.level}</p></div><span className="shrink-0 text-right text-sm font-bold tabular-nums text-[#f2d46d]">{progress.score} pt</span></header>
    <section aria-label="Kemajuan kuis" className="rounded-xl border border-white/15 bg-[#10271e] px-3 py-2"><div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm"><span className="font-bold">Soal {itemIndex + 1} dari {game.items.length}</span>{timeLeft !== null && <span aria-live="polite" className="font-bold tabular-nums">Waktu {timeLeft} dtk</span>}<span className="font-semibold text-[#d5e0d4]">{progress.correct} benar · {progress.score} poin</span></div><div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/15" role="progressbar" aria-label={timeLeft === null ? "Progres kuis" : "Waktu tersisa"} aria-valuemin={0} aria-valuemax={timeLeft === null ? 100 : questionTimeLimitSec} aria-valuenow={timeLeft ?? Math.round(((itemIndex + 1) / game.items.length) * 100)}><div className="h-full rounded-full bg-[#e5bf4f] transition-[width] duration-1000 motion-reduce:transition-none" style={{ width: `${timeLeft === null ? ((itemIndex + 1) / game.items.length) * 100 : questionTimeLimitSec ? Math.max(0, (timeLeft / questionTimeLimitSec) * 100) : 0}%` }} /></div></section>
    <div className="mx-auto grid min-h-0 w-full max-w-4xl grid-rows-[auto_minmax(0,1fr)] overflow-hidden rounded-2xl border border-white/20 bg-white text-[#20251f] shadow-lg"><div className="hidden sm:block"><GameCardHeader game={game} compact /></div><div className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)_auto] gap-2 overflow-hidden p-3 sm:p-4"><div className="flex min-h-0 max-h-[24dvh] min-w-0 items-center gap-2 overflow-y-auto"><div className="min-w-0 flex-1"><p className="truncate text-xs font-bold uppercase tracking-wide text-[#625f54]">{game.topic}</p><h2 title={item.prompt} className="text-[clamp(1rem,3.2vh,1.75rem)] font-bold leading-tight text-[#183b2d]">{item.prompt}</h2></div>{item.imageUrl && <img src={item.imageUrl} alt="Gambar soal" className="max-h-[20dvh] w-[22%] shrink-0 rounded-lg object-contain" />}{(game.template === "listen-and-choose" || game.template === "word-bank") && <button type="button" aria-label="Dengarkan pengucapan" className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-[#b8aa8e] px-2 text-sm font-bold text-[#244b3a]" onClick={() => speak(item.audioText || item.vocabulary?.[bankIndex % (item.vocabulary.length || 1)]?.term || item.prompt)}><Volume2 className="h-5 w-5" /></button>}</div>

      <div aria-disabled={!answerReady || outcome !== null} className={`min-h-0 overflow-y-auto overscroll-contain touch-pan-y ${!answerReady || outcome !== null ? "pointer-events-none" : ""}`}>
      {(game.template === "multiple-choice-quiz" || game.template === "listen-and-choose") && <div className="grid min-h-full grid-cols-1 auto-rows-fr gap-3 p-1 [@media(min-height:48rem)]:grid-cols-2">{options.map((option, index) => { const originalIndex = item.options?.findIndex((entry) => entry.id === option.id) ?? index; const optionColors = ["#244b3a", "#a8402b", "#8d6719", "#365c70"]; return <button key={option.id} type="button" disabled={!answerReady || outcome !== null} onClick={() => chooseOption(originalIndex)} className={`flex min-h-16 items-center gap-3 rounded-xl border-2 px-3 py-2 text-left text-[clamp(1.25rem,2.2vh,1.75rem)] font-bold leading-tight text-white shadow-sm transition-colors touch-manipulation focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ba472f] ${answer === originalIndex ? "ring-4 ring-[#e5bf4f]" : ""}`} style={{ backgroundColor: outcome === null ? optionColors[index % optionColors.length] : outcome ? "#244b3a" : "#873d2b", borderColor: answer === originalIndex ? "#e5bf4f" : "rgba(255,255,255,.35)" }}><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/15 text-lg font-black">{String.fromCharCode(65 + index)}</span><span className="min-w-0 [overflow-wrap:anywhere]">{option.text}</span></button>; })}</div>}

      {game.template === "drag-and-sort" && <div className="space-y-3">{item.sortItems?.map((entry, index) => <div key={`${entry.text}-${index}`} className="grid gap-2 sm:grid-cols-[1fr_1fr] sm:items-center"><span className="rounded-lg border border-[#d2c5ad] bg-white p-3 text-sm font-bold">{entry.text}</span><select aria-label={`Kategori untuk ${entry.text}`} disabled={outcome !== null || !answerReady} className="min-h-12 rounded-lg border border-[#b8aa8e] bg-white px-3 text-sm" value={Array.isArray(answer) ? String(answer[index] || "") : ""} onChange={(event) => { const values = Array.isArray(answer) ? [...answer] : item.sortItems?.map(() => "") || []; values[index] = event.target.value; setAnswer(values); if (values.length > 0 && values.every((value) => typeof value === "string" && value.length > 0)) submit(values); }}><option value="">Pilih kategori</option>{item.categories?.map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}</select></div>)}</div>}

      {game.template === "sentence-builder" && <div className="space-y-3"><div className="min-h-14 rounded-lg border border-dashed border-[#b8aa8e] bg-white p-3 text-sm">{sentenceWords.join(" ") || "Pilih kata untuk membentuk kalimat"}</div><div className="flex flex-wrap gap-2">{sentenceOptions.map((word, index) => <button key={`${item.id}-word-${index}`} type="button" disabled={!answerReady || sentenceWords.filter((entry) => entry === word).length >= (item.words || []).filter((entry) => entry === word).length} onClick={() => setSentenceWords((current) => [...current, word])} className="min-h-11 touch-manipulation rounded-lg border border-[#d2c5ad] bg-white px-4 text-sm font-bold">{word}</button>)}</div><button type="button" disabled={!answerReady} className="min-h-11 text-sm font-bold text-[#244b3a] underline" onClick={() => setSentenceWords((current) => current.slice(0, -1))}>Urungkan kata terakhir</button></div>}

      {game.template === "matching" && <div className="space-y-3">{item.pairs?.map((pair, index) => <label key={`${pair.left}-${index}`} className="grid gap-2 sm:grid-cols-[1fr_1fr] sm:items-center"><span className="rounded-lg border border-[#d2c5ad] bg-white p-3 text-sm font-bold">{pair.left}</span><select aria-label={`Pasangan untuk ${pair.left}`} disabled={!answerReady || outcome !== null} className="min-h-12 rounded-lg border border-[#b8aa8e] bg-white px-3 text-sm" value={Array.isArray(answer) ? String(answer[index]?.right || "") : ""} onChange={(event) => { const values = Array.isArray(answer) ? [...answer] : item.pairs?.map((entry) => ({ left: entry.left, right: "" })) || []; values[index] = { left: pair.left, right: event.target.value }; setAnswer(values); if (values.length > 0 && values.every((value) => Boolean(value.right.trim()))) submit(values); }}><option value="">Pilih pasangan</option>{item.pairs?.map((entry) => <option key={entry.right} value={entry.right}>{entry.right}</option>)}</select></label>)}</div>}

      {game.template === "word-bank" && <div className="mt-7 space-y-3">{(() => { const entry = item.vocabulary?.[Math.min(bankIndex, (item.vocabulary?.length || 1) - 1)]; return entry ? <article className="rounded-lg border border-[#d2c5ad] bg-white p-5"><p className="text-xs font-bold text-[#625f54]">Kartu {bankIndex + 1} dari {item.vocabulary?.length}</p><h3 className="mt-2 text-2xl font-bold text-[#183b2d]">{entry.term}</h3><p className="mt-1 text-base text-[#3d4038]">{entry.translation}</p>{entry.example && <p className="mt-3 text-sm italic text-[#625f54]">{entry.example}</p>}<button type="button" onClick={() => speak(entry.pronunciation || entry.term)} className="mt-3 inline-flex min-h-10 items-center gap-2 text-sm font-bold text-[#244b3a]"><Volume2 className="h-4 w-4" />Dengarkan</button></article> : null; })()}<button type="button" disabled={outcome !== null} onClick={() => { if (bankIndex + 1 < (item.vocabulary?.length || 1)) setBankIndex(bankIndex + 1); else setAnswer("reviewed"); }} className="min-h-11 rounded-lg bg-[#244b3a] px-4 text-sm font-bold text-white disabled:opacity-45">{bankIndex + 1 < (item.vocabulary?.length || 1) ? "Kosakata berikutnya" : "Selesai mempelajari"}</button></div>}

      {game.template === "word-search" && <div className="space-y-3"><div className="inline-grid gap-1 rounded-lg border border-[#d2c5ad] bg-white p-3 font-bold text-[#183b2d]">{item.grid?.map((row, index) => <div key={index} className="tracking-[0.35em]">{row.split("").join(" ")}</div>)}</div><p className="text-sm text-[#3d4038]">Cari: {item.words?.join(" · ")}</p><div className={!answerReady ? "pointer-events-none" : ""}><TagInput label="Kata yang ditemukan" values={wordGuess} onChange={setWordGuess} uppercase placeholder="Tulis kata, lalu tekan Enter" /></div></div>}
      </div>

      {outcome !== null && <div role="status" className={`mt-6 flex items-start gap-3 rounded-lg p-4 text-sm motion-safe:animate-[fadeIn_.22s_ease-out] ${outcome ? "bg-[#e6eadf] text-[#183b2d]" : "bg-[#fff0e9] text-[#943520]"}`}>{outcome ? <Check className="h-5 w-5 shrink-0" /> : <X className="h-5 w-5 shrink-0" />}<div><strong>{outcome ? "Jawaban benar!" : "Belum tepat."}</strong><p className="mt-1 leading-6">{feedbackExplanation}</p></div></div>}
      <div className="sticky bottom-0 flex min-h-14 items-center justify-center border-t border-[#e1d9ca] bg-white pt-2">{outcome === null ? (game.template === "sentence-builder" || game.template === "word-search" || game.template === "word-bank") ? <div className="flex w-full flex-col items-stretch gap-1"><button type="button" disabled={!answerReady || (game.template === "sentence-builder" || game.template === "word-search") && !answerComplete} onClick={submit} className="min-h-12 w-full rounded-xl bg-[#ba472f] px-5 text-base font-extrabold text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-45 touch-manipulation">Periksa jawaban</button>{!answerComplete && <p className="text-center text-xs font-medium text-[#625f54]">Lengkapi jawaban sebelum memeriksa.</p>}</div> : <span className="text-center text-sm font-semibold text-[#625f54]">{answerReady ? "Pilih jawaban untuk melanjutkan." : "Soal siap sebentar lagi…"}</span> : <button type="button" onClick={advance} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#244b3a] px-6 text-base font-extrabold text-white shadow-sm hover:bg-[#183b2d] touch-manipulation">{finished || itemIndex === game.items.length - 1 ? "Lihat hasil" : "Selanjutnya"}<ArrowRight className="h-5 w-5" /></button>}</div>
    </div></div>
    <p className="truncate text-center text-xs text-[#d5e0d4]">{questionTimeLimitSec > 0 ? `Waktu soal ini: ${questionTimeLimitSec} detik` : "Main sesuai ritmemu sendiri"}</p>
  </div></main>;
}
