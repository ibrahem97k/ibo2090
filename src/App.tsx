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
  subscribeChannels,
  subscribeDeviceRecord,
  subscribeMedia,
} from './services/iptvStore';
import {
  ADMIN_EMAIL,
  type AppView,
  type Channel,
  type DeviceRecord,
  type Episode,
  type MediaItem,
  type MultiViewLayout,
  SUPPORT_PHONE,
} from './types';
import {
  applyChannelOrder,
  detectDeviceType,
  generateDeviceId,
  getRemainingDays,
  isDeviceActivationValid,
  moveItemInOrder,
} from './utils/iptvParser';

const STORAGE_DEVICE_ID = 'ibo_iptv_device_id';
const STORAGE_CHANNEL_ORDER = 'ibo_iptv_channel_order';
const STORAGE_FAVORITES = 'ibo_iptv_favorites';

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

  const [rawChannels, setRawChannels] = useState<Channel[]>([]);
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

  // Ordered channels per device
  const orderedChannels = useMemo(
    () => applyChannelOrder(rawChannels, channelOrder),
    [rawChannels, channelOrder]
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

  // Real-time Firestore channel + media sync (excludes legacy pre-added demo channels)
  useEffect(() => {
    const unsubChannels = subscribeChannels((cloudChannels) => {
      const userChannels = cloudChannels.filter(
        (ch) => !LEGACY_SEED_CHANNEL_IDS.has(ch.id)
      );
      setRawChannels(userChannels);

      // If admin is signed in and legacy demo channels still exist in Firestore, delete them once
      const isAdmin =
        user?.email && user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
      if (isAdmin && !cleanedLegacyRef.current) {
        const legacyIds = cloudChannels
          .filter((ch) => LEGACY_SEED_CHANNEL_IDS.has(ch.id))
          .map((ch) => ch.id);
        if (legacyIds.length > 0) {
          cleanedLegacyRef.current = true;
          void deleteChannelsByIds(legacyIds).catch((err) => {
            cleanedLegacyRef.current = false;
            console.warn('Could not clean legacy demo channels:', err);
          });
        }
      }
    });
    const unsubMedia = subscribeMedia((cloudMedia) => {
      if (cloudMedia.length > 0) {
        setMediaItems(cloudMedia);
      }
    });
    const unsubDevice = subscribeDeviceRecord(deviceId, (rec) => {
      setDeviceRecord(rec);
    });
    return () => {
      unsubChannels();
      unsubMedia();
      unsubDevice();
    };
  }, [deviceId, user]);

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

  // Live online viewer presence heartbeat (60s cadence, quota-safe)
  useEffect(() => {
    const sid = sessionIdRef.current;
    const dtype = deviceTypeRef.current;
    const sendPing = () => {
      void pingPresence(sid, dtype, view, deviceId);
    };
    sendPing();
    const timer = window.setInterval(sendPing, 60000);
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

  const handleWatchChannel = (channel: Channel, layout: MultiViewLayout = 1) => {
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
  };

  const navItems: { key: AppView; label: string; shortLabel: string; icon: typeof Tv }[] = [
    { key: 'live', label: 'کەنالەکان', shortLabel: 'کەنال', icon: Tv },
    { key: 'movies', label: 'فیلمەکان', shortLabel: 'فیلم', icon: Film },
    { key: 'series', label: 'دراماکان', shortLabel: 'دراما', icon: Clapperboard },
    { key: 'reorder', label: 'ڕێکخستن', shortLabel: 'ڕیزبەندی', icon: ArrowUpDown },
  ];

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#090B0E] text-[#F4F5F7] flex flex-col pb-20 md:pb-0">
        {/* Top Bar Contract: Brand Wordmark | 4 Single-Line Nav Links | Primary Action */}
        <header className="sticky top-0 z-30 bg-[#090B0E]/90 backdrop-blur-md border-b border-white/8">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
            {/* Zone 1: Brand Wordmark */}
            <button
              type="button"
              dir="ltr"
              onClick={() => setView('live')}
              className="text-lg sm:text-xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 flex items-center gap-1.5"
            >
              <span>IBO</span>
              <span className="text-[#E5A93B]">IPTV 4K</span>
            </button>

            {/* Zone 2: Desktop Single-Line Navigation Links */}
            <nav
              className="hidden md:flex items-center gap-6 text-sm font-medium text-neutral-300"
              aria-label="سەرەکی"
            >
              {navItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setView(item.key)}
                  className={`py-1.5 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                    view === item.key
                      ? 'text-white border-[#E5A93B]'
                      : 'border-transparent hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>

            {/* Zone 3: Clock & Primary Action */}
            <div className="flex items-center gap-3 shrink-0">
              <div className="hidden lg:block">
                <LiveClock />
              </div>
              <button
                type="button"
                onClick={() => setView('activate')}
                className="min-h-[40px] px-4 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E] font-bold text-xs whitespace-nowrap shrink-0 transition-colors"
              >
                {isActivated ? `چالاکە (${remainingDays}ڕ)` : isExpired ? 'بەسەرچووە' : 'چالاککردن'}
              </button>
              <button
                type="button"
                onClick={() => setView('admin')}
                aria-label="پانێڵی بەڕێوەبەر"
                className={`min-w-[40px] min-h-[40px] rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                  view === 'admin'
                    ? 'bg-white/15 border-[#E5A93B] text-[#E5A93B]'
                    : 'bg-[#111419] border-white/10 text-neutral-300 hover:text-white'
                }`}
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6 sm:py-8">
          {/* Mobile clock strip */}
          <div className="lg:hidden flex items-center justify-between mb-4 pb-3 border-b border-white/5 text-xs">
            <LiveClock />
            <span className="font-mono text-neutral-400" dir="ltr">
              {deviceId}
            </span>
          </div>

          {view === 'live' && (
            <LiveChannelsView
              channels={orderedChannels}
              favorites={favorites}
              isActivated={isActivated}
              canWatch={canWatch}
              isExpired={isExpired}
              remainingDays={remainingDays}
              onWatchChannel={(ch) => handleWatchChannel(ch, 1)}
              onWatchMultiView={() => {
                if (orderedChannels[0]) handleWatchChannel(orderedChannels[0], 4);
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
              channels={orderedChannels}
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

        {/* Quiet Footer */}
        <footer className="hidden md:block border-t border-white/8 mt-8">
          <div className="max-w-[1440px] mx-auto px-6 py-5 flex items-center justify-between text-xs text-neutral-400">
            <div className="flex items-center gap-3">
              <span className="font-bold text-neutral-200">IBO IPTV 4K</span>
              <span aria-hidden="true">·</span>
              <span>پەخشی ڕاستەوخۆ بۆ مۆبایل، Smart TV و کۆمپیوتەر</span>
            </div>
            <div className="flex items-center gap-4">
              <span>
                پشتگیری و ئیشتراک:{' '}
                <a
                  href={`tel:${SUPPORT_PHONE}`}
                  dir="ltr"
                  className="font-mono text-[#E5A93B] hover:underline"
                >
                  {SUPPORT_PHONE}
                </a>
              </span>
              <PWAInstallButton variant="primary" />
              <button
                type="button"
                onClick={() => setView('activate')}
                className="inline-flex items-center gap-1 hover:text-white transition-colors"
              >
                <KeyRound className="w-3.5 h-3.5" />
                چالاککردن
              </button>
            </div>
          </div>
        </footer>

        {/* Mobile Fixed Bottom Tab Bar */}
        <nav
          aria-label="گەڕانی مۆبایل"
          className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[#090B0E]/95 backdrop-blur-md border-t border-white/10 grid grid-cols-4 h-16"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = view === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setView(item.key)}
                className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
                  active ? 'text-[#E5A93B]' : 'text-neutral-400'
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
            channels={orderedChannels}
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
            }}
          />
        )}

        <OfflineIndicator />
      </div>
    </ErrorBoundary>
  );
}
