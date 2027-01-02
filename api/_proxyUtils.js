import dns from 'dns/promises';
import net from 'net';

export const STREAM_PROXY_PREFIX = '/api/proxy/stream?url=';

export function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    return (
      normalized === '::1' ||
      normalized === '::' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe80') ||
      normalized.includes('::ffff:127.') ||
      normalized.includes('::ffff:10.') ||
      normalized.includes('::ffff:192.168.')
    );
  }
  return true;
}

const DNS_CACHE_MAX = 1000;
const DNS_CACHE_TTL_MS = 300000;
const dnsValidCache = new Map();

export async function validateExternalUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl).trim());
  } catch {
    throw new Error('لینکەکە دروست نییە');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('تەنها لینکی http یان https قبوڵ دەکرێت');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('دەستگەیشتن بەم ناونیشانە ڕێگەپێدراو نییە');
  }
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error('دەستگەیشتن بە تۆڕی ناوخۆیی ڕێگەپێدراو نییە');
    }
  } else {
    const cachedAt = dnsValidCache.get(hostname);
    if (!cachedAt || Date.now() > cachedAt) {
      try {
        const addresses = await dns.lookup(hostname, { all: true });
        if (!addresses.length || addresses.some((a) => isPrivateIp(a.address))) {
          throw new Error('ناونیشانی سێرڤەر ڕێگەپێدراو نییە');
        }
        dnsValidCache.set(hostname, Date.now() + DNS_CACHE_TTL_MS);
        pruneCache(dnsValidCache, DNS_CACHE_MAX);
      } catch (err) {
        if (err instanceof Error && err.message.includes('ڕێگەپێدراو')) throw err;
        throw new Error('نەتوانرا ناونیشانی سێرڤەر بدۆزرێتەوە');
      }
    }
  }
  return parsed;
}

export const IPTV_USER_AGENTS = [
  'VLC/3.0.18 LibVLC/3.0.18',
  'IPTVSmartersPro/3.1.5',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
];

const REDIRECT_CACHE_MAX = 500;
const REDIRECT_CACHE_TTL_MS = 300000;
const redirectCache = new Map();

const PLAYLIST_CACHE_MAX = 500;
const PLAYLIST_CACHE_TTL_MS = 3000;
const playlistCache = new Map();

const UA_CACHE_MAX = 300;
const UA_CACHE_TTL_MS = 30 * 60 * 1000;
const preferredUaByHost = new Map();

const inFlightManifests = new Map();

function pruneCache(map, maxEntries) {
  while (map.size > maxEntries) {
    const firstKey = map.keys().next().value;
    if (firstKey === undefined) break;
    map.delete(firstKey);
  }
}

export function getCachedPlaylist(key) {
  const entry = playlistCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    playlistCache.delete(key);
    return null;
  }
  return entry;
}

export function setCachedPlaylist(key, body, directSegments) {
  playlistCache.set(key, {
    body,
    directSegments: Boolean(directSegments),
    expiresAt: Date.now() + PLAYLIST_CACHE_TTL_MS,
  });
  pruneCache(playlistCache, PLAYLIST_CACHE_MAX);
}

export function getInFlightManifest(key) {
  return inFlightManifests.get(key) || null;
}

export function setInFlightManifest(key, promise) {
  inFlightManifests.set(key, promise);
  promise.finally(() => {
    if (inFlightManifests.get(key) === promise) {
      inFlightManifests.delete(key);
    }
  });
}

function getOrderedUserAgents(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    const cached = preferredUaByHost.get(host);
    if (cached && Date.now() <= cached.expiresAt) {
      return [cached.ua, ...IPTV_USER_AGENTS.filter((u) => u !== cached.ua)];
    }
  } catch {
    // Ignore invalid URL here
  }
  return IPTV_USER_AGENTS;
}

function rememberWinningUserAgent(rawUrl, ua) {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    preferredUaByHost.set(host, { ua, expiresAt: Date.now() + UA_CACHE_TTL_MS });
    pruneCache(preferredUaByHost, UA_CACHE_MAX);
  } catch {
    // Ignore
  }
}

const CATALOG_CACHE_MAX = 2;
const CATALOG_CACHE_TTL_MS = 3 * 60 * 1000;
const catalogCache = new Map();

export function getCachedCatalog(key) {
  const entry = catalogCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    catalogCache.delete(key);
    return null;
  }
  return entry.value;
}

export function setCachedCatalog(key, value) {
  catalogCache.set(key, {
    value,
    expiresAt: Date.now() + CATALOG_CACHE_TTL_MS,
  });
  pruneCache(catalogCache, CATALOG_CACHE_MAX);
}

