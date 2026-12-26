import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileText,
  Grid2x2,
  IdCard,
  Image as ImageIcon,
  Printer,
  QrCode,
  SlidersHorizontal,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { CounterQrView } from './components/CounterQrView';
import { IdCardStudio } from './components/IdCardStudio';
import { MobileUploadView } from './components/MobileUploadView';
import { PdfViewerPanel } from './components/PdfViewerPanel';
import { PhotoCleanStudio } from './components/PhotoCleanStudio';
import { PhotoSheetStudio } from './components/PhotoSheetStudio';
import { QrCodeBox } from './components/QrCodeBox';
import {
  DEFAULT_ADJUSTMENTS,
  SHEET_LAYOUTS,
  type DeskSettings,
  type EnhanceAdjustments,
  type EnhancePreset,
  type PrintJob,
  type SheetLayoutId,
  type SheetSlotItem,
} from './types';
import {
  formatBytes,
  formatTimeAgo,
  loadDeskSettings,
  playArrivalChime,
  saveDeskSettings,
} from './utils/helpers';
import {
  getDefaultAdjustmentsForPreset,
  loadImageElement,
  renderEnhancedCanvas,
} from './utils/imageEnhance';
import { printDataUrlAtPaperSize, printPdfUrl } from './utils/printEngine';

type WorkspaceTab = 'queue' | 'clean' | 'sheet' | 'idcard' | 'qr';

function buildInitialAdjustments(preset: EnhancePreset): EnhanceAdjustments {
  return {
    ...DEFAULT_ADJUSTMENTS,
    ...getDefaultAdjustmentsForPreset(preset),
    preset,
  };
}

