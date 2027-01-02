import {
  compactXtreamStreams,
  getCachedCatalog,
  readJsonBody,
  safeFetchText,
  sendJson,
  setCachedCatalog,
  validateExternalUrl,
} from '../_proxyUtils.js';

const MAX_XTREAM_UPSTREAM_BYTES = 96 * 1024 * 1024;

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
      let cached = getCachedCatalog(cacheKey);
      if (!cached) {
        let categoryMap = new Map();
        let categoriesPromise = Promise.resolve(null);
        if (!categoryName) {
          const catUrl = new URL(`${cleanBase}/player_api.php`);
          catUrl.searchParams.set('username', username.trim());
          catUrl.searchParams.set('password', password.trim());
          catUrl.searchParams.set('action', 'get_live_categories');
          categoriesPromise = validateExternalUrl(catUrl.toString())
            .then((v) => safeFetchText(v.toString(), 6 * 1024 * 1024, 20000))
            .then((text) => JSON.parse(text))
            .catch(() => null);
        }
        const [raw, catsParsed] = await Promise.all([
          safeFetchText(validated.toString(), MAX_XTREAM_UPSTREAM_BYTES, 50000),
          categoriesPromise,
        ]);
        if (Array.isArray(catsParsed)) {
          for (const c of catsParsed) {
            if (c && typeof c === 'object' && c.category_id !== undefined) {
              categoryMap.set(
                String(c.category_id),
                String(c.category_name ?? c.category_id).trim().slice(0, 80)
              );
            }
          }
        }
        const parsed = JSON.parse(raw);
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

    const raw = await safeFetchText(validated.toString(), MAX_XTREAM_UPSTREAM_BYTES, 50000);
    const parsed = JSON.parse(raw);

    if (safeAction === 'get_live_categories') {
      const cats = Array.isArray(parsed)
        ? parsed
            .filter((c) => c && typeof c === 'object' && c.category_id !== undefined)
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
