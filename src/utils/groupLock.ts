import type { ChannelGroup } from '../types';

export function slugifyGroupId(name: string): string {
  const clean = name.trim().toLowerCase();
  // Create a deterministic, Firestore-safe ASCII ID that also handles Kurdish/Arabic names uniquely
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hexHash = (hash >>> 0).toString(16).padStart(8, '0');
  const ascii = clean
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  return ascii ? `grp-${ascii}-${hexHash}` : `grp-${hexHash}`;
}

export function generateGroupSalt(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(12);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(16)}${Math.floor(Math.random() * 1e9).toString(16)}`;
}

export async function hashGroupPassword(password: string, salt: string): Promise<string> {
  const input = `${salt}:${password.trim()}`;
  const encoder = new TextEncoder();
  const data = encoder.encode(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyGroupPassword(
  password: string,
  salt: string,
  expectedHash: string
): Promise<boolean> {
  if (!password.trim() || !salt || !expectedHash) return false;
  const computed = await hashGroupPassword(password, salt);
  if (computed.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < computed.length; i++) {
    diff |= computed.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

export function findGroupByName(groups: ChannelGroup[], name: string): ChannelGroup | undefined {
  const target = name.trim().toLowerCase();
  if (!target) return undefined;
  return groups.find((g) => g.name.trim().toLowerCase() === target);
}

export function isGroupCurrentlyLocked(
  groupName: string,
  groups: ChannelGroup[],
  unlockedGroupIds: Set<string>
): ChannelGroup | null {
  const grp = findGroupByName(groups, groupName);
  if (!grp || !grp.isLocked) return null;
  if (unlockedGroupIds.has(grp.id)) return null;
  return grp;
}
