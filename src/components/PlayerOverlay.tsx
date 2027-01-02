import Hls from 'hls.js';
import {
  ChevronDown,
  ChevronUp,
  Columns2,
  LayoutGrid,
  List,
  Maximize2,
  Minimize2,
  Play,
  RefreshCw,
  Search,
  Square,
  Star,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Channel, Episode, MediaItem, MultiViewLayout } from '../types';
import {
  formatCategoryLabel,
  formatChannelNumber,
  resizeMultiViewSlots,
  setSlotChannel,
} from '../utils/iptvParser';
import {
  buildProxiedStreamUrl,
  isHlsStreamUrl,
  prewarmChannelStream,
  shouldUseProxyInitially,
} from '../utils/streamProxy';
import { ChannelLogo } from './ChannelLogo';
import { LiveClock } from './LiveClock';
import { VideoTile } from './VideoTile';

interface PlayerOverlayProps {
  activeChannel: Channel | null;
  activeMedia: { item: MediaItem; episode?: Episode } | null;
  initialLayout?: MultiViewLayout;
  channels: Channel[];
  favorites: string[];
  onSelectChannel: (channel: Channel) => void;
  onSelectEpisode?: (item: MediaItem, ep: Episode) => void;
  onToggleFavorite: (channelId: string) => void;
  onClose: () => void;
}

const isDesktopViewport = () =>
  typeof window !== 'undefined' ? window.innerWidth >= 1024 : true;

