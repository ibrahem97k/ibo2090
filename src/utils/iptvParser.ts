import type {
  Channel,
  DeviceType,
  ParsedChannelDraft,
  PlanKey,
  QualityTier,
  SourceType,
} from '../types';

export function inferQuality(title: string, url = ''): QualityTier {
  const text = `${title} ${url}`.toUpperCase();
  if (text.includes('4K') || text.includes('UHD') || text.includes('2160')) {
    return '4K';
  }
  if (text.includes('FHD') || text.includes('1080')) {
    return 'FHD';
  }
  if (text.includes('SD') || text.includes('480')) {
    return 'SD';
  }
  return 'HD';
}

export function normalizeCategory(rawGroup: string): string {
  const g = rawGroup.trim().toLowerCase();
  if (!g) return 'نێودەوڵەتی';
  if (g.includes('kurd') || g.includes('کورد')) return 'کوردستان';
  if (g.includes('sport') || g.includes('وەرزش') || g.includes('bein') || g.includes('ssc')) {
    return 'وەرزش';
  }
  if (g.includes('movie') || g.includes('cinema') || g.includes('film') || g.includes('فیلم')) {
    return 'فیلم و سینەما';
  }
  if (g.includes('drama') || g.includes('series') || g.includes('دراما') || g.includes('entertain')) {
    return 'دراما و کەیف';
  }
  if (g.includes('news') || g.includes('هەواڵ')) return 'هەواڵ';
  if (g.includes('kid') || g.includes('cartoon') || g.includes('مناڵ')) return 'مناڵان';
  if (g.includes('doc') || g.includes('nat geo') || g.includes('بەڵگە')) return 'بەڵگەنامەیی';
  if (g.includes('music') || g.includes('موزیک')) return 'موزیک';
  return rawGroup.trim().slice(0, 40);
}

function extractAttr(line: string, attr: string): string {
  const regex = new RegExp(`${attr}="([^"]*)"`, 'i');
  const match = line.match(regex);
  return match ? match[1].trim() : '';
}

export function parseM3U(
  content: string,
  sourceType: SourceType = 'm3u',
  maxItems = 300
): ParsedChannelDraft[] {
  if (!content || typeof content !== 'string') return [];
  const lines = content.split(/\r?\n/);
  const result: ParsedChannelDraft[] = [];

  let pendingInfo: {
    title: string;
    logoUrl: string;
    category: string;
  } | null = null;

  for (const rawLine of lines) {
    if (result.length >= maxItems) break;
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF')) {
      const logoUrl = extractAttr(line, 'tvg-logo');
      const groupTitle = extractAttr(line, 'group-title');
      const tvgName = extractAttr(line, 'tvg-name');
      const commaIndex = line.lastIndexOf(',');
      const trailingName = commaIndex >= 0 ? line.slice(commaIndex + 1).trim() : '';
      const title = (trailingName || tvgName || 'کەنالی نوێ').slice(0, 120);
      pendingInfo = {
        title,
        logoUrl: logoUrl.startsWith('http') ? logoUrl.slice(0, 990) : '',
        category: normalizeCategory(groupTitle),
      };
      continue;
    }

    if (line.startsWith('#')) {
      continue;
    }

    if (/^https?:\/\//i.test(line)) {
      const fallbackTitle = pendingInfo?.title || `کەنال ${result.length + 1}`;
      const category = pendingInfo?.category || 'نێودەوڵەتی';
      const logoUrl = pendingInfo?.logoUrl || '';
      result.push({
        title: fallbackTitle,
        streamUrl: line.slice(0, 990),
        logoUrl,
        category,
        quality: inferQuality(fallbackTitle, line),
        sourceType,
      });
      pendingInfo = null;
    }
  }

  return result;
}

export function buildXtreamStreamUrl(
  serverUrl: string,
  username: string,
  password: string,
  streamId: string | number,
  ext = 'm3u8'
): string {
  const base = serverUrl.trim().replace(/\/+$/, '');
  const safeUser = encodeURIComponent(username.trim());
  const safePass = encodeURIComponent(password.trim());
  return `${base}/live/${safeUser}/${safePass}/${streamId}.${ext}`;
}

