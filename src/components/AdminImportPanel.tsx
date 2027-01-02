import { Check, FileUp, FolderOpen, Link2, Search, Server, Tv, X } from 'lucide-react';
import { type ChangeEvent, type FormEvent, useRef, useState } from 'react';
import { ensureChannelGroupsExist, saveChannelPacks, saveImportSource } from '../services/iptvStore';
import type { ChannelGroup, ParsedChannelDraft } from '../types';
import {
  parseForeverChannelLines,
  parseM3U,
  parseXtreamLiveStreams,
} from '../utils/iptvParser';
import { ChannelLogo } from './ChannelLogo';

interface AdminImportPanelProps {
  nextChannelNumber: number;
  groups: ChannelGroup[];
  onImported: (count: number) => void;
}

interface XtreamCategory {
  category_id: string;
  category_name: string;
}

type ImportMode = 'xtream' | 'forever' | 'm3u_url' | 'm3u_file';

export function AdminImportPanel({
  nextChannelNumber,
  groups,
  onImported,
}: AdminImportPanelProps) {
  const [mode, setMode] = useState<ImportMode>('xtream');
  const [sourceName, setSourceName] = useState('');
  const [serverUrl, setServerUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [xtreamSearch, setXtreamSearch] = useState('');
  const [xtreamCategories, setXtreamCategories] = useState<XtreamCategory[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [catsBusy, setCatsBusy] = useState(false);

  const [foreverCode, setForeverCode] = useState('');
  const [foreverLines, setForeverLines] = useState('');
  const [m3uUrl, setM3uUrl] = useState('');
  const [m3uSearch, setM3uSearch] = useState('');

  const [preview, setPreview] = useState<ParsedChannelDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const cancelImportRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const PAGE_SIZE = 5000;
  const MAX_CHANNELS = 200000;

  const resetMessages = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setProgressText(null);
    setProgressPct(null);
  };

  const handleLoadXtreamCategories = async () => {
    resetMessages();
    if (!serverUrl.trim() || !username.trim() || !password.trim()) {
      setErrorMsg('تکایە سەرەتا Server URL و Username و Password بنووسە.');
      return;
    }
    setCatsBusy(true);
    try {
      const res = await fetch('/api/proxy/xtream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serverUrl: serverUrl.trim(),
          username: username.trim(),
          password: password.trim(),
          action: 'get_live_categories',
        }),
      });
      const json = (await res.json()) as { data?: XtreamCategory[]; error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'نەتوانرا بەشەکانی Xtream بهێنرێت');
      }
      const list = Array.isArray(json.data) ? json.data : [];
      if (list.length === 0) {
        throw new Error('هیچ بەشێک لەم سێرڤەرە نەدۆزرایەوە.');
      }
      setXtreamCategories(list);
      setSuccessMsg(`${list.length} بەش هێنران. ئێستا دەتوانیت بەشێک هەڵبژێریت و کەنالەکانی بهێنیت.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'هەڵە لە هێنانی بەشەکان');
    } finally {
      setCatsBusy(false);
    }
  };

  const handleXtreamFetch = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!serverUrl.trim() || !username.trim() || !password.trim()) {
      setErrorMsg('تکایە ناونیشانی سێرڤەر، ناوی بەکارهێنەر و وشەی نهێنی بنووسە.');
      return;
    }
    const chosenCat = xtreamCategories.find((c) => c.category_id === selectedCategoryId);
    cancelImportRef.current = false;
    setBusy(true);
    setProgressText('پەیوەندیکردن بە سێرڤەری Xtream...');
    setProgressPct(5);
    try {
      const collected: ParsedChannelDraft[] = [];
      let offset = 0;
      let totalCount = 0;
      let filteredCount = 0;
      let keepGoing = true;

      while (keepGoing && collected.length < MAX_CHANNELS && !cancelImportRef.current) {
        const res = await fetch('/api/proxy/xtream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            serverUrl: serverUrl.trim(),
            username: username.trim(),
            password: password.trim(),
            action: 'get_live_streams',
            categoryId: selectedCategoryId || undefined,
            categoryName: chosenCat?.category_name || undefined,
            search: xtreamSearch.trim() || undefined,
            limit: PAGE_SIZE,
            offset,
          }),
        });
        const json = (await res.json()) as {
          data?: unknown;
          totalCount?: number;
          filteredCount?: number;
          nextOffset?: number;
          truncated?: boolean;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(json.error || 'نەتوانرا پەیوەندی بە سێرڤەری Xtream بکرێت');
        }
        const batchData = Array.isArray(json.data) ? json.data : [];
        if (typeof json.totalCount === 'number') totalCount = json.totalCount;
        if (typeof json.filteredCount === 'number') filteredCount = json.filteredCount;

        if (batchData.length === 0) {
          break;
        }
        const parsedBatch = parseXtreamLiveStreams(
          batchData,
          serverUrl.trim(),
          username.trim(),
          password.trim(),
          PAGE_SIZE
        );
        for (let i = 0; i < parsedBatch.length; i++) {
          collected.push(parsedBatch[i]);
        }

        const expectedTotal = Math.min(MAX_CHANNELS, filteredCount || totalCount || collected.length);
        const pct = expectedTotal > 0 ? Math.min(99, Math.round((collected.length / expectedTotal) * 100)) : 50;
        setProgressPct(pct);
        setProgressText(
          `${collected.length.toLocaleString('en-US')} کەنال لە ${expectedTotal.toLocaleString('en-US')} خوێندرایەوە...`
        );

        const nextOff = typeof json.nextOffset === 'number' ? json.nextOffset : offset + batchData.length;
        if (!json.truncated || nextOff <= offset) {
          keepGoing = false;
        } else {
          offset = nextOff;
        }
      }

      if (collected.length === 0) {
        throw new Error(
          xtreamSearch.trim()
            ? 'هیچ کەنالێک بەم ناوە نەدۆزرایەوە.'
            : 'هیچ کەنالێک لەم هەژمارەی Xtream نەدۆزرایەوە.'
        );
      }

      setPreview(collected);
      const uniqueGroups = new Set(collected.map((p) => p.category)).size;
      const stoppedNote = cancelImportRef.current ? ' (لەسەر داوای خۆت ڕاگیرا)' : '';
      const totalInfo =
        totalCount > collected.length
          ? ` (لە کۆی ${totalCount.toLocaleString('en-US')} کەنال)`
          : '';
      setProgressPct(100);
      setProgressText(null);
      setSuccessMsg(
        `${collected.length.toLocaleString('en-US')} کەنال لە ${uniqueGroups} کۆمەڵەی وڵات/بەش خوێندرایەوە${totalInfo}${stoppedNote}. دوگمەی پاشەکەوتکردن دابگرە.`
      );
    } catch (err) {
      setProgressText(null);
      setProgressPct(null);
      setErrorMsg(err instanceof Error ? err.message : 'هەڵە لە پەیوەندیکردن بە Xtream');
    } finally {
      setBusy(false);
    }
  };

  const handleM3uUrlFetch = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!m3uUrl.trim()) {
      setErrorMsg('تکایە لینکی M3U بنووسە.');
      return;
    }
    cancelImportRef.current = false;
    setBusy(true);
    setProgressText('خوێندنەوەی لینکی M3U...');
    setProgressPct(5);
    try {
      const collected: ParsedChannelDraft[] = [];
      let offset = 0;
      let totalCount = 0;
      let filteredCount = 0;
      let keepGoing = true;

      while (keepGoing && collected.length < MAX_CHANNELS && !cancelImportRef.current) {
        const res = await fetch('/api/proxy/m3u', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: m3uUrl.trim(),
            search: m3uSearch.trim() || undefined,
            limit: PAGE_SIZE,
            offset,
          }),
        });
        const json = (await res.json()) as {
          content?: string;
          totalCount?: number;
          filteredCount?: number;
          nextOffset?: number;
          truncated?: boolean;
          error?: string;
        };
        if (!res.ok || !json.content) {
          throw new Error(json.error || 'نەتوانرا لینکی M3U بخوێندرێتەوە.');
        }
        if (typeof json.totalCount === 'number') totalCount = json.totalCount;
        if (typeof json.filteredCount === 'number') filteredCount = json.filteredCount;

        const parsedBatch = parseM3U(json.content, 'm3u', PAGE_SIZE);
        if (parsedBatch.length === 0) break;
        for (let i = 0; i < parsedBatch.length; i++) {
          collected.push(parsedBatch[i]);
        }

        const expectedTotal = Math.min(MAX_CHANNELS, filteredCount || totalCount || collected.length);
        const pct = expectedTotal > 0 ? Math.min(99, Math.round((collected.length / expectedTotal) * 100)) : 50;
        setProgressPct(pct);
        setProgressText(
          `${collected.length.toLocaleString('en-US')} کەنال لە ${expectedTotal.toLocaleString('en-US')} خوێندرایەوە...`
        );

        const nextOff = typeof json.nextOffset === 'number' ? json.nextOffset : offset + parsedBatch.length;
        if (!json.truncated || nextOff <= offset) {
          keepGoing = false;
        } else {
          offset = nextOff;
        }
      }

      if (collected.length === 0) {
        throw new Error('هیچ کەنالێکی دروست لەم لینکی M3U نەدۆزرایەوە.');
      }
      setPreview(collected);
      const uniqueGroups = new Set(collected.map((p) => p.category)).size;
      const stoppedNote = cancelImportRef.current ? ' (ڕاگیرا)' : '';
      const totalInfo =
        totalCount > collected.length
          ? ` (لە کۆی ${totalCount.toLocaleString('en-US')} کەنال)`
          : '';
      setProgressPct(100);
      setProgressText(null);
      setSuccessMsg(
        `${collected.length.toLocaleString('en-US')} کەنال لە ${uniqueGroups} کۆمەڵە خوێندرایەوە${totalInfo}${stoppedNote}.`
      );
    } catch (err) {
      setProgressText(null);
      setProgressPct(null);
      setErrorMsg(err instanceof Error ? err.message : 'هەڵە لە خوێندنەوەی لینکی M3U');
    } finally {
      setBusy(false);
    }
  };

  const handleM3uFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    resetMessages();
    const file = e.target.files?.[0];
    if (!file) return;
    setSourceName((prev) => prev || file.name.slice(0, 80));
    setBusy(true);
    setProgressText('خوێندنەوەی فایلی M3U...');
    try {
      const text = await file.text();
      const parsed = parseM3U(text, 'm3u', MAX_CHANNELS);
      if (parsed.length === 0) {
        setErrorMsg('هیچ کەنالێک لە ناو ئەم فایلە M3U نەدۆزرایەوە.');
        return;
      }
      setPreview(parsed);
      const uniqueGroups = new Set(parsed.map((p) => p.category)).size;
      setSuccessMsg(
        `${parsed.length.toLocaleString('en-US')} کەنال لە ${uniqueGroups} کۆمەڵە خوێندرایەوە. ئامادەیە بۆ پاشەکەوتکردن.`
      );
    } catch {
      setErrorMsg('نەتوانرا فایلەکە بخوێندرێتەوە.');
    } finally {
      setBusy(false);
      setProgressText(null);
    }
  };

  const handleForeverParse = (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!foreverCode.trim()) {
      setErrorMsg('تکایە کۆدی سێرڤەری Forever بنووسە.');
      return;
    }
    const trimmed = foreverLines.trim();
    if (!trimmed) {
      setErrorMsg('بۆ زیادکردنی کەنالەکان، لیستی M3U یان دێڕەکانی "ناو|لینک|لۆگۆ|جۆر" دابنێ.');
      return;
    }
    const parsed = trimmed.includes('#EXTM3U') || trimmed.includes('#EXTINF')
      ? parseM3U(trimmed, 'forever', MAX_CHANNELS)
      : parseForeverChannelLines(trimmed, foreverCode.trim());

    if (parsed.length === 0) {
      setErrorMsg('فۆرماتی کەنالەکان دروست نییە. نموونە: Kurdistan TV|https://stream.m3u8|https://logo.png|کوردستان');
      return;
    }
    setPreview(parsed);
    setSuccessMsg(`${parsed.length.toLocaleString('en-US')} کەنالی Forever ئامادەن بۆ زیادکردن.`);
  };

  const handleCommitImport = async () => {
    if (preview.length === 0) return;
    resetMessages();
    setBusy(true);
    setProgressPct(0);
    setProgressText('ئامادەکردنی پاکێتەکان بۆ پاشەکەوتکردن...');
    try {
      const { savedChannels, packCount } = await saveChannelPacks(
        preview,
        nextChannelNumber,
        (donePacks, totalPacks, savedSoFar) => {
          const pct = Math.min(95, Math.round((donePacks / Math.max(1, totalPacks)) * 95));
          setProgressPct(pct);
          setProgressText(
            `پاشەکەوتکردنی پاکێتی ${donePacks} لە ${totalPacks} (${savedSoFar.toLocaleString('en-US')} کەنال)...`
          );
        }
      );
      setProgressText('دروستکردنی کۆمەڵەی وڵاتەکان...');
      setProgressPct(97);
      const createdGroupsCount = await ensureChannelGroupsExist(
        preview.map((p) => p.category),
        groups
      );
      await saveImportSource({
        name:
          sourceName.trim() ||
          (mode === 'xtream'
            ? 'Xtream Server'
            : mode === 'forever'
              ? `Forever ${foreverCode.trim().slice(0, 12)}`
              : mode === 'm3u_url'
                ? 'M3U URL'
                : 'M3U File'),
        type: mode,
        serverUrl: mode === 'xtream' ? serverUrl.trim() : mode === 'm3u_url' ? m3uUrl.trim() : '',
        username: mode === 'xtream' ? username.trim() : '',
        password: mode === 'xtream' ? password.trim() : '',
        foreverCode: mode === 'forever' ? foreverCode.trim() : '',
        importedCount: Math.min(250000, savedChannels),
      });
      setPreview([]);
      setProgressText(null);
      setProgressPct(null);
      const grpNote =
        createdGroupsCount > 0 ? ` و ${createdGroupsCount} کۆمەڵەی نوێ خۆکار دروست کران` : '';
      setSuccessMsg(
        `${savedChannels.toLocaleString('en-US')} کەنال لە ${packCount} پاکێتی خێرادا${grpNote} بە سەرکەوتوویی پاشەکەوت کران!`
      );
      onImported(savedChannels);
    } catch (err) {
      setProgressText(null);
      setProgressPct(null);
      setErrorMsg(err instanceof Error ? err.message : 'هەڵە لە پاشەکەوتکردنی کەنالەکان.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Method Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {[
          { key: 'xtream' as const, label: 'Xtream Codes', icon: Server },
          { key: 'forever' as const, label: 'Forever Server', icon: Tv },
          { key: 'm3u_url' as const, label: 'لینکی M3U', icon: Link2 },
          { key: 'm3u_file' as const, label: 'فایلی M3U', icon: FileUp },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = mode === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setMode(tab.key);
                setPreview([]);
                resetMessages();
              }}
              className={`min-h-[48px] px-4 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                active
                  ? 'bg-[#E5A93B] border-[#E5A93B] text-[#090B0E]'
                  : 'bg-[#111419] border-white/10 text-neutral-300 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Form Panel */}
      <div className="bg-[#111419] border border-white/10 rounded-2xl p-6 space-y-5">
        <div className="space-y-1.5">
          <label className="text-xs text-neutral-300 font-medium">ناوی سەرچاوە (بۆ خۆت)</label>
          <input
            type="text"
            value={sourceName}
            onChange={(e) => setSourceName(e.target.value)}
            placeholder="بۆ نموونە: سێرڤەری سەرەکی 4K"
            className="w-full min-h-[44px] px-4 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
          />
        </div>

        {mode === 'xtream' && (
          <form onSubmit={handleXtreamFetch} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              <div className="space-y-1.5">
                <label className="text-xs text-neutral-300">Server URL</label>
                <input
                  type="url"
                  dir="ltr"
                  value={serverUrl}
                  onChange={(e) => {
                    setServerUrl(e.target.value);
                    setXtreamCategories([]);
                    setSelectedCategoryId('');
                  }}
                  placeholder="http://server.example.com:8080"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white font-mono placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-neutral-300">Username</label>
                <input
                  type="text"
                  dir="ltr"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setXtreamCategories([]);
                    setSelectedCategoryId('');
                  }}
                  placeholder="username"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white font-mono placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-neutral-300">Password</label>
                <input
                  type="password"
                  dir="ltr"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setXtreamCategories([]);
                    setSelectedCategoryId('');
                  }}
                  placeholder="••••••••"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white font-mono placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
                />
              </div>
            </div>

            {/* Optional Category Filter & Search for huge Xtream servers */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-1">
              <div className="space-y-1.5">
                <label className="text-xs text-neutral-300">بەش (ئیختیاری — زۆر خێرا بۆ سێرڤەری گەورە)</label>
                <div className="flex gap-2">
                  <select
                    value={selectedCategoryId}
                    onChange={(e) => setSelectedCategoryId(e.target.value)}
                    disabled={xtreamCategories.length === 0}
                    className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-[#090B0E] border border-white/10 text-xs sm:text-sm text-white disabled:opacity-50 focus:border-[#E5A93B] focus:outline-none"
                  >
                    <option value="">هەموو بەشەکان (تا ٢٠٠,٠٠٠ کەنال)</option>
                    {xtreamCategories.map((cat) => (
                      <option key={cat.category_id} value={cat.category_id}>
                        {cat.category_name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={catsBusy || busy}
                    onClick={() => void handleLoadXtreamCategories()}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[#171B22] hover:bg-[#222731] border border-white/12 text-neutral-100 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
                  >
                    <FolderOpen className="w-4 h-4 text-[#E5A93B]" />
                    {catsBusy ? '...' : 'هێنانی بەشەکان'}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs text-neutral-300">گەڕان بە ناوی کەنال (ئیختیاری)</label>
                <div className="relative">
                  <Search className="w-4 h-4 text-neutral-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={xtreamSearch}
                    onChange={(e) => setXtreamSearch(e.target.value)}
                    placeholder="بۆ نموونە: KURD یان NRT یان BEIN"
                    className="w-full min-h-[44px] pr-10 pl-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                disabled={busy || catsBusy}
                className="w-full sm:w-auto min-h-[46px] px-6 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] disabled:opacity-60 text-[#090B0E] font-bold text-sm transition-colors"
              >
                {busy
                  ? 'هێنانی هەموو کەنالەکان...'
                  : 'هێنانی هەموو کەنالەکان (بۆ ١٠٠,٠٠٠+)'}
              </button>
              {busy && (
                <button
                  type="button"
                  onClick={() => {
                    cancelImportRef.current = true;
                  }}
                  className="min-h-[46px] px-4 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-red-300 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <X className="w-4 h-4" />
                  ڕاگرتن
                </button>
              )}
            </div>
          </form>
        )}

        {mode === 'forever' && (
          <form onSubmit={handleForeverParse} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs text-neutral-300">کۆد یان زنجیرەی سێرڤەری Forever</label>
              <input
                type="text"
                dir="ltr"
                value={foreverCode}
                onChange={(e) => setForeverCode(e.target.value)}
                placeholder="بۆ نموونە: FRV-8840-2210 یان http://forever-host"
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white font-mono placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-neutral-300">
                لیستی کەنالەکان (دەتوانیت ناوەرۆکی M3U یان دێڕی ناو|لینک|لۆگۆ|جۆر دابنێیت)
              </label>
              <textarea
                rows={5}
                dir="ltr"
                value={foreverLines}
                onChange={(e) => setForeverLines(e.target.value)}
                placeholder={`Kurdistan 4K|https://stream.example.com/k.m3u8|https://logo.png|کوردستان\nSport HD|https://stream.example.com/s.m3u8||وەرزش`}
                className="w-full p-3.5 rounded-xl bg-[#090B0E] border border-white/10 text-xs text-white font-mono placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="min-h-[44px] px-6 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] text-[#090B0E] font-bold text-sm transition-colors"
            >
              ئامادەکردنی کەنالەکانی Forever
            </button>
          </form>
        )}

        {mode === 'm3u_url' && (
          <form onSubmit={handleM3uUrlFetch} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs text-neutral-300">لینکی فایلی M3U یان M3U8</label>
              <input
                type="url"
                dir="ltr"
                value={m3uUrl}
                onChange={(e) => setM3uUrl(e.target.value)}
                placeholder="https://example.com/playlist.m3u"
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white font-mono placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-neutral-300">گەڕان لە ناو لینکەکە (ئیختیاری)</label>
              <input
                type="text"
                value={m3uSearch}
                onChange={(e) => setM3uSearch(e.target.value)}
                placeholder="بۆ نموونە: KURD یان SPORT"
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white placeholder:text-neutral-600 focus:border-[#E5A93B] focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                disabled={busy}
                className="min-h-[44px] px-6 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] disabled:opacity-60 text-[#090B0E] font-bold text-sm transition-colors"
              >
                {busy ? 'خوێندنەوەی لینک...' : 'هێنانی هەموو کەنالەکانی M3U'}
              </button>
              {busy && (
                <button
                  type="button"
                  onClick={() => {
                    cancelImportRef.current = true;
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-red-300 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <X className="w-4 h-4" />
                  ڕاگرتن
                </button>
              )}
            </div>
          </form>
        )}

        {mode === 'm3u_file' && (
          <div className="space-y-3">
            <label className="flex flex-col items-center justify-center min-h-[140px] rounded-2xl border border-dashed border-white/20 hover:border-[#E5A93B] bg-[#090B0E] cursor-pointer p-6 text-center transition-colors">
              <FileUp className="w-8 h-8 text-[#E5A93B] mb-2" />
              <span className="text-sm font-semibold text-white">
                فایلی M3U / M3U8 لێرە هەڵبژێرە
              </span>
              <span className="text-xs text-neutral-400 mt-1">
                پشتیوانی لە لۆگۆ، جۆر و ناوی کەنالەکان دەکات
              </span>
              <input
                type="file"
                accept=".m3u,.m3u8,.txt"
                onChange={handleM3uFileUpload}
                className="sr-only"
              />
            </label>
          </div>
        )}

        {progressText && (
          <div className="space-y-2 rounded-xl bg-[#090B0E] border border-[#E5A93B]/30 px-4 py-3">
            <div className="flex items-center justify-between gap-2 text-xs text-[#F0B84D] font-semibold">
              <span>{progressText}</span>
              {progressPct !== null && (
                <span className="font-mono tabular-nums">{progressPct}%</span>
              )}
            </div>
            {progressPct !== null && (
              <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-[#E5A93B] transition-all duration-300"
                  style={{ width: `${Math.max(4, Math.min(100, progressPct))}%` }}
                />
              </div>
            )}
          </div>
        )}
        {errorMsg && (
          <p role="alert" className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2.5 leading-relaxed">
            {errorMsg}
          </p>
        )}
        {successMsg && (
          <p role="status" className="text-xs text-[#F0B84D] bg-[#F0B84D]/10 border border-[#F0B84D]/20 rounded-xl px-4 py-2.5 leading-relaxed">
            {successMsg}
          </p>
        )}
      </div>

      {/* Preview & Commit */}
      {preview.length > 0 && (
        <div className="bg-[#111419] border border-[#E5A93B]/40 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-sm font-bold text-white">
              پێشبینینی کەنالەکان ({preview.length.toLocaleString('en-US')} دانە ·{' '}
              {new Set(preview.map((p) => p.category)).size} کۆمەڵە — خۆکار دروست دەبن)
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleCommitImport}
              className="min-h-[42px] px-5 rounded-xl bg-[#E5A93B] hover:bg-[#F0B84D] disabled:opacity-60 text-[#090B0E] font-bold text-xs inline-flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <Check className="w-4 h-4" />
              {busy ? 'پاشەکەوت دەکرێت...' : 'پاشەکەوتکردن و بڵاوکردنەوە بۆ هەموو ئامێرەکان'}
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-white/6">
            {preview.slice(0, 50).map((item, idx) => (
              <div key={`${item.streamUrl}-${idx}`} className="px-4 py-2.5 flex items-center gap-3">
                <ChannelLogo
                  title={item.title}
                  logoUrl={item.logoUrl}
                  category={item.category}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-white truncate">{item.title}</div>
                  <div className="text-xs text-neutral-400 truncate">
                    {item.category} · <span className="font-mono">{item.quality}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
