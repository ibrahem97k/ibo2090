import dns from 'dns/promises';
import net from 'net';
import { Readable } from 'stream';
import type { ReadableStream as NodeWebReadableStream } from 'stream/web';
import type { IncomingMessage, ServerResponse } from 'http';
import { rewriteM3u8Manifest } from '../utils/streamProxy.ts';

export interface ProxyRequest extends IncomingMessage {
  query?: Record<string, unknown>;
  body?: unknown;
}

export interface ProxyResponse extends ServerResponse {
  status?: (code: number) => ProxyResponse;
  json?: (body: unknown) => ProxyResponse | void;
  send?: (body: unknown) => ProxyResponse | void;
}

function sendJson(res: ProxyResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function sendText(res: ProxyResponse, statusCode: number, contentType: string, body: string): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', contentType);
  res.end(body);
}

function isPrivateIp(ip: string): boolean {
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
const dnsValidCache = new Map<string, number>();

export async function validateExternalUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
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
        pruneMap(dnsValidCache, DNS_CACHE_MAX);
      } catch (err) {
        if (err instanceof Error && err.message.includes('ڕێگەپێدراو')) throw err;
        throw new Error('نەتوانرا ناونیشانی سێرڤەر بدۆزرێتەوە');
      }
    }
  }
  return parsed;
}

const IPTV_USER_AGENTS = [
  'VLC/3.0.18 LibVLC/3.0.18',
  'IPTVSmartersPro/3.1.5',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
];

const REDIRECT_CACHE_MAX = 500;
const REDIRECT_CACHE_TTL_MS = 300000;
const redirectCache = new Map<string, { target: string; expiresAt: number }>();

const PLAYLIST_CACHE_MAX = 500;
const PLAYLIST_CACHE_TTL_MS = 3000;
const playlistCache = new Map<
  string,
  { body: string; directSegments: boolean; expiresAt: number }
>();

const UA_CACHE_MAX = 300;
const UA_CACHE_TTL_MS = 30 * 60 * 1000;
const preferredUaByHost = new Map<string, { ua: string; expiresAt: number }>();

const inFlightManifests = new Map<
  string,
  Promise<{ kind: 'm3u8'; body: string; directSegments: boolean } | null>
>();

const MANIFEST_CACHE_HEADER = 'public, max-age=2, s-maxage=3, stale-while-revalidate=6';
const SEGMENT_CACHE_HEADER = 'public, max-age=30, s-maxage=60, stale-while-revalidate=60';

function pruneMap<V>(map: Map<string, V>, maxEntries: number): void {
  while (map.size > maxEntries) {
    const firstKey = map.keys().next().value;
    if (firstKey === undefined) break;
    map.delete(firstKey);
  }
}

function getOrderedUserAgents(rawUrl: string): string[] {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    const cached = preferredUaByHost.get(host);
    if (cached && Date.now() <= cached.expiresAt) {
      return [cached.ua, ...IPTV_USER_AGENTS.filter((u) => u !== cached.ua)];
    }
  } catch {
    // Ignore
  }
  return IPTV_USER_AGENTS;
}

function rememberWinningUserAgent(rawUrl: string, ua: string): void {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    preferredUaByHost.set(host, { ua, expiresAt: Date.now() + UA_CACHE_TTL_MS });
    pruneMap(preferredUaByHost, UA_CACHE_MAX);
  } catch {
    // Ignore
  }
}

export async function safeFetchWithRedirects(
  initialUrl: string,
  init: RequestInit,
  maxRedirects = 6
): Promise<{ response: Response; finalUrl: string }> {
  const cached = redirectCache.get(initialUrl);
  const validCached = cached && Date.now() <= cached.expiresAt ? cached.target : null;
  let currentUrl = validCached || initialUrl;
  let lastRedirectFrom = validCached ? initialUrl : null;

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
    if (lastRedirectFrom && response.ok && lastRedirectFrom !== currentUrl) {
      redirectCache.set(lastRedirectFrom, {
        target: currentUrl,
        expiresAt: Date.now() + REDIRECT_CACHE_TTL_MS,
      });
      pruneMap(redirectCache, REDIRECT_CACHE_MAX);
    } else if (validCached && response.status >= 400) {
      redirectCache.delete(initialUrl);
    }
    return { response, finalUrl: currentUrl };
  }
  throw new Error('ژمارەی گۆڕینی لینکەکان زۆر بوو');
}

