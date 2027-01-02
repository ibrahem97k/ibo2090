import { ArrowUpDown, LayoutGrid, Lock, Play, Plus, Search, Star, Tv } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { HERO_BANNER_IMAGE } from '../data/seedData';
import type { Channel, ChannelGroup } from '../types';
import { findGroupByName, isGroupCurrentlyLocked } from '../utils/groupLock';
import { formatCategoryLabel, formatChannelNumber } from '../utils/iptvParser';
import { prewarmChannelStream } from '../utils/streamProxy';
import { ChannelLogo } from './ChannelLogo';
import { KurdistanFlag, KurdistanRibbon } from './KurdistanFlag';
import { PWAInstallButton } from './PWAInstallButton';

interface LiveChannelsViewProps {
  channels: Channel[];
  groups: ChannelGroup[];
  unlockedGroupIds: Set<string>;
  lastUnlockedGroupName?: string | null;
  onClearLastUnlockedGroup?: () => void;
  onRequestUnlockGroup: (group: ChannelGroup) => void;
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

const INITIAL_VISIBLE_COUNT = 60;

export function LiveChannelsView({
  channels,
  groups,
  unlockedGroupIds,
  lastUnlockedGroupName,
  onClearLastUnlockedGroup,
  onRequestUnlockGroup,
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
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_COUNT);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  // Switch straight into a group right after the user unlocks it via password modal
  useEffect(() => {
    if (lastUnlockedGroupName) {
      setSelectedCategory(lastUnlockedGroupName);
      onClearLastUnlockedGroup?.();
    }
  }, [lastUnlockedGroupName, onClearLastUnlockedGroup]);

  // If the currently selected group becomes locked again, bounce back to "هەمووی"
  useEffect(() => {
    if (
      selectedCategory !== 'هەمووی' &&
      isGroupCurrentlyLocked(selectedCategory, groups, unlockedGroupIds)
    ) {
      setSelectedCategory('هەمووی');
    }
  }, [selectedCategory, groups, unlockedGroupIds]);

  const availableGroups = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = ['هەمووی'];
    const addName = (raw: string) => {
      const clean = raw.trim();
      const key = clean.toLowerCase();
      if (!clean || clean === 'هەمووی' || seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    };
    // Admin-managed / auto-created groups in configured order
    for (const grp of groups) {
      addName(grp.name);
    }
    // Any channel category not yet synced into channelGroups
    for (const ch of channels) {
      addName(formatCategoryLabel(ch.category));
    }
    return list;
  }, [channels, groups]);

  const lockedGroupNamesSet = useMemo(() => {
    const set = new Set<string>();
    for (const grp of groups) {
      if (grp.isLocked && !unlockedGroupIds.has(grp.id)) {
        set.add(grp.name.trim().toLowerCase());
      }
    }
    return set;
  }, [groups, unlockedGroupIds]);

  const favoritesSet = useMemo(() => new Set(favorites), [favorites]);

