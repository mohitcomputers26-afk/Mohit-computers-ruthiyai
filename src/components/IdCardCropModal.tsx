import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Check, Crop, Maximize2, RotateCw, X } from 'lucide-react';
import type { IdCardSpec } from '../types';
import { loadImageElement, type NormalizedCropRect } from '../utils/imageEnhance';

interface IdCardCropModalProps {
  title: string;
  imageUrl: string;
  rotation: number;
  initialCrop: NormalizedCropRect | null;
  cardSpec: IdCardSpec;
  onChangeRotation: (nextRotation: number) => void;
  onApply: (crop: NormalizedCropRect | null) => void;
  onClose: () => void;
}

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | null;

const FULL_RECT: NormalizedCropRect = { x: 0.05, y: 0.08, w: 0.9, h: 0.84 };
const MIN_SIZE = 0.1;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function IdCardCropModal({
  title,
  imageUrl,
  rotation,
  initialCrop,
  cardSpec,
  onChangeRotation,
  onApply,
  onClose,
}: IdCardCropModalProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const rotatedCanvasRef = useRef<HTMLCanvasElement>(null);
  const loadedImgRef = useRef<HTMLImageElement | null>(null);

  const [ready, setReady] = useState(false);
  const [rect, setRect] = useState<NormalizedCropRect>(initialCrop ?? FULL_RECT);
  const [lockMode, setLockMode] = useState<'free' | 'card'>('free');
  const [imgDims, setImgDims] = useState<{ w: number; h: number }>({ w: 1, h: 1 });

  const dragRef = useRef<{
    handle: DragHandle;
    startX: number;
    startY: number;
    startRect: NormalizedCropRect;
  } | null>(null);

  // Load original image once
  useEffect(() => {
    let active = true;
    setReady(false);
    loadImageElement(imageUrl)
      .then((img) => {
        if (!active) return;
        loadedImgRef.current = img;
        setReady(true);
      })
      .catch(() => {
        if (!active) return;
        onClose();
      });
    return () => {
      active = false;
    };
  }, [imageUrl, onClose]);

  // Draw rotated image into preview canvas
  useEffect(() => {
    const img = loadedImgRef.current;
    const target = rotatedCanvasRef.current;
    if (!img || !target || !ready) return;

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    const maxDim = 1200;
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const dw = Math.max(1, Math.round(natW * scale));
    const dh = Math.max(1, Math.round(natH * scale));
    const rot90 = rotation === 90 || rotation === 270;
    const outW = rot90 ? dh : dw;
    const outH = rot90 ? dw : dh;

    target.width = outW;
    target.height = outH;
    const ctx = target.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
    ctx.save();
    ctx.translate(outW / 2, outH / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
    setImgDims({ w: outW, h: outH });
  }, [ready, rotation]);

  const cardAspect = cardSpec.widthMm / cardSpec.heightMm;

  const snapToCardAspect = () => {
    const imgAspect = imgDims.w / Math.max(1, imgDims.h);
    const targetNormRatio = cardAspect / imgAspect; // (w_norm / h_norm)
    let w = 0.86;
    let h = w / targetNormRatio;
    if (h > 0.86) {
      h = 0.86;
      w = h * targetNormRatio;
    }
    w = clamp(w, MIN_SIZE, 0.96);
    h = clamp(h, MIN_SIZE, 0.96);
    setRect({
      x: (1 - w) / 2,
      y: (1 - h) / 2,
      w,
      h,
    });
    setLockMode('card');
  };

  const beginDrag = (handle: DragHandle, e: ReactPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    dragRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      startRect: { ...rect },
    };
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    const d = dragRef.current;
    const box = stageRef.current?.getBoundingClientRect();
    if (!d || !box || box.width === 0 || box.height === 0) return;

    const dx = (e.clientX - d.startX) / box.width;
    const dy = (e.clientY - d.startY) / box.height;
    const s = d.startRect;

    if (d.handle === 'move') {
      setRect({
        x: clamp(s.x + dx, 0, 1 - s.w),
        y: clamp(s.y + dy, 0, 1 - s.h),
        w: s.w,
        h: s.h,
      });
      return;
    }

    const imgAspect = imgDims.w / Math.max(1, imgDims.h);
    const normRatio = cardAspect / imgAspect;

    let left = s.x;
    let top = s.y;
    let right = s.x + s.w;
    let bottom = s.y + s.h;

    if (d.handle === 'nw') {
      left = clamp(s.x + dx, 0, right - MIN_SIZE);
      top = clamp(s.y + dy, 0, bottom - MIN_SIZE);
      if (lockMode === 'card') {
        const nextW = right - left;
        const desiredH = nextW / normRatio;
        top = bottom - desiredH;
        if (top < 0) {
          top = 0;
          left = right - (bottom - top) * normRatio;
        }
      }
    } else if (d.handle === 'ne') {
      right = clamp(s.x + s.w + dx, left + MIN_SIZE, 1);
      top = clamp(s.y + dy, 0, bottom - MIN_SIZE);
      if (lockMode === 'card') {
        const nextW = right - left;
        const desiredH = nextW / normRatio;
        top = bottom - desiredH;
        if (top < 0) {
          top = 0;
          right = left + (bottom - top) * normRatio;
        }
      }
    } else if (d.handle === 'sw') {
      left = clamp(s.x + dx, 0, right - MIN_SIZE);
      bottom = clamp(s.y + s.h + dy, top + MIN_SIZE, 1);
      if (lockMode === 'card') {
        const nextW = right - left;
        const desiredH = nextW / normRatio;
        bottom = top + desiredH;
        if (bottom > 1) {
          bottom = 1;
          left = right - (bottom - top) * normRatio;
        }
      }
    } else if (d.handle === 'se') {
      right = clamp(s.x + s.w + dx, left + MIN_SIZE, 1);
      bottom = clamp(s.y + s.h + dy, top + MIN_SIZE, 1);
      if (lockMode === 'card') {
        const nextW = right - left;
        const desiredH = nextW / normRatio;
        bottom = top + desiredH;
        if (bottom > 1) {
          bottom = 1;
          right = left + (bottom - top) * normRatio;
        }
      }
    }

    setRect({
      x: clamp(left, 0, 1 - MIN_SIZE),
      y: clamp(top, 0, 1 - MIN_SIZE),
      w: clamp(right - left, MIN_SIZE, 1),
      h: clamp(bottom - top, MIN_SIZE, 1),
    });
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const handleRotate = () => {
    const nextRot = (rotation + 90) % 360;
    onChangeRotation(nextRot);
    setRect({ x: 0.05, y: 0.08, w: 0.9, h: 0.84 });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/80 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#334155] bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E2E6EC] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2 min-w-0">
            <Crop className="h-4 w-4 shrink-0 text-[#1D4ED8]" />
            <h3 className="truncate font-display text-sm font-bold text-[#0F172A]">
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close crop dialog"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#475569] hover:bg-[#F1F5F9]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Crop Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E6EC] bg-[#F8FAFC] px-4 py-2.5 sm:px-5">
          <div className="flex items-center gap-1 rounded-lg bg-[#E2E8F0]/70 p-0.5">
            <button
              type="button"
              onClick={() => setLockMode('free')}
              className={`h-8 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                lockMode === 'free'
                  ? 'bg-white text-[#0F172A] shadow-sm'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Free Crop
            </button>
            <button
              type="button"
              onClick={snapToCardAspect}
              className={`h-8 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                lockMode === 'card'
                  ? 'bg-white text-[#1D4ED8] shadow-sm'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {cardSpec.widthMm}×{cardSpec.heightMm} Ratio
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRotate}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-medium text-[#334155] hover:bg-[#F1F5F9] whitespace-nowrap"
            >
              <RotateCw className="h-3.5 w-3.5" />
              Rotate 90°
            </button>
            <button
              type="button"
              onClick={() => {
                setLockMode('free');
                setRect({ x: 0, y: 0, w: 1, h: 1 });
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-medium text-[#334155] hover:bg-[#F1F5F9] whitespace-nowrap"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Full Image
            </button>
          </div>
        </div>

        {/* Interactive Crop Stage */}
        <div
          className="flex flex-1 items-center justify-center overflow-hidden bg-[#1E293B] p-4 select-none touch-none sm:p-6"
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          {!ready ? (
            <div className="py-16 text-sm text-white/80">Loading image...</div>
          ) : (
            <div ref={stageRef} className="relative inline-block max-h-[58vh] max-w-full">
              <canvas
                ref={rotatedCanvasRef}
                className="block max-h-[58vh] max-w-full rounded-sm"
              />

              {/* Dimmed overlay outside crop box */}
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background: `linear-gradient(to right, rgba(15,23,42,0.62) ${rect.x * 100}%, transparent ${rect.x * 100}%)`,
                }}
              />
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background: `linear-gradient(to left, rgba(15,23,42,0.62) ${(1 - rect.x - rect.w) * 100}%, transparent ${(1 - rect.x - rect.w) * 100}%)`,
                }}
              />
              <div
                className="pointer-events-none absolute"
                style={{
                  left: `${rect.x * 100}%`,
                  width: `${rect.w * 100}%`,
                  top: 0,
                  height: `${rect.y * 100}%`,
                  background: 'rgba(15,23,42,0.62)',
                }}
              />
              <div
                className="pointer-events-none absolute"
                style={{
                  left: `${rect.x * 100}%`,
                  width: `${rect.w * 100}%`,
                  top: `${(rect.y + rect.h) * 100}%`,
                  bottom: 0,
                  background: 'rgba(15,23,42,0.62)',
                }}
              />

              {/* Active draggable crop frame */}
              <div
                onPointerDown={(e) => beginDrag('move', e)}
                className="absolute cursor-move border-2 border-white shadow-[0_0_0_1px_rgba(29,78,216,0.9)]"
                style={{
                  left: `${rect.x * 100}%`,
                  top: `${rect.y * 100}%`,
                  width: `${rect.w * 100}%`,
                  height: `${rect.h * 100}%`,
                }}
              >
                {/* Rule-of-thirds guides */}
                <div className="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-white/40" />
                <div className="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-white/40" />
                <div className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-white/40" />
                <div className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-white/40" />

                {/* 4 Corner Handles (generous hit target) */}
                {(
                  [
                    { h: 'nw' as const, cls: '-left-3 -top-3 cursor-nwse-resize', dot: 'left-2 top-2' },
                    { h: 'ne' as const, cls: '-right-3 -top-3 cursor-nesw-resize', dot: 'right-2 top-2' },
                    { h: 'sw' as const, cls: '-bottom-3 -left-3 cursor-nesw-resize', dot: 'bottom-2 left-2' },
                    { h: 'se' as const, cls: '-bottom-3 -right-3 cursor-nwse-resize', dot: 'bottom-2 right-2' },
                  ]
                ).map(({ h, cls, dot }) => (
                  <button
                    key={h}
                    type="button"
                    aria-label={`Resize ${h} corner`}
                    onPointerDown={(e) => beginDrag(h, e)}
                    className={`absolute flex h-7 w-7 items-center justify-center ${cls}`}
                  >
                    <span
                      className={`absolute h-3.5 w-3.5 rounded-sm border-2 border-[#1D4ED8] bg-white shadow ${dot}`}
                    />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E6EC] bg-white px-4 py-3 sm:px-5">
          <span className="text-xs text-[#64748B]">
            Drag corners to crop the card edges tightly · कोने खींचकर कार्ड क्रॉप करें
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onApply(null);
                onClose();
              }}
              className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#334155] hover:bg-[#F8FAFC]"
            >
              Reset Crop
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#334155] hover:bg-[#F8FAFC]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onApply(rect);
                onClose();
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white hover:bg-[#1E40AF]"
            >
              <Check className="h-3.5 w-3.5" />
              Apply Crop
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
