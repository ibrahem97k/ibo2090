import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  ActivationCode,
  Channel,
  ChannelGroup,
  DevicePref,
  DeviceRecord,
  DeviceType,
  ImportSource,
  MediaItem,
  ParsedChannelDraft,
  PlanKey,
  PresenceSession,
} from '../types';
import {
  packChannels,
  removeCategoryFromPackPayload,
  unpackChannelPack,
} from '../utils/channelPacker';
import { slugifyGroupId } from '../utils/groupLock';
import {
  calculateExpiryIso,
  formatCategoryLabel,
  generateActivationCode,
} from '../utils/iptvParser';

function toIsoString(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    const fn = (val as { toDate?: () => Date }).toDate;
    if (typeof fn === 'function') return fn().toISOString();
  }
  return new Date().toISOString();
}

export function subscribeChannels(
  onData: (channels: Channel[]) => void,
  onError?: (err: Error) => void
): () => void {
  const q = query(collection(db, 'channels'), where('isActive', '==', true), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const list: Channel[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title ?? ''),
            channelNumber: Number(data.channelNumber ?? 1),
            streamUrl: String(data.streamUrl ?? ''),
            logoUrl: String(data.logoUrl ?? ''),
            category: String(data.category ?? 'نێودەوڵەتی'),
            quality: (data.quality ?? 'HD') as Channel['quality'],
            sourceType: (data.sourceType ?? 'manual') as Channel['sourceType'],
            country: data.country ? String(data.country) : '',
            isActive: data.isActive !== false,
            orderIndex: Number(data.orderIndex ?? 1),
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          };
        })
        .sort((a, b) => a.orderIndex - b.orderIndex || a.channelNumber - b.channelNumber);
      onData(list);
    },
    (error) => {
      console.warn('Channel sync warning:', error.message);
      onError?.(error);
    }
  );
}

export function subscribeChannelPacks(
  onData: (channels: Channel[], packIds: string[]) => void,
  onError?: (err: Error) => void
): () => void {
  const q = query(collection(db, 'channelPacks'), where('isActive', '==', true), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      const docsSorted = [...snap.docs].sort((a, b) => {
        const ai = Number(a.data().packIndex ?? 0);
        const bi = Number(b.data().packIndex ?? 0);
        return a.id.localeCompare(b.id) || ai - bi;
      });
      const packIds: string[] = [];
      const merged: Channel[] = [];
      for (const d of docsSorted) {
        packIds.push(d.id);
        const data = d.data();
        const payload = typeof data.payload === 'string' ? data.payload : '';
        if (!payload) continue;
        const unpacked = unpackChannelPack(
          d.id,
          payload,
          toIsoString(data.createdAt),
          toIsoString(data.updatedAt)
        );
        for (let i = 0; i < unpacked.length; i++) {
          merged.push(unpacked[i]);
        }
      }
      onData(merged, packIds);
    },
    (error) => {
      console.warn('Channel packs sync warning:', error.message);
      onError?.(error);
    }
  );
}

export function subscribeMedia(
  onData: (items: MediaItem[]) => void,
  onError?: (err: Error) => void
): () => void {
  const q = query(collection(db, 'media'), where('year', '>=', 1950), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const list: MediaItem[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title ?? ''),
            type: (data.type ?? 'movie') as MediaItem['type'],
            posterUrl: String(data.posterUrl ?? ''),
            backdropUrl: String(data.backdropUrl ?? ''),
            streamUrl: String(data.streamUrl ?? ''),
            category: String(data.category ?? 'فیلم و سینەما'),
            quality: (data.quality ?? '4K') as MediaItem['quality'],
            year: Number(data.year ?? 2026),
            rating: String(data.rating ?? '8.5'),
            duration: String(data.duration ?? ''),
            description: String(data.description ?? ''),
            episodesCount: Number(data.episodesCount ?? 0),
            episodes: Array.isArray(data.episodes) ? data.episodes : [],
            isFeatured: Boolean(data.isFeatured),
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          };
        })
        .sort((a, b) => b.year - a.year || Number(b.isFeatured) - Number(a.isFeatured));
      onData(list);
    },
    (error) => {
      console.warn('Media sync warning:', error.message);
      onError?.(error);
    }
  );
}

