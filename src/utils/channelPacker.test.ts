import assert from 'node:assert/strict';
import test from 'node:test';
import { compactXtreamStreams, filterCompactM3u } from '../../api/_proxyUtils.js';
import type { ParsedChannelDraft } from '../types';
import {
  getMaxChannelNumber,
  packChannels,
  removeCategoryFromPackPayload,
  unpackChannelPack,
} from './channelPacker';
import {
  formatCategoryLabel,
  parseForeverChannelLines,
  parseM3U,
  parseXtreamLiveStreams,
} from './iptvParser';

test('packChannels splits large lists into Firestore-safe UTF-8 packs and round-trips Kurdish titles', () => {
  const drafts: ParsedChannelDraft[] = Array.from({ length: 4200 }, (_, i) => ({
    title: `کەنالی کوردستان HD ${i + 1}`,
    streamUrl: `http://example.com:8080/live/user123/pass456/${10000 + i}.m3u8`,
    logoUrl: `https://cdn.example.com/logos/${i + 1}.png`,
    category: i % 2 === 0 ? 'کوردستان' : 'وەرزش',
    quality: i % 3 === 0 ? '4K' : 'HD',
    sourceType: 'xtream',
  }));

  const packs = packChannels(drafts, 1);
  assert.ok(packs.length >= 3, `Expected >= 3 packs for 4200 channels, got ${packs.length}`);

  let totalCount = 0;
  const restoredTitles: string[] = [];
  const encoder = new TextEncoder();

  for (const pack of packs) {
    const byteSize = encoder.encode(pack.payload).byteLength;
    assert.ok(byteSize <= 650_000, `Pack ${pack.packIndex} exceeded 650KB (${byteSize} bytes)`);
    assert.ok(pack.count >= 1 && pack.count <= 1500, `Unexpected pack count: ${pack.count}`);
    totalCount += pack.count;

    const unpacked = unpackChannelPack(
      `pk-test-${pack.packIndex}`,
      pack.payload,
      '2027-01-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z'
    );
    assert.equal(unpacked.length, pack.count);
    for (const ch of unpacked) {
      assert.match(ch.id, /^pk-test-\d+__\d+$/);
      restoredTitles.push(ch.title);
    }
  }

  assert.equal(totalCount, 4200);
  assert.equal(restoredTitles[0], 'کەنالی کوردستان HD 1');
  assert.equal(restoredTitles[4199], 'کەنالی کوردستان HD 4200');
});

test('getMaxChannelNumber handles 120,000 items without stack overflow', () => {
  const list = Array.from({ length: 120_000 }, (_, i) => ({
    channelNumber: i === 99_999 ? 150_420 : i + 1,
  }));
  assert.equal(getMaxChannelNumber(list), 150_420);
  assert.equal(getMaxChannelNumber([]), 0);
});

test('parsers allow well over 300 channels by default', () => {
  const m3uLines = ['#EXTM3U'];
  const foreverLines: string[] = [];
  const xtreamItems: Array<{ stream_id: number; name: string; category_name: string }> = [];
  for (let i = 1; i <= 1200; i++) {
    m3uLines.push(`#EXTINF:-1 group-title="Kurdish",Ch ${i}`);
    m3uLines.push(`http://stream.example.com/live/${i}.m3u8`);
    foreverLines.push(`Ch ${i}|http://stream.example.com/f/${i}.m3u8||کوردستان`);
    xtreamItems.push({ stream_id: i, name: `XT ${i}`, category_name: 'KU | KURDISTAN' });
  }
  assert.equal(parseM3U(m3uLines.join('\n')).length, 1200);
  assert.equal(parseForeverChannelLines(foreverLines.join('\n'), 'FRV-1').length, 1200);
  assert.equal(parseXtreamLiveStreams(xtreamItems, 'http://s.test', 'u', 'p').length, 1200);
});

test('proxy pagination slices Xtream and M3U catalogs accurately with offset', () => {
  const items = Array.from({ length: 12 }, (_, i) => ({
    stream_id: i + 1,
    name: `Channel ${i + 1}`,
    category_id: '1',
    category_name: 'VIP',
  }));
  const p1 = compactXtreamStreams(items, { limit: 5, offset: 0 });
  assert.equal(p1.data.length, 5);
  assert.equal(p1.nextOffset, 5);
  assert.equal(p1.truncated, true);

  const p2 = compactXtreamStreams(items, { limit: 5, offset: p1.nextOffset });
  assert.equal(p2.data.length, 5);
  assert.equal(p2.data[0].stream_id, 6);
  assert.equal(p2.nextOffset, 10);
  assert.equal(p2.truncated, true);

  const p3 = compactXtreamStreams(items, { limit: 5, offset: p2.nextOffset });
  assert.equal(p3.data.length, 2);
  assert.equal(p3.data[0].stream_id, 11);
  assert.equal(p3.truncated, false);

  const m3u = ['#EXTM3U'];
  for (let i = 1; i <= 7; i++) {
    m3u.push(`#EXTINF:-1,M3U ${i}`);
    m3u.push(`http://example.com/${i}.m3u8`);
  }
  const m1 = filterCompactM3u(m3u.join('\n'), { limit: 4, offset: 0 });
  assert.equal(m1.filteredCount, 7);
  assert.equal(m1.nextOffset, 4);
  assert.equal(m1.truncated, true);
  assert.equal(parseM3U(m1.content).length, 4);

  const m2 = filterCompactM3u(m3u.join('\n'), { limit: 4, offset: m1.nextOffset });
  assert.equal(m2.truncated, false);
  assert.equal(parseM3U(m2.content).length, 3);
  assert.equal(parseM3U(m2.content)[0].title, 'M3U 5');
});

test('removeCategoryFromPackPayload deletes only matching group entries and reports empty packs', () => {
  const drafts: ParsedChannelDraft[] = [
    {
      title: 'Kurdistan TV',
      streamUrl: 'http://s.test/1.m3u8',
      logoUrl: '',
      category: 'کوردستان',
      quality: '4K',
      sourceType: 'xtream',
    },
    {
      title: 'VIP Movie 1',
      streamUrl: 'http://s.test/2.m3u8',
      logoUrl: '',
      category: 'VIP',
      quality: 'FHD',
      sourceType: 'xtream',
    },
    {
      title: 'Sports Live',
      streamUrl: 'http://s.test/3.m3u8',
      logoUrl: '',
      category: 'وەرزش',
      quality: 'HD',
      sourceType: 'xtream',
    },
  ];
  const [pack] = packChannels(drafts, 1);

  const afterVip = removeCategoryFromPackPayload(pack.payload, 'vip', formatCategoryLabel);
  assert.equal(afterVip.removed, 1);
  assert.equal(afterVip.count, 2);
  const unpacked = unpackChannelPack('pk-1', afterVip.payload, '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z');
  assert.deepEqual(
    unpacked.map((c) => c.title),
    ['Kurdistan TV', 'Sports Live']
  );

  const afterKu = removeCategoryFromPackPayload(afterVip.payload, 'کوردستان', formatCategoryLabel);
  assert.equal(afterKu.removed, 1);
  assert.equal(afterKu.count, 1);

  const afterAll = removeCategoryFromPackPayload(afterKu.payload, 'وەرزش', formatCategoryLabel);
  assert.equal(afterAll.removed, 1);
  assert.equal(afterAll.count, 0);
  assert.equal(afterAll.payload, '[]');
});
