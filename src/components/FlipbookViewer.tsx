"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  Maximize2,
  Minimize2,
  X,
  ZoomIn,
  ZoomOut,
  RefreshCw,
} from "lucide-react";

interface SignedPage {
  pageNumber: number;
  imageUrl: string;
}

interface FlipbookViewerProps {
  slug?: string;
  moduleTitle: string;
  initialPages?: SignedPage[];
  watermarkText?: string;
  pdfUrl?: string;
  downloadUrl?: string;
  downloadLabel?: string;
}

type RenderTask = { cancel: () => void; promise: Promise<unknown> };

export default function FlipbookViewer({
  slug,
  moduleTitle,
  initialPages = [],
  watermarkText,
  pdfUrl,
  downloadUrl,
  downloadLabel = "Download File Asli",
}: FlipbookViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const loadingTaskRef = useRef<{ destroy: () => Promise<void> } | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfDocRef = useRef<any>(null);
  const touchPointsRef = useRef(new Map<number, { x: number; y: number }>());
  const gestureRef = useRef<{ x: number; y: number; lastX: number; lastY: number; pinchDistance: number; pinchZoom: number; doubleTap: boolean } | null>(null);
  const lastTapRef = useRef(0);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRendering, setIsRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [numPages, setNumPages] = useState(initialPages.length || 0);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [docReady, setDocReady] = useState(false);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });

  const isPdfMode = Boolean(pdfUrl);
  const effectiveTotal = isPdfMode ? numPages : initialPages.length;
  const downloadFileName = downloadLabel.replace(/^Unduh\s*\((.*)\)$/i, "$1").replace(/^Unduh file asli$/i, "materi.pdf").replace(/^Download File Asli$/i, "materi.pdf");

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setStageSize((current) => current.width === width && current.height === height ? current : { width, height });
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [isFullscreen]);

  useEffect(() => {
    if (!isFullscreen) return;
    const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!viewport) return;
    const original = viewport.content;
    viewport.content = original.replace(/,\s*maximum-scale=[^,]+/i, "").replace(/,\s*user-scalable=no/i, "");
    return () => { viewport.content = original; };
  }, [isFullscreen]);

  // Load PDF document quickly and render first page ASAP
  useEffect(() => {
    if (!isPdfMode || !pdfUrl) { setIsLoading(false); return; }
    let cancelled = false;
    setIsLoading(true); setError(null); setDocReady(false); setNumPages(0); setPage(1); setZoom(1);
    pdfDocRef.current = null;
    loadingTaskRef.current = null;

    (async () => {
      try {
        const pdfjs: any = await import("pdfjs-dist");
        if (cancelled) return;
        try {
          (pdfjs as any).GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        } catch {}
        const loadingTask = pdfjs.getDocument({ url: pdfUrl, disableAutoFetch: false, disableStream: false });
        loadingTaskRef.current = loadingTask;
        const doc = await loadingTask.promise;
        if (cancelled) { await doc.destroy(); return; }
        pdfDocRef.current = doc;
        loadingTaskRef.current = null;
        setNumPages(doc.numPages || 0);
        setDocReady(true);
        setIsLoading(false); // allow canvas/preview area to show immediately; page render follows
      } catch {
        if (cancelled) return;
        setError("Gagal memuat PDF. Periksa koneksi atau unggah kembali file materi.");
        setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      try { renderTaskRef.current?.cancel(); } catch {}
      try { void loadingTaskRef.current?.destroy(); } catch {}
      try { pdfDocRef.current?.destroy?.(); } catch {}
      loadingTaskRef.current = null;
      pdfDocRef.current = null;
    };
  }, [isPdfMode, pdfUrl]);

  // Render current page (load per page). Moderate scale for speed; higher on zoom.
  useEffect(() => {
    if (!isPdfMode || !docReady) return;
    const doc = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || effectiveTotal === 0) return;

    let cancelled = false;
    setIsRendering(true);
    (async () => {
      try {
        try { renderTaskRef.current?.cancel(); } catch {}
        const pdfPage = await doc.getPage(page);
        if (cancelled) return;
        const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
        const baseViewport = pdfPage.getViewport({ scale: 1 });
        const stage = stageRef.current;
        const stageWidth = stageSize.width || (stage ? stage.clientWidth - parseFloat(getComputedStyle(stage).paddingLeft || "0") - parseFloat(getComputedStyle(stage).paddingRight || "0") : containerRef.current?.clientWidth || 960);
        const stageHeight = stageSize.height || stage?.clientHeight || 700;
        const availableWidth = Math.max(1, stageWidth);
        const availableHeight = Math.max(1, stageHeight);
        const mobileInline = !isFullscreen && window.matchMedia("(max-width: 767px)").matches;
        const fitScale = mobileInline ? availableWidth / baseViewport.width : Math.min(availableWidth / baseViewport.width, availableHeight / baseViewport.height);
        const renderScale = fitScale * dpr * zoom;
        const viewport = pdfPage.getViewport({ scale: renderScale });
        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) return;
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(viewport.width / (dpr * 1.0))}px`;
        canvas.style.height = `${Math.floor(viewport.height / (dpr * 1.0))}px`;
        const task = pdfPage.render({ canvasContext: ctx, viewport });
        renderTaskRef.current = task;
        await task.promise;
      } catch (e: any) {
        if (e?.name === "RenderingCancelledException") return;
        if (!cancelled) setError("Gagal merender halaman.");
      } finally {
        if (!cancelled) setIsRendering(false);
      }
    })();

    // prefetch neighbor pages lightly (warm cache) without rendering to canvas
    (async () => {
      try { if (page + 1 <= effectiveTotal) await doc.getPage(page + 1); } catch {}
    })();

    return () => { cancelled = true; };
  }, [isPdfMode, docReady, page, zoom, effectiveTotal, stageSize.width, stageSize.height, isFullscreen]);

  const setClampedZoom = (value: number) => setZoom(Math.max(1, Math.min(4, value)));
  const zoomStep = (direction: -1 | 1) => {
    const stops = [1, 1.25, 1.5, 2];
    setZoom((current) => direction < 0
      ? [...stops].reverse().find((stop) => stop < current - 0.001) ?? 1
      : stops.find((stop) => stop > current + 0.001) ?? 2);
  };

  function onStagePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (!isFullscreen || event.pointerType === "mouse") return;
    if ((event.target as HTMLElement).closest("button, a")) return;
    const stage = stageRef.current;
    if (!stage) return;
    stage.setPointerCapture(event.pointerId);
    const point = { x: event.clientX, y: event.clientY };
    touchPointsRef.current.set(event.pointerId, point);
    if (touchPointsRef.current.size >= 2) {
      const [a, b] = Array.from(touchPointsRef.current.values());
      gestureRef.current = { x: 0, y: 0, lastX: 0, lastY: 0, pinchDistance: Math.hypot(a.x - b.x, a.y - b.y), pinchZoom: zoom, doubleTap: false };
      return;
    }
    const now = Date.now();
    const doubleTap = now - lastTapRef.current < 320;
    lastTapRef.current = now;
    gestureRef.current = { x: point.x, y: point.y, lastX: point.x, lastY: point.y, pinchDistance: 0, pinchZoom: zoom, doubleTap };
    if (doubleTap) setClampedZoom(zoom > 1 ? 1 : 1.5);
  }

  function onStagePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const points = touchPointsRef.current;
    if (!points.has(event.pointerId) || !gestureRef.current) return;
    const point = { x: event.clientX, y: event.clientY };
    points.set(event.pointerId, point);
    const gesture = gestureRef.current;
    if (points.size >= 2) {
      const [a, b] = Array.from(points.values());
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (gesture.pinchDistance > 0) setClampedZoom(gesture.pinchZoom * distance / gesture.pinchDistance);
      event.preventDefault();
    } else if (zoom > 1) {
      const stage = stageRef.current;
      if (stage) { stage.scrollLeft -= point.x - gesture.lastX; stage.scrollTop -= point.y - gesture.lastY; }
      gesture.lastX = point.x; gesture.lastY = point.y;
      event.preventDefault();
    }
  }

  function onStagePointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current;
    const start = touchPointsRef.current.get(event.pointerId);
    if (gesture && start && touchPointsRef.current.size === 1 && zoom === 1 && !gesture.doubleTap) {
      const dx = event.clientX - gesture.x;
      const dy = event.clientY - gesture.y;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) setPage((current) => Math.max(1, Math.min(effectiveTotal || 1, current + (dx < 0 ? 1 : -1))));
    }
    touchPointsRef.current.delete(event.pointerId);
    if (touchPointsRef.current.size === 0) gestureRef.current = null;
    else {
      const remaining = Array.from(touchPointsRef.current.values())[0];
      gestureRef.current = { x: remaining.x, y: remaining.y, lastX: remaining.x, lastY: remaining.y, pinchDistance: 0, pinchZoom: zoom, doubleTap: true };
    }
  }

  async function toggleFullscreen() {
    if (!containerRef.current) return;
    if (isFullscreen || document.fullscreenElement) {
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
      if (window.matchMedia("(max-width: 767px)").matches) setZoom(1);
    } else {
      try {
        await containerRef.current.requestFullscreen();
        setIsFullscreen(true);
      } catch {
        setIsFullscreen(false);
      }
    }
  }

  useEffect(() => {
    function onFs() {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (!active && window.matchMedia("(max-width: 767px)").matches) setZoom(1);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "ArrowRight") setPage((p) => Math.min(effectiveTotal || 1, p + 1));
      if (e.key === "ArrowLeft") setPage((p) => Math.max(1, p - 1));
    }
    document.addEventListener("fullscreenchange", onFs);
    window.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("fullscreenchange", onFs); window.removeEventListener("keydown", onKey); };
  }, [effectiveTotal]);

  const canPrev = page > 1;
  const canNext = page < (effectiveTotal || 1);
  const legacySrc = useMemo(() => {
    if (isPdfMode) return null;
    const p = initialPages.find((x) => x.pageNumber === page) || initialPages[page - 1];
    return p?.imageUrl || null;
  }, [initialPages, isPdfMode, page]);

  return (
    <div ref={containerRef} role="region" aria-label={watermarkText ? `Materi kelas ${watermarkText}` : "Viewer materi"} className={`flex w-full flex-col overflow-hidden border border-[#E5E7EB] bg-white text-[#1A2E1A] ${isFullscreen ? "fixed inset-0 z-[100] h-[100dvh] max-h-[100dvh] rounded-none" : "h-auto rounded-xl md:h-[calc(100dvh-15rem)] md:min-h-[420px] md:max-h-[900px]"}`}>
      <header className={`flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-[#E5E7EB] bg-[#FDFBF7] px-2 md:h-16 md:px-4 ${isFullscreen ? "max-md:h-12" : ""}`}>
        <div className={`flex min-w-0 flex-1 items-center gap-2 ${isFullscreen ? "max-md:hidden" : ""}`}>
          <div className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#14532D] text-white md:flex"><BookOpen className="h-4 w-4" /></div>
          <div className="min-w-0 flex-1">
            <p className="truncate whitespace-nowrap text-[15px] font-extrabold leading-5 text-[#1A2E1A] md:text-sm">{moduleTitle}</p>
            <p className="hidden text-[10px] font-bold text-[#14532D] md:block">Flipbook Materi • Muat per halaman</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 md:gap-1.5">
          <div className="hidden items-center gap-1 md:flex">
            <button type="button" onClick={() => zoomStep(-1)} className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs font-bold hover:bg-[#FDFBF7] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ba472f]" title="Perkecil" aria-label="Perkecil"><ZoomOut className="h-4 w-4" />-</button>
            <span className="min-w-11 px-1 text-center text-xs font-bold text-[#1A2E1A]/70">{Math.round(zoom * 100)}%</span>
            <button type="button" onClick={() => zoomStep(1)} className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs font-bold hover:bg-[#FDFBF7] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ba472f]" title="Perbesar" aria-label="Perbesar"><ZoomIn className="h-4 w-4" />+</button>
            <button type="button" onClick={() => setZoom(1)} className="inline-flex min-h-11 items-center rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs font-bold hover:bg-[#FDFBF7] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ba472f]">Pas layar</button>
          </div>
          {downloadUrl && <a href={downloadUrl} download={downloadFileName} aria-label="Unduh PDF" title={`Unduh PDF · ${downloadFileName}`} className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-[#14532D] bg-[#14532D] text-white hover:bg-[#0F3F22] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ba472f] md:w-auto md:gap-1.5 md:px-3 md:text-xs md:font-bold"><Download className="h-5 w-5 md:h-4 md:w-4" /><span className="hidden md:inline">Unduh PDF</span></a>}
          <button type="button" onClick={toggleFullscreen} aria-label={isFullscreen ? "Tutup layar penuh" : "Buka layar penuh"} title={isFullscreen ? "Tutup" : "Layar penuh"} className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-[#E5E7EB] bg-white text-[#14532D] hover:bg-[#FDFBF7] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ba472f] md:w-auto md:gap-1.5 md:px-3 md:text-xs md:font-bold">
            {isFullscreen ? <X className="h-5 w-5 md:hidden" /> : <Maximize2 className="h-5 w-5 md:h-4 md:w-4" />}{isFullscreen && <Minimize2 className="hidden h-4 w-4 md:block" />}<span className="hidden md:inline">{isFullscreen ? "Keluar" : "Layar penuh"}</span>
          </button>
        </div>
      </header>

      <div ref={stageRef} onPointerDown={onStagePointerDown} onPointerMove={onStagePointerMove} onPointerUp={onStagePointerUp} onPointerCancel={(event) => { touchPointsRef.current.delete(event.pointerId); gestureRef.current = null; }} onDoubleClick={() => { if (window.matchMedia("(min-width: 768px)").matches) setZoom((current) => current > 1 ? 1 : 1.5); }} onWheel={(event) => { if (event.ctrlKey) { event.preventDefault(); setZoom((current) => Math.max(1, Math.min(4, current + (event.deltaY < 0 ? 0.1 : -0.1)))); } }} className={`relative min-h-0 flex-1 bg-[#FDFBF7] px-2 py-2 md:p-4 ${isFullscreen ? "overflow-auto max-md:touch-none" : "overflow-hidden max-md:flex-none [touch-action:pan-x_pan-y_pinch-zoom] md:overflow-auto md:[touch-action:auto]"}`}>
        {error && (
          <div className="mx-auto flex min-h-full max-w-lg flex-col items-center justify-center rounded-xl border border-[#E5E7EB] bg-white p-5 text-center">
            <p className="text-sm font-bold text-[#1A2E1A]">{error}</p>
            {downloadUrl && <a href={downloadUrl} download={downloadFileName} title="Unduh PDF" className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#14532D] bg-[#14532D] px-4 py-2 text-xs font-bold text-white">Unduh PDF</a>}
          </div>
        )}

        {!error && isPdfMode && (
          <div className={`mx-auto flex w-full items-center justify-center ${isFullscreen ? "min-h-full" : "md:min-h-full"}`}>
            {/* Page 1 / preview area shown immediately (no black screen). Canvas renders as soon as ready. */}
            {isLoading && !docReady && (
              <div className="flex min-h-28 w-full items-center justify-center gap-3 rounded-lg border border-[#E5E7EB] bg-white p-5">
                <div className="h-10 w-10 rounded-full border-2 border-[#14532D]/20 border-t-[#14532D] animate-spin" />
                <p className="text-sm font-bold text-[#14532D]">Menyiapkan halaman pertama…</p>
              </div>
            )}
            {(docReady || !isLoading) && (
              <div className={`flex w-full items-center justify-center ${zoom > 1 ? "h-max min-h-full w-max min-w-full" : isFullscreen ? "min-h-full" : "md:min-h-full"}`}>
                <canvas ref={canvasRef} role="img" aria-label={`Halaman ${page} dari ${effectiveTotal}`} className={`block border border-[#E5E7EB] bg-white rounded-sm object-contain ${zoom <= 1 ? "max-h-full max-w-full" : "max-h-none max-w-none"}`} />
                {isRendering && docReady && (
                  <div className="pointer-events-none absolute inset-x-0 top-2 flex justify-center">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/90 border border-[#E5E7EB] px-3 py-1 text-[11px] font-bold text-[#14532D]"><span className="h-3 w-3 rounded-full border-2 border-[#14532D]/30 border-t-[#14532D] animate-spin" />Memuat halaman…</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {!error && !isPdfMode && (
          <div className="mx-auto flex min-h-full w-full max-w-full items-center justify-center">
            {legacySrc ? (
              <img src={legacySrc} alt={`Halaman ${page}`} aria-label={`Halaman ${page}`} className="mx-auto block h-auto max-h-full max-w-full border border-[#E5E7EB] bg-white object-contain" style={zoom > 1 ? { width: `${zoom * 100}%`, maxWidth: "none" } : {}} />
            ) : (
              <div className="w-[min(92vw,720px)] aspect-[3/4] rounded-lg border border-[#E5E7EB] bg-white flex items-center justify-center text-sm font-bold text-[#1A2E1A]/60">Preview materi belum tersedia</div>
            )}
          </div>
        )}
        {isFullscreen && <div className="absolute bottom-3 right-3 z-10 flex gap-2 md:hidden"><button type="button" onClick={() => setClampedZoom(zoom - 0.25)} aria-label="Perkecil halaman" title="Perkecil" className="grid h-11 w-11 place-items-center rounded-full border border-[#d2c5ad] bg-white/95 text-[#14532D] shadow"><ZoomOut className="h-5 w-5" /></button><button type="button" onClick={() => setClampedZoom(zoom + 0.25)} aria-label="Perbesar halaman" title="Perbesar" className="grid h-11 w-11 place-items-center rounded-full border border-[#d2c5ad] bg-white/95 text-[#14532D] shadow"><ZoomIn className="h-5 w-5" /></button></div>}
      </div>

      <nav aria-label="Navigasi halaman materi" className="flex min-h-[56px] shrink-0 items-center justify-center gap-3 border-t border-[#E5E7EB] bg-white px-3 pt-1 pb-[env(safe-area-inset-bottom)] md:gap-5 md:px-5 md:py-2">
        <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={!canPrev} aria-label="Halaman sebelumnya" className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-[#E5E7EB] bg-white text-[#1A2E1A] hover:bg-[#FDFBF7] disabled:opacity-40 md:h-11 md:w-auto md:gap-1.5 md:px-4">
          <ChevronLeft className="h-5 w-5" /><span className="hidden md:inline">Sebelumnya</span>
        </button>
        <span className="flex min-w-0 items-center gap-2 whitespace-nowrap text-sm font-extrabold text-[#14532D]">
          <RefreshCw className={`hidden h-3 w-3 md:block ${isRendering ? "animate-spin" : ""}`} />
          <span className="md:hidden">{Math.min(page, Math.max(1, effectiveTotal || 1))} / {Math.max(1, effectiveTotal || 1)}</span>
          <span className="hidden md:inline">Halaman {Math.min(page, Math.max(1, effectiveTotal || 1))} dari {Math.max(1, effectiveTotal || 1)}</span>
        </span>
        <button type="button" onClick={() => setPage((p) => Math.min(Math.max(1, effectiveTotal || 1), p + 1))} disabled={!canNext} aria-label="Halaman berikutnya" className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-[#14532D] bg-[#14532D] text-white hover:bg-[#0F3F22] disabled:opacity-40 md:h-11 md:w-auto md:gap-1.5 md:px-4">
          <span className="hidden md:inline">Berikutnya</span><ChevronRight className="h-5 w-5" />
        </button>
      </nav>
    </div>
  );
}
