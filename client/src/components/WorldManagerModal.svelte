<script>
  import { app, RULESETS, RULE_MODS, WORLD_PRESETS, applyWorldOnServer, previewWorld, listSnapshots, rollbackSnapshot, saveCustomWorlds, showToast } from '@/lib/game.svelte.js';
  let { onClose } = $props();
  let search = $state('');
  let category = $state('全部');
  let favorites = $state((() => { try { const v = JSON.parse(localStorage.getItem('trail_world_favorites') || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } })());
  let selected = $state(null);
  let keepPlayers = $state(true);
  let preview = $state(null);
  let busy = $state(false);
  let snapshots = $state([]);
  let editSource = $state(null);
  let form = $state({ id: '', title: '', btnLabel: '🌌', category: '奇幻', rulesetId: 'classic_trpg', mods: [], lore: '', worldBible: '', opening: '', resourcesStr: '金币,声望,时间(小时)', reaction: 'genshin_reaction', toughness: 'none', elements: 'classic_trpg', turnMode: 'av' });
  const categories = ['全部', '收藏', '奇幻', '修仙', '科幻', '悬疑', '都市', '末日', '其他'];
  let filtered = $derived(app.customWorlds.filter(w => {
    const cat = w.category || (/蒙德|提瓦特|奇幻/.test(w.title) ? '奇幻' : /铁|空间|赛博|科幻/.test(w.title) ? '科幻' : '其他');
    const matchesCat = category === '全部' || (category === '收藏' ? favorites.includes(w.id) : category === cat);
    return matchesCat && `${w.title} ${w.lore || ''} ${w.btnLabel || ''}`.toLowerCase().includes(search.toLowerCase());
  }));
  function toggleFavorite(id) {
    favorites = favorites.includes(id) ? favorites.filter(x => x !== id) : [...favorites, id];
    localStorage.setItem('trail_world_favorites', JSON.stringify(favorites));
  }
  async function choose(w) {
    if (!app.isHost) return showToast('仅房主可切换世界');
    selected = w; preview = null;
    preview = await previewWorld(w.id, keepPlayers);
  }
  async function chooseRetention(value) {
    keepPlayers = value;
    if (selected) preview = await previewWorld(selected.id, keepPlayers);
  }
  async function doApply() {
    if (!selected || busy) return;
    busy = true;
    try { const ok = await applyWorldOnServer(selected, keepPlayers); if (ok) { selected = null; snapshots = await listSnapshots(); onClose(); } }
    finally { busy = false; }
  }
  async function loadSnapshots() { snapshots = await listSnapshots(); }
  async function doRollback(id) { if (await rollbackSnapshot(id)) { selected = null; snapshots = await listSnapshots(); onClose(); } }
  function copyOrEdit(w, edit = false) {
    if (!app.isHost) return showToast('仅房主可编辑世界');
    editSource = w;
    form = {
      id: edit ? w.id : '', title: edit ? w.title : `${w.title} · 自定义`, btnLabel: w.btnLabel || '🌌', category: w.category || '其他',
      rulesetId: w.rulesetId, mods: [...(w.mods || [])], lore: w.lore || '', worldBible: w.worldBible || '', opening: w.opening || '',
      resourcesStr: Object.keys(w.resources || {}).join(','), reaction: w.ruleModules?.reaction || (w.rulesetId === 'hsr_combat' ? 'none' : 'genshin_reaction'),
      toughness: w.ruleModules?.toughness || (w.rulesetId === 'hsr_combat' ? 'hsr_break' : 'none'),
      elements: w.ruleModules?.elements || w.rulesetId, turnMode: w.ruleModules?.turnMode || 'av'
    };
  }
  async function saveWorld() {
    if (!app.isHost || !form.title.trim() || !form.lore.trim()) return showToast('请填写标题和背景');
    const base = editSource || WORLD_PRESETS.fantasy;
    const resources = {};
    for (const k of form.resourcesStr.split(/[,，]/).map(x => x.trim()).filter(Boolean)) resources[k] = base.resources?.[k] ?? (k.includes('币') || k.includes('摩拉') ? 100 : 0);
    const w = { ...JSON.parse(JSON.stringify(base)), id: form.id || 'cw_' + Date.now().toString(36), builtin: false, extends: base.id,
      title: form.title, btnLabel: form.btnLabel, category: form.category, lore: form.lore, worldBible: form.worldBible,
      opening: form.opening || `欢迎来到${form.title}`, rulesetId: form.rulesetId, mods: [...form.mods], resources,
      ruleModules: { elements: form.elements, reaction: form.reaction, toughness: form.toughness, turnMode: form.turnMode } };
    await saveCustomWorlds([...app.customWorlds.filter(x => x.id !== w.id), w]);
    editSource = null; form.id = ''; showToast('已保存世界预设及规则组合');
  }
  let importFileInput = $state(null);
  function exportWorldJson(w) {
    try {
      const plain = JSON.parse(JSON.stringify(w));
      delete plain.builtin;
      const blob = new Blob([JSON.stringify(plain, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `world-${plain.id || 'preset'}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast(`📤 已导出【${plain.title}】JSON 模板`);
    } catch (err) {
      showToast(`导出失败：${err.message}`);
    }
  }
  async function handleImportFile(e) {
    const file = e.target?.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (!app.isHost) return showToast('仅房主可导入世界预设');
    try {
      const raw = JSON.parse(await file.text());
      const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.worlds) ? raw.worlds : [raw]);
      const base = WORLD_PRESETS.fantasy;
      const imported = [];
      list.forEach((item, idx) => {
        if (!item || typeof item !== 'object' || !String(item.title || '').trim()) return;
        const rawId = String(item.id || '').trim();
        const safeId = (/^cw_[a-z0-9_]+$/i.test(rawId) && !WORLD_PRESETS[rawId])
          ? rawId
          : `cw_${Date.now().toString(36)}_${idx}`;
        const rulesetId = RULESETS[item.rulesetId] ? item.rulesetId : 'classic_trpg';
        const nodes = Array.isArray(item.nodes) && item.nodes.length ? item.nodes : structuredClone(base.nodes);
        const defaultPlayers = Array.isArray(item.defaultPlayers) && item.defaultPlayers.length ? item.defaultPlayers : structuredClone(base.defaultPlayers);
        imported.push({
          ...JSON.parse(JSON.stringify(base)),
          ...item,
          id: safeId,
          builtin: false,
          title: String(item.title).trim(),
          rulesetId,
          nodes,
          defaultPlayers,
          mods: Array.isArray(item.mods) ? item.mods : []
        });
      });
      if (!imported.length) return showToast('未找到有效的世界预设（需至少包含 title 字段）');
      const importIds = new Set(imported.map(x => x.id));
      await saveCustomWorlds([...app.customWorlds.filter(x => !importIds.has(x.id)), ...imported]);
      showToast(`✅ 成功导入 ${imported.length} 个世界预设`);
    } catch (err) {
      showToast(`导入失败：${err.message || 'JSON 格式错误'}`);
    }
  }
  function toggleMod(id) { form.mods = form.mods.includes(id) ? form.mods.filter(x => x !== id) : [...form.mods, id]; }
</script>

<div class="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="世界管理中心">
  <div class="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-4xl max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl">
    <div class="px-5 py-3 border-b border-slate-800 flex justify-between items-center gap-2">
      <h3 class="font-bold text-base">🌍 世界预设浏览器 · 规则混搭</h3><button onclick={onClose} aria-label="关闭世界管理">✕</button>
    </div>
    <div class="p-4 overflow-y-auto space-y-4 text-xs">
      <div class="flex gap-2 flex-wrap items-center">
        <input bind:value={search} placeholder="🔎 搜索世界名称 / 内容" class="inp flex-1 min-w-40" />
        {#if app.isHost}
          <input bind:this={importFileInput} type="file" accept=".json,application/json" onchange={handleImportFile} class="hidden" />
          <button onclick={() => importFileInput?.click()} class="px-3 py-2 rounded bg-emerald-700/30 text-emerald-200 border border-emerald-600/30">📥 导入预设 JSON</button>
          <button onclick={loadSnapshots} class="px-3 py-2 rounded bg-amber-700/30 text-amber-200 border border-amber-600/30">↩️ 快照管理</button>
        {/if}
      </div>
      <div class="flex gap-1.5 overflow-x-auto pb-1">
        {#each categories as cat}<button onclick={() => (category = cat)} class="px-2.5 py-1 rounded-lg shrink-0 border {category === cat ? 'border-indigo-400 bg-indigo-600/30 text-indigo-100' : 'border-slate-700 text-slate-400'}">{cat}</button>{/each}
      </div>
      {#if snapshots.length}
        <div class="rounded-lg border border-amber-600/30 p-3 space-y-2"><div class="font-bold text-amber-200">📸 最近快照（恢复前会再次备份当前战役）</div>
          {#each snapshots.slice(0, 8) as snap}<div class="flex justify-between gap-2 items-center"><span class="font-mono text-slate-400 truncate">{snap.createdAt} · {snap.id}</span><button onclick={() => doRollback(snap.id)} class="shrink-0 text-amber-300 underline">恢复</button></div>{/each}
        </div>
      {/if}
      {#if selected}
        <div class="border border-indigo-400/40 bg-indigo-950/30 p-3 rounded-xl space-y-3">
          <div class="font-bold text-indigo-200 text-sm">切换预览：{app.state.world.title} → {selected.title}</div>
          <div class="flex gap-3 flex-wrap">
            <label class="flex items-center gap-1"><input type="radio" checked={keepPlayers} onchange={() => chooseRetention(true)} /> 保留角色（穿越）</label>
            <label class="flex items-center gap-1"><input type="radio" checked={!keepPlayers} onchange={() => chooseRetention(false)} /> 默认角色（开新档）</label>
          </div>
          {#if preview}
            <p class="text-emerald-200">✓ 保留：{preview.preserved.join(' / ')}</p>
            <p class="text-amber-200">↻ 重置：{preview.reset.join(' / ')}</p>
            {#if preview.incompatibleSkills?.length}<p class="text-rose-300">⚠️ 属性兼容提醒：{preview.incompatibleSkills.map(s => `${s.player} · ${s.skill}(${s.element})`).join('、')}。技能保留，但需在目标规则中手动适配。</p>{/if}
          {/if}
          <p class="text-slate-400">确认时自动写入 data/snapshots/，可随时从「快照管理」恢复。</p>
          <div class="flex justify-end gap-2"><button onclick={() => (selected = null)} class="px-3 py-1.5 rounded bg-slate-700">取消</button><button onclick={doApply} disabled={busy || !preview} class="px-3 py-1.5 rounded bg-indigo-600 text-white disabled:opacity-40">{busy ? '处理中…' : '创建快照并切换'}</button></div>
        </div>
      {/if}
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {#each filtered as w (w.id)}
          <div class="p-3 rounded-xl border bg-slate-950/70 space-y-2 {app.state.world.id === w.id ? 'border-indigo-500' : 'border-slate-800'}">
            <div class="flex justify-between gap-2 items-start">
              <span class="font-bold text-sm text-slate-100">{w.btnLabel || '🌌'} {w.title}</span>
              <button onclick={() => toggleFavorite(w.id)} aria-label="收藏或取消收藏" class="text-lg {favorites.includes(w.id) ? 'text-amber-300' : 'text-slate-600'}">★</button>
            </div>
            <p class="text-slate-400 line-clamp-2">{w.lore}</p>
            <div class="text-indigo-300/80">{RULESETS[w.rulesetId]?.name || w.rulesetId} · {w.category || '通用'} {#if w.extends}· 继承 {w.extends}{/if}</div>
            <div class="flex flex-wrap gap-2 pt-1 border-t border-slate-800">
              <button disabled={!app.isHost} onclick={() => choose(w)} class="px-2.5 py-1 rounded bg-indigo-600/40 text-indigo-100 disabled:opacity-50">🚀 预览启用</button>
              <button disabled={!app.isHost} onclick={() => copyOrEdit(w)} class="text-emerald-300 disabled:opacity-50">📋 复制编辑</button>
              <button onclick={() => exportWorldJson(w)} class="text-slate-300 hover:text-white">📤 导出 JSON</button>
              {#if !w.builtin}<button disabled={!app.isHost} onclick={() => copyOrEdit(w, true)} class="text-sky-300">编辑</button><button disabled={!app.isHost} onclick={() => saveCustomWorlds(app.customWorlds.filter(x => x.id !== w.id))} class="text-rose-300">删除</button>{/if}
            </div>
          </div>
        {/each}
      </div>
      {#if !filtered.length}<p class="text-center text-slate-500 py-5">没有匹配的世界预设。</p>{/if}
      <div class="p-3 bg-slate-950 border border-slate-800 rounded-xl space-y-3">
        <div class="flex justify-between items-center"><h4 class="font-bold text-indigo-200">✍️ {editSource ? '继承 / 修改预设' : '创建自定义预设'}</h4>{#if editSource}<button onclick={() => (editSource = null)} class="text-slate-400">清除模板</button>{/if}</div>
        <div class="grid grid-cols-2 gap-2">
          <input bind:value={form.title} placeholder="世界标题" class="inp" />
          <select bind:value={form.category} class="inp">{#each categories.filter(c => c !== '全部' && c !== '收藏') as c}<option value={c}>{c}</option>{/each}</select>
          <select bind:value={form.rulesetId} class="inp">{#each Object.values(RULESETS) as r}<option value={r.id}>{r.name}</option>{/each}</select>
          <select bind:value={form.elements} class="inp">{#each Object.values(RULESETS) as r}<option value={r.id}>属性：{r.name}</option>{/each}</select>
          <select bind:value={form.reaction} class="inp"><option value="genshin_reaction">提瓦特元素反应</option><option value="none">无元素反应</option></select>
          <select bind:value={form.toughness} class="inp"><option value="hsr_break">星铁韧性击破</option><option value="none">无韧性</option></select>
          <select bind:value={form.turnMode} class="inp"><option value="av">AV 行动值</option><option value="round_robin">等速 AV（保留行动倍率）</option></select>
          <input bind:value={form.resourcesStr} class="inp" placeholder="资源名，逗号分隔" />
          <textarea bind:value={form.lore} rows="2" class="col-span-2 inp" placeholder="世界背景"></textarea>
          <textarea bind:value={form.worldBible} rows="2" class="col-span-2 inp" placeholder="世界设定"></textarea>
          <textarea bind:value={form.opening} rows="2" class="col-span-2 inp" placeholder="开局旁白"></textarea>
        </div>
        <div class="space-y-1.5"><strong class="text-indigo-200">Mod 与说明</strong><div class="grid grid-cols-1 sm:grid-cols-2 gap-2">{#each Object.values(RULE_MODS) as mod}<button type="button" onclick={() => toggleMod(mod.id)} class="text-left p-2 border rounded-lg {form.mods.includes(mod.id) ? 'border-indigo-400 bg-indigo-600/25' : 'border-slate-700'}"><strong>{form.mods.includes(mod.id) ? '☑' : '☐'} {mod.name}</strong><p class="mt-1 text-[11px] text-slate-400">{mod.desc}</p></button>{/each}</div></div>
        <div class="flex justify-end"><button disabled={!app.isHost} onclick={saveWorld} class="px-4 py-2 bg-emerald-600 text-white rounded-lg disabled:opacity-40">💾 保存自定义世界</button></div>
      </div>
    </div>
  </div>
</div>
