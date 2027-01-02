import Hls from 'hls.js';
import { Maximize2, Play, RefreshCw, Tv, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Channel } from '../types';
import { formatChannelNumber } from '../utils/iptvParser';
import {
  buildProxiedStreamUrl,
  isHlsStreamUrl,
  shouldUseProxyInitially,
} from '../utils/streamProxy';
import { ChannelLogo } from './ChannelLogo';

interface VideoTileProps {
  channel: Channel | null;
  slotNumber: number;
  channelNumber: number;
  isSelected: boolean;
  isMulti: boolean;
  isMuted: boolean;
  onSelect: () => void;
  onToggleMute: () => void;
  onExpand?: () => void;
  onClear?: () => void;
}

export function VideoTile({
  channel,
  slotNumber,
  channelNumber,
  isSelected,
  isMulti,
  isMuted,
  onSelect,
  onToggleMute,
  onExpand,
  onClear,
}: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [needsUserPlay, setNeedsUserPlay] = useState(false);
  const [forcedProxyUrl, setForcedProxyUrl] = useState<string | null>(null);
  const [fullProxyUrl, setFullProxyUrl] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const rawStreamUrl = channel?.streamUrl || '';
  const startProxied = shouldUseProxyInitially(
    rawStreamUrl,
    typeof window !== 'undefined' ? window.location.protocol : undefined
  );
  const useFullProxy = Boolean(rawStreamUrl) && fullProxyUrl === rawStreamUrl;
  const useProxy =
    Boolean(rawStreamUrl) && (startProxied || forcedProxyUrl === rawStreamUrl || useFullProxy);
  const effectiveUrl = rawStreamUrl
    ? useProxy
      ? buildProxiedStreamUrl(rawStreamUrl, useFullProxy)
      : rawStreamUrl
    : '';

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !effectiveUrl) {
      setIsLoading(false);
      setStreamError(null);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setStreamError(null);
    setNeedsUserPlay(false);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const fallbackToProxyOrError = (errorMsg: string) => {
      if (cancelled) return;
      if (!useProxy && /^https?:\/\//i.test(rawStreamUrl)) {
        // Automatically retry once through our server-side stream proxy (bypasses CORS/hotlink blocks)
        setForcedProxyUrl(rawStreamUrl);
        return;
      }
      if (useProxy && !useFullProxy && /^https?:\/\//i.test(rawStreamUrl)) {
        // Retry once with full proxy tunneling in case a direct HTTPS segment lacked CORS headers
        setFullProxyUrl(rawStreamUrl);
        return;
      }
      setIsLoading(false);
      setStreamError(errorMsg);
    };

    const attemptPlay = () => {
      void video.play().catch((err) => {
        if (cancelled) return;
        const name = (err as { name?: string })?.name;
        if (name === 'NotAllowedError') {
          setIsLoading(false);
          setNeedsUserPlay(true);
        }
      });
    };

    const isHls = isHlsStreamUrl(effectiveUrl);

    const onReady = () => {
      if (cancelled) return;
      setIsLoading(false);
      setStreamError(null);
      setNeedsUserPlay(false);
    };
    const onError = () => {
      fallbackToProxyOrError('پەخش نەکرایەوە');
    };

    video.addEventListener('canplay', onReady);
    video.addEventListener('playing', onReady);
    video.addEventListener('loadeddata', onReady);
    video.addEventListener('error', onError);

    if (isHls && Hls.isSupported()) {
      let mediaRecovered = false;
      let networkRetried = false;
      let triedRawFallback = false;
      const explicitM3u8 = /\.m3u8(\?|$|#)/i.test(rawStreamUrl);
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
      hlsRef.current = hls;
      hls.loadSource(effectiveUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (cancelled) return;
        setIsLoading(false);
        attemptPlay();
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (!data.fatal || cancelled) return;
        const statusCode = data.response?.code;
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !mediaRecovered) {
          mediaRecovered = true;
          hls.recoverMediaError();
          return;
        }
        if (
          data.type === Hls.ErrorTypes.NETWORK_ERROR &&
          !networkRetried &&
          statusCode !== 404 &&
          statusCode !== 410 &&
          statusCode !== 403 &&
          statusCode !== 401
        ) {
          networkRetried = true;
          hls.startLoad();
          return;
        }
        if (
          data.details === Hls.ErrorDetails.MANIFEST_PARSING_ERROR &&
          !explicitM3u8 &&
          !triedRawFallback
        ) {
          triedRawFallback = true;
          hls.destroy();
          hlsRef.current = null;
          video.src = effectiveUrl;
          video.load();
          attemptPlay();
          return;
        }
        hls.destroy();
        hlsRef.current = null;
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          fallbackToProxyOrError('فۆرماتی ڤیدیۆکە پاڵپشتی ناکرێت');
        } else if (statusCode === 404 || statusCode === 410) {
          setIsLoading(false);
          if (useProxy && statusCode === 404) {
            void fetch('/api/health', { cache: 'no-store' })
              .then(async (r) => {
                const ct = r.headers.get('content-type') || '';
                if (!r.ok || !ct.includes('application/json')) {
                  throw new Error('no-proxy');
                }
                const json = (await r.json()) as { ok?: boolean };
                if (!json?.ok) throw new Error('no-proxy');
                if (!cancelled) {
                  setStreamError('ئەم کەنالە لە سەرچاوەوە نەماوە (404)');
                }
              })
              .catch(() => {
                if (!cancelled) {
                  setStreamError(
                    'سێرڤەری پەخش لەم هۆستەدا چالاک نییە — دەبێت لەسەر AI Studio Publish یان Vercel بڵاوبکرێتەوە'
                  );
                }
              });
          } else {
            setStreamError(`ئەم کەنالە لە سەرچاوەوە نەماوە (${statusCode})`);
          }
        } else if (statusCode === 403 || statusCode === 401) {
          fallbackToProxyOrError(`سێرڤەری پەخش ڕێگەی نەدا (${statusCode})`);
        } else if (statusCode === 406) {
          setIsLoading(false);
          setStreamError('سێرڤەری IPTV پەیوەندییەکەی سنووردار کردووە (406)');
        } else if (useProxy && data.details === Hls.ErrorDetails.MANIFEST_PARSING_ERROR) {
          setIsLoading(false);
          void fetch('/api/health', { cache: 'no-store' })
            .then(async (r) => {
              const ct = r.headers.get('content-type') || '';
              if (!r.ok || !ct.includes('application/json')) throw new Error('no-proxy');
              if (!cancelled) {
                setStreamError('فۆرماتی لیستی پەخشەکە دروست نییە');
              }
            })
            .catch(() => {
              if (!cancelled) {
                setStreamError(
                  'سێرڤەری پەخش لەم هۆستەدا چالاک نییە — دەبێت لەسەر AI Studio Publish یان Vercel بڵاوبکرێتەوە'
                );
              }
            });
        } else {
          fallbackToProxyOrError('پەیوەندی بە سێرڤەری پەخش پچڕا');
        }
      });
    } else if (isHls && video.canPlayType('application/vnd.apple.mpegurl')) {
      // Safari / iOS native HLS playback
      video.src = effectiveUrl;
      video.load();
      attemptPlay();
    } else {
      video.src = effectiveUrl;
      video.load();
      attemptPlay();
    }

    return () => {
      cancelled = true;
      video.removeEventListener('canplay', onReady);
      video.removeEventListener('playing', onReady);
      video.removeEventListener('loadeddata', onReady);
      video.removeEventListener('error', onError);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      } else {
        video.removeAttribute('src');
        video.load();
      }
    };
  }, [effectiveUrl, rawStreamUrl, useProxy, useFullProxy, retryToken]);

  return (
    <section
      data-testid={`video-slot-${slotNumber}`}
      onClick={onSelect}
      aria-label={channel ? `شاشەی ${slotNumber}: ${channel.title}` : `شاشەی بەتاڵ ${slotNumber}`}
      className={`relative w-full h-full bg-black overflow-hidden transition-colors cursor-pointer ${
        isMulti
          ? isSelected
            ? 'ring-2 ring-inset ring-[#E5A93B]'
            : 'ring-1 ring-inset ring-white/15 hover:ring-white/35'
          : ''
      }`}
    >
      {channel ? (
        <>
          <video
            ref={videoRef}
            className="w-full h-full object-contain bg-black"
            preload="auto"
            playsInline
            autoPlay
            muted={isMuted}
            controls={false}
          />

          {/* Loading state */}
          {isLoading && !streamError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/50 pointer-events-none gap-2">
              <div className="w-7 h-7 rounded-full border-2 border-[#E5A93B]/30 border-t-[#E5A93B] animate-spin" />
              <span className="text-[11px] text-neutral-300">
                {useProxy ? 'پەیوەندی لە ڕێگەی سێرڤەرەوە...' : 'چاوەڕوانبە...'}
              </span>
            </div>
          )}

          {/* Browser autoplay blocked fallback */}
          {needsUserPlay && !streamError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 p-3 gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setNeedsUserPlay(false);
                  void videoRef.current?.play().catch(() => {});
                }}
                className="px-4 py-2.5 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E] text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
              >
                <Play className="w-4 h-4 fill-current" />
                دەستپێکردنی پەخش
              </button>
            </div>
          )}

          {/* Error state */}
          {streamError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/85 p-4 text-center gap-2.5">
              <p className="text-xs sm:text-sm font-semibold text-neutral-200 truncate max-w-full">
                {channel.title}
              </p>
              <p className="text-[11px] text-red-400 max-w-xs leading-relaxed">
                {streamError} — دڵنیابە لینکی کەنالەکە کاردەکات.
              </p>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRetryToken((n) => n + 1);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E] text-xs font-bold inline-flex items-center gap-1 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                دووبارە هەوڵدان
              </button>
            </div>
          )}

          {/* Compact Corner HUD inside Multi-View tiles */}
          {isMulti && (
            <div className="absolute top-0 inset-x-0 p-2 bg-gradient-to-b from-black/90 via-black/55 to-transparent flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect();
                }}
                className="flex items-center gap-2 min-w-0 text-right focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E5A93B] rounded-md"
                aria-label={`هەڵبژاردنی شاشەی ${slotNumber}`}
              >
                <span
                  className={`font-mono tabular-nums text-[11px] font-bold w-5 h-5 rounded flex items-center justify-center shrink-0 ${
                    isSelected ? 'bg-[#E5A93B] text-[#090B0E]' : 'bg-black/70 text-neutral-200'
                  }`}
                >
                  {slotNumber}
                </span>
                <ChannelLogo
                  title={channel.title}
                  logoUrl={channel.logoUrl}
                  category={channel.category}
                  size="sm"
                  className="!w-7 !h-7 !text-[10px]"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate leading-tight">
                    {channel.title}
                  </div>
                  <div className="text-[10px] text-neutral-300 font-mono tabular-nums">
                    {formatChannelNumber(channelNumber)} · {channel.quality}
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleMute();
                  }}
                  aria-label={isMuted ? `دەنگی ${channel.title} بکەرەوە` : `بێدەنگکردنی ${channel.title}`}
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-black/65 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
                >
                  {isMuted ? (
                    <VolumeX className="w-3.5 h-3.5" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-[#E5A93B]" />
                  )}
                </button>
                {onExpand && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onExpand();
                    }}
                    aria-label={`گەورەکردنی ${channel.title}`}
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-black/65 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                )}
                {onClear && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onClear();
                    }}
                    aria-label={`لابردنی ${channel.title}`}
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-black/65 hover:bg-red-500/50 text-white flex items-center justify-center transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Subtle bottom active-audio line in multi-view */}
          {isMulti && isSelected && (
            <div className="pointer-events-none absolute bottom-0 inset-x-0 h-0.5 bg-[#E5A93B]" />
          )}
        </>
      ) : (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelect();
          }}
          className="w-full h-full flex flex-col items-center justify-center p-4 text-center gap-2 bg-[#0B0E13] hover:bg-[#171B22] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E5A93B]"
        >
          <Tv className={`w-6 h-6 ${isSelected ? 'text-[#E5A93B]' : 'text-neutral-500'}`} />
          <span className="font-mono tabular-nums text-sm font-bold text-[#E5A93B]">
            شاشەی {slotNumber}
          </span>
          <p className="text-xs text-neutral-400 max-w-[200px]">
            لە لیستی کەنالەکان کەنالێک هەڵبژێرە بۆ کردنەوەی لێرە
          </p>
        </button>
      )}
    </section>
  );
}
