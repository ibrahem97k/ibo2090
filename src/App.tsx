import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  ArrowUpDown,
  Clapperboard,
  Film,
  KeyRound,
  Settings,
  Tv,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivationView } from './components/ActivationView';
import { AdminView } from './components/AdminView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GroupUnlockModal } from './components/GroupUnlockModal';
import { KurdistanFlag, KurdistanRibbon } from './components/KurdistanFlag';
import { LiveChannelsView } from './components/LiveChannelsView';
import { LiveClock } from './components/LiveClock';
import { MediaLibraryView } from './components/MediaLibraryView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PlayerOverlay } from './components/PlayerOverlay';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ReorderView } from './components/ReorderView';
import { LEGACY_SEED_CHANNEL_IDS, SEED_MEDIA } from './data/seedData';
import { auth, googleProvider } from './firebase';
import {
  deleteChannelsByIds,
  loadDevicePref,
  pingPresence,
  redeemActivationCode,
  removePresence,
  saveDevicePref,
  subscribeChannelGroups,
  subscribeChannelPacks,
  subscribeChannels,
  subscribeDeviceRecord,
  subscribeMedia,
} from './services/iptvStore';
import {
  ADMIN_EMAIL,
  type AppView,
  type Channel,
  type ChannelGroup,
  type DeviceRecord,
  type Episode,
  type MediaItem,
  type MultiViewLayout,
  SUPPORT_PHONE,
} from './types';
import { isGroupCurrentlyLocked } from './utils/groupLock';
import {
  applyChannelOrder,
  detectDeviceType,
  formatCategoryLabel,
  generateDeviceId,
  getRemainingDays,
  isDeviceActivationValid,
  moveItemInOrder,
} from './utils/iptvParser';

const STORAGE_DEVICE_ID = 'ibo_iptv_device_id';
const STORAGE_CHANNEL_ORDER = 'ibo_iptv_channel_order';
const STORAGE_FAVORITES = 'ibo_iptv_favorites';
const STORAGE_UNLOCKED_GROUPS = 'ibo_iptv_unlocked_groups';

function getOrCreateDeviceId(): string {
  try {
    const existing = window.localStorage.getItem(STORAGE_DEVICE_ID);
    if (existing && /^IBO-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(existing)) {
      return existing;
    }
    const created = generateDeviceId();
    window.localStorage.setItem(STORAGE_DEVICE_ID, created);
    return created;
  } catch {
    return generateDeviceId();
  }
}

