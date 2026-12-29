import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dns from 'dns/promises';
import net from 'net';
import { Readable } from 'stream';
import type { ReadableStream as NodeWebReadableStream } from 'stream/web';
import dotenv from 'dotenv';
import { rewriteM3u8Manifest } from './src/utils/streamProxy.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '2mb' }));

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

async function validateExternalUrl(rawUrl: string): Promise<URL> {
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

async function safeFetchWithRedirects(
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

async function safeFetchText(url: string, maxBytes = 4 * 1024 * 1024): Promise<string> {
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

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, app: 'IBO IPTV 4K' });
});

app.post('/api/proxy/m3u', async (req, res) => {
  try {
    const { url } = req.body as { url?: string };
    if (!url || typeof url !== 'string' || url.length > 2000) {
      res.status(400).json({ error: 'تکایە لینکی M3U بنووسە' });
      return;
    }
    const validated = await validateExternalUrl(url);
    const content = await safeFetchText(validated.toString());
    res.json({ content });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'هەڵەیەک لە خوێندنەوەی لینکی M3U ڕوویدا';
    res.status(400).json({ error: message });
  }
});

app.post('/api/proxy/xtream', async (req, res) => {
  try {
    const { serverUrl, username, password, action } = req.body as {
      serverUrl?: string;
      username?: string;
      password?: string;
      action?: string;
    };
    if (!serverUrl || !username || !password) {
      res.status(400).json({ error: 'سێرڤەر و ناوی بەکارهێنەر و وشەی نهێنی پێویستن' });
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
    apiUrl.searchParams.set('username', String(username).trim());
    apiUrl.searchParams.set('password', String(password).trim());
    if (safeAction) {
      apiUrl.searchParams.set('action', safeAction);
    }
    const validated = await validateExternalUrl(apiUrl.toString());
    const raw = await safeFetchText(validated.toString(), 6 * 1024 * 1024);
    const data = JSON.parse(raw);
    res.json({ data });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'نەتوانرا پەیوەندی بە سێرڤەری Xtream بکرێت';
    res.status(400).json({ error: message });
  }
});

// Secure SSRF-protected live stream & HLS playlist proxy (fixes HTTP mixed-content and CORS)
app.get('/api/proxy/stream', async (req, res) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
  if (!rawUrl || rawUrl.length > 2000) {
    res.status(400).json({ error: 'لینکی پەخش دروست نییە' });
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

    if (!response.ok && response.status !== 206) {
      res.status(response.status).json({ error: `سێرڤەری پەخش وەڵامی ${response.status}ی گەڕاندەوە` });
      return;
    }

    const upstreamContentType = (response.headers.get('content-type') || '').toLowerCase();
    const looksLikeM3u8 =
      upstreamContentType.includes('mpegurl') ||
      /\.m3u8(\?|$|#)/i.test(finalUrl);

    if (looksLikeM3u8) {
      const text = await response.text();
      if (text.length > 4 * 1024 * 1024) {
        res.status(502).json({ error: 'لیستی HLS زۆر گەورەیە' });
        return;
      }
      const rewritten = rewriteM3u8Manifest(text, finalUrl);
      res.status(200);
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.send(rewritten);
      return;
    }

    res.status(response.status);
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
      if (!res.headersSent) res.status(502);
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
      res.status(502).json({ error: msg });
    } else if (!res.writableEnded) {
      res.end();
    }
  } finally {
    if (!pipingStarted) {
      res.off('close', onClose);
    }
  }
});

const SELF_DESTRUCT_SW = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    await self.registration.unregister();
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) {
      if ('navigate' in client) client.navigate(client.url).catch(() => {});
    }
  })());
});
`;

async function startServer() {
  // Force legacy dev service workers (/dev-sw.js) to clear caches and unregister themselves
  app.get('/dev-sw.js', (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.send(SELF_DESTRUCT_SW);
  });

  if (process.env.NODE_ENV !== 'production') {
    app.get('/sw.js', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.send(SELF_DESTRUCT_SW);
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use('/api', (_req, res) => {
      res.status(404).json({ error: 'ئەم ڕێڕەوە لە سێرڤەردا نییە' });
    });
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest'
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`IBO IPTV 4K server listening on http://localhost:${PORT}`);
  });
}

startServer();
