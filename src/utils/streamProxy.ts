export const STREAM_PROXY_PREFIX = '/api/proxy/stream?url=';

export function isProxiedStreamUrl(url: string): boolean {
  return url.startsWith(STREAM_PROXY_PREFIX) || url.startsWith('/api/proxy/stream?');
}

export function extractTargetStreamUrl(url: string): string {
  if (!isProxiedStreamUrl(url)) return url;
  try {
    const fakeOrigin = 'http://localhost';
    const parsed = new URL(url, fakeOrigin);
    return parsed.searchParams.get('url') || url;
  } catch {
    return url;
  }
}

export function buildProxiedStreamUrl(rawUrl: string, fullProxy = false): string {
  const clean = rawUrl.trim();
  if (!clean || isProxiedStreamUrl(clean)) return clean;
  const flag = fullProxy ? '&fullproxy=1' : '';
  return `${STREAM_PROXY_PREFIX}${encodeURIComponent(clean)}${flag}`;
}

export function shouldUseProxyInitially(rawUrl: string, _pageProtocol?: string): boolean {
  const trimmed = rawUrl.trim().toLowerCase();
  if (!trimmed || isProxiedStreamUrl(trimmed)) return false;
  // Virtually all http:// IPTV servers lack CORS headers and are blocked as mixed content on https:// pages
  return trimmed.startsWith('http://');
}

export function isHlsStreamUrl(url: string): boolean {
  const target = extractTargetStreamUrl(url).toLowerCase();
  return /\.m3u8(\?|$|#)/i.test(target) || (target.includes('/live/') && !/\.mp4(\?|$|#)/i.test(target));
}

export function rewriteM3u8Manifest(
  content: string,
  baseUrl: string,
  proxyPrefix = STREAM_PROXY_PREFIX,
  allowDirectHttps = false,
  fullProxy = false
): string {
  const flag = fullProxy ? '&fullproxy=1' : '';
  const toRewritten = (candidate: string): string => {
    const trimmed = candidate.trim();
    if (!trimmed || trimmed.startsWith('data:')) return trimmed;
    if (trimmed.startsWith(proxyPrefix)) return trimmed;
    try {
      const abs = new URL(trimmed, baseUrl).toString();
      if (!/^https?:\/\//i.test(abs)) return trimmed;
      const isPlaylist = /\.m3u8(\?|$|#)/i.test(abs);
      if (allowDirectHttps && abs.startsWith('https://') && !isPlaylist) {
        return abs;
      }
      return `${proxyPrefix}${encodeURIComponent(abs)}${flag}`;
    } catch {
      return trimmed;
    }
  };

  return content
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        // Rewrite URI="..." attributes inside #EXT-X-KEY, #EXT-X-MAP, #EXT-X-MEDIA, etc.
        return line.replace(/URI="([^"]+)"/gi, (_match, uriValue: string) => {
          return `URI="${toRewritten(uriValue)}"`;
        });
      }
      return toRewritten(trimmed);
    })
    .join('\n');
}

const PREWARM_COOLDOWN_MS = 12000;
const PREWARM_MAX_ENTRIES = 100;
const prewarmTimestamps = new Map<string, number>();

export function prewarmChannelStream(rawUrl: string): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  const clean = (rawUrl || '').trim();
  if (!clean || !/^https?:\/\//i.test(clean) || !isHlsStreamUrl(clean)) return;

  const now = Date.now();
  const last = prewarmTimestamps.get(clean);
  if (last && now - last < PREWARM_COOLDOWN_MS) return;

  prewarmTimestamps.set(clean, now);
  while (prewarmTimestamps.size > PREWARM_MAX_ENTRIES) {
    const firstKey = prewarmTimestamps.keys().next().value;
    if (firstKey === undefined) break;
    prewarmTimestamps.delete(firstKey);
  }

  const target = shouldUseProxyInitially(clean, window.location.protocol)
    ? buildProxiedStreamUrl(clean, false)
    : clean;

  // Fire-and-forget manifest fetch to warm DNS, redirect, and proxy/CDN cache before click
  void fetch(target, {
    method: 'GET',
    mode: 'cors',
    credentials: 'omit',
    cache: 'default',
  }).catch(() => {
    // Silent best-effort warmup
  });
}
