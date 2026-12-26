import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const UPLOAD_DIR = path.resolve(os.tmpdir(), 'printdesk-csc-uploads');
const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB
const MAX_JOBS_PER_DESK = 60;
const JOB_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

type FileKind = 'image' | 'pdf';
type EnhancePreset = 'auto' | 'document' | 'passport' | 'bw' | 'original';
type PrintPaperMode = 'a4' | '4x6-passport' | '4x6-full' | 'id-card';
type JobStatus = 'pending' | 'printed';

interface StoredJob {
  id: string;
  deskId: string;
  fileName: string;
  storedName: string;
  mimeType: string;
  kind: FileKind;
  sizeBytes: number;
  url: string;
  customerName: string;
  note: string;
  copies: number;
  paperMode: PrintPaperMode;
  preset: EnhancePreset;
  status: JobStatus;
  createdAt: number;
  printedAt?: number;
}

type PublicJob = Omit<StoredJob, 'storedName'>;

const ALLOWED_MIME_TO_EXT: Record<string, { ext: string; kind: FileKind }> = {
  'image/jpeg': { ext: '.jpg', kind: 'image' },
  'image/jpg': { ext: '.jpg', kind: 'image' },
  'image/png': { ext: '.png', kind: 'image' },
  'image/webp': { ext: '.webp', kind: 'image' },
  'application/pdf': { ext: '.pdf', kind: 'pdf' },
};

const VALID_PRESETS = new Set<EnhancePreset>(['auto', 'document', 'passport', 'bw', 'original']);
const VALID_PAPER_MODES = new Set<PrintPaperMode>(['a4', '4x6-passport', '4x6-full', 'id-card']);
const DESK_ID_RE = /^[A-Za-z0-9_-]{3,32}$/;
const JOB_ID_RE = /^[a-f0-9-]{36}$/;

const jobsByDesk = new Map<string, StoredJob[]>();
const jobsById = new Map<string, StoredJob>();
const sseClientsByDesk = new Map<string, Set<Response>>();

function toPublicJob(job: StoredJob): PublicJob {
  const { storedName: _omit, ...pub } = job;
  return pub;
}

function safeDecodeHeader(val: string | string[] | undefined, maxLen: number): string {
  const raw = Array.isArray(val) ? val[0] : val;
  if (!raw) return '';
  try {
    return decodeURIComponent(raw).replace(/[\r\n\t\0]/g, ' ').trim().slice(0, maxLen);
  } catch {
    return raw.replace(/[\r\n\t\0]/g, ' ').trim().slice(0, maxLen);
  }
}

