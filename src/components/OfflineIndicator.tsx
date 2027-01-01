import { WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';

export function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 lg:bottom-5 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#E5A93B] text-[#090B0E] px-4 py-2.5 text-xs font-bold shadow-xl"
    >
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>ئێستا ئینتەرنێت پچڕاوە — داتای پاشەکەوتکراو پیشان دەدرێت</span>
    </div>
  );
}
