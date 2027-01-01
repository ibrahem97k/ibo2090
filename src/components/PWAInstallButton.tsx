import { Download, Share, X } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'primary' | 'card' | 'rail';
}

export function PWAInstallButton({ variant = 'primary' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  const buttonClass =
    variant === 'card'
      ? 'min-h-[48px] px-6 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap'
      : variant === 'rail'
        ? 'w-full min-h-[40px] px-3 rounded-xl bg-[#171B22] hover:bg-[#222731] border border-white/10 text-neutral-100 font-semibold text-xs inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap'
        : 'min-h-[42px] px-4 rounded-xl bg-[#111419] hover:bg-[#171B22] border border-white/12 text-neutral-100 font-semibold text-xs sm:text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap';

  return (
    <>
      <button type="button" onClick={() => void handleClick()} className={buttonClass}>
        <Download className="w-4 h-4 text-[#E5A93B] shrink-0" />
        <span>دابەزاندن وەک بەرنامە</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="دابەزاندنی بەرنامەی IBO IPTV 4K"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="max-w-md w-full bg-[#111419] border border-white/12 rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-neutral-100">دامەزراندن وەک بەرنامە</h2>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="داخستن"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="text-sm text-neutral-300 space-y-2 leading-relaxed">
                <p className="flex items-center gap-2">
                  <Share className="w-4 h-4 text-[#E5A93B] shrink-0" />
                  <span>١. لە Safari دوگمەی Share دابگرە.</span>
                </p>
                <p>
                  ٢. هەڵبژێرە <strong>Add to Home Screen</strong>.
                </p>
                <p>
                  ٣. دوگمەی <strong>Add</strong> دابگرە تا وەک بەرنامە لەسەر شاشەی مۆبایل دابنرێت.
                </p>
              </div>
            ) : (
              <div className="text-sm text-neutral-300 space-y-2 leading-relaxed">
                <p>
                  ١. لە Chrome / Edge لەسەر مۆبایل، Smart TV یان کۆمپیوتەر مینیوی سەرەوە (⋮)
                  بکەرەوە.
                </p>
                <p>
                  ٢. بژاردەی <strong>Install app</strong> یان <strong>Add to Home screen</strong>{' '}
                  هەڵبژێرە.
                </p>
                <p>٣. بەرنامەکە ڕاستەوخۆ بە ئایکۆنی IBO IPTV 4K لەسەر ئامێرەکەت دادەمەزرێت.</p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E] font-bold text-sm transition-colors"
            >
              باشە، تێگەیشتم
            </button>
          </div>
        </div>
      )}
    </>
  );
}
