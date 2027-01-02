import { Readable } from 'stream';
import {
  getCachedPlaylist,
  getInFlightManifest,
  getQueryParam,
  resilientStreamFetch,
  rewriteM3u8Manifest,
  sendJson,
  setCachedPlaylist,
  setInFlightManifest,
} from '../_proxyUtils.js';

const MANIFEST_CACHE_HEADER = 'public, max-age=2, s-maxage=3, stale-while-revalidate=6';
const SEGMENT_CACHE_HEADER = 'public, max-age=30, s-maxage=60, stale-while-revalidate=60';

export default async function handler(req, res) {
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
    const cached = getCachedPlaylist(cacheKey);
    if (cached) {
      if (cached.directSegments) {
        res.setHeader('X-IBO-Direct-Segments', '1');
      }
      res.setHeader('X-IBO-Cache', 'HIT');
      res.setHeader('Cache-Control', MANIFEST_CACHE_HEADER);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.end(cached.body);
      return;
    }

    const inFlight = getInFlightManifest(cacheKey);
    if (inFlight) {
      try {
        const shared = await inFlight;
        if (shared?.kind === 'm3u8') {
          if (shared.directSegments) {
            res.setHeader('X-IBO-Direct-Segments', '1');
          }
          res.setHeader('X-IBO-Cache', 'COALESCED');
          res.setHeader('Cache-Control', MANIFEST_CACHE_HEADER);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
          res.end(shared.body);
          return;
        }
      } catch {
        // Fall through to fresh fetch on coalesced miss
      }
    }
  }

  const controller = new AbortController();
  const abortTimer = setTimeout(() => controller.abort(), 20000);
  let headerReceived = false;
  let pipingStarted = false;
  let resolveShared = null;

  const onClose = () => {
    if (!res.writableEnded && !resolveShared) {
      controller.abort();
    }
  };
  res.on('close', onClose);

  try {
    const headers = {
      Accept: '*/*',
    };
    const range = req.headers?.range;
    if (typeof range === 'string' && /^bytes=\d*-\d*$/.test(range.trim())) {
      headers.Range = range.trim();
    }

    if (req.method === 'GET' && isPlaylistHint && !getInFlightManifest(cacheKey)) {
      const sharedPromise = new Promise((resolve) => {
        resolveShared = resolve;
      });
      setInFlightManifest(cacheKey, sharedPromise);
    }

    const { response, finalUrl } = await resilientStreamFetch(rawUrl, headers, controller.signal);
    headerReceived = true;
    clearTimeout(abortTimer);

    if (!response.ok && response.status !== 206) {
      resolveShared?.(null);
      resolveShared = null;
      sendJson(res, response.status, {
        error: `سێرڤەری پەخش وەڵامی ${response.status}ی گەڕاندەوە`,
      });
      return;
    }

    if (req.method === 'HEAD') {
      resolveShared?.(null);
      resolveShared = null;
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
        resolveShared?.(null);
        resolveShared = null;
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
        setCachedPlaylist(cacheKey, rewritten, allowDirectHttps);
        resolveShared?.({ kind: 'm3u8', body: rewritten, directSegments: allowDirectHttps });
        resolveShared = null;
        res.setHeader('Cache-Control', MANIFEST_CACHE_HEADER);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.end(rewritten);
        return;
      }
      resolveShared?.(null);
      resolveShared = null;
      res.statusCode = response.status;
      res.setHeader('Content-Type', upstreamContentType || 'text/plain; charset=utf-8');
      res.end(text);
      return;
    }

    resolveShared?.(null);
    resolveShared = null;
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

    const nodeStream = Readable.fromWeb(response.body);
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
    resolveShared?.(null);
    resolveShared = null;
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
    resolveShared?.(null);
    if (!pipingStarted) {
      res.off('close', onClose);
    }
  }
}
