export type QualityTier = '4K' | 'FHD' | 'HD' | 'SD';
export type SourceType = 'manual' | 'm3u' | 'xtream' | 'forever';
export type MediaType = 'movie' | 'series' | 'video';
export type PlanKey = 'test' | '1m' | '3m' | '6m' | '1y';
export type ActivationStatus = 'unused' | 'active' | 'revoked';
export type DeviceType = 'tv' | 'mobile' | 'desktop';
export type MultiViewLayout = 1 | 2 | 4;
export type AppView =
  | 'live'
  | 'movies'
  | 'series'
  | 'reorder'
  | 'activate'
  | 'admin';

export const ADMIN_EMAIL = 'ibrahemnozad213@gmail.com';
export const SUPPORT_PHONE = '07701056497';
export const SUPPORT_WHATSAPP_INTL = '9647701056497';

export interface PlanDefinition {
  key: PlanKey;
  labelKu: string;
  durationLabelKu: string;
  durationDays: number;
  highlight?: boolean;
  descriptionKu: string;
}

export const SUBSCRIPTION_PLANS: PlanDefinition[] = [
  {
    key: 'test',
    labelKu: 'تێست',
    durationLabelKu: '١ ڕۆژ (٢٤ کاتژمێر)',
    durationDays: 1,
    descriptionKu: 'بۆ تاقیکردنەوەی کوالێتی پەخش و خێرایی لەسەر ئامێرەکەت',
  },
  {
    key: '1m',
    labelKu: '١ مانگی',
    durationLabelKu: '٣٠ ڕۆژ',
    durationDays: 30,
    descriptionKu: 'هەموو کەنالەکان، فیلم و دراماکانی 4K بۆ یەک مانگ',
  },
  {
    key: '3m',
    labelKu: '٣ مانگی',
    durationLabelKu: '٩٠ ڕۆژ',
    durationDays: 90,
    descriptionKu: 'پاکێجی وەرزی بە هەموو نوێکردنەوەیەکی ڕاستەوخۆ',
  },
  {
    key: '6m',
    labelKu: '٦ مانگی',
    durationLabelKu: '١٨٠ ڕۆژ',
    durationDays: 180,
    highlight: true,
    descriptionKu: 'هەڵبژاردەی گونجاو بۆ ماوەی شەش مانگ بە بێ بچڕان',
  },
  {
    key: '1y',
    labelKu: '١ ساڵی',
    durationLabelKu: '٣٦٥ ڕۆژ',
    durationDays: 365,
    descriptionKu: 'باشترین پاکێج بۆ تەواوی ساڵ بە خزمەتگوزاری ٢٤/٧',
  },
];

export const CHANNEL_CATEGORIES: string[] = [
  'هەمووی',
  'کوردستان',
  'وەرزش',
  'فیلم و سینەما',
  'دراما و کەیف',
  'هەواڵ',
  'مناڵان',
  'بەڵگەنامەیی',
  'موزیک',
  'نێودەوڵەتی',
];

export interface Channel {
  id: string;
  title: string;
  channelNumber: number;
  streamUrl: string;
  logoUrl: string;
  category: string;
  quality: QualityTier;
  sourceType: SourceType;
  country?: string;
  isActive: boolean;
  orderIndex: number;
  createdAt: string;
  updatedAt: string;
}

export interface Episode {
  number: number;
  title: string;
  duration: string;
  streamUrl: string;
}

export interface MediaItem {
  id: string;
  title: string;
  type: MediaType;
  posterUrl: string;
  backdropUrl: string;
  streamUrl: string;
  category: string;
  quality: QualityTier;
  year: number;
  rating: string;
  duration: string;
  description: string;
  episodesCount: number;
  episodes: Episode[];
  isFeatured: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ActivationCode {
  id: string;
  code: string;
  plan: PlanKey;
  durationDays: number;
  status: ActivationStatus;
  targetDeviceId: string;
  activatedDeviceId: string;
  customerNote: string;
  createdAt: string;
  activatedAt?: string;
  expiresAt?: string;
}

export interface DeviceRecord {
  id: string;
  deviceId: string;
  label: string;
  deviceType: DeviceType;
  plan: PlanKey;
  status: 'active' | 'expired' | 'revoked';
  codeUsed: string;
  activatedAt?: string;
  expiresAt?: string;
  updatedAt: string;
}

export interface DevicePref {
  deviceId: string;
  channelOrder: string[];
  favorites: string[];
  updatedAt: string;
}

export interface ImportSource {
  id: string;
  name: string;
  type: 'forever' | 'xtream' | 'm3u_url' | 'm3u_file';
  serverUrl: string;
  username: string;
  password: string;
  foreverCode: string;
  importedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PresenceSession {
  sessionId: string;
  deviceType: DeviceType;
  currentView: string;
  deviceId: string;
  lastSeenAt: string;
}

export interface ChannelGroup {
  id: string;
  name: string;
  isLocked: boolean;
  passwordSalt: string;
  passwordHash: string;
  orderIndex: number;
  createdAt: string;
  updatedAt: string;
}

export interface ParsedChannelDraft {
  title: string;
  streamUrl: string;
  logoUrl: string;
  category: string;
  country?: string;
  quality: QualityTier;
  sourceType: SourceType;
}