export function parseXtreamLiveStreams(
  items: unknown[],
  serverUrl: string,
  username: string,
  password: string,
  maxItems = 300
): ParsedChannelDraft[] {
  if (!Array.isArray(items)) return [];
  const results: ParsedChannelDraft[] = [];

  for (const raw of items) {
    if (results.length >= maxItems) break;
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Record<string, unknown>;
    const name = String(rec.name ?? '').trim();
    const streamId = rec.stream_id ?? rec.id;
    if (!name || streamId === undefined || streamId === null) continue;
    const icon = typeof rec.stream_icon === 'string' ? rec.stream_icon.trim() : '';
    const categoryName = String(rec.category_name ?? rec.category_id ?? '').trim();
    results.push({
      title: name.slice(0, 120),
      streamUrl: buildXtreamStreamUrl(serverUrl, username, password, String(streamId), 'm3u8'),
      logoUrl: /^https?:\/\//i.test(icon) ? icon.slice(0, 990) : '',
      category: normalizeCategory(categoryName),
      quality: inferQuality(name),
      sourceType: 'xtream',
    });
  }

  return results;
}

export function parseForeverChannelLines(
  rawList: string,
  serverCode: string
): ParsedChannelDraft[] {
  const lines = rawList
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const results: ParsedChannelDraft[] = [];
  for (const line of lines) {
    if (results.length >= 200) break;
    const parts = line.split('|').map((p) => p.trim());
    if (parts.length >= 2 && /^https?:\/\//i.test(parts[1])) {
      results.push({
        title: parts[0].slice(0, 120),
        streamUrl: parts[1].slice(0, 990),
        logoUrl: parts[2] && /^https?:\/\//i.test(parts[2]) ? parts[2].slice(0, 990) : '',
        category: normalizeCategory(parts[3] || `Forever ${serverCode.slice(0, 8)}`),
        quality: inferQuality(parts[0], parts[1]),
        sourceType: 'forever',
      });
    }
  }
  return results;
}

export function generateDeviceId(seed?: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const rand = (i: number) => {
    if (seed !== undefined) {
      return Math.abs(Math.floor(Math.sin(seed + i * 97) * 10000)) % chars.length;
    }
    return Math.floor(Math.random() * chars.length);
  };
  const part = (offset: number) =>
    Array.from({ length: 4 }, (_, i) => chars[rand(offset + i)]).join('');
  return `IBO-${part(1)}-${part(10)}`;
}

export function generateActivationCode(plan: PlanKey, seed?: number): string {
  const prefix = plan.toUpperCase();
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const rand = (i: number) => {
    if (seed !== undefined) {
      return Math.abs(Math.floor(Math.sin(seed * 31 + i * 53) * 10000)) % chars.length;
    }
    return Math.floor(Math.random() * chars.length);
  };
  const seg = (offset: number) =>
    Array.from({ length: 4 }, (_, i) => chars[rand(offset + i)]).join('');
  return `${prefix}-${seg(2)}-${seg(11)}`;
}

export function calculateExpiryIso(durationDays: number, fromDate = new Date()): string {
  const ms = fromDate.getTime() + durationDays * 24 * 60 * 60 * 1000;
  return new Date(ms).toISOString();
}

export function isDeviceActivationValid(
  expiresAt: string | undefined,
  status: string,
  now = new Date()
): boolean {
  if (status !== 'active' || !expiresAt) return false;
  const exp = new Date(expiresAt).getTime();
  if (Number.isNaN(exp)) return false;
  return exp > now.getTime();
}

export function getRemainingDays(expiresAt: string | undefined, now = new Date()): number {
  if (!expiresAt) return 0;
  const diff = new Date(expiresAt).getTime() - now.getTime();
  if (Number.isNaN(diff) || diff <= 0) return 0;
  return Math.ceil(diff / (24 * 60 * 60 * 1000));
}

