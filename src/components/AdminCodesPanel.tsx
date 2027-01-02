import { Check, Copy, KeyRound, MessageCircle, Plus, ShieldOff, Trash2, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import {
  activateDeviceAndIssueCode,
  createActivationCode,
  deleteActivationCode,
  revokeDevice,
} from '../services/iptvStore';
import {
  type ActivationCode,
  type DeviceRecord,
  type DeviceType,
  type PlanKey,
  SUBSCRIPTION_PLANS,
} from '../types';
import {
  buildActivationShareMessage,
  getRemainingDays,
  sanitizeDeviceCode,
} from '../utils/iptvParser';

interface AdminCodesPanelProps {
  codes: ActivationCode[];
  devices: DeviceRecord[];
}

interface IssuedCodeResult {
  code: string;
  deviceId?: string;
  planLabel: string;
  expiresAt?: string;
  isAlreadyActive: boolean;
}

export function AdminCodesPanel({ codes, devices }: AdminCodesPanelProps) {
  const [plan, setPlan] = useState<PlanKey>('1m');
  const [targetDeviceId, setTargetDeviceId] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [directDeviceId, setDirectDeviceId] = useState('');
  const [directLabel, setDirectLabel] = useState('');
  const [directType, setDirectType] = useState<DeviceType>('tv');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [issuedResult, setIssuedResult] = useState<IssuedCodeResult | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const selectedPlanDef = SUBSCRIPTION_PLANS.find((p) => p.key === plan) || SUBSCRIPTION_PLANS[1];

  const planLabel = (key: PlanKey) =>
    SUBSCRIPTION_PLANS.find((p) => p.key === key)?.labelKu || key;

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Clipboard blocked in some browser contexts
    }
  };

  const handleCreateCode = async (e: FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    setBusy(true);
    try {
      const cleanTarget = sanitizeDeviceCode(targetDeviceId);
      const created = await createActivationCode(
        plan,
        selectedPlanDef.durationDays,
        cleanTarget,
        customerNote
      );
      setIssuedResult({
        code: created.code,
        deviceId: cleanTarget || undefined,
        planLabel: selectedPlanDef.labelKu,
        isAlreadyActive: false,
      });
      setTargetDeviceId('');
      setCustomerNote('');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'هەڵە لە دروستکردنی کۆد');
    } finally {
      setBusy(false);
    }
  };

  const handleActivateAndIssue = async (e: FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    const cleanId = sanitizeDeviceCode(directDeviceId);
    if (cleanId.length < 4) {
      setErrMsg('تکایە کۆدی ئامێرەکە (بۆ نموونە IBO-XXXX-XXXX) بنووسە.');
      return;
    }
    setBusy(true);
    try {
      const { device, code } = await activateDeviceAndIssueCode(
        cleanId,
        plan,
        selectedPlanDef.durationDays,
        directLabel || 'کڕیار',
        directType
      );
      setIssuedResult({
        code: code.code,
        deviceId: device.deviceId,
        planLabel: selectedPlanDef.labelKu,
        expiresAt: device.expiresAt,
        isAlreadyActive: true,
      });
      setDirectDeviceId('');
      setDirectLabel('');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'هەڵە لە چالاککردن و دروستکردنی کۆدی نوێ');
    } finally {
      setBusy(false);
    }
  };

  const handleReissueForDevice = async (d: DeviceRecord) => {
    setErrMsg(null);
    setBusy(true);
    try {
      const devicePlan = SUBSCRIPTION_PLANS.find((p) => p.key === d.plan) || selectedPlanDef;
      const { device, code } = await activateDeviceAndIssueCode(
        d.deviceId,
        devicePlan.key,
        devicePlan.durationDays,
        d.label || 'کڕیار',
        d.deviceType
      );
      setIssuedResult({
        code: code.code,
        deviceId: device.deviceId,
        planLabel: devicePlan.labelKu,
        expiresAt: device.expiresAt,
        isAlreadyActive: true,
      });
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'هەڵە لە دەرکردنی کۆدی نوێ');
    } finally {
      setBusy(false);
    }
  };

  const issuedMessage = issuedResult
    ? buildActivationShareMessage(issuedResult)
    : '';

  return (
    <div className="space-y-6">
      {errMsg && (
        <p role="alert" className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2.5">
          {errMsg}
        </p>
      )}

      {/* Prominent Fresh Code Result Card */}
      {issuedResult && (
        <div
          role="status"
          data-testid="issued-code-card"
          className="bg-[#111419] border border-[#E5A93B]/60 rounded-2xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl bg-[#E5A93B]/15 text-[#E5A93B] flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </span>
              <div className="space-y-0.5">
                <h3 className="text-base font-extrabold text-white">
                  کۆدی نوێ ئامادەیە بۆ ناردن
                </h3>
                <p className="text-xs text-neutral-300">
                  {issuedResult.isAlreadyActive
                    ? `ئامێری ${issuedResult.deviceId} ڕاستەوخۆ چالاک کرا (${issuedResult.planLabel}) و ئەم کۆدە تازەیەش بۆ ناردن دروست کرا.`
                    : issuedResult.deviceId
                      ? `پاکێجی ${issuedResult.planLabel} — تایبەت بۆ ئامێری ${issuedResult.deviceId}`
                      : `پاکێجی ${issuedResult.planLabel} — ئامادەیە بۆ هەر ئامێرێک`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIssuedResult(null)}
              aria-label="داخستن"
              className="min-w-[36px] min-h-[36px] rounded-xl bg-white/5 hover:bg-white/15 text-neutral-300 flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div
            dir="ltr"
            className="rounded-xl bg-[#090B0E] border border-[#E5A93B]/35 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <span className="font-mono text-2xl sm:text-3xl font-extrabold tracking-widest text-[#E5A93B] select-all text-center sm:text-left">
              {issuedResult.code}
            </span>
            {issuedResult.expiresAt && (
              <span className="text-xs text-neutral-400 font-mono text-center sm:text-right">
                {issuedResult.expiresAt.slice(0, 10)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => void copyText(issuedResult.code, 'issued-code')}
              className="min-h-[44px] px-4 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E] font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors"
            >
              {copiedKey === 'issued-code' ? (
                <>
                  <Check className="w-4 h-4" />
                  کۆد کۆپی کرا
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  کۆپیکردنی کۆد
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void copyText(issuedMessage, 'issued-msg')}
              className="min-h-[44px] px-4 rounded-xl bg-[#171B22] hover:bg-[#222731] border border-white/12 text-white font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors"
            >
              {copiedKey === 'issued-msg' ? (
                <>
                  <Check className="w-4 h-4 text-[#E5A93B]" />
                  پەیام کۆپی کرا
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-[#E5A93B]" />
                  کۆپیکردنی پەیامی تەواو
                </>
              )}
            </button>

            <a
              href={`https://wa.me/?text=${encodeURIComponent(issuedMessage)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-4 rounded-xl bg-[#171B22] hover:bg-[#222731] border border-[#E5A93B]/40 text-[#F0B84D] font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              ناردن لە واتساپ
            </a>
          </div>
        </div>
      )}

      {/* Shared Subscription Plan Selector */}
      <div className="bg-[#111419] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-neutral-300">پاکێجی چالاککردن هەڵبژێرە</span>
          <span className="text-xs font-semibold text-[#E5A93B]">
            {selectedPlanDef.labelKu} ({selectedPlanDef.durationLabelKu})
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {SUBSCRIPTION_PLANS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPlan(p.key)}
              className={`min-h-[40px] rounded-xl text-xs font-bold transition-colors ${
                plan === p.key
                  ? 'bg-[#E5A93B] text-[#090B0E]'
                  : 'bg-[#090B0E] text-neutral-300 border border-white/10 hover:border-white/25'
              }`}
            >
              {p.labelKu}
            </button>
          ))}
        </div>
      </div>

      {/* Dual Creation Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Activate Device & Issue Fresh Code */}
        <form
          onSubmit={(e) => void handleActivateAndIssue(e)}
          className="bg-[#111419] border border-[#E5A93B]/35 rounded-2xl p-5 space-y-4"
        >
          <div className="space-y-1">
            <h3 className="text-base font-bold text-white">
              چالاککردنی ئامێر و دەرکردنی کۆدی نوێ
            </h3>
            <p className="text-xs text-neutral-400">
              کۆدی ئامێری کڕیار بنووسە — ئامێرەکە ڕاستەوخۆ چالاک دەبێت و کۆدێکی تازەشت پێ دەدات بۆی بنێریت.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              dir="ltr"
              value={directDeviceId}
              onChange={(e) => setDirectDeviceId(e.target.value.toUpperCase())}
              placeholder="IBO-XXXX-XXXX"
              aria-label="کۆدی ئامێر"
              className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-xs font-mono text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
            />
            <input
              type="text"
              value={directLabel}
              onChange={(e) => setDirectLabel(e.target.value)}
              placeholder="ناوی کڕیار"
              className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-xs text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
            />
            <select
              value={directType}
              onChange={(e) => setDirectType(e.target.value as DeviceType)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#090B0E] border border-white/10 text-xs text-white focus:border-[#E5A93B] focus:outline-none"
            >
              <option value="tv">Smart TV</option>
              <option value="mobile">مۆبایل</option>
              <option value="desktop">کۆمپیوتەر</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[46px] rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] disabled:opacity-60 text-[#090B0E] font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-colors"
          >
            <KeyRound className="w-4 h-4" />
            چالاککردن و وەرگرتنی کۆدی نوێ ({selectedPlanDef.labelKu})
          </button>
        </form>

        {/* Generate Standalone Activation Code */}
        <form
          onSubmit={(e) => void handleCreateCode(e)}
          className="bg-[#111419] border border-white/10 rounded-2xl p-5 space-y-4 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-white">تەنها دروستکردنی کۆدی نوێ</h3>
              <p className="text-xs text-neutral-400">
                کۆدێک دروست بکە بۆ ئەوەی کڕیار خۆی لە بەشی چالاککردن داغڵی بکات.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                dir="ltr"
                value={targetDeviceId}
                onChange={(e) => setTargetDeviceId(e.target.value.toUpperCase())}
                placeholder="کۆدی ئامێر (ئارەزوومەندانە)"
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-xs font-mono text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
              />
              <input
                type="text"
                value={customerNote}
                onChange={(e) => setCustomerNote(e.target.value)}
                placeholder="ناو یان تێبینی کڕیار"
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-xs text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[46px] rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-60 text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Plus className="w-4 h-4" />
            دروستکردنی کۆدی {selectedPlanDef.labelKu}
          </button>
        </form>
      </div>

      {/* Generated Activation Codes Table */}
      <div className="bg-[#111419] border border-white/10 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
          <h3 className="text-sm font-bold text-white">کۆدە دروستکراوەکان ({codes.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-[#0B0E13] text-neutral-400 border-b border-white/10">
              <tr>
                <th className="px-4 py-3 font-medium">کۆد</th>
                <th className="px-4 py-3 font-medium">پاکێج</th>
                <th className="px-4 py-3 font-medium">بارودۆخ</th>
                <th className="px-4 py-3 font-medium">ئامێر</th>
                <th className="px-4 py-3 font-medium">تێبینی</th>
                <th className="px-4 py-3 font-medium text-left">کردار</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200/6">
              {codes.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-neutral-500">
                    هێشتا هیچ کۆدێک دروست نەکراوە.
                  </td>
                </tr>
              ) : (
                codes.map((c) => {
                  const shareText = encodeURIComponent(
                    buildActivationShareMessage({
                      code: c.code,
                      deviceId: c.activatedDeviceId || c.targetDeviceId || undefined,
                      planLabel: planLabel(c.plan),
                      expiresAt: c.expiresAt,
                    })
                  );
                  return (
                    <tr key={c.code} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3 font-mono text-[#E5A93B] font-semibold" dir="ltr">
                        {c.code}
                      </td>
                      <td className="px-4 py-3 text-white">{planLabel(c.plan)}</td>
                      <td className="px-4 py-3">
                        <span
                          className={
                            c.status === 'unused'
                              ? 'text-neutral-300'
                              : c.status === 'active'
                                ? 'text-[#F0B84D]'
                                : 'text-red-400'
                          }
                        >
                          {c.status === 'unused'
                            ? 'بەکارنەهێنراو'
                            : c.status === 'active'
                              ? 'چالاککراو'
                              : 'هەڵوەشاوە'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-neutral-400" dir="ltr">
                        {c.activatedDeviceId || c.targetDeviceId || 'هەموو ئامێرێک'}
                      </td>
                      <td className="px-4 py-3 text-neutral-400">{c.customerNote || '—'}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void copyText(c.code, c.code)}
                            aria-label={`کۆپیکردنی ${c.code}`}
                            className="p-2 rounded-lg bg-white/5 hover:bg-white/15 text-neutral-200"
                          >
                            {copiedKey === c.code ? (
                              <Check className="w-3.5 h-3.5 text-[#F0B84D]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <a
                            href={`https://wa.me/?text=${shareText}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="ناردنی کۆد لە واتساپ"
                            className="p-2 rounded-lg bg-white/5 hover:bg-white/15 text-[#E5A93B]"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </a>
                          <button
                            type="button"
                            onClick={() => void deleteActivationCode(c.code)}
                            aria-label={`سڕینەوەی ${c.code}`}
                            className="p-2 rounded-lg bg-white/5 hover:bg-red-500/20 text-neutral-400 hover:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Activated Devices Table */}
      <div className="bg-[#111419] border border-white/10 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/10">
          <h3 className="text-sm font-bold text-white">ئامێرە چالاککراوەکان ({devices.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-[#0B0E13] text-neutral-400 border-b border-white/10">
              <tr>
                <th className="px-4 py-3 font-medium">کۆدی ئامێر</th>
                <th className="px-4 py-3 font-medium">کڕیار / جۆر</th>
                <th className="px-4 py-3 font-medium">پاکێج</th>
                <th className="px-4 py-3 font-medium">ڕۆژی ماوە</th>
                <th className="px-4 py-3 font-medium">بارودۆخ</th>
                <th className="px-4 py-3 font-medium text-left">کردار</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200/6">
              {devices.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-neutral-500">
                    هێشتا هیچ ئامێرێک چالاک نەکراوە.
                  </td>
                </tr>
              ) : (
                devices.map((d) => {
                  const days = getRemainingDays(d.expiresAt);
                  return (
                    <tr key={d.deviceId} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3 font-mono text-white font-semibold" dir="ltr">
                        {d.deviceId}
                      </td>
                      <td className="px-4 py-3 text-neutral-300">
                        {d.label || 'بەکارهێنەر'} · {d.deviceType}
                      </td>
                      <td className="px-4 py-3 text-neutral-200">{planLabel(d.plan)}</td>
                      <td className="px-4 py-3 font-mono tabular-nums text-[#E5A93B]">{days}</td>
                      <td className="px-4 py-3">
                        <span className={d.status === 'active' && days > 0 ? 'text-[#F0B84D]' : 'text-red-400'}>
                          {d.status === 'active' && days > 0 ? 'چالاکە' : 'ڕاگیراوە / بەسەرچووە'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReissueForDevice(d)}
                            aria-label={`دەرکردنی کۆدی نوێ بۆ ${d.deviceId}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#E5A93B]/15 hover:bg-[#E5A93B]/25 text-[#F0B84D] font-semibold disabled:opacity-50"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            کۆدی نوێ
                          </button>
                          {d.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => void revokeDevice(d.deviceId)}
                              aria-label={`ڕاگرتنی ${d.deviceId}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-red-500/20 text-neutral-300 hover:text-red-400"
                            >
                              <ShieldOff className="w-3.5 h-3.5" />
                              ڕاگرتن
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
