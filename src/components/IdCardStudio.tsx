import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  CheckSquare,
  Crop,
  Download,
  IdCard,
  Printer,
  RotateCw,
  Square,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  ENHANCE_PRESETS,
  ID_CARD_SPECS,
  type EnhancePreset,
  type IdCardLayoutMode,
  type IdCardPaper,
  type IdCardTypeId,
  type PrintJob,
} from '../types';
import {
  getDefaultAdjustmentsForPreset,
  loadImageElement,
  renderEnhancedCanvas,
  type NormalizedCropRect,
} from '../utils/imageEnhance';
import { printDataUrlAtPaperSize, renderIdCardSheetCanvas } from '../utils/printEngine';
import { IdCardCropModal } from './IdCardCropModal';

interface IdCardStudioProps {
  imageJobs: PrintJob[];
  frontJobId: string | null;
  backJobId: string | null;
  showHindi: boolean;
  onSelectFront: (jobId: string | null) => void;
  onSelectBack: (jobId: string | null) => void;
  onUploadFileForSide: (file: File, side: 'front' | 'back') => void;
  onMarkPrinted: (jobIds: string[]) => void;
}

export function IdCardStudio({
  imageJobs,
  frontJobId,
  backJobId,
  showHindi,
  onSelectFront,
  onSelectBack,
  onUploadFileForSide,
  onMarkPrinted,
}: IdCardStudioProps) {
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const frontInputRef = useRef<HTMLInputElement>(null);
  const backInputRef = useRef<HTMLInputElement>(null);

  const [cardTypeId, setCardTypeId] = useState<IdCardTypeId>('aadhaar-cr80');
  const [paper, setPaper] = useState<IdCardPaper>('a4');
  const [layoutMode, setLayoutMode] = useState<IdCardLayoutMode>('side-by-side');
  const [pairsPerPage, setPairsPerPage] = useState<number>(1);
  const [sheetCopies, setSheetCopies] = useState<number>(1);
  const [cleanPreset, setCleanPreset] = useState<EnhancePreset>('document');
  const [brightness, setBrightness] = useState<number>(6);
  const [contrast, setContrast] = useState<number>(24);
  const [whiteness, setWhiteness] = useState<number>(65);
  const [sharpness, setSharpness] = useState<number>(55);
  const [fitMode, setFitMode] = useState<'contain' | 'cover'>('contain');
  const [frontRotation, setFrontRotation] = useState<number>(0);
  const [backRotation, setBackRotation] = useState<number>(0);
  const [frontCrop, setFrontCrop] = useState<NormalizedCropRect | null>(null);
  const [backCrop, setBackCrop] = useState<NormalizedCropRect | null>(null);
  const [cropTargetSide, setCropTargetSide] = useState<'front' | 'back' | null>(null);
  const [autoClearAfterPrint, setAutoClearAfterPrint] = useState<boolean>(false);
  const [showCutGuides, setShowCutGuides] = useState<boolean>(true);
  const [showFoldLine, setShowFoldLine] = useState<boolean>(true);
  const [showCardBorder, setShowCardBorder] = useState<boolean>(true);
  const [showSideLabels, setShowSideLabels] = useState<boolean>(false);

  const [frontCanvas, setFrontCanvas] = useState<HTMLCanvasElement | null>(null);
  const [backCanvas, setBackCanvas] = useState<HTMLCanvasElement | null>(null);
  const [rendering, setRendering] = useState<boolean>(false);
  const [printing, setPrinting] = useState<boolean>(false);

  const spec = useMemo(
    () => ID_CARD_SPECS.find((s) => s.id === cardTypeId) ?? ID_CARD_SPECS[0],
    [cardTypeId],
  );

  const frontJob = useMemo(
    () => imageJobs.find((j) => j.id === frontJobId) ?? null,
    [imageJobs, frontJobId],
  );
  const backJob = useMemo(
    () => imageJobs.find((j) => j.id === backJobId) ?? null,
    [imageJobs, backJobId],
  );

  // Reset crop when a different job is assigned to Front/Back
  const prevFrontIdRef = useRef<string | null>(frontJobId);
  useEffect(() => {
    if (prevFrontIdRef.current !== frontJobId) {
      prevFrontIdRef.current = frontJobId;
      setFrontCrop(null);
    }
  }, [frontJobId]);

  const prevBackIdRef = useRef<string | null>(backJobId);
  useEffect(() => {
    if (prevBackIdRef.current !== backJobId) {
      prevBackIdRef.current = backJobId;
      setBackCrop(null);
    }
  }, [backJobId]);

  // Clean Front image
  useEffect(() => {
    if (!frontJob) {
      setFrontCanvas(null);
      return;
    }
    let cancelled = false;
    setRendering(true);
    loadImageElement(frontJob.url)
      .then((img) => {
        if (cancelled) return;
        const canvas = renderEnhancedCanvas(
          img,
          {
            preset: cleanPreset,
            brightness,
            contrast,
            sharpness,
            whiteness,
            rotation: frontRotation,
            flipX: false,
            cropMode: 'none',
          },
          1800,
          frontCrop,
        );
        setFrontCanvas(canvas);
        setRendering(false);
      })
      .catch(() => {
        if (!cancelled) {
          setFrontCanvas(null);
          setRendering(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [frontJob, cleanPreset, brightness, contrast, sharpness, whiteness, frontRotation, frontCrop]);

  // Clean Back image
  useEffect(() => {
    if (!backJob) {
      setBackCanvas(null);
      return;
    }
    let cancelled = false;
    setRendering(true);
    loadImageElement(backJob.url)
      .then((img) => {
        if (cancelled) return;
        const canvas = renderEnhancedCanvas(
          img,
          {
            preset: cleanPreset,
            brightness,
            contrast,
            sharpness,
            whiteness,
            rotation: backRotation,
            flipX: false,
            cropMode: 'none',
          },
          1800,
          backCrop,
        );
        setBackCanvas(canvas);
        setRendering(false);
      })
      .catch(() => {
        if (!cancelled) {
          setBackCanvas(null);
          setRendering(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [backJob, cleanPreset, brightness, contrast, sharpness, whiteness, backRotation, backCrop]);

  // Render live 1-page double-sided preview
  useEffect(() => {
    const target = previewCanvasRef.current;
    if (!target) return;
    const { canvas } = renderIdCardSheetCanvas({
      spec,
      paper,
      layoutMode,
      pairsPerPage,
      frontCanvas,
      backCanvas,
      fitMode,
      showCutGuides,
      showFoldLine,
      showSideLabels,
      showCardBorder,
    });
    const maxPreviewH = 980;
    const scale = Math.min(0.45, maxPreviewH / canvas.height);
    target.width = Math.round(canvas.width * scale);
    target.height = Math.round(canvas.height * scale);
    const ctx = target.getContext('2d');
    ctx?.drawImage(canvas, 0, 0, target.width, target.height);
  }, [
    spec,
    paper,
    layoutMode,
    pairsPerPage,
    frontCanvas,
    backCanvas,
    fitMode,
    showCutGuides,
    showFoldLine,
    showSideLabels,
    showCardBorder,
  ]);

  const applyCleanPreset = (nextPreset: EnhancePreset) => {
    const defaults = getDefaultAdjustmentsForPreset(nextPreset);
    setCleanPreset(nextPreset);
    setBrightness(defaults.brightness ?? 0);
    setContrast(defaults.contrast ?? 0);
    setWhiteness(defaults.whiteness ?? 0);
    setSharpness(defaults.sharpness ?? 0);
  };

  const handleAutoClearBoost = () => {
    setCleanPreset('document');
    setBrightness(10);
    setContrast(28);
    setWhiteness(72);
    setSharpness(65);
  };

  const handleClearBoth = () => {
    onSelectFront(null);
    onSelectBack(null);
    setFrontCrop(null);
    setBackCrop(null);
    setFrontRotation(0);
    setBackRotation(0);
  };

  const handleSwapSides = () => {
    onSelectFront(backJobId);
    onSelectBack(frontJobId);
    const fRot = frontRotation;
    setFrontRotation(backRotation);
    setBackRotation(fRot);
    const fCrop = frontCrop;
    setFrontCrop(backCrop);
    setBackCrop(fCrop);
    prevFrontIdRef.current = backJobId;
    prevBackIdRef.current = frontJobId;
  };

  const hasAnySide = Boolean(frontCanvas || backCanvas);

  const handlePrint = async () => {
    if (!hasAnySide) return;
    setPrinting(true);
    try {
      const { canvas, printPaper } = renderIdCardSheetCanvas({
        spec,
        paper,
        layoutMode,
        pairsPerPage,
        frontCanvas,
        backCanvas,
        fitMode,
        showCutGuides,
        showFoldLine,
        showSideLabels,
        showCardBorder,
      });
      const dataUrl = canvas.toDataURL('image/jpeg', 0.96);
      const ok = await printDataUrlAtPaperSize(
        dataUrl,
        printPaper,
        sheetCopies,
        `ID-Card-${spec.id}`,
      );
      if (ok) {
        const ids = [frontJobId, backJobId].filter((v): v is string => Boolean(v));
        if (ids.length > 0) onMarkPrinted(ids);
        if (autoClearAfterPrint) {
          handleClearBoth();
        }
      }
    } finally {
      setPrinting(false);
    }
  };

  const handleDownload = () => {
    if (!hasAnySide) return;
    const { canvas } = renderIdCardSheetCanvas({
      spec,
      paper,
      layoutMode,
      pairsPerPage,
      frontCanvas,
      backCanvas,
      fitMode,
      showCutGuides,
      showFoldLine,
      showSideLabels,
      showCardBorder,
    });
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/jpeg', 0.96);
    link.download = `PrintDesk-${spec.id}-${paper}-300dpi.jpg`;
    link.click();
  };

  return (
    <div className="flex h-full flex-col lg:flex-row">
      <input
        ref={frontInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadFileForSide(f, 'front');
          e.target.value = '';
        }}
      />
      <input
        ref={backInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadFileForSide(f, 'back');
          e.target.value = '';
        }}
      />

      {/* Main Page Stage */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E6EC] bg-white px-4 py-3 sm:px-5">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#0F172A]">
              {spec.label}
              {showHindi ? ` · ${spec.hindiLabel}` : ''}
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B] tabular-nums">
              Double-side on 1 page · {spec.widthMm} × {spec.heightMm} mm · {paper === 'a4' ? 'A4' : '4×6"'} · 300 DPI
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleAutoClearBoost}
              disabled={!hasAnySide}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 text-xs font-semibold text-[#1D4ED8] hover:bg-[#DBEAFE] disabled:opacity-50 whitespace-nowrap shrink-0"
              title="One-click remove shadows, whiten background & sharpen card text"
            >
              <Wand2 className="h-3.5 w-3.5" />
              {showHindi ? 'Auto Clear / ऑटो साफ़' : 'Auto Clear'}
            </button>
            <button
              type="button"
              onClick={handleSwapSides}
              disabled={!hasAnySide}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Swap
            </button>
            <button
              type="button"
              onClick={handleClearBoth}
              disabled={!hasAnySide}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#334155] hover:bg-[#FEF2F2] hover:text-[#DC2626] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Both
            </button>
            <button
              type="button"
              onClick={handleDownload}
              disabled={!hasAnySide}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Save 300 DPI
            </button>
          </div>
        </div>

        {/* Live 1-page preview canvas */}
        <div className="paper-stage relative flex min-h-[380px] flex-1 flex-col items-center justify-center overflow-auto p-5 sm:p-8">
          <div className="relative inline-block">
            <canvas
              ref={previewCanvasRef}
              className="max-h-[calc(100vh-250px)] w-auto max-w-full rounded-sm bg-white shadow-lg ring-1 ring-black/10"
            />
            {rendering && (
              <div className="absolute inset-0 flex items-center justify-center bg-white/70 text-xs font-semibold text-[#0F172A]">
                Cleaning ID card...
              </div>
            )}
          </div>

          {/* Front & Back quick side cards below preview */}
          <div className="mt-5 grid w-full max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2">
            {(
              [
                {
                  side: 'front' as const,
                  title: showHindi ? 'Front Side / आगे का भाग' : 'Front Side',
                  job: frontJob,
                  rotation: frontRotation,
                  crop: frontCrop,
                  onUpload: () => frontInputRef.current?.click(),
                  onCrop: () => setCropTargetSide('front'),
                  onRotate: () => setFrontRotation((r) => (r + 90) % 360),
                  onClear: () => {
                    onSelectFront(null);
                    setFrontCrop(null);
                  },
                },
                {
                  side: 'back' as const,
                  title: showHindi ? 'Back Side / पीछे का भाग' : 'Back Side',
                  job: backJob,
                  rotation: backRotation,
                  crop: backCrop,
                  onUpload: () => backInputRef.current?.click(),
                  onCrop: () => setCropTargetSide('back'),
                  onRotate: () => setBackRotation((r) => (r + 90) % 360),
                  onClear: () => {
                    onSelectBack(null);
                    setBackCrop(null);
                  },
                },
              ]
            ).map((card) => (
              <div
                key={card.side}
                className="flex items-center gap-3 rounded-lg border border-[#E2E6EC] bg-white p-3"
              >
                {card.job ? (
                  <img
                    src={card.job.url}
                    alt={card.title}
                    className="h-14 w-20 rounded border border-[#E2E6EC] object-cover shrink-0 bg-slate-100"
                    style={{ transform: `rotate(${card.rotation}deg)` }}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={card.onUpload}
                    className="flex h-14 w-20 shrink-0 flex-col items-center justify-center rounded border border-dashed border-[#93C5FD] bg-[#EFF6FF]/60 text-[10px] font-semibold text-[#1D4ED8] hover:bg-[#EFF6FF]"
                  >
                    <Upload className="mb-0.5 h-3.5 w-3.5" />
                    Upload
                  </button>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="truncate text-xs font-semibold text-[#0F172A]">
                      {card.title}
                    </div>
                    {card.job && card.crop && (
                      <span className="text-[10px] font-semibold text-[#15803D] shrink-0">
                        Cropped
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-[#64748B]">
                    {card.job ? card.job.fileName : 'Select from queue or upload'}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={card.onUpload}
                      className="rounded border border-[#CBD5E1] bg-[#F8FAFC] px-2 py-0.5 text-[10px] font-semibold text-[#0F172A] hover:bg-[#E2E8F0]"
                    >
                      {card.job ? 'Replace' : 'Upload'}
                    </button>
                    {card.job && (
                      <>
                        <button
                          type="button"
                          onClick={card.onCrop}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold ${
                            card.crop
                              ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                              : 'border-[#BFDBFE] bg-[#EFF6FF]/60 text-[#1D4ED8] hover:bg-[#DBEAFE]'
                          }`}
                        >
                          <Crop className="h-2.5 w-2.5" />
                          Crop
                        </button>
                        <button
                          type="button"
                          onClick={card.onRotate}
                          title="Rotate 90°"
                          className="inline-flex items-center gap-0.5 rounded border border-[#CBD5E1] bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] font-semibold text-[#0F172A] hover:bg-[#E2E8F0]"
                        >
                          <RotateCw className="h-2.5 w-2.5" />
                          90°
                        </button>
                        <button
                          type="button"
                          onClick={card.onClear}
                          aria-label={`Remove ${card.title}`}
                          className="inline-flex items-center rounded border border-[#E2E6EC] bg-white p-0.5 text-[#64748B] hover:text-[#DC2626]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right Control Rail */}
      <aside className="w-full shrink-0 border-t border-[#E2E6EC] bg-white lg:w-[320px] lg:overflow-y-auto lg:border-l lg:border-t-0">
        <div className="space-y-5 p-4 sm:p-5">
          {/* Primary Print Action */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#334155]">Copies</span>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setSheetCopies(n)}
                    className={`h-7 w-7 rounded border font-mono text-xs font-semibold tabular-nums ${
                      sheetCopies === n
                        ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                        : 'border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              disabled={!hasAnySide || printing}
              onClick={handlePrint}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:bg-[#94A3B8]"
            >
              <Printer className="h-4 w-4" />
              {printing
                ? 'Preparing ID Print...'
                : `Print ID Card (${sheetCopies}×)`}
            </button>
            <button
              type="button"
              onClick={() => setAutoClearAfterPrint((v) => !v)}
              className="flex w-full items-center gap-2 pt-0.5 text-left text-xs text-[#334155]"
            >
              {autoClearAfterPrint ? (
                <CheckSquare className="h-4 w-4 text-[#1D4ED8]" />
              ) : (
                <Square className="h-4 w-4 text-[#94A3B8]" />
              )}
              <span>{showHindi ? 'Auto-Clear Slots After Print / प्रिंट बाद खाली करें' : 'Auto-Clear Slots After Print'}</span>
            </button>
          </div>

          <hr className="border-[#E2E6EC]" />

          {/* Indian ID Card Sizes */}
          <div>
            <div className="mb-2 text-xs font-semibold text-[#0F172A]">
              {showHindi ? 'Card Size / कार्ड साइज चुनें' : 'ID Card Size'}
            </div>
            <div className="space-y-1.5">
              {ID_CARD_SPECS.map((s) => {
                const active = s.id === cardTypeId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setCardTypeId(s.id)}
                    className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left transition-colors ${
                      active
                        ? 'border-[#1D4ED8] bg-[#EFF6FF]/70'
                        : 'border-[#E2E6EC] bg-white hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <div className="text-xs font-semibold text-[#0F172A]">{s.label}</div>
                      <div className="mt-0.5 text-[10px] text-[#64748B]">
                        {showHindi ? s.hindiLabel : s.note}
                      </div>
                    </div>
                    <span className="font-mono text-[10px] font-semibold text-[#475569] tabular-nums shrink-0">
                      {s.widthMm}×{s.heightMm}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <hr className="border-[#E2E6EC]" />

          {/* Paper, Arrangement & Copies per page */}
          <div className="space-y-3">
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-[#0F172A]">
                Paper Size
              </span>
              <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#F1F5F9] p-1">
                {(
                  [
                    { id: 'a4', label: 'A4 Page' },
                    { id: '4x6', label: '4×6" Photo' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setPaper(p.id);
                      if (p.id === '4x6') setPairsPerPage(1);
                    }}
                    className={`h-8 rounded-md text-xs font-semibold transition-colors ${
                      paper === p.id
                        ? 'bg-white text-[#1D4ED8] shadow-sm'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-semibold text-[#0F172A]">
                Double-Side Layout (1 Page)
              </span>
              <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#F1F5F9] p-1">
                {(
                  [
                    { id: 'side-by-side', label: 'Side by Side' },
                    { id: 'stacked', label: 'Top & Bottom' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setLayoutMode(m.id)}
                    className={`h-8 rounded-md text-xs font-semibold transition-colors ${
                      layoutMode === m.id
                        ? 'bg-white text-[#1D4ED8] shadow-sm'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {paper === 'a4' && (
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#334155]">Cards per A4 Page</span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setPairsPerPage(n)}
                      className={`h-7 w-7 rounded border font-mono text-xs font-semibold tabular-nums ${
                        pairsPerPage === n
                          ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                          : 'border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <span className="mb-1.5 block text-xs font-semibold text-[#0F172A]">
                Image Fit Mode
              </span>
              <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#F1F5F9] p-1">
                {(
                  [
                    { id: 'contain', label: 'Fit Full Card' },
                    { id: 'cover', label: 'Fill / Crop' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFitMode(f.id)}
                    className={`h-8 rounded-md text-xs font-semibold transition-colors ${
                      fitMode === f.id
                        ? 'bg-white text-[#1D4ED8] shadow-sm'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 rounded-lg border border-[#E2E6EC] bg-[#F8FAFC] p-3">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="id-clean-preset"
                  className="text-xs font-semibold text-[#0F172A]"
                >
                  {showHindi ? 'Auto Clear / साफ़ मोड' : 'Auto Clear Mode'}
                </label>
                <button
                  type="button"
                  onClick={handleAutoClearBoost}
                  className="text-[11px] font-semibold text-[#1D4ED8] hover:underline"
                >
                  Auto Clear Boost
                </button>
              </div>
              <select
                id="id-clean-preset"
                value={cleanPreset}
                onChange={(e) => applyCleanPreset(e.target.value as EnhancePreset)}
                className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-medium text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
              >
                {ENHANCE_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} — {p.hindiLabel}
                  </option>
                ))}
              </select>

              {[
                { label: 'Brightness', min: -30, max: 40, val: brightness, set: setBrightness },
                { label: 'Contrast', min: -20, max: 50, val: contrast, set: setContrast },
                { label: 'White Background', min: 0, max: 100, val: whiteness, set: setWhiteness },
                { label: 'Sharpness', min: 0, max: 100, val: sharpness, set: setSharpness },
              ].map((s) => (
                <div key={s.label}>
                  <div className="mb-0.5 flex items-center justify-between text-[11px]">
                    <span className="text-[#475569]">{s.label}</span>
                    <span className="font-mono text-[#0F172A] tabular-nums">{s.val}</span>
                  </div>
                  <input
                    type="range"
                    min={s.min}
                    max={s.max}
                    value={s.val}
                    onChange={(e) => s.set(Number(e.target.value))}
                    className="h-1.5 w-full cursor-pointer"
                  />
                </div>
              ))}
            </div>
          </div>

          <hr className="border-[#E2E6EC]" />

          {/* Pick from Queue */}
          <div>
            <div className="mb-2 text-xs font-semibold text-[#0F172A]">
              {showHindi ? 'Queue Photos / आगे-पीछे चुनें' : 'Pick from Queue'}
            </div>
            {imageJobs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-3 text-center">
                <IdCard className="mx-auto h-5 w-5 text-[#94A3B8]" />
                <p className="mt-1 text-[11px] text-[#64748B]">
                  Upload Aadhaar or Voter ID Front &amp; Back photos above or via QR.
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                {imageJobs.map((job) => (
                  <div
                    key={job.id}
                    className="flex items-center gap-2 rounded-lg border border-[#E2E6EC] bg-white p-2"
                  >
                    <img
                      src={job.url}
                      alt={job.fileName}
                      className="h-9 w-12 rounded border border-[#E2E6EC] object-cover shrink-0 bg-slate-100"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-medium text-[#0F172A]">
                        {job.customerName || job.fileName}
                      </p>
                      <div className="mt-1 flex gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectFront(job.id)}
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                            frontJobId === job.id
                              ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                              : 'border-[#CBD5E1] bg-[#F8FAFC] text-[#334155] hover:bg-[#E2E8F0]'
                          }`}
                        >
                          Front
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectBack(job.id)}
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                            backJobId === job.id
                              ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                              : 'border-[#CBD5E1] bg-[#F8FAFC] text-[#334155] hover:bg-[#E2E8F0]'
                          }`}
                        >
                          Back
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <hr className="border-[#E2E6EC]" />

          {/* Guides */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#0F172A]">Cutting &amp; Fold Guides</div>
            {[
              { label: 'Dashed Cut Lines (कैंची निशान)', checked: showCutGuides, toggle: () => setShowCutGuides((v) => !v) },
              { label: 'Center Fold Guide Line', checked: showFoldLine, toggle: () => setShowFoldLine((v) => !v) },
              { label: 'Thin Card Border Outline', checked: showCardBorder, toggle: () => setShowCardBorder((v) => !v) },
              { label: 'Print FRONT / BACK Labels', checked: showSideLabels, toggle: () => setShowSideLabels((v) => !v) },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={item.toggle}
                className="flex w-full items-center gap-2 text-left text-xs text-[#334155]"
              >
                {item.checked ? (
                  <CheckSquare className="h-4 w-4 text-[#1D4ED8]" />
                ) : (
                  <Square className="h-4 w-4 text-[#94A3B8]" />
                )}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Interactive Crop Modal for Front or Back side */}
      {cropTargetSide === 'front' && frontJob && (
        <IdCardCropModal
          title={showHindi ? 'Crop Front Side / आगे का भाग क्रॉप करें' : 'Crop Front Side'}
          imageUrl={frontJob.url}
          rotation={frontRotation}
          initialCrop={frontCrop}
          cardSpec={spec}
          onChangeRotation={setFrontRotation}
          onApply={setFrontCrop}
          onClose={() => setCropTargetSide(null)}
        />
      )}
      {cropTargetSide === 'back' && backJob && (
        <IdCardCropModal
          title={showHindi ? 'Crop Back Side / पीछे का भाग क्रॉप करें' : 'Crop Back Side'}
          imageUrl={backJob.url}
          rotation={backRotation}
          initialCrop={backCrop}
          cardSpec={spec}
          onChangeRotation={setBackRotation}
          onApply={setBackCrop}
          onClose={() => setCropTargetSide(null)}
        />
      )}
    </div>
  );
}
