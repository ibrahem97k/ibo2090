import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProxiedStreamUrl,
  extractTargetStreamUrl,
  isHlsStreamUrl,
  rewriteM3u8Manifest,
  shouldUseProxyInitially,
} from './streamProxy';

test('shouldUseProxyInitially proxies external http:// streams immediately', () => {
  assert.equal(shouldUseProxyInitially('http://iptv.example.com:8080/live/u/p/1.m3u8', 'https:'), true);
  assert.equal(shouldUseProxyInitially('http://iptv.example.com:8080/live/u/p/1.m3u8', 'http:'), true);
  assert.equal(shouldUseProxyInitially('https://cdn.example.com/live/master.m3u8', 'https:'), false);
  assert.equal(shouldUseProxyInitially('/api/proxy/stream?url=http%3A%2F%2Fa.com%2Fb.m3u8', 'https:'), false);
});

test('isHlsStreamUrl detects both direct and proxied HLS URLs', () => {
  assert.equal(isHlsStreamUrl('https://cdn.example.com/master.m3u8'), true);
  const proxied = buildProxiedStreamUrl('http://iptv.example.com:8080/live/a/b/12.m3u8?token=xyz');
  assert.equal(isHlsStreamUrl(proxied), true);
  assert.equal(extractTargetStreamUrl(proxied), 'http://iptv.example.com:8080/live/a/b/12.m3u8?token=xyz');
  assert.equal(isHlsStreamUrl('https://cdn.example.com/movie.mp4'), false);
  assert.equal(isHlsStreamUrl(buildProxiedStreamUrl('https://cdn.example.com/movie.mp4')), false);
});

test('rewriteM3u8Manifest rewrites relative segments, absolute playlists, and URI attributes', () => {
  const manifest = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-KEY:METHOD=AES-128,URI="keys/enc.key"
#EXT-X-MAP:URI="init.mp4"
#EXTINF:6.0,
seg_001.ts
#EXTINF:6.0,
https://other.cdn.example.com/live/seg_002.ts`;

  const rewritten = rewriteM3u8Manifest(manifest, 'http://origin.example.com/live/playlist.m3u8');
  const lines = rewritten.split('\n');

  assert.equal(
    lines[2],
    `#EXT-X-KEY:METHOD=AES-128,URI="/api/proxy/stream?url=${encodeURIComponent('http://origin.example.com/live/keys/enc.key')}"`
  );
  assert.equal(
    lines[3],
    `#EXT-X-MAP:URI="/api/proxy/stream?url=${encodeURIComponent('http://origin.example.com/live/init.mp4')}"`
  );
  assert.equal(
    lines[5],
    `/api/proxy/stream?url=${encodeURIComponent('http://origin.example.com/live/seg_001.ts')}`
  );
  assert.equal(
    lines[7],
    `/api/proxy/stream?url=${encodeURIComponent('https://other.cdn.example.com/live/seg_002.ts')}`
  );
});

test('rewriteM3u8Manifest keeps HTTPS media segments direct when allowDirectHttps is true', () => {
  const manifest = `#EXTM3U
#EXTINF:4.0,
seg_001.ts
#EXT-X-STREAM-INF:BANDWIDTH=1000000
sub/playlist.m3u8
#EXTINF:4.0,
http://insecure.example.com/seg_002.ts`;

  const rewritten = rewriteM3u8Manifest(
    manifest,
    'https://cdn.example.com/live/master.m3u8',
    undefined,
    true,
    false
  );
  const lines = rewritten.split('\n');

  assert.equal(lines[2], 'https://cdn.example.com/live/seg_001.ts');
  assert.equal(
    lines[4],
    `/api/proxy/stream?url=${encodeURIComponent('https://cdn.example.com/live/sub/playlist.m3u8')}`
  );
  assert.equal(
    lines[6],
    `/api/proxy/stream?url=${encodeURIComponent('http://insecure.example.com/seg_002.ts')}`
  );
});

test('buildProxiedStreamUrl appends fullproxy=1 when requested', () => {
  assert.equal(
    buildProxiedStreamUrl('http://iptv.example.com/1.m3u8', true),
    `/api/proxy/stream?url=${encodeURIComponent('http://iptv.example.com/1.m3u8')}&fullproxy=1`
  );
});
