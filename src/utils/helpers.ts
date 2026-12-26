import type { DeskSettings } from '../types';

const SETTINGS_STORAGE_KEY = 'printdesk_csc_settings_v1';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatTimeAgo(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  return `${hr}h ago`;
}

export function generateDeskCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  const buf = new Uint8Array(4);
  crypto.getRandomValues(buf);
  for (let i = 0; i < 4; i++) {
    suffix += chars[buf[i] % chars.length];
  }
  return `CSC-${suffix}`;
}

export function getDefaultSettings(): DeskSettings {
  return {
    shopName: 'Mohit Computers',
    shopSubtitle: 'CSC & MP Online Center · Instant Print & Photo Studio',
    deskId: generateDeskCode(),
    customBaseUrl: '',
    autoPrintEnabled: true,
    autoPrintPdf: true,
    autoPrintImage: true,
    defaultImagePreset: 'auto',
    defaultImagePaper: 'a4',
    soundEnabled: true,
    showHindiLabels: true,
  };
}

export function loadDeskSettings(): DeskSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      const fresh = getDefaultSettings();
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(fresh));
      return fresh;
    }
    const parsed = JSON.parse(raw) as Partial<DeskSettings>;
    const fallback = getDefaultSettings();
    return {
      shopName: typeof parsed.shopName === 'string' && parsed.shopName.trim() ? parsed.shopName : fallback.shopName,
      shopSubtitle: typeof parsed.shopSubtitle === 'string' ? parsed.shopSubtitle : fallback.shopSubtitle,
      deskId:
        typeof parsed.deskId === 'string' && /^[A-Za-z0-9_-]{3,32}$/.test(parsed.deskId)
          ? parsed.deskId
          : fallback.deskId,
      customBaseUrl: typeof parsed.customBaseUrl === 'string' ? parsed.customBaseUrl : '',
      autoPrintEnabled: typeof parsed.autoPrintEnabled === 'boolean' ? parsed.autoPrintEnabled : true,
      autoPrintPdf: typeof parsed.autoPrintPdf === 'boolean' ? parsed.autoPrintPdf : true,
      autoPrintImage: typeof parsed.autoPrintImage === 'boolean' ? parsed.autoPrintImage : false,
      defaultImagePreset: parsed.defaultImagePreset ?? 'auto',
      defaultImagePaper: parsed.defaultImagePaper === '4x6' ? '4x6' : 'a4',
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
      showHindiLabels: typeof parsed.showHindiLabels === 'boolean' ? parsed.showHindiLabels : true,
    };
  } catch {
    return getDefaultSettings();
  }
}

export function saveDeskSettings(settings: DeskSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Play a gentle two-tone chime using Web Audio API when a customer uploads a file.
 */
export function playArrivalChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, start: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.14, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    };

    playTone(660, now, 0.16);
    playTone(880, now + 0.12, 0.22);
    setTimeout(() => ctx.close().catch(() => {}), 600);
  } catch {
    // Autoplay blocked before user gesture
  }
}