export function applyChannelOrder(channels: Channel[], customOrder: string[]): Channel[] {
  if (!customOrder.length) {
    return [...channels].sort((a, b) => a.orderIndex - b.orderIndex || a.channelNumber - b.channelNumber);
  }
  const rank = new Map<string, number>();
  customOrder.forEach((id, idx) => {
    if (!rank.has(id)) rank.set(id, idx);
  });
  return [...channels].sort((a, b) => {
    const ra = rank.has(a.id) ? rank.get(a.id)! : 100000 + a.orderIndex;
    const rb = rank.has(b.id) ? rank.get(b.id)! : 100000 + b.orderIndex;
    return ra - rb || a.channelNumber - b.channelNumber;
  });
}

export function moveItemInOrder(order: string[], id: string, direction: 'up' | 'down'): string[] {
  const next = [...order];
  const idx = next.indexOf(id);
  if (idx === -1) return next;
  const target = direction === 'up' ? idx - 1 : idx + 1;
  if (target < 0 || target >= next.length) return next;
  const tmp = next[idx];
  next[idx] = next[target];
  next[target] = tmp;
  return next;
}

export function detectDeviceType(userAgent = ''): DeviceType {
  const ua = userAgent.toLowerCase();
  if (
    ua.includes('smart-tv') ||
    ua.includes('smarttv') ||
    ua.includes('tizen') ||
    ua.includes('web0s') ||
    ua.includes('webos') ||
    ua.includes('aftt') ||
    ua.includes('aftm') ||
    ua.includes('aftb') ||
    ua.includes('android tv') ||
    ua.includes('bravia') ||
    ua.includes('googletv')
  ) {
    return 'tv';
  }
  if (/android|iphone|ipad|ipod|mobile/i.test(ua)) {
    return 'mobile';
  }
  return 'desktop';
}

export function formatChannelNumber(num: number): string {
  return String(Math.max(1, num)).padStart(3, '0');
}

export function formatCategoryLabel(raw?: string): string {
  const clean = (raw || '').trim();
  if (!clean || /^\d+$/.test(clean)) {
    return 'پەخشی ڕاستەوخۆ';
  }
  return clean;
}

export function getInitials(title: string): string {
  const cleaned = title.replace(/[^\p{L}\p{N}\s]/gu, '').trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (!words.length) return 'TV';
  const hasArabic = (s: string) => /[\u0600-\u06FF]/.test(s);
  const arabicWords = words.filter(hasArabic);
  const latinWords = words.filter((w) => !hasArabic(w) && /[A-Za-z]/.test(w));

  if (arabicWords.length > 0 && latinWords.length > 0) {
    // Use crisp Kurdish short word (e.g. "کورد" / "هەولێر") or single clean Latin acronym
    if (arabicWords[0].length <= 4) return arabicWords[0];
    return latinWords[0].slice(0, 3).toUpperCase();
  }
  if (latinWords.length > 0) {
    if (latinWords.length === 1) return latinWords[0].slice(0, 3).toUpperCase();
    return `${latinWords[0][0]}${latinWords[1][0]}`.toUpperCase();
  }
  // Pure Kurdish/Arabic: return first 2-4 letters of the first word cleanly (never spaced mono)
  const first = arabicWords[0] || words[0];
  return first.slice(0, 3);
}

export function setSlotChannel<T extends { id: string }>(
  slots: (T | null)[],
  slotIndex: number,
  channel: T,
  layout: 1 | 2 | 4
): (T | null)[] {
  const next: (T | null)[] = Array.from({ length: layout }, (_, i) => slots[i] ?? null);
  const clamped = Math.max(0, Math.min(layout - 1, slotIndex));
  next[clamped] = channel;
  return next;
}

export function resizeMultiViewSlots<T extends { id: string }>(
  slots: (T | null)[],
  available: T[],
  layout: 1 | 2 | 4
): (T | null)[] {
  const result: (T | null)[] = [];
  const used = new Set<string>();
  for (let i = 0; i < layout; i++) {
    const existing = slots[i];
    if (existing) {
      result.push(existing);
      used.add(existing.id);
    } else {
      const next = available.find((c) => !used.has(c.id)) || available[i % Math.max(1, available.length)] || null;
      result.push(next);
      if (next) used.add(next.id);
    }
  }
  return result;
}