function sanitizeDisplayFileName(name: string, fallbackExt: string): string {
  const cleaned = path.basename(name).replace(/[\x00-\x1f<>:"/\\|?*]/g, '_').trim();
  if (!cleaned) return `file${fallbackExt}`;
  return cleaned.slice(0, 120);
}

function sanitizeAsciiDownloadName(name: string): string {
  const ascii = name.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_').trim();
  return ascii || 'document';
}

function matchesMagicBytes(buf: Buffer, mimeType: string): boolean {
  if (buf.length < 12) return false;
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mimeType === 'application/pdf') {
    return buf.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  return false;
}

function resolveSafeUploadPath(storedName: string): string | null {
  if (!/^[a-f0-9-]{36}\.(jpg|png|webp|pdf)$/.test(storedName)) {
    return null;
  }
  const resolved = path.resolve(UPLOAD_DIR, storedName);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

function unlinkSafe(storedName: string): void {
  const filePath = resolveSafeUploadPath(storedName);
  if (!filePath) return;
  fs.unlink(filePath, () => {
    // Ignore ENOENT on cleanup
  });
}

function emitDeskEvent(deskId: string, event: string, data: unknown): void {
  const clients = sseClientsByDesk.get(deskId);
  if (!clients || clients.size === 0) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) {
    try {
      res.write(payload);
    } catch {
      clients.delete(res);
    }
  }
}

function getDeskJobs(deskId: string): StoredJob[] {
  let list = jobsByDesk.get(deskId);
  if (!list) {
    list = [];
    jobsByDesk.set(deskId, list);
  }
  return list;
}

function removeJob(deskId: string, jobId: string): boolean {
  const list = jobsByDesk.get(deskId);
  if (!list) return false;
  const idx = list.findIndex((j) => j.id === jobId);
  if (idx === -1) return false;
  const [removed] = list.splice(idx, 1);
  jobsById.delete(removed.id);
  unlinkSafe(removed.storedName);
  emitDeskEvent(deskId, 'job:deleted', { id: removed.id });
  return true;
}

function cleanupExpiredJobs(): void {
  const cutoff = Date.now() - JOB_TTL_MS;
  for (const [deskId, list] of jobsByDesk.entries()) {
    const expired = list.filter((j) => j.createdAt < cutoff);
    for (const job of expired) {
      removeJob(deskId, job.id);
    }
    if (list.length === 0 && !sseClientsByDesk.has(deskId)) {
      jobsByDesk.delete(deskId);
    }
  }
}

setInterval(cleanupExpiredJobs, 15 * 60 * 1000).unref();

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers for non-framed API safety
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/config', (_req, res) => {
    res.json({
      appUrl: process.env.APP_URL || '',
      maxFileBytes: MAX_FILE_BYTES,
      maxJobsPerDesk: MAX_JOBS_PER_DESK,
    });
  });

  // Real-time Server-Sent Events stream for a desk
  app.get('/api/events', (req, res) => {
    const deskId = typeof req.query.desk === 'string' ? req.query.desk.trim() : '';
    if (!DESK_ID_RE.test(deskId)) {
      res.status(400).json({ error: 'Invalid desk code.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let clients = sseClientsByDesk.get(deskId);
    if (!clients) {
      clients = new Set();
      sseClientsByDesk.set(deskId, clients);
    }
    clients.add(res);

    const deskJobs = getDeskJobs(deskId).map(toPublicJob);
    res.write(
      `event: desk:init\ndata: ${JSON.stringify({
        deskId,
        jobs: deskJobs,
        connectedCount: clients.size,
      })}\n\n`,
    );

    emitDeskEvent(deskId, 'presence', { connectedCount: clients.size });

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      const set = sseClientsByDesk.get(deskId);
      if (set) {
        set.delete(res);
        emitDeskEvent(deskId, 'presence', { connectedCount: set.size });
        if (set.size === 0) {
          sseClientsByDesk.delete(deskId);
        }
      }
    });
  });

  // List jobs for a desk (fallback / manual refresh)
  app.get('/api/jobs/:deskId', (req, res) => {
    const { deskId } = req.params;
    if (!DESK_ID_RE.test(deskId)) {
      res.status(400).json({ error: 'Invalid desk code.' });
      return;
    }
    const deskJobs = getDeskJobs(deskId).map(toPublicJob);
    res.json({ deskId, jobs: deskJobs });
  });

  // Raw binary upload (zero base64 overhead, magic-byte verified)
  app.post(
    '/api/upload',
    express.raw({
      type: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf'],
      limit: MAX_FILE_BYTES,
    }),
    (req: Request, res: Response) => {
      const contentTypeHeader = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      const mimeMeta = ALLOWED_MIME_TO_EXT[contentTypeHeader];
      if (!mimeMeta) {
        res.status(415).json({ error: 'Only JPG, PNG, WebP images and PDF files are allowed.' });
        return;
      }

      const deskId = safeDecodeHeader(req.headers['x-desk-id'], 32);
      if (!DESK_ID_RE.test(deskId)) {
        res.status(400).json({ error: 'Invalid desk code.' });
        return;
      }

      const body = req.body;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        res.status(400).json({ error: 'Uploaded file is empty.' });
        return;
      }

      if (body.length > MAX_FILE_BYTES) {
        res.status(413).json({ error: 'File exceeds the 20 MB limit.' });
        return;
      }

      const normalizedMime = contentTypeHeader === 'image/jpg' ? 'image/jpeg' : contentTypeHeader;
      if (!matchesMagicBytes(body, normalizedMime)) {
        res.status(400).json({ error: 'File content does not match its declared type.' });
        return;
      }

      const rawFileName = safeDecodeHeader(req.headers['x-file-name'], 120);
      const fileName = sanitizeDisplayFileName(rawFileName, mimeMeta.ext);
      const customerName = safeDecodeHeader(req.headers['x-customer-name'], 60);
      const note = safeDecodeHeader(req.headers['x-note'], 180);

      const rawCopies = Number(safeDecodeHeader(req.headers['x-copies'], 4));
      const copies = Number.isFinite(rawCopies) ? Math.max(1, Math.min(20, Math.round(rawCopies))) : 1;

      const rawPreset = safeDecodeHeader(req.headers['x-preset'], 20) as EnhancePreset;
      const preset: EnhancePreset = VALID_PRESETS.has(rawPreset) ? rawPreset : 'auto';

      const rawPaper = safeDecodeHeader(req.headers['x-paper-mode'], 20) as PrintPaperMode;
      const paperMode: PrintPaperMode = VALID_PAPER_MODES.has(rawPaper)
        ? rawPaper
        : mimeMeta.kind === 'pdf'
          ? 'a4'
          : '4x6-passport';

      const id = crypto.randomUUID();
      const storedName = `${id}${mimeMeta.ext}`;
      const filePath = resolveSafeUploadPath(storedName);
      if (!filePath) {
        res.status(500).json({ error: 'Could not allocate safe file path.' });
        return;
      }

      try {
        fs.writeFileSync(filePath, body);
      } catch {
        res.status(500).json({ error: 'Failed to store uploaded file.' });
        return;
      }

      const job: StoredJob = {
        id,
        deskId,
        fileName,
        storedName,
        mimeType: normalizedMime,
        kind: mimeMeta.kind,
        sizeBytes: body.length,
        url: `/api/files/${id}`,
        customerName,
        note,
        copies,
        paperMode,
        preset,
        status: 'pending',
        createdAt: Date.now(),
      };

      const deskJobs = getDeskJobs(deskId);
      deskJobs.unshift(job);
      jobsById.set(id, job);

      // Trim oldest jobs above cap to keep server healthy
      while (deskJobs.length > MAX_JOBS_PER_DESK) {
        const oldest = deskJobs.pop();
        if (oldest) {
          jobsById.delete(oldest.id);
          unlinkSafe(oldest.storedName);
          emitDeskEvent(deskId, 'job:deleted', { id: oldest.id });
        }
      }

      const pub = toPublicJob(job);
      emitDeskEvent(deskId, 'job:created', { job: pub });
      res.status(201).json({ job: pub });
    },
  );

  // Serve stored file safely
  app.get('/api/files/:jobId', (req, res) => {
    const { jobId } = req.params;
    if (!JOB_ID_RE.test(jobId)) {
      res.status(400).json({ error: 'Invalid file id.' });
      return;
    }
    const job = jobsById.get(jobId);
    if (!job) {
      res.status(404).json({ error: 'File not found or expired.' });
      return;
    }
    const filePath = resolveSafeUploadPath(job.storedName);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'File not found on disk.' });
      return;
    }

    res.setHeader('Content-Type', job.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${sanitizeAsciiDownloadName(job.fileName)}"`,
    );
    res.sendFile(filePath);
  });

  // Update job metadata (copies, status, preset, paperMode)
  app.patch('/api/jobs/:deskId/:jobId', express.json({ limit: '16kb' }), (req, res) => {
    const { deskId, jobId } = req.params;
    if (!DESK_ID_RE.test(deskId) || !JOB_ID_RE.test(jobId)) {
      res.status(400).json({ error: 'Invalid request identifier.' });
      return;
    }
    const job = jobsById.get(jobId);
    if (!job || job.deskId !== deskId) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }

    const patch = req.body ?? {};
    if (typeof patch.copies === 'number' && Number.isFinite(patch.copies)) {
      job.copies = Math.max(1, Math.min(20, Math.round(patch.copies)));
    }
    if (patch.status === 'pending' || patch.status === 'printed') {
      job.status = patch.status;
      if (patch.status === 'printed') {
        job.printedAt = Date.now();
      }
    }
    if (typeof patch.preset === 'string' && VALID_PRESETS.has(patch.preset as EnhancePreset)) {
      job.preset = patch.preset as EnhancePreset;
    }
    if (
      typeof patch.paperMode === 'string' &&
      VALID_PAPER_MODES.has(patch.paperMode as PrintPaperMode)
    ) {
      job.paperMode = patch.paperMode as PrintPaperMode;
    }

    const pub = toPublicJob(job);
    emitDeskEvent(deskId, 'job:updated', { job: pub });
    res.json({ job: pub });
  });

  // Delete single job
  app.delete('/api/jobs/:deskId/:jobId', (req, res) => {
    const { deskId, jobId } = req.params;
    if (!DESK_ID_RE.test(deskId) || !JOB_ID_RE.test(jobId)) {
      res.status(400).json({ error: 'Invalid request identifier.' });
      return;
    }
    const removed = removeJob(deskId, jobId);
    if (!removed) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // Clear entire desk queue
  app.delete('/api/jobs/:deskId', (req, res) => {
    const { deskId } = req.params;
    if (!DESK_ID_RE.test(deskId)) {
      res.status(400).json({ error: 'Invalid desk code.' });
      return;
    }
    const list = jobsByDesk.get(deskId);
    if (list) {
      for (const job of list) {
        jobsById.delete(job.id);
        unlinkSafe(job.storedName);
      }
      jobsByDesk.set(deskId, []);
    }
    emitDeskEvent(deskId, 'queue:cleared', { deskId });
    res.json({ ok: true });
  });

  // Error handler for oversized uploads etc.
  app.use((err: Error & { type?: string; status?: number }, _req: Request, res: Response, next: express.NextFunction) => {
    if (err?.type === 'entity.too.large' || err?.status === 413) {
      res.status(413).json({ error: 'File exceeds the 20 MB limit.' });
      return;
    }
    next(err);
  });

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PrintDesk CSC server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