export async function saveChannel(
  channel: Omit<Channel, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): Promise<string> {
  const safeId =
    channel.id?.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) ||
    `ch-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const ref = doc(db, 'channels', safeId);
  try {
    await setDoc(ref, {
      title: channel.title.trim().slice(0, 120),
      channelNumber: Math.max(1, Math.min(999999, Math.round(channel.channelNumber))),
      streamUrl: channel.streamUrl.trim().slice(0, 1000),
      logoUrl: (channel.logoUrl || '').trim().slice(0, 1000),
      category: channel.category.trim().slice(0, 60),
      quality: channel.quality,
      sourceType: channel.sourceType,
      country: (channel.country || '').trim().slice(0, 40),
      isActive: Boolean(channel.isActive),
      orderIndex: Math.max(0, Math.min(999999, Math.round(channel.orderIndex))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return safeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `channels/${safeId}`);
  }
}

export async function updateChannel(
  channelId: string,
  updates: Partial<Pick<Channel, 'title' | 'channelNumber' | 'streamUrl' | 'logoUrl' | 'category' | 'quality' | 'isActive' | 'orderIndex'>>
): Promise<void> {
  const ref = doc(db, 'channels', channelId);
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.title !== undefined) payload.title = updates.title.trim().slice(0, 120);
    if (updates.channelNumber !== undefined) payload.channelNumber = Math.max(1, Math.round(updates.channelNumber));
    if (updates.streamUrl !== undefined) payload.streamUrl = updates.streamUrl.trim().slice(0, 1000);
    if (updates.logoUrl !== undefined) payload.logoUrl = updates.logoUrl.trim().slice(0, 1000);
    if (updates.category !== undefined) payload.category = updates.category.trim().slice(0, 60);
    if (updates.quality !== undefined) payload.quality = updates.quality;
    if (updates.isActive !== undefined) payload.isActive = updates.isActive;
    if (updates.orderIndex !== undefined) payload.orderIndex = Math.round(updates.orderIndex);
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `channels/${channelId}`);
  }
}

export async function removeChannel(channelId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'channels', channelId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `channels/${channelId}`);
  }
}

export async function deleteChannelsByIds(channelIds: string[]): Promise<number> {
  const uniqueIds = Array.from(new Set(channelIds.filter(Boolean)));
  let deleted = 0;
  for (let i = 0; i < uniqueIds.length; i += 400) {
    const chunk = uniqueIds.slice(i, i + 400);
    const batch = writeBatch(db);
    chunk.forEach((id) => {
      batch.delete(doc(db, 'channels', id));
    });
    try {
      await batch.commit();
      deleted += chunk.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'channels');
    }
  }
  return deleted;
}

export async function saveChannelPacks(
  drafts: ParsedChannelDraft[],
  startingNumber: number,
  onProgress?: (donePacks: number, totalPacks: number, savedChannels: number) => void
): Promise<{ savedChannels: number; packCount: number }> {
  const packs = packChannels(drafts, startingNumber);
  if (packs.length === 0) return { savedChannels: 0, packCount: 0 };

  const batchTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const PACKS_PER_BATCH = 4;
  let savedChannels = 0;
  let donePacks = 0;

  for (let i = 0; i < packs.length; i += PACKS_PER_BATCH) {
    const chunk = packs.slice(i, i + PACKS_PER_BATCH);
    const batch = writeBatch(db);
    for (const pack of chunk) {
      const id = `pk-${batchTag}-${String(pack.packIndex).padStart(4, '0')}`;
      batch.set(doc(db, 'channelPacks', id), {
        sourceType: pack.sourceType,
        packIndex: pack.packIndex,
        count: pack.count,
        isActive: true,
        payload: pack.payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      donePacks += chunk.length;
      savedChannels += chunk.reduce((sum, p) => sum + p.count, 0);
      onProgress?.(donePacks, packs.length, savedChannels);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'channelPacks');
    }
  }
  return { savedChannels, packCount: packs.length };
}

export async function deleteAllChannelPacks(packIds: string[]): Promise<number> {
  const uniqueIds = Array.from(new Set(packIds.filter(Boolean)));
  let deleted = 0;
  for (let i = 0; i < uniqueIds.length; i += 100) {
    const chunk = uniqueIds.slice(i, i + 100);
    const batch = writeBatch(db);
    chunk.forEach((id) => {
      batch.delete(doc(db, 'channelPacks', id));
    });
    try {
      await batch.commit();
      deleted += chunk.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'channelPacks');
    }
  }
  return deleted;
}

export async function deleteChannelsInCategory(
  categoryName: string,
  channels: Channel[],
  packIds: string[] = []
): Promise<number> {
  const targetKey = formatCategoryLabel(categoryName).trim().toLowerCase();
  if (!targetKey) return 0;

  const individualIds: string[] = [];
  const affectedPackIds = new Set<string>();
  const knownPackIds = new Set(packIds.filter(Boolean));

  for (const ch of channels) {
    const chKey = formatCategoryLabel(ch.category).trim().toLowerCase();
    if (chKey !== targetKey) continue;
    if (ch.id.includes('__')) {
      const packId = ch.id.split('__')[0];
      if (packId && (knownPackIds.size === 0 || knownPackIds.has(packId))) {
        affectedPackIds.add(packId);
      }
    } else {
      individualIds.push(ch.id);
    }
  }

  let totalRemoved = 0;
  if (individualIds.length > 0) {
    totalRemoved += await deleteChannelsByIds(individualIds);
  }

  const packList = Array.from(affectedPackIds);
  const PACK_BATCH_SIZE = 4;
  for (let i = 0; i < packList.length; i += PACK_BATCH_SIZE) {
    const chunk = packList.slice(i, i + PACK_BATCH_SIZE);
    const snaps = await Promise.all(
      chunk.map((id) => getDoc(doc(db, 'channelPacks', id)))
    );
    const batch = writeBatch(db);
    let batchHasOps = false;
    let chunkRemoved = 0;

    snaps.forEach((snap, idx) => {
      if (!snap.exists()) return;
      const data = snap.data();
      const rawPayload = typeof data.payload === 'string' ? data.payload : '';
      if (!rawPayload) return;
      const res = removeCategoryFromPackPayload(rawPayload, categoryName, formatCategoryLabel);
      if (res.removed === 0) return;

      const ref = doc(db, 'channelPacks', chunk[idx]);
      if (res.count === 0) {
        batch.delete(ref);
      } else {
        batch.update(ref, {
          count: res.count,
          payload: res.payload,
          updatedAt: serverTimestamp(),
        });
      }
      batchHasOps = true;
      chunkRemoved += res.removed;
    });

    if (batchHasOps) {
      try {
        await batch.commit();
        totalRemoved += chunkRemoved;
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, 'channelPacks');
      }
    }
  }

  return totalRemoved;
}

export async function importChannelBatch(
  drafts: ParsedChannelDraft[],
  startingNumber: number
): Promise<number> {
  const { savedChannels } = await saveChannelPacks(drafts, startingNumber);
  return savedChannels;
}

export async function saveMediaItem(
  item: Omit<MediaItem, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): Promise<string> {
  const safeId =
    item.id?.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) ||
    `med-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  try {
    await setDoc(doc(db, 'media', safeId), {
      title: item.title.trim().slice(0, 160),
      type: item.type,
      posterUrl: (item.posterUrl || '').trim().slice(0, 1000),
      backdropUrl: (item.backdropUrl || item.posterUrl || '').trim().slice(0, 1000),
      streamUrl: (item.streamUrl || '').trim().slice(0, 1000),
      category: item.category.trim().slice(0, 60),
      quality: item.quality,
      year: Math.max(1950, Math.min(2035, Math.round(item.year))),
      rating: (item.rating || '8.0').slice(0, 10),
      duration: (item.duration || '').slice(0, 30),
      description: (item.description || '').slice(0, 1200),
      episodesCount: item.episodes.length,
      episodes: item.episodes.slice(0, 50),
      isFeatured: Boolean(item.isFeatured),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return safeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `media/${safeId}`);
  }
}