export function PlayerOverlay({
  activeChannel,
  activeMedia,
  initialLayout = 1,
  channels,
  favorites,
  onSelectChannel,
  onSelectEpisode,
  onToggleFavorite,
  onClose,
}: PlayerOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mediaVideoRef = useRef<HTMLVideoElement | null>(null);
  const mediaHlsRef = useRef<Hls | null>(null);
  const osdListRef = useRef<HTMLDivElement | null>(null);
  const osdSentinelRef = useRef<HTMLDivElement | null>(null);
  const initialChannelIdRef = useRef<string | null>(activeChannel?.id ?? null);
  const lastTapTimeRef = useRef(0);
  const singleTapTimerRef = useRef<number | null>(null);

  const isLiveMode = Boolean(activeChannel);

  // Multi-view live TV state
  const [layout, setLayout] = useState<MultiViewLayout>(initialLayout);
  const [slots, setSlots] = useState<(Channel | null)[]>(() =>
    activeChannel ? resizeMultiViewSlots([activeChannel], channels, initialLayout) : []
  );
  const [selectedSlotIndex, setSelectedSlotIndex] = useState(0);
  const [mutedSlots, setMutedSlots] = useState<boolean[]>([false, true, true, true]);

  // Always start full-screen with the guide closed on Mobile, Desktop, and Smart TV; press OK/Enter or tap Channels for the satellite overlay
  const [guideOpen, setGuideOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('هەمووی');
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [guideVisibleLimit, setGuideVisibleLimit] = useState(80);

  // Shared UI state
  const [isFullscreen, setIsFullscreen] = useState(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );

  // Shared control bar visibility (auto-hides in single-view live/media so the video stays edge-to-edge)
  const [infoVisible, setInfoVisible] = useState(true);
  const [mediaMuted, setMediaMuted] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaLoading, setMediaLoading] = useState(true);
  const [forcedMediaProxyUrl, setForcedMediaProxyUrl] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  // Sync initial channel if PlayerOverlay switches from media to live mode
  useEffect(() => {
    if (!activeChannel) {
      initialChannelIdRef.current = null;
      return;
    }
    if (initialChannelIdRef.current === null) {
      initialChannelIdRef.current = activeChannel.id;
      setSlots(resizeMultiViewSlots([activeChannel], channels, layout));
      setSelectedSlotIndex(0);
      setMutedSlots([false, true, true, true]);
      setGuideOpen(false);
    }
  }, [activeChannel, channels, layout]);

  const currentSlotChannel = slots[selectedSlotIndex] ?? activeChannel;
  const isCurrentMuted = isLiveMode
    ? Boolean(mutedSlots[selectedSlotIndex])
    : mediaMuted;

  const mediaStreamUrl =
    !isLiveMode
      ? activeMedia?.episode?.streamUrl || activeMedia?.item.streamUrl || ''
      : '';

  const mediaTitle = !isLiveMode
    ? activeMedia?.episode
      ? `${activeMedia.item.title} — ${activeMedia.episode.title}`
      : activeMedia?.item.title || ''
    : '';

  const availableCategories = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = ['هەمووی'];
    for (const c of channels) {
      const label = formatCategoryLabel(c.category);
      const key = label.toLowerCase();
      if (label && label !== 'هەمووی' && !seen.has(key)) {
        seen.add(key);
        list.push(label);
      }
    }
    return list;
  }, [channels]);

  const channelIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    channels.forEach((c, idx) => map.set(c.id, idx + 1));
    return map;
  }, [channels]);

  const filteredChannels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return channels.filter((ch) => {
      const catLabel = formatCategoryLabel(ch.category);
      if (selectedCategory !== 'هەمووی' && catLabel !== selectedCategory) return false;
      if (!q) return true;
      return (
        ch.title.toLowerCase().includes(q) ||
        catLabel.toLowerCase().includes(q) ||
        String(ch.channelNumber).includes(q) ||
        String(channelIndexMap.get(ch.id) || '').includes(q)
      );
    });
  }, [channels, selectedCategory, searchQuery, channelIndexMap]);

  useEffect(() => {
    setGuideVisibleLimit(80);
  }, [selectedCategory, searchQuery, guideOpen]);

  const guideVisibleChannels = useMemo(
    () => filteredChannels.slice(0, guideVisibleLimit),
    [filteredChannels, guideVisibleLimit]
  );

  // Continuous infinite scroll inside the Smart TV satellite OK channel guide (no "Show more" button)
  useEffect(() => {
    if (!guideOpen || !isLiveMode) return;
    if (guideVisibleLimit >= filteredChannels.length) return;
    const sentinel = osdSentinelRef.current;
    const root = osdListRef.current;
    if (!sentinel || !root || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setGuideVisibleLimit((n) => Math.min(filteredChannels.length, n + 120));
        }
      },
      { root, rootMargin: '320px 0px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [guideOpen, isLiveMode, guideVisibleLimit, filteredChannels.length]);

  // Auto-hide top control bar in single-view live mode for true edge-to-edge viewing
  useEffect(() => {
    if (!isLiveMode || guideOpen || layout > 1) {
      setInfoVisible(true);
      return;
    }
    const timer = window.setTimeout(() => {
      setInfoVisible(false);
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [isLiveMode, guideOpen, layout, infoVisible, currentSlotChannel?.id]);

  // Keep media info bar visible briefly on episode change
  useEffect(() => {
    if (isLiveMode) return;
    setInfoVisible(true);
    const timer = window.setTimeout(() => {
      if (!guideOpen) setInfoVisible(false);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [isLiveMode, activeMedia?.item.id, activeMedia?.episode?.number, guideOpen]);

  // Keep highlighted row in sync when category/search changes
  useEffect(() => {
    if (!guideOpen || !isLiveMode) return;
    if (currentSlotChannel) {
      const idx = guideVisibleChannels.findIndex((c) => c.id === currentSlotChannel.id);
      if (idx >= 0) {
        setHighlightedIndex(idx);
        return;
      }
    }
    setHighlightedIndex(0);
  }, [guideOpen, isLiveMode, selectedCategory, searchQuery, guideVisibleChannels, currentSlotChannel]);

  // Scroll highlighted row into view in channel list
  useEffect(() => {
    if (!guideOpen || !osdListRef.current) return;
    const item = osdListRef.current.querySelector(`[data-osd-index="${highlightedIndex}"]`);
    if (item && 'scrollIntoView' in item) {
      (item as HTMLElement).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [highlightedIndex, guideOpen]);

  const mediaStartProxied = shouldUseProxyInitially(
    mediaStreamUrl,
    typeof window !== 'undefined' ? window.location.protocol : undefined
  );
  const [fullMediaProxyUrl, setFullMediaProxyUrl] = useState<string | null>(null);
  const mediaUseFullProxy = Boolean(mediaStreamUrl) && fullMediaProxyUrl === mediaStreamUrl;
  const mediaUseProxy =
    !isLiveMode &&
    Boolean(mediaStreamUrl) &&
    (mediaStartProxied || forcedMediaProxyUrl === mediaStreamUrl || mediaUseFullProxy);
  const effectiveMediaUrl =
    !isLiveMode && mediaStreamUrl
      ? mediaUseProxy
        ? buildProxiedStreamUrl(mediaStreamUrl, mediaUseFullProxy)
        : mediaStreamUrl
      : '';

  // Attach HLS / native stream for Movie & Series mode
  useEffect(() => {
    if (isLiveMode) return;
    const video = mediaVideoRef.current;
    if (!video || !effectiveMediaUrl) return;

    let cancelled = false;
    setMediaError(null);
    setMediaLoading(true);

    if (mediaHlsRef.current) {
      mediaHlsRef.current.destroy();
      mediaHlsRef.current = null;
    }

    const fallbackOrError = (msg: string) => {
      if (cancelled) return;
      if (!mediaUseProxy && /^https?:\/\//i.test(mediaStreamUrl)) {
        setForcedMediaProxyUrl(mediaStreamUrl);
        return;
      }
      if (mediaUseProxy && !mediaUseFullProxy && /^https?:\/\//i.test(mediaStreamUrl)) {
        setFullMediaProxyUrl(mediaStreamUrl);
        return;
      }
      setMediaLoading(false);
      setMediaError(msg);
    };

    const isHls = isHlsStreamUrl(effectiveMediaUrl);

    const handleCanPlay = () => {
      if (cancelled) return;
      setMediaLoading(false);
      setMediaError(null);
    };
    const handleVideoError = () => {
      fallbackOrError('نەتوانرا ئەم پەخشە بکرێتەوە. تکایە دووبارە هەوڵ بدە.');
    };

    video.addEventListener('canplay', handleCanPlay);
    video.addEventListener('playing', handleCanPlay);
    video.addEventListener('error', handleVideoError);

    if (isHls && Hls.isSupported()) {
      let mediaRecovered = false;
      const hls = new Hls({
        enableWorker: false,
        lowLatencyMode: false,
        initialLiveManifestSize: 1,
        maxBufferLength: 15,
        maxMaxBufferLength: 35,
        maxBufferHole: 0.5,
        backBufferLength: 10,
        manifestLoadingTimeOut: 12000,
        manifestLoadingMaxRetry: 3,
        manifestLoadingRetryDelay: 300,
        levelLoadingTimeOut: 12000,
        levelLoadingMaxRetry: 3,
        levelLoadingRetryDelay: 300,
        fragLoadingTimeOut: 18000,
        fragLoadingMaxRetry: 4,
        fragLoadingRetryDelay: 300,
      });
      mediaHlsRef.current = hls;
      hls.loadSource(effectiveMediaUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (cancelled) return;
        setMediaLoading(false);
        void video.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal || cancelled) return;
        const statusCode = data.response?.code;
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !mediaRecovered) {
          mediaRecovered = true;
          hls.recoverMediaError();
          return;
        }
        hls.destroy();
        mediaHlsRef.current = null;
        if (statusCode === 404 || statusCode === 410) {
          setMediaLoading(false);
          if (mediaUseProxy && statusCode === 404) {
            void fetch('/api/health', { cache: 'no-store' })
              .then(async (r) => {
                const ct = r.headers.get('content-type') || '';
                if (!r.ok || !ct.includes('application/json')) throw new Error('no-proxy');
                const json = (await r.json()) as { ok?: boolean };
                if (!json?.ok) throw new Error('no-proxy');
                if (!cancelled) {
                  setMediaError('ئەم لینکە لە سەرچاوەوە نەماوە (404)');
                }
              })
              .catch(() => {
                if (!cancelled) {
                  setMediaError(
                    'سێرڤەری پەخش لەم هۆستەدا چالاک نییە — دەبێت لەسەر AI Studio Publish یان Vercel بڵاوبکرێتەوە'
                  );
                }
              });
          } else {
            setMediaError(`ئەم لینکە لە سەرچاوەوە نەماوە (${statusCode})`);
          }
        } else if (statusCode === 406) {
          setMediaLoading(false);
          setMediaError('سێرڤەری پەخش پەیوەندییەکەی سنووردار کردووە (406)');
        } else if (mediaUseProxy && data.details === Hls.ErrorDetails.MANIFEST_PARSING_ERROR) {
          setMediaLoading(false);
          void fetch('/api/health', { cache: 'no-store' })
            .then(async (r) => {
              const ct = r.headers.get('content-type') || '';
              if (!r.ok || !ct.includes('application/json')) throw new Error('no-proxy');
              if (!cancelled) {
                setMediaError('فۆرماتی لیستی پەخشەکە دروست نییە');
              }
            })
            .catch(() => {
              if (!cancelled) {
                setMediaError(
                  'سێرڤەری پەخش لەم هۆستەدا چالاک نییە — دەبێت لەسەر AI Studio Publish یان Vercel بڵاوبکرێتەوە'
                  );
              }
            });
        } else {
          fallbackOrError('پەیوەندی بە پەخشی HLS پچڕا. دوگمەی دووبارە هەوڵدان بکەرەوە.');
        }
      });
    } else {
      video.src = effectiveMediaUrl;
      video.load();
      void video.play().catch(() => {
        if (!cancelled) setMediaLoading(false);
      });
    }

    return () => {
      cancelled = true;
      video.removeEventListener('canplay', handleCanPlay);
      video.removeEventListener('playing', handleCanPlay);
      video.removeEventListener('error', handleVideoError);
      if (mediaHlsRef.current) {
        mediaHlsRef.current.destroy();
        mediaHlsRef.current = null;
      }
    };
  }, [isLiveMode, effectiveMediaUrl, mediaStreamUrl, mediaUseProxy, mediaUseFullProxy, retryToken]);

  // Select a slot and focus audio on it
  const selectSlot = useCallback((idx: number) => {
    setSelectedSlotIndex(idx);
    setMutedSlots([0, 1, 2, 3].map((i) => i !== idx));
  }, []);

  // Load a channel into the currently selected slot WITHOUT leaving the player
  const loadChannelIntoActiveSlot = useCallback(
    (ch: Channel) => {
      setSlots((prev) => setSlotChannel(prev, selectedSlotIndex, ch, layout));
      if (selectedSlotIndex === 0) {
        onSelectChannel(ch);
      }
      // On mobile single-view, close drawer so the new channel is immediately full-bleed
      if (!isDesktopViewport() && layout === 1) {
        setGuideOpen(false);
      }
    },
    [selectedSlotIndex, layout, onSelectChannel]
  );

  // Switch between 1 / 2 / 4 split screens
  const changeLayout = useCallback(
    (nextLayout: MultiViewLayout, focusChannel?: Channel | null) => {
      const baseSlots = focusChannel ? [focusChannel] : slots;
      const resized = resizeMultiViewSlots(baseSlots, channels, nextLayout);
      setLayout(nextLayout);
      setSlots(resized);
      const nextSelected = focusChannel
        ? 0
        : Math.min(selectedSlotIndex, nextLayout - 1);
      setSelectedSlotIndex(nextSelected);
      setMutedSlots([0, 1, 2, 3].map((i) => i !== nextSelected));
      if (focusChannel) {
        onSelectChannel(focusChannel);
      }
    },
    [slots, channels, selectedSlotIndex, onSelectChannel]
  );

  const toggleSlotMute = useCallback((idx: number) => {
    setMutedSlots((prev) => {
      const next = [...prev];
      next[idx] = !next[idx];
      return next;
    });
  }, []);

  const clearSlot = useCallback(
    (idx: number) => {
      setSlots((prev) => {
        const next = [...prev];
        next[idx] = null;
        return next;
      });
      setSelectedSlotIndex(idx);
    },
    []
  );

  const zapRelative = useCallback(
    (delta: number) => {
      if (!isLiveMode || channels.length === 0) return;
      const current = slots[selectedSlotIndex] ?? activeChannel;
      const idx = current ? channels.findIndex((c) => c.id === current.id) : 0;
      const nextIdx = (idx + delta + channels.length) % channels.length;
      const nextChannel = channels[nextIdx];
      setSlots((prev) => setSlotChannel(prev, selectedSlotIndex, nextChannel, layout));
      if (selectedSlotIndex === 0) {
        onSelectChannel(nextChannel);
      }
    },
    [isLiveMode, channels, slots, selectedSlotIndex, activeChannel, layout, onSelectChannel]
  );

  const toggleFullscreen = useCallback(async () => {
    const container = containerRef.current;
    if (!container) return;
    try {
      if (!document.fullscreenElement) {
        if (typeof container.requestFullscreen === 'function') {
          await container.requestFullscreen();
          setIsFullscreen(true);
        } else {
          // iOS Safari fallback for fullscreen video
          const videoEl = container.querySelector('video') as
            | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
            | null;
          videoEl?.webkitEnterFullscreen?.();
        }
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // Ignore fullscreen denial in restricted iframes
    }
  }, []);

  const handleVideoSurfaceTap = useCallback(
    (allowToggleInfo: boolean) => {
      const now = Date.now();
      const elapsed = now - lastTapTimeRef.current;
      if (elapsed > 0 && elapsed < 320) {
        lastTapTimeRef.current = 0;
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        void toggleFullscreen();
        return;
      }
      lastTapTimeRef.current = now;
      if (!allowToggleInfo) return;
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
      singleTapTimerRef.current = window.setTimeout(() => {
        singleTapTimerRef.current = null;
        setInfoVisible((prev) => !prev);
      }, 260);
    },
    [toggleFullscreen]
  );

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Full Smart TV Remote / Keyboard Handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if (e.key === 'Escape' || e.key === 'BrowserBack') {
        e.preventDefault();
        if (!isDesktopViewport() && guideOpen) {
          setGuideOpen(false);
        } else {
          onClose();
        }
        return;
      }

      if (isLiveMode && (e.key === '1' || e.key === '2' || e.key === '4')) {
        e.preventDefault();
        changeLayout(Number(e.key) as MultiViewLayout);
        return;
      }

      if (e.key === 'Enter' || e.key === 'OK') {
        // Avoid hijacking clicks when focus is on a button inside the player
        if (tag === 'button') return;
        e.preventDefault();
        if (!guideOpen) {
          setGuideOpen(true);
          setInfoVisible(true);
        } else if (isLiveMode) {
          const targetChannel = filteredChannels[highlightedIndex] || guideVisibleChannels[highlightedIndex];
          if (targetChannel) {
            loadChannelIntoActiveSlot(targetChannel);
          }
        }
        return;
      }

      if (guideOpen && isLiveMode) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setHighlightedIndex((prev) => {
            if (!filteredChannels.length) return 0;
            const next = (prev + 1) % filteredChannels.length;
            if (next >= guideVisibleLimit - 10) {
              setGuideVisibleLimit((n) => Math.min(filteredChannels.length, n + 120));
            }
            return next;
          });
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setHighlightedIndex((prev) =>
            filteredChannels.length
              ? (prev - 1 + filteredChannels.length) % filteredChannels.length
              : 0
          );
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          const curCatIdx = availableCategories.indexOf(selectedCategory);
          const step = e.key === 'ArrowLeft' ? 1 : -1;
          const nextCatIdx =
            (curCatIdx + step + availableCategories.length) % availableCategories.length;
          setSelectedCategory(availableCategories[nextCatIdx]);
        }
        return;
      }

      if (isLiveMode && e.key === 'ArrowUp') {
        e.preventDefault();
        zapRelative(-1);
      } else if (isLiveMode && e.key === 'ArrowDown') {
        e.preventDefault();
        zapRelative(1);
      } else if (isLiveMode && layout > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        const step = e.key === 'ArrowLeft' ? 1 : -1;
        selectSlot((selectedSlotIndex + step + layout) % layout);
      } else if (e.key === 'm' || e.key === 'M') {
        if (isLiveMode) {
          toggleSlotMute(selectedSlotIndex);
        } else {
          setMediaMuted((prev) => !prev);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isLiveMode,
    guideOpen,
    filteredChannels,
    guideVisibleChannels,
    guideVisibleLimit,
    highlightedIndex,
    availableCategories,
    selectedCategory,
    layout,
    selectedSlotIndex,
    changeLayout,
    loadChannelIntoActiveSlot,
    zapRelative,
    selectSlot,
    toggleSlotMute,
    onClose,
  ]);

  const currentGlobalNum = currentSlotChannel
    ? Math.max(1, channels.findIndex((c) => c.id === currentSlotChannel.id) + 1)
    : 1;

  const gridClass =
    layout === 1
      ? 'grid-cols-1 grid-rows-1'
      : layout === 2
        ? 'grid-cols-1 md:grid-cols-2 grid-rows-2 md:grid-rows-1 gap-px bg-white/15'
        : 'grid-cols-2 grid-rows-2 gap-px bg-white/15';

  // ==================== LIVE TV MULTI-VIEW PLAYER ====================
  if (isLiveMode) {
    const layoutOptions: { value: MultiViewLayout; label: string; icon: typeof Square }[] = [
      { value: 1, label: '١ شاشە', icon: Square },
      { value: 2, label: '٢ شاشە', icon: Columns2 },
      { value: 4, label: '٤ شاشە', icon: LayoutGrid },
    ];

    return (
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-label={`پەخشی ڕاستەوخۆی ${currentSlotChannel?.title || 'کەنالەکان'}`}
        data-testid="tv-player-overlay"
        className="fixed inset-0 z-50 bg-black flex flex-col select-none touch-manipulation"
        onMouseMove={() => {
          if (!infoVisible) setInfoVisible(true);
        }}
        onClick={() => {
          if (!guideOpen) {
            handleVideoSurfaceTap(layout === 1);
          }
        }}
      >
        {/* Top Control Bar: overlays video in single-view so channel fills 100% of screen; docked in multi-view */}
        <header
          onClick={(e) => e.stopPropagation()}
          className={`h-14 sm:h-16 px-3 sm:px-4 flex items-center justify-between gap-2 sm:gap-4 shrink-0 transition-opacity duration-200 ${
            layout === 1
              ? `absolute top-0 inset-x-0 z-30 bg-gradient-to-b from-black/90 via-black/60 to-transparent ${
                  infoVisible && !guideOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`
              : 'bg-[#0B0E13] border-b border-white/10'
          }`}
        >
          {/* Back + Current Channel Info */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="گەڕانەوە"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] text-neutral-400 font-mono tabular-nums">
                {currentSlotChannel && (
                  <>
                    <span className="text-[#E5A93B] font-bold">
                      CH {formatChannelNumber(currentGlobalNum)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{currentSlotChannel.quality}</span>
                  </>
                )}
                {layout > 1 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans text-[#F0B84D]">شاشەی {selectedSlotIndex + 1}</span>
                  </>
                )}
              </div>
              <h2 className="text-sm sm:text-base font-bold text-white truncate leading-tight">
                {currentSlotChannel?.title || 'کەنالێک هەڵبژێرە'}
              </h2>
            </div>
          </div>

          {/* Multi-View Split-Screen Switcher (1 / 2 / 4) */}
          <div
            role="group"
            aria-label="شێوازی شاشەکان"
            className="flex items-center gap-1 bg-black/50 p-1 rounded-xl border border-white/10 shrink-0"
          >
            {layoutOptions.map((opt) => {
              const Icon = opt.icon;
              const active = layout === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={`layout-${opt.value}`}
                  aria-pressed={active}
                  onClick={() => changeLayout(opt.value)}
                  className={`min-h-[34px] px-2.5 sm:px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#E5A93B] text-[#090B0E]'
                      : 'text-neutral-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">{opt.label}</span>
                  <span className="sm:hidden font-mono">{opt.value}</span>
                </button>
              );
            })}
          </div>

          {/* Actions: Clock, Zap, Fav, Mute, Fullscreen, Guide Toggle */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="hidden xl:block pl-2 ml-1 border-l border-white/10">
              <LiveClock compact />
            </div>
            <button
              type="button"
              onClick={() => zapRelative(-1)}
              aria-label="کەنالی پێشوو"
              className="hidden sm:flex min-w-[38px] min-h-[38px] rounded-lg bg-white/5 hover:bg-white/15 text-neutral-200 items-center justify-center transition-colors"
            >
              <ChevronUp className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => zapRelative(1)}
              aria-label="کەنالی دواتر"
              className="hidden sm:flex min-w-[38px] min-h-[38px] rounded-lg bg-white/5 hover:bg-white/15 text-neutral-200 items-center justify-center transition-colors"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
            {currentSlotChannel && (
              <button
                type="button"
                onClick={() => onToggleFavorite(currentSlotChannel.id)}
                aria-label="دڵخواز"
                className={`hidden md:flex min-w-[38px] min-h-[38px] rounded-lg items-center justify-center transition-colors ${
                  favorites.includes(currentSlotChannel.id)
                    ? 'bg-[#E5A93B] text-[#090B0E]'
                    : 'bg-white/5 hover:bg-white/15 text-neutral-200'
                }`}
              >
                <Star
                  className="w-4 h-4"
                  fill={favorites.includes(currentSlotChannel.id) ? 'currentColor' : 'none'}
                />
              </button>
            )}
            <button
              type="button"
              onClick={() => toggleSlotMute(selectedSlotIndex)}
              aria-label={isCurrentMuted ? 'دەنگ بکەرەوە' : 'بێدەنگ بکە'}
              className="min-w-[38px] min-h-[38px] rounded-lg bg-white/5 hover:bg-white/15 text-white flex items-center justify-center transition-colors"
            >
              {isCurrentMuted ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4 text-[#E5A93B]" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              aria-label={isFullscreen ? 'دەرچوون لە شاشەی تەواو' : 'شاشەی تەواو'}
              className="flex min-w-[38px] min-h-[38px] rounded-lg bg-white/5 hover:bg-white/15 text-white items-center justify-center transition-colors"
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setGuideOpen((prev) => !prev)}
              aria-expanded={guideOpen}
              aria-label={guideOpen ? 'شاردنەوەی لیستی کەنالەکان' : 'کردنەوەی لیستی کەنالەکان'}
              className={`min-h-[38px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                guideOpen
                  ? 'bg-[#E5A93B]/20 text-[#F0B84D] border border-[#E5A93B]/50'
                  : 'bg-[#E5A93B] text-[#090B0E] hover:bg-[#F0B84D]'
              }`}
            >
              <List className="w-4 h-4" />
              <span className="hidden sm:inline">کەنالەکان</span>
            </button>
          </div>
        </header>

        {/* Body: Persistent Channel Switcher Sidebar + Multi-View Video Grid */}
        <div className="flex-1 min-h-0 flex relative overflow-hidden">
          {/* Satellite OK Channel & Groups Overlay (never shrinks video!) */}
          {guideOpen && (
            <aside
              data-testid="satellite-channel-guide"
              aria-label="لیستی کەنالەکان"
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-y-0 right-0 z-40 w-[86vw] max-w-sm lg:w-96 bg-[#0B0E13]/92 backdrop-blur-md border-l border-white/12 flex flex-col shrink-0 shadow-2xl"
            >
              {/* Sidebar Header */}
              <div className="p-3 border-b border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-white truncate">
                      لیستی کەنالەکان
                    </h3>
                    {layout > 1 ? (
                      <p className="text-[11px] text-[#E5A93B] truncate">
                        گۆڕینی کەنال بۆ شاشەی {selectedSlotIndex + 1} (لە {layout} شاشە)
                      </p>
                    ) : (
                      <p className="text-[11px] text-neutral-400 truncate">
                        کرتە بکە بۆ گۆڕینی خێرای کەنال
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setGuideOpen(false)}
                    aria-label="داخستنی لیستی کەنالەکان"
                    className="min-w-[34px] min-h-[34px] rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Search Input */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="گەڕان لە کەنالەکان..."
                    aria-label="گەڕان لە لیستی کەنالەکان"
                    className="w-full min-h-[38px] pr-9 pl-3 rounded-lg bg-[#111419] border border-white/10 text-xs text-white placeholder:text-neutral-500 focus:border-[#E5A93B] focus:outline-none"
                  />
                </div>

                {/* Category Tabs */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {availableCategories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                        selectedCategory === cat
                          ? 'bg-[#E5A93B] text-[#090B0E] font-bold'
                          : 'bg-white/5 text-neutral-300 hover:bg-white/10'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* Channel Rows */}
              <div
                ref={osdListRef}
                className="flex-1 overflow-y-auto tv-osd-scroll divide-y divide-neutral-200/6"
              >
                {filteredChannels.length === 0 ? (
                  <div className="p-6 text-center text-xs text-neutral-400">
                    هیچ کەنالێک نەدۆزرایەوە
                  </div>
                ) : (
                  guideVisibleChannels.map((ch, idx) => {
                    const activeSlotNumbers = slots
                      .slice(0, layout)
                      .map((s, si) => (s?.id === ch.id ? si + 1 : null))
                      .filter((n): n is number => n !== null);
                    const isPlayingInSelected =
                      slots[selectedSlotIndex]?.id === ch.id;
                    const isHighlighted = idx === highlightedIndex;
                    const globalNum = channelIndexMap.get(ch.id) ?? 1;
                    const catLabel = formatCategoryLabel(ch.category);

                    return (
                      <button
                        key={ch.id}
                        type="button"
                        data-osd-index={idx}
                        onClick={() => loadChannelIntoActiveSlot(ch)}
                        onMouseEnter={() => {
                          setHighlightedIndex(idx);
                          prewarmChannelStream(ch.streamUrl);
                        }}
                        onTouchStart={() => prewarmChannelStream(ch.streamUrl)}
                        className={`w-full px-3 py-2.5 flex items-center gap-2.5 text-right transition-colors min-h-[54px] ${
                          isPlayingInSelected
                            ? 'bg-[#E5A93B]/20 ring-1 ring-inset ring-[#E5A93B]'
                            : isHighlighted
                              ? 'bg-white/10'
                              : 'hover:bg-white/5'
                        }`}
                      >
                        <span
                          className={`font-mono tabular-nums text-[11px] w-7 text-center shrink-0 font-semibold ${
                            isPlayingInSelected || activeSlotNumbers.length > 0
                              ? 'text-[#E5A93B]'
                              : 'text-neutral-400'
                          }`}
                        >
                          {formatChannelNumber(globalNum)}
                        </span>
                        <ChannelLogo
                          title={ch.title}
                          logoUrl={ch.logoUrl}
                          category={catLabel}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs sm:text-sm font-semibold text-white truncate">
                            {ch.title}
                          </div>
                          <div className="text-[11px] text-neutral-400 truncate">
                            {catLabel} · <span className="font-mono">{ch.quality}</span>
                          </div>
                        </div>

                        {activeSlotNumbers.length > 0 && (
                          <div className="flex items-center gap-1 shrink-0">
                            {layout > 1 ? (
                              activeSlotNumbers.map((num) => (
                                <span
                                  key={num}
                                  className="font-mono tabular-nums text-[10px] font-bold w-5 h-5 rounded bg-[#E5A93B] text-[#090B0E] flex items-center justify-center"
                                >
                                  {num}
                                </span>
                              ))
                            ) : (
                              <Play className="w-3.5 h-3.5 text-[#E5A93B] fill-current" />
                            )}
                          </div>
                        )}
                      </button>
                    );
                  })
                )}
                {guideVisibleLimit < filteredChannels.length && (
                  <div ref={osdSentinelRef} aria-hidden="true" className="h-6" />
                )}
              </div>

              {/* Remote Shortcut Footer */}
              <div className="px-3 py-2 border-t border-white/10 bg-black/40 text-[11px] text-neutral-400 flex items-center justify-between gap-2">
                <span className="truncate">↑↓ گۆڕین · OK · 1/2/4 شاشە</span>
                <span className="font-mono tabular-nums shrink-0">
                  {filteredChannels.length.toLocaleString('en-US')} کەنال
                </span>
              </div>
            </aside>
          )}

          {/* Video Wall Grid */}
          <div className="flex-1 min-w-0 min-h-0 bg-black relative">
            {/* Backdrop tap target when satellite overlay is open */}
            {guideOpen && (
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  setGuideOpen(false);
                }}
                className="absolute inset-0 z-20 bg-black/35"
                aria-hidden="true"
              />
            )}
            <div className={`w-full h-full grid ${gridClass}`}>
              {Array.from({ length: layout }, (_, idx) => {
                const slotCh = slots[idx] ?? null;
                const chNum = slotCh
                  ? Math.max(1, channels.findIndex((c) => c.id === slotCh.id) + 1)
                  : idx + 1;
                return (
                  <VideoTile
                    key={`slot-${idx}`}
                    channel={slotCh}
                    slotNumber={idx + 1}
                    channelNumber={chNum}
                    isSelected={selectedSlotIndex === idx}
                    isMulti={layout > 1}
                    isMuted={Boolean(mutedSlots[idx])}
                    onSelect={() => selectSlot(idx)}
                    onToggleMute={() => toggleSlotMute(idx)}
                    onExpand={
                      layout > 1 && slotCh
                        ? () => changeLayout(1, slotCh)
                        : undefined
                    }
                    onClear={
                      layout > 1 && slotCh
                        ? () => clearSlot(idx)
                        : undefined
                    }
                  />
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==================== MOVIE / DRAMA SERIES PLAYER ====================
  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label={`پەخشی ${mediaTitle}`}
      data-testid="tv-player-overlay"
      className="fixed inset-0 z-50 bg-black flex flex-col select-none touch-manipulation"
      onMouseMove={() => {
        if (!infoVisible) setInfoVisible(true);
      }}
    >
      <div className="relative flex-1 w-full h-full overflow-hidden bg-black">
        <video
          ref={mediaVideoRef}
          className="w-full h-full object-contain bg-black"
          preload="auto"
          playsInline
          autoPlay
          muted={mediaMuted}
          controls={false}
          onClick={() => handleVideoSurfaceTap(true)}
        />

        {mediaLoading && !mediaError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/50 pointer-events-none gap-3">
            <div className="w-10 h-10 rounded-full border-2 border-[#E5A93B]/30 border-t-[#E5A93B] animate-spin" />
            <p className="text-sm text-neutral-200 font-medium">پەیوەندی بە پەخشەوە دەکرێت...</p>
          </div>
        )}

        {mediaError && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/80 p-6">
            <div className="max-w-md w-full bg-[#111419] border border-white/10 rounded-2xl p-6 text-center space-y-4">
              <p className="text-base font-semibold text-[#F4F5F7]">{mediaTitle}</p>
              <p className="text-sm text-neutral-300">{mediaError}</p>
              <button
                type="button"
                onClick={() => setRetryToken((n) => n + 1)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#E5A93B] text-[#090B0E] font-semibold text-sm hover:bg-[#F0B84D] transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                دووبارە هەوڵدان
              </button>
            </div>
          </div>
        )}

        {/* Top Bar Overlay */}
        <div
          className={`absolute top-0 inset-x-0 px-4 sm:px-6 py-4 bg-gradient-to-b from-black/90 via-black/55 to-transparent flex items-center justify-between gap-4 transition-opacity duration-200 ${
            infoVisible || guideOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="گەڕانەوە"
              className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-neutral-300 font-mono tabular-nums">
                <span className="text-[#E5A93B] font-sans font-semibold">سینەمای 4K</span>
                <span>·</span>
                <span>{activeMedia?.item.quality || 'HD'}</span>
                <span>·</span>
                <span>{activeMedia?.item.year}</span>
              </div>
              <h2 className="text-base sm:text-lg font-bold text-white truncate">{mediaTitle}</h2>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden sm:block bg-black/50 px-3 py-1.5 rounded-lg border border-white/10">
              <LiveClock />
            </div>
            <button
              type="button"
              onClick={() => setMediaMuted((prev) => !prev)}
              aria-label={mediaMuted ? 'دەنگ بکەرەوە' : 'بێدەنگ بکە'}
              className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
            >
              {mediaMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'دەرچوون لە شاشەی تەواو' : 'شاشەی تەواو'}
              className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
            >
              {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Bottom Info Bar */}
        <div
          className={`absolute bottom-0 inset-x-0 px-4 sm:px-6 pb-5 pt-16 bg-gradient-to-t from-black/95 via-black/70 to-transparent transition-opacity duration-200 ${
            infoVisible && !guideOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 text-xs text-neutral-300">
                <span className="font-semibold text-[#E5A93B]">سینەمای 4K</span>
                <span aria-hidden="true">·</span>
                <span>{activeMedia?.item.category}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{activeMedia?.item.year}</span>
              </div>
              <p className="text-xl sm:text-2xl font-bold text-white truncate">{mediaTitle}</p>
            </div>
            {activeMedia?.item.type === 'series' && activeMedia.item.episodes.length > 0 && (
              <button
                type="button"
                onClick={() => setGuideOpen(true)}
                className="min-h-[44px] px-4 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E] font-bold text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <List className="w-4 h-4" />
                ئەڵقەکان
              </button>
            )}
          </div>
        </div>

        {/* Series Episode Drawer */}
        {guideOpen && activeMedia && (
          <div
            data-testid="satellite-channel-guide"
            className="absolute inset-y-0 right-0 z-20 w-full max-w-md bg-[#0B0E13]/95 backdrop-blur-md border-l border-white/12 flex flex-col shadow-2xl"
          >
            <div className="p-4 border-b border-white/10 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white">ئەڵقەکانی دراما</h3>
                <div className="mt-1">
                  <LiveClock compact />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="داخستنی خشتە"
                className="min-w-[40px] min-h-[40px] rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto tv-osd-scroll divide-y divide-neutral-200/6">
              {activeMedia.item.episodes.map((ep) => {
                const isCurrent = activeMedia.episode?.number === ep.number;
                return (
                  <button
                    key={ep.number}
                    type="button"
                    onClick={() => {
                      onSelectEpisode?.(activeMedia.item, ep);
                      setGuideOpen(false);
                    }}
                    className={`w-full px-4 py-3.5 flex items-center gap-3 text-right transition-colors ${
                      isCurrent ? 'bg-[#E5A93B]/20' : 'hover:bg-white/5'
                    }`}
                  >
                    <span className="font-mono tabular-nums text-sm font-bold text-[#E5A93B] w-8 text-center">
                      {String(ep.number).padStart(2, '0')}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-white truncate">{ep.title}</div>
                      <div className="text-xs text-neutral-400">{ep.duration}</div>
                    </div>
                    {isCurrent && <Play className="w-4 h-4 text-[#E5A93B] fill-current" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
