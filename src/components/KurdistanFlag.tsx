interface KurdistanFlagProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<KurdistanFlagProps['size']>, string> = {
  xs: 'w-6 h-4 rounded-[3px]',
  sm: 'w-8 h-[21px] rounded-[4px]',
  md: 'w-12 h-8 rounded-md',
  lg: 'w-20 h-[53px] sm:w-24 sm:h-16 rounded-lg',
};

// Authentic 21-ray Kurdish golden sun centered at (150, 100) inside 300x200 viewBox
function buildSunPath(): string {
  const cx = 150;
  const cy = 100;
  const rays = 21;
  const outerR = 45;
  const innerR = 23;
  const points: string[] = [];

  for (let i = 0; i < rays * 2; i++) {
    const angle = (Math.PI / rays) * i - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = (cx + Math.cos(angle) * r).toFixed(2);
    const y = (cy + Math.sin(angle) * r).toFixed(2);
    points.push(`${i === 0 ? 'M' : 'L'}${x},${y}`);
  }
  points.push('Z');
  return points.join(' ');
}

const SUN_PATH = buildSunPath();

export function KurdistanFlag({ size = 'sm', className = '' }: KurdistanFlagProps) {
  return (
    <svg
      viewBox="0 0 300 200"
      role="img"
      aria-label="ئاڵای کوردستان"
      className={`shrink-0 overflow-hidden shadow-sm ring-1 ring-white/20 ${SIZE_CLASSES[size]} ${className}`}
    >
      {/* Top Red Stripe */}
      <rect x="0" y="0" width="300" height="66.67" fill="#ED2024" />
      {/* Middle White Stripe */}
      <rect x="0" y="66.67" width="300" height="66.66" fill="#FFFFFF" />
      {/* Bottom Green Stripe */}
      <rect x="0" y="133.33" width="300" height="66.67" fill="#278E43" />
      {/* Authentic 21-ray Golden Sun */}
      <path d={SUN_PATH} fill="#FEBD11" />
      <circle cx="150" cy="100" r="18" fill="#FEBD11" />
    </svg>
  );
}

export function KurdistanRibbon({ className = '' }: { className?: string }) {
  return (
    <div
      dir="ltr"
      aria-hidden="true"
      className={`w-full h-[3px] grid grid-cols-3 overflow-hidden ${className}`}
    >
      <div className="bg-[#ED2024]" />
      <div className="bg-white relative flex items-center justify-center">
        <span className="w-2.5 h-2.5 rounded-full bg-[#FEBD11]" />
      </div>
      <div className="bg-[#278E43]" />
    </div>
  );
}