  const channelIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    channels.forEach((c, idx) => map.set(c.id, idx + 1));
    return map;
  }, [channels]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const catFilter = selectedCategory !== 'هەمووی' ? selectedCategory.toLowerCase() : '';
    const hasLocked = lockedGroupNamesSet.size > 0;
    return channels.filter((ch) => {
      const catLabel = formatCategoryLabel(ch.category);
      const catKey = catLabel.toLowerCase();
      // O(1) hide channels inside currently locked groups so passwords cannot be bypassed via "هەمووی" or search
      if (hasLocked && lockedGroupNamesSet.has(catKey)) return false;
      if (showFavoritesOnly && !favoritesSet.has(ch.id)) return false;
      if (catFilter && catKey !== catFilter) return false;
      if (!q) return true;
      return (
        ch.title.toLowerCase().includes(q) ||
        catKey.includes(q) ||
        String(ch.channelNumber).includes(q) ||
        String(channelIndexMap.get(ch.id) || '').includes(q)
      );
    });
  }, [
    channels,
    lockedGroupNamesSet,
    favoritesSet,
    selectedCategory,
    searchQuery,
    showFavoritesOnly,
    channelIndexMap,
  ]);

  useEffect(() => {
    setVisibleLimit(INITIAL_VISIBLE_COUNT);
  }, [selectedCategory, searchQuery, showFavoritesOnly]);

  const visibleChannels = filtered.slice(0, visibleLimit);
  const hasMore = filtered.length > visibleLimit;

  // Automatically load the next batch as the viewer scrolls near the bottom — no "Show more" button
  useEffect(() => {
    if (!hasMore) return;
    const node = loadMoreRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleLimit((n) => Math.min(filtered.length, n + 120));
        }
      },
      { rootMargin: '600px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, visibleLimit, filtered.length]);

  const firstUnlockedChannel = useMemo(() => {
    if (lockedGroupNamesSet.size === 0) return channels[0] || null;
    for (let i = 0; i < channels.length; i++) {
      const ch = channels[i];
      if (!lockedGroupNamesSet.has(formatCategoryLabel(ch.category).toLowerCase())) {
        return ch;
      }
    }
    return null;
  }, [channels, lockedGroupNamesSet]);

  const hasMultipleUnlocked = useMemo(() => {
    if (lockedGroupNamesSet.size === 0) return channels.length >= 2;
    let found = 0;
    for (let i = 0; i < channels.length; i++) {
      if (!lockedGroupNamesSet.has(formatCategoryLabel(channels[i].category).toLowerCase())) {
        found++;
        if (found >= 2) return true;
      }
    }
    return false;
  }, [channels, lockedGroupNamesSet]);

  const featuredChannel = firstUnlockedChannel;
  const featuredCategory = featuredChannel ? formatCategoryLabel(featuredChannel.category) : '';

  return (
    <div className="space-y-8 sm:space-y-10">
      {/* Full-Bleed Cinema Hero Card matching reference screenshot with Kurdistan Flag */}
      <section className="relative rounded-2xl sm:rounded-3xl overflow-hidden border border-white/10 bg-[#111419]">
        <KurdistanRibbon className="relative z-20" />

        <img
          src={HERO_BANNER_IMAGE}
          alt="IBO IPTV 4K cinema lounge"
          className="absolute inset-0 w-full h-full object-cover object-center"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#090B0E]/95 via-[#090B0E]/60 to-[#090B0E]/35"
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 bg-gradient-to-l from-[#090B0E]/95 via-[#090B0E]/80 to-[#090B0E]/20"
          aria-hidden="true"
        />

        <div className="relative z-10 p-6 sm:p-10 lg:p-12 flex flex-col justify-between gap-6">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-2xl space-y-4 sm:space-y-5">
              {/* Kurdistan Flag + Clean Kicker Row */}
              <div className="flex items-center gap-3 flex-wrap">
                <KurdistanFlag size="md" className="ring-white/30 shadow-md" />
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-[13px] font-medium text-neutral-300">
                  <span className="text-[#E5A93B] font-bold whitespace-nowrap">
                    پەخشی ڕاستەوخۆی 4K
                  </span>
                  <span className="inline-flex items-center gap-2 whitespace-nowrap">
                    <span className="text-neutral-500" aria-hidden="true">
                      ·
                    </span>
                    <span className="tabular-nums">{channels.length.toLocaleString('en-US')} کەنال بەردەستە</span>
                  </span>
                  <span className="inline-flex items-center gap-2 whitespace-nowrap">
                    <span className="hidden sm:inline text-neutral-500" aria-hidden="true">
                      ·
                    </span>
                    <span>
                      {isActivated
                        ? `چالاکە (${remainingDays} ڕۆژ ماوە)`
                        : isExpired
                          ? 'ماوەی چالاککردن تەواو بووە'
                          : canWatch
                            ? 'بەڕێوەبەر'
                            : 'تکایە ئامێرەکەت چالاک بکە'}
                    </span>
                  </span>
                </div>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-[48px] font-extrabold tracking-tight text-white leading-[1.2] [text-wrap:balance]">
                هەموو کەنالەکان و سینەمای 4K لە یەک شوێن
              </h1>

              <p className="text-sm sm:text-base text-neutral-300 max-w-xl leading-relaxed">
                گونجاو بۆ مۆبایل، Smart TV و کۆمپیوتەر. لە تەلەفزیۆن دوگمەی OK دابگرە بۆ کردنەوەی
                خشتەی کەنالەکان وەک سەتەلایت.
              </p>

              {/* Action Buttons matching reference hierarchy */}
              <div className="pt-1 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
                {featuredChannel ? (
                  <button
                    type="button"
                    onClick={() => (canWatch ? onWatchChannel(featuredChannel) : onGoToActivate())}
                    className="w-full sm:w-auto justify-center min-h-[48px] px-7 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E] font-extrabold text-sm sm:text-base inline-flex items-center gap-2.5 transition-colors whitespace-nowrap shadow-lg shadow-black/30"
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
                      className="w-full sm:w-auto justify-center min-h-[48px] px-7 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E] font-extrabold text-sm sm:text-base inline-flex items-center gap-2.5 transition-colors whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" />
                      زیادکردنی کەنالەکان
                    </button>
                  )
                )}

                {featuredChannel && canWatch && hasMultipleUnlocked && onWatchMultiView && (
                  <button
                    type="button"
                    onClick={onWatchMultiView}
                    data-testid="launch-4-screen-btn"
                    className="w-full sm:w-auto justify-center min-h-[48px] px-6 rounded-xl bg-[#171B22]/90 hover:bg-[#222731] border border-white/12 text-white font-bold text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <LayoutGrid className="w-4 h-4 text-[#E5A93B]" />
                    ٤ شاشە بەیەکەوە
                  </button>
                )}

                {!isActivated && (
                  <button
                    type="button"
                    onClick={onGoToActivate}
                    className="w-full sm:w-auto justify-center min-h-[48px] px-6 rounded-xl bg-[#171B22]/90 hover:bg-[#222731] border border-white/12 text-white font-bold text-sm inline-flex items-center justify-center transition-colors whitespace-nowrap"
                  >
                    چالاککردنی ئامێر
                  </button>
                )}

                <div className="[&_button]:w-full [&_button]:justify-center sm:[&_button]:w-auto [&_button]:min-h-[48px] [&_button]:px-6 [&_button]:bg-[#111419]/85 [&_button]:border-white/15">
                  <PWAInstallButton variant="primary" />
                </div>
              </div>
            </div>

            {/* Desktop Featured Channel Quick Card inside Hero */}
            {featuredChannel && (
              <button
                type="button"
                onClick={() => (canWatch ? onWatchChannel(featuredChannel) : onGoToActivate())}
                className="hidden lg:flex items-center justify-between gap-4 p-4 rounded-2xl bg-[#111419]/85 backdrop-blur-md border border-white/12 hover:border-[#E5A93B]/60 transition-colors min-w-[290px] max-w-[340px] text-right shrink-0"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <ChannelLogo
                    title={featuredChannel.title}
                    logoUrl={featuredChannel.logoUrl}
                    category={featuredCategory}
                    size="md"
                  />
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-[11px] text-[#E5A93B] font-semibold">
                      کەنالی پێشنیارکراو ·{' '}
                      <span className="font-mono">{featuredChannel.quality}</span>
                    </div>
                    <div className="text-sm font-bold text-white truncate">
                      {featuredChannel.title}
                    </div>
                    <div className="text-xs text-neutral-400 truncate">{featuredCategory}</div>
                  </div>
                </div>
                <span className="w-10 h-10 rounded-xl bg-[#E5A93B] text-[#090B0E] flex items-center justify-center shrink-0">
                  {canWatch ? <Play className="w-4 h-4 fill-current" /> : <Lock className="w-4 h-4" />}
                </span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Toolbar: Search, Favorites, Reorder & Category Tabs */}
      {channels.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-lg">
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

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={() => setShowFavoritesOnly((prev) => !prev)}
                className={`min-h-[44px] px-4 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
                  showFavoritesOnly
                    ? 'bg-[#E5A93B]/15 border-[#E5A93B] text-[#F0B84D]'
                    : 'bg-[#111419] border-white/10 text-neutral-300 hover:text-white'
                }`}
              >
                <Star className="w-4 h-4" fill={showFavoritesOnly ? 'currentColor' : 'none'} />
                دڵخوازەکان ({favorites.length})
              </button>
              <button
                type="button"
                onClick={onGoToReorder}
                className="min-h-[44px] px-4 rounded-xl bg-[#111419] border border-white/10 hover:border-white/25 text-neutral-200 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <ArrowUpDown className="w-4 h-4 text-[#E5A93B]" />
                ڕێکخستنی کەنالەکان
              </button>
            </div>
          </div>

          {availableGroups.length > 1 && (
            <div
              className="flex items-center gap-1.5 overflow-x-auto pb-1"
              role="tablist"
              aria-label="کۆمەڵەی کەنالەکان"
            >
              {availableGroups.map((cat) => {
                const lockedGroup =
                  cat === 'هەمووی' ? null : isGroupCurrentlyLocked(cat, groups, unlockedGroupIds);
                const metaGroup = cat === 'هەمووی' ? undefined : findGroupByName(groups, cat);
                const isActive = selectedCategory.toLowerCase() === cat.toLowerCase();
                return (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      if (lockedGroup) {
                        onRequestUnlockGroup(lockedGroup);
                        return;
                      }
                      setSelectedCategory(cat);
                    }}
                    className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors ${
                      isActive
                        ? 'bg-[#E5A93B] text-[#090B0E]'
                        : lockedGroup
                          ? 'bg-[#111419] text-[#F0B84D] hover:bg-[#171B22] border border-[#E5A93B]/35'
                          : 'bg-[#111419] text-neutral-300 hover:bg-[#171B22] hover:text-white border border-white/8'
                    }`}
                  >
                    {metaGroup?.isLocked && (
                      <Lock
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive ? 'text-[#090B0E]' : 'text-[#E5A93B]'
                        }`}
                        aria-label="قوفڵکراوە"
                      />
                    )}
                    <span>{cat}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Channel Directory */}
      {channels.length === 0 ? (
        <div
          data-testid="empty-channels-state"
          className="bg-[#111419] border border-white/10 rounded-3xl p-10 sm:p-14 text-center space-y-4"
        >
          <div className="w-14 h-14 rounded-2xl bg-[#E5A93B]/15 text-[#E5A93B] mx-auto flex items-center justify-center">
            <Tv className="w-7 h-7" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-lg font-bold text-white">هیچ کەنالێک زیاد نەکراوە</h2>
            <p className="text-sm text-neutral-400 leading-relaxed">
              ئێستا دەتوانیت لە پانێڵی بەڕێوەبەر کەنالەکانی خۆت بە Xtream یان Forever یان M3U یان
              بە دەست زیاد بکەیت.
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
        <div className="bg-[#111419] border border-white/10 rounded-3xl p-10 text-center space-y-2">
          <p className="text-base font-semibold text-white">هیچ کەنالێک نەدۆزرایەوە</p>
          <p className="text-sm text-neutral-400">
            وشەی گەڕانەکەت یان بەشە هەڵبژێردراوەکە بگۆڕە، یان کەنالی نوێ لە پانێڵی بەڕێوەبەر زیاد بکە.
          </p>
        </div>
      ) : (
        <section aria-label="لیستی کەنالەکان" className="space-y-5">
          <div className="flex items-center justify-between border-b border-white/8 pb-3">
            <h2 className="text-base font-bold text-neutral-100">لیستی کەنالەکان</h2>
            <span className="text-xs font-mono tabular-nums text-neutral-400">
              {visibleChannels.length} / {filtered.length}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3">
            {visibleChannels.map((ch) => {
              const globalNum = channelIndexMap.get(ch.id) ?? 1;
              const catLabel = formatCategoryLabel(ch.category);
              const isFav = favoritesSet.has(ch.id);
              return (
                <div
                  key={ch.id}
                  className="group relative flex items-center gap-3.5 p-3.5 rounded-2xl bg-[#111419] border border-white/8 hover:border-[#E5A93B]/60 hover:bg-[#171B22] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onWatchChannel(ch)}
                    onPointerEnter={() => {
                      if (canWatch) prewarmChannelStream(ch.streamUrl);
                    }}
                    onTouchStart={() => {
                      if (canWatch) prewarmChannelStream(ch.streamUrl);
                    }}
                    className="flex items-center gap-3.5 flex-1 min-w-0 text-right focus:outline-none"
                    aria-label={`کردنەوەی کەنالی ${ch.title}`}
                  >
                    <ChannelLogo
                      title={ch.title}
                      logoUrl={ch.logoUrl}
                      category={catLabel}
                      size="md"
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="text-xs text-neutral-400 flex items-center gap-1.5 font-mono tabular-nums">
                        <span className="text-[#E5A93B] font-semibold">
                          {formatChannelNumber(globalNum)}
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
                      <h3 className="text-sm font-bold text-neutral-100 truncate group-hover:text-[#F0B84D] transition-colors">
                        {ch.title}
                      </h3>
                      <div className="text-xs text-neutral-400 truncate">{catLabel}</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleFavorite(ch.id)}
                    aria-label={
                      isFav
                        ? `لابردنی ${ch.title} لە دڵخوازەکان`
                        : `زیادکردنی ${ch.title} بۆ دڵخوازەکان`
                    }
                    className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors shrink-0 ${
                      isFav
                        ? 'text-[#E5A93B] bg-[#E5A93B]/12'
                        : 'text-neutral-500 hover:text-neutral-200 hover:bg-white/5'
                    }`}
                  >
                    <Star className="w-4 h-4" fill={isFav ? 'currentColor' : 'none'} />
                  </button>
                </div>
              );
            })}
          </div>

          {hasMore && (
            <div ref={loadMoreRef} aria-hidden="true" className="h-8 w-full" />
          )}
        </section>
      )}
    </div>
  );
}
