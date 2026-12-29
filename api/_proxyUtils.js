import dns from 'dns/promises';
import net from 'net';

export const STREAM_PROXY_PREFIX = '/api/proxy/stream?url=';

export function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export function isPrivateIp(ip) {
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

export async function validateExternalUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl).trim());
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

export async function safeFetchWithRedirects(initialUrl, init, maxRedirects = 5) {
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

export async function safeFetchText(url, maxBytes = 4 * 1024 * 1024) {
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

export function rewriteM3u8Manifest(content, baseUrl, proxyPrefix = STREAM_PROXY_PREFIX) {
  const toProxied = (candidate) => {
    const trimmed = candidate.trim();
    if (!trimmed || trimmed.startsWith('data:')) return trimmed;
    if (trimmed.startsWith(proxyPrefix)) return trimmed;
    try {
      const abs = new URL(trimmed, baseUrl).toString();
      if (!/^https?:\/\//i.test(abs)) return trimmed;
      return `${proxyPrefix}${encodeURIComponent(abs)}`;
    } catch {
      return trimmed;
    }
  };

  return content
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/gi, (_match, uriValue) => `URI="${toProxied(uriValue)}"`);
      }
      return toProxied(trimmed);
    })
    .join('\n');
}

export async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += String(chunk);
      if (raw.length > 2 * 1024 * 1024) resolve({});
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

export function getQueryParam(req, key) {
  if (req.query && typeof req.query[key] === 'string') {
    return req.query[key];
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
