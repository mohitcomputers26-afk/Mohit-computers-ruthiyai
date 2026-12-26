import { useState } from 'react';
import { CheckCircle2, Download, FileText, Minus, Plus, Printer } from 'lucide-react';
import type { PrintJob } from '../types';
import { formatBytes } from '../utils/helpers';
import { printPdfUrl } from '../utils/printEngine';

interface PdfViewerPanelProps {
  job: PrintJob;
  autoPrintPdf: boolean;
  onUpdateCopies: (jobId: string, copies: number) => void;
  onMarkPrinted: (jobId: string) => void;
}

export function PdfViewerPanel({
  job,
  autoPrintPdf,
  onUpdateCopies,
  onMarkPrinted,
}: PdfViewerPanelProps) {
  const [printing, setPrinting] = useState(false);

  const handlePrint = async () => {
    setPrinting(true);
    try {
      const ok = await printPdfUrl(job.url);
      if (ok) {
        onMarkPrinted(job.id);
      }
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E6EC] bg-white px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626]">
            <FileText className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate font-display text-sm font-semibold text-[#0F172A]">
              {job.fileName}
            </h2>
            <p className="text-xs text-[#64748B] tabular-nums">
              {job.customerName ? `${job.customerName} · ` : ''}
              PDF Document · {formatBytes(job.sizeBytes)}
              {autoPrintPdf ? ' · Auto-Print Active' : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border border-[#CBD5E1] bg-white">
            <button
              type="button"
              onClick={() => onUpdateCopies(job.id, Math.max(1, job.copies - 1))}
              aria-label="Decrease copies"
              className="flex h-9 w-8 items-center justify-center text-[#475569] hover:bg-[#F8FAFC]"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="w-7 text-center font-mono text-xs font-semibold tabular-nums text-[#0F172A]">
              {job.copies}
            </span>
            <button
              type="button"
              onClick={() => onUpdateCopies(job.id, Math.min(20, job.copies + 1))}
              aria-label="Increase copies"
              className="flex h-9 w-8 items-center justify-center text-[#475569] hover:bg-[#F8FAFC]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <a
            href={job.url}
            download={job.fileName}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#334155] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Download
          </a>

          <button
            type="button"
            onClick={() => onMarkPrinted(job.id)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#334155] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" />
            {job.status === 'printed' ? 'Printed' : 'Mark Printed'}
          </button>

          <button
            type="button"
            disabled={printing}
            onClick={handlePrint}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:bg-[#94A3B8] whitespace-nowrap shrink-0"
          >
            <Printer className="h-3.5 w-3.5" />
            {printing ? 'Opening Print...' : 'Print PDF Now'}
          </button>
        </div>
      </div>

      {job.note && (
        <div className="border-b border-[#E2E6EC] bg-[#F8FAFC] px-5 py-2 text-xs text-[#334155]">
          <span className="font-semibold">Note:</span> {job.note}
        </div>
      )}

      <div className="paper-stage flex-1 p-4 sm:p-6">
        <div className="mx-auto h-full min-h-[480px] max-w-4xl overflow-hidden rounded-lg border border-[#CBD5E1] bg-white shadow-sm">
          <iframe
            src={job.url}
            title={job.fileName}
            className="h-full min-h-[560px] w-full border-0"
          />
        </div>
      </div>
    </div>
  );
}
