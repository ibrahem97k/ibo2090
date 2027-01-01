import { Check, Copy, MessageCircle, Plus, ShieldOff, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import {
  activateDeviceDirectByAdmin,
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
import { getRemainingDays } from '../utils/iptvParser';

interface AdminCodesPanelProps {
  codes: ActivationCode[];
  devices: DeviceRecord[];
}

export function AdminCodesPanel({ codes, devices }: AdminCodesPanelProps) {
  const [plan, setPlan] = useState<PlanKey>('1m');
  const [targetDeviceId, setTargetDeviceId] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [directDeviceId, setDirectDeviceId] = useState('');
  const [directLabel, setDirectLabel] = useState('');
  const [directType, setDirectType] = useState<DeviceType>('tv');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const selectedPlanDef = SUBSCRIPTION_PLANS.find((p) => p.key === plan) || SUBSCRIPTION_PLANS[1];

  const handleCreateCode = async (e: FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const created = await createActivationCode(
        plan,
        selectedPlanDef.durationDays,
        targetDeviceId,
        customerNote
      );
      setStatusMsg(`کۆدی نوێ دروست کرا: ${created.code}`);
      setTargetDeviceId('');
      setCustomerNote('');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'هەڵە لە دروستکردنی کۆد');
    } finally {
      setBusy(false);
    }
  };

  const handleDirectActivate = async (e: FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    setStatusMsg(null);
    if (directDeviceId.trim().length < 4) {
      setErrMsg('تکایە کۆدی ئامێرەکە (بۆ نموونە IBO-XXXX-XXXX) بنووسە.');
      return;
    }
    setBusy(true);
    try {
      const rec = await activateDeviceDirectByAdmin(
        directDeviceId,
        plan,
        selectedPlanDef.durationDays,
        directLabel || 'کڕیار',
        directType
      );
      setStatusMsg(`ئامێری ${rec.deviceId} ڕاستەوخۆ چالاک کرا (${selectedPlanDef.labelKu})!`);
      setDirectDeviceId('');
      setDirectLabel('');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'هەڵە لە چالاککردنی ڕاستەوخۆ');
    } finally {
      setBusy(false);
    }
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(null), 1800);
    } catch {
      // Ignore
    }
  };

  const planLabel = (key: PlanKey) =>
    SUBSCRIPTION_PLANS.find((p) => p.key === key)?.labelKu || key;

  return (
    <div className="space-y-6">
      {errMsg && (
        <p role="alert" className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2.5">
          {errMsg}
        </p>
      )}
      {statusMsg && (
        <p role="status" className="text-xs text-[#F0B84D] bg-[#F0B84D]/10 border border-[#F0B84D]/20 rounded-xl px-4 py-2.5">
          {statusMsg}
        </p>
      )}

      {/* Dual Creation Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Generate Activation Code */}
        <form
          onSubmit={handleCreateCode}
          className="bg-[#111419] border border-white/10 rounded-2xl p-5 space-y-4"
        >
          <h3 className="text-base font-bold text-white">دروستکردنی کۆدی چالاککردن</h3>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {SUBSCRIPTION_PLANS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setPlan(p.key)}
                className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                  plan === p.key
                    ? 'bg-[#E5A93B] text-[#090B0E]'
                    : 'bg-[#090B0E] text-neutral-300 border border-white/10 hover:border-white/25'
                }`}
              >
                {p.labelKu}
              </button>
            ))}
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
          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[44px] rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] disabled:opacity-60 text-[#090B0E] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Plus className="w-4 h-4" />
            دروستکردنی کۆدی {selectedPlanDef.labelKu}
          </button>
        </form>

        {/* Direct Device Activation */}
        <form
          onSubmit={handleDirectActivate}
          className="bg-[#111419] border border-white/10 rounded-2xl p-5 space-y-4"
        >
          <h3 className="text-base font-bold text-white">چالاککردنی ڕاستەوخۆی ئامێر</h3>
          <p className="text-xs text-neutral-400">
            ئامێری کڕیار ڕاستەوخۆ چالاک بکە بەبێ ئەوەی پێویست بکات کۆد بنووسێتەوە.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              dir="ltr"
              value={directDeviceId}
              onChange={(e) => setDirectDeviceId(e.target.value.toUpperCase())}
              placeholder="IBO-XXXX-XXXX"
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
            className="w-full min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-60 text-white font-bold text-sm transition-colors"
          >
            تفعیلکردنی ڕاستەوخۆ ({selectedPlanDef.labelKu})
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
                    `کۆدی چالاککردنی IBO IPTV 4K (${planLabel(c.plan)}):\n${c.code}`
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
                            onClick={() => copyCode(c.code)}
                            aria-label={`کۆپیکردنی ${c.code}`}
                            className="p-2 rounded-lg bg-white/5 hover:bg-white/15 text-neutral-200"
                          >
                            {copiedCode === c.code ? (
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
                        <div className="flex justify-end">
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
