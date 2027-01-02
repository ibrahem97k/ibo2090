import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyChannelOrder,
  buildActivationShareMessage,
  buildXtreamStreamUrl,
  calculateExpiryIso,
  detectCountryGroup,
  detectDeviceType,
  formatCategoryLabel,
  formatChannelNumber,
  generateActivationCode,
  generateDeviceId,
  getRemainingDays,
  inferQuality,
  isDeviceActivationValid,
  moveItemInOrder,
  parseForeverChannelLines,
  parseM3U,
  parseXtreamLiveStreams,
  resizeMultiViewSlots,
  sanitizeDeviceCode,
  setSlotChannel,
} from './iptvParser';
import {
  hashGroupPassword,
  isGroupCurrentlyLocked,
  slugifyGroupId,
  verifyGroupPassword,
} from './groupLock';
import type { Channel, ChannelGroup } from '../types';

test('parseM3U extracts logos, categories, names, and stream URLs', () => {
  const sample = `#EXTM3U
#EXTINF:-1 tvg-id="rudaw" tvg-logo="https://example.com/rudaw.png" group-title="Kurdistan",Rudaw 4K UHD
https://stream.example.com/rudaw/index.m3u8
#EXTINF:-1 tvg-logo="https://example.com/sport.png" group-title="Sports",Arena Sport FHD
https://stream.example.com/sport/live.m3u8
#EXTINF:-1,No Logo Channel
https://stream.example.com/nologo.m3u8`;

  const parsed = parseM3U(sample, 'm3u');
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].title, 'Rudaw 4K UHD');
  assert.equal(parsed[0].logoUrl, 'https://example.com/rudaw.png');
  assert.equal(parsed[0].category, 'کوردستان');
  assert.equal(parsed[0].quality, '4K');
  assert.equal(parsed[1].category, 'وەرزش');
  assert.equal(parsed[1].quality, 'FHD');
  assert.equal(parsed[2].logoUrl, '');
});

test('parseXtreamLiveStreams builds valid HLS URLs', () => {
  const url = buildXtreamStreamUrl('http://iptv.host:8080/', 'user1', 'pass2', 99, 'm3u8');
  assert.equal(url, 'http://iptv.host:8080/live/user1/pass2/99.m3u8');
  const parsed = parseXtreamLiveStreams(
    [{ name: 'Cinema 4K', stream_id: 12, stream_icon: 'https://logo/c.png', category_name: 'Movies' }],
    'http://iptv.host:8080',
    'user1',
    'pass2'
  );
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].sourceType, 'xtream');
  assert.equal(parsed[0].category, 'فیلم و سینەما');
  assert.equal(parsed[0].quality, '4K');
});

test('parseForeverChannelLines parses pipe-delimited Forever server lines', () => {
  const list = `Kurdistan HD|https://tv.example.com/k.m3u8|https://tv.example.com/k.png|Kurdistan\nInvalidLine`;
  const parsed = parseForeverChannelLines(list, 'FRV-9910');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].sourceType, 'forever');
  assert.equal(parsed[0].title, 'Kurdistan HD');
});