function getCachedRedirect(url) {
  const entry = redirectCache.get(url);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    redirectCache.delete(url);
    return null;
  }
  return entry.target;
}

function setCachedRedirect(url, target) {
  if (!url || !target || url === target) return;
  redirectCache.set(url, { target, expiresAt: Date.now() + REDIRECT_CACHE_TTL_MS });
  pruneCache(redirectCache, REDIRECT_CACHE_MAX);
}

export async function safeFetchWithRedirects(initialUrl, init, maxRedirects = 6) {
  const cachedTarget = getCachedRedirect(initialUrl);
  let currentUrl = cachedTarget || initialUrl;
  let lastRedirectFrom = cachedTarget ? initialUrl : null;

  for (let i = 0; i <= maxRedirects; i++) {
    await validateExternalUrl(currentUrl);
    const response = await fetch(currentUrl, {
      ...init,
      redirect: 'manual',
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.body?.cancel?.().catch(() => {});
      if (!location) {
        throw new Error('لینک ئاراستەکراوە بەبێ ناونیشانی نوێ');
      }
      const nextUrl = new URL(location, currentUrl).toString();
      if (i === 0 && (response.status === 301 || response.status === 308)) {
        lastRedirectFrom = initialUrl;
      }
      currentUrl = nextUrl;
      continue;
    }
    if (lastRedirectFrom && response.ok) {
      setCachedRedirect(lastRedirectFrom, currentUrl);
    } else if (cachedTarget && response.status >= 400) {
      redirectCache.delete(initialUrl);
    }
    return { response, finalUrl: currentUrl };
  }
  throw new Error('ژمارەی گۆڕینی لینکەکان زۆر بوو');
}

export async function resilientStreamFetch(rawUrl, baseHeaders, signal, perAttemptTimeoutMs = 8000) {
  const retryableStatuses = new Set([403, 406, 429, 502, 503, 504]);
  const orderedUas = getOrderedUserAgents(rawUrl);
  let lastResult = null;
  let lastError = null;

  for (let attempt = 0; attempt < orderedUas.length; attempt++) {
    if (signal?.aborted) break;
    const ua = orderedUas[attempt];
    const headers = {
      ...baseHeaders,
      'User-Agent': ua,
    };
    const attemptController = new AbortController();
    const attemptTimer = setTimeout(() => attemptController.abort(), perAttemptTimeoutMs);
    const onParentAbort = () => attemptController.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });

    try {
      const result = await safeFetchWithRedirects(rawUrl, {
        signal: attemptController.signal,
        headers,
      });
      clearTimeout(attemptTimer);
      signal?.removeEventListener('abort', onParentAbort);
      lastResult = result;
      if (result.response.ok || result.response.status === 206) {
        rememberWinningUserAgent(rawUrl, ua);
        return result;
      }
      if (!retryableStatuses.has(result.response.status) || attempt === orderedUas.length - 1) {
        return result;
      }
      await result.response.body?.cancel?.().catch(() => {});
      await new Promise((r) => setTimeout(r, 50));
    } catch (err) {
      clearTimeout(attemptTimer);
      signal?.removeEventListener('abort', onParentAbort);
      lastError = err;
      if (signal?.aborted) throw err;
      if (err instanceof Error && err.message.includes('ڕێگەپێدراو')) {
        throw err;
      }
      if (attempt < orderedUas.length - 1) {
        await new Promise((r) => setTimeout(r, 50));
      }
    }
  }
  if (lastResult) return lastResult;
  throw lastError || new Error('نەتوانرا پەیوەندی بە سێرڤەری پەخش بکرێت');
}

