import type { Channel, MediaItem } from '../types';

export const HERO_BANNER_IMAGE = '/src/assets/images/hero_cinema_4k_1798495354569.jpg';
export const POSTER_KURDISH_DRAMA = '/src/assets/images/poster_kurdish_drama_1798495355631.jpg';
export const POSTER_ACTION_FILM = '/src/assets/images/poster_action_film_1798495355482.jpg';
export const POSTER_SPORTS_LIVE = '/src/assets/images/poster_sports_live_1798495356040.jpg';
export const POSTER_SCIFI_DOC = '/src/assets/images/poster_scifi_doc_1798495356996.jpg';

const NOW_ISO = '2026-12-28T12:00:00.000Z';

// IDs of previously pre-added demo channels so we can hide and remove them from Firestore cleanly
export const LEGACY_SEED_CHANNEL_IDS = new Set<string>([
  'ch-ibo-kurd-4k',
  'ch-hawler-hd',
  'ch-slemani-tv',
  'ch-ibo-sport-1',
  'ch-ibo-sport-2',
  'ch-ibo-cinema-gold',
  'ch-drama-plus',
  'ch-news-24',
  'ch-doc-space',
  'ch-kids-fun',
  'ch-ibo-music',
  'ch-intl-prime',
]);

// No pre-added demo channels: users add/import their own real Xtream, Forever, M3U, or manual channels
export const SEED_CHANNELS: Channel[] = [];

export const SEED_MEDIA: MediaItem[] = [
  {
    id: 'med-zagros-citadel',
    title: 'قەڵای زاگرۆس',
    type: 'series',
    posterUrl: POSTER_KURDISH_DRAMA,
    backdropUrl: POSTER_KURDISH_DRAMA,
    streamUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    category: 'دراما و مێژوو',
    quality: '4K',
    year: 2026,
    rating: '9.1',
    duration: '٨ ئەڵقە',
    description:
      'چیرۆکێکی درامای مێژوویی و خێزانی لە بەرزاییەکانی زاگرۆس، کە تێیدا خێزانێکی دێرین بەرەنگاری گۆڕانکارییە گەورەکانی سەردەم دەبنەوە.',
    episodesCount: 1,
    episodes: [
      {
        number: 1,
        title: 'ئەڵقەی یەکەم — هەورەکانی سەر قەڵا',
        duration: '٥٢ خولەک',
        streamUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
      },
    ],
    isFeatured: true,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  },
  {
    id: 'med-midnight-drive',
    title: 'شەقامی نیوەشەو',
    type: 'movie',
    posterUrl: POSTER_ACTION_FILM,
    backdropUrl: POSTER_ACTION_FILM,
    streamUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    category: 'ئاکشن و پۆلیسی',
    quality: '4K',
    year: 2026,
    rating: '8.7',
    duration: '١٢٤ خولەک',
    description:
      'شۆفێرێکی لێهاتوو لە شەوێکی باراناویدا ناچار دەبێت نهێنییەکی گەورە بگەیەنێت پێش ئەوەی کات بەسەر بچێت.',
    episodesCount: 0,
    episodes: [],
    isFeatured: true,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  },
  {
    id: 'med-golden-ring',
    title: 'ئاڵقەی زێڕینی گەردوون',
    type: 'movie',
    posterUrl: POSTER_SCIFI_DOC,
    backdropUrl: POSTER_SCIFI_DOC,
    streamUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    category: 'زانستی و بەڵگەنامەیی',
    quality: '4K',
    year: 2025,
    rating: '9.0',
    duration: '٩٦ خولەک',
    description:
      'گەشتێکی سەرنجڕاکێش بەناو هەسارە دوورەکان و ئەستێرەکانی گەردووندا بە کوالێتی بەرزی سینەمایی 4K.',
    episodesCount: 0,
    episodes: [],
    isFeatured: false,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  },
  {
    id: 'med-stadium-night',
    title: 'شەوی یاریگا — فاینەڵی گەورە',
    type: 'video',
    posterUrl: POSTER_SPORTS_LIVE,
    backdropUrl: POSTER_SPORTS_LIVE,
    streamUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    category: 'وەرزش',
    quality: '4K',
    year: 2026,
    rating: '8.9',
    duration: '٦٢ خولەک',
    description: 'کورتە و ڕاپۆرتی تایبەتی بەرزترین کوالێتی 4K لە یاریگا گەورەکانی ئەوروپا و جیهان.',
    episodesCount: 0,
    episodes: [],
    isFeatured: false,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  },
];
