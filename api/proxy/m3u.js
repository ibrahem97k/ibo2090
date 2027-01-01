import {
  filterCompactM3u,
  readJsonBody,
  safeFetchText,
  sendJson,
  validateExternalUrl,
} from '../_proxyUtils.js';

const MAX_M3U_UPSTREAM_BYTES = 40 * 1024 * 1024;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  try {
    const body = await readJsonBody(req);
    const url = typeof body.url === 'string' ? body.url : '';
    const search = typeof body.search === 'string' ? body.search.trim() : '';
    const limit = Number(body.limit) || 300;
    if (!url || url.length > 2000) {
      sendJson(res, 400, { error: 'تکایە لینکی M3U بنووسە' });
      return;
    }
    const validated = await validateExternalUrl(url);
    const rawContent = await safeFetchText(validated.toString(), MAX_M3U_UPSTREAM_BYTES, 35000);
    const compacted = filterCompactM3u(rawContent, { search, limit });
    sendJson(res, 200, compacted);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'هەڵەیەک لە خوێندنەوەی لینکی M3U ڕوویدا';
    sendJson(res, 400, { error: message });
  }
}
