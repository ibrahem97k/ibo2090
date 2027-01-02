import { ArrowDown, ArrowUp, Check, RotateCcw, Star } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Channel } from '../types';
import { formatCategoryLabel, formatChannelNumber } from '../utils/iptvParser';
import { ChannelLogo } from './ChannelLogo';

interface ReorderViewProps {
  channels: Channel[];
  favorites: string[];
  isActivated: boolean;
  onMoveChannel: (channelId: string, direction: 'up' | 'down') => void;
  onResetOrder: () => void;
  onToggleFavorite: (channelId: string) => void;
  onSaveToCloud: () => Promise<void>;
  onGoToActivate: () => void;
}

const INITIAL_SHOW = 80;

export function ReorderView({
  channels,
  favorites,
  isActivated,
  onMoveChannel,
  onResetOrder,
  onToggleFavorite,
  onSaveToCloud,
  onGoToActivate,
}: ReorderViewProps) {
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [showLimit, setShowLimit] = useState(INITIAL_SHOW);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  const visible = channels.slice(0, showLimit);
  const hasMore = channels.length > showLimit;

  useEffect(() => {
    if (!hasMore) return;
    const node = loadMoreRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShowLimit((n) => Math.min(channels.length, n + 120));
        }
      },
      { rootMargin: '400px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, showLimit, channels.length]);

  const handleSave = async () => {
    setSaving(true);
    setSavedNotice(false);
    try {
      await onSaveToCloud();
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 3000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6 border-b border-white/8 pb-5">
        <div className="space-y-1.5 min-w-0 flex-1">
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight [text-wrap:balance]">
            ڕێکخستن و پاش و پێشکردنی کەنالەکان
          </h1>
          <p className="text-sm text-neutral-400 leading-relaxed">
            ڕیزبەندییەکە تایبەت بە ئامێرەکەی خۆتە و ڕاستەوخۆ لە خشتەی Smart TV و لیستی سەرەکیدا
            دەگۆڕێت.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={onResetOrder}
            className="min-h-[44px] px-4 rounded-xl bg-[#111419] border border-white/10 hover:border-white/25 text-neutral-200 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4" />
            گەڕانەوە بۆ بنەڕەتی
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="min-h-[44px] px-5 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] disabled:opacity-60 text-[#090B0E] font-bold text-xs sm:text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Check className="w-4 h-4" />
            {savedNotice ? 'پاشەکەوت کرا' : saving ? 'پاشەکەوت دەکرێت...' : 'پاشەکەوتکردن'}
          </button>
        </div>
      </div>

      {!isActivated && (
        <div className="p-4 rounded-2xl bg-[#111419] border border-[#E5A93B]/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-sm text-neutral-200">
            ڕیزبەندییەکە ئێستا لەسەر ئامێرەکەت پاشەکەوت دەبێت. بۆ چالاککردنی تەواو، ئامێرەکەت تفعیل
            بکە.
          </p>
          <button
            type="button"
            onClick={onGoToActivate}
            className="min-h-[40px] px-4 rounded-xl bg-[#E5A93B] text-[#090B0E] text-xs font-bold whitespace-nowrap shrink-0"
          >
            چالاککردنی ئامێر
          </button>
        </div>
      )}

      <div className="bg-[#111419] border border-white/10 rounded-3xl divide-y divide-neutral-200/6 overflow-hidden">
        {visible.map((ch, idx) => {
          const isFav = favorites.includes(ch.id);
          return (
            <div
              key={ch.id}
              data-testid={`reorder-row-${ch.id}`}
              className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#171B22]/70 transition-colors"
            >
              <div className="flex items-center gap-3.5 min-w-0 flex-1">
                <span className="font-mono tabular-nums text-sm font-bold text-[#E5A93B] w-9 text-center shrink-0">
                  {formatChannelNumber(idx + 1)}
                </span>
                <ChannelLogo
                  title={ch.title}
                  logoUrl={ch.logoUrl}
                  category={formatCategoryLabel(ch.category)}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-white truncate">{ch.title}</div>
                  <div className="text-xs text-neutral-400 truncate">
                    {formatCategoryLabel(ch.category)} ·{' '}
                    <span className="font-mono">{ch.quality}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onToggleFavorite(ch.id)}
                  aria-label={`دڵخوازی ${ch.title}`}
                  className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors ${
                    isFav
                      ? 'bg-[#E5A93B]/15 text-[#E5A93B]'
                      : 'bg-white/5 text-neutral-400 hover:text-white'
                  }`}
                >
                  <Star className="w-4 h-4" fill={isFav ? 'currentColor' : 'none'} />
                </button>
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => onMoveChannel(ch.id, 'up')}
                  aria-label={`بردنە سەرەوەی ${ch.title}`}
                  className="min-w-[44px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/15 disabled:opacity-30 text-white flex items-center justify-center transition-colors"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={idx === channels.length - 1}
                  onClick={() => onMoveChannel(ch.id, 'down')}
                  aria-label={`بردنە خوارەوەی ${ch.title}`}
                  className="min-w-[44px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/15 disabled:opacity-30 text-white flex items-center justify-center transition-colors"
                >
                  <ArrowDown className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {hasMore && (
        <div ref={loadMoreRef} aria-hidden="true" className="h-8 w-full" />
      )}
    </div>
  );
}