export default function App() {
  // Detect QR scan customer upload mode from URL query params
  const urlParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const initialMode = urlParams.get('mode');
  const urlDesk = urlParams.get('desk');

  const [isUploadMode, setIsUploadMode] = useState(
    initialMode === 'upload' && Boolean(urlDesk && /^[A-Za-z0-9_-]{3,32}$/.test(urlDesk)),
  );
  const [settings, setSettings] = useState<DeskSettings>(() => loadDeskSettings());
  const [serverAppUrl, setServerAppUrl] = useState('');

  const activeDeskId = isUploadMode && urlDesk ? urlDesk : settings.deskId;

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('queue');
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'printed'>('all');
  const [adjustmentsByJob, setAdjustmentsByJob] = useState<Record<string, EnhanceAdjustments>>({});
  const [sheetLayoutId, setSheetLayoutId] = useState<SheetLayoutId>('passport-8');
  const [sheetSlots, setSheetSlots] = useState<SheetSlotItem[]>([]);
  const [idCardFrontId, setIdCardFrontId] = useState<string | null>(null);
  const [idCardBackId, setIdCardBackId] = useState<string | null>(null);
  const [incomingBannerJob, setIncomingBannerJob] = useState<PrintJob | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [connectedCount, setConnectedCount] = useState<number>(1);
  const [streamReady, setStreamReady] = useState(false);

  const pcFileInputRef = useRef<HTMLInputElement>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const handledAutoPrintIds = useRef<Set<string>>(new Set());

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur));
    }, 3600);
  }, []);

  // Fetch optional APP_URL from server
  useEffect(() => {
    fetch('/api/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.appUrl) setServerAppUrl(String(data.appUrl).replace(/\/$/, ''));
      })
      .catch(() => {});
  }, []);

  const uploadUrl = useMemo(() => {
    const rawBase =
      settings.customBaseUrl.trim() ||
      serverAppUrl ||
      window.location.origin;
    const cleanBase = rawBase.replace(/\/$/, '');
    return `${cleanBase}/?mode=upload&desk=${encodeURIComponent(settings.deskId)}`;
  }, [settings.customBaseUrl, settings.deskId, serverAppUrl]);

  const updateSettings = useCallback((next: DeskSettings) => {
    setSettings(next);
    saveDeskSettings(next);
  }, []);

  const markJobStatus = useCallback(
    async (jobId: string, status: 'pending' | 'printed') => {
      setJobs((prev) =>
        prev.map((j) =>
          j.id === jobId
            ? { ...j, status, printedAt: status === 'printed' ? Date.now() : j.printedAt }
            : j,
        ),
      );
      try {
        await fetch(`/api/jobs/${encodeURIComponent(settings.deskId)}/${jobId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        });
      } catch {
        // Optimistic state stays in sync on next reconnect
      }
    },
    [settings.deskId],
  );

  const updateJobField = useCallback(
    async (jobId: string, patch: Partial<Pick<PrintJob, 'copies' | 'preset'>>) => {
      setJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, ...patch } : j)));
      try {
        await fetch(`/api/jobs/${encodeURIComponent(settings.deskId)}/${jobId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
      } catch {
        // Ignore transient network errors
      }
    },
    [settings.deskId],
  );

  const handleAutoPrintIncoming = useCallback(
    async (job: PrintJob) => {
      if (handledAutoPrintIds.current.has(job.id)) return;
      handledAutoPrintIds.current.add(job.id);

      const s = settingsRef.current;
      if (!s.autoPrintEnabled) return;

      // Let operator finish pairing Front & Back before printing ID cards
      if (job.paperMode === 'id-card') {
        showToast(`ID Card added — check Front/Back and click Print.`);
        return;
      }

      if (job.kind === 'pdf' && s.autoPrintPdf) {
        showToast(`Auto-printing PDF: ${job.fileName}`);
        const ok = await printPdfUrl(job.url);
        if (ok) {
          markJobStatus(job.id, 'printed');
        }
      } else if (job.kind === 'image' && s.autoPrintImage) {
        showToast(`Cleaning & auto-printing: ${job.fileName}`);
        try {
          const img = await loadImageElement(job.url);
          const presetToUse = job.preset || s.defaultImagePreset;
          const adj = buildInitialAdjustments(presetToUse);
          const clean = renderEnhancedCanvas(img, adj, 2000);
          const wants4x6 =
            job.paperMode === '4x6-full' ||
            job.paperMode === '4x6-passport' ||
            (job.paperMode === 'a4' && s.defaultImagePaper === '4x6');
          const paper = wants4x6
            ? clean.width > clean.height
              ? '6x4'
              : '4x6'
            : 'a4';
          const ok = await printDataUrlAtPaperSize(
            clean.toDataURL('image/jpeg', 0.95),
            paper,
            job.copies,
            job.fileName,
          );
          if (ok) markJobStatus(job.id, 'printed');
        } catch {
          showToast('Image received — click Print Now to print.');
        }
      }
    },
    [markJobStatus, showToast],
  );

  // Real-time Server-Sent Events connection for live phone-to-PC uploads
  useEffect(() => {
    if (isUploadMode) return;

    const es = new EventSource(`/api/events?desk=${encodeURIComponent(settings.deskId)}`);

    es.addEventListener('desk:init', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          jobs: PrintJob[];
          connectedCount: number;
        };
        setJobs(data.jobs);
        setConnectedCount(data.connectedCount || 1);
        setStreamReady(true);
        if (data.jobs.length > 0) {
          setSelectedJobId((cur) => cur ?? data.jobs[0].id);
        }
      } catch {
        // Malformed payload
      }
    });

    es.addEventListener('presence', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as { connectedCount: number };
        setConnectedCount(data.connectedCount || 1);
      } catch {
        // Ignore
      }
    });

    es.addEventListener('job:created', (ev) => {
      try {
        const { job } = JSON.parse((ev as MessageEvent).data) as { job: PrintJob };
        setJobs((prev) => {
          if (prev.some((existing) => existing.id === job.id)) return prev;
          return [job, ...prev];
        });
        setAdjustmentsByJob((prev) =>
          prev[job.id]
            ? prev
            : {
                ...prev,
                [job.id]: buildInitialAdjustments(job.preset || settingsRef.current.defaultImagePreset),
              },
        );
        setSelectedJobId(job.id);
        setIncomingBannerJob(job);

        if (job.paperMode === 'id-card' && job.kind === 'image') {
          setIdCardFrontId((curFront) => {
            if (!curFront) return job.id;
            setIdCardBackId((curBack) => curBack ?? job.id);
            return curFront;
          });
          setActiveTab('idcard');
        } else if (activeTabRef.current !== 'sheet' && activeTabRef.current !== 'idcard') {
          if (job.paperMode === '4x6-passport' && job.kind === 'image') {
            setActiveTab('sheet');
            const spec = SHEET_LAYOUTS[0];
            setSheetSlots((prev) =>
              prev.length > 0
                ? prev
                : Array.from({ length: spec.cols * spec.rows }).map((_, idx) => ({
                    slotIndex: idx,
                    jobId: job.id,
                  })),
            );
          } else {
            setActiveTab('clean');
          }
        }

        if (settingsRef.current.soundEnabled) {
          playArrivalChime();
        }
        handleAutoPrintIncoming(job);
      } catch {
        // Ignore
      }
    });

    es.addEventListener('job:updated', (ev) => {
      try {
        const { job } = JSON.parse((ev as MessageEvent).data) as { job: PrintJob };
        setJobs((prev) => prev.map((existing) => (existing.id === job.id ? job : existing)));
      } catch {
        // Ignore
      }
    });

    es.addEventListener('job:deleted', (ev) => {
      try {
        const { id } = JSON.parse((ev as MessageEvent).data) as { id: string };
        setJobs((prev) => prev.filter((j) => j.id !== id));
        setSheetSlots((prev) => prev.filter((s) => s.jobId !== id));
        setIdCardFrontId((cur) => (cur === id ? null : cur));
        setIdCardBackId((cur) => (cur === id ? null : cur));
        setSelectedJobId((cur) => (cur === id ? null : cur));
      } catch {
        // Ignore
      }
    });

    es.addEventListener('queue:cleared', () => {
      setJobs([]);
      setSheetSlots([]);
      setIdCardFrontId(null);
      setIdCardBackId(null);
      setSelectedJobId(null);
      setIncomingBannerJob(null);
    });

    es.onerror = () => {
      setStreamReady(false);
    };

    return () => {
      es.close();
    };
  }, [isUploadMode, settings.deskId, handleAutoPrintIncoming]);

  // Direct local file upload from counter PC
  const uploadLocalFile = useCallback(
    async (file: File) => {
      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      const mimeType = isPdf
        ? 'application/pdf'
        : file.type === 'image/jpg'
          ? 'image/jpeg'
          : file.type || 'image/jpeg';

      try {
        const res = await fetch('/api/upload', {
          method: 'POST',
          headers: {
            'Content-Type': mimeType,
            'X-Desk-Id': encodeURIComponent(settings.deskId),
            'X-File-Name': encodeURIComponent(file.name),
            'X-Customer-Name': encodeURIComponent('Counter PC'),
            'X-Copies': '1',
            'X-Preset': settings.defaultImagePreset,
            'X-Paper-Mode': isPdf ? 'a4' : 'a4',
          },
          body: file,
        });
        if (!res.ok) {
          const err = await res.json().catch(() => null);
          showToast(err?.error || 'Could not upload file.');
        }
      } catch {
        showToast('Network error while uploading file.');
      }
    },
    [settings.deskId, settings.defaultImagePreset, showToast],
  );

  const deleteJob = async (jobId: string) => {
    setJobs((prev) => prev.filter((j) => j.id !== jobId));
    setSheetSlots((prev) => prev.filter((s) => s.jobId !== jobId));
    if (selectedJobId === jobId) setSelectedJobId(null);
    if (incomingBannerJob?.id === jobId) setIncomingBannerJob(null);
    try {
      await fetch(`/api/jobs/${encodeURIComponent(settings.deskId)}/${jobId}`, {
        method: 'DELETE',
      });
    } catch {
      // Ignore
    }
  };

  const clearQueue = async () => {
    try {
      await fetch(`/api/jobs/${encodeURIComponent(settings.deskId)}`, {
        method: 'DELETE',
      });
    } catch {
      // Ignore
    }
  };

  const uploadFileForIdCardSide = useCallback(
    async (file: File, side: 'front' | 'back') => {
      const mimeType = file.type === 'image/jpg' ? 'image/jpeg' : file.type || 'image/jpeg';
      try {
        const res = await fetch('/api/upload', {
          method: 'POST',
          headers: {
            'Content-Type': mimeType,
            'X-Desk-Id': encodeURIComponent(settings.deskId),
            'X-File-Name': encodeURIComponent(file.name),
            'X-Customer-Name': encodeURIComponent(side === 'front' ? 'ID Front' : 'ID Back'),
            'X-Copies': '1',
            'X-Preset': 'document',
            'X-Paper-Mode': 'id-card',
          },
          body: file,
        });
        if (!res.ok) {
          const err = await res.json().catch(() => null);
          showToast(err?.error || 'Could not upload ID card image.');
          return;
        }
        const data = (await res.json()) as { job: PrintJob };
        if (side === 'front') setIdCardFrontId(data.job.id);
        else setIdCardBackId(data.job.id);
        setActiveTab('idcard');
      } catch {
        showToast('Network error while uploading ID card.');
      }
    },
    [settings.deskId, showToast],
  );

  const sendJobToIdCard = (jobId: string) => {
    if (!idCardFrontId) {
      setIdCardFrontId(jobId);
    } else if (!idCardBackId && idCardFrontId !== jobId) {
      setIdCardBackId(jobId);
    } else {
      setIdCardFrontId(jobId);
    }
    setActiveTab('idcard');
  };

  const addJobToPassportSheet = (jobId: string) => {
    const spec = SHEET_LAYOUTS.find((l) => l.id === sheetLayoutId) ?? SHEET_LAYOUTS[0];
    const total = spec.cols * spec.rows;
    if (sheetSlots.length === 0) {
      setSheetSlots(
        Array.from({ length: total }).map((_, idx) => ({
          slotIndex: idx,
          jobId,
        })),
      );
    } else {
      // Append to next empty slot or fill half if empty exists
      const emptyIndices: number[] = [];
      for (let i = 0; i < total; i++) {
        if (!sheetSlots.some((s) => s.slotIndex === i)) emptyIndices.push(i);
      }
      if (emptyIndices.length > 0) {
        const added = emptyIndices.map((slotIndex) => ({ slotIndex, jobId }));
        setSheetSlots([...sheetSlots, ...added].sort((a, b) => a.slotIndex - b.slotIndex));
      } else {
        setSheetSlots(
          Array.from({ length: total }).map((_, idx) => ({
            slotIndex: idx,
            jobId,
          })),
        );
      }
    }
    setActiveTab('sheet');
  };

  const handleQuickPrintJob = async (job: PrintJob) => {
    if (job.kind === 'pdf') {
      const ok = await printPdfUrl(job.url);
      if (ok) markJobStatus(job.id, 'printed');
      return;
    }
    try {
      const img = await loadImageElement(job.url);
      const adj =
        adjustmentsByJob[job.id] ??
        buildInitialAdjustments(job.preset || settings.defaultImagePreset);
      const clean = renderEnhancedCanvas(img, adj, 2200);
      const paper =
        job.paperMode === '4x6-full' || job.paperMode === '4x6-passport'
          ? clean.width > clean.height
            ? '6x4'
            : '4x6'
          : 'a4';
      const ok = await printDataUrlAtPaperSize(
        clean.toDataURL('image/jpeg', 0.96),
        paper,
        job.copies,
        job.fileName,
      );
      if (ok) markJobStatus(job.id, 'printed');
    } catch {
      showToast('Could not prepare image for printing.');
    }
  };

  // Customer Mobile QR Upload View
  if (isUploadMode) {
    return (
      <MobileUploadView
        deskId={activeDeskId}
        shopName={settings.shopName}
        onBackToDesk={() => {
          window.history.replaceState({}, '', '/');
          setIsUploadMode(false);
        }}
      />
    );
  }

  const imageJobs = jobs.filter((j) => j.kind === 'image');
  const filteredJobs = jobs.filter((j) => {
    if (statusFilter === 'pending') return j.status === 'pending';
    if (statusFilter === 'printed') return j.status === 'printed';
    return true;
  });
  const pendingCount = jobs.filter((j) => j.status === 'pending').length;
  const activeJob = jobs.find((j) => j.id === selectedJobId) ?? jobs[0] ?? null;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#F6F7F9] text-[#0F172A]">
      <input
        ref={pcFileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        multiple
        className="sr-only"
        onChange={(e) => {
          const list = e.target.files;
          if (list) Array.from(list).forEach((f) => uploadLocalFile(f));
          e.target.value = '';
        }}
      />

      {/* Strict 3-Zone Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-6 border-b border-[#E2E6EC] bg-white px-4 sm:px-6 lg:gap-8">
        <button
          type="button"
          onClick={() => setActiveTab('queue')}
          className="font-display text-base font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0"
        >
          Mohit Computers
        </button>

        <nav className="flex items-center gap-1 overflow-x-auto sm:gap-5">
          {(
            [
              { id: 'queue', label: 'Queue' },
              { id: 'clean', label: 'Photo Clean' },
              { id: 'sheet', label: '4×6 Sheet' },
              { id: 'idcard', label: 'ID Card' },
              { id: 'qr', label: 'Counter QR' },
            ] as const
          ).map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative h-14 px-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 sm:px-0 ${
                  active
                    ? 'text-[#1D4ED8]'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {item.label}
                {item.id === 'queue' && pendingCount > 0 ? ` (${pendingCount})` : ''}
                {active && (
                  <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#1D4ED8]" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (activeJob) {
                handleQuickPrintJob(activeJob);
              } else {
                pcFileInputRef.current?.click();
              }
            }}
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#1E40AF] whitespace-nowrap shrink-0"
          >
            {activeJob ? (
              <>
                <Printer className="h-3.5 w-3.5" />
                Print Active
              </>
            ) : (
              <>
                <Upload className="h-3.5 w-3.5" />
                Add File
              </>
            )}
          </button>
        </div>
      </header>

      {/* Incoming Upload Instant Print Prompt Banner */}
      {incomingBannerJob && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#BFDBFE] bg-[#EFF6FF] px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5 text-xs text-[#0F172A]">
            {incomingBannerJob.kind === 'pdf' ? (
              <FileText className="h-4 w-4 shrink-0 text-[#1D4ED8]" />
            ) : (
              <ImageIcon className="h-4 w-4 shrink-0 text-[#1D4ED8]" />
            )}
            <span className="truncate font-semibold">
              New Upload: {incomingBannerJob.fileName}
            </span>
            <span className="hidden text-[#475569] sm:inline">
              {incomingBannerJob.customerName ? `from ${incomingBannerJob.customerName}` : ''}
              {' · '}
              {incomingBannerJob.copies}× {incomingBannerJob.kind === 'pdf' ? 'PDF' : 'Auto-Cleaned Photo'}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                handleQuickPrintJob(incomingBannerJob);
                setIncomingBannerJob(null);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#1D4ED8] px-3 text-xs font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Now
            </button>
            {incomingBannerJob.kind === 'image' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    addJobToPassportSheet(incomingBannerJob.id);
                    setIncomingBannerJob(null);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#93C5FD] bg-white px-3 text-xs font-semibold text-[#1D4ED8] hover:bg-[#DBEAFE] whitespace-nowrap"
                >
                  <Grid2x2 className="h-3.5 w-3.5" />
                  4×6 Passport
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sendJobToIdCard(incomingBannerJob.id);
                    setIncomingBannerJob(null);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9] whitespace-nowrap"
                >
                  <IdCard className="h-3.5 w-3.5 text-[#1D4ED8]" />
                  ID Card
                </button>
              </>
            )}
            <button
              type="button"
              aria-label="Dismiss print prompt"
              onClick={() => setIncomingBannerJob(null)}
              className="flex h-8 w-8 items-center justify-center rounded-md text-[#475569] hover:bg-[#DBEAFE]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Left Rail: Desk QR + Live Queue (visible on Queue / Clean / Sheet tabs on desktop) */}
        {activeTab !== 'qr' && (
          <aside className="hidden w-[280px] shrink-0 flex-col border-r border-[#E2E6EC] bg-white lg:flex">
            {/* Compact Desk QR Panel */}
            <div className="border-b border-[#E2E6EC] p-4">
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab('qr')}
                  className="shrink-0 rounded-lg transition-transform hover:scale-[1.02]"
                  title="Open printable Counter QR poster"
                >
                  <QrCodeBox value={uploadUrl} size={76} />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-[#0F172A]">
                    Customer Scan QR
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-[#64748B] tabular-nums">
                    {settings.deskId}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('qr')}
                    className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#1D4ED8] hover:underline"
                  >
                    <QrCode className="h-3 w-3" />
                    Print QR Stand
                  </button>
                </div>
              </div>

              {/* Quick Auto-Print & Chime Toggles */}
              <div className="mt-3 space-y-2 border-t border-[#F1F5F9] pt-2.5 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      updateSettings({
                        ...settings,
                        autoPrintEnabled: !settings.autoPrintEnabled,
                      })
                    }
                    className={`rounded border px-2 py-0.5 font-semibold transition-colors whitespace-nowrap ${
                      settings.autoPrintEnabled
                        ? 'border-[#15803D] bg-[#F0FDF4] text-[#15803D]'
                        : 'border-[#CBD5E1] bg-[#F8FAFC] text-[#475569]'
                    }`}
                  >
                    {settings.autoPrintEnabled ? 'Auto Print: ON' : 'Auto Print: OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateSettings({ ...settings, soundEnabled: !settings.soundEnabled })
                    }
                    aria-label="Toggle notification chime"
                    className="text-[#475569] hover:text-[#0F172A]"
                    title={settings.soundEnabled ? 'Mute sound' : 'Unmute sound'}
                  >
                    {settings.soundEnabled ? (
                      <Volume2 className="h-3.5 w-3.5" />
                    ) : (
                      <VolumeX className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-[#334155] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.autoPrintPdf}
                      disabled={!settings.autoPrintEnabled}
                      onChange={(e) =>
                        updateSettings({ ...settings, autoPrintPdf: e.target.checked })
                      }
                      className="h-3.5 w-3.5 accent-[#1D4ED8]"
                    />
                    <span>PDF Auto</span>
                  </label>
                  <label className="flex items-center gap-1.5 text-[#334155] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.autoPrintImage}
                      disabled={!settings.autoPrintEnabled}
                      onChange={(e) =>
                        updateSettings({ ...settings, autoPrintImage: e.target.checked })
                      }
                      className="h-3.5 w-3.5 accent-[#1D4ED8]"
                    />
                    <span>Photo Auto</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Live Queue List */}
            <div className="flex items-center justify-between border-b border-[#E2E6EC] px-4 py-2.5">
              <span className="text-xs font-semibold text-[#0F172A] tabular-nums">
                Print Queue · {jobs.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => pcFileInputRef.current?.click()}
                  className="text-[11px] font-semibold text-[#1D4ED8] hover:underline"
                >
                  + Add
                </button>
                {jobs.length > 0 && (
                  <button
                    type="button"
                    onClick={clearQueue}
                    className="text-[11px] font-medium text-[#64748B] hover:text-[#DC2626]"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {jobs.length === 0 ? (
                <div className="p-5 text-center text-xs text-[#64748B] leading-relaxed">
                  Waiting for customer uploads via QR scan.
                </div>
              ) : (
                <ul className="divide-y divide-[#F1F5F9]">
                  {jobs.map((job) => {
                    const selected = activeJob?.id === job.id;
                    return (
                      <li key={job.id}>
                        <div
                          onClick={() => {
                            setSelectedJobId(job.id);
                            if (activeTab === 'queue') {
                              setActiveTab('clean');
                            }
                          }}
                          className={`group flex cursor-pointer items-center gap-2.5 px-3 py-2.5 transition-colors ${
                            selected ? 'bg-[#EFF6FF]/80' : 'hover:bg-[#F8FAFC]'
                          }`}
                        >
                          {job.kind === 'image' ? (
                            <img
                              src={job.url}
                              alt={job.fileName}
                              className="h-10 w-10 rounded border border-[#E2E6EC] object-cover shrink-0 bg-slate-100"
                            />
                          ) : (
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626]">
                              <FileText className="h-4 w-4" />
                            </div>
                          )}

                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium text-[#0F172A]">
                              {job.fileName}
                            </p>
                            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#64748B] tabular-nums">
                              <span>{job.status === 'printed' ? 'Printed' : 'Pending'}</span>
                              <span aria-hidden="true">·</span>
                              <span>{job.copies}×</span>
                              <span aria-hidden="true">·</span>
                              <span>{formatTimeAgo(job.createdAt)}</span>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteJob(job.id);
                            }}
                            aria-label={`Delete ${job.fileName}`}
                            className="hidden h-7 w-7 items-center justify-center rounded text-[#64748B] hover:bg-white hover:text-[#DC2626] group-hover:flex"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>
        )}

        {/* Main Active Content Stage */}
        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          {activeTab === 'qr' && (
            <CounterQrView
              settings={settings}
              uploadUrl={uploadUrl}
              onUpdateSettings={updateSettings}
              onOpenUploadDemo={() => {
                setIsUploadMode(true);
              }}
            />
          )}

          {activeTab === 'sheet' && (
            <PhotoSheetStudio
              imageJobs={imageJobs}
              layoutId={sheetLayoutId}
              slots={sheetSlots}
              adjustmentsByJob={adjustmentsByJob}
              showHindi={settings.showHindiLabels}
              onChangeLayout={setSheetLayoutId}
              onChangeSlots={setSheetSlots}
              onMarkPrinted={(ids) => ids.forEach((id) => markJobStatus(id, 'printed'))}
              onUploadLocalImage={uploadLocalFile}
            />
          )}

          {activeTab === 'idcard' && (
            <IdCardStudio
              imageJobs={imageJobs}
              frontJobId={idCardFrontId}
              backJobId={idCardBackId}
              showHindi={settings.showHindiLabels}
              onSelectFront={setIdCardFrontId}
              onSelectBack={setIdCardBackId}
              onUploadFileForSide={uploadFileForIdCardSide}
              onMarkPrinted={(ids) => ids.forEach((id) => markJobStatus(id, 'printed'))}
            />
          )}

          {activeTab === 'clean' && activeJob && activeJob.kind === 'image' && (
            <PhotoCleanStudio
              job={activeJob}
              adjustments={
                adjustmentsByJob[activeJob.id] ??
                buildInitialAdjustments(activeJob.preset || settings.defaultImagePreset)
              }
              showHindi={settings.showHindiLabels}
              onChangeAdjustments={(next) =>
                setAdjustmentsByJob((prev) => ({ ...prev, [activeJob.id]: next }))
              }
              onPrintComplete={(id) => markJobStatus(id, 'printed')}
              onAddToSheet={addJobToPassportSheet}
              onSendToIdCard={sendJobToIdCard}
              onUpdatePreset={(id, preset) => updateJobField(id, { preset })}
            />
          )}

          {activeTab === 'clean' && activeJob && activeJob.kind === 'pdf' && (
            <PdfViewerPanel
              job={activeJob}
              autoPrintPdf={settings.autoPrintPdf}
              onUpdateCopies={(id, copies) => updateJobField(id, { copies })}
              onMarkPrinted={(id) => markJobStatus(id, 'printed')}
            />
          )}

          {activeTab === 'clean' && !activeJob && (
            <div className="flex h-full flex-col items-center justify-center p-8 text-center">
              <ImageIcon className="h-10 w-10 text-[#94A3B8]" />
              <h2 className="mt-3 font-display text-lg font-semibold text-[#0F172A]">
                No File Selected
              </h2>
              <p className="mt-1 max-w-sm text-sm text-[#64748B]">
                Scan the counter QR code from a phone or add a photo/PDF from this computer to clean and print it automatically.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => pcFileInputRef.current?.click()}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white hover:bg-[#1E40AF]"
                >
                  <Upload className="h-4 w-4" />
                  Select File from PC
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('qr')}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-4 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
                >
                  <QrCode className="h-4 w-4" />
                  Show Counter QR
                </button>
              </div>
            </div>
          )}

          {activeTab === 'queue' && (
            <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:py-8">
              {/* Hero Welcome Split with Live Counter QR */}
              <div className="grid grid-cols-1 gap-6 rounded-xl border border-[#E2E6EC] bg-white p-5 sm:p-7 md:grid-cols-12 items-center">
                <div className="md:col-span-7">
                  <div className="text-xs font-semibold text-[#1D4ED8]">
                    {settings.shopName}
                  </div>
                  <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl [text-wrap:balance]">
                    Scan QR, auto-clean photos, and print 4×6 sheets or PDFs instantly
                  </h1>
                  <p className="mt-2 text-sm text-[#475569] leading-relaxed">
                    Customers scan this code on their phone to send Aadhaar cards, documents, PDFs, or passport photos directly to your PC.
                  </p>
                  <div className="mt-5 flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={() => setIsUploadMode(true)}
                      className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap"
                    >
                      <Upload className="h-4 w-4" />
                      Test Phone Upload
                    </button>
                    <button
                      type="button"
                      onClick={() => pcFileInputRef.current?.click()}
                      className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-4 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] whitespace-nowrap"
                    >
                      <ImageIcon className="h-4 w-4" />
                      Add from PC
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('idcard')}
                      className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-4 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] whitespace-nowrap"
                    >
                      <IdCard className="h-4 w-4 text-[#1D4ED8]" />
                      ID Card Print
                    </button>
                  </div>
                </div>

                <div className="flex flex-col items-center justify-center md:col-span-5 md:border-l md:border-[#E2E6EC] md:pl-6">
                  <QrCodeBox value={uploadUrl} size={172} />
                  <div className="mt-2.5 text-center">
                    <div className="font-mono text-xs font-semibold text-[#0F172A] tabular-nums">
                      Desk {settings.deskId}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#64748B]">
                      {streamReady ? `Live · ${connectedCount} device${connectedCount === 1 ? '' : 's'} open` : 'Connecting live queue...'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Prominent Auto-Print Control Strip */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2E6EC] bg-white px-5 py-3.5">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      updateSettings({
                        ...settings,
                        autoPrintEnabled: !settings.autoPrintEnabled,
                      })
                    }
                    className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      settings.autoPrintEnabled
                        ? 'border-[#15803D] bg-[#F0FDF4] text-[#15803D]'
                        : 'border-[#CBD5E1] bg-[#F8FAFC] text-[#475569]'
                    }`}
                  >
                    <Printer className="h-3.5 w-3.5" />
                    {settings.autoPrintEnabled ? 'Auto Print: ON' : 'Auto Print: OFF'}
                  </button>

                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#334155] cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={settings.autoPrintPdf}
                      disabled={!settings.autoPrintEnabled}
                      onChange={(e) =>
                        updateSettings({ ...settings, autoPrintPdf: e.target.checked })
                      }
                      className="h-4 w-4 accent-[#1D4ED8]"
                    />
                    <span>PDF Auto-Print</span>
                  </label>

                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#334155] cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={settings.autoPrintImage}
                      disabled={!settings.autoPrintEnabled}
                      onChange={(e) =>
                        updateSettings({ ...settings, autoPrintImage: e.target.checked })
                      }
                      className="h-4 w-4 accent-[#1D4ED8]"
                    />
                    <span>Photo Auto-Print</span>
                  </label>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <span className="text-[#64748B]">Paper:</span>
                  <div className="flex items-center gap-1 rounded-md bg-[#F1F5F9] p-0.5">
                    {(['a4', '4x6'] as const).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => updateSettings({ ...settings, defaultImagePaper: p })}
                        className={`h-7 rounded px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                          settings.defaultImagePaper === p
                            ? 'bg-white text-[#1D4ED8] shadow-sm'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {p === 'a4' ? 'A4' : '4×6"'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Filter Toolbar & Live Print Jobs Table */}
              <div className="mt-6">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1 rounded-lg bg-[#E2E8F0]/70 p-1">
                    {(
                      [
                        { id: 'all', label: `All (${jobs.length})` },
                        { id: 'pending', label: `Pending (${pendingCount})` },
                        { id: 'printed', label: `Printed (${jobs.length - pendingCount})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setStatusFilter(f.id)}
                        className={`h-8 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                          statusFilter === f.id
                            ? 'bg-white text-[#0F172A] shadow-sm'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  {jobs.length > 0 && (
                    <button
                      type="button"
                      onClick={clearQueue}
                      className="text-xs font-medium text-[#64748B] hover:text-[#DC2626]"
                    >
                      Clear Queue
                    </button>
                  )}
                </div>

                <div className="overflow-hidden rounded-xl border border-[#E2E6EC] bg-white">
                  {filteredJobs.length === 0 ? (
                    <div className="p-10 text-center">
                      <Printer className="mx-auto h-8 w-8 text-[#94A3B8]" />
                      <h3 className="mt-3 font-display text-sm font-semibold text-[#0F172A]">
                        {jobs.length === 0
                          ? 'No files in the print queue yet'
                          : 'No matching jobs for this filter'}
                      </h3>
                      <p className="mt-1 text-xs text-[#64748B]">
                        {jobs.length === 0
                          ? 'Ask a customer to scan the QR code, or add a photo or PDF from this computer.'
                          : 'Switch back to All to view every uploaded file.'}
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#E2E6EC] bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                          <tr>
                            <th className="px-4 py-2.5">File</th>
                            <th className="px-3 py-2.5">Customer</th>
                            <th className="px-3 py-2.5">Type &amp; Size</th>
                            <th className="px-3 py-2.5">Copies</th>
                            <th className="px-3 py-2.5">Status</th>
                            <th className="px-4 py-2.5 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F1F5F9]">
                          {filteredJobs.map((job) => (
                            <tr
                              key={job.id}
                              className="transition-colors hover:bg-[#F8FAFC]"
                            >
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-2.5">
                                  {job.kind === 'image' ? (
                                    <img
                                      src={job.url}
                                      alt={job.fileName}
                                      className="h-9 w-9 rounded border border-[#E2E6EC] object-cover shrink-0 bg-slate-100"
                                    />
                                  ) : (
                                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626]">
                                      <FileText className="h-4 w-4" />
                                    </div>
                                  )}
                                  <div className="min-w-0 max-w-[220px]">
                                    <div className="truncate font-medium text-[#0F172A]">
                                      {job.fileName}
                                    </div>
                                    <div className="text-[11px] text-[#64748B] tabular-nums">
                                      {formatTimeAgo(job.createdAt)}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="px-3 py-3 text-[#334155]">
                                {job.customerName || 'Walk-in'}
                              </td>
                              <td className="px-3 py-3 text-[#475569] tabular-nums whitespace-nowrap">
                                {job.kind === 'pdf' ? 'PDF' : job.preset} · {formatBytes(job.sizeBytes)}
                              </td>
                              <td className="px-3 py-3 font-mono font-semibold text-[#0F172A] tabular-nums">
                                {job.copies}×
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap">
                                <span
                                  className={`font-medium ${
                                    job.status === 'printed'
                                      ? 'text-[#15803D]'
                                      : 'text-[#B45309]'
                                  }`}
                                >
                                  {job.status === 'printed' ? 'Printed' : 'Pending'}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-right">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleQuickPrintJob(job)}
                                    className="inline-flex h-8 items-center gap-1 rounded-md bg-[#1D4ED8] px-2.5 text-[11px] font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap"
                                  >
                                    <Printer className="h-3 w-3" />
                                    Print
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedJobId(job.id);
                                      setActiveTab('clean');
                                    }}
                                    className="inline-flex h-8 items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 text-[11px] font-medium text-[#334155] hover:bg-[#F8FAFC] whitespace-nowrap"
                                  >
                                    <SlidersHorizontal className="h-3 w-3" />
                                    {job.kind === 'pdf' ? 'View' : 'Clean'}
                                  </button>
                                  {job.kind === 'image' && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => addJobToPassportSheet(job.id)}
                                        className="inline-flex h-8 items-center gap-1 rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 text-[11px] font-medium text-[#1D4ED8] hover:bg-[#DBEAFE] whitespace-nowrap"
                                      >
                                        <Grid2x2 className="h-3 w-3" />
                                        4×6
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => sendJobToIdCard(job.id)}
                                        className="inline-flex h-8 items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 text-[11px] font-medium text-[#0F172A] hover:bg-[#F8FAFC] whitespace-nowrap"
                                      >
                                        <IdCard className="h-3 w-3 text-[#1D4ED8]" />
                                        ID
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => deleteJob(job.id)}
                                    aria-label={`Remove ${job.fileName}`}
                                    className="flex h-8 w-8 items-center justify-center rounded-md text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#DC2626]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              {/* Mohit Computers — CSC & MP Online Services Gallery */}
              <section className="mt-8">
                <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg font-bold tracking-tight text-[#0F172A]">
                      {settings.shopName} · CSC &amp; MP Online Services
                    </h2>
                    <p className="mt-0.5 text-xs text-[#64748B]">
                      Quick digital print, form services, passport photos, and double-sided ID card lamination.
                    </p>
                  </div>
                </div>

                {/* Featured wide counter banner */}
                <div className="relative mb-4 overflow-hidden rounded-xl border border-[#E2E6EC] bg-[#0F172A]">
                  <img
                    src="/src/assets/images/mohit_hero_counter_1798294423491.jpg"
                    alt="Mohit Computers CSC and MP Online Service Counter"
                    referrerPolicy="no-referrer"
                    className="h-52 w-full object-cover sm:h-60"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0F172A]/85 via-[#0F172A]/30 to-transparent" />
                  <div className="absolute bottom-0 left-0 right-0 flex flex-wrap items-end justify-between gap-3 p-5">
                    <div>
                      <div className="font-display text-lg font-bold text-white sm:text-xl">
                        {settings.shopName}
                      </div>
                      <p className="mt-0.5 text-xs text-white/90 sm:text-sm">
                        CSC Center · MP Online Kiosk · Samagra, Aadhaar, PAN, Voter ID &amp; Instant Color Print
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('qr')}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white px-4 text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9] whitespace-nowrap"
                    >
                      <QrCode className="h-3.5 w-3.5 text-[#1D4ED8]" />
                      Counter QR Poster
                    </button>
                  </div>
                </div>

                {/* 3 Service Photo Cards */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <button
                    type="button"
                    onClick={() => setIsUploadMode(true)}
                    className="group overflow-hidden rounded-xl border border-[#E2E6EC] bg-white text-left transition-colors hover:border-[#93C5FD]"
                  >
                    <div className="aspect-[4/3] overflow-hidden bg-slate-100">
                      <img
                        src="/src/assets/images/mohit_qr_scan_1798294425523.jpg"
                        alt="Customer scanning QR code to upload files at Mohit Computers"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    </div>
                    <div className="p-4">
                      <div className="font-display text-sm font-semibold text-[#0F172A]">
                        QR Scan &amp; Auto Print
                      </div>
                      <p className="mt-1 text-xs text-[#64748B] leading-relaxed">
                        Customer uploads PDF or photo from phone — auto-cleaned and ready to print in seconds.
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('sheet')}
                    className="group overflow-hidden rounded-xl border border-[#E2E6EC] bg-white text-left transition-colors hover:border-[#93C5FD]"
                  >
                    <div className="aspect-[4/3] overflow-hidden bg-slate-100">
                      <img
                        src="/src/assets/images/mohit_passport_photo_1798294424036.jpg"
                        alt="4x6 passport size photo sheet printing at Mohit Computers"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    </div>
                    <div className="p-4">
                      <div className="font-display text-sm font-semibold text-[#0F172A]">
                        4×6 Passport Photo Sheet
                      </div>
                      <p className="mt-1 text-xs text-[#64748B] leading-relaxed">
                        Print 8, 6, or 4 passport photos or 12 stamp photos — mix multiple customers on one sheet.
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('idcard')}
                    className="group overflow-hidden rounded-xl border border-[#E2E6EC] bg-white text-left transition-colors hover:border-[#93C5FD]"
                  >
                    <div className="aspect-[4/3] overflow-hidden bg-slate-100">
                      <img
                        src="/src/assets/images/mohit_id_lamination_1798294424429.jpg"
                        alt="Double-sided Aadhaar and Voter ID card printing and lamination"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    </div>
                    <div className="p-4">
                      <div className="font-display text-sm font-semibold text-[#0F172A]">
                        Aadhaar &amp; Voter ID Print
                      </div>
                      <p className="mt-1 text-xs text-[#64748B] leading-relaxed">
                        Crop Front &amp; Back, auto-clear background, and print both sides on 1 A4 or 4×6 page.
                      </p>
                    </div>
                  </button>
                </div>
              </section>

              <footer className="mt-8 border-t border-[#E2E6EC] pt-4 text-center text-xs text-[#64748B]">
                {settings.shopName} · CSC &amp; MP Online Center
              </footer>
            </div>
          )}
        </main>
      </div>

      {/* Transient notification toast */}
      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-lg border border-[#CBD5E1] bg-[#0F172A] px-4 py-2.5 text-xs font-medium text-white shadow-lg"
        >
          <CheckCircle2 className="h-4 w-4 text-[#4ADE80]" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
