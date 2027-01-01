import { useEffect, useState } from 'react';

interface LiveClockProps {
  compact?: boolean;
  stacked?: boolean;
  className?: string;
}

export function LiveClock({ compact = false, stacked = false, className = '' }: LiveClockProps) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  const timeStr = compact ? `${hours}:${minutes}` : `${hours}:${minutes}:${seconds}`;

  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const dateStr = `${year}/${month}/${day}`;

  if (stacked) {
    return (
      <div
        className={`flex flex-col gap-0.5 font-mono tabular-nums ${className}`}
        dir="ltr"
        aria-label={`Current time ${timeStr} date ${dateStr}`}
      >
        <span className="text-lg font-semibold text-neutral-100 tracking-wide leading-tight">
          {timeStr}
        </span>
        <span className="text-[11px] text-neutral-400">{dateStr}</span>
      </div>
    );
  }

  return (
    <div
      className={`flex items-center gap-2 font-mono tabular-nums text-xs text-neutral-300 whitespace-nowrap shrink-0 ${className}`}
      dir="ltr"
      aria-label={`Current time ${timeStr} date ${dateStr}`}
    >
      <span className="text-[#F4F5F7] font-semibold tracking-wide">{timeStr}</span>
      <span className="text-neutral-600" aria-hidden="true">
        ·
      </span>
      <span className="text-neutral-400">{dateStr}</span>
    </div>
  );
}
