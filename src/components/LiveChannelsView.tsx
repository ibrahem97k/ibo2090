import { ArrowUpDown, LayoutGrid, Lock, Play, Plus, Search, Star, Tv } from 'lucide-react';
import { useMemo, useState } from 'react';
import { HERO_BANNER_IMAGE } from '../data/seedData';
import type { Channel } from '../types';
import { CHANNEL_CATEGORIES } from '../types';
import { formatChannelNumber } from '../utils/iptvParser';
import { ChannelLogo } from './ChannelLogo';
import { PWAInstallButton } from './PWAInstallButton';

interface LiveChannelsViewProps {
  channels: Channel[];
  favorites: string[];
  isActivated: boolean;
  canWatch: boolean;
  isExpired?: boolean;
  remainingDays: number;
  onWatchChannel: (channel: Channel) => void;
  onWatchMultiView?: () => void;
  onToggleFavorite: (channelId: string) => void;
  onGoToReorder: () => void;
  onGoToActivate: () => void;
  onGoToAdmin?: () => void;
}

export function LiveChannelsView({
  channels,
  favorites,
  isActivated,
  canWatch,
  isExpired,
  remainingDays,
  onWatchChannel,
  onWatchMultiView,
  onToggleFavorite,
  onGoToReorder,
  onGoToActivate,
  onGoToAdmin,
}: LiveChannelsViewProps) {
  const [selectedCategory, setSelectedCategory] = useState('هەمووی');
  const [searchQuery, setSearchQuery] = useState('');
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);

  const availableCategories = useMemo(() => {
    const present = new Set(channels.map((c) => c.category));
    return CHANNEL_CATEGORIES.filter((cat) => cat === 'هەمووی' || present.has(cat));
  }, [channels]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return channels.filter((ch) => {
      if (showFavoritesOnly && !favorites.includes(ch.id)) return false;
      if (selectedCategory !== 'هەمووی' && ch.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        ch.title.toLowerCase().includes(q) ||
        ch.category.toLowerCase().includes(q) ||
        String(ch.channelNumber).includes(q)
      );
    });
  }, [channels, favorites, selectedCategory, searchQuery, showFavoritesOnly]);

  const featuredChannel = channels[0] || null;

  return (
    <div className="space-y-8">
      {/* Hero Showcase Banner */}
      <section className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#111419] min-h-[260px] sm:min-h-[320px] flex items-end">
        <img
          src={HERO_BANNER_IMAGE}
          alt="IBO IPTV 4K Smart TV broadcast cinema"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-70"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#090B0E] via-[#090B0E]/65 to-transparent"
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 bg-gradient-to-l from-[#090B0E]/90 via-[#090B0E]/45 to-transparent"
          aria-hidden="true"
        />

        <div className="relative z-10 w-full p-6 sm:p-10 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl space-y-3">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-300 font-medium">
              <span className="text-[#E5A93B] whitespace-nowrap">پەخشی ڕاستەوخۆی 4K</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums whitespace-nowrap">{channels.length} کەنال بەردەستە</span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span className="whitespace-nowrap">
                {isActivated
                  ? `ئامێر چالاکە (${remainingDays} ڕۆژ ماوە)`
                  : isExpired
                    ? 'ماوەی چالاککردن تەواو بووە'
                    : canWatch
                      ? 'بەڕێوەبەر'
                      : 'تکایە ئامێرەکەت چالاک بکە'}
              </span>
            </div>
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white leading-[1.15] [text-wrap:balance]">
              هەموو کەنالەکان و سینەمای 4K لە یەک شوێن
            </h1>
            <p className="text-sm sm:text-base text-neutral-300 max-w-xl leading-relaxed">
              گونجاو بۆ مۆبایل، Smart TV و کۆمپیوتەر. کەنال بگۆڕە بێ ئەوەی لە پەخش دەرچیت و تا ٤
              کەنال بەیەکەوە لەسەر یەک شاشە سەیر بکە.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {featuredChannel ? (
              <button
                type="button"
                onClick={() => (canWatch ? onWatchChannel(featuredChannel) : onGoToActivate())}
                className="min-h-[46px] px-6 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E] font-bold text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                {canWatch ? (
                  <>
                    <Play className="w-4 h-4 fill-current" />
                    سەیرکردنی ڕاستەوخۆ
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    {isExpired ? 'نوێکردنەوەی چالاککردن' : 'چالاککردن بۆ سەیرکردن'}
                  </>
                )}
              </button>
            ) : (
              onGoToAdmin && (
                <button
                  type="button"
                  onClick={onGoToAdmin}
                  className="min-h-[46px] px-6 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E] font-bold text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  زیادکردنی کەنالەکان
                </button>
              )
            )}
            {featuredChannel && canWatch && channels.length >= 2 && onWatchMultiView && (
              <button
                type="button"
                onClick={onWatchMultiView}
                data-testid="launch-4-screen-btn"
                className="min-h-[46px] px-5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <LayoutGrid className="w-4 h-4 text-[#E5A93B]" />
                ٤ شاشە بەیەکەوە
              </button>
            )}
            {!isActivated && canWatch && (
              <button
                type="button"
                onClick={onGoToActivate}
                className="min-h-[46px] px-5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold text-sm transition-colors whitespace-nowrap"
              >
                چالاککردنی ئامێر
              </button>
            )}
            <PWAInstallButton variant="primary" />
          </div>
        </div>
      </section>

      {/* Toolbar: Search, Filter Tabs, Reorder Action */}
      {channels.length > 0 && (
        <section className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-neutral-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="گەڕان بەدوای ناو یان ژمارەی کەنال..."
              aria-label="گەڕان بەدوای کەنال"
              className="w-full min-h-[44px] pr-10 pl-4 rounded-xl bg-[#111419] border border-white/10 text-sm text-white placeholder:text-neutral-500 focus:border-[#E5A93B] focus:outline-none transition-colors"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowFavoritesOnly((prev) => !prev)}
              className={`min-h-[44px] px-4 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
                showFavoritesOnly
                  ? 'bg-[#E5A93B]/15 border-[#E5A93B] text-[#F2BE54]'
                  : 'bg-[#111419] border-white/10 text-neutral-300 hover:text-white'
              }`}
            >
              <Star className="w-4 h-4" fill={showFavoritesOnly ? 'currentColor' : 'none'} />
              دڵخوازەکان ({favorites.length})
            </button>
            <button
              type="button"
              onClick={onGoToReorder}
              className="min-h-[44px] px-4 rounded-xl bg-[#111419] border border-white/10 hover:border-white/25 text-neutral-200 text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <ArrowUpDown className="w-4 h-4 text-[#E5A93B]" />
              ڕێکخستنی کەنالەکان
            </button>
          </div>
        </div>

        {/* Category Filter Buttons */}
        <div
          className="flex items-center gap-2 overflow-x-auto pb-1"
          role="tablist"
          aria-label="جۆری کەنالەکان"
        >
          {availableCategories.map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={selectedCategory === cat}
              onClick={() => setSelectedCategory(cat)}
              className={`min-h-[40px] px-4 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                selectedCategory === cat
                  ? 'bg-[#E5A93B] text-[#090B0E] font-bold'
                  : 'bg-[#111419] text-neutral-300 hover:bg-[#171B22] hover:text-white border border-white/5'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
        </section>
      )}

      {/* Channels Grid */}
      {channels.length === 0 ? (
        <div
          data-testid="empty-channels-state"
          className="bg-[#111419] border border-white/10 rounded-2xl p-10 sm:p-14 text-center space-y-4"
        >
          <div className="w-14 h-14 rounded-2xl bg-[#E5A93B]/15 text-[#E5A93B] mx-auto flex items-center justify-center">
            <Tv className="w-7 h-7" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-lg font-bold text-white">هیچ کەنالێک زیاد نەکراوە</h2>
            <p className="text-sm text-neutral-400 leading-relaxed">
              کەنالە نمونەییەکان سڕاونەتەوە. ئێستا دەتوانیت لە پانێڵی بەڕێوەبەر کەنالەکانی خۆت بە
              Xtream یان Forever یان M3U یان بە دەست زیاد بکەیت.
            </p>
          </div>
          {onGoToAdmin && (
            <button
              type="button"
              onClick={onGoToAdmin}
              className="min-h-[44px] px-6 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E] font-bold text-sm inline-flex items-center gap-2 transition-colors"
            >
              <Plus className="w-4 h-4" />
              کردنەوەی پانێڵی بەڕێوەبەر
            </button>
          )}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-[#111419] border border-white/10 rounded-2xl p-10 text-center space-y-2">
          <p className="text-base font-semibold text-white">هیچ کەنالێک نەدۆزرایەوە</p>
          <p className="text-sm text-neutral-400">
            وشەی گەڕانەکەت یان بەشە هەڵبژێردراوەکە بگۆڕە، یان کەنالی نوێ لە پانێڵی بەڕێوەبەر زیاد بکە.
          </p>
        </div>
      ) : (
        <section
          aria-label="لیستی کەنالەکان"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5"
        >
          {filtered.map((ch) => {
            const globalIndex = channels.findIndex((item) => item.id === ch.id);
            const isFav = favorites.includes(ch.id);
            return (
              <div
                key={ch.id}
                className="group relative flex items-center gap-3.5 p-3.5 rounded-xl bg-[#111419] border border-white/8 hover:border-[#E5A93B]/60 hover:bg-[#171B22] transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onWatchChannel(ch)}
                  className="flex items-center gap-3.5 flex-1 min-w-0 text-right focus:outline-none"
                  aria-label={`کردنەوەی کەنالی ${ch.title}`}
                >
                  <ChannelLogo
                    title={ch.title}
                    logoUrl={ch.logoUrl}
                    category={ch.category}
                    size="md"
                  />
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="text-xs text-neutral-400 flex items-center gap-1.5 font-mono tabular-nums">
                      <span className="text-[#E5A93B] font-semibold">
                        {formatChannelNumber(globalIndex + 1)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{ch.quality}</span>
                      {!canWatch && (
                        <>
                          <span aria-hidden="true">·</span>
                          <Lock className="w-3 h-3 text-[#E5A93B]" aria-label="قوفڵکراوە" />
                        </>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-white truncate group-hover:text-[#F2BE54] transition-colors">
                      {ch.title}
                    </h3>
                    <div className="text-xs text-neutral-400 truncate">{ch.category}</div>
                  </div>
                </button>

                <div className="flex flex-col items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(ch.id)}
                    aria-label={isFav ? `لابردنی ${ch.title} لە دڵخوازەکان` : `زیادکردنی ${ch.title} بۆ دڵخوازەکان`}
                    className={`min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center transition-colors ${
                      isFav
                        ? 'text-[#E5A93B] bg-[#E5A93B]/10'
                        : 'text-neutral-500 hover:text-neutral-200 hover:bg-white/5'
                    }`}
                  >
                    <Star className="w-4 h-4" fill={isFav ? 'currentColor' : 'none'} />
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
