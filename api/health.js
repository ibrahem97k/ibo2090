export default function handler(_req, res) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ ok: true, app: 'IBO IPTV 4K', version: '2.1', proxy: 'hardened' }));
}
