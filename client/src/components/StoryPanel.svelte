<script>
  import { fly } from 'svelte/transition';
  import { marked } from 'marked';
  import DOMPurify from 'dompurify';
  import { app, dispatchAction, callAiDm, showToast } from '@/lib/game.svelte.js';

  let { onGoCombat } = $props();
  marked.setOptions({ breaks: true, gfm: true });

  let scrollBox = $state(null);
  let draftText = $state('');
  let expandEditor = $state(false);
  let showClues = $state(false);
  let readClues = $state((() => { try { return JSON.parse(localStorage.getItem('trail_read_clues') || '[]'); } catch { return []; } })());
  let lastClueCount = 0;
  let myPrivateClues = $derived(app.state.players.find(p => p.id === app.activePlayerId)?.privateClues || []);
  let unreadClues = $derived(myPrivateClues.filter(cl => !readClues.includes(`${app.activePlayerId}:${cl}`)));
  function markAllCluesRead() {
    const next = [...new Set([...readClues, ...myPrivateClues.map(cl => `${app.activePlayerId}:${cl}`)])].slice(-200);
    readClues = next;
    try { localStorage.setItem('trail_read_clues', JSON.stringify(next)); } catch {}
    showClues = false;
  }
  $effect(() => {
    const cnt = myPrivateClues.length;
    if (cnt > lastClueCount && lastClueCount > 0) showToast(`🕵️ 收到新的私密线索（未读 ${unreadClues.length} 条）`);
    lastClueCount = cnt;
  });
  let quickSendSug = $state(false);
  let showSuggestions = $state(true);
  async function triggerSuggestion(sug) {
    if (app.dmBusy) return;
    const ok = await dispatchAction('stage_action', { playerId: app.activePlayerId, text: sug });
    if (ok && quickSendSug && app.isHost) await dispatchAction('commit_staged');
  }
  let showExport = $state(false);
  function buildMarkdownLog() {
    const title = app.state.world?.title || '星穹旅途';
    const lines = [`# ${title} — 冒险战报与日志`, '', `- 规则池：${app.state.rulesetId || ''}`, `- 启用 Mod：${(app.state.mods || []).join(', ') || '无'}`, `- 当前位置：${app.state.location || ''}`, ''];
    for (const m of (app.state.storyLog || [])) {
      lines.push(`### [${m.time || ''}] ${m.sender} (${m.type})`, '', String(m.text || ''), '');
    }
    return lines.join('\n');
  }
  function triggerDownload(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  async function copyMdLog() {
    try { await navigator.clipboard.writeText(buildMarkdownLog()); showToast('✅ 已复制 Markdown 日志到剪贴板'); }
    catch { showToast('复制失败，请改用下载 .md'); }
    showExport = false;
  }
  function downloadMdLog() {
    triggerDownload(`trail-trpg-log-${Date.now()}.md`, buildMarkdownLog(), 'text/markdown;charset=utf-8');
    showToast('📥 已下载 Markdown 日志');
    showExport = false;
  }
  function downloadDiagJson() {
    const safe = { exportedAt: new Date().toISOString(), world: app.state.world?.title, rulesetId: app.state.rulesetId, mods: app.state.mods, location: app.state.location, weather: app.state.weather, resources: app.state.resources, players: app.state.players, combat: app.state.combat, storyLogCount: (app.state.storyLog || []).length, recentStory: (app.state.storyLog || []).slice(-60) };
    triggerDownload(`trail-trpg-diag-${Date.now()}.json`, JSON.stringify(safe, null, 2), 'application/json;charset=utf-8');
    showToast('📥 已导出脱敏诊断 JSON');
    showExport = false;
  }
  const SCROLL_KEY = 'trail_story_scroll_top';
  let visibleLimit = $state(50);
  let nearBottom = $state(true);
  let scrollRestored = false;
  let prevLastId = '';
  let prevLastLen = 0;
  let localSceneLoot = $derived((app.state.sceneLoot || []).filter(lt => !lt.nodeId || lt.nodeId === app.state.location));

  function onScroll() {
    if (!scrollBox) return;
    nearBottom = scrollBox.scrollHeight - scrollBox.scrollTop - scrollBox.clientHeight < 120;
    try { sessionStorage.setItem(SCROLL_KEY, String(Math.round(scrollBox.scrollTop))); } catch {}
  }

  let currentPlayerName = $derived(app.state.players.find(p => p.id === app.activePlayerId)?.name || '冒险者');
  let stagedCount = $derived(Object.keys(app.state.stagedActions || {}).length);
  let hiddenCount = $derived(Math.max(0, app.state.storyLog.length - visibleLimit));
  let visibleMessages = $derived(app.state.storyLog.slice(-visibleLimit));

  const mdCache = new Map();
  function renderSafeMd(text) {
    const key = String(text || '');
    if (mdCache.has(key)) return mdCache.get(key);
    const html = DOMPurify.sanitize(marked.parse(key));
    if (mdCache.size > 300) mdCache.clear();
    mdCache.set(key, html);
    return html;
  }
  function msgClass(type) {
    if (type === 'dm') return 'bg-slate-900/95 border-indigo-500/30 text-slate-100';
    if (type === 'player') return 'bg-indigo-950/40 border-indigo-500/40 text-indigo-100';
    if (type === 'dice') return 'bg-amber-950/30 border-amber-500/30 text-amber-100';
    if (type === 'combat') return 'bg-rose-950/30 border-rose-500/30 text-rose-100';
    return 'bg-slate-900/50 border-slate-800 text-slate-300';
  }
  async function handleStage() {
    if (!draftText.trim()) return;
    const txt = draftText;
    const ok = await dispatchAction('stage_action', { playerId: app.activePlayerId, text: txt });
    if (ok && draftText === txt) draftText = '';
  }
  async function handleWithdrawStage(playerId) {
    const prevText = app.state.stagedActions?.[playerId]?.text || '';
    if (!draftText.trim() && prevText) draftText = prevText;
    await dispatchAction('withdraw_stage', { playerId });
  }

  $effect(() => {
    const log = app.state.storyLog || [];
    const lastMsg = log[log.length - 1];
    const lastId = lastMsg?.id || '';
    const lastLen = String(lastMsg?.text || '').length;
    if (!scrollBox) return;
    if (!scrollRestored && log.length > 0) {
      scrollRestored = true;
      prevLastId = lastId;
      prevLastLen = lastLen;
      queueMicrotask(() => {
        if (!scrollBox) return;
        let saved = null;
        try {
          const raw = sessionStorage.getItem(SCROLL_KEY);
          if (raw !== null && raw !== '') saved = Number(raw);
        } catch {}
        if (saved !== null && Number.isFinite(saved) && saved >= 0) {
          scrollBox.scrollTop = saved;
          nearBottom = scrollBox.scrollHeight - scrollBox.scrollTop - scrollBox.clientHeight < 120;
        } else {
          scrollBox.scrollTop = scrollBox.scrollHeight;
          nearBottom = true;
        }
      });
      return;
    }
    const isNewOrStreaming = lastId !== prevLastId || (String(lastId).startsWith('stream_') && lastLen !== prevLastLen);
    prevLastId = lastId;
    prevLastLen = lastLen;
    if (isNewOrStreaming && nearBottom) {
      queueMicrotask(() => { if (scrollBox) scrollBox.scrollTop = scrollBox.scrollHeight; });
    }
  });
</script>

<div class="flex flex-col h-full w-full min-h-0 min-w-0">
  <div class="flex items-center justify-between px-3 py-1.5 border-b border-slate-800/80 bg-slate-900/60 text-[11px] text-slate-400 shrink-0">
    <span>📖 叙事与战报 ({app.state.storyLog.length} 条)</span>
    <div class="flex items-center gap-1.5">
      {#if myPrivateClues.length && !unreadClues.length}
        <button type="button" onclick={() => (showClues = !showClues)} class="px-2 py-0.5 rounded bg-violet-950/60 hover:bg-violet-900/60 text-violet-300 border border-violet-500/30">🕵️ 线索({myPrivateClues.length})</button>
      {/if}
    <div class="relative">
      <button type="button" onclick={() => (showExport = !showExport)} class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700">📤 导出</button>
      {#if showExport}
        <div class="absolute right-0 mt-1 w-40 rounded-lg bg-slate-900 border border-slate-700 shadow-xl py-1 z-30 flex flex-col text-xs">
          <button type="button" onclick={copyMdLog} class="text-left px-3 py-1.5 hover:bg-slate-800 text-slate-200">📋 复制 Markdown</button>
          <button type="button" onclick={downloadMdLog} class="text-left px-3 py-1.5 hover:bg-slate-800 text-slate-200">📥 下载 .md 日志</button>
          <button type="button" onclick={downloadDiagJson} class="text-left px-3 py-1.5 hover:bg-slate-800 text-indigo-300">🩺 导出脱敏诊断 JSON</button>
        </div>
      {/if}
    </div>
    </div>
  </div>
  <div class="relative flex-1 min-h-0 flex flex-col">
  <div bind:this={scrollBox} onscroll={onScroll} class="flex-1 overflow-y-auto px-3 py-3 space-y-2.5 min-h-0">
    {#if hiddenCount > 0}
      <div class="text-center pb-1">
        <button onclick={() => (visibleLimit += 40)} class="text-xs px-3 py-1 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700">⬆️ 加载更早的 {Math.min(40, hiddenCount)} 条</button>
      </div>
    {/if}

    {#each visibleMessages as msg (msg.id)}
      <div transition:fly={{ y: 8, duration: 160 }} class="rounded-xl px-3.5 py-2.5 border text-sm {msgClass(msg.type)}">
        <div class="flex items-center justify-between text-[11px] mb-1 opacity-75"><span class="font-semibold">{msg.sender}</span><span class="font-mono">{msg.time}</span></div>
        <div class="md-prose">{@html renderSafeMd(msg.text)}</div>
      </div>
    {/each}

    {#if app.dmBusy}
      <div class="flex items-center gap-2 text-xs text-indigo-300 px-3 py-2 rounded-xl bg-indigo-950/40 border border-indigo-500/30 animate-pulse"><span>✨ {app.dmBusyBy || 'AI DM 正在书写叙事与落账…'}</span></div>
    {/if}
  </div>

  {#if !nearBottom}
    <button
      type="button"
      title="回到底部最新消息"
      aria-label="回到底部最新消息"
      onclick={() => { if (scrollBox) scrollBox.scrollTop = scrollBox.scrollHeight; nearBottom = true; }}
      class="absolute right-3 bottom-3 z-20 h-9 w-9 rounded-full bg-indigo-600/90 hover:bg-indigo-500 text-white shadow-lg border border-indigo-400/50 flex items-center justify-center text-sm font-bold backdrop-blur-sm transition active:scale-95"
    >↓</button>
  {/if}
  </div>

  {#if app.isHost && app.state.lastFailedDmPrompt && !app.dmBusy}
    <div class="px-3 py-2 border-t border-rose-500/40 bg-rose-950/40 text-xs text-rose-100 flex items-center justify-between gap-2">
      <span class="truncate">⚠️ 上次 AI DM 请求失败，修复配置后可直接重试</span>
      <div class="flex items-center gap-1.5 shrink-0">
        <button type="button" onclick={() => callAiDm(app.state.lastFailedDmPrompt)} class="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold">🔄 重试上次 DM 请求</button>
        <button type="button" onclick={() => dispatchAction('set_last_failed_dm', { prompt: '' })} class="px-1.5 py-1 text-rose-300 hover:text-white">✕</button>
      </div>
    </div>
  {/if}

  {#if myPrivateClues.length && (unreadClues.length > 0 || showClues)}
    <div class="px-3 py-1.5 border-t border-violet-500/40 bg-violet-950/35 text-xs text-violet-200 space-y-1">
      <div class="flex items-center justify-between gap-2">
        <button type="button" onclick={() => (showClues = !showClues)} class="font-bold text-left hover:text-white">
          🕵️ 仅【{currentPlayerName}】可见的私密线索 {unreadClues.length ? `(${unreadClues.length} 条未读)` : `(共 ${myPrivateClues.length} 条 · 全已读)`} {showClues ? '▾' : '▸ 查看'}
        </button>
        {#if unreadClues.length}
          <button type="button" onclick={markAllCluesRead} class="px-2 py-0.5 rounded bg-violet-600/40 hover:bg-violet-600/60 text-[11px] text-white shrink-0">✓ 标为已读</button>
        {:else}
          <button type="button" onclick={() => (showClues = false)} class="text-[11px] text-violet-300 hover:text-white shrink-0">收起</button>
        {/if}
      </div>
      {#if showClues}
        <div class="max-h-32 overflow-y-auto space-y-1 pt-1 text-[11px] text-violet-100 border-t border-violet-500/20">
          {#each myPrivateClues as cl, idx}
            <div class="flex items-start justify-between gap-2 {readClues.includes(`${app.activePlayerId}:${cl}`) ? 'opacity-60' : 'font-medium text-white'}">
              <span>• {cl}</span>
              <button type="button" title="删除此线索" onclick={() => dispatchAction('remove_private_clue', { playerId: app.activePlayerId, index: idx })} class="text-violet-400/70 hover:text-rose-400 shrink-0">✕</button>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/if}

  {#if localSceneLoot.length}
    <div class="px-3 py-1.5 border-t border-amber-500/35 bg-amber-950/25 text-xs space-y-1">
      <div class="flex items-center justify-between gap-2 text-[11px] text-amber-300 font-semibold">
        <span>🎁 当前环境掉落物 ({localSceneLoot.length})</span>
        <span class="text-[10px] text-amber-200/70">点击由【{currentPlayerName}】拾取</span>
      </div>
      <div class="flex flex-wrap gap-1.5">
        {#each localSceneLoot as lt (lt.id)}
          <button type="button" onclick={() => dispatchAction('pickup_loot', { lootId: lt.id, playerId: app.activePlayerId })} title={lt.note || '点击拾取到背包'} class="px-2 py-0.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/40 text-[11px] text-amber-100 transition">
            🎒 {lt.name}{#if lt.slots} <span class="opacity-75">({lt.slots}格)</span>{/if}
          </button>
        {/each}
      </div>
    </div>
  {/if}

  {#if app.state.pendingEvents?.length}
    <div class="px-3 py-1.5 border-t border-violet-500/30 bg-violet-950/30 text-[11px] text-violet-200 truncate">🔔 已收集 {app.state.pendingEvents.length} 条待处理事件（下次发给 DM 时统筹结算）</div>
  {/if}

  {#if !app.state.combat.active && app.state.suggestions?.length}
    <div class="px-2.5 sm:px-3 py-1.5 space-y-1 border-t border-slate-800/80 bg-slate-900/50">
      <div class="flex items-center justify-between gap-2 text-[11px] text-slate-400">
        <button onclick={() => (showSuggestions = !showSuggestions)} class="hover:text-slate-200 font-medium">
          ⚡ 快捷行动 ({app.state.suggestions.length}) {showSuggestions ? '▾' : '▸'}
        </button>
        {#if app.isHost && showSuggestions}
          <label class="flex items-center gap-1 cursor-pointer text-indigo-300 shrink-0">
            <input type="checkbox" bind:checked={quickSendSug} class="accent-indigo-500" />
            <span>直发 DM</span>
          </label>
        {/if}
      </div>
      {#if showSuggestions}
        <div class="flex sm:flex-wrap gap-1.5 overflow-x-auto sm:overflow-visible pb-0.5">
          {#each app.state.suggestions as sug}
            <div class="inline-flex items-center rounded-full bg-slate-800/90 border border-slate-700 overflow-hidden shrink-0 max-w-[82vw] sm:max-w-full">
              <button onclick={() => triggerSuggestion(sug)} disabled={app.dmBusy} class="text-xs px-2.5 py-1 hover:bg-indigo-600/40 text-slate-100 truncate">{sug}</button>
              <button onclick={() => (draftText = sug)} disabled={app.dmBusy} title="填入输入框微调" class="px-1.5 py-1 text-[11px] text-slate-400 hover:text-white border-l border-slate-700 shrink-0">✏️</button>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/if}

  {#if !app.state.combat.active}
    <div class="px-3 py-2 border-t border-slate-800 bg-slate-900/90 space-y-2">
      <div class="flex flex-wrap items-center gap-1.5 text-xs">
        {#each app.state.players as p (p.id)}
          <div class="flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] {app.state.stagedActions?.[p.id] ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200' : 'bg-slate-950 border-slate-800 text-slate-400'}">
            <span>{p.avatar} {p.name}:</span>
            <span class="max-w-[140px] truncate font-medium">{app.state.stagedActions?.[p.id]?.text || '思考中…'}</span>
            {#if app.state.stagedActions?.[p.id] && p.id === app.activePlayerId}<button onclick={() => handleWithdrawStage(p.id)} title="撤回暂存（输入框为空时自动回填）" class="text-rose-400 hover:text-rose-300">✕</button>{/if}
          </div>
        {/each}
      </div>

      <div class="flex gap-1.5 sm:gap-2 items-end">
        <textarea bind:value={draftText} rows="1" disabled={app.dmBusy} onkeydown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); handleStage(); } }} placeholder={`以【${currentPlayerName}】行动（Enter 暂存，未提交默认观望）…`} class="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 resize-none disabled:opacity-50"></textarea>
        <button type="button" onclick={() => (expandEditor = true)} disabled={app.dmBusy} title="全屏展开编辑框" aria-label="全屏展开编辑框" class="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 shrink-0 disabled:opacity-40">⤢</button>
        <button onclick={handleStage} disabled={app.dmBusy || !draftText.trim()} class="px-3 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 disabled:opacity-40 text-xs font-medium text-white shrink-0">📝 暂存</button>
      </div>

      <div class="flex items-center justify-between gap-2">
        <span class="text-[11px] text-slate-400">已暂存 {stagedCount}/{app.state.players.length}（其余默认观望）</span>
        <button onclick={() => dispatchAction('commit_staged')} disabled={!app.isHost || app.dmBusy || stagedCount === 0} class="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-xs font-bold text-white">🚀 汇总发给 DM</button>
      </div>
    </div>
  {:else}
    <div class="px-3 py-2.5 border-t border-amber-500/30 bg-amber-950/30 text-xs text-amber-200 flex items-center justify-between">
      <span>⚔️ 战斗中已锁定自由叙事。</span>
      <button onclick={onGoCombat} class="px-3 py-1 rounded-lg bg-amber-600 text-white font-medium">前往战场</button>
    </div>
  {/if}
</div>

{#if expandEditor}
  <div class="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-sm p-3 sm:p-6 flex flex-col gap-3" role="dialog" aria-modal="true" aria-label="全屏行动编辑框">
    <div class="flex items-center justify-between gap-2">
      <div class="text-sm font-bold text-indigo-200">✍️ 全屏行动编辑 · 【{currentPlayerName}】</div>
      <button type="button" onclick={() => (expandEditor = false)} class="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200">收起 ⤡</button>
    </div>
    <textarea bind:value={draftText} placeholder={`详细描写【${currentPlayerName}】的行动、对话或策略…`} class="flex-1 w-full bg-slate-900 border border-slate-700 rounded-2xl p-4 text-sm sm:text-base text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 resize-none leading-relaxed"></textarea>
    <div class="flex items-center justify-between gap-2 text-xs">
      <span class="text-slate-400">字数：{draftText.length}</span>
      <div class="flex gap-2">
        <button type="button" onclick={() => (expandEditor = false)} class="px-4 py-2 rounded-xl bg-slate-800 text-slate-200">返回聊天</button>
        <button type="button" onclick={async () => { await handleStage(); expandEditor = false; }} disabled={app.dmBusy || !draftText.trim()} class="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold">📝 暂存行动并返回</button>
      </div>
    </div>
  </div>
{/if}
