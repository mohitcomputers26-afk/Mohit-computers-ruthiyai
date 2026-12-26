import type {
  DeskSettings,
  IdCardLayoutMode,
  IdCardPaper,
  IdCardSpec,
  SheetLayoutSpec,
  SheetSlotItem,
} from '../types';

const DPI = 300;
const MM_TO_PX = DPI / 25.4;

export interface SheetRenderOptions {
  layout: SheetLayoutSpec;
  slots: SheetSlotItem[];
  sourceCanvases: Map<string, HTMLCanvasElement>;
  showCutGuides: boolean;
  showWhiteBorder: boolean;
  showNameDate: boolean;
  defaultCaption: string;
}

/**
 * Draw an image onto target rect using cover fit, anchoring slightly higher for portraits.
 */
function drawCoverFit(
  ctx: CanvasRenderingContext2D,
  img: HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  isPortrait = false,
): void {
  const sw = img.width;
  const sh = img.height;
  if (!sw || !sh) return;
  const srcRatio = sw / sh;
  const dstRatio = dw / dh;

  let sx = 0;
  let sy = 0;
  let cw = sw;
  let ch = sh;

  if (srcRatio > dstRatio) {
    cw = sh * dstRatio;
    sx = (sw - cw) / 2;
  } else {
    ch = sw / dstRatio;
    sy = isPortrait ? (sh - ch) * 0.24 : (sh - ch) / 2;
  }

  ctx.drawImage(img, sx, sy, cw, ch, dx, dy, dw, dh);
}

/**
 * Render an exact 300 DPI 4x6" (1200x1800) or 6x4" (1800x1200) multi-photo sheet.
 */
