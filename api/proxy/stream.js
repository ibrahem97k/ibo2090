import { Readable } from 'stream';
import {
  getQueryParam,
  rewriteM3u8Manifest,
  safeFetchWithRedirects,
  sendJson,
} from '../_proxyUtils.js';

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
    res.statusCode = 204;
    res.end();
    return;
  }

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
    const headers = {
      'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18',
      Accept: '*/*',
    };
    const range = req.headers?.range;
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
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.end(rewritten);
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