function getOrCreateSessionId(): string {
  try {
    const key = 'ibo_iptv_session_id';
    const existing = window.sessionStorage.getItem(key);
    if (existing) return existing;
    const id = `sess_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
    window.sessionStorage.setItem(key, id);
    return id;
  } catch {
    return `sess_${Date.now()}`;
  }
}

function readLocalArray(key: string): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [view, setView] = useState<AppView>('live');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [deviceId] = useState<string>(() => getOrCreateDeviceId());
  const sessionIdRef = useRef<string>(getOrCreateSessionId());
  const deviceTypeRef = useRef(detectDeviceType(typeof navigator !== 'undefined' ? navigator.userAgent : ''));

  const [individualChannels, setIndividualChannels] = useState<Channel[]>([]);
  const [packedChannels, setPackedChannels] = useState<Channel[]>([]);
  const [channelPackIds, setChannelPackIds] = useState<string[]>([]);
  const [channelGroups, setChannelGroups] = useState<ChannelGroup[]>([]);
  const [unlockedGroupIds, setUnlockedGroupIds] = useState<Set<string>>(() => {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_UNLOCKED_GROUPS);
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
    } catch {
      return new Set();
    }
  });
  const [unlockModalGroup, setUnlockModalGroup] = useState<ChannelGroup | null>(null);
  const [lastUnlockedGroupName, setLastUnlockedGroupName] = useState<string | null>(null);
  const [mediaItems, setMediaItems] = useState<MediaItem[]>(SEED_MEDIA);
  const cleanedLegacyRef = useRef(false);
  const [channelOrder, setChannelOrder] = useState<string[]>(() =>
    readLocalArray(STORAGE_CHANNEL_ORDER)
  );
  const [favorites, setFavorites] = useState<string[]>(() => readLocalArray(STORAGE_FAVORITES));
  const [deviceRecord, setDeviceRecord] = useState<DeviceRecord | null>(null);

  const [activeChannel, setActiveChannel] = useState<Channel | null>(null);
  const [playerInitialLayout, setPlayerInitialLayout] = useState<MultiViewLayout>(1);
  const [activeMedia, setActiveMedia] = useState<{ item: MediaItem; episode?: Episode } | null>(
    null
  );
  const [lockNotice, setLockNotice] = useState<'expired' | 'unactivated' | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Re-evaluate expiration every 30s so expired codes lock out automatically mid-session
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const rawChannels = useMemo(
    () =>
      individualChannels.length === 0
        ? packedChannels
        : packedChannels.length === 0
          ? individualChannels
          : [...individualChannels, ...packedChannels],
    [individualChannels, packedChannels]
  );

  // Ordered channels per device
  const orderedChannels = useMemo(
    () => applyChannelOrder(rawChannels, channelOrder),
    [rawChannels, channelOrder]
  );

  const lockedGroupNamesSet = useMemo(() => {
    const set = new Set<string>();
    for (const grp of channelGroups) {
      if (grp.isLocked && !unlockedGroupIds.has(grp.id)) {
        set.add(grp.name.trim().toLowerCase());
      }
    }
    return set;
  }, [channelGroups, unlockedGroupIds]);

  // Exclude channels belonging to locked groups until unlocked for this session (O(1) per channel)
  const unlockedChannels = useMemo(
    () =>
      lockedGroupNamesSet.size === 0
        ? orderedChannels
        : orderedChannels.filter(
            (ch) => !lockedGroupNamesSet.has(formatCategoryLabel(ch.category).toLowerCase())
          ),
    [orderedChannels, lockedGroupNamesSet]
  );

  const isAdminUser = Boolean(
    user?.email && user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );
  const isActivated = deviceRecord
    ? isDeviceActivationValid(deviceRecord.expiresAt, deviceRecord.status, new Date(nowMs))
    : false;
  const isExpired = Boolean(deviceRecord && !isActivated);
  const canWatch = isActivated || isAdminUser;
  const remainingDays = deviceRecord
    ? getRemainingDays(deviceRecord.expiresAt, new Date(nowMs))
    : 0;

  // Immediately kick viewer out of active player if their code expires or is revoked
  useEffect(() => {
    if (!canWatch && (activeChannel || activeMedia)) {
      setActiveChannel(null);
      setActiveMedia(null);
      setLockNotice(isExpired ? 'expired' : 'unactivated');
      setView('activate');
    }
  }, [canWatch, activeChannel, activeMedia, isExpired]);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Real-time public Firestore catalog sync — subscribes ONCE per session so auth changes never re-download 15k+ channels
  useEffect(() => {
    const unsubChannels = subscribeChannels((cloudChannels) => {
      const userChannels = cloudChannels.filter(
        (ch) => !LEGACY_SEED_CHANNEL_IDS.has(ch.id)
      );
      setIndividualChannels(userChannels);
    });
    const unsubPacks = subscribeChannelPacks((unpacked, packIds) => {
      setPackedChannels(unpacked);
      setChannelPackIds(packIds);
    });
    const unsubGroups = subscribeChannelGroups((cloudGroups) => {
      setChannelGroups(cloudGroups);
    });
    const unsubMedia = subscribeMedia((cloudMedia) => {
      if (cloudMedia.length > 0) {
        setMediaItems(cloudMedia);
      }
    });
    return () => {
      unsubChannels();
      unsubPacks();
      unsubGroups();
      unsubMedia();
    };
  }, []);

  // Per-device activation subscription
  useEffect(() => {
    return subscribeDeviceRecord(deviceId, (rec) => {
      setDeviceRecord(rec);
    });
  }, [deviceId]);

  // One-time admin cleanup for any legacy demo channels
  useEffect(() => {
    const isAdmin =
      user?.email && user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
    if (!isAdmin || cleanedLegacyRef.current || individualChannels.length === 0) return;
    const legacyIds = individualChannels
      .filter((ch) => LEGACY_SEED_CHANNEL_IDS.has(ch.id))
      .map((ch) => ch.id);
    if (legacyIds.length > 0) {
      cleanedLegacyRef.current = true;
      void deleteChannelsByIds(legacyIds).catch((err) => {
        cleanedLegacyRef.current = false;
        console.warn('Could not clean legacy demo channels:', err);
      });
    }
  }, [user, individualChannels]);

  // Load saved per-device channel ordering from cloud once on mount
  useEffect(() => {
    let active = true;
    void loadDevicePref(deviceId).then((pref) => {
      if (!active || !pref) return;
      if (pref.channelOrder.length > 0) {
        setChannelOrder(pref.channelOrder);
        try {
          window.localStorage.setItem(STORAGE_CHANNEL_ORDER, JSON.stringify(pref.channelOrder));
        } catch {
          // Ignore storage failure
        }
      }
      if (pref.favorites.length > 0) {
        setFavorites(pref.favorites);
        try {
          window.localStorage.setItem(STORAGE_FAVORITES, JSON.stringify(pref.favorites));
        } catch {
          // Ignore storage failure
        }
      }
    });
    return () => {
      active = false;
    };
  }, [deviceId]);

  // Live online viewer presence heartbeat (120s cadence, skips background tabs to protect quota under heavy traffic)
  useEffect(() => {
    const sid = sessionIdRef.current;
    const dtype = deviceTypeRef.current;
    const sendPing = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void pingPresence(sid, dtype, view, deviceId);
    };
    sendPing();
    const timer = window.setInterval(sendPing, 120000);
    const onUnload = () => {
      void removePresence(sid);
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [view, deviceId]);

  const handleMoveChannel = useCallback(
    (channelId: string, direction: 'up' | 'down') => {
      const currentIds = orderedChannels.map((c) => c.id);
      const nextIds = moveItemInOrder(currentIds, channelId, direction);
      setChannelOrder(nextIds);
      try {
        window.localStorage.setItem(STORAGE_CHANNEL_ORDER, JSON.stringify(nextIds));
      } catch {
        // Ignore storage failure
      }
    },
    [orderedChannels]
  );

  const handleResetOrder = useCallback(() => {
    setChannelOrder([]);
    try {
      window.localStorage.removeItem(STORAGE_CHANNEL_ORDER);
    } catch {
      // Ignore
    }
    void saveDevicePref(deviceId, [], favorites);
  }, [deviceId, favorites]);

  const handleToggleFavorite = useCallback(
    (channelId: string) => {
      setFavorites((prev) => {
        const next = prev.includes(channelId)
          ? prev.filter((id) => id !== channelId)
          : [...prev, channelId];
        try {
          window.localStorage.setItem(STORAGE_FAVORITES, JSON.stringify(next));
        } catch {
          // Ignore
        }
        void saveDevicePref(deviceId, channelOrder, next);
        return next;
      });
    },
    [deviceId, channelOrder]
  );

  const handleSaveOrderToCloud = useCallback(async () => {
    const ids = orderedChannels.map((c) => c.id);
    setChannelOrder(ids);
    await saveDevicePref(deviceId, ids, favorites);
  }, [deviceId, orderedChannels, favorites]);

  const handleRedeemCode = useCallback(
    async (code: string) => {
      const rec = await redeemActivationCode(code, deviceId, deviceTypeRef.current);
      setDeviceRecord(rec);
      setLockNotice(null);
    },
    [deviceId]
  );

  const handleUnlockGroup = useCallback(
    (groupId: string) => {
      const matched = channelGroups.find((g) => g.id === groupId);
      setUnlockedGroupIds((prev) => {
        const next = new Set(prev);
        next.add(groupId);
        try {
          window.sessionStorage.setItem(STORAGE_UNLOCKED_GROUPS, JSON.stringify(Array.from(next)));
        } catch {
          // Ignore storage failure
        }
        return next;
      });
      setUnlockModalGroup(null);
      if (matched) {
        setLastUnlockedGroupName(matched.name);
      }
    },
    [channelGroups]
  );

  const isMobileBrowser = () => {
    if (typeof window === 'undefined') return false;
    const ua = navigator.userAgent || '';
    if (/iphone|ipod|android.*mobile|windows phone|mobile/i.test(ua)) return true;
    return Math.min(window.innerWidth, window.innerHeight) < 640;
  };

  const handleWatchChannel = (channel: Channel, layout: MultiViewLayout = 1) => {
    const locked = isGroupCurrentlyLocked(
      formatCategoryLabel(channel.category),
      channelGroups,
      unlockedGroupIds
    );
    if (locked) {
      setUnlockModalGroup(locked);
      return;
    }
    if (!canWatch) {
      setActiveChannel(null);
      setActiveMedia(null);
      setLockNotice(isExpired ? 'expired' : 'unactivated');
      setView('activate');
      return;
    }
    setActiveMedia(null);
    setPlayerInitialLayout(layout);
    setActiveChannel(channel);
    if (!isMobileBrowser() && typeof document !== 'undefined' && !document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  };

  const handleWatchMedia = (item: MediaItem, episode?: Episode) => {
    if (!canWatch) {
      setActiveChannel(null);
      setActiveMedia(null);
      setLockNotice(isExpired ? 'expired' : 'unactivated');
      setView('activate');
      return;
    }
    setActiveChannel(null);
    setActiveMedia({ item, episode: episode || item.episodes[0] });
    if (!isMobileBrowser() && typeof document !== 'undefined' && !document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  };

  const primaryNav: { key: AppView; label: string; shortLabel: string; icon: typeof Tv }[] = [
    { key: 'live', label: 'کەنالەکان', shortLabel: 'کەنال', icon: Tv },
    { key: 'movies', label: 'فیلمەکان', shortLabel: 'فیلم', icon: Film },
    { key: 'series', label: 'دراماکان', shortLabel: 'دراما', icon: Clapperboard },
    { key: 'reorder', label: 'ڕێکخستن', shortLabel: 'ڕیزبەندی', icon: ArrowUpDown },
  ];

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#090B0E] text-[#F4F5F7] flex flex-col">
        {/* Sticky Top Navigation Header with Kurdistan Flag Ribbon */}
        <header className="sticky top-0 z-30 bg-[#090B0E]/92 backdrop-blur-md border-b border-white/8">
          <KurdistanRibbon />
          <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-4">
            {/* Brand Wordmark + New IBO IPTV App Icon (RTL start = right edge) */}
            <button
              type="button"
              dir="ltr"
              onClick={() => setView('live')}
              className="flex items-center gap-2.5 text-lg sm:text-xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity"
            >
              <img
                src="/assets/ibo-iptv-logo.png"
                alt="IBO IPTV"
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg object-cover ring-1 ring-[#E5A93B]/40 shrink-0"
              />
              <span>
                IBO <span className="text-[#E5A93B]">IPTV 4K</span>
              </span>
            </button>

            {/* Desktop Center Horizontal Navigation */}
            <nav
              aria-label="گەڕانی سەرەکی"
              className="hidden md:flex items-center gap-1 lg:gap-2"
            >
              {primaryNav.map((item) => {
                const active = view === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setView(item.key)}
                    className={`relative px-3.5 lg:px-4 h-16 inline-flex items-center text-sm font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      active ? 'text-[#E5A93B]' : 'text-neutral-300 hover:text-white'
                    }`}
                  >
                    <span>{item.label}</span>
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 inset-x-3 h-[2px] rounded-t-full bg-[#E5A93B]"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Right-end / RTL-end Actions: Clock, Activate CTA, Admin Gear */}
            <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
              <LiveClock className="hidden lg:flex" />

              <button
                type="button"
                onClick={() => setView('activate')}
                className={`min-h-[38px] sm:min-h-[40px] px-4 sm:px-5 rounded-xl font-bold text-xs sm:text-sm whitespace-nowrap shrink-0 transition-colors ${
                  isActivated
                    ? 'bg-[#E5A93B]/15 text-[#F0B84D] border border-[#E5A93B]/35 hover:bg-[#E5A93B]/25'
                    : isExpired
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-500/35 hover:bg-rose-500/30'
                      : 'bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E]'
                }`}
              >
                {isActivated ? `چالاکە (${remainingDays} ڕ)` : isExpired ? 'بەسەرچووە' : 'چالاککردن'}
              </button>

              <button
                type="button"
                onClick={() => setView('admin')}
                aria-label="پانێڵی بەڕێوەبەر"
                className={`min-w-[38px] min-h-[38px] sm:min-w-[40px] sm:min-h-[40px] rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                  view === 'admin'
                    ? 'bg-[#E5A93B]/15 border-[#E5A93B] text-[#E5A93B]'
                    : 'bg-[#111419] border-white/12 text-neutral-300 hover:text-white hover:border-white/25'
                }`}
              >
                <Settings className="w-[18px] h-[18px]" />
              </button>
            </div>
          </div>
        </header>

        {/* Main Viewport Canvas */}
        <div className="flex-1 min-w-0 flex flex-col pb-20 md:pb-0">
          <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 lg:py-7">
            {/* Mobile / Tablet Clock & Device ID Strip (matching reference layout) */}
            <div className="lg:hidden flex items-center justify-between gap-2 mb-4 pb-3 border-b border-white/8 text-xs">
              <LiveClock />
              <span className="font-mono tabular-nums text-neutral-400" dir="ltr">
                {deviceId}
              </span>
            </div>

            {view === 'live' && (
              <LiveChannelsView
                channels={orderedChannels}
                groups={channelGroups}
                unlockedGroupIds={unlockedGroupIds}
                lastUnlockedGroupName={lastUnlockedGroupName}
                onClearLastUnlockedGroup={() => setLastUnlockedGroupName(null)}
                onRequestUnlockGroup={(grp) => setUnlockModalGroup(grp)}
                favorites={favorites}
                isActivated={isActivated}
                canWatch={canWatch}
                isExpired={isExpired}
                remainingDays={remainingDays}
                onWatchChannel={(ch) => handleWatchChannel(ch, 1)}
                onWatchMultiView={() => {
                  if (unlockedChannels[0]) handleWatchChannel(unlockedChannels[0], 4);
                }}
                onToggleFavorite={handleToggleFavorite}
                onGoToReorder={() => setView('reorder')}
                onGoToActivate={() => setView('activate')}
                onGoToAdmin={() => setView('admin')}
              />
            )}

            {view === 'movies' && (
              <MediaLibraryView
                items={mediaItems}
                filterType="movie"
                canWatch={canWatch}
                onWatchMedia={handleWatchMedia}
              />
            )}

            {view === 'series' && (
              <MediaLibraryView
                items={mediaItems}
                filterType="series"
                canWatch={canWatch}
                onWatchMedia={handleWatchMedia}
              />
            )}

            {view === 'reorder' && (
              <ReorderView
                channels={unlockedChannels}
                favorites={favorites}
                isActivated={isActivated}
                onMoveChannel={handleMoveChannel}
                onResetOrder={handleResetOrder}
                onToggleFavorite={handleToggleFavorite}
                onSaveToCloud={handleSaveOrderToCloud}
                onGoToActivate={() => setView('activate')}
              />
            )}

            {view === 'activate' && (
              <ActivationView
                deviceId={deviceId}
                deviceRecord={deviceRecord}
                lockReason={lockNotice}
                onRedeemCode={handleRedeemCode}
              />
            )}

            {view === 'admin' && (
              <AdminView
                user={user}
                authReady={authReady}
                channels={orderedChannels}
                channelPackIds={channelPackIds}
                groups={channelGroups}
                media={mediaItems}
                onSignIn={async () => {
                  await signInWithPopup(auth, googleProvider);
                }}
                onSignOut={async () => {
                  await signOut(auth);
                }}
              />
            )}
          </main>

          {/* Quiet Desktop Footer */}
          <footer className="hidden md:block border-t border-white/8 mt-auto bg-[#090B0E]">
            <div className="max-w-[1380px] mx-auto px-6 lg:px-8 py-4 flex items-center justify-between gap-4 text-xs text-neutral-400">
              <div className="flex items-center gap-3">
                <KurdistanFlag size="xs" />
                <span className="font-bold text-neutral-200">
                  IBO <span className="text-[#E5A93B]">IPTV 4K</span>
                </span>
                <span aria-hidden="true">·</span>
                <span>پەخشی ڕاستەوخۆ بۆ مۆبایل، Smart TV و کۆمپیوتەر</span>
              </div>
              <div className="flex items-center gap-4">
                <PWAInstallButton variant="primary" />
                <span>
                  پشتگیری:{' '}
                  <a
                    href={`tel:${SUPPORT_PHONE}`}
                    dir="ltr"
                    className="font-mono tabular-nums text-[#E5A93B] hover:underline"
                  >
                    {SUPPORT_PHONE}
                  </a>
                </span>
                <button
                  type="button"
                  onClick={() => setView('activate')}
                  className="inline-flex items-center gap-1 hover:text-white transition-colors whitespace-nowrap"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  چالاککردن
                </button>
              </div>
            </div>
          </footer>
        </div>

        {/* Mobile Fixed Bottom Tab Bar (62px height, 4 tabs only) */}
        <nav
          aria-label="گەڕانی مۆبایل"
          className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[#090B0E]/96 backdrop-blur-md border-t border-white/10 grid grid-cols-4 h-[62px]"
        >
          {primaryNav.map((item) => {
            const Icon = item.icon;
            const active = view === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setView(item.key)}
                className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${
                  active ? 'text-[#E5A93B]' : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>

        {/* Fullscreen Smart TV Player + Satellite OK Guide Overlay */}
        {canWatch && (activeChannel || activeMedia) && (
          <PlayerOverlay
            key={activeMedia ? 'media' : `live-${playerInitialLayout}`}
            activeChannel={activeChannel}
            activeMedia={activeMedia}
            initialLayout={playerInitialLayout}
            channels={unlockedChannels}
            favorites={favorites}
            onSelectChannel={(ch) => {
              if (!canWatch) {
                setActiveChannel(null);
                setActiveMedia(null);
                setLockNotice(isExpired ? 'expired' : 'unactivated');
                setView('activate');
                return;
              }
              setActiveMedia(null);
              setActiveChannel(ch);
            }}
            onSelectEpisode={(item, ep) => {
              if (!canWatch) {
                setActiveChannel(null);
                setActiveMedia(null);
                setLockNotice(isExpired ? 'expired' : 'unactivated');
                setView('activate');
                return;
              }
              setActiveMedia({ item, episode: ep });
            }}
            onToggleFavorite={handleToggleFavorite}
            onClose={() => {
              setActiveChannel(null);
              setActiveMedia(null);
              if (typeof document !== 'undefined' && document.fullscreenElement) {
                document.exitFullscreen?.().catch(() => {});
              }
            }}
          />
        )}

        {unlockModalGroup && (
          <GroupUnlockModal
            group={unlockModalGroup}
            onUnlock={handleUnlockGroup}
            onClose={() => setUnlockModalGroup(null)}
          />
        )}

        <OfflineIndicator />
      </div>
    </ErrorBoundary>
  );
}
