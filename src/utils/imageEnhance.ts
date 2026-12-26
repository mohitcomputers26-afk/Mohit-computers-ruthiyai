import type { EnhanceAdjustments, EnhancePreset } from '../types';

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Load an image URL into an HTMLImageElement.
 */
export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = src;
  });
}

function getCropRect(
  srcW: number,
  srcH: number,
  cropMode: EnhanceAdjustments['cropMode'],
): { sx: number; sy: number; sw: number; sh: number } {
  if (cropMode === 'none') {
    return { sx: 0, sy: 0, sw: srcW, sh: srcH };
  }

  let targetRatio = 1;
  if (cropMode === 'passport') targetRatio = 35 / 45;
  else if (cropMode === '4x6') targetRatio = srcW >= srcH ? 6 / 4 : 4 / 6;
  else if (cropMode === 'id-card') targetRatio = srcW >= srcH ? 85.6 / 54 : 54 / 85.6;

  const currentRatio = srcW / srcH;
  if (Math.abs(currentRatio - targetRatio) < 0.01) {
    return { sx: 0, sy: 0, sw: srcW, sh: srcH };
  }

  if (currentRatio > targetRatio) {
    const sw = srcH * targetRatio;
    const sx = (srcW - sw) / 2;
    return { sx, sy: 0, sw, sh: srcH };
  } else {
    const sh = srcW / targetRatio;
    // Slightly higher anchor for passport portraits so faces aren't cropped at top
    const sy = cropMode === 'passport' ? (srcH - sh) * 0.25 : (srcH - sh) / 2;
    return { sx: 0, sy, sw: srcW, sh };
  }
}

/**
 * Fast separable box blur on a single-channel Float32Array (used for document shadow removal).
 */
function boxBlurChannel(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  const temp = new Float32Array(w * h);
  const dst = new Float32Array(w * h);
  const windowSize = radius * 2 + 1;

  // Horizontal pass
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = src[row] * (radius + 1);
    for (let i = 1; i <= radius; i++) {
      sum += src[row + Math.min(w - 1, i)];
    }
    for (let x = 0; x < w; x++) {
      temp[row + x] = sum / windowSize;
      const removeIdx = Math.max(0, x - radius);
      const addIdx = Math.min(w - 1, x + radius + 1);
      sum += src[row + addIdx] - src[row + removeIdx];
    }
  }

  // Vertical pass
  for (let x = 0; x < w; x++) {
    let sum = temp[x] * (radius + 1);
    for (let i = 1; i <= radius; i++) {
      sum += temp[Math.min(h - 1, i) * w + x];
    }
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = sum / windowSize;
      const removeIdx = Math.max(0, y - radius);
      const addIdx = Math.min(h - 1, y + radius + 1);
      sum += temp[addIdx * w + x] - temp[removeIdx * w + x];
    }
  }

  return dst;
}

/**
 * Estimate smooth illumination map at low resolution, then bilinearly sample back up.
 */
function computeIlluminationMap(
  data: Uint8ClampedArray,
  w: number,
  h: number,
): { bw: number; bh: number; map: Float32Array } {
  const maxDim = 96;
  const scale = Math.min(1, maxDim / Math.max(w, h));
  const bw = Math.max(12, Math.round(w * scale));
  const bh = Math.max(12, Math.round(h * scale));
  const small = new Float32Array(bw * bh);

  for (let by = 0; by < bh; by++) {
    const sy = Math.min(h - 1, Math.floor((by / bh) * h));
    for (let bx = 0; bx < bw; bx++) {
      const sx = Math.min(w - 1, Math.floor((bx / bw) * w));
      const idx = (sy * w + sx) * 4;
      // Use max-biased luminance so dark ink doesn't pull down local paper estimate
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      const maxCh = Math.max(data[idx], data[idx + 1], data[idx + 2]);
      small[by * bw + bx] = Math.max(40, lum * 0.4 + maxCh * 0.6);
    }
  }

  const radius = Math.max(4, Math.round(Math.min(bw, bh) * 0.12));
  const pass1 = boxBlurChannel(small, bw, bh, radius);
  const pass2 = boxBlurChannel(pass1, bw, bh, radius);
  return { bw, bh, map: pass2 };
}