async function resilientStreamFetch(
  rawUrl: string,
  baseHeaders: Record<string, string>,
  signal: AbortSignal,
  perAttemptTimeoutMs = 8000
): Promise<{ response: Response; finalUrl: string }> {
  const retryableStatuses = new Set([403, 406, 429, 502, 503, 504]);
  const orderedUas = getOrderedUserAgents(rawUrl);
  let lastResult: { response: Response; finalUrl: string } | null = null;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < orderedUas.length; attempt++) {
    if (signal.aborted) break;
    const ua = orderedUas[attempt];
    const headers: Record<string, string> = {
      ...baseHeaders,
      'User-Agent': ua,
    };
    const attemptController = new AbortController();
    const attemptTimer = setTimeout(() => attemptController.abort(), perAttemptTimeoutMs);
    const onParentAbort = () => attemptController.abort();
    signal.addEventListener('abort', onParentAbort, { once: true });

    try {
      const result = await safeFetchWithRedirects(rawUrl, {
        signal: attemptController.signal,
        headers,
      });
      clearTimeout(attemptTimer);
      signal.removeEventListener('abort', onParentAbort);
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
      signal.removeEventListener('abort', onParentAbort);
      lastError = err;
      if (signal.aborted) throw err;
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

export async function safeFetchText(
  url: string,
  maxBytes = 16 * 1024 * 1024,
  timeoutMs = 30000
): Promise<string> {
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
    const chunks: string[] = [];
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

const catalogCache = new Map<string, { value: unknown; expiresAt: number }>();

function getCachedCatalog(key: string): unknown {
  const entry = catalogCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    catalogCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCachedCatalog(key: string, value: unknown): void {
  catalogCache.set(key, { value, expiresAt: Date.now() + 3 * 60 * 1000 });
  while (catalogCache.size > 2) {
    const firstKey = catalogCache.keys().next().value;
    if (firstKey === undefined) break;
    catalogCache.delete(firstKey);
  }
}

export function compactXtreamStreams(
  items: unknown,
  options: {
    search?: string;
    categoryId?: string;
    categoryName?: string;
    categoryMap?: Map<string, string> | null;
    limit?: number;
    offset?: number;
  } = {}
) {
  if (!Array.isArray(items)) {
    return { data: [], totalCount: 0, filteredCount: 0, offset: 0, nextOffset: 0, truncated: false };
  }
  const search = typeof options.search === 'string' ? options.search.trim().toLowerCase() : '';
  const categoryId = typeof options.categoryId === 'string' ? options.categoryId.trim() : '';
  const categoryName = typeof options.categoryName === 'string' ? options.categoryName.trim() : '';
  const categoryMap = options.categoryMap instanceof Map ? options.categoryMap : null;
  const maxItems = Math.max(1, Math.min(5000, Number(options.limit) || 2000));
  const offset = Math.max(0, Math.floor(Number(options.offset) || 0));
  const totalCount = items.length;

  const matched: Array<{
    stream_id: unknown;
    name: string;
    stream_icon: string;
    category_id: string;
    category_name: string;
  }> = [];
  let filteredCount = 0;

  for (let i = 0; i < items.length; i++) {
    const raw = items[i] as Record<string, unknown> | null;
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

export function filterCompactM3u(
  content: string,
  options: { search?: string; limit?: number; offset?: number } = {}
) {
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

async function readJsonBody(req: ProxyRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += String(chunk);
      if (raw.length > 2 * 1024 * 1024) {
        resolve({});
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function getQueryParam(req: ProxyRequest, key: string): string {
  if (req.query && typeof req.query[key] === 'string') {
    return req.query[key] as string;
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

export async function handleM3uProxy(req: ProxyRequest, res: ProxyResponse): Promise<void> {
  try {
    const body = await readJsonBody(req);
    const url = typeof body.url === 'string' ? body.url : '';
    const search = typeof body.search === 'string' ? body.search.trim() : '';
    const limit = Number(body.limit) || 2000;
    const offset = Math.max(0, Math.floor(Number(body.offset) || 0));
    if (!url || url.length > 2000) {
      sendJson(res, 400, { error: 'تکایە لینکی M3U بنووسە' });
      return;
    }
    const validated = await validateExternalUrl(url);
    const cacheKey = `m3u:${validated.toString()}`;
    let rawContent = getCachedCatalog(cacheKey);
    if (typeof rawContent !== 'string') {
      rawContent = await safeFetchText(validated.toString(), 80 * 1024 * 1024, 50000);
      setCachedCatalog(cacheKey, rawContent);
    }
    sendJson(res, 200, filterCompactM3u(rawContent as string, { search, limit, offset }));
  } catch (err) {
    const message = err instanceof Error ? err.message : 'هەڵەیەک لە خوێندنەوەی لینکی M3U ڕوویدا';
    sendJson(res, 400, { error: message });
  }
}

export async function handleXtreamProxy(req: ProxyRequest, res: ProxyResponse): Promise<void> {
  try {
    const body = await readJsonBody(req);
    const serverUrl = typeof body.serverUrl === 'string' ? body.serverUrl : '';
    const username = typeof body.username === 'string' ? body.username : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const action = typeof body.action === 'string' ? body.action : '';
    const categoryId = typeof body.categoryId === 'string' ? body.categoryId.trim() : '';
    const categoryName = typeof body.categoryName === 'string' ? body.categoryName.trim() : '';
    const search = typeof body.search === 'string' ? body.search.trim() : '';
    const limit = Number(body.limit) || 2000;
    const offset = Math.max(0, Math.floor(Number(body.offset) || 0));

    if (!serverUrl || !username || !password) {
      sendJson(res, 400, { error: 'سێرڤەر و ناوی بەکارهێنەر و وشەی نهێنی پێویستن' });
      return;
    }
    const cleanBase = serverUrl.trim().replace(/\/+$/, '');
    const allowedActions = new Set([
      '',
      'get_live_streams',
      'get_vod_streams',
      'get_series',
      'get_live_categories',
    ]);
    const safeAction = action && allowedActions.has(action) ? action : '';
    const apiUrl = new URL(`${cleanBase}/player_api.php`);
    apiUrl.searchParams.set('username', username.trim());
    apiUrl.searchParams.set('password', password.trim());
    if (safeAction) {
      apiUrl.searchParams.set('action', safeAction);
    }
    if (safeAction === 'get_live_streams' && categoryId) {
      apiUrl.searchParams.set('category_id', categoryId);
    }
    const validated = await validateExternalUrl(apiUrl.toString());

    if (safeAction === 'get_live_streams') {
      const cacheKey = `xtream:${validated.toString()}`;
      let cached = getCachedCatalog(cacheKey) as {
        parsed: unknown;
        categoryMap: Map<string, string>;
      } | null;
      if (!cached) {
        const categoryMap = new Map<string, string>();
        let categoriesPromise: Promise<unknown> = Promise.resolve(null);
        if (!categoryName) {
          const catUrl = new URL(`${cleanBase}/player_api.php`);
          catUrl.searchParams.set('username', username.trim());
          catUrl.searchParams.set('password', password.trim());
          catUrl.searchParams.set('action', 'get_live_categories');
          categoriesPromise = validateExternalUrl(catUrl.toString())
            .then((v) => safeFetchText(v.toString(), 6 * 1024 * 1024, 20000))
            .then((text) => JSON.parse(text) as unknown)
            .catch(() => null);
        }
        const [raw, catsParsed] = await Promise.all([
          safeFetchText(validated.toString(), 96 * 1024 * 1024, 50000),
          categoriesPromise,
        ]);
        if (Array.isArray(catsParsed)) {
          for (const c of catsParsed) {
            if (
              c &&
              typeof c === 'object' &&
              (c as Record<string, unknown>).category_id !== undefined
            ) {
              const rec = c as Record<string, unknown>;
              categoryMap.set(
                String(rec.category_id),
                String(rec.category_name ?? rec.category_id).trim().slice(0, 80)
              );
            }
          }
        }
        const parsed = JSON.parse(raw) as unknown;
        cached = { parsed, categoryMap };
        if (Array.isArray(parsed)) {
          setCachedCatalog(cacheKey, cached);
        }
      }
      const compacted = compactXtreamStreams(cached.parsed, {
        search,
        categoryId,
        categoryName,
        categoryMap: cached.categoryMap,
        limit,
        offset,
      });
      sendJson(res, 200, {
        ...compacted,
        categories: Array.from(cached.categoryMap.entries()).map(([category_id, category_name]) => ({
          category_id,
          category_name,
        })),
      });
      return;
    }

    const raw = await safeFetchText(validated.toString(), 96 * 1024 * 1024, 50000);
    const parsed = JSON.parse(raw) as unknown;

    if (safeAction === 'get_live_categories') {
      const cats = Array.isArray(parsed)
        ? parsed
            .filter(
              (c): c is Record<string, unknown> =>
                Boolean(c && typeof c === 'object' && (c as Record<string, unknown>).category_id !== undefined)
            )
            .map((c) => ({
              category_id: String(c.category_id),
              category_name: String(c.category_name ?? c.category_id).trim().slice(0, 80),
            }))
        : [];
      sendJson(res, 200, { data: cats, totalCount: cats.length });
      return;
    }

    if (Array.isArray(parsed)) {
      const capped = parsed.slice(0, Math.max(1, Math.min(500, limit)));
      sendJson(res, 200, {
        data: capped,
        totalCount: parsed.length,
        filteredCount: parsed.length,
        truncated: parsed.length > capped.length,
      });
      return;
    }

    sendJson(res, 200, { data: parsed });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'نەتوانرا پەیوەندی بە سێرڤەری Xtream بکرێت';
    sendJson(res, 400, { error: message });
  }
}

export async function handleStreamProxy(req: ProxyRequest, res: ProxyResponse): Promise<void> {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
  res.setHeader(
    'Access-Control-Expose-Headers',
    'Content-Length, Content-Range, Accept-Ranges, X-IBO-Proxy, X-IBO-Direct-Segments, X-IBO-Cache'
  );
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-IBO-Proxy', '1');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const rawUrl = getQueryParam(req, 'url');
  const fullProxy = getQueryParam(req, 'fullproxy') === '1';
  if (!rawUrl || rawUrl.length > 2000) {
    sendJson(res, 400, { error: 'لینکی پەخش دروست نییە' });
    return;
  }

  const cacheKey = `${fullProxy ? 'F' : 'A'}:${rawUrl}`;
  const isPlaylistHint = /\.m3u8(\?|$|#)/i.test(rawUrl) || rawUrl.includes('/live/');
  if (req.method === 'GET' && isPlaylistHint) {
    const cached = playlistCache.get(cacheKey);
    if (cached && Date.now() <= cached.expiresAt) {
      if (cached.directSegments) {
        res.setHeader('X-IBO-Direct-Segments', '1');
      }
      res.setHeader('X-IBO-Cache', 'HIT');
      res.setHeader('Cache-Control', MANIFEST_CACHE_HEADER);
      sendText(res, 200, 'application/vnd.apple.mpegurl; charset=utf-8', cached.body);
      return;
    }

    const inFlight = inFlightManifests.get(cacheKey);
    if (inFlight) {
      try {
        const shared = await inFlight;
        if (shared?.kind === 'm3u8') {
          if (shared.directSegments) {
            res.setHeader('X-IBO-Direct-Segments', '1');
          }
          res.setHeader('X-IBO-Cache', 'COALESCED');
          res.setHeader('Cache-Control', MANIFEST_CACHE_HEADER);
          sendText(res, 200, 'application/vnd.apple.mpegurl; charset=utf-8', shared.body);
          return;
        }
      } catch {
        // Fall through to fresh fetch
      }
    }
  }

  const controller = new AbortController();
  const abortTimer = setTimeout(() => controller.abort(), 20000);
  let headerReceived = false;
  let pipingStarted = false;
  let isSharedOwner = false;
  const sharedHolder: {
    resolve: ((v: { kind: 'm3u8'; body: string; directSegments: boolean } | null) => void) | null;
  } = { resolve: null };

  const resolveSharedOnce = (
    value: { kind: 'm3u8'; body: string; directSegments: boolean } | null
  ) => {
    const fn = sharedHolder.resolve;
    if (fn) {
      sharedHolder.resolve = null;
      fn(value);
    }
  };

  const onClose = () => {
    if (!res.writableEnded && !isSharedOwner) {
      controller.abort();
    }
  };
  res.on('close', onClose);

  try {
    const headers: Record<string, string> = {
      Accept: '*/*',
    };
    const range = req.headers.range;
    if (typeof range === 'string' && /^bytes=\d*-\d*$/.test(range.trim())) {
      headers.Range = range.trim();
    }

    if (req.method === 'GET' && isPlaylistHint && !inFlightManifests.has(cacheKey)) {
      isSharedOwner = true;
      const sharedPromise = new Promise<{ kind: 'm3u8'; body: string; directSegments: boolean } | null>(
        (resolve) => {
          sharedHolder.resolve = resolve;
        }
      );
      inFlightManifests.set(cacheKey, sharedPromise);
      void sharedPromise.finally(() => {
        if (inFlightManifests.get(cacheKey) === sharedPromise) {
          inFlightManifests.delete(cacheKey);
        }
      });
    }

    const { response, finalUrl } = await resilientStreamFetch(rawUrl, headers, controller.signal);
    headerReceived = true;
    clearTimeout(abortTimer);

    if (!response.ok && response.status !== 206) {
      resolveSharedOnce(null);
      sendJson(res, response.status, {
        error: `سێرڤەری پەخش وەڵامی ${response.status}ی گەڕاندەوە`,
      });
      return;
    }

    if (req.method === 'HEAD') {
      resolveSharedOnce(null);
      res.statusCode = response.status;
      const ct = response.headers.get('content-type');
      if (ct) res.setHeader('Content-Type', ct);
      const cl = response.headers.get('content-length');
      if (cl) res.setHeader('Content-Length', cl);
      res.end();
      return;
    }

    const upstreamContentType = (response.headers.get('content-type') || '').toLowerCase();
    const upstreamAcao = (response.headers.get('access-control-allow-origin') || '').trim();
    const allowDirectHttps =
      !fullProxy && finalUrl.startsWith('https://') && upstreamAcao === '*';
    const isTextLike = upstreamContentType.startsWith('text/');
    const looksLikeM3u8 =
      upstreamContentType.includes('mpegurl') || /\.m3u8(\?|$|#)/i.test(finalUrl);

    if (looksLikeM3u8 || isTextLike) {
      const text = await response.text();
      if (text.length > 4 * 1024 * 1024) {
        resolveSharedOnce(null);
        sendJson(res, 502, { error: 'لیستی HLS زۆر گەورەیە' });
        return;
      }
      if (looksLikeM3u8 || text.trimStart().startsWith('#EXTM3U')) {
        if (allowDirectHttps) {
          res.setHeader('X-IBO-Direct-Segments', '1');
        }
        const rewritten = rewriteM3u8Manifest(
          text,
          finalUrl,
          undefined,
          allowDirectHttps,
          fullProxy
        );
        playlistCache.set(cacheKey, {
          body: rewritten,
          directSegments: allowDirectHttps,
          expiresAt: Date.now() + PLAYLIST_CACHE_TTL_MS,
        });
        pruneMap(playlistCache, PLAYLIST_CACHE_MAX);
        resolveSharedOnce({ kind: 'm3u8', body: rewritten, directSegments: allowDirectHttps });
        res.setHeader('Cache-Control', MANIFEST_CACHE_HEADER);
        sendText(res, 200, 'application/vnd.apple.mpegurl; charset=utf-8', rewritten);
        return;
      }
      resolveSharedOnce(null);
      sendText(res, response.status, upstreamContentType || 'text/plain; charset=utf-8', text);
      return;
    }

    resolveSharedOnce(null);
    res.statusCode = response.status;
    if (/\.(ts|m4s|aac|m4v|key)(\?|$|#)/i.test(finalUrl)) {
      res.setHeader('Cache-Control', SEGMENT_CACHE_HEADER);
    }
    if (upstreamContentType) {
      res.setHeader('Content-Type', upstreamContentType);
    } else if (/\.ts(\?|$|#)/i.test(finalUrl)) {
      res.setHeader('Content-Type', 'video/mp2t');
    } else if (/\.mp4(\?|$|#)/i.test(finalUrl)) {
      res.setHeader('Content-Type', 'video/mp4');
    }
    const contentLength = response.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    const contentRange = response.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);
    const acceptRanges = response.headers.get('accept-ranges');
    if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);

    if (!response.body) {
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(response.body as unknown as NodeWebReadableStream);
    pipingStarted = true;
    const cleanupPipe = () => {
      res.off('close', onClose);
      res.off('finish', cleanupPipe);
      res.off('close', cleanupPipe);
      nodeStream.destroy();
    };
    res.once('finish', cleanupPipe);
    res.once('close', cleanupPipe);
    nodeStream.on('error', () => {
      res.off('close', onClose);
      res.off('finish', cleanupPipe);
      res.off('close', cleanupPipe);
      if (!res.headersSent) res.statusCode = 502;
      if (!res.writableEnded) res.end();
    });
    nodeStream.pipe(res);
  } catch (err) {
    clearTimeout(abortTimer);
    resolveSharedOnce(null);
    if (controller.signal.aborted && headerReceived) {
      if (!res.writableEnded) res.end();
      return;
    }
    if (!res.headersSent) {
      const msg = err instanceof Error ? err.message : 'نەتوانرا پەخشەکە بگەیەنرێت';
      sendJson(res, 502, { error: msg });
    } else if (!res.writableEnded) {
      res.end();
    }
  } finally {
    resolveSharedOnce(null);
    if (!pipingStarted) {
      res.off('close', onClose);
    }
  }
}
