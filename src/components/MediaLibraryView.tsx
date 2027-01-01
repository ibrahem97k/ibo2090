import { Film, Lock, Play, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Episode, MediaItem, MediaType } from '../types';

interface MediaLibraryViewProps {
  items: MediaItem[];
  filterType: 'movie' | 'series';
  canWatch?: boolean;
  onWatchMedia: (item: MediaItem, episode?: Episode) => void;
}

export function MediaLibraryView({
  items,
  filterType,
  canWatch = true,
  onWatchMedia,
}: MediaLibraryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('هەمووی');
  const [detailItem, setDetailItem] = useState<MediaItem | null>(null);

  const scopedItems = useMemo(() => {
    const allowed: MediaType[] =
      filterType === 'movie' ? ['movie', 'video'] : ['series'];
    return items.filter((m) => allowed.includes(m.type));
  }, [items, filterType]);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(scopedItems.map((m) => m.category)));
    return ['هەمووی', ...unique];
  }, [scopedItems]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedItems.filter((item) => {
      if (selectedCategory !== 'هەمووی' && item.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [scopedItems, selectedCategory, searchQuery]);

  const showSpotlight = Boolean(filtered[0] && !searchQuery.trim() && selectedCategory === 'هەمووی');
  const spotlight = showSpotlight ? filtered[0] : null;
  const gridItems = showSpotlight ? filtered.slice(1) : filtered;
  const heading = filterType === 'movie' ? 'فیلم و ڤیدیۆی فول کوالێتی 4K' : 'دراما و زنجیرە هەڵبژێردراوەکان';
  const subtitle =
    filterType === 'movie'
      ? 'نوێترین فیلم و ڤیدیۆکان بە کوالێتی بەرز و پەخشی خێرا'
      : 'درامای کوردی و جیهانی بە ئەڵقەی تەواو و کوالێتی 4K';

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/8 pb-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight [text-wrap:balance]">
            {heading}
          </h1>
          <p className="text-sm text-neutral-400">{subtitle}</p>
        </div>

        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-neutral-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={filterType === 'movie' ? 'گەڕان لە فیلمەکان...' : 'گەڕان لە دراماکان...'}
            aria-label="گەڕان"
            className="w-full min-h-[44px] pr-10 pl-4 rounded-xl bg-[#111419] border border-white/10 text-sm text-white placeholder:text-neutral-500 focus:border-[#E5A93B] focus:outline-none"
          />
        </div>
      </div>

      {/* Category tabs */}
      {categories.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors ${
                selectedCategory === cat
                  ? 'bg-[#E5A93B] text-[#090B0E]'
                  : 'bg-[#111419] text-neutral-300 hover:bg-[#171B22] hover:text-white border border-white/6'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {/* Editorial Featured Cinema Spotlight */}
      {spotlight && !searchQuery.trim() && (
        <section className="relative overflow-hidden rounded-3xl bg-[#111419] border border-white/10 grid grid-cols-1 md:grid-cols-[1.2fr_0.8fr] items-stretch">
          <div className="p-6 sm:p-8 flex flex-col justify-between gap-5">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs text-neutral-400">
                <span className="text-[#E5A93B] font-semibold">هەڵبژاردەی سەرەکی</span>
                <span aria-hidden="true">·</span>
                <span>{spotlight.category}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{spotlight.year}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{spotlight.quality}</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-white [text-wrap:balance]">
                {spotlight.title}
              </h2>
              {spotlight.description && (
                <p className="text-sm text-neutral-300 leading-relaxed max-w-xl">
                  {spotlight.description}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  if (spotlight.type === 'series' && spotlight.episodes.length > 0) {
                    setDetailItem(spotlight);
                  } else {
                    onWatchMedia(spotlight);
                  }
                }}
                className="min-h-[46px] px-6 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E] font-bold text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                {canWatch ? <Play className="w-4 h-4 fill-current" /> : <Lock className="w-4 h-4" />}
                {spotlight.type === 'series' ? 'بینینی ئەڵقەکان' : 'سەیرکردنی ئێستا'}
              </button>
              <span className="text-xs font-mono tabular-nums text-neutral-400">
                نمرە: <span className="text-[#E5A93B] font-semibold">{spotlight.rating}</span>
                {spotlight.duration ? ` · ${spotlight.duration}` : ''}
              </span>
            </div>
          </div>

          <div className="relative h-60 sm:h-72 md:h-auto md:min-h-[280px] bg-[#0B0E13]">
            {spotlight.posterUrl && (
              <img
                src={spotlight.backdropUrl || spotlight.posterUrl}
                alt={spotlight.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-center md:absolute md:inset-0"
              />
            )}
            <div
              className="hidden md:block absolute inset-0 bg-gradient-to-l from-transparent via-transparent to-[#111419]"
              aria-hidden="true"
            />
          </div>
        </section>
      )}

      {filtered.length === 0 ? (
        <div className="bg-[#111419] border border-white/10 rounded-3xl p-12 text-center space-y-2">
          <Film className="w-8 h-8 text-neutral-500 mx-auto" />
          <p className="text-base font-semibold text-white">هیچ ناوەڕۆکێک لەم بەشەدا نییە</p>
          <p className="text-sm text-neutral-400">
            دەتوانیت فیلم و درامای نوێ بە کوالێتی 4K لە پانێڵی بەڕێوەبەر زیاد بکەیت.
          </p>
        </div>
      ) : gridItems.length > 0 ? (
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 gap-5 ${
            gridItems.length === 2
              ? 'lg:grid-cols-2'
              : gridItems.length <= 3
                ? 'lg:grid-cols-3'
                : 'lg:grid-cols-3 xl:grid-cols-4'
          }`}
        >
          {gridItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.type === 'series' && item.episodes.length > 0) {
                  setDetailItem(item);
                } else {
                  onWatchMedia(item);
                }
              }}
              className="group text-right rounded-2xl overflow-hidden bg-[#111419] border border-white/8 hover:border-[#E5A93B]/55 transition-colors flex flex-col"
            >
              <div className="relative aspect-[3/4] w-full overflow-hidden bg-gradient-to-br from-[#171B22] to-[#0B0E13]">
                {item.posterUrl ? (
                  <img
                    src={item.posterUrl}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center p-6 text-center">
                    <span className="text-lg font-bold text-neutral-400">{item.title}</span>
                  </div>
                )}
                <div
                  className="absolute inset-0 bg-gradient-to-t from-[#090B0E] via-[#090B0E]/20 to-transparent"
                  aria-hidden="true"
                />
                <div className="absolute bottom-3 right-3 left-3 flex items-center justify-between text-xs text-neutral-200 font-mono tabular-nums">
                  <span className="inline-flex items-center gap-1.5">
                    {!canWatch && (
                      <Lock className="w-3.5 h-3.5 text-[#E5A93B]" aria-label="قوفڵکراوە" />
                    )}
                    {item.quality}
                  </span>
                  <span>{item.year}</span>
                </div>
              </div>

              <div className="p-4 space-y-1.5 flex-1 flex flex-col">
                <h2 className="text-base font-bold text-white group-hover:text-[#F0B84D] transition-colors truncate">
                  {item.title}
                </h2>
                <div className="text-xs text-neutral-400 flex items-center gap-1.5">
                  <span>{item.category}</span>
                  {item.duration && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{item.duration}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-[#E5A93B] tabular-nums">{item.rating}</span>
                </div>
                {item.description && (
                  <p className="text-xs text-neutral-400 line-clamp-2 pt-1 leading-relaxed">
                    {item.description}
                  </p>
                )}
              </div>
            </button>
          ))}
        </div>
      ) : null}

      {/* Episode Picker Modal for Drama Series */}
      {detailItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`ئەڵقەکانی ${detailItem.title}`}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="max-w-xl w-full bg-[#111419] border border-white/12 rounded-3xl overflow-hidden shadow-2xl max-h-[85vh] flex flex-col">
            <div className="p-5 border-b border-white/10 flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="text-xs text-[#E5A93B] font-medium">
                  {detailItem.category} · <span className="font-mono">{detailItem.quality}</span> ·{' '}
                  <span className="font-mono">{detailItem.year}</span>
                </div>
                <h2 className="text-xl font-bold text-white">{detailItem.title}</h2>
                {detailItem.description && (
                  <p className="text-xs text-neutral-400 leading-relaxed pt-1">
                    {detailItem.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                aria-label="داخستن"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto divide-y divide-neutral-200/6 flex-1">
              {detailItem.episodes.map((ep) => (
                <button
                  key={ep.number}
                  type="button"
                  onClick={() => {
                    onWatchMedia(detailItem, ep);
                    setDetailItem(null);
                  }}
                  className="w-full py-3.5 px-3 rounded-xl hover:bg-[#171B22] flex items-center justify-between gap-3 text-right transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono tabular-nums text-sm font-bold text-[#E5A93B] w-8 text-center shrink-0">
                      {String(ep.number).padStart(2, '0')}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">{ep.title}</div>
                      <div className="text-xs text-neutral-400">{ep.duration}</div>
                    </div>
                  </div>
                  <Play className="w-4 h-4 text-[#E5A93B] shrink-0 fill-current" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
