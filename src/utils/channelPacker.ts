import type { Channel, ParsedChannelDraft, QualityTier, SourceType } from '../types';

export type PackedChannelTuple = [
  title: string,
  streamUrl: string,
  logoUrl: string,
  category: string,
  quality: QualityTier,
  sourceType: SourceType,
  channelNumber: number,
];

export interface ChannelPackDraft {
  packIndex: number;
  count: number;
  sourceType: SourceType;
  payload: string;
}

const DEFAULT_MAX_PACK_BYTES = 650_000;
const DEFAULT_MAX_CHANNELS_PER_PACK = 1500;

function estimateUtf8Bytes(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).byteLength;
  }
  // Safe conservative fallback (non-ASCII Kurdish chars can take up to 2-3 bytes in UTF-8)
  return str.length * 2;
}

export function packChannels(
  drafts: ParsedChannelDraft[],
  startingNumber: number,
  options: {
    startPackIndex?: number;
    maxBytesPerPack?: number;
    maxPerPack?: number;
  } = {}
): ChannelPackDraft[] {
  const maxBytes = Math.min(850_000, Math.max(20_000, options.maxBytesPerPack ?? DEFAULT_MAX_PACK_BYTES));
  const maxPerPack = Math.min(4000, Math.max(50, options.maxPerPack ?? DEFAULT_MAX_CHANNELS_PER_PACK));
  let packIndex = Math.max(0, options.startPackIndex ?? 0);

  const packs: ChannelPackDraft[] = [];
  let currentEntries: string[] = [];
  let currentBytes = 2; // "[]"
  let currentSource: SourceType = drafts[0]?.sourceType ?? 'xtream';

  const flush = () => {
    if (currentEntries.length === 0) return;
    packs.push({
      packIndex,
      count: currentEntries.length,
      sourceType: currentSource,
      payload: `[${currentEntries.join(',')}]`,
    });
    packIndex++;
    currentEntries = [];
    currentBytes = 2;
  };

  for (let i = 0; i < drafts.length; i++) {
    const d = drafts[i];
    const title = (d.title || '').trim().slice(0, 120);
    const streamUrl = (d.streamUrl || '').trim().slice(0, 1000);
    if (!title || streamUrl.length < 4) continue;
    const tuple: PackedChannelTuple = [
      title,
      streamUrl,
      (d.logoUrl || '').trim().slice(0, 1000),
      (d.category || 'نێودەوڵەتی').trim().slice(0, 60),
      d.quality || 'HD',
      d.sourceType || 'xtream',
      startingNumber + i,
    ];
    const encoded = JSON.stringify(tuple);
    const entryBytes = estimateUtf8Bytes(encoded) + (currentEntries.length > 0 ? 1 : 0);

    if (
      currentEntries.length > 0 &&
      (currentEntries.length >= maxPerPack || currentBytes + entryBytes > maxBytes)
    ) {
      flush();
    }
    if (currentEntries.length === 0) {
      currentSource = tuple[5];
    }
    currentEntries.push(encoded);
    currentBytes += entryBytes;
  }

  flush();
  return packs;
}

export function unpackChannelPack(
  packId: string,
  payload: string,
  createdAtIso: string,
  updatedAtIso: string
): Channel[] {
  if (!payload || payload.length < 2) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const result: Channel[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const item = parsed[i];
    if (!Array.isArray(item) || item.length < 6) continue;
    const title = String(item[0] ?? '').trim();
    const streamUrl = String(item[1] ?? '').trim();
    if (!title || !streamUrl) continue;
    const channelNumber = Number(item[6] ?? i + 1) || i + 1;
    result.push({
      id: `${packId}__${i}`,
      title,
      streamUrl,
      logoUrl: String(item[2] ?? ''),
      category: String(item[3] ?? 'نێودەوڵەتی') || 'نێودەوڵەتی',
      quality: (item[4] ?? 'HD') as QualityTier,
      sourceType: (item[5] ?? 'xtream') as SourceType,
      country: String(item[3] ?? '').slice(0, 40),
      isActive: true,
      channelNumber,
      orderIndex: channelNumber,
      createdAt: createdAtIso,
      updatedAt: updatedAtIso,
    });
  }
  return result;
}

export function removeCategoryFromPackPayload(
  payload: string,
  categoryName: string,
  normalizeCategory: (raw: string) => string = (raw) => raw.trim()
): { payload: string; count: number; removed: number } {
  const targetKey = normalizeCategory(categoryName).trim().toLowerCase();
  if (!payload || payload.length < 2 || !targetKey) {
    return { payload, count: 0, removed: 0 };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return { payload, count: 0, removed: 0 };
  }
  if (!Array.isArray(parsed)) {
    return { payload, count: 0, removed: 0 };
  }
  const kept: unknown[] = [];
  let removed = 0;
  for (let i = 0; i < parsed.length; i++) {
    const item = parsed[i];
    if (!Array.isArray(item) || item.length < 6) {
      removed++;
      continue;
    }
    const itemKey = normalizeCategory(String(item[3] ?? '')).trim().toLowerCase();
    if (itemKey === targetKey) {
      removed++;
    } else {
      kept.push(item);
    }
  }
  return {
    payload: kept.length > 0 ? JSON.stringify(kept) : '[]',
    count: kept.length,
    removed,
  };
}

export function getMaxChannelNumber(channels: Pick<Channel, 'channelNumber'>[]): number {
  let max = 0;
  for (let i = 0; i < channels.length; i++) {
    const n = channels[i].channelNumber;
    if (n > max) max = n;
  }
  return max;
}
