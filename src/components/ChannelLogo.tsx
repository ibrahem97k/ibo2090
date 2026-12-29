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
  کوردستان: 'from-[#232018] via-[#1B1915] to-[#111318] text-[#F2BE54]',
  وەرزش: 'from-[#16231D] via-[#121B17] to-[#101318] text-[#5EE29E]',
  'فیلم و سینەما': 'from-[#241B19] via-[#1B1514] to-[#111318] text-[#F0A07B]',
  'دراما و کەیف': 'from-[#201A24] via-[#18141D] to-[#111318] text-[#C8A6F2]',
  هەواڵ: 'from-[#171F28] via-[#131921] to-[#101318] text-[#7FB8F2]',
  بەڵگەنامەیی: 'from-[#23201A] via-[#1A1814] to-[#101318] text-[#DFC48A]',
  مناڵان: 'from-[#251E16] via-[#1B1712] to-[#101318] text-[#F6BC6A]',
};

const SIZE_MAP = {
  sm: 'w-10 h-10 text-xs rounded-lg',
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
    CATEGORY_GRADIENTS[category] || 'from-[#1E222A] via-[#171B22] to-[#111419] text-[#E5A93B]';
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
          className="w-full h-full object-contain p-1 bg-[#14171D]"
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
