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