test('generateDeviceId and generateActivationCode match strict ID patterns', () => {
  const devId = generateDeviceId(42);
  assert.match(devId, /^IBO-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  const code = generateActivationCode('6m', 19);
  assert.match(code, /^6M-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
});

test('activation validity and remaining days calculate accurately', () => {
  const now = new Date('2026-01-01T00:00:00.000Z');
  const exp = calculateExpiryIso(30, now);
  assert.equal(isDeviceActivationValid(exp, 'active', now), true);
  assert.equal(isDeviceActivationValid(exp, 'revoked', now), false);
  assert.equal(getRemainingDays(exp, now), 30);
  assert.equal(isDeviceActivationValid('2025-12-31T00:00:00.000Z', 'active', now), false);
});

test('applyChannelOrder and moveItemInOrder reorder channels per device', () => {
  const mk = (id: string, num: number): Channel => ({
    id,
    title: id,
    channelNumber: num,
    streamUrl: `https://example.com/${id}.m3u8`,
    logoUrl: '',
    category: 'کوردستان',
    quality: 'HD',
    sourceType: 'manual',
    isActive: true,
    orderIndex: num,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  });
  const channels = [mk('a', 1), mk('b', 2), mk('c', 3)];
  const moved = moveItemInOrder(['a', 'b', 'c'], 'c', 'up');
  assert.deepEqual(moved, ['a', 'c', 'b']);
  const ordered = applyChannelOrder(channels, moved);
  assert.deepEqual(
    ordered.map((c) => c.id),
    ['a', 'c', 'b']
  );
});

test('detectDeviceType identifies Smart TV, mobile, and desktop agents', () => {
  assert.equal(detectDeviceType('Mozilla/5.0 SMART-TV Tizen 6.5'), 'tv');
  assert.equal(detectDeviceType('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 Mobile)'), 'mobile');
  assert.equal(detectDeviceType('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'desktop');
  assert.equal(formatChannelNumber(7), '007');
  assert.equal(formatCategoryLabel('13'), 'پەخشی ڕاستەوخۆ');
  assert.equal(formatCategoryLabel(''), 'پەخشی ڕاستەوخۆ');
  assert.equal(formatCategoryLabel('کوردستان'), 'کوردستان');
  assert.equal(inferQuality('Sports 1080p'), 'FHD');
});

test('setSlotChannel and resizeMultiViewSlots manage 1/2/4 multi-view grids cleanly', () => {
  const avail = [{ id: 'ch1' }, { id: 'ch2' }, { id: 'ch3' }, { id: 'ch4' }, { id: 'ch5' }];

  // 1 -> 2 auto-fills with a unique second channel
  const two = resizeMultiViewSlots([avail[0]], avail, 2);
  assert.deepEqual(
    two.map((c) => c?.id),
    ['ch1', 'ch2']
  );

  // 2 -> 4 auto-fills slots 3 and 4 without duplicating existing ones
  const four = resizeMultiViewSlots(two, avail, 4);
  assert.deepEqual(
    four.map((c) => c?.id),
    ['ch1', 'ch2', 'ch3', 'ch4']
  );

  // Update slot 3 (index 2) without clobbering other quadrants
  const updated = setSlotChannel(four, 2, avail[4], 4);
  assert.deepEqual(
    updated.map((c) => c?.id),
    ['ch1', 'ch2', 'ch5', 'ch4']
  );

  // Clamp out-of-range slot index cleanly
  const clamped = setSlotChannel(updated, 9, avail[0], 4);
  assert.equal(clamped[3]?.id, 'ch1');
  assert.equal(clamped.length, 4);

  // 4 -> 1 keeps the first slot channel
  const backToOne = resizeMultiViewSlots(updated, avail, 1);
  assert.deepEqual(
    backToOne.map((c) => c?.id),
    ['ch1']
  );
});

test('detectCountryGroup maps Xtream country prefixes and preserves custom groups', () => {
  assert.equal(detectCountryGroup('TR| TURKEY'), 'تورکیا');
  assert.equal(detectCountryGroup('IR| IRAN HD'), 'ئێران');
  assert.equal(detectCountryGroup('AR| IRAQ'), 'عێراق');
  assert.equal(detectCountryGroup('KU| KURDISTAN 4K'), 'کوردستان');
  assert.equal(detectCountryGroup('DE| GERMANY'), 'ئەڵمانیا');
  assert.equal(detectCountryGroup('UK| SPORTS'), 'بەریتانیا');
  assert.equal(detectCountryGroup('BEIN SPORTS VIP'), 'وەرزش');
  assert.equal(detectCountryGroup('| Custom VIP Family |'), 'Custom VIP Family');
  assert.equal(detectCountryGroup('1234', 'Rudaw TV HD'), 'نێودەوڵەتی');
  assert.equal(detectCountryGroup('1234', 'TR Show TV'), 'تورکیا');
});

test('groupLock hashes, verifies passwords, slugifies Kurdish IDs, and tracks unlocked groups', async () => {
  const idKu = slugifyGroupId('کوردستان');
  const idTr = slugifyGroupId('تورکیا');
  const idVip = slugifyGroupId('VIP 4K');
  assert.match(idKu, /^[a-zA-Z0-9_-]+$/);
  assert.match(idTr, /^[a-zA-Z0-9_-]+$/);
  assert.match(idVip, /^grp-vip-4k-[0-9a-f]{8}$/);
  assert.notEqual(idKu, idTr);

  const salt = 'a1b2c3d4e5f6';
  const hash = await hashGroupPassword('4321', salt);
  assert.equal(await verifyGroupPassword('4321', salt, hash), true);
  assert.equal(await verifyGroupPassword('9999', salt, hash), false);
  assert.equal(await verifyGroupPassword('', salt, hash), false);

  const lockedGroup: ChannelGroup = {
    id: idTr,
    name: 'تورکیا',
    isLocked: true,
    passwordSalt: salt,
    passwordHash: hash,
    orderIndex: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  assert.equal(isGroupCurrentlyLocked('تورکیا', [lockedGroup], new Set())?.id, idTr);
  assert.equal(isGroupCurrentlyLocked('تورکیا', [lockedGroup], new Set([idTr])), null);
  assert.equal(isGroupCurrentlyLocked('کوردستان', [lockedGroup], new Set()), null);
});

test('sanitizeDeviceCode and buildActivationShareMessage format shareable customer messages', () => {
  assert.equal(sanitizeDeviceCode('  ibo-ab12-cd34! '), 'IBO-AB12-CD34');
  const msg = buildActivationShareMessage({
    code: '1M-9F4K-2Q8L',
    deviceId: 'IBO-AB12-CD34',
    planLabel: '١ مانگ',
    expiresAt: '2027-02-01T00:00:00.000Z',
    isAlreadyActive: true,
  });
  assert.match(msg, /1M-9F4K-2Q8L/);
  assert.match(msg, /IBO-AB12-CD34/);
  assert.match(msg, /2027-02-01/);
  assert.match(msg, /ڕاستەوخۆ چالاک کراوە/);
});
