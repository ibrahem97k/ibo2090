import {
  readJsonBody,
  safeFetchText,
  sendJson,
  validateExternalUrl,
} from '../_proxyUtils.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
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