export async function removeMediaItem(mediaId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'media', mediaId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `media/${mediaId}`);
  }
}

export async function saveImportSource(
  source: Omit<ImportSource, 'id' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const safeId = `src-${Date.now()}-${Math.floor(Math.random() * 999)}`;
  try {
    await setDoc(doc(db, 'sources', safeId), {
      name: source.name.trim().slice(0, 100),
      type: source.type,
      serverUrl: (source.serverUrl || '').trim().slice(0, 1000),
      username: (source.username || '').trim().slice(0, 160),
      password: (source.password || '').trim().slice(0, 200),
      foreverCode: (source.foreverCode || '').trim().slice(0, 160),
      importedCount: Math.max(0, Math.round(source.importedCount)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `sources/${safeId}`);
  }
}

export async function fetchImportSources(): Promise<ImportSource[]> {
  try {
    const snap = await getDocs(query(collection(db, 'sources'), orderBy('createdAt', 'desc'), limit(50)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name ?? ''),
        type: (data.type ?? 'm3u_url') as ImportSource['type'],
        serverUrl: String(data.serverUrl ?? ''),
        username: String(data.username ?? ''),
        password: String(data.password ?? ''),
        foreverCode: String(data.foreverCode ?? ''),
        importedCount: Number(data.importedCount ?? 0),
        createdAt: toIsoString(data.createdAt),
        updatedAt: toIsoString(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'sources');
  }
}

export async function createActivationCode(
  plan: PlanKey,
  durationDays: number,
  targetDeviceId: string,
  customerNote: string,
  customCode?: string
): Promise<ActivationCode> {
  const code = (customCode?.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '') || generateActivationCode(plan)).slice(0, 64);
  const cleanTarget = targetDeviceId.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 64);
  try {
    await setDoc(doc(db, 'activationCodes', code), {
      code,
      plan,
      durationDays,
      status: 'unused',
      targetDeviceId: cleanTarget,
      activatedDeviceId: '',
      customerNote: customerNote.trim().slice(0, 160),
      createdAt: serverTimestamp(),
    });
    return {
      id: code,
      code,
      plan,
      durationDays,
      status: 'unused',
      targetDeviceId: cleanTarget,
      activatedDeviceId: '',
      customerNote: customerNote.trim().slice(0, 160),
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `activationCodes/${code}`);
  }
}

export async function activateDeviceDirectByAdmin(
  deviceId: string,
  plan: PlanKey,
  durationDays: number,
  label: string,
  deviceType: DeviceType = 'tv'
): Promise<DeviceRecord> {
  const cleanId = deviceId.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 64);
  const expiresAt = calculateExpiryIso(durationDays);
  try {
    await setDoc(doc(db, 'devices', cleanId), {
      deviceId: cleanId,
      label: label.trim().slice(0, 120),
      deviceType,
      plan,
      status: 'active',
      codeUsed: 'ADMIN-DIRECT',
      activatedAt: serverTimestamp(),
      expiresAt,
      updatedAt: serverTimestamp(),
    });
    return {
      id: cleanId,
      deviceId: cleanId,
      label: label.trim().slice(0, 120),
      deviceType,
      plan,
      status: 'active',
      codeUsed: 'ADMIN-DIRECT',
      activatedAt: new Date().toISOString(),
      expiresAt,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `devices/${cleanId}`);
  }
}