export function render4x6SheetCanvas(options: SheetRenderOptions): HTMLCanvasElement {
  const { layout, slots, sourceCanvases, showCutGuides, showWhiteBorder, showNameDate, defaultCaption } = options;

  const isLandscape = layout.paper === '6x4';
  const widthPx = isLandscape ? 6 * DPI : 4 * DPI; // 1800 or 1200
  const heightPx = isLandscape ? 4 * DPI : 6 * DPI; // 1200 or 1800

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Crisp pure white glossy paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, widthPx, heightPx);

  const isFullBleed = layout.id === 'full-1';
  const slotW = Math.min(widthPx, Math.round(layout.slotWidthMm * MM_TO_PX));
  const slotH = Math.min(heightPx, Math.round(layout.slotHeightMm * MM_TO_PX));

  // Distribute remaining space evenly as clean margins and cutting gutters
  const totalGridW = layout.cols * slotW;
  const totalGridH = layout.rows * slotH;
  const remW = Math.max(0, widthPx - totalGridW);
  const remH = Math.max(0, heightPx - totalGridH);

  const gapX = isFullBleed ? 0 : Math.floor(remW / (layout.cols + 1));
  const gapY = isFullBleed ? 0 : Math.floor(remH / (layout.rows + 1));
  const startX = isFullBleed ? 0 : Math.floor((widthPx - (layout.cols * slotW + (layout.cols - 1) * gapX)) / 2);
  const startY = isFullBleed ? 0 : Math.floor((heightPx - (layout.rows * slotH + (layout.rows - 1) * gapY)) / 2);

  const borderPx = showWhiteBorder && !isFullBleed ? Math.round(1.2 * MM_TO_PX) : 0;

  for (let row = 0; row < layout.rows; row++) {
    for (let col = 0; col < layout.cols; col++) {
      const idx = row * layout.cols + col;
      const x = startX + col * (slotW + gapX);
      const y = startY + row * (slotH + gapY);

      const slot = slots.find((s) => s.slotIndex === idx);
      const sourceCanvas = slot ? sourceCanvases.get(slot.jobId) : undefined;

      if (sourceCanvas) {
        // White frame backdrop
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(x, y, slotW, slotH);

        const captionText = (slot?.caption ?? defaultCaption).trim();
        const stripH = showNameDate && captionText && layout.isPassport ? Math.round(slotH * 0.14) : 0;

        const innerX = x + borderPx;
        const innerY = y + borderPx;
        const innerW = Math.max(1, slotW - borderPx * 2);
        const innerH = Math.max(1, slotH - borderPx * 2 - stripH);

        drawCoverFit(ctx, sourceCanvas, innerX, innerY, innerW, innerH, Boolean(layout.isPassport));

        if (stripH > 0) {
          const stripY = y + slotH - borderPx - stripH;
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(innerX, stripY, innerW, stripH);
          ctx.fillStyle = '#0F172A';
          const fontSize = Math.max(18, Math.round(stripH * 0.44));
          ctx.font = `700 ${fontSize}px "DM Sans", Arial, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(captionText.slice(0, 32), x + slotW / 2, stripY + stripH / 2 + 1, innerW - 10);
        }

        // Crisp subtle hairline border on photo itself for easy scissor cutting
        ctx.strokeStyle = '#94A3B8';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, slotW - 2, slotH - 2);
      } else if (showCutGuides && !isFullBleed) {
        // Empty slot guide on preview/print only lightly marked
        ctx.save();
        ctx.strokeStyle = '#CBD5E1';
        ctx.setLineDash([8, 8]);
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 2, y + 2, slotW - 4, slotH - 4);
        ctx.restore();
      }

      if (showCutGuides && !isFullBleed && sourceCanvas) {
        // Outer dashed crop guide slightly outside the slot
        const pad = Math.max(3, Math.round(Math.min(gapX, gapY) * 0.25));
        ctx.save();
        ctx.strokeStyle = '#64748B';
        ctx.setLineDash([10, 8]);
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x - pad, y - pad, slotW + pad * 2, slotH + pad * 2);
        ctx.restore();
      }
    }
  }

  return canvas;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Print an HTML document cleanly via an isolated hidden iframe so no app chrome is printed.
 */
function printHtmlInIframe(htmlContent: string): Promise<boolean> {
  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '1px';
    iframe.style.height = '1px';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    iframe.style.border = '0';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) {
      iframe.remove();
      resolve(false);
      return;
    }

    doc.open();
    doc.write(htmlContent);
    doc.close();

    const trigger = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => iframe.remove(), 60_000);
        resolve(true);
      } catch {
        iframe.remove();
        resolve(false);
      }
    };

    const imgs = doc.querySelectorAll('img');
    if (imgs.length === 0) {
      setTimeout(trigger, 180);
      return;
    }

    let remaining = imgs.length;
    const done = () => {
      remaining -= 1;
      if (remaining <= 0) setTimeout(trigger, 120);
    };
    imgs.forEach((img) => {
      if (img.complete) done();
      else {
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      }
    });
  });
}

/**
 * Print an enhanced image at exact A4, 4x6 portrait, or 6x4 landscape size.
 */
export async function printDataUrlAtPaperSize(
  dataUrl: string,
  paper: 'a4' | '4x6' | '6x4',
  copies = 1,
  title = 'PrintDesk CSC',
): Promise<boolean> {
  const safeCopies = Math.max(1, Math.min(20, Math.round(copies)));
  const pageSizeCss =
    paper === '4x6' ? '4in 6in' : paper === '6x4' ? '6in 4in' : 'A4 portrait';
  const paddingCss = paper === 'a4' ? '8mm' : '0';

  const pagesHtml = Array.from({ length: safeCopies })
    .map(
      () =>
        `<div class="page"><img src="${dataUrl}" alt="${escapeHtml(title)}" /></div>`,
    )
    .join('');

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: ${pageSizeCss}; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; background: #fff; }
    .page {
      width: 100vw;
      height: 100vh;
      padding: ${paddingCss};
      display: flex;
      align-items: center;
      justify-content: center;
      page-break-after: always;
      overflow: hidden;
    }
    .page:last-child { page-break-after: auto; }
    img {
      max-width: 100%;
      max-height: 100%;
      ${paper === 'a4' ? 'object-fit: contain;' : 'width: 100%; height: 100%; object-fit: contain;'}
      display: block;
    }
  </style>
</head>
<body>${pagesHtml}</body>
</html>`;

  return printHtmlInIframe(html);
}

/**
 * Trigger browser printing directly for an uploaded PDF URL.
 */
export function printPdfUrl(pdfUrl: string): Promise<boolean> {
  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '2px';
    iframe.style.height = '2px';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    iframe.style.border = '0';
    iframe.setAttribute('aria-hidden', 'true');

    let handled = false;
    const cleanup = () => setTimeout(() => iframe.remove(), 60_000);

    iframe.onload = () => {
      if (handled) return;
      handled = true;
      setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
          cleanup();
          resolve(true);
        } catch {
          iframe.remove();
          resolve(false);
        }
      }, 450);
    };

    iframe.onerror = () => {
      if (handled) return;
      handled = true;
      iframe.remove();
      resolve(false);
    };

    iframe.src = pdfUrl;
    document.body.appendChild(iframe);

    // Timeout fallback in case browser PDF viewer does not fire onload reliably
    setTimeout(() => {
      if (!handled) {
        handled = true;
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
          cleanup();
          resolve(true);
        } catch {
          iframe.remove();
          resolve(false);
        }
      }
    }, 1800);
  });
}

