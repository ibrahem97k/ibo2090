import { useState } from 'react';
import { getInitials } from '../utils/iptvParser';

interface ChannelLogoProps {
  title: string;
  logoUrl?: string;
  category?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const CATEGORY_GRADIENTS: Record<string, string> = {
  کوردستان: 'from-[#2A2010] via-[#1B1610] to-[#111419] text-[#F0B84D]',
  وەرزش: 'from-[#13261B] via-[#101C17] to-[#111419] text-[#6EE7B7]',
  'فیلم و سینەما': 'from-[#261A16] via-[#1A1413] to-[#111419] text-[#FDBA74]',
  'دراما و کەیف': 'from-[#261B21] via-[#1A1419] to-[#111419] text-[#F0ABFC]',
  هەواڵ: 'from-[#1A1F26] via-[#14171D] to-[#111419] text-[#E5E7EB]',
  بەڵگەنامەیی: 'from-[#202218] via-[#171913] to-[#111419] text-[#FDE68A]',
  مناڵان: 'from-[#282012] via-[#1B1710] to-[#111419] text-[#FDE68A]',
};

const SIZE_MAP = {
  sm: 'w-10 h-10 text-xs rounded-xl',
  md: 'w-12 h-12 text-sm rounded-xl',
  lg: 'w-16 h-16 text-base rounded-2xl',
};

export function ChannelLogo({
  title,
  logoUrl,
  category = '',
  size = 'md',
  className = '',
}: ChannelLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const gradientClass =
    CATEGORY_GRADIENTS[category] || 'from-[#20222A] via-[#16181F] to-[#111419] text-[#E5A93B]';
  const showImage = Boolean(logoUrl && logoUrl.trim().length > 4 && !imgFailed);

  return (
    <div
      className={`relative shrink-0 overflow-hidden border border-white/10 bg-gradient-to-br flex items-center justify-center font-bold tracking-tight select-none ${gradientClass} ${SIZE_MAP[size]} ${className}`}
      aria-hidden="true"
    >
      {showImage ? (
        <img
          src={logoUrl}
          alt={title}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain p-1.5 bg-[#171B22]"
        />
      ) : (
        <span
          className={`leading-none ${
            /[\u0600-\u06FF]/.test(getInitials(title))
              ? 'font-sans font-bold tracking-normal text-[11px] sm:text-xs'
              : 'font-mono font-semibold tracking-wider'
          }`}
        >
          {getInitials(title)}
        </span>
      )}
    </div>
  );
}
