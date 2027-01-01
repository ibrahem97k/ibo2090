import { AlertTriangle, Check, Copy, Lock, MessageCircle, Phone, ShieldCheck } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import {
  type DeviceRecord,
  type PlanKey,
  SUBSCRIPTION_PLANS,
  SUPPORT_PHONE,
  SUPPORT_WHATSAPP_INTL,
} from '../types';
import { getRemainingDays, isDeviceActivationValid } from '../utils/iptvParser';
import { KurdistanFlag } from './KurdistanFlag';

interface ActivationViewProps {
  deviceId: string;
  deviceRecord: DeviceRecord | null;
  lockReason?: 'expired' | 'unactivated' | null;
  onRedeemCode: (code: string) => Promise<void>;
}

export function ActivationView({
  deviceId,
  deviceRecord,
  lockReason,
  onRedeemCode,
}: ActivationViewProps) {
  const [codeInput, setCodeInput] = useState('');
  const [selectedPlan, setSelectedPlan] = useState<PlanKey>('6m');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const isActive = deviceRecord
    ? isDeviceActivationValid(deviceRecord.expiresAt, deviceRecord.status)
    : false;
  const isRevoked = deviceRecord?.status === 'revoked';
  const isExpired = Boolean(deviceRecord && !isActive);
  const remainingDays = deviceRecord ? getRemainingDays(deviceRecord.expiresAt) : 0;

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Clipboard blocked in some contexts
    }
  };

  const activePlanObj =
    SUBSCRIPTION_PLANS.find((p) => p.key === selectedPlan) || SUBSCRIPTION_PLANS[0];

  const whatsappText = encodeURIComponent(
    `سڵاو، دەمەوێت ئامێرەکەم لە IBO IPTV 4K چالاک بکەم.\nکۆدی ئامێر: ${deviceId}\nپاکێجی هەڵبژێردراو: ${activePlanObj.labelKu} (${activePlanObj.durationLabelKu})`
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const cleaned = codeInput.trim();
    if (cleaned.length < 4) {
      setErrorMsg('تکایە کۆدی چالاککردن بە دروستی بنووسە.');
      return;
    }
    setSubmitting(true);
    try {
      await onRedeemCode(cleaned);
      setSuccessMsg('ئامێرەکەت بە سەرکەوتوویی چالاک کرا! ئێستا هەموو کەنالەکان کراوەن.');
      setCodeInput('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'هەڵەیەک ڕوویدا لە چالاککردندا.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      <div className="border-b border-white/8 pb-6 space-y-2">
        <div className="flex items-center gap-3">
          <KurdistanFlag size="sm" />
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight [text-wrap:balance]">
            چالاککردنی ئامێر و پاکێجەکانی ئیشتراک
          </h1>
        </div>
        <p className="text-sm text-neutral-400">
          کۆدی ئامێرەکەت بنێرە بۆ ژمارە{' '}
          <span className="font-mono tabular-nums text-white" dir="ltr">
            {SUPPORT_PHONE}
          </span>{' '}
          بۆ وەرگرتنی کۆدی چالاککردن.
        </p>
      </div>

      {/* Lock / Expiration Notice Banner */}
      {!isActive && (lockReason || isExpired) && (
        <div
          role="alert"
          data-testid="activation-lock-banner"
          className="rounded-2xl border border-rose-500/35 bg-rose-500/10 p-4 sm:p-5 flex items-start gap-3.5"
        >
          {isExpired ? (
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          ) : (
            <Lock className="w-5 h-5 text-[#E5A93B] shrink-0 mt-0.5" />
          )}
          <div className="space-y-1 text-sm">
            <p className="font-bold text-white">
              {isRevoked
                ? 'ئەم ئامێرە لە لایەن بەڕێوەبەرەوە ڕاگیراوە'
                : isExpired
                  ? 'ماوەی کۆدی چالاککردنی ئامێرەکەت تەواو بووە'
                  : 'ئامێرەکەت هێشتا چالاک نەکراوە'}
            </p>
            <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed">
              ناتوانیت سەیری کەنالەکان و فیلم و دراماکان بکەیت تا بەڕێوەبەر کۆدی چالاککردنت بۆ
              نوێ دەکاتەوە. کۆدی ئامێرەکەت بنێرە بۆ{' '}
              <a
                href={`tel:${SUPPORT_PHONE}`}
                dir="ltr"
                className="font-mono font-bold text-[#E5A93B] hover:underline"
              >
                {SUPPORT_PHONE}
              </a>
              .
            </p>
          </div>
        </div>
      )}

      {/* Top Split: Device Pass + Code Redemption */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Device Identity Pass */}
        <section className="bg-gradient-to-br from-[#0F1826] via-[#111419] to-[#0B0E13] border border-white/10 rounded-3xl p-6 space-y-5 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-neutral-400">کۆدی تایبەتی ئامێرەکەت</span>
              <span
                className={`text-xs font-semibold ${
                  isActive ? 'text-[#E5A93B]' : isExpired ? 'text-rose-400' : 'text-amber-300'
                }`}
              >
                {isActive
                  ? `چالاکە (${remainingDays} ڕۆژ ماوە)`
                  : isRevoked
                    ? 'ڕاگیراوە'
                    : isExpired
                      ? 'بەسەرچووە'
                      : 'چالاک نەکراوە'}
              </span>
            </div>

            <div
              dir="ltr"
              data-testid="device-id-display"
              className="p-4 rounded-2xl bg-[#090B0E] border border-white/10 flex items-center justify-between gap-3"
            >
              <span className="font-mono tabular-nums text-xl sm:text-2xl font-bold text-[#E5A93B] tracking-wider">
                {deviceId}
              </span>
              <button
                type="button"
                onClick={() => copyText(deviceId, 'device')}
                className="min-h-[40px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors shrink-0"
              >
                {copiedKey === 'device' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#E5A93B]" />
                    کۆپی کرا
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    کۆپی
                  </>
                )}
              </button>
            </div>

            {isActive && deviceRecord?.expiresAt && (
              <p className="text-xs text-neutral-300">
                بەرواری بەسەرچوون:{' '}
                <span className="font-mono tabular-nums text-white" dir="ltr">
                  {deviceRecord.expiresAt.slice(0, 10)}
                </span>
              </p>
            )}
          </div>

          <div className="pt-4 border-t border-white/10 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs text-neutral-400">ژمارەی ئیشتراک و پشتگیری</span>
              <span className="font-mono tabular-nums text-base font-bold text-white" dir="ltr">
                {SUPPORT_PHONE}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <a
                href={`https://wa.me/${SUPPORT_WHATSAPP_INTL}?text=${whatsappText}`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-3 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E] font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                ناردن لە واتساپ
              </a>
              <a
                href={`tel:${SUPPORT_PHONE}`}
                className="min-h-[44px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Phone className="w-4 h-4" />
                پەیوەندیکردن
              </a>
              <button
                type="button"
                onClick={() => copyText(SUPPORT_PHONE, 'phone')}
                className="min-h-[44px] px-3 rounded-xl bg-white/5 hover:bg-white/15 border border-white/10 text-neutral-200 font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                {copiedKey === 'phone' ? (
                  <Check className="w-4 h-4 text-[#E5A93B]" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                {copiedKey === 'phone' ? 'کۆپی کرا' : 'کۆپی ژمارە'}
              </button>
            </div>
          </div>
        </section>

        {/* Activation Code Redemption Form */}
        <section className="bg-[#111419] border border-white/10 rounded-3xl p-6 space-y-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-white font-bold text-base">
              <ShieldCheck className="w-5 h-5 text-[#E5A93B]" />
              <span>داخلکردنی کۆدی چالاککردن</span>
            </div>
            <p className="text-xs text-neutral-400">
              ئەگەر کۆدت لە بەڕێوەبەر وەرگرتووە، لێرە بینووسە بۆ کردنەوەی هەموو کەنال و فیلمەکان.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="activation-code-input"
                className="text-xs font-medium text-neutral-300"
              >
                کۆدی چالاککردن (Activation Code)
              </label>
              <input
                id="activation-code-input"
                type="text"
                dir="ltr"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                placeholder="6M-ABCD-1234"
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#090B0E] border border-white/15 text-center font-mono text-base tracking-wider text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
              />
            </div>

            {errorMsg && (
              <p
                role="alert"
                className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3.5 py-2.5"
              >
                {errorMsg}
              </p>
            )}
            {successMsg && (
              <p
                role="status"
                className="text-xs text-[#F0B84D] bg-[#E5A93B]/12 border border-[#E5A93B]/25 rounded-xl px-3.5 py-2.5"
              >
                {successMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] disabled:opacity-60 text-[#090B0E] font-bold text-sm transition-colors"
            >
              {submitting ? 'چاوەڕوانبە...' : 'چالاککردنی ئامێرەکە'}
            </button>
          </form>

          <p className="text-xs text-neutral-500 leading-relaxed">
            دوای چالاککردن، هەر کەنالێک، فیلمێک، یان درامایەک کە لە لایەن بەڕێوەبەرەوە زیاد بکرێت،
            ڕاستەوخۆ بەبێ نوێکردنەوە بۆ ئامێرەکەت زیاد دەبێت.
          </p>
        </section>
      </div>

      {/* Subscription Plans Grid */}
      <section className="space-y-4">
        <h2 className="text-lg font-bold text-white">پاکێجە بەردەستەکان</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {SUBSCRIPTION_PLANS.map((plan) => {
            const isSelected = selectedPlan === plan.key;
            return (
              <button
                key={plan.key}
                type="button"
                onClick={() => setSelectedPlan(plan.key)}
                className={`p-5 rounded-2xl border text-right space-y-2 transition-colors flex flex-col justify-between ${
                  isSelected
                    ? 'bg-[#171B22] border-[#E5A93B]'
                    : 'bg-[#111419] border-white/8 hover:border-white/20'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="text-xs text-[#E5A93B] font-medium">
                    {plan.highlight ? 'باوترین پاکێج' : 'پاکێجی IBO'}
                  </div>
                  <div className="text-xl font-extrabold text-white">{plan.labelKu}</div>
                  <div className="text-xs font-mono text-neutral-300 tabular-nums">
                    {plan.durationLabelKu}
                  </div>
                </div>
                <p className="text-xs text-neutral-400 leading-relaxed pt-2">
                  {plan.descriptionKu}
                </p>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