export async function activateDeviceAndIssueCode(
  deviceId: string,
  plan: PlanKey,
  durationDays: number,
  label: string,
  deviceType: DeviceType = 'tv'
): Promise<{ device: DeviceRecord; code: ActivationCode }> {
  const cleanId = deviceId.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 64);
  if (cleanId.length < 4) {
    throw new Error('تکایە کۆدی ئامێرەکە (بۆ نموونە IBO-XXXX-XXXX) بنووسە.');
  }
  const safeDays = Math.max(1, Math.min(366, Math.round(durationDays)));
  const cleanLabel = label.trim().slice(0, 120);
  const newCode = generateActivationCode(plan).slice(0, 64);
  const expiresAt = calculateExpiryIso(safeDays);
  const nowIso = new Date().toISOString();

  const batch = writeBatch(db);
  batch.set(doc(db, 'activationCodes', newCode), {
    code: newCode,
    plan,
    durationDays: safeDays,
    status: 'unused',
    targetDeviceId: cleanId,
    activatedDeviceId: '',
    customerNote: cleanLabel.slice(0, 160),
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'devices', cleanId), {
    deviceId: cleanId,
    label: cleanLabel || 'کڕیار',
    deviceType,
    plan,
    status: 'active',
    codeUsed: newCode,
    activatedAt: serverTimestamp(),
    expiresAt,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return {
      device: {
        id: cleanId,
        deviceId: cleanId,
        label: cleanLabel || 'کڕیار',
        deviceType,
        plan,
        status: 'active',
        codeUsed: newCode,
        activatedAt: nowIso,
        expiresAt,
        updatedAt: nowIso,
      },
      code: {
        id: newCode,
        code: newCode,
        plan,
        durationDays: safeDays,
        status: 'unused',
        targetDeviceId: cleanId,
        activatedDeviceId: '',
        customerNote: cleanLabel.slice(0, 160),
        createdAt: nowIso,
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `devices/${cleanId}`);
  }
}

export async function revokeDevice(deviceId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'devices', deviceId), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `devices/${deviceId}`);
  }
}

