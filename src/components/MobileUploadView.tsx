import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Camera,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Minus,
  Plus,
  Send,
  Trash2,
  Upload,
  AlertCircle,
  ArrowLeft,
} from 'lucide-react';
import type { EnhancePreset, PrintPaperMode } from '../types';
import { formatBytes } from '../utils/helpers';

interface MobileUploadViewProps {
  deskId: string;
  shopName?: string;
  onBackToDesk?: () => void;
}

interface PendingFile {
  id: string;
  file: File;
  previewUrl?: string;
  progress: number;
  status: 'ready' | 'uploading' | 'done' | 'error';
  errorMsg?: string;
}

const ALLOWED_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const MAX_BYTES = 20 * 1024 * 1024;

export function MobileUploadView({ deskId, shopName, onBackToDesk }: MobileUploadViewProps) {
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [note, setNote] = useState('');
  const [copies, setCopies] = useState(1);
  const [preset, setPreset] = useState<EnhancePreset>('auto');
  const [paperMode, setPaperMode] = useState<PrintPaperMode>('a4');
  const [isSending, setIsSending] = useState(false);
  const [sentCount, setSentCount] = useState(0);
  const [globalError, setGlobalError] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<PendingFile[]>([]);
  filesRef.current = files;

  useEffect(() => {
    return () => {
      filesRef.current.forEach((f) => {
        if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
      });
    };
  }, []);

  const addSelectedFiles = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setGlobalError('');
    const next: PendingFile[] = [];
    const rejected: string[] = [];

    Array.from(list).forEach((file) => {
      const mime = (file.type || '').toLowerCase();
      const isPdf = mime === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      const resolvedMime = isPdf ? 'application/pdf' : mime;
      if (!ALLOWED_TYPES.has(resolvedMime)) {
        rejected.push(`${file.name} (unsupported format)`);
        return;
      }
      if (file.size > MAX_BYTES) {
        rejected.push(`${file.name} (over 20 MB)`);
        return;
      }
      if (file.size === 0) {
        rejected.push(`${file.name} (empty file)`);
        return;
      }
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      next.push({
        id,
        file,
        previewUrl: isPdf ? undefined : URL.createObjectURL(file),
        progress: 0,
        status: 'ready',
      });
    });

    if (rejected.length > 0) {
      setGlobalError(`Skipped: ${rejected.join(', ')}`);
    }
    if (next.length > 0) {
      setFiles((prev) => [...prev, ...next]);
    }
  };

  const onFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    addSelectedFiles(e.target.files);
    e.target.value = '';
  };

  const removeFile = (id: string) => {
    setFiles((prev) => {
      const found = prev.find((p) => p.id === id);
      if (found?.previewUrl) URL.revokeObjectURL(found.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const uploadSingleFile = (item: PendingFile): Promise<boolean> => {
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      const isPdf =
        item.file.type === 'application/pdf' ||
        item.file.name.toLowerCase().endsWith('.pdf');
      const mimeType = isPdf
        ? 'application/pdf'
        : item.file.type === 'image/jpg'
          ? 'image/jpeg'
          : item.file.type || 'image/jpeg';

      xhr.open('POST', '/api/upload');
      xhr.setRequestHeader('Content-Type', mimeType);
      xhr.setRequestHeader('X-Desk-Id', encodeURIComponent(deskId));
      xhr.setRequestHeader('X-File-Name', encodeURIComponent(item.file.name));
      xhr.setRequestHeader('X-Customer-Name', encodeURIComponent(customerName.trim()));
      xhr.setRequestHeader('X-Note', encodeURIComponent(note.trim()));
      xhr.setRequestHeader('X-Copies', String(copies));
      xhr.setRequestHeader('X-Preset', preset);
      xhr.setRequestHeader(
        'X-Paper-Mode',
        isPdf ? 'a4' : paperMode,
      );

      xhr.upload.onprogress = (ev) => {
        if (!ev.lengthComputable) return;
        const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
        setFiles((prev) =>
          prev.map((f) => (f.id === item.id ? { ...f, progress: pct, status: 'uploading' } : f)),
        );
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          setFiles((prev) =>
            prev.map((f) => (f.id === item.id ? { ...f, progress: 100, status: 'done' } : f)),
          );
          resolve(true);
        } else {
          let err = 'Upload failed';
          try {
            const parsed = JSON.parse(xhr.responseText);
            if (parsed?.error) err = parsed.error;
          } catch {
            // Keep generic error
          }
          setFiles((prev) =>
            prev.map((f) => (f.id === item.id ? { ...f, status: 'error', errorMsg: err } : f)),
          );
          resolve(false);
        }
      };

      xhr.onerror = () => {
        setFiles((prev) =>
          prev.map((f) =>
            f.id === item.id ? { ...f, status: 'error', errorMsg: 'Network error' } : f,
          ),
        );
        resolve(false);
      };

      setFiles((prev) =>
        prev.map((f) => (f.id === item.id ? { ...f, status: 'uploading', progress: 5 } : f)),
      );
      xhr.send(item.file);
    });
  };

  const handleSendAll = async () => {
    const pending = files.filter((f) => f.status === 'ready' || f.status === 'error');
    if (pending.length === 0 || isSending) return;
    setIsSending(true);
    setGlobalError('');

    let success = 0;
    for (const item of pending) {
      const ok = await uploadSingleFile(item);
      if (ok) success += 1;
    }

    setSentCount((prev) => prev + success);
    setIsSending(false);
  };

  const resetForMore = () => {
    files.forEach((f) => {
      if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
    });
    setFiles([]);
    setSentCount(0);
    setGlobalError('');
  };

  const readyCount = files.filter((f) => f.status === 'ready' || f.status === 'error').length;
  const allDone = files.length > 0 && readyCount === 0 && !isSending && sentCount > 0;

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#0F172A]">
      {/* Compact mobile-friendly top header */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-[#E2E6EC] bg-white/95 px-4 py-3 backdrop-blur-md">
        <div className="min-w-0">
          <div className="font-display text-base font-bold tracking-tight text-[#0F172A] truncate">
            {shopName || 'Mohit Computers'}
          </div>
          <div className="text-xs text-[#64748B] font-mono tabular-nums">
            CSC &amp; MP Online · Desk {deskId}
          </div>
        </div>
        {onBackToDesk && (
          <button
            type="button"
            onClick={onBackToDesk}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E2E6EC] bg-white px-3 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#F1F5F9] whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            PC Desk
          </button>
        )}
      </header>

      <main className="mx-auto max-w-4xl px-4 py-6 pb-28 sm:px-6 lg:py-8">
        <div className="relative mb-6 overflow-hidden rounded-xl border border-[#E2E6EC] bg-[#0F172A]">
          <img
            src="/src/assets/images/mohit_hero_counter_1798294423491.jpg"
            alt="Mohit Computers CSC and MP Online Service Center"
            referrerPolicy="no-referrer"
            className="h-36 w-full object-cover sm:h-44"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0F172A]/85 via-[#0F172A]/40 to-transparent" />
          <div className="absolute bottom-0 left-0 right-0 p-4 sm:p-5">
            <h1 className="font-display text-xl font-bold tracking-tight text-white sm:text-2xl">
              {shopName || 'Mohit Computers'} · फ़ोटो या PDF अपलोड करें
            </h1>
            <p className="mt-0.5 text-xs text-white/90 sm:text-sm">
              CSC &amp; MP Online Center — Send photos, PDFs, or ID cards straight to our counter PC.
            </p>
          </div>
        </div>

        {allDone ? (
          <div className="rounded-xl border border-[#BBF7D0] bg-white p-6 text-center sm:p-10">
            <CheckCircle2 className="mx-auto h-12 w-12 text-[#15803D]" />
            <h2 className="mt-4 font-display text-xl font-bold text-[#0F172A]">
              काउंटर PC पर भेज दिया गया!
            </h2>
            <p className="mt-1.5 text-sm text-[#475569]">
              {sentCount} file{sentCount === 1 ? '' : 's'} arrived on Desk{' '}
              <span className="font-mono font-semibold text-[#0F172A]">{deskId}</span>.
              Please collect your print from the operator.
            </p>
            <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
              <button
                type="button"
                onClick={resetForMore}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-6 py-3 text-sm font-semibold text-white hover:bg-[#1E40AF] active:scale-[0.98] transition-transform"
              >
                <Upload className="h-4 w-4" />
                Send More Files / और फ़ाइल भेजें
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left / primary column: File picker & queue */}
            <div className="space-y-4 lg:col-span-7">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                multiple
                onChange={onFileChange}
                className="sr-only"
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={onFileChange}
                className="sr-only"
              />

              <div className="rounded-xl border border-[#E2E6EC] bg-white p-5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex min-h-[96px] flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-[#93C5FD] bg-[#EFF6FF]/60 px-4 py-5 text-center transition-colors hover:bg-[#EFF6FF] active:scale-[0.99]"
                  >
                    <Upload className="h-6 w-6 text-[#1D4ED8]" />
                    <span className="text-sm font-semibold text-[#0F172A]">
                      Select Photo / PDF
                    </span>
                    <span className="text-xs text-[#64748B]">गैलरी या फ़ाइल चुनें (Max 20 MB)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="flex min-h-[96px] flex-col items-center justify-center gap-2 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-5 text-center transition-colors hover:bg-[#F1F5F9] active:scale-[0.99]"
                  >
                    <Camera className="h-6 w-6 text-[#334155]" />
                    <span className="text-sm font-semibold text-[#0F172A]">
                      Take Camera Photo
                    </span>
                    <span className="text-xs text-[#64748B]">सीधे कैमरे से फ़ोटो खींचें</span>
                  </button>
                </div>

                {globalError && (
                  <div className="mt-4 flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#B91C1C]">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{globalError}</span>
                  </div>
                )}

                {files.length > 0 && (
                  <ul className="mt-5 divide-y divide-[#F1F5F9] border-t border-[#E2E6EC]">
                    {files.map((item) => {
                      const isPdf =
                        item.file.type === 'application/pdf' ||
                        item.file.name.toLowerCase().endsWith('.pdf');
                      return (
                        <li key={item.id} className="flex items-center gap-3 py-3">
                          {item.previewUrl ? (
                            <img
                              src={item.previewUrl}
                              alt={item.file.name}
                              className="h-12 w-12 rounded-md border border-[#E2E6EC] object-cover shrink-0 bg-slate-100"
                            />
                          ) : (
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-[#E2E6EC] bg-[#FEF2F2] text-[#DC2626]">
                              {isPdf ? <FileText className="h-5 w-5" /> : <ImageIcon className="h-5 w-5" />}
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-[#0F172A]">
                              {item.file.name}
                            </p>
                            <div className="mt-0.5 flex items-center gap-2 text-xs text-[#64748B] tabular-nums">
                              <span>{isPdf ? 'PDF' : 'Image'}</span>
                              <span aria-hidden="true">·</span>
                              <span>{formatBytes(item.file.size)}</span>
                              {item.status === 'uploading' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-medium text-[#1D4ED8]">{item.progress}%</span>
                                </>
                              )}
                              {item.status === 'done' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-medium text-[#15803D]">Sent</span>
                                </>
                              )}
                              {item.status === 'error' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-medium text-[#DC2626]">
                                    {item.errorMsg || 'Failed'}
                                  </span>
                                </>
                              )}
                            </div>
                            {item.status === 'uploading' && (
                              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                                <div
                                  className="h-full bg-[#1D4ED8] transition-all duration-150"
                                  style={{ width: `${item.progress}%` }}
                                />
                              </div>
                            )}
                          </div>
                          {item.status !== 'uploading' && item.status !== 'done' && (
                            <button
                              type="button"
                              onClick={() => removeFile(item.id)}
                              aria-label={`Remove ${item.file.name}`}
                              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#DC2626]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>

            {/* Right column: Print preferences */}
            <div className="space-y-4 lg:col-span-5">
              <div className="rounded-xl border border-[#E2E6EC] bg-white p-5 space-y-5">
                <div>
                  <label
                    htmlFor="customer-name"
                    className="block text-xs font-semibold text-[#334155] mb-1.5"
                  >
                    Your Name / आपका नाम (Optional)
                  </label>
                  <input
                    id="customer-name"
                    type="text"
                    maxLength={60}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. Rahul Kumar"
                    className="w-full min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>

                <div>
                  <span className="block text-xs font-semibold text-[#334155] mb-2">
                    Photo Mode / फ़ोटो साफ़ मोड
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#F1F5F9] p-1">
                    {(
                      [
                        { id: 'auto', label: 'Auto Clean' },
                        { id: 'document', label: 'Doc Scan' },
                        { id: 'passport', label: 'Passport' },
                        { id: 'bw', label: 'B&W Copy' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setPreset(opt.id);
                          if (opt.id === 'passport') setPaperMode('4x6-passport');
                        }}
                        className={`min-h-[40px] rounded-md px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                          preset === opt.id
                            ? 'bg-white text-[#1D4ED8] shadow-sm'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-semibold text-[#334155] mb-2">
                    Print Size / प्रिंट साइज
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#F1F5F9] p-1 sm:grid-cols-4">
                    {(
                      [
                        { id: 'a4', label: 'A4 Page' },
                        { id: '4x6-passport', label: '4×6 Pass.' },
                        { id: '4x6-full', label: '4×6 Full' },
                        { id: 'id-card', label: 'ID Card' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setPaperMode(opt.id);
                          if (opt.id === 'id-card') setPreset('document');
                        }}
                        className={`min-h-[40px] rounded-md px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                          paperMode === opt.id
                            ? 'bg-white text-[#1D4ED8] shadow-sm'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#334155]">
                    Copies / कॉपी
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCopies((c) => Math.max(1, c - 1))}
                      aria-label="Decrease copies"
                      className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F1F5F9]"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="w-8 text-center font-mono text-base font-semibold tabular-nums">
                      {copies}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCopies((c) => Math.min(20, c + 1))}
                      aria-label="Increase copies"
                      className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F1F5F9]"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="print-note"
                    className="block text-xs font-semibold text-[#334155] mb-1.5"
                  >
                    Note / नोट (Optional)
                  </label>
                  <input
                    id="print-note"
                    type="text"
                    maxLength={140}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g. 8 passport photos with name"
                    className="w-full min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={readyCount === 0 || isSending}
                onClick={handleSendAll}
                className="hidden w-full min-h-[52px] items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:bg-[#94A3B8] lg:flex"
              >
                <Send className="h-4 w-4" />
                {isSending
                  ? 'Sending to PC...'
                  : readyCount > 0
                    ? `Send ${readyCount} File${readyCount === 1 ? '' : 's'} to Counter PC`
                    : 'Select a File First'}
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Sticky thumb-zone send bar on mobile */}
      {!allDone && (
        <div className="fixed bottom-0 left-0 right-0 border-t border-[#E2E6EC] bg-white/95 px-4 py-3 backdrop-blur-md lg:hidden">
          <button
            type="button"
            disabled={readyCount === 0 || isSending}
            onClick={handleSendAll}
            className="flex w-full min-h-[48px] items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:bg-[#94A3B8]"
          >
            <Send className="h-4 w-4" />
            {isSending
              ? 'Sending...'
              : readyCount > 0
                ? `PC पर भेजें (${readyCount} ${readyCount === 1 ? 'file' : 'files'})`
                : 'Select Photo or PDF First'}
          </button>
        </div>
      )}
    </div>
  );
}