function sampleIllum(
  ill: { bw: number; bh: number; map: Float32Array },
  x: number,
  y: number,
  w: number,
  h: number,
): number {
  const fx = (x / w) * (ill.bw - 1);
  const fy = (y / h) * (ill.bh - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(ill.bw - 1, x0 + 1);
  const y1 = Math.min(ill.bh - 1, y0 + 1);
  const dx = fx - x0;
  const dy = fy - y0;

  const v00 = ill.map[y0 * ill.bw + x0];
  const v10 = ill.map[y0 * ill.bw + x1];
  const v01 = ill.map[y1 * ill.bw + x0];
  const v11 = ill.map[y1 * ill.bw + x1];
  const top = v00 + (v10 - v00) * dx;
  const bot = v01 + (v11 - v01) * dx;
  return top + (bot - top) * dy;
}

/**
 * Lightweight 3x3 unsharp mask sharpening pass.
 */
function applyUnsharpMask(data: Uint8ClampedArray, w: number, h: number, amount: number): void {
  if (amount <= 0) return;
  const strength = (amount / 100) * 0.9;
  const copy = new Uint8ClampedArray(data);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      const top = ((y - 1) * w + x) * 4;
      const bot = ((y + 1) * w + x) * 4;
      const lft = (y * w + (x - 1)) * 4;
      const rgt = (y * w + (x + 1)) * 4;
      for (let c = 0; c < 3; c++) {
        const blur = (copy[top + c] + copy[bot + c] + copy[lft + c] + copy[rgt + c]) * 0.25;
        const val = copy[i + c] + (copy[i + c] - blur) * strength;
        data[i + c] = clampByte(val);
      }
    }
  }
}

/**
 * Preset default slider values so switching preset gives instant clean output.
 */
export function getDefaultAdjustmentsForPreset(preset: EnhancePreset): Partial<EnhanceAdjustments> {
  switch (preset) {
    case 'document':
      return { preset, brightness: 6, contrast: 24, sharpness: 55, whiteness: 65 };
    case 'passport':
      return { preset, brightness: 8, contrast: 12, sharpness: 35, whiteness: 35 };
    case 'bw':
      return { preset, brightness: 4, contrast: 32, sharpness: 50, whiteness: 72 };
    case 'original':
      return { preset, brightness: 0, contrast: 0, sharpness: 0, whiteness: 0 };
    case 'auto':
    default:
      return { preset: 'auto', brightness: 0, contrast: 8, sharpness: 30, whiteness: 25 };
  }
}

export interface NormalizedCropRect {
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0..1
  h: number; // 0..1
}

/**
 * Process an HTMLImageElement into an enhanced canvas with rotation, flip, crop, and pixel cleanup.
 */
