export type FileKind = 'image' | 'pdf';

export type EnhancePreset = 'auto' | 'document' | 'passport' | 'bw' | 'original';

export type PrintPaperMode = 'a4' | '4x6-passport' | '4x6-full' | 'id-card';

export type JobStatus = 'pending' | 'printed';

export interface EnhanceAdjustments {
  preset: EnhancePreset;
  brightness: number; // -50 to 50
  contrast: number; // -50 to 50
  sharpness: number; // 0 to 100
  whiteness: number; // 0 to 100 (background brightening for docs/passport)
  rotation: number; // 0 | 90 | 180 | 270
  flipX: boolean;
  cropMode: 'none' | 'passport' | '4x6' | 'id-card';
}

export interface PrintJob {
  id: string;
  deskId: string;
  fileName: string;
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

export interface DeskSettings {
  shopName: string;
  shopSubtitle: string;
  deskId: string;
  customBaseUrl: string;
  autoPrintEnabled: boolean;
  autoPrintPdf: boolean;
  autoPrintImage: boolean;
  defaultImagePreset: EnhancePreset;
  defaultImagePaper: 'a4' | '4x6';
  soundEnabled: boolean;
  showHindiLabels: boolean;
}

export type IdCardTypeId = 'aadhaar-cr80' | 'voter-new' | 'voter-old' | 'aadhaar-large' | 'pan-cr80';

export type IdCardLayoutMode = 'side-by-side' | 'stacked';

export type IdCardPaper = 'a4' | '4x6';

export interface IdCardSpec {
  id: IdCardTypeId;
  label: string;
  hindiLabel: string;
  widthMm: number;
  heightMm: number;
  note: string;
}

export const ID_CARD_SPECS: IdCardSpec[] = [
  {
    id: 'aadhaar-cr80',
    label: 'Aadhaar Card (CR80)',
    hindiLabel: 'आधार कार्ड (85.6×54 mm)',
    widthMm: 85.6,
    heightMm: 54.0,
    note: 'Standard PVC / wallet size',
  },
  {
    id: 'voter-new',
    label: 'Voter ID New (e-EPIC)',
    hindiLabel: 'नया वोटर कार्ड (85.6×54 mm)',
    widthMm: 85.6,
    heightMm: 54.0,
    note: 'Standard card size',
  },
  {
    id: 'voter-old',
    label: 'Voter ID Old (Vertical)',
    hindiLabel: 'पुराना वोटर कार्ड (75×100 mm)',
    widthMm: 75.0,
    heightMm: 100.0,
    note: 'Classic laminated tall size',
  },
  {
    id: 'pan-cr80',
    label: 'PAN / Ayushman / DL',
    hindiLabel: 'पैन / आयुष्मान कार्ड',
    widthMm: 85.6,
    heightMm: 54.0,
    note: 'Standard ISO ID-1 size',
  },
  {
    id: 'aadhaar-large',
    label: 'Aadhaar Large Print',
    hindiLabel: 'बड़ा आधार कार्ड (95×60 mm)',
    widthMm: 95.0,
    heightMm: 60.0,
    note: 'Easy-read lamination size',
  },
];

export type SheetLayoutId =
  | 'passport-8'
  | 'passport-6'
  | 'passport-4'
  | 'stamp-12'
  | 'postcard-2'
  | 'full-1';

export interface SheetLayoutSpec {
  id: SheetLayoutId;
  label: string;
  hindiLabel: string;
  description: string;
  paper: '4x6' | '6x4';
  cols: number;
  rows: number;
  slotWidthMm: number;
  slotHeightMm: number;
  isPassport?: boolean;
}

export interface SheetSlotItem {
  slotIndex: number;
  jobId: string;
  caption?: string; // Optional exam name/date strip on passport photo
}

export const DEFAULT_ADJUSTMENTS: EnhanceAdjustments = {
  preset: 'auto',
  brightness: 0,
  contrast: 0,
  sharpness: 30,
  whiteness: 25,
  rotation: 0,
  flipX: false,
  cropMode: 'none',
};

export const SHEET_LAYOUTS: SheetLayoutSpec[] = [
  {
    id: 'passport-8',
    label: '8 Passport (6×4")',
    hindiLabel: '8 पासपोर्ट फोटो',
    description: '4×2 grid · 35×45 mm standard',
    paper: '6x4',
    cols: 4,
    rows: 2,
    slotWidthMm: 35,
    slotHeightMm: 45,
    isPassport: true,
  },
  {
    id: 'passport-6',
    label: '6 Passport (4×6")',
    hindiLabel: '6 पासपोर्ट फोटो',
    description: '2×3 grid · 35×45 mm extra margin',
    paper: '4x6',
    cols: 2,
    rows: 3,
    slotWidthMm: 35,
    slotHeightMm: 45,
    isPassport: true,
  },
  {
    id: 'passport-4',
    label: '4 Large / Visa (4×6")',
    hindiLabel: '4 बड़े फोटो',
    description: '2×2 grid · 42×54 mm Visa/ID',
    paper: '4x6',
    cols: 2,
    rows: 2,
    slotWidthMm: 42,
    slotHeightMm: 54,
    isPassport: true,
  },
  {
    id: 'stamp-12',
    label: '12 Stamp (4×6")',
    hindiLabel: '12 स्टाम्प फोटो',
    description: '3×4 grid · 25×32 mm mini stamp',
    paper: '4x6',
    cols: 3,
    rows: 4,
    slotWidthMm: 25,
    slotHeightMm: 32,
    isPassport: true,
  },
  {
    id: 'postcard-2',
    label: '2 Half Sheet (6×4")',
    hindiLabel: '2 पोस्टकार्ड फोटो',
    description: '2×1 grid · 70×95 mm portrait',
    paper: '6x4',
    cols: 2,
    rows: 1,
    slotWidthMm: 70,
    slotHeightMm: 95,
  },
  {
    id: 'full-1',
    label: '1 Full Photo (4×6")',
    hindiLabel: '1 पूरा 4×6 फोटो',
    description: '1×1 full 4×6 inch sheet',
    paper: '4x6',
    cols: 1,
    rows: 1,
    slotWidthMm: 101.6,
    slotHeightMm: 152.4,
  },
];

export const ENHANCE_PRESETS: Array<{
  id: EnhancePreset;
  label: string;
  hindiLabel: string;
  shortDesc: string;
}> = [
  {
    id: 'auto',
    label: 'Auto Clean',
    hindiLabel: 'ऑटो साफ़',
    shortDesc: 'Balanced levels, lift shadows, crisp detail',
  },
  {
    id: 'document',
    label: 'Document Scan',
    hindiLabel: 'डॉक्यूमेंट साफ़',
    shortDesc: 'Pure white paper, sharp dark text (Aadhaar/PAN)',
  },
  {
    id: 'passport',
    label: 'Passport Bright',
    hindiLabel: 'पासपोर्ट ब्राइट',
    shortDesc: 'Bright skin tones, clean light background',
  },
  {
    id: 'bw',
    label: 'Clean B&W',
    hindiLabel: 'ब्लैक & वाइट',
    shortDesc: 'High-contrast photocopy style',
  },
  {
    id: 'original',
    label: 'Original',
    hindiLabel: 'ओरिजिनल',
    shortDesc: 'Unedited uploaded image',
  },
];