export async function safeFetchText(url, maxBytes = 16 * 1024 * 1024, timeoutMs = 30000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const maxMb = Math.max(1, Math.round(maxBytes / (1024 * 1024)));
  try {
    const { response } = await safeFetchWithRedirects(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18',
        Accept: '*/*',
      },
    });
    if (!response.ok) {
      throw new Error(`سێرڤەر وەڵامی هەڵەی گەڕاندەوە (${response.status})`);
    }
    if (!response.body || typeof response.body.getReader !== 'function') {
      const text = await response.text();
      if (text.length > maxBytes) {
        throw new Error(`قەبارەی فایلەکە زۆر گەورەیە (زیاتر لە ${maxMb}MB)`);
      }
      return text;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let totalBytes = 0;
    const chunks = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error(
          `قەبارەی لیستی کەنالەکان زۆر گەورەیە (زیاتر لە ${maxMb}MB). تکایە سەرەتا بەشێک هەڵبژێرە یان وشەی گەڕان بنووسە.`
        );
      }
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
    return chunks.join('');
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('وەڵامدانەوەی سێرڤەر زۆری خایاند. تکایە بەشێکی دیاریکراو هەڵبژێرە یان دووبارە هەوڵبدەرەوە.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export function compactXtreamStreams(items, options = {}) {
  if (!Array.isArray(items)) {
    return { data: [], totalCount: 0, filteredCount: 0, offset: 0, nextOffset: 0, truncated: false };
  }
  const search = typeof options.search === 'string' ? options.search.trim().toLowerCase() : '';
  const categoryId =
    typeof options.categoryId === 'string' ? options.categoryId.trim() : '';
  const categoryName =
    typeof options.categoryName === 'string' ? options.categoryName.trim() : '';
  const categoryMap = options.categoryMap instanceof Map ? options.categoryMap : null;
  const maxItems = Math.max(1, Math.min(5000, Number(options.limit) || 2000));
  const offset = Math.max(0, Math.floor(Number(options.offset) || 0));
  const totalCount = items.length;

  const matched = [];
  let filteredCount = 0;
  for (let i = 0; i < items.length; i++) {
    const raw = items[i];
    if (!raw || typeof raw !== 'object') continue;
    const name = String(raw.name ?? '').trim();
    const streamId = raw.stream_id ?? raw.id;
    if (!name || streamId === undefined || streamId === null) continue;
    const itemCatId = String(raw.category_id ?? '').trim();
    if (categoryId && itemCatId !== categoryId) continue;
    const mappedCatName =
      categoryName ||
      (categoryMap && itemCatId ? categoryMap.get(itemCatId) || '' : '') ||
      String(raw.category_name ?? '').trim();
    if (
      search &&
      !name.toLowerCase().includes(search) &&
      !mappedCatName.toLowerCase().includes(search)
    ) {
      continue;
    }
    if (filteredCount >= offset && matched.length < maxItems) {
      const icon = typeof raw.stream_icon === 'string' ? raw.stream_icon.trim() : '';
      matched.push({
        stream_id: streamId,
        name: name.slice(0, 120),
        stream_icon: /^https?:\/\//i.test(icon) ? icon.slice(0, 500) : '',
        category_id: itemCatId,
        category_name: mappedCatName.slice(0, 80),
      });
    }
    filteredCount++;
  }
  const nextOffset = offset + matched.length;
  return {
    data: matched,
    totalCount,
    filteredCount,
    offset,
    nextOffset,
    truncated: nextOffset < filteredCount,
  };
}

export function filterCompactM3u(content, options = {}) {
  const search = typeof options.search === 'string' ? options.search.trim().toLowerCase() : '';
  const maxItems = Math.max(1, Math.min(5000, Number(options.limit) || 2000));
  const offset = Math.max(0, Math.floor(Number(options.offset) || 0));
  const lines = String(content || '').split(/\r?\n/);
  const output = ['#EXTM3U'];
  let pendingExtinf = '';
  let totalCount = 0;
  let matchedCount = 0;
  let includedCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      pendingExtinf = line;
      continue;
    }
    if (line.startsWith('#')) continue;
    if (/^https?:\/\//i.test(line)) {
      totalCount++;
      const matches =
        !search ||
        pendingExtinf.toLowerCase().includes(search) ||
        line.toLowerCase().includes(search);
      if (matches) {
        if (matchedCount >= offset && includedCount < maxItems) {
          if (pendingExtinf) output.push(pendingExtinf);
          output.push(line);
          includedCount++;
        }
        matchedCount++;
      }
      pendingExtinf = '';
    }
  }
  const nextOffset = offset + includedCount;
  return {
    content: output.join('\n'),
    totalCount,
    filteredCount: matchedCount,
    offset,
    nextOffset,
    truncated: nextOffset < matchedCount,
  };
}

export function rewriteM3u8Manifest(
  content,
  baseUrl,
  proxyPrefix = STREAM_PROXY_PREFIX,
  allowDirectHttps = false,
  fullProxy = false
) {
  const flag = fullProxy ? '&fullproxy=1' : '';
  const toRewritten = (candidate) => {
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
        return line.replace(/URI="([^"]+)"/gi, (_match, uriValue) => `URI="${toRewritten(uriValue)}"`);
      }
      return toRewritten(trimmed);
    })
    .join('\n');
}

export async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += String(chunk);
      if (raw.length > 2 * 1024 * 1024) resolve({});
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

export function getQueryParam(req, key) {
  if (req.query && typeof req.query[key] === 'string') {
    return req.query[key];
  }
  if (req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      return parsed.searchParams.get(key) || '';
    } catch {
      return '';
    }
  }
  return '';
}
