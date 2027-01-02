import { FolderPlus, KeyRound, Lock, LockOpen, RefreshCw, Trash2 } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';
import {
  deleteChannelsInCategory,
  ensureChannelGroupsExist,
  removeChannelGroup,
  saveChannelGroup,
  updateChannelGroupLock,
} from '../services/iptvStore';
import type { Channel, ChannelGroup } from '../types';
import { generateGroupSalt, hashGroupPassword, slugifyGroupId } from '../utils/groupLock';
import { formatCategoryLabel } from '../utils/iptvParser';

interface AdminGroupsPanelProps {
  channels: Channel[];
  groups: ChannelGroup[];
  packIds?: string[];
}

export function AdminGroupsPanel({ channels, groups, packIds = [] }: AdminGroupsPanelProps) {
  const [newName, setNewName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [lockPasswordInput, setLockPasswordInput] = useState('');
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  const channelCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const ch of channels) {
      const key = formatCategoryLabel(ch.category).trim().toLowerCase();
      map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [channels]);

  const unsyncedCategoryNames = useMemo(() => {
    const existing = new Set(groups.map((g) => g.name.trim().toLowerCase()));
    const missing = new Set<string>();
    for (const ch of channels) {
      const label = formatCategoryLabel(ch.category);
      if (label && label !== 'پەخشی ڕاستەوخۆ' && !existing.has(label.toLowerCase())) {
        missing.add(label);
      }
    }
    return Array.from(missing);
  }, [channels, groups]);

  const handleCreateGroup = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);
    const cleanName = newName.trim();
    if (!cleanName) {
      setErrorMsg('تکایە ناوی کۆمەڵە بنووسە.');
      return;
    }
    const duplicate = groups.find((g) => g.name.trim().toLowerCase() === cleanName.toLowerCase());
    if (duplicate) {
      setErrorMsg('ئەم کۆمەڵەیە پێشتر دروست کراوە.');
      return;
    }
    const pin = newPassword.trim();
    if (pin && pin.length < 3) {
      setErrorMsg('پاسۆرد دەبێت لانیکەم ٣ پیت یان ژمارە بێت.');
      return;
    }

    setBusy(true);
    try {
      const isLocked = pin.length >= 3;
      const salt = isLocked ? generateGroupSalt() : '';
      const hash = isLocked ? await hashGroupPassword(pin, salt) : '';
      const nextOrder = groups.length
        ? Math.max(...groups.map((g) => g.orderIndex)) + 1
        : 0;
      await saveChannelGroup({
        id: slugifyGroupId(cleanName),
        name: cleanName,
        isLocked,
        passwordSalt: salt,
        passwordHash: hash,
        orderIndex: nextOrder,
        isNew: true,
      });
      setNewName('');
      setNewPassword('');
      setFeedback(
        isLocked
          ? `کۆمەڵەی "${cleanName}" بە قوفڵی پاسۆردەوە دروست کرا.`
          : `کۆمەڵەی "${cleanName}" دروست کرا.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'هەڵە لە دروستکردنی کۆمەڵە.');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncFromChannels = async () => {
    if (unsyncedCategoryNames.length === 0) return;
    setFeedback(null);
    setErrorMsg(null);
    setBusy(true);
    try {
      const created = await ensureChannelGroupsExist(unsyncedCategoryNames, groups);
      setFeedback(`${created} کۆمەڵەی وڵات/کەنال خۆکار دروست کران.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'نەتوانرا کۆمەڵەکان هاوکات بکرێن.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveLock = async (group: ChannelGroup) => {
    setFeedback(null);
    setErrorMsg(null);
    const pin = lockPasswordInput.trim();
    if (pin.length < 3) {
      setErrorMsg('پاسۆرد دەبێت لانیکەم ٣ پیت یان ژمارە بێت.');
      return;
    }
    setBusy(true);
    try {
      const salt = generateGroupSalt();
      const hash = await hashGroupPassword(pin, salt);
      await updateChannelGroupLock(group, true, salt, hash);
      setEditingGroupId(null);
      setLockPasswordInput('');
      setFeedback(`پاسۆرد خرایە سەر کۆمەڵەی "${group.name}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'هەڵە لە دانانی پاسۆرد.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveLock = async (group: ChannelGroup) => {
    setFeedback(null);
    setErrorMsg(null);
    setBusy(true);
    try {
      await updateChannelGroupLock(group, false, '', '');
      setEditingGroupId(null);
      setLockPasswordInput('');
      setFeedback(`قوفڵی کۆمەڵەی "${group.name}" لابرا.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'هەڵە لە لابردنی قوفڵ.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteGroup = async (group: ChannelGroup) => {
    setFeedback(null);
    setErrorMsg(null);
    setBusy(true);
    try {
      const removedChannels = await deleteChannelsInCategory(group.name, channels, packIds);
      await removeChannelGroup(group.id);
      setConfirmDeleteKey(null);
      setFeedback(
        removedChannels > 0
          ? `کۆمەڵەی "${group.name}" و ${removedChannels.toLocaleString('en-US')} کەنال بە تەواوی سڕانەوە.`
          : `کۆمەڵەی "${group.name}" سڕایەوە.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'هەڵە لە سڕینەوەی کۆمەڵە.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteUnsyncedCategory = async (categoryName: string) => {
    setFeedback(null);
    setErrorMsg(null);
    setBusy(true);
    try {
      const removedChannels = await deleteChannelsInCategory(categoryName, channels, packIds);
      setConfirmDeleteKey(null);
      setFeedback(
        `کۆمەڵەی "${categoryName}" و ${removedChannels.toLocaleString('en-US')} کەنال بە تەواوی سڕانەوە.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'هەڵە لە سڕینەوەی کۆمەڵە.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Create Custom Group Form */}
      <form
        onSubmit={(e) => void handleCreateGroup(e)}
        className="bg-[#111419] border border-white/10 rounded-2xl p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <FolderPlus className="w-5 h-5 text-[#E5A93B]" />
              دروستکردنی کۆمەڵەی نوێ و قوفڵی پاسۆرد
            </h2>
            <p className="text-xs text-neutral-400">
              هەر کاتێک بە Xtream کەنال دەهێنیت، وڵاتەکان خۆکارانە کۆمەڵەیان بۆ دروست دەبێت. لێرە دەتوانیت کۆمەڵەی تایبەت دروست بکەیت یان پاسۆرد بخەیتە سەر هەر کۆمەڵەیەک.
            </p>
          </div>
          {unsyncedCategoryNames.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSyncFromChannels()}
              className="min-h-[42px] px-4 rounded-xl bg-[#171B22] hover:bg-[#222731] border border-[#E5A93B]/40 text-[#F0B84D] text-xs font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className="w-4 h-4" />
              هاوکاتکردنی کۆمەڵەکان ({unsyncedCategoryNames.length})
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="ناوی کۆمەڵە (بۆ نموونە: VIP یان تورکیا)"
            className="min-h-[44px] px-4 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
          />
          <input
            type="password"
            dir="ltr"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="پاسۆرد (ئیختیاری — لانیکەم ٣ پیت)"
            className="min-h-[44px] px-4 rounded-xl bg-[#090B0E] border border-white/10 text-sm font-mono text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] px-5 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] disabled:opacity-60 text-[#090B0E] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors"
          >
            <FolderPlus className="w-4 h-4" />
            دروستکردنی کۆمەڵە
          </button>
        </div>

        {errorMsg && (
          <p role="alert" className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2.5">
            {errorMsg}
          </p>
        )}
        {feedback && (
          <p role="status" className="text-xs text-[#F0B84D] bg-[#F0B84D]/10 border border-[#F0B84D]/20 rounded-xl px-4 py-2.5">
            {feedback}
          </p>
        )}
      </form>

      {/* Group List & Lock Controls */}
      <div className="bg-[#111419] border border-white/10 rounded-2xl overflow-hidden divide-y divide-white/6">
        <div className="px-5 py-3.5 flex items-center justify-between">
          <h3 className="text-sm font-bold text-white">کۆمەڵە پاشەکەوتکراوەکان ({groups.length})</h3>
          <span className="text-xs text-neutral-400">
            قوفڵکراو: {groups.filter((g) => g.isLocked).length}
          </span>
        </div>

        {groups.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-neutral-400">
            هێشتا هیچ کۆمەڵەیەک دروست نەکراوە. لە سەرەوە کۆمەڵە دروست بکە یان بە Xtream کەنال هاوردە بکە.
          </div>
        ) : (
          groups.map((grp) => {
            const count = channelCounts.get(grp.name.trim().toLowerCase()) || 0;
            const isEditing = editingGroupId === grp.id;
            return (
              <div key={grp.id} className="px-5 py-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        grp.isLocked
                          ? 'bg-[#E5A93B]/15 text-[#E5A93B]'
                          : 'bg-white/6 text-neutral-400'
                      }`}
                    >
                      {grp.isLocked ? <Lock className="w-4 h-4" /> : <LockOpen className="w-4 h-4" />}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white truncate">{grp.name}</div>
                      <div className="text-xs text-neutral-400">
                        {count} کەنال · {grp.isLocked ? 'قوفڵکراوە بە پاسۆرد' : 'کراوەیە بۆ هەمووان'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setEditingGroupId(isEditing ? null : grp.id);
                        setLockPasswordInput('');
                      }}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#171B22] hover:bg-[#222731] border border-white/12 text-neutral-200 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[#E5A93B]" />
                      {grp.isLocked ? 'گۆڕینی پاسۆرد' : 'دانانی پاسۆرد'}
                    </button>

                    {grp.isLocked && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRemoveLock(grp)}
                        className="min-h-[38px] px-3.5 rounded-xl bg-white/6 hover:bg-white/12 text-neutral-200 text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <LockOpen className="w-3.5 h-3.5" />
                        لابردنی قوفڵ
                      </button>
                    )}

                    {confirmDeleteKey === `grp:${grp.id}` ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleConfirmDeleteGroup(grp)}
                          className="min-h-[38px] px-3 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold whitespace-nowrap disabled:opacity-60"
                        >
                          {busy
                            ? 'دەسڕدرێتەوە...'
                            : count > 0
                              ? `سڕینەوە + ${count.toLocaleString('en-US')} کەنال`
                              : 'دڵنیایت؟ بیسڕەوە'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDeleteKey(null)}
                          className="min-h-[38px] px-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-neutral-200 text-xs font-semibold"
                        >
                          پاشگەزبوونەوە
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmDeleteKey(`grp:${grp.id}`)}
                        aria-label={`سڕینەوەی کۆمەڵەی ${grp.name}`}
                        className="min-w-[38px] min-h-[38px] rounded-xl bg-white/5 hover:bg-red-500/20 text-neutral-400 hover:text-red-400 flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {isEditing && (
                  <div className="flex flex-col sm:flex-row gap-2.5 pt-2 border-t border-white/6">
                    <input
                      type="password"
                      dir="ltr"
                      value={lockPasswordInput}
                      onChange={(e) => setLockPasswordInput(e.target.value)}
                      placeholder="پاسۆردی نوێ بنووسە (لانیکەم ٣ پیت/ژمارە)"
                      className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-[#090B0E] border border-[#E5A93B]/40 text-sm font-mono text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSaveLock(grp)}
                      className="min-h-[42px] px-5 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E] font-bold text-xs whitespace-nowrap"
                    >
                      پاشەکەوتکردنی پاسۆرد
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Unsynced categories present inside imported channels — deletable directly */}
      {unsyncedCategoryNames.length > 0 && (
        <div className="bg-[#111419] border border-white/10 rounded-2xl overflow-hidden divide-y divide-white/6">
          <div className="px-5 py-3.5 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white">
              کۆمەڵەکانی ناو کەنالە هاوردەکراوەکان ({unsyncedCategoryNames.length})
            </h3>
            <span className="text-[11px] text-neutral-400">
              دەتوانیت ڕاستەوخۆ هەر کۆمەڵەیەک لەگەڵ کەنالەکانی بسڕیتەوە
            </span>
          </div>
          {unsyncedCategoryNames.map((catName) => {
            const count = channelCounts.get(catName.trim().toLowerCase()) || 0;
            const delKey = `cat:${catName.trim().toLowerCase()}`;
            return (
              <div
                key={delKey}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">{catName}</div>
                  <div className="text-xs text-neutral-400">
                    {count.toLocaleString('en-US')} کەنال
                  </div>
                </div>
                {confirmDeleteKey === delKey ? (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleConfirmDeleteUnsyncedCategory(catName)}
                      className="min-h-[38px] px-3 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold whitespace-nowrap disabled:opacity-60"
                    >
                      {busy
                        ? 'دەسڕدرێتەوە...'
                        : `سڕینەوە + ${count.toLocaleString('en-US')} کەنال`}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmDeleteKey(null)}
                      className="min-h-[38px] px-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-neutral-200 text-xs font-semibold"
                    >
                      پاشگەزبوونەوە
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmDeleteKey(delKey)}
                    aria-label={`سڕینەوەی کۆمەڵەی ${catName}`}
                    className="min-h-[38px] px-3.5 rounded-xl bg-white/5 hover:bg-red-500/20 text-neutral-300 hover:text-red-400 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    سڕینەوە
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