export function renderEnhancedCanvas(
  img: HTMLImageElement,
  adjustments: EnhanceAdjustments,
  maxDimension = 1600,
  customCrop?: NormalizedCropRect | null,
): HTMLCanvasElement {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  const crop = customCrop
    ? { sx: 0, sy: 0, sw: natW, sh: natH }
    : getCropRect(natW, natH, adjustments.cropMode);

  const rotated90 = adjustments.rotation === 90 || adjustments.rotation === 270;

  // Render full rotated frame first when using post-rotation normalized crop
  const baseCanvas = document.createElement('canvas');
  const fullW = rotated90 ? crop.sh : crop.sw;
  const fullH = rotated90 ? crop.sw : crop.sh;
  const baseScale = Math.min(1, (customCrop ? Math.max(maxDimension * 1.4, 2400) : maxDimension) / Math.max(fullW, fullH));
  const drawW = Math.max(1, Math.round(crop.sw * baseScale));
  const drawH = Math.max(1, Math.round(crop.sh * baseScale));
  const rotW = rotated90 ? drawH : drawW;
  const rotH = rotated90 ? drawW : drawH;

  baseCanvas.width = rotW;
  baseCanvas.height = rotH;
  const bCtx = baseCanvas.getContext('2d');
  if (!bCtx) return baseCanvas;

  bCtx.fillStyle = '#FFFFFF';
  bCtx.fillRect(0, 0, rotW, rotH);
  bCtx.save();
  bCtx.translate(rotW / 2, rotH / 2);
  bCtx.rotate((adjustments.rotation * Math.PI) / 180);
  if (adjustments.flipX) bCtx.scale(-1, 1);
  bCtx.drawImage(img, crop.sx, crop.sy, crop.sw, crop.sh, -drawW / 2, -drawH / 2, drawW, drawH);
  bCtx.restore();

  // Apply post-rotation custom crop rect if provided
  let canvas: HTMLCanvasElement;
  let outW: number;
  let outH: number;

  if (customCrop) {
    const cx = Math.max(0, Math.min(0.98, customCrop.x));
    const cy = Math.max(0, Math.min(0.98, customCrop.y));
    const cw = Math.max(0.02, Math.min(1 - cx, customCrop.w));
    const ch = Math.max(0.02, Math.min(1 - cy, customCrop.h));

    const sx = Math.round(cx * rotW);
    const sy = Math.round(cy * rotH);
    const sw = Math.max(1, Math.round(cw * rotW));
    const sh = Math.max(1, Math.round(ch * rotH));
    const outScale = Math.min(1, maxDimension / Math.max(sw, sh));
    outW = Math.max(1, Math.round(sw * outScale));
    outH = Math.max(1, Math.round(sh * outScale));

    canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const cCtx = canvas.getContext('2d', { willReadFrequently: true });
    if (!cCtx) return baseCanvas;
    cCtx.fillStyle = '#FFFFFF';
    cCtx.fillRect(0, 0, outW, outH);
    cCtx.drawImage(baseCanvas, sx, sy, sw, sh, 0, 0, outW, outH);
  } else {
    canvas = baseCanvas;
    outW = rotW;
    outH = rotH;
  }

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  if (adjustments.preset === 'original' &&
      adjustments.brightness === 0 &&
      adjustments.contrast === 0 &&
      adjustments.sharpness === 0) {
    return canvas;
  }

  const imageData = ctx.getImageData(0, 0, outW, outH);
  const d = imageData.data;
  const totalPixels = outW * outH;

  const preset = adjustments.preset;

  // Build luminance histogram for percentile auto-levels
  const hist = new Uint32Array(256);
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  const sampleStep = Math.max(1, Math.floor(totalPixels / 25000));
  let sampleCount = 0;
  for (let p = 0; p < totalPixels; p += sampleStep) {
    const i = p * 4;
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const lum = clampByte(0.299 * r + 0.587 * g + 0.114 * b);
    hist[lum]++;
    sumR += r;
    sumG += g;
    sumB += b;
    sampleCount++;
  }

  const lowTarget = sampleCount * (preset === 'passport' ? 0.008 : 0.015);
  const highTarget = sampleCount * (preset === 'passport' ? 0.992 : 0.985);
  let acc = 0;
  let pLow = 0;
  let pHigh = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= lowTarget && pLow === 0) pLow = v;
    if (acc >= highTarget) {
      pHigh = v;
      break;
    }
  }
  if (pHigh - pLow < 32) {
    pLow = 0;
    pHigh = 255;
  }

  // Soft grey-world white balance gains (dampened to avoid unnatural tint)
  const avgR = sumR / Math.max(1, sampleCount);
  const avgG = sumG / Math.max(1, sampleCount);
  const avgB = sumB / Math.max(1, sampleCount);
  const avgGray = (avgR + avgG + avgB) / 3;
  const wbStrength = preset === 'auto' ? 0.35 : preset === 'passport' ? 0.25 : 0;
  const gainR = wbStrength ? 1 + (Math.min(1.22, Math.max(0.82, avgGray / Math.max(1, avgR))) - 1) * wbStrength : 1;
  const gainG = wbStrength ? 1 + (Math.min(1.22, Math.max(0.82, avgGray / Math.max(1, avgG))) - 1) * wbStrength : 1;
  const gainB = wbStrength ? 1 + (Math.min(1.22, Math.max(0.82, avgGray / Math.max(1, avgB))) - 1) * wbStrength : 1;

  // Illumination normalization map for document & bw presets
  const ill = preset === 'document' || preset === 'bw' ? computeIlluminationMap(d, outW, outH) : null;

  const brightShift = adjustments.brightness * 1.65;
  const contrastFactor = Math.pow((adjustments.contrast + 100) / 100, 1.45);
  const whiteSnap = adjustments.whiteness / 100;
  const levelSpan = Math.max(1, pHigh - pLow);

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const i = (y * outW + x) * 4;
      let r = d[i];
      let g = d[i + 1];
      let b = d[i + 2];

      if (preset === 'document' && ill) {
        const bg = Math.max(55, sampleIllum(ill, x, y, outW, outH));
        // Divide out uneven shadows/yellow light
        r = (r / bg) * 245;
        g = (g / bg) * 245;
        b = (b / bg) * 245;
        // Snap near-white background to pure white to save printer ink
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const whiteThresh = 232 - whiteSnap * 48;
        if (lum > whiteThresh) {
          const blend = Math.min(1, (lum - whiteThresh) / 28);
          r = r + (255 - r) * blend;
          g = g + (255 - g) * blend;
          b = b + (255 - b) * blend;
        }
        // Slight crisp saturation keeping stamps/signatures colored
        const mid = (r + g + b) / 3;
        r = mid + (r - mid) * 1.18;
        g = mid + (g - mid) * 1.18;
        b = mid + (b - mid) * 1.18;
      } else if (preset === 'bw' && ill) {
        const bg = Math.max(55, sampleIllum(ill, x, y, outW, outH));
        let lum = (0.299 * r + 0.587 * g + 0.114 * b) / bg * 248;
        const whiteThresh = 225 - whiteSnap * 48;
        if (lum > whiteThresh) {
          lum = 255;
        } else if (lum < 115) {
          lum = lum * 0.72;
        }
        r = lum;
        g = lum;
        b = lum;
      } else if (preset === 'passport') {
        r = ((r - pLow) / levelSpan) * 255 * gainR;
        g = ((g - pLow) / levelSpan) * 255 * gainG;
        b = ((b - pLow) / levelSpan) * 255 * gainB;
        // Gentle shadow lift for natural bright portraits
        r = Math.pow(Math.max(0, Math.min(1, r / 255)), 0.88) * 255;
        g = Math.pow(Math.max(0, Math.min(1, g / 255)), 0.89) * 255;
        b = Math.pow(Math.max(0, Math.min(1, b / 255)), 0.90) * 255;
        // Subtle background whitening for light/off-white walls
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (sat < 0.22 && lum > 175 - whiteSnap * 25) {
          const boost = Math.min(0.85, ((lum - (175 - whiteSnap * 25)) / 80) * (0.4 + whiteSnap * 0.6));
          r = r + (255 - r) * boost;
          g = g + (255 - g) * boost;
          b = b + (255 - b) * boost;
        } else {
          // Slight natural vibrance on clothes/face
          const avg = (r + g + b) / 3;
          r = avg + (r - avg) * 1.09;
          g = avg + (g - avg) * 1.09;
          b = avg + (b - avg) * 1.09;
        }
      } else if (preset === 'auto') {
        r = ((r - pLow) / levelSpan) * 255 * gainR;
        g = ((g - pLow) / levelSpan) * 255 * gainG;
        b = ((b - pLow) / levelSpan) * 255 * gainB;
        // Soft shadow lift + highlight polish
        r = Math.pow(Math.max(0, Math.min(1, r / 255)), 0.92) * 255;
        g = Math.pow(Math.max(0, Math.min(1, g / 255)), 0.92) * 255;
        b = Math.pow(Math.max(0, Math.min(1, b / 255)), 0.92) * 255;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;
        if (whiteSnap > 0 && sat < 0.16 && lum > 205 - whiteSnap * 30) {
          const lift = ((lum - (205 - whiteSnap * 30)) / 50) * whiteSnap * 0.65;
          r += (255 - r) * Math.min(1, lift);
          g += (255 - g) * Math.min(1, lift);
          b += (255 - b) * Math.min(1, lift);
        }
      }

      // User fine-tuning brightness & contrast
      r = (r + brightShift - 128) * contrastFactor + 128;
      g = (g + brightShift - 128) * contrastFactor + 128;
      b = (b + brightShift - 128) * contrastFactor + 128;

      d[i] = clampByte(r);
      d[i + 1] = clampByte(g);
      d[i + 2] = clampByte(b);
    }
  }

  if (adjustments.sharpness > 0) {
    applyUnsharpMask(d, outW, outH, adjustments.sharpness);
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
}
