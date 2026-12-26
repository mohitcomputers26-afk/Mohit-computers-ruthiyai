import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  Eye,
  FlipHorizontal2,
  Grid2x2,
  IdCard,
  Printer,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
} from 'lucide-react';
import {
  ENHANCE_PRESETS,
  type EnhanceAdjustments,
  type EnhancePreset,
  type PrintJob,
} from '../types';
import {
  getDefaultAdjustmentsForPreset,
  loadImageElement,
  renderEnhancedCanvas,
} from '../utils/imageEnhance';
import { printDataUrlAtPaperSize } from '../utils/printEngine';

interface PhotoCleanStudioProps {
  job: PrintJob;
  adjustments: EnhanceAdjustments;
  showHindi: boolean;
  onChangeAdjustments: (next: EnhanceAdjustments) => void;
  onPrintComplete: (jobId: string) => void;
  onAddToSheet: (jobId: string) => void;
  onSendToIdCard?: (jobId: string) => void;
  onUpdatePreset: (jobId: string, preset: EnhancePreset) => void;
}

export function PhotoCleanStudio({
  job,
  adjustments,
  showHindi,
  onChangeAdjustments,
  onPrintComplete,
  onAddToSheet,
  onSendToIdCard,
  onUpdatePreset,
}: PhotoCleanStudioProps) {
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const loadedImgRef = useRef<HTMLImageElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [renderMs, setRenderMs] = useState<number | null>(null);
  const [dimensions, setDimensions] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    loadedImgRef.current = null;

    loadImageElement(job.url)
      .then((img) => {
        if (!active) return;
        loadedImgRef.current = img;
        setDimensions({ w: img.naturalWidth, h: img.naturalHeight });
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setLoadError('Could not load image file from the print queue.');
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [job.url]);

  useEffect(() => {
    const img = loadedImgRef.current;
    const target = previewCanvasRef.current;
    if (!img || !target || loading) return;

    const timer = window.setTimeout(() => {
      const t0 = performance.now();
      const effectiveAdj: EnhanceAdjustments = compareOriginal
        ? {
            ...adjustments,
            preset: 'original',
            brightness: 0,
            contrast: 0,
            sharpness: 0,
            whiteness: 0,
          }
        : adjustments;
      const result = renderEnhancedCanvas(img, effectiveAdj, 1400);
      target.width = result.width;
      target.height = result.height;
      const ctx = target.getContext('2d');
      ctx?.drawImage(result, 0, 0);
      setRenderMs(Math.round(performance.now() - t0));
    }, 24);

    return () => window.clearTimeout(timer);
  }, [adjustments, compareOriginal, loading, job.url]);

  const applyPreset = (preset: EnhancePreset) => {
    const defaults = getDefaultAdjustmentsForPreset(preset);
    onChangeAdjustments({
      ...adjustments,
      ...defaults,
      preset,
    });
    onUpdatePreset(job.id, preset);
  };

  const handlePrint = async (paper: 'a4' | '4x6') => {
    const img = loadedImgRef.current;
    if (!img) return;
    setPrinting(true);
    try {
      const fullCanvas = renderEnhancedCanvas(img, adjustments, 2200);
      const isLandscape = fullCanvas.width > fullCanvas.height;
      const resolvedPaper = paper === '4x6' ? (isLandscape ? '6x4' : '4x6') : 'a4';
      const dataUrl = fullCanvas.toDataURL('image/jpeg', 0.96);
      const ok = await printDataUrlAtPaperSize(dataUrl, resolvedPaper, job.copies, job.fileName);
      if (ok) {
        onPrintComplete(job.id);
      }
    } finally {
      setPrinting(false);
    }
  };

  const handleDownload = () => {
    const img = loadedImgRef.current;
    if (!img) return;
    const fullCanvas = renderEnhancedCanvas(img, adjustments, 2400);
    const dataUrl = fullCanvas.toDataURL('image/jpeg', 0.95);
    const link = document.createElement('a');
    const baseName = job.fileName.replace(/\.[^.]+$/, '');
    link.href = dataUrl;
    link.download = `${baseName}-clean.jpg`;
    link.click();
  };

  return (
    <div className="flex h-full flex-col lg:flex-row">
      {/* Main Canvas Stage */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E6EC] bg-white px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 className="truncate font-display text-sm font-semibold text-[#0F172A]">
              {job.fileName}
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B] tabular-nums">
              {job.customerName ? `${job.customerName} · ` : ''}
              {dimensions ? `${dimensions.w} × ${dimensions.h} px` : 'Loading image'}
              {renderMs !== null ? ` · Cleaned in ${renderMs} ms` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCompareOriginal((v) => !v)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                compareOriginal
                  ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                  : 'border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC]'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              {compareOriginal ? 'Showing Original' : 'Compare Original'}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#334155] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Save Clean
            </button>
          </div>
        </div>

        {/* Viewport stage */}
        <div className="paper-stage relative flex min-h-[360px] flex-1 items-center justify-center overflow-auto p-5 sm:p-8">
          {loading && (
            <div className="rounded-lg border border-[#E2E6EC] bg-white px-5 py-3 text-sm text-[#475569]">
              Applying automatic cleanup...
            </div>
          )}
          {loadError && (
            <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-5 py-3 text-sm text-[#B91C1C]">
              {loadError}
            </div>
          )}
          <canvas
            ref={previewCanvasRef}
            className={`max-h-[calc(100vh-220px)] max-w-full rounded bg-white shadow-md ${
              loading || loadError ? 'hidden' : 'block'
            }`}
          />
        </div>
      </div>

      {/* Right Control Rail */}
      <aside className="w-full shrink-0 border-t border-[#E2E6EC] bg-white lg:w-[300px] lg:overflow-y-auto lg:border-l lg:border-t-0">
        <div className="space-y-5 p-4 sm:p-5">
          {/* Quick Actions */}
          <div className="space-y-2">
            <button
              type="button"
              disabled={loading || printing}
              onClick={() => handlePrint('a4')}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:bg-[#94A3B8]"
            >
              <Printer className="h-4 w-4" />
              {printing ? 'Preparing Print...' : `Print A4 (${job.copies}×)`}
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={loading || printing}
                onClick={() => handlePrint('4x6')}
                className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] whitespace-nowrap"
              >
                <Printer className="h-3.5 w-3.5" />
                4×6 Full
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => onAddToSheet(job.id)}
                className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 text-xs font-semibold text-[#1D4ED8] hover:bg-[#DBEAFE] whitespace-nowrap"
              >
                <Grid2x2 className="h-3.5 w-3.5" />
                4×6 Passport
              </button>
            </div>
            {onSendToIdCard && (
              <button
                type="button"
                disabled={loading}
                onClick={() => onSendToIdCard(job.id)}
                className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9] whitespace-nowrap"
              >
                <IdCard className="h-3.5 w-3.5 text-[#1D4ED8]" />
                ID Card (Double Side · 1 Page)
              </button>
            )}
          </div>

          <hr className="border-[#E2E6EC]" />

          {/* Auto-clean presets */}
          <div>
            <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#64748B]" />
              <span>{showHindi ? 'Auto Clean Mode / ऑटो साफ़' : 'Auto Clean Mode'}</span>
            </div>
            <div className="space-y-1.5">
              {ENHANCE_PRESETS.map((p) => {
                const active = adjustments.preset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyPreset(p.id)}
                    className={`flex w-full items-start justify-between rounded-lg border px-3 py-2 text-left transition-colors ${
                      active
                        ? 'border-[#1D4ED8] bg-[#EFF6FF]/70'
                        : 'border-[#E2E6EC] bg-white hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <div className="text-xs font-semibold text-[#0F172A]">
                        {p.label}
                        {showHindi ? ` · ${p.hindiLabel}` : ''}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#64748B] leading-snug">
                        {p.shortDesc}
                      </div>
                    </div>
                    {active && <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#1D4ED8]" />}
                  </button>
                );
              })}
            </div>
          </div>

          <hr className="border-[#E2E6EC]" />

          {/* Transform controls */}
          <div>
            <div className="mb-2 text-xs font-semibold text-[#0F172A]">Rotate &amp; Crop</div>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onChangeAdjustments({
                    ...adjustments,
                    rotation: (adjustments.rotation + 270) % 360,
                  })
                }
                className="flex h-9 items-center justify-center gap-1 rounded-lg border border-[#CBD5E1] bg-white text-xs font-medium text-[#334155] hover:bg-[#F8FAFC]"
                title="Rotate left 90°"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Left
              </button>
              <button
                type="button"
                onClick={() =>
                  onChangeAdjustments({
                    ...adjustments,
                    rotation: (adjustments.rotation + 90) % 360,
                  })
                }
                className="flex h-9 items-center justify-center gap-1 rounded-lg border border-[#CBD5E1] bg-white text-xs font-medium text-[#334155] hover:bg-[#F8FAFC]"
                title="Rotate right 90°"
              >
                <RotateCw className="h-3.5 w-3.5" />
                Right
              </button>
              <button
                type="button"
                onClick={() =>
                  onChangeAdjustments({
                    ...adjustments,
                    flipX: !adjustments.flipX,
                  })
                }
                className={`flex h-9 items-center justify-center gap-1 rounded-lg border text-xs font-medium transition-colors ${
                  adjustments.flipX
                    ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                    : 'border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC]'
                }`}
                title="Flip horizontally"
              >
                <FlipHorizontal2 className="h-3.5 w-3.5" />
                Flip
              </button>
            </div>

            <div className="mt-2 grid grid-cols-2 gap-1.5 rounded-lg bg-[#F1F5F9] p-1">
              {(
                [
                  { id: 'none', label: 'Full Frame' },
                  { id: 'passport', label: 'Passport 35×45' },
                  { id: '4x6', label: 'Ratio 4×6' },
                  { id: 'id-card', label: 'ID Card' },
                ] as const
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onChangeAdjustments({ ...adjustments, cropMode: c.id })}
                  className={`h-8 rounded-md px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    adjustments.cropMode === c.id
                      ? 'bg-white text-[#1D4ED8] shadow-sm'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <hr className="border-[#E2E6EC]" />

          {/* Manual Sliders */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#0F172A]">Fine Tune</span>
              <button
                type="button"
                onClick={() => applyPreset(adjustments.preset)}
                className="text-[11px] font-medium text-[#1D4ED8] hover:underline"
              >
                Reset
              </button>
            </div>

            {[
              {
                key: 'brightness' as const,
                label: 'Brightness',
                min: -40,
                max: 40,
                value: adjustments.brightness,
              },
              {
                key: 'contrast' as const,
                label: 'Contrast',
                min: -30,
                max: 50,
                value: adjustments.contrast,
              },
              {
                key: 'whiteness' as const,
                label: 'White Background',
                min: 0,
                max: 100,
                value: adjustments.whiteness,
              },
              {
                key: 'sharpness' as const,
                label: 'Sharpness',
                min: 0,
                max: 100,
                value: adjustments.sharpness,
              },
            ].map((s) => (
              <div key={s.key}>
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <label htmlFor={`slider-${s.key}`} className="text-[#475569]">
                    {s.label}
                  </label>
                  <span className="font-mono text-[#0F172A] tabular-nums">{s.value}</span>
                </div>
                <input
                  id={`slider-${s.key}`}
                  type="range"
                  min={s.min}
                  max={s.max}
                  value={s.value}
                  onChange={(e) =>
                    onChangeAdjustments({
                      ...adjustments,
                      [s.key]: Number(e.target.value),
                    })
                  }
                  className="h-1.5 w-full cursor-pointer"
                />
              </div>
            ))}
          </div>

          {job.note && (
            <div className="rounded-lg border border-[#E2E6EC] bg-[#F8FAFC] p-3">
              <div className="text-[11px] font-semibold text-[#334155]">Customer Note</div>
              <p className="mt-1 text-xs text-[#475569]">{job.note}</p>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