export async function deleteActivationCode(code: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'activationCodes', code));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `activationCodes/${code}`);
  }
}

export function subscribeAdminActivationCodes(
  onData: (codes: ActivationCode[]) => void,
  onError?: (err: Error) => void
): () => void {
  const q = query(collection(db, 'activationCodes'), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const rows: ActivationCode[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          code: String(data.code ?? d.id),
          plan: (data.plan ?? '1m') as PlanKey,
          durationDays: Number(data.durationDays ?? 30),
          status: (data.status ?? 'unused') as ActivationCode['status'],
          targetDeviceId: String(data.targetDeviceId ?? ''),
          activatedDeviceId: String(data.activatedDeviceId ?? ''),
          customerNote: String(data.customerNote ?? ''),
          createdAt: toIsoString(data.createdAt),
          activatedAt: data.activatedAt ? toIsoString(data.activatedAt) : undefined,
          expiresAt: data.expiresAt ? String(data.expiresAt) : undefined,
        };
      });
      onData(rows);
    },
    (err) => {
      onError?.(err);
    }
  );
}

export function subscribeAdminDevices(
  onData: (devices: DeviceRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const q = query(collection(db, 'devices'), orderBy('updatedAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const rows: DeviceRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          deviceId: String(data.deviceId ?? d.id),
          label: String(data.label ?? ''),
          deviceType: (data.deviceType ?? 'tv') as DeviceType,
          plan: (data.plan ?? '1m') as PlanKey,
          status: (data.status ?? 'active') as DeviceRecord['status'],
          codeUsed: String(data.codeUsed ?? ''),
          activatedAt: data.activatedAt ? toIsoString(data.activatedAt) : undefined,
          expiresAt: data.expiresAt ? String(data.expiresAt) : undefined,
          updatedAt: toIsoString(data.updatedAt),
        };
      });
      onData(rows);
    },
    (err) => onError?.(err)
  );
}

export function subscribeAdminPresence(
  onData: (sessions: PresenceSession[]) => void,
  onError?: (err: Error) => void
): () => void {
  const q = query(collection(db, 'presence'), orderBy('lastSeenAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const now = Date.now();
      const active = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            sessionId: d.id,
            deviceType: (data.deviceType ?? 'desktop') as DeviceType,
            currentView: String(data.currentView ?? 'live'),
            deviceId: String(data.deviceId ?? ''),
            lastSeenAt: toIsoString(data.lastSeenAt),
          };
        })
        .filter((s) => now - new Date(s.lastSeenAt).getTime() < 3 * 60 * 1000);
      onData(active);
    },
    (err) => onError?.(err)
  );
}

export async function pingPresence(
  sessionId: string,
  deviceType: DeviceType,
  currentView: string,
  deviceId: string
): Promise<void> {
  try {
    await setDoc(doc(db, 'presence', sessionId), {
      sessionId,
      deviceType,
      currentView: currentView.slice(0, 60),
      deviceId: deviceId.slice(0, 64),
      lastSeenAt: serverTimestamp(),
    });
  } catch {
    // Ignore transient presence heartbeat errors silently
  }
}

export async function removePresence(sessionId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'presence', sessionId));
  } catch {
    // Ignore cleanup errors on tab close
  }
}

export function subscribeDeviceRecord(
  deviceId: string,
  onData: (rec: DeviceRecord | null) => void
): () => void {
  const ref = doc(db, 'devices', deviceId);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data();
      onData({
        id: snap.id,
        deviceId: String(data.deviceId ?? snap.id),
        label: String(data.label ?? ''),
        deviceType: (data.deviceType ?? 'tv') as DeviceType,
        plan: (data.plan ?? 'test') as PlanKey,
        status: (data.status ?? 'expired') as DeviceRecord['status'],
        codeUsed: String(data.codeUsed ?? ''),
        activatedAt: data.activatedAt ? toIsoString(data.activatedAt) : undefined,
        expiresAt: data.expiresAt ? String(data.expiresAt) : undefined,
        updatedAt: toIsoString(data.updatedAt),
      });
    },
    () => {
      onData(null);
    }
  );
}

