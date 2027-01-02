import { Lock, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import type { ChannelGroup } from '../types';
import { verifyGroupPassword } from '../utils/groupLock';

interface GroupUnlockModalProps {
  group: ChannelGroup;
  onUnlock: (groupId: string) => void;
  onClose: () => void;
}

export function GroupUnlockModal({ group, onUnlock, onClose }: GroupUnlockModalProps) {
  const [password, setPassword] = useState('');
  const [checking, setChecking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!password.trim()) {
      setErrorMsg('تکایە پاسۆرد بنووسە.');
      return;
    }
    setChecking(true);
    try {
      const ok = await verifyGroupPassword(password, group.passwordSalt, group.passwordHash);
      if (!ok) {
        setErrorMsg('پاسۆردەکە هەڵەیە، دووبارە هەوڵبدەرەوە.');
        return;
      }
      onUnlock(group.id);
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`کردنەوەی کۆمەڵەی ${group.name}`}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-sm bg-[#111419] border border-[#E5A93B]/40 rounded-3xl p-6 space-y-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-2xl bg-[#E5A93B]/15 text-[#E5A93B] flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-base font-extrabold text-white">کۆمەڵەی قوفڵکراو</h2>
              <p className="text-xs text-[#E5A93B] font-semibold">{group.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="داخستن"
            className="min-w-[36px] min-h-[36px] rounded-xl bg-white/8 hover:bg-white/15 text-white flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-neutral-300 leading-relaxed">
          بۆ کردنەوەی کەنالەکانی کۆمەڵەی <strong>{group.name}</strong> تکایە پاسۆردەکە بنووسە.
        </p>

        <input
          type="password"
          dir="ltr"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••"
          aria-label="پاسۆردی کۆمەڵە"
          className="w-full min-h-[48px] px-4 rounded-xl bg-[#090B0E] border border-white/15 text-center text-lg font-mono tracking-widest text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
        />

        {errorMsg && (
          <p role="alert" className="text-xs text-red-400 text-center">
            {errorMsg}
          </p>
        )}

        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[44px] rounded-xl bg-white/8 hover:bg-white/15 text-neutral-200 font-semibold text-sm transition-colors"
          >
            پاشگەزبوونەوە
          </button>
          <button
            type="submit"
            disabled={checking}
            className="flex-1 min-h-[44px] rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] disabled:opacity-60 text-[#090B0E] font-bold text-sm transition-colors"
          >
            {checking ? '...' : 'کردنەوە'}
          </button>
        </div>
      </form>
    </div>
  );
}