/**
 * Print a crisp counter QR stand poster (A4).
 */
export async function printCounterPoster(
  qrDataUrl: string,
  uploadUrl: string,
  settings: DeskSettings,
): Promise<boolean> {
  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>QR Print Poster — ${escapeHtml(settings.shopName)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: "Plus Jakarta Sans", "Segoe UI", Arial, sans-serif;
      color: #0f172a;
      background: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
    }
    .card {
      width: 100%;
      max-width: 175mm;
      border: 3px solid #0f172a;
      border-radius: 18px;
      padding: 16mm 14mm;
      text-align: center;
    }
    .kicker {
      font-size: 13pt;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #1d4ed8;
      margin-bottom: 6mm;
    }
    .shop {
      font-size: 28pt;
      font-weight: 700;
      line-height: 1.15;
      margin-bottom: 3mm;
    }
    .sub {
      font-size: 13pt;
      color: #475569;
      margin-bottom: 10mm;
    }
    .qr-box {
      display: inline-block;
      padding: 8mm;
      border: 2px solid #cbd5e1;
      border-radius: 14px;
      background: #fff;
      margin-bottom: 9mm;
    }
    .qr-box img {
      width: 92mm;
      height: 92mm;
      display: block;
    }
    .cta-hi {
      font-size: 20pt;
      font-weight: 700;
      margin-bottom: 2mm;
    }
    .cta-en {
      font-size: 13pt;
      color: #334155;
      margin-bottom: 8mm;
    }
    .steps {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 6mm;
      border-top: 1px solid #cbd5e1;
      padding-top: 7mm;
      font-size: 11pt;
      color: #334155;
    }
    .step strong {
      display: block;
      font-size: 12pt;
      color: #0f172a;
      margin-bottom: 1mm;
    }
    .foot {
      margin-top: 8mm;
      font-size: 9.5pt;
      color: #64748b;
      word-break: break-all;
      font-family: monospace;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="kicker">Scan &amp; Print · Instant Counter Upload</div>
    <div class="shop">${escapeHtml(settings.shopName)}</div>
    <div class="sub">${escapeHtml(settings.shopSubtitle)}</div>
    <div class="qr-box">
      <img src="${qrDataUrl}" alt="Scan QR Code to Upload" />
    </div>
    <div class="cta-hi">फ़ोटो या PDF प्रिंट के लिए QR स्कैन करें</div>
    <div class="cta-en">Scan with Phone Camera · Upload JPG, PNG, or PDF</div>
    <div class="steps">
      <div class="step"><strong>1. Scan</strong>Phone camera se QR scan karein</div>
      <div class="step"><strong>2. Upload</strong>Photo ya PDF select karke bhejein</div>
      <div class="step"><strong>3. Print</strong>Counter PC par turant print payein</div>
    </div>
    <div class="foot">Desk Code: ${escapeHtml(settings.deskId)} · ${escapeHtml(uploadUrl)}</div>
  </div>
</body>
</html>`;

  return printHtmlInIframe(html);
}

export interface IdCardSheetOptions {
  spec: IdCardSpec;
  paper: IdCardPaper;
  layoutMode: IdCardLayoutMode;
  pairsPerPage: number; // 1, 2, 3, or 4 (for A4)
  frontCanvas: HTMLCanvasElement | null;
  backCanvas: HTMLCanvasElement | null;
  fitMode: 'contain' | 'cover';
  showCutGuides: boolean;
  showFoldLine: boolean;
  showSideLabels: boolean;
  showCardBorder: boolean;
}

function drawContainFit(
  ctx: CanvasRenderingContext2D,
  img: HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
): void {
  const sw = img.width;
  const sh = img.height;
  if (!sw || !sh) return;
  const scale = Math.min(dw / sw, dh / sh);
  const w = sw * scale;
  const h = sh * scale;
  const ox = dx + (dw - w) / 2;
  const oy = dy + (dh - h) / 2;
  ctx.drawImage(img, ox, oy, w, h);
}

/**
 * Render exact physical millimeter double-sided ID cards (Front + Back on 1 page) at 300 DPI.
 */
export function renderIdCardSheetCanvas(options: IdCardSheetOptions): {
  canvas: HTMLCanvasElement;
  printPaper: 'a4' | '4x6' | '6x4';
} {
  const {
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
  } = options;

  const printPaper: 'a4' | '4x6' | '6x4' =
    paper === 'a4'
      ? 'a4'
      : layoutMode === 'side-by-side'
        ? '6x4'
        : '4x6';

  const pageWidthMm =
    printPaper === 'a4' ? 210 : printPaper === '6x4' ? 152.4 : 101.6;
  const pageHeightMm =
    printPaper === 'a4' ? 297 : printPaper === '6x4' ? 101.6 : 152.4;

  const widthPx = Math.round(pageWidthMm * MM_TO_PX);
  const heightPx = Math.round(pageHeightMm * MM_TO_PX);

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { canvas, printPaper };

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, widthPx, heightPx);

  // Safe card sizing (if 4x6 paper is smaller than requested side-by-side width, scale down gently to preserve fit)
  let cardW = spec.widthMm * MM_TO_PX;
  let cardH = spec.heightMm * MM_TO_PX;
  const marginX = (paper === 'a4' ? 12 : 4.5) * MM_TO_PX;
  const marginY = (paper === 'a4' ? 16 : 4.5) * MM_TO_PX;
  const innerGap = (paper === 'a4' ? 8 : 3.5) * MM_TO_PX;
  const pairGapY = (paper === 'a4' ? 13 : 4) * MM_TO_PX;

  const availW = widthPx - marginX * 2;
  const availH = heightPx - marginY * 2;

  const pairW = layoutMode === 'side-by-side' ? cardW * 2 + innerGap : cardW;
  const pairH = layoutMode === 'side-by-side' ? cardH : cardH * 2 + innerGap;

  // Auto-scale only when card pair physically exceeds selected paper (e.g. 2x Old Voter on 4x6)
  const fitScale = Math.min(1, availW / pairW, availH / pairH);
  cardW = Math.round(cardW * fitScale);
  cardH = Math.round(cardH * fitScale);
  const effGap = Math.round(innerGap * fitScale);
  const effPairW = layoutMode === 'side-by-side' ? cardW * 2 + effGap : cardW;
  const effPairH = layoutMode === 'side-by-side' ? cardH : cardH * 2 + effGap;

  const maxRows =
    paper === '4x6'
      ? 1
      : Math.max(1, Math.floor((availH + pairGapY) / (effPairH + pairGapY)));
  const count = Math.max(1, Math.min(pairsPerPage, maxRows));

  const startX = Math.round((widthPx - effPairW) / 2);
  // On A4 with 1 pair, align near top (saves bottom blank paper for reuse!)
  const totalStackH = count * effPairH + (count - 1) * pairGapY;
  const startY =
    paper === '4x6'
      ? Math.round((heightPx - totalStackH) / 2)
      : count === 1
        ? Math.round(marginY + 6 * MM_TO_PX)
        : Math.round((heightPx - totalStackH) / 2);

  const labelFontPx = Math.max(22, Math.round(3.1 * MM_TO_PX * fitScale));
  const labelOffsetPx = Math.round(2.6 * MM_TO_PX * fitScale);
  const cutPad = Math.round(1.4 * MM_TO_PX * fitScale);

  const drawSingleCard = (
    x: number,
    y: number,
    source: HTMLCanvasElement | null,
    sideLabel: string,
  ) => {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, y, cardW, cardH);

    if (source) {
      const innerPad = showCardBorder ? Math.round(0.6 * MM_TO_PX) : 0;
      const dx = x + innerPad;
      const dy = y + innerPad;
      const dw = Math.max(1, cardW - innerPad * 2);
      const dh = Math.max(1, cardH - innerPad * 2);

      if (fitMode === 'cover') {
        drawCoverFit(ctx, source, dx, dy, dw, dh, false);
      } else {
        drawContainFit(ctx, source, dx, dy, dw, dh);
      }
    } else {
      ctx.save();
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(x, y, cardW, cardH);
      ctx.fillStyle = '#64748B';
      ctx.font = `600 ${Math.max(28, Math.round(cardH * 0.085))}px "DM Sans", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(sideLabel, x + cardW / 2, y + cardH / 2);
      ctx.restore();
    }

    if (showCardBorder) {
      ctx.save();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(x, y, cardW, cardH);
      ctx.restore();
    }

    if (showCutGuides) {
      ctx.save();
      ctx.strokeStyle = '#94A3B8';
      ctx.setLineDash([12, 8]);
      ctx.lineWidth = 2;
      ctx.strokeRect(x - cutPad, y - cutPad, cardW + cutPad * 2, cardH + cutPad * 2);
      ctx.restore();
    }

    if (showSideLabels) {
      ctx.save();
      ctx.fillStyle = '#475569';
      ctx.font = `600 ${labelFontPx}px "DM Sans", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(sideLabel, x + cardW / 2, y - cutPad - labelOffsetPx * 0.5);
      ctx.restore();
    }
  };

  for (let p = 0; p < count; p++) {
    const py = startY + p * (effPairH + pairGapY);
    const fx = startX;
    const fy = py;
    const bx = layoutMode === 'side-by-side' ? startX + cardW + effGap : startX;
    const by = layoutMode === 'side-by-side' ? py : py + cardH + effGap;

    drawSingleCard(fx, fy, frontCanvas, 'FRONT SIDE');
    drawSingleCard(bx, by, backCanvas, 'BACK SIDE');

    if (showFoldLine) {
      ctx.save();
      ctx.strokeStyle = '#94A3B8';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (layoutMode === 'side-by-side') {
        const midX = startX + cardW + effGap / 2;
        ctx.moveTo(midX, py - cutPad * 2);
        ctx.lineTo(midX, py + cardH + cutPad * 2);
      } else {
        const midY = py + cardH + effGap / 2;
        ctx.moveTo(startX - cutPad * 2, midY);
        ctx.lineTo(startX + cardW + cutPad * 2, midY);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  return { canvas, printPaper };
}

