import {
  filterCompactM3u,
  getCachedCatalog,
  readJsonBody,
  safeFetchText,
  sendJson,
  setCachedCatalog,
  validateExternalUrl,
} from '../_proxyUtils.js';

const MAX_M3U_UPSTREAM_BYTES = 80 * 1024 * 1024;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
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
      rawContent = await safeFetchText(validated.toString(), MAX_M3U_UPSTREAM_BYTES, 50000);
      setCachedCatalog(cacheKey, rawContent);
    }
    const compacted = filterCompactM3u(rawContent, { search, limit, offset });
    sendJson(res, 200, compacted);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'هەڵەیەک لە خوێندنەوەی لینکی M3U ڕوویدا';
    sendJson(res, 400, { error: message });
  }
}
