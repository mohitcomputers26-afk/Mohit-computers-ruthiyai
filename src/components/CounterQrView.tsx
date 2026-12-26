import { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Printer,
  RefreshCw,
} from 'lucide-react';
import { ENHANCE_PRESETS, type DeskSettings, type EnhancePreset } from '../types';
import { generateDeskCode } from '../utils/helpers';
import { printCounterPoster } from '../utils/printEngine';
import { QrCodeBox } from './QrCodeBox';

interface CounterQrViewProps {
  settings: DeskSettings;
  uploadUrl: string;
  onUpdateSettings: (next: DeskSettings) => void;
  onOpenUploadDemo: () => void;
}

export function CounterQrView({
  settings,
  uploadUrl,
  onUpdateSettings,
  onOpenUploadDemo,
}: CounterQrViewProps) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(uploadUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  const handlePrintPoster = async () => {
    if (!qrDataUrl) return;
    await printCounterPoster(qrDataUrl, uploadUrl, settings);
  };

  const handleRotateDeskCode = () => {
    onUpdateSettings({
      ...settings,
      deskId: generateDeskCode(),
    });
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:py-8">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Printable Counter Poster Preview Card */}
        <div className="overflow-hidden rounded-xl border border-[#E2E6EC] bg-white text-center lg:col-span-6">
          <div className="relative h-36 w-full bg-[#0F172A]">
            <img
              src="/src/assets/images/mohit_hero_counter_1798294423491.jpg"
              alt="Mohit Computers CSC and MP Online Counter"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0F172A]/75 via-[#0F172A]/20 to-transparent" />
            <div className="absolute bottom-2.5 left-4 right-4 text-xs font-semibold text-white">
              Scan &amp; Print · Instant Counter Upload
            </div>
          </div>
          <div className="p-6 sm:p-8">
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
            {settings.shopName}
          </h2>
          <p className="mt-1 text-sm text-[#64748B]">{settings.shopSubtitle}</p>

          <div className="my-6 inline-block rounded-xl border border-[#CBD5E1] bg-white p-4">
            <QrCodeBox value={uploadUrl} size={236} onDataUrl={setQrDataUrl} />
          </div>

          <div className="font-display text-lg font-bold text-[#0F172A]">
            फ़ोटो या PDF प्रिंट के लिए QR स्कैन करें
          </div>
          <p className="mt-1 text-xs text-[#64748B]">
            Desk Code:{' '}
            <span className="font-mono font-semibold text-[#0F172A]">
              {settings.deskId}
            </span>
          </p>

          <div className="mt-5 rounded-lg border border-[#E2E6EC] bg-[#F8FAFC] px-3 py-2 text-left font-mono text-[11px] text-[#334155] break-all">
            {uploadUrl}
          </div>

          <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={handlePrintPoster}
              disabled={!qrDataUrl}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:bg-[#94A3B8]"
            >
              <Printer className="h-4 w-4" />
              Print Counter Poster
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-4 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              {copied ? <Check className="h-4 w-4 text-[#15803D]" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Link Copied' : 'Copy Upload Link'}
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenUploadDemo}
            className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#1D4ED8] hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Open Customer Upload Screen Here
          </button>
          </div>
        </div>

        {/* Shop & Automation Settings */}
        <div className="space-y-5 lg:col-span-6">
          <div className="rounded-xl border border-[#E2E6EC] bg-white p-5 sm:p-6 space-y-4">
            <div>
              <h3 className="font-display text-base font-bold text-[#0F172A]">
                Shop &amp; Desk Settings
              </h3>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Displayed on your customer upload page and printable QR stand.
              </p>
            </div>

            <div>
              <label
                htmlFor="shop-name"
                className="mb-1 block text-xs font-semibold text-[#334155]"
              >
                CSC Center / Shop Name
              </label>
              <input
                id="shop-name"
                type="text"
                maxLength={70}
                value={settings.shopName}
                onChange={(e) => onUpdateSettings({ ...settings, shopName: e.target.value })}
                className="h-10 w-full rounded-lg border border-[#CBD5E1] px-3 text-sm text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="shop-sub"
                className="mb-1 block text-xs font-semibold text-[#334155]"
              >
                Services Subtitle
              </label>
              <input
                id="shop-sub"
                type="text"
                maxLength={90}
                value={settings.shopSubtitle}
                onChange={(e) => onUpdateSettings({ ...settings, shopSubtitle: e.target.value })}
                className="h-10 w-full rounded-lg border border-[#CBD5E1] px-3 text-sm text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="custom-url"
                className="mb-1 block text-xs font-semibold text-[#334155]"
              >
                Custom Base URL (Optional — for LAN IP or domain)
              </label>
              <input
                id="custom-url"
                type="url"
                value={settings.customBaseUrl}
                onChange={(e) => onUpdateSettings({ ...settings, customBaseUrl: e.target.value })}
                placeholder="Leave blank to use current app URL"
                className="h-10 w-full rounded-lg border border-[#CBD5E1] px-3 font-mono text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <div>
                <div className="text-xs font-semibold text-[#334155]">Desk Code</div>
                <div className="font-mono text-sm font-semibold text-[#0F172A]">
                  {settings.deskId}
                </div>
              </div>
              <button
                type="button"
                onClick={handleRotateDeskCode}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#334155] hover:bg-[#F8FAFC]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                New Desk Code
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-[#E2E6EC] bg-white p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-bold text-[#0F172A]">
                  Auto-Print &amp; Cleanup Settings
                </h3>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  Control automatic printing when files arrive via QR scan.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    autoPrintEnabled: !settings.autoPrintEnabled,
                  })
                }
                className={`h-9 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  settings.autoPrintEnabled
                    ? 'border-[#15803D] bg-[#F0FDF4] text-[#15803D]'
                    : 'border-[#CBD5E1] bg-[#F8FAFC] text-[#475569]'
                }`}
              >
                {settings.autoPrintEnabled ? 'Auto Print: ON' : 'Auto Print: OFF'}
              </button>
            </div>

            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-[#0F172A]">
                  Auto-Print Incoming PDFs
                </div>
                <div className="mt-0.5 text-xs text-[#64748B]">
                  Automatically open the print dialog as soon as a PDF arrives from QR scan.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoPrintPdf}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, autoPrintPdf: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
              />
            </label>

            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-[#0F172A]">
                  Auto-Print Incoming Photos
                </div>
                <div className="mt-0.5 text-xs text-[#64748B]">
                  Immediately auto-clean and open the print dialog when a customer sends a photo.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoPrintImage}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, autoPrintImage: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="default-preset"
                  className="mb-1.5 block text-xs font-semibold text-[#334155]"
                >
                  Default Cleanup Mode
                </label>
                <select
                  id="default-preset"
                  value={settings.defaultImagePreset}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      defaultImagePreset: e.target.value as EnhancePreset,
                    })
                  }
                  className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                >
                  {ENHANCE_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label} — {p.hindiLabel}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="default-paper"
                  className="mb-1.5 block text-xs font-semibold text-[#334155]"
                >
                  Default Auto-Print Paper
                </label>
                <select
                  id="default-paper"
                  value={settings.defaultImagePaper}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      defaultImagePaper: e.target.value === '4x6' ? '4x6' : 'a4',
                    })
                  }
                  className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                >
                  <option value="a4">A4 Document Paper</option>
                  <option value="4x6">4×6" Photo Paper</option>
                </select>
              </div>
            </div>

            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-[#0F172A]">
                  Arrival Sound Chime
                </div>
                <div className="mt-0.5 text-xs text-[#64748B]">
                  Play a short chime when a customer uploads a file.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.soundEnabled}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, soundEnabled: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
              />
            </label>

            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-[#0F172A]">
                  Hindi + English Labels
                </div>
                <div className="mt-0.5 text-xs text-[#64748B]">
                  Show bilingual helper text across print tools.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.showHindiLabels}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, showHindiLabels: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
              />
            </label>
          </div>

          <div className="rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] p-4 text-xs text-[#475569] leading-relaxed">
            <div className="font-semibold text-[#0F172A]">
              Silent 1-Click Auto-Print Setup (Windows PC)
            </div>
            <p className="mt-1">
              Close Chrome and launch it using this command to print straight to your default printer without clicking the print dialog:
            </p>
            <div className="mt-2 flex items-center gap-2">
              <code className="flex-1 overflow-x-auto rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 font-mono text-[11px] text-[#0F172A]">
                chrome.exe --kiosk-printing
              </code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText('chrome.exe --kiosk-printing').catch(() => {});
                }}
                className="h-8 shrink-0 rounded border border-[#CBD5E1] bg-white px-2.5 text-[11px] font-semibold text-[#0F172A] hover:bg-[#F1F5F9]"
              >
                Copy
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
