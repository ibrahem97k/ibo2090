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
    try {
      const addresses = await dns.lookup(hostname, { all: true });
      if (!addresses.length || addresses.some((a) => isPrivateIp(a.address))) {
        throw new Error('ناونیشانی سێرڤەر ڕێگەپێدراو نییە');
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('ڕێگەپێدراو')) throw err;
      throw new Error('نەتوانرا ناونیشانی سێرڤەر بدۆزرێتەوە');
    }
  }
  return parsed;
}

export async function safeFetchWithRedirects(
  initialUrl: string,
  init: RequestInit,
  maxRedirects = 5
): Promise<{ response: Response; finalUrl: string }> {
  let currentUrl = initialUrl;
  for (let i = 0; i <= maxRedirects; i++) {
    await validateExternalUrl(currentUrl);
    const response = await fetch(currentUrl, {
      ...init,
      redirect: 'manual',
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new Error('لینک ئاراستەکراوە بەبێ ناونیشانی نوێ');
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }
    return { response, finalUrl: currentUrl };
  }
  throw new Error('ژمارەی گۆڕینی لینکەکان زۆر بوو');
}

export async function safeFetchText(url: string, maxBytes = 4 * 1024 * 1024): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const { response } = await safeFetchWithRedirects(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'IBO-IPTV-4K/1.0',
        Accept: '*/*',
      },
    });
    if (!response.ok) {
      throw new Error(`سێرڤەر وەڵامی هەڵەی گەڕاندەوە (${response.status})`);
    }
    const text = await response.text();
    if (text.length > maxBytes) {
      throw new Error('قەبارەی فایلەکە زۆر گەورەیە (زیاتر لە 4MB)');
    }
    return text;
  } finally {
    clearTimeout(timeout);
  }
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
    if (!url || url.length > 2000) {
      sendJson(res, 400, { error: 'تکایە لینکی M3U بنووسە' });
      return;
    }
    const validated = await validateExternalUrl(url);
    const content = await safeFetchText(validated.toString());
    sendJson(res, 200, { content });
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
    const validated = await validateExternalUrl(apiUrl.toString());
    const raw = await safeFetchText(validated.toString(), 6 * 1024 * 1024);
    const data = JSON.parse(raw);
    sendJson(res, 200, { data });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'نەتوانرا پەیوەندی بە سێرڤەری Xtream بکرێت';
    sendJson(res, 400, { error: message });
  }
}

export async function handleStreamProxy(req: ProxyRequest, res: ProxyResponse): Promise<void> {
  const rawUrl = getQueryParam(req, 'url');
  if (!rawUrl || rawUrl.length > 2000) {
    sendJson(res, 400, { error: 'لینکی پەخش دروست نییە' });
    return;
  }

  const controller = new AbortController();
  const abortTimer = setTimeout(() => controller.abort(), 20000);
  let headerReceived = false;
  let pipingStarted = false;

  const onClose = () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  };
  res.on('close', onClose);

  try {
    const headers: Record<string, string> = {
      'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18',
      Accept: '*/*',
    };
    const range = req.headers.range;
    if (typeof range === 'string' && /^bytes=\d*-\d*$/.test(range.trim())) {
      headers.Range = range.trim();
    }

    const { response, finalUrl } = await safeFetchWithRedirects(rawUrl, {
      signal: controller.signal,
      headers,
    });
    headerReceived = true;
    clearTimeout(abortTimer);

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-IBO-Proxy', '1');

    if (!response.ok && response.status !== 206) {
      sendJson(res, response.status, {
        error: `سێرڤەری پەخش وەڵامی ${response.status}ی گەڕاندەوە`,
      });
      return;
    }

    const upstreamContentType = (response.headers.get('content-type') || '').toLowerCase();
    const looksLikeM3u8 =
      upstreamContentType.includes('mpegurl') || /\.m3u8(\?|$|#)/i.test(finalUrl);

    if (looksLikeM3u8) {
      const text = await response.text();
      if (text.length > 4 * 1024 * 1024) {
        sendJson(res, 502, { error: 'لیستی HLS زۆر گەورەیە' });
        return;
      }
      const rewritten = rewriteM3u8Manifest(text, finalUrl);
      sendText(res, 200, 'application/vnd.apple.mpegurl; charset=utf-8', rewritten);
      return;
    }

    res.statusCode = response.status;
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
    if (!pipingStarted) {
      res.off('close', onClose);
    }
  }
}