export async function redeemActivationCode(
  rawCode: string,
  deviceId: string,
  deviceType: DeviceType
): Promise<DeviceRecord> {
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (code.length < 4) {
    throw new Error('تکایە کۆدێکی دروست بنووسە');
  }
  const codeRef = doc(db, 'activationCodes', code);
  const snap = await getDoc(codeRef);
  if (!snap.exists()) {
    throw new Error('ئەم کۆدە لە سیستمەکەدا نەدۆزرایەوە');
  }
  const data = snap.data();
  if (data.status !== 'unused') {
    throw new Error('ئەم کۆدە پێشتر بەکارهێنراوە یان هەڵوەشاوەتەوە');
  }
  const target = String(data.targetDeviceId ?? '').trim().toUpperCase();
  if (target && target !== deviceId.toUpperCase()) {
    throw new Error(`ئەم کۆدە تەنها بۆ ئامێری ${target} دروست کراوە`);
  }

  const durationDays = Number(data.durationDays ?? 1);
  const plan = (data.plan ?? 'test') as PlanKey;
  const expiresAt = calculateExpiryIso(durationDays);

  const batch = writeBatch(db);
  batch.update(codeRef, {
    status: 'active',
    activatedDeviceId: deviceId,
    activatedAt: serverTimestamp(),
    expiresAt,
  });
  batch.set(doc(db, 'devices', deviceId), {
    deviceId,
    label: deviceType === 'tv' ? 'Smart TV' : deviceType === 'mobile' ? 'مۆبایل' : 'کۆمپیوتەر',
    deviceType,
    plan,
    status: 'active',
    codeUsed: code,
    activatedAt: serverTimestamp(),
    expiresAt,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();

  return {
    id: deviceId,
    deviceId,
    label: deviceType === 'tv' ? 'Smart TV' : deviceType === 'mobile' ? 'مۆبایل' : 'کۆمپیوتەر',
    deviceType,
    plan,
    status: 'active',
    codeUsed: code,
    activatedAt: new Date().toISOString(),
    expiresAt,
    updatedAt: new Date().toISOString(),
  };
}

export async function loadDevicePref(deviceId: string): Promise<DevicePref | null> {
  try {
    const snap = await getDoc(doc(db, 'devicePrefs', deviceId));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      deviceId,
      channelOrder: Array.isArray(data.channelOrder) ? data.channelOrder.map(String) : [],
      favorites: Array.isArray(data.favorites) ? data.favorites.map(String) : [],
      updatedAt: toIsoString(data.updatedAt),
    };
  } catch {
    return null;
  }
}

export async function saveDevicePref(
  deviceId: string,
  channelOrder: string[],
  favorites: string[]
): Promise<void> {
  try {
    await setDoc(doc(db, 'devicePrefs', deviceId), {
      deviceId,
      channelOrder: channelOrder.slice(0, 400),
      favorites: favorites.slice(0, 400),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Could not sync device preferences to cloud:', err);
  }
}

export async function seedInitialContentIfEmpty(
  channels: Channel[],
  media: MediaItem[]
): Promise<void> {
  const batch = writeBatch(db);
  channels.slice(0, 10).forEach((ch) => {
    batch.set(doc(db, 'channels', ch.id), {
      title: ch.title,
      channelNumber: ch.channelNumber,
      streamUrl: ch.streamUrl,
      logoUrl: ch.logoUrl,
      category: ch.category,
      quality: ch.quality,
      sourceType: ch.sourceType,
      country: ch.country || '',
      isActive: ch.isActive,
      orderIndex: ch.orderIndex,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
  media.slice(0, 6).forEach((m) => {
    batch.set(doc(db, 'media', m.id), {
      title: m.title,
      type: m.type,
      posterUrl: m.posterUrl,
      backdropUrl: m.backdropUrl,
      streamUrl: m.streamUrl,
      category: m.category,
      quality: m.quality,
      year: m.year,
      rating: m.rating,
      duration: m.duration,
      description: m.description,
      episodesCount: m.episodes.length,
      episodes: m.episodes,
      isFeatured: m.isFeatured,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
  await batch.commit();
}

export function subscribeChannelGroups(
  onData: (groups: ChannelGroup[]) => void,
  onError?: (err: Error) => void
): () => void {
  const q = query(collection(db, 'channelGroups'), where('orderIndex', '>=', 0), limit(600));
  return onSnapshot(
    q,
    (snap) => {
      const list: ChannelGroup[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name ?? '').trim(),
            isLocked: Boolean(data.isLocked),
            passwordSalt: String(data.passwordSalt ?? ''),
            passwordHash: String(data.passwordHash ?? ''),
            orderIndex: Number(data.orderIndex ?? 0),
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          };
        })
        .filter((g) => g.name.length > 0)
        .sort((a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name));
      onData(list);
    },
    (error) => {
      console.warn('Channel groups sync warning:', error.message);
      onError?.(error);
    }
  );
}

export async function saveChannelGroup(group: {
  id?: string;
  name: string;
  isLocked: boolean;
  passwordSalt?: string;
  passwordHash?: string;
  orderIndex: number;
  isNew?: boolean;
}): Promise<string> {
  const cleanName = group.name.trim().slice(0, 60);
  if (!cleanName) throw new Error('تکایە ناوی کۆمەڵە بنووسە.');
  const safeId =
    group.id?.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || slugifyGroupId(cleanName);
  const ref = doc(db, 'channelGroups', safeId);
  const payload: Record<string, unknown> = {
    name: cleanName,
    isLocked: Boolean(group.isLocked),
    passwordSalt: group.isLocked ? String(group.passwordSalt || '').slice(0, 64) : '',
    passwordHash: group.isLocked ? String(group.passwordHash || '').slice(0, 128) : '',
    orderIndex: Math.max(0, Math.min(9999, Math.round(group.orderIndex))),
    updatedAt: serverTimestamp(),
  };
  try {
    if (group.isNew) {
      payload.createdAt = serverTimestamp();
      await setDoc(ref, payload);
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() }, { merge: true });
    }
    return safeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `channelGroups/${safeId}`);
  }
}

export async function updateChannelGroupLock(
  group: ChannelGroup,
  isLocked: boolean,
  passwordSalt = '',
  passwordHash = ''
): Promise<void> {
  const ref = doc(db, 'channelGroups', group.id);
  try {
    await updateDoc(ref, {
      name: group.name.trim().slice(0, 60),
      isLocked,
      passwordSalt: isLocked ? passwordSalt.slice(0, 64) : '',
      passwordHash: isLocked ? passwordHash.slice(0, 128) : '',
      orderIndex: Math.max(0, Math.min(9999, Math.round(group.orderIndex))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `channelGroups/${group.id}`);
  }
}

export async function ensureChannelGroupsExist(
  names: string[],
  existingGroups: ChannelGroup[]
): Promise<number> {
  const existingNames = new Set(existingGroups.map((g) => g.name.trim().toLowerCase()));
  const uniqueToCreate: string[] = [];
  for (const raw of names) {
    const clean = raw.trim().slice(0, 60);
    if (!clean || /^\d+$/.test(clean)) continue;
    const key = clean.toLowerCase();
    if (!existingNames.has(key)) {
      existingNames.add(key);
      uniqueToCreate.push(clean);
    }
  }
  if (uniqueToCreate.length === 0) return 0;

  const baseOrder = existingGroups.length
    ? Math.max(...existingGroups.map((g) => g.orderIndex)) + 1
    : 0;
  let created = 0;
  for (let i = 0; i < uniqueToCreate.length; i += 400) {
    const chunk = uniqueToCreate.slice(i, i + 400);
    const batch = writeBatch(db);
    chunk.forEach((name, idx) => {
      const id = slugifyGroupId(name);
      batch.set(doc(db, 'channelGroups', id), {
        name,
        isLocked: false,
        passwordSalt: '',
        passwordHash: '',
        orderIndex: Math.min(9999, baseOrder + i + idx),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    try {
      await batch.commit();
      created += chunk.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'channelGroups');
    }
  }
  return created;
}

export async function removeChannelGroup(groupId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'channelGroups', groupId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `channelGroups/${groupId}`);
  }
}
