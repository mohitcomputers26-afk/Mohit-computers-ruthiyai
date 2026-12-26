import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Download,
  Image as ImageIcon,
  Plus,
  Printer,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  SHEET_LAYOUTS,
  type EnhanceAdjustments,
  type PrintJob,
  type SheetLayoutId,
  type SheetSlotItem,
} from '../types';
import { loadImageElement, renderEnhancedCanvas } from '../utils/imageEnhance';
import { printDataUrlAtPaperSize, render4x6SheetCanvas } from '../utils/printEngine';

interface PhotoSheetStudioProps {
  imageJobs: PrintJob[];
  layoutId: SheetLayoutId;
  slots: SheetSlotItem[];
  adjustmentsByJob: Record<string, EnhanceAdjustments>;
  showHindi: boolean;
  onChangeLayout: (id: SheetLayoutId) => void;
  onChangeSlots: (slots: SheetSlotItem[]) => void;
  onMarkPrinted: (jobIds: string[]) => void;
  onUploadLocalImage?: (file: File) => void;
}

export function PhotoSheetStudio({
  imageJobs,
  layoutId,
  slots,
  adjustmentsByJob,
  showHindi,
  onChangeLayout,
  onChangeSlots,
  onMarkPrinted,
  onUploadLocalImage,
}: PhotoSheetStudioProps) {
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const localInputRef = useRef<HTMLInputElement>(null);
  const [showCutGuides, setShowCutGuides] = useState(true);
  const [showWhiteBorder, setShowWhiteBorder] = useState(true);
  const [showNameDate, setShowNameDate] = useState(false);
  const [defaultCaption, setDefaultCaption] = useState('');
  const [sheetCopies, setSheetCopies] = useState(1);
  const [printing, setPrinting] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<number>(0);
  const [cachedCanvases, setCachedCanvases] = useState<Map<string, HTMLCanvasElement>>(new Map());
  const [rendering, setRendering] = useState(false);

  const layout = useMemo(
    () => SHEET_LAYOUTS.find((l) => l.id === layoutId) ?? SHEET_LAYOUTS[0],
    [layoutId],
  );
  const totalSlots = layout.cols * layout.rows;

  // Keep selected slot inside valid bounds when layout changes
  useEffect(() => {
    if (selectedSlot >= totalSlots) {
      setSelectedSlot(0);
    }
  }, [totalSlots, selectedSlot]);

  // Unique job IDs referenced in current sheet
  const activeJobIdsKey = useMemo(() => {
    const ids = Array.from(new Set(slots.filter((s) => s.slotIndex < totalSlots).map((s) => s.jobId)));
    return ids.sort().join(',');
  }, [slots, totalSlots]);

  // Load & auto-clean referenced images at high print resolution
  useEffect(() => {
    const activeIds = activeJobIdsKey ? activeJobIdsKey.split(',') : [];
    if (activeIds.length === 0) {
      setCachedCanvases(new Map());
      return;
    }

    let cancelled = false;
    setRendering(true);

    Promise.all(
      activeIds.map(async (id) => {
        const job = imageJobs.find((j) => j.id === id);
        if (!job) return null;
        try {
          const img = await loadImageElement(job.url);
          const adj = adjustmentsByJob[id] ?? {
            preset: job.preset,
            brightness: 0,
            contrast: job.preset === 'document' ? 24 : 8,
            sharpness: job.preset === 'original' ? 0 : 35,
            whiteness: job.preset === 'document' ? 65 : job.preset === 'passport' ? 35 : 25,
            rotation: 0,
            flipX: false,
            cropMode: 'none' as const,
          };
          const clean = renderEnhancedCanvas(img, adj, 1400);
          return [id, clean] as const;
        } catch {
          return null;
        }
      }),
    ).then((pairs) => {
      if (cancelled) return;
      const map = new Map<string, HTMLCanvasElement>();
      for (const pair of pairs) {
        if (pair) map.set(pair[0], pair[1]);
      }
      setCachedCanvases(map);
      setRendering(false);
    });

    return () => {
      cancelled = true;
    };
  }, [activeJobIdsKey, imageJobs, adjustmentsByJob]);

  // Re-render 4x6 preview canvas whenever inputs change
  useEffect(() => {
    const target = previewCanvasRef.current;
    if (!target) return;
    const sheet = render4x6SheetCanvas({
      layout,
      slots,
      sourceCanvases: cachedCanvases,
      showCutGuides,
      showWhiteBorder,
      showNameDate,
      defaultCaption,
    });
    // Render downscaled crisp preview on screen
    const scale = 0.55;
    target.width = Math.round(sheet.width * scale);
    target.height = Math.round(sheet.height * scale);
    const ctx = target.getContext('2d');
    ctx?.drawImage(sheet, 0, 0, target.width, target.height);
  }, [layout, slots, cachedCanvases, showCutGuides, showWhiteBorder, showNameDate, defaultCaption]);

  const fillAllWithJob = (jobId: string) => {
    const next: SheetSlotItem[] = Array.from({ length: totalSlots }).map((_, idx) => ({
      slotIndex: idx,
      jobId,
    }));
    onChangeSlots(next);
  };

  const assignJobToSlot = (slotIdx: number, jobId: string) => {
    const filtered = slots.filter((s) => s.slotIndex !== slotIdx && s.slotIndex < totalSlots);
    filtered.push({ slotIndex: slotIdx, jobId });
    onChangeSlots(filtered.sort((a, b) => a.slotIndex - b.slotIndex));
    // Auto-advance cursor to next empty/subsequent slot
    setSelectedSlot((slotIdx + 1) % totalSlots);
  };

  const appendBatchCopies = (jobId: string, count: number) => {
    const next = [...slots.filter((s) => s.slotIndex < totalSlots)];
    let added = 0;
    for (let i = 0; i < totalSlots && added < count; i++) {
      if (!next.some((s) => s.slotIndex === i)) {
        next.push({ slotIndex: i, jobId });
        added += 1;
      }
    }
    // If no empty slots left, overwrite starting from selectedSlot
    let cursor = selectedSlot;
    while (added < count) {
      const idx = next.findIndex((s) => s.slotIndex === cursor);
      if (idx >= 0) next[idx] = { slotIndex: cursor, jobId };
      else next.push({ slotIndex: cursor, jobId });
      cursor = (cursor + 1) % totalSlots;
      added += 1;
    }
    onChangeSlots(next.sort((a, b) => a.slotIndex - b.slotIndex));
  };

  const clearSlot = (slotIdx: number) => {
    onChangeSlots(slots.filter((s) => s.slotIndex !== slotIdx));
  };

  const filledSlots = slots.filter((s) => s.slotIndex < totalSlots);

  const handlePrintSheet = async () => {
    if (filledSlots.length === 0) return;
    setPrinting(true);
    try {
      const fullSheet = render4x6SheetCanvas({
        layout,
        slots,
        sourceCanvases: cachedCanvases,
        showCutGuides,
        showWhiteBorder,
        showNameDate,
        defaultCaption,
      });
      const dataUrl = fullSheet.toDataURL('image/jpeg', 0.96);
      const ok = await printDataUrlAtPaperSize(
        dataUrl,
        layout.paper,
        sheetCopies,
        `4x6-Passport-Sheet-${layout.id}`,
      );
      if (ok) {
        const usedIds = Array.from(new Set(filledSlots.map((s) => s.jobId)));
        onMarkPrinted(usedIds);
      }
    } finally {
      setPrinting(false);
    }
  };

  const handleDownloadSheet = () => {
    if (filledSlots.length === 0) return;
    const fullSheet = render4x6SheetCanvas({
      layout,
      slots,
      sourceCanvases: cachedCanvases,
      showCutGuides,
      showWhiteBorder,
      showNameDate,
      defaultCaption,
    });
    const dataUrl = fullSheet.toDataURL('image/jpeg', 0.96);
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `PrintDesk-${layout.id}-300dpi.jpg`;
    link.click();
  };

  return (
    <div className="flex h-full flex-col lg:flex-row">
      {/* Main Sheet Preview Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E6EC] bg-white px-4 py-3 sm:px-5">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#0F172A]">
              {layout.label}
              {showHindi ? ` · ${layout.hindiLabel}` : ''}
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B] tabular-nums">
              {layout.description} · {filledSlots.length}/{totalSlots} slots filled · 300 DPI ({layout.paper === '6x4' ? '1800×1200' : '1200×1800'} px)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadSheet}
              disabled={filledSlots.length === 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Save 300 DPI
            </button>
            <button
              type="button"
              onClick={() => onChangeSlots([])}
              disabled={filledSlots.length === 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </button>
          </div>
        </div>

        {/* Visual 4x6 Paper Stage */}
        <div className="paper-stage relative flex min-h-[380px] flex-1 flex-col items-center justify-center overflow-auto p-5 sm:p-8">
          <div className="relative inline-block">
            <canvas
              ref={previewCanvasRef}
              className="max-h-[calc(100vh-270px)] w-auto max-w-full rounded-sm bg-white shadow-lg ring-1 ring-black/10"
            />
            {rendering && (
              <div className="absolute inset-0 flex items-center justify-center bg-white/70 text-xs font-semibold text-[#0F172A]">
                Rendering 300 DPI sheet...
              </div>
            )}
          </div>

          {/* Interactive slot picker bar underneath sheet for mixing multiple different photos */}
          <div className="mt-5 w-full max-w-2xl rounded-lg border border-[#E2E6EC] bg-white p-3">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-[#0F172A]">
                Slot Picker · Click a slot to assign or replace individual photos
              </span>
              <span className="font-mono text-[#64748B] tabular-nums">
                Active: #{selectedSlot + 1}
              </span>
            </div>
            <div
              className="grid gap-1.5"
              style={{
                gridTemplateColumns: `repeat(${layout.cols}, minmax(0, 1fr))`,
              }}
            >
              {Array.from({ length: totalSlots }).map((_, idx) => {
                const slot = slots.find((s) => s.slotIndex === idx);
                const job = slot ? imageJobs.find((j) => j.id === slot.jobId) : undefined;
                const active = selectedSlot === idx;
                return (
                  <div
                    key={idx}
                    className={`relative flex h-12 items-center justify-center overflow-hidden rounded border text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8] ring-1 ring-[#1D4ED8]'
                        : job
                          ? 'border-[#CBD5E1] bg-white text-[#0F172A]'
                          : 'border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-[#64748B]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedSlot(idx)}
                      className="flex h-full w-full items-center justify-center gap-1 px-1"
                    >
                      {job ? (
                        <img
                          src={job.url}
                          alt={job.fileName}
                          className="h-9 w-7 rounded-sm object-cover shrink-0"
                        />
                      ) : (
                        <span className="font-mono tabular-nums">#{idx + 1}</span>
                      )}
                    </button>
                    {job && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          clearSlot(idx);
                        }}
                        aria-label={`Clear slot ${idx + 1}`}
                        className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-white/90 text-[#475569] shadow-sm hover:text-[#DC2626]"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Right Control Rail */}
      <aside className="w-full shrink-0 border-t border-[#E2E6EC] bg-white lg:w-[320px] lg:overflow-y-auto lg:border-l lg:border-t-0">
        <div className="space-y-5 p-4 sm:p-5">
          {/* Primary Print Trigger */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#334155]">Sheet Copies</span>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setSheetCopies(n)}
                    className={`h-7 w-7 rounded border font-mono text-xs font-semibold tabular-nums transition-colors ${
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
              disabled={filledSlots.length === 0 || printing}
              onClick={handlePrintSheet}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:bg-[#94A3B8]"
            >
              <Printer className="h-4 w-4" />
              {printing
                ? 'Preparing 4×6 Print...'
                : `Print 4×6 Sheet (${sheetCopies}×)`}
            </button>
          </div>

          <hr className="border-[#E2E6EC]" />

          {/* Layout Selector */}
          <div>
            <div className="mb-2 text-xs font-semibold text-[#0F172A]">
              {showHindi ? 'Sheet Layout / फोटो संख्या चुनें' : 'Sheet Layout'}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {SHEET_LAYOUTS.map((spec) => {
                const active = spec.id === layout.id;
                return (
                  <button
                    key={spec.id}
                    type="button"
                    onClick={() => onChangeLayout(spec.id)}
                    className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                      active
                        ? 'border-[#1D4ED8] bg-[#EFF6FF]/70 text-[#0F172A]'
                        : 'border-[#E2E6EC] bg-white text-[#334155] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="text-[11px] font-semibold leading-tight">
                      {spec.label}
                    </div>
                    <div className="mt-0.5 text-[10px] text-[#64748B] tabular-nums">
                      {spec.slotWidthMm}×{spec.slotHeightMm} mm
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <hr className="border-[#E2E6EC]" />

          {/* Add Photos from Queue (supports mixing multiple different photos!) */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#0F172A]">
                {showHindi ? 'Queue Photos / एक से ज़्यादा फोटो जोड़ें' : 'Add Photos to Sheet'}
              </span>
              {onUploadLocalImage && (
                <>
                  <input
                    ref={localInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    className="sr-only"
                    onChange={(e) => {
                      const files = e.target.files;
                      if (files) {
                        Array.from(files).forEach((f) => onUploadLocalImage(f));
                      }
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => localInputRef.current?.click()}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1D4ED8] hover:underline"
                  >
                    <Plus className="h-3 w-3" />
                    Add PC File
                  </button>
                </>
              )}
            </div>

            {imageJobs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-4 text-center">
                <ImageIcon className="mx-auto h-5 w-5 text-[#94A3B8]" />
                <p className="mt-1.5 text-xs text-[#64748B]">
                  No photos uploaded yet. Scan the QR code or add a photo from this PC.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {imageJobs.map((job) => (
                  <div
                    key={job.id}
                    className="flex items-center gap-2.5 rounded-lg border border-[#E2E6EC] bg-white p-2"
                  >
                    <img
                      src={job.url}
                      alt={job.fileName}
                      className="h-11 w-9 rounded border border-[#E2E6EC] object-cover shrink-0 bg-slate-100"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-[#0F172A]">
                        {job.customerName || job.fileName}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => assignJobToSlot(selectedSlot, job.id)}
                          className="rounded border border-[#CBD5E1] bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] font-semibold text-[#0F172A] hover:bg-[#E2E8F0]"
                          title={`Put in slot #${selectedSlot + 1}`}
                        >
                          Slot #{selectedSlot + 1}
                        </button>
                        {totalSlots >= 4 && (
                          <button
                            type="button"
                            onClick={() => appendBatchCopies(job.id, Math.min(4, totalSlots))}
                            className="rounded border border-[#CBD5E1] bg-[#F8FAFC] px-1.5 py-0.5 text-[10px] font-semibold text-[#0F172A] hover:bg-[#E2E8F0]"
                          >
                            +{Math.min(4, totalSlots)} Copies
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => fillAllWithJob(job.id)}
                          className="rounded border border-[#BFDBFE] bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D4ED8] hover:bg-[#DBEAFE]"
                        >
                          Fill All ({totalSlots})
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <hr className="border-[#E2E6EC]" />

          {/* Finishing Options */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-[#0F172A]">Print Options</div>

            <button
              type="button"
              onClick={() => setShowCutGuides((v) => !v)}
              className="flex w-full items-center gap-2 text-left text-xs text-[#334155]"
            >
              {showCutGuides ? (
                <CheckSquare className="h-4 w-4 text-[#1D4ED8]" />
              ) : (
                <Square className="h-4 w-4 text-[#94A3B8]" />
              )}
              <span>Dashed Cut Lines (कैंची निशान)</span>
            </button>

            <button
              type="button"
              onClick={() => setShowWhiteBorder((v) => !v)}
              className="flex w-full items-center gap-2 text-left text-xs text-[#334155]"
            >
              {showWhiteBorder ? (
                <CheckSquare className="h-4 w-4 text-[#1D4ED8]" />
              ) : (
                <Square className="h-4 w-4 text-[#94A3B8]" />
              )}
              <span>White Photo Border Margin</span>
            </button>

            {layout.isPassport && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setShowNameDate((v) => !v)}
                  className="flex w-full items-center gap-2 text-left text-xs text-[#334155]"
                >
                  {showNameDate ? (
                    <CheckSquare className="h-4 w-4 text-[#1D4ED8]" />
                  ) : (
                    <Square className="h-4 w-4 text-[#94A3B8]" />
                  )}
                  <span>Name &amp; Date Strip (Exam Forms)</span>
                </button>
                {showNameDate && (
                  <input
                    type="text"
                    maxLength={32}
                    value={defaultCaption}
                    onChange={(e) => setDefaultCaption(e.target.value)}
                    placeholder="e.g. RAHUL · 26-12-2026"
                    className="h-9 w-full rounded-lg border border-[#CBD5E1] px-2.5 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#1D4ED8] focus:outline-none"
                  />
                )}
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
