import type { User } from 'firebase/auth';
import {
  Film,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  Search,
  Trash2,
  Tv,
  Upload,
  Users,
} from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  deleteAllChannelPacks,
  deleteChannelsByIds,
  removeChannel,
  removeMediaItem,
  saveChannel,
  saveMediaItem,
  subscribeAdminActivationCodes,
  subscribeAdminDevices,
  subscribeAdminPresence,
} from '../services/iptvStore';
import { getMaxChannelNumber } from '../utils/channelPacker';
import {
  type ActivationCode,
  ADMIN_EMAIL,
  type Channel,
  CHANNEL_CATEGORIES,
  type ChannelGroup,
  type DeviceRecord,
  type Episode,
  type MediaItem,
  type MediaType,
  type PresenceSession,
  type QualityTier,
} from '../types';
import { AdminCodesPanel } from './AdminCodesPanel';
import { AdminGroupsPanel } from './AdminGroupsPanel';
import { AdminImportPanel } from './AdminImportPanel';
import { ChannelLogo } from './ChannelLogo';

interface AdminViewProps {
  user: User | null;
  authReady: boolean;
  channels: Channel[];
  channelPackIds: string[];
  groups: ChannelGroup[];
  media: MediaItem[];
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

type AdminTab = 'overview' | 'channels' | 'groups' | 'import' | 'media' | 'codes';

export function AdminView({
  user,
  authReady,
  channels,
  channelPackIds,
  groups,
  media,
  onSignIn,
  onSignOut,
}: AdminViewProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [onlineSessions, setOnlineSessions] = useState<PresenceSession[]>([]);
  const [codes, setCodes] = useState<ActivationCode[]>([]);
  const [devices, setDevices] = useState<DeviceRecord[]>([]);

  // Manual channel form state
  const [chTitle, setChTitle] = useState('');
  const [chStreamUrl, setChStreamUrl] = useState('');
  const [chLogoUrl, setChLogoUrl] = useState('');
  const [chCategory, setChCategory] = useState('کوردستان');
  const [chQuality, setChQuality] = useState<QualityTier>('4K');
  const [chFeedback, setChFeedback] = useState<string | null>(null);

  // Movie / Series form state
  const [medTitle, setMedTitle] = useState('');
  const [medType, setMedType] = useState<MediaType>('movie');
  const [medPoster, setMedPoster] = useState('');
  const [medStream, setMedStream] = useState('');
  const [medCategory, setMedCategory] = useState('فیلم و سینەما');
  const [medQuality, setMedQuality] = useState<QualityTier>('4K');
  const [medYear, setMedYear] = useState('2026');
  const [medRating, setMedRating] = useState('8.8');
  const [medDuration, setMedDuration] = useState('120 خولەک');
  const [medDesc, setMedDesc] = useState('');
  const [medEpisodesRaw, setMedEpisodesRaw] = useState('');
  const [medFeedback, setMedFeedback] = useState<string | null>(null);

  const [clearBusy, setClearBusy] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [chSearch, setChSearch] = useState('');
  const [chVisibleLimit, setChVisibleLimit] = useState(100);
  const adminLoadMoreRef = useRef<HTMLDivElement | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [unauthorizedHost, setUnauthorizedHost] = useState<string | null>(null);

  const isAdminUser = Boolean(
    user?.email && user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );

  const categoryOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const raw of [...CHANNEL_CATEGORIES.filter((c) => c !== 'هەمووی'), ...groups.map((g) => g.name)]) {
      const clean = raw.trim();
      const key = clean.toLowerCase();
      if (clean && !seen.has(key)) {
        seen.add(key);
        list.push(clean);
      }
    }
    return list;
  }, [groups]);

  const filteredAdminChannels = useMemo(() => {
    const q = chSearch.trim().toLowerCase();
    if (!q) return channels;
    return channels.filter(
      (ch) =>
        ch.title.toLowerCase().includes(q) ||
        ch.category.toLowerCase().includes(q) ||
        String(ch.channelNumber).includes(q)
    );
  }, [channels, chSearch]);

  const visibleAdminChannels = useMemo(
    () => filteredAdminChannels.slice(0, chVisibleLimit),
    [filteredAdminChannels, chVisibleLimit]
  );

  useEffect(() => {
    if (activeTab !== 'channels') return;
    if (chVisibleLimit >= filteredAdminChannels.length) return;
    const node = adminLoadMoreRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setChVisibleLimit((n) => Math.min(filteredAdminChannels.length, n + 150));
        }
      },
      { rootMargin: '400px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [activeTab, chVisibleLimit, filteredAdminChannels.length]);

  const handleSignInClick = async () => {
    setAuthError(null);
    setUnauthorizedHost(null);
    setAuthBusy(true);
    try {
      await onSignIn();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      if (code === 'auth/unauthorized-domain') {
        setUnauthorizedHost(host);
        setAuthError(
          `ئەم دۆمەینە (${host}) لە پڕۆژەی دروستی Firebase (${firebaseConfig.projectId}) ڕێگەی پێنەدراوە.`
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          'وێبگەڕەکەت پەنجەرەی چوونەژوورەوەی بلۆک کردووە (Popup blocked). تکایە ڕێگە بە popup بدە و دووبارە هەوڵ بدە.'
        );
      } else if (code === 'auth/popup-closed-by-user') {
        setAuthError('پەنجەرەی چوونەژوورەوە داخرا پێش تەواوبوون.');
      } else {
        setAuthError(
          `نەتوانرا بچیتە ژوورەوە (${code || 'unknown'}). دڵنیابە هەژماری Google و ئینتەرنێتەکەت چالاکن.`
        );
      }
    } finally {
      setAuthBusy(false);
    }
  };

  useEffect(() => {
    if (!authReady || !isAdminUser) return;
    const unsubPresence = subscribeAdminPresence(setOnlineSessions);
    const unsubCodes = subscribeAdminActivationCodes(setCodes);
    const unsubDevices = subscribeAdminDevices(setDevices);
    return () => {
      unsubPresence();
      unsubCodes();
      unsubDevices();
    };
  }, [authReady, isAdminUser]);

  if (!authReady) {
    return (
      <div className="bg-[#111419] border border-white/10 rounded-2xl p-12 text-center text-sm text-neutral-400">
        چاوەڕوانی ناسینەوەی هەژمار...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-md mx-auto my-12 bg-[#111419] border border-white/10 rounded-2xl p-8 text-center space-y-5">
        <div className="w-12 h-12 rounded-xl bg-[#E5A93B]/15 text-[#E5A93B] mx-auto flex items-center justify-center">
          <KeyRound className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-extrabold text-white">پانێڵی بەڕێوەبەری IBO IPTV 4K</h1>
          <p className="text-xs text-neutral-400 leading-relaxed">
            بۆ زیادکردنی کەنال و فیلم و دراما، دروستکردنی کۆدی چالاککردن و بینینی ژمارەی بینەرانی
            سەرهێڵ، بە هەژماری Google ی بەڕێوەبەر بچۆ ژوورەوە.
          </p>
        </div>
        {authError && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3.5 text-xs text-red-300 leading-relaxed text-right space-y-2.5">
            <p>{authError}</p>
            {unauthorizedHost && (
              <div className="space-y-2 pt-1 border-t border-red-500/20">
                <p className="text-neutral-200">
                  دڵنیابە پڕۆژەکە{' '}
                  <strong dir="ltr" className="font-mono text-[#E5A93B]">
                    {firebaseConfig.projectId}
                  </strong>{' '}
                  ـە، پاشان <span dir="ltr" className="font-mono text-white">{unauthorizedHost}</span>{' '}
                  لە بەشی Authorized domains زیاد بکە.
                </p>
                <a
                  href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center w-full min-h-[38px] px-3 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-white font-semibold transition-colors"
                >
                  کردنەوەی پڕۆژەی دروست لە Firebase
                </a>
              </div>
            )}
          </div>
        )}
        <button
          type="button"
          disabled={authBusy}
          onClick={() => void handleSignInClick()}
          className="w-full min-h-[48px] rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] disabled:opacity-60 text-[#090B0E] font-bold text-sm transition-colors"
        >
          {authBusy ? 'چاوەڕوانبە...' : 'چوونەژوورەوە بە Google'}
        </button>
      </div>
    );
  }

  if (!isAdminUser) {
    return (
      <div className="max-w-md mx-auto my-12 bg-[#111419] border border-red-500/30 rounded-2xl p-8 text-center space-y-4">
        <h1 className="text-lg font-bold text-white">دەسەڵاتت نییە بۆ ئەم بەشە</h1>
        <p className="text-xs text-neutral-400">
          تەنها هەژماری بەڕێوەبەر دەتوانێت دەستکاری کەنال و کۆدەکان بکات. ئێستا تۆ بە{' '}
          <span className="font-mono text-white" dir="ltr">{user.email}</span> چوویتەتە ژوورەوە.
        </p>
        <button
          type="button"
          onClick={() => void onSignOut()}
          className="min-h-[42px] px-5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold"
        >
          چوونەدەرەوە
        </button>
      </div>
    );
  }

  const handleAddChannel = async (e: FormEvent) => {
    e.preventDefault();
    setChFeedback(null);
    if (!chTitle.trim() || !chStreamUrl.trim()) {
      setChFeedback('تکایە ناوی کەنال و لینکی پەخش بنووسە.');
      return;
    }
    const nextNum = channels.length ? getMaxChannelNumber(channels) + 1 : 1;
    try {
      await saveChannel({
        title: chTitle,
        channelNumber: nextNum,
        streamUrl: chStreamUrl,
        logoUrl: chLogoUrl,
        category: chCategory,
        quality: chQuality,
        sourceType: 'manual',
        isActive: true,
        orderIndex: nextNum,
      });
      setChTitle('');
      setChStreamUrl('');
      setChLogoUrl('');
      setChFeedback('کەنالەکە پاشەکەوت کرا و ڕاستەوخۆ بۆ هەموو ئامێرە چالاککراوەکان زیاد بوو!');
    } catch (err) {
      setChFeedback(err instanceof Error ? err.message : 'هەڵە لە زیادکردنی کەنال');
    }
  };

  const handleAddMedia = async (e: FormEvent) => {
    e.preventDefault();
    setMedFeedback(null);
    if (!medTitle.trim()) {
      setMedFeedback('تکایە ناوی فیلم یان دراما بنووسە.');
      return;
    }
    const parsedEpisodes: Episode[] =
      medType === 'series' && medEpisodesRaw.trim()
        ? medEpisodesRaw
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
            .map((line, i) => {
              const parts = line.split('|').map((p) => p.trim());
              return {
                number: i + 1,
                title: parts[0] || `ئەڵقەی ${i + 1}`,
                streamUrl: parts[1] || medStream.trim(),
                duration: parts[2] || '45 خولەک',
              };
            })
            .filter((ep) => ep.streamUrl.length > 3)
        : [];

    try {
      await saveMediaItem({
        title: medTitle,
        type: medType,
        posterUrl: medPoster,
        backdropUrl: medPoster,
        streamUrl: medStream,
        category: medCategory,
        quality: medQuality,
        year: Number(medYear) || 2026,
        rating: medRating,
        duration: medDuration,
        description: medDesc,
        episodesCount: parsedEpisodes.length,
        episodes: parsedEpisodes,
        isFeatured: true,
      });
      setMedTitle('');
      setMedPoster('');
      setMedStream('');
      setMedDesc('');
      setMedEpisodesRaw('');
      setMedFeedback('ناوەڕۆکەکە بە سەرکەوتوویی پاشەکەوت کرا!');
    } catch (err) {
      setMedFeedback(err instanceof Error ? err.message : 'هەڵە لە زیادکردنی ناوەڕۆک');
    }
  };

  const handleClearAllChannels = async () => {
    if (!channels.length && !channelPackIds.length) return;
    setClearBusy(true);
    try {
      const individualIds = channels
        .filter((c) => !c.id.includes('__'))
        .map((c) => c.id);
      const deletedIndividual = individualIds.length
        ? await deleteChannelsByIds(individualIds)
        : 0;
      const deletedPacks = channelPackIds.length
        ? await deleteAllChannelPacks(channelPackIds)
        : 0;
      setConfirmClearAll(false);
      setChFeedback(
        `${deletedIndividual} کەنالی تاک و ${deletedPacks} پاکێت (کۆی ${channels.length.toLocaleString('en-US')} کەنال) بە سەرکەوتوویی سڕانەوە.`
      );
    } catch (err) {
      setChFeedback(err instanceof Error ? err.message : 'هەڵە لە سڕینەوەی کەنالەکان');
    } finally {
      setClearBusy(false);
    }
  };

  const onlineTv = onlineSessions.filter((s) => s.deviceType === 'tv').length;
  const onlineMobile = onlineSessions.filter((s) => s.deviceType === 'mobile').length;
  const onlineDesktop = onlineSessions.filter((s) => s.deviceType === 'desktop').length;
  const activeDevicesCount = devices.filter((d) => d.status === 'active').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            پانێڵی بەڕێوەبەر — IBO IPTV 4K
          </h1>
          <p className="text-xs text-neutral-400 mt-1" dir="ltr">
            {user.email}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          {(channels.length > 0 || channelPackIds.length > 0) && !confirmClearAll && (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              className="min-h-[42px] px-4 rounded-xl bg-[#111419] border border-red-500/35 hover:bg-red-500/15 text-xs font-semibold text-red-300 inline-flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-4 h-4" />
              سڕینەوەی هەموو کەنالەکان
            </button>
          )}
          {confirmClearAll && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={clearBusy}
                onClick={() => void handleClearAllChannels()}
                className="min-h-[42px] px-4 rounded-xl bg-red-600 hover:bg-red-500 text-xs font-bold text-white whitespace-nowrap transition-colors"
              >
                {clearBusy ? 'دەسڕدرێتەوە...' : `دڵنیایت؟ (${channels.length.toLocaleString('en-US')})`}
              </button>
              <button
                type="button"
                disabled={clearBusy}
                onClick={() => setConfirmClearAll(false)}
                className="min-h-[42px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-neutral-200 transition-colors"
              >
                پاشگەزبوونەوە
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="min-h-[42px] px-4 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white inline-flex items-center gap-2 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            دەرچوون
          </button>
        </div>
      </div>

      {/* Admin Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {[
          { key: 'overview' as const, label: 'ئامار و بینەران', icon: Users },
          { key: 'channels' as const, label: `کەنالەکان (${channels.length})`, icon: Tv },
          { key: 'groups' as const, label: `کۆمەڵەکان و قوفڵ (${groups.length})`, icon: Lock },
          { key: 'import' as const, label: 'هاوردەکردن (Xtream / Forever / M3U)', icon: Upload },
          { key: 'media' as const, label: `فیلم و دراما (${media.length})`, icon: Film },
          { key: 'codes' as const, label: 'کۆدی چالاککردن و ئامێرەکان', icon: KeyRound },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`min-h-[42px] px-4 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
                activeTab === tab.key
                  ? 'bg-[#E5A93B] text-[#090B0E]'
                  : 'bg-[#111419] text-neutral-300 border border-white/10 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Overview & Live Online Viewer Count */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#111419] border border-[#E5A93B]/40 rounded-2xl p-5 space-y-1.5">
              <div className="text-xs text-[#E5A93B] font-medium">بینەرانی ئێستا لە سەر سایتەکە</div>
              <div
                data-testid="live-online-count"
                className="text-3xl font-extrabold font-mono tabular-nums text-white"
              >
                {onlineSessions.length}
              </div>
              <div className="text-xs text-neutral-400">
                Smart TV: {onlineTv} · مۆبایل: {onlineMobile} · PC: {onlineDesktop}
              </div>
            </div>

            <div className="bg-[#111419] border border-white/10 rounded-2xl p-5 space-y-1.5">
              <div className="text-xs text-neutral-400">ئامێرە چالاککراوەکان</div>
              <div className="text-3xl font-extrabold font-mono tabular-nums text-white">
                {activeDevicesCount}
              </div>
              <div className="text-xs text-neutral-400">لە کۆی {devices.length} ئامێر</div>
            </div>

            <div className="bg-[#111419] border border-white/10 rounded-2xl p-5 space-y-1.5">
              <div className="text-xs text-neutral-400">کەنالە پاشەکەوتکراوەکان</div>
              <div className="text-3xl font-extrabold font-mono tabular-nums text-white">
                {channels.length.toLocaleString('en-US')}
              </div>
              <div className="text-xs text-neutral-400">
                {channelPackIds.length > 0
                  ? `${channelPackIds.length} پاکێتی خێرا (پشتیوانی ١٠٠,٠٠٠+)`
                  : 'هاوکاتکراو لەگەڵ هەموو ئامێرەکان'}
              </div>
            </div>

            <div className="bg-[#111419] border border-white/10 rounded-2xl p-5 space-y-1.5">
              <div className="text-xs text-neutral-400">فیلم و درامای 4K</div>
              <div className="text-3xl font-extrabold font-mono tabular-nums text-white">
                {media.length}
              </div>
              <div className="text-xs text-neutral-400">کۆدی بەکارنەهێنراو: {codes.filter((c) => c.status === 'unused').length}</div>
            </div>
          </div>

          <div className="bg-[#111419] border border-white/10 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/10">
              <h2 className="text-sm font-bold text-white">بینەرە سەرهێڵەکانی ئێستا</h2>
            </div>
            <div className="divide-y divide-neutral-200/6">
              {onlineSessions.length === 0 ? (
                <div className="px-5 py-8 text-center text-xs text-neutral-500">
                  لەم چرکەیەدا هیچ دانیشتنێکی سەرهێڵی تر تۆمار نەکراوە.
                </div>
              ) : (
                onlineSessions.map((s) => (
                  <div key={s.sessionId} className="px-5 py-3 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[#E5A93B]" dir="ltr">
                        {s.deviceId || s.sessionId.slice(0, 10)}
                      </span>
                      <span className="text-neutral-300">
                        {s.deviceType === 'tv' ? 'Smart TV' : s.deviceType === 'mobile' ? 'مۆبایل' : 'کۆمپیوتەر'}
                      </span>
                    </div>
                    <span className="text-neutral-400">بەش: {s.currentView}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Manual Channel Manager */}
      {activeTab === 'channels' && (
        <div className="space-y-6">
          <form
            onSubmit={handleAddChannel}
            className="bg-[#111419] border border-white/10 rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-base font-bold text-white">زیادکردنی کەنالی نوێ بە دەست</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <input
                type="text"
                value={chTitle}
                onChange={(e) => setChTitle(e.target.value)}
                placeholder="ناوی کەنال (بۆ نموونە: IBO کوردستان 4K)"
                className="min-h-[44px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
              />
              <input
                type="url"
                dir="ltr"
                value={chStreamUrl}
                onChange={(e) => setChStreamUrl(e.target.value)}
                placeholder="https://stream.example.com/live.m3u8"
                className="min-h-[44px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm font-mono text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
              />
              <input
                type="url"
                dir="ltr"
                value={chLogoUrl}
                onChange={(e) => setChLogoUrl(e.target.value)}
                placeholder="لینکی لۆگۆ (ئارەزوومەندانە)"
                className="min-h-[44px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm font-mono text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
              />
              <select
                value={chCategory}
                onChange={(e) => setChCategory(e.target.value)}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white focus:border-[#E5A93B] focus:outline-none"
              >
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <select
                value={chQuality}
                onChange={(e) => setChQuality(e.target.value as QualityTier)}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white focus:border-[#E5A93B] focus:outline-none"
              >
                <option value="4K">4K UHD</option>
                <option value="FHD">FHD 1080p</option>
                <option value="HD">HD 720p</option>
                <option value="SD">SD</option>
              </select>
              <button
                type="submit"
                className="min-h-[44px] rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Plus className="w-4 h-4" />
                زیادکردن و پاشەکەوتکردن
              </button>
            </div>
            <p className="text-[11px] text-neutral-400">
              لینکی <span className="font-mono">http://</span> و <span className="font-mono">https://</span> (فۆرماتی <span className="font-mono">.m3u8</span> یان <span className="font-mono">.mp4</span>) ڕاستەوخۆ پشتگیری دەکرێن لە ڕێگەی پڕۆکسی ناوخۆییەوە.
            </p>
            {chFeedback && <p className="text-xs text-[#F0B84D]">{chFeedback}</p>}
          </form>

          <div className="bg-[#111419] border border-white/10 rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-neutral-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={chSearch}
                  onChange={(e) => {
                    setChSearch(e.target.value);
                    setChVisibleLimit(100);
                  }}
                  placeholder="گەڕان لە ناو کەنالەکان..."
                  className="w-full min-h-[42px] pr-10 pl-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
                />
              </div>
              <span className="text-xs font-mono tabular-nums text-neutral-400 shrink-0">
                {visibleAdminChannels.length.toLocaleString('en-US')} /{' '}
                {filteredAdminChannels.length.toLocaleString('en-US')}
              </span>
            </div>

            <div className="divide-y divide-neutral-200/6">
              {channels.length === 0 ? (
                <div className="px-4 py-10 text-center text-xs text-neutral-400">
                  هیچ کەنالێک نییە. لە سەرەوە یان لە بەشی هاوردەکردن کەنالەکانت زیاد بکە.
                </div>
              ) : filteredAdminChannels.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-neutral-400">
                  هیچ کەنالێک بەم ناوە نەدۆزرایەوە.
                </div>
              ) : (
                visibleAdminChannels.map((ch) => {
                  const isPacked = ch.id.includes('__');
                  return (
                    <div key={ch.id} className="px-4 py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <ChannelLogo
                          title={ch.title}
                          logoUrl={ch.logoUrl}
                          category={ch.category}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-white truncate">{ch.title}</div>
                          <div className="text-xs text-neutral-400 truncate">
                            {ch.category} · <span className="font-mono">{ch.quality}</span> · {ch.sourceType}
                          </div>
                        </div>
                      </div>
                      {isPacked ? (
                        <span className="px-2.5 py-1 rounded-lg bg-[#E5A93B]/12 text-[#F0B84D] text-[11px] font-semibold shrink-0">
                          پاکێت
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void removeChannel(ch.id)}
                          aria-label={`سڕینەوەی ${ch.title}`}
                          className="min-w-[40px] min-h-[40px] rounded-lg bg-white/5 hover:bg-red-500/20 text-neutral-400 hover:text-red-400 flex items-center justify-center shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {filteredAdminChannels.length > chVisibleLimit && (
              <div ref={adminLoadMoreRef} aria-hidden="true" className="h-8 w-full" />
            )}
          </div>
        </div>
      )}

      {/* Custom Groups & Password Locks */}
      {activeTab === 'groups' && (
        <AdminGroupsPanel channels={channels} groups={groups} packIds={channelPackIds} />
      )}

      {/* Import Sources (Xtream, Forever, M3U URL, M3U File) */}
      {activeTab === 'import' && (
        <AdminImportPanel
          nextChannelNumber={channels.length ? getMaxChannelNumber(channels) + 1 : 1}
          groups={groups}
          onImported={() => {
            setActiveTab('channels');
          }}
        />
      )}

      {/* Movies & Series CRUD */}
      {activeTab === 'media' && (
        <div className="space-y-6">
          <form
            onSubmit={handleAddMedia}
            className="bg-[#111419] border border-white/10 rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-base font-bold text-white">زیادکردنی فیلم، ڤیدیۆ یان دراما بە کوالێتی 4K</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <input
                type="text"
                value={medTitle}
                onChange={(e) => setMedTitle(e.target.value)}
                placeholder="ناونیشانی فیلم یان دراما"
                className="min-h-[44px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
              />
              <select
                value={medType}
                onChange={(e) => setMedType(e.target.value as MediaType)}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white focus:border-[#E5A93B] focus:outline-none"
              >
                <option value="movie">فیلم</option>
                <option value="series">دراما / زنجیرە</option>
                <option value="video">ڤیدیۆ</option>
              </select>
              <select
                value={medQuality}
                onChange={(e) => setMedQuality(e.target.value as QualityTier)}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white focus:border-[#E5A93B] focus:outline-none"
              >
                <option value="4K">4K UHD</option>
                <option value="FHD">FHD 1080p</option>
                <option value="HD">HD</option>
              </select>
              <input
                type="url"
                dir="ltr"
                value={medPoster}
                onChange={(e) => setMedPoster(e.target.value)}
                placeholder="لینکی پۆستەر (URL)"
                className="min-h-[44px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm font-mono text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
              />
              <input
                type="url"
                dir="ltr"
                value={medStream}
                onChange={(e) => setMedStream(e.target.value)}
                placeholder="لینکی ڤیدیۆ (.mp4 / .m3u8)"
                className="min-h-[44px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm font-mono text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
              />
              <input
                type="text"
                value={medCategory}
                onChange={(e) => setMedCategory(e.target.value)}
                placeholder="جۆر (ئاکشن، دراما، کۆمیدی...)"
                className="min-h-[44px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
              />
              <input
                type="number"
                value={medYear}
                onChange={(e) => setMedYear(e.target.value)}
                placeholder="ساڵ"
                className="min-h-[44px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm font-mono text-white focus:border-[#E5A93B] focus:outline-none"
              />
              <input
                type="text"
                value={medRating}
                onChange={(e) => setMedRating(e.target.value)}
                placeholder="نمرە (8.8)"
                className="min-h-[44px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm font-mono text-white focus:border-[#E5A93B] focus:outline-none"
              />
              <input
                type="text"
                value={medDuration}
                onChange={(e) => setMedDuration(e.target.value)}
                placeholder="ماوە (120 خولەک)"
                className="min-h-[44px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white focus:border-[#E5A93B] focus:outline-none"
              />
            </div>
            <textarea
              rows={2}
              value={medDesc}
              onChange={(e) => setMedDesc(e.target.value)}
              placeholder="کورتە و باسێکی فیلم یان دراماکە..."
              className="w-full p-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
            />
            {medType === 'series' && (
              <textarea
                rows={3}
                dir="ltr"
                value={medEpisodesRaw}
                onChange={(e) => setMedEpisodesRaw(e.target.value)}
                placeholder={`ئەڵقەکان (ناو|لینک|ماوە):\nئەڵقەی 1|https://stream/ep1.mp4|50 خولەک`}
                className="w-full p-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-xs font-mono text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
              />
            )}
            <button
              type="submit"
              className="min-h-[44px] px-6 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E] font-bold text-sm inline-flex items-center gap-2 transition-colors"
            >
              <Plus className="w-4 h-4" />
              پاشەکەوتکردنی ناوەڕۆک
            </button>
            {medFeedback && <p className="text-xs text-[#F0B84D]">{medFeedback}</p>}
          </form>

          <div className="bg-[#111419] border border-white/10 rounded-2xl divide-y divide-neutral-200/6 overflow-hidden">
            {media.map((m) => (
              <div key={m.id} className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">{m.title}</div>
                  <div className="text-xs text-neutral-400">
                    {m.type === 'series' ? 'دراما' : m.type === 'movie' ? 'فیلم' : 'ڤیدیۆ'} ·{' '}
                    {m.category} · <span className="font-mono">{m.quality}</span> ·{' '}
                    <span className="font-mono">{m.year}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void removeMediaItem(m.id)}
                  aria-label={`سڕینەوەی ${m.title}`}
                  className="min-w-[40px] min-h-[40px] rounded-lg bg-white/5 hover:bg-red-500/20 text-neutral-400 hover:text-red-400 flex items-center justify-center shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Activation Codes & Devices */}
      {activeTab === 'codes' && <AdminCodesPanel codes={codes} devices={devices} />}
    </div>
  );
}
