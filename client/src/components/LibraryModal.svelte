<script>
  import { app, getCombatRules, saveLibrary, dispatchAction, showToast } from '@/lib/game.svelte.js';
  let { onClose } = $props();

  let searchQuery = $state('');
  let showIncompatible = $state(false);
  let curRs = $derived(getCombatRules(app.state));

  function checkCompatibility(ch, rs) {
    const reasons = [];
    const allowedEls = new Set([...(rs?.elements || []), '物理', '']);
    const badEls = new Set();
    let needsToughness = false;
    for (const sk of (ch.skills || [])) {
      const el = sk.damageType || sk.element || '';
      if (el && !allowedEls.has(el)) badEls.add(el);
      if (!rs?.hasToughness && sk.archetype === '击破') needsToughness = true;
    }
    if (badEls.size) reasons.push(`属性不兼容(${[...badEls].join('/')})`);
    if (needsToughness) reasons.push('需韧性击破规则');
    return { compatible: reasons.length === 0, reasons };
  }

  let evaluated = $derived((app.characterLibrary || []).map(ch => ({ ch, compat: checkCompatibility(ch, curRs) })));
  let incompatibleCount = $derived(evaluated.filter(x => !x.compat.compatible).length);
  let filtered = $derived.by(() => {
    const q = searchQuery.trim().toLowerCase();
    return evaluated.filter(({ ch, compat }) => {
      if (!showIncompatible && !compat.compatible) return false;
      if (!q) return true;
      const hay = `${ch.name || ''} ${ch.role || ''} ${ch.bio || ''}`.toLowerCase();
      return hay.includes(q);
    });
  });

  async function importChar(ch, slotIdx) {
    const ok = await dispatchAction('import_library_player', { charObj: ch, slotIdx });
    if (ok) { showToast(`已载入【${ch.name}】`); onClose(); }
  }
  async function duplicateChar(ch) {
    const copy = JSON.parse(JSON.stringify(ch));
    copy.id = 'lib_' + Date.now().toString(36);
    copy.name = `${copy.name} (副本)`;
    await saveLibrary([copy, ...app.characterLibrary]);
  }
</script>

<div class="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog">
  <div class="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl max-h-[82dvh] flex flex-col overflow-hidden shadow-2xl">
    <div class="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2">
      <div>
        <h3 class="font-bold text-base text-slate-100">📚 共享角色卡库</h3>
        <div class="text-[11px] text-slate-400">当前规则池：{curRs.name}（兼容属性：{(curRs.elements || []).join('/')}）</div>
      </div>
      <button onclick={onClose} class="text-slate-400 hover:text-white text-sm">✕</button>
    </div>

    <div class="px-4 py-2.5 border-b border-slate-800 bg-slate-950/60 flex flex-wrap items-center gap-2 text-xs">
      <input bind:value={searchQuery} placeholder="🔍 搜索名字、职业或角色描述…" class="inp flex-1 min-w-[160px] py-1.5 text-xs" />
      <label class="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer shrink-0">
        <input type="checkbox" bind:checked={showIncompatible} />
        <span>显示不兼容角色{#if incompatibleCount > 0} ({incompatibleCount}){/if}</span>
      </label>
    </div>

    <div class="p-4 overflow-y-auto space-y-3 text-xs">
      {#if !app.characterLibrary.length}
        <div class="text-center py-8 text-slate-400">暂无保存的角色卡，可在小队面板点「💾 存库」。</div>
      {:else if !filtered.length}
        <div class="text-center py-8 text-slate-400">
          没有匹配当前筛选条件的角色。{#if !showIncompatible && incompatibleCount > 0}（有 {incompatibleCount} 个角色与当前规则集不兼容，可勾选上方选项查看）{/if}
        </div>
      {/if}
      {#each filtered as { ch, compat } (ch.id)}
        <div class="rounded-xl bg-slate-950/80 border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 {compat.compatible ? 'border-slate-800' : 'border-amber-500/40'}">
          <div class="space-y-0.5 min-w-0">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="font-bold text-sm">{ch.avatar || '🧑'} {ch.name}</span>
              <span class="text-xs font-normal text-slate-400">({ch.role})</span>
              {#if compat.compatible}
                <span class="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">✅ 兼容</span>
              {:else}
                <span class="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">⚠️ {compat.reasons.join(' · ')}</span>
              {/if}
            </div>
            <div class="text-slate-400">HP {ch.maxHp} · MP {ch.maxMp} · 技能 {(ch.skills || []).length} 个</div>
            {#if ch.bio}<div class="text-[11px] text-slate-500 line-clamp-2">{ch.bio}</div>{/if}
          </div>
          <div class="flex flex-wrap gap-1.5 shrink-0">
            <button onclick={() => importChar(ch, -1)} disabled={app.state.players.length >= 6} class="px-2.5 py-1 rounded-lg bg-emerald-600/25 border border-emerald-500/40 text-emerald-200 disabled:opacity-40">➕ 入队</button>
            {#each app.state.players as p, idx}<button onclick={() => importChar(ch, idx)} class="px-2 py-1 rounded-lg bg-indigo-600/20 text-indigo-200">换{idx + 1}号</button>{/each}
            <button onclick={() => duplicateChar(ch)} class="px-2 py-1 rounded-lg bg-slate-800 text-slate-300">复制</button>
            <button onclick={() => saveLibrary(app.characterLibrary.filter(x => x.id !== ch.id))} class="px-2 py-1 rounded-lg bg-rose-500/20 text-rose-300">删除</button>
          </div>
        </div>
      {/each}
    </div>
  </div>
</div>
