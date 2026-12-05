<script>
  import {
    BUILTIN_THEMES, themeState, getAllThemes, getActiveTheme,
    selectTheme, saveCustomTheme, deleteCustomTheme
  } from '@/lib/theme.svelte.js';
  import { showToast } from '@/lib/game.svelte.js';

  let { onClose } = $props();
  let allThemes = $derived(getAllThemes());
  let importInput = $state(null);

  const cur = getActiveTheme();
  let draft = $state({
    id: '',
    name: `${cur.name} · 自定义`,
    isLight: Boolean(cur.isLight),
    colors: { ...cur.colors }
  });

  const COLOR_FIELDS = [
    ['bgApp', '主背景'],
    ['bgPanel', '面板背景'],
    ['bgElevated', '浮层/按钮背景'],
    ['borderSubtle', '浅边框'],
    ['borderStrong', '强边框'],
    ['textMain', '主文字'],
    ['textMuted', '次要文字'],
    ['accent', '主强调色'],
    ['accentText', '强调文字色']
  ];

  function loadIntoEditor(t) {
    draft = {
      id: t.group === '自定义' ? t.id : '',
      name: t.group === '自定义' ? t.name : `${t.name} · 改`,
      isLight: Boolean(t.isLight),
      colors: { ...t.colors }
    };
  }

  function saveDraft() {
    if (!draft.name.trim()) return showToast('请输入主题名称');
    const c = draft.colors;
    const saved = saveCustomTheme({
      ...draft,
      colors: {
        ...c,
        accentSoft: c.accentSoft || `${c.accent}33`
      }
    });
    draft.id = saved.id;
    showToast(`🎨 已保存并应用主题【${saved.name}】`);
  }

  function exportThemeJson(t) {
    const plain = JSON.parse(JSON.stringify(t));
    const blob = new Blob([JSON.stringify(plain, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `theme-${plain.id || 'custom'}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast(`📤 已导出主题【${plain.name}】JSON`);
  }

  async function handleImport(e) {
    const file = e.target?.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const raw = JSON.parse(await file.text());
      const list = Array.isArray(raw) ? raw : [raw];
      let count = 0;
      for (const item of list) {
        if (!item || typeof item !== 'object' || !item.colors) continue;
        saveCustomTheme(item);
        count++;
      }
      if (!count) return showToast('无效的主题 JSON（缺少 colors 字段）');
      showToast(`✅ 成功导入并应用 ${count} 套主题`);
    } catch (err) {
      showToast(`导入失败：${err.message || 'JSON 格式错误'}`);
    }
  }
</script>

<div class="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="界面主题配色">
  <div class="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-3xl max-h-[88dvh] flex flex-col overflow-hidden shadow-2xl text-xs">
    <div class="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2">
      <h3 class="font-bold text-base text-slate-100">🎨 界面主题与自定义配色（本地生效，不影响队友）</h3>
      <div class="flex items-center gap-2">
        <input bind:this={importInput} type="file" accept=".json,application/json" onchange={handleImport} class="hidden" />
        <button type="button" onclick={() => importInput?.click()} class="px-2.5 py-1 rounded-lg bg-emerald-700/30 border border-emerald-500/40 text-emerald-200">📥 导入 JSON</button>
        <button type="button" onclick={onClose} class="text-slate-400 hover:text-white text-sm">✕</button>
      </div>
    </div>

    <div class="p-4 overflow-y-auto space-y-4">
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {#each allThemes as t (t.id)}
          <div class="p-3 rounded-xl border transition space-y-2 {themeState.activeId === t.id ? 'border-indigo-400 bg-indigo-600/15' : 'border-slate-800 bg-slate-950/70'}">
            <div class="flex items-center justify-between gap-2">
              <button type="button" onclick={() => selectTheme(t.id)} class="font-bold text-sm text-slate-100 text-left truncate hover:underline">
                {themeState.activeId === t.id ? '✓ ' : ''}{t.name}
              </button>
              <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 shrink-0">{t.group}</span>
            </div>
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1">
                {#each [t.colors.bgApp, t.colors.bgPanel, t.colors.bgElevated, t.colors.textMain, t.colors.accent] as hex}
                  <span class="w-4 h-4 rounded-full border border-white/20 inline-block" style="background:{hex}"></span>
                {/each}
              </div>
              <div class="flex items-center gap-2 text-[11px]">
                <button type="button" onclick={() => selectTheme(t.id)} class="text-indigo-300 hover:text-white">应用</button>
                <button type="button" onclick={() => loadIntoEditor(t)} class="text-emerald-300 hover:text-white">微调</button>
                <button type="button" onclick={() => exportThemeJson(t)} class="text-slate-400 hover:text-white">📤</button>
                {#if t.group === '自定义'}
                  <button type="button" onclick={() => deleteCustomTheme(t.id)} class="text-rose-400 hover:text-rose-300">删除</button>
                {/if}
              </div>
            </div>
          </div>
        {/each}
      </div>

      <div class="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
        <div class="flex items-center justify-between">
          <h4 class="font-bold text-indigo-200">🖌️ 自定义主题编辑器</h4>
          <label class="flex items-center gap-1.5 text-slate-300">
            <input type="checkbox" bind:checked={draft.isLight} />
            <span>浅色模式（优化文字对比度）</span>
          </label>
        </div>
        <input bind:value={draft.name} placeholder="自定义主题名称" class="inp" />
        <div class="grid grid-cols-3 gap-2">
          {#each COLOR_FIELDS as [key, label]}
            <label class="flex items-center justify-between gap-2 bg-slate-900 border border-slate-800 rounded-lg px-2 py-1.5">
              <span class="text-[11px] text-slate-300 truncate">{label}</span>
              <input type="color" bind:value={draft.colors[key]} class="w-6 h-6 bg-transparent border-0 cursor-pointer shrink-0" />
            </label>
          {/each}
        </div>
        <div class="flex justify-end gap-2 pt-1">
          <button type="button" onclick={() => exportThemeJson({ id: draft.id || 'custom', name: draft.name, isLight: draft.isLight, colors: draft.colors })} class="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200">📤 导出当前编辑 JSON</button>
          <button type="button" onclick={saveDraft} class="px-4 py-1.5 rounded-lg bg-indigo-600 text-white font-bold">💾 保存并应用</button>
        </div>
      </div>
    </div>
  </div>
</div>
