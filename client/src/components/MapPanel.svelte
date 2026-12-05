<script>
  import { app, dispatchAction, calcTravelHours } from '@/lib/game.svelte.js';

  let showDetour = $state(false);
  let detour = $state({ name: '', danger: 3, desc: '' });
  let restHours = $state(4);
  let watcherId = $state('');
  let pan = $state({ x: 0, y: 0, scale: 1 });
  let drag = { active: false, moved: false, startX: 0, startY: 0, origX: 0, origY: 0 };
  function onMapDown(e) {
    drag = { active: true, moved: false, startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y };
  }
  function onMapMove(e) {
    if (!drag.active) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) drag.moved = true;
    pan = { ...pan, x: drag.origX + dx, y: drag.origY + dy };
  }
  function onMapUp() { drag.active = false; }
  function zoomMap(delta) { pan = { ...pan, scale: Math.max(0.6, Math.min(2.4, Math.round((pan.scale + delta) * 10) / 10)) }; }
  function resetMapView() { pan = { x: 0, y: 0, scale: 1 }; }
  function selectNodeSafe(nodeId) { if (!drag.moved) dispatchAction('select_node', { nodeId }); }

  let currentNode = $derived(app.state.nodes.find(n => n.id === app.state.location) || app.state.nodes[0]);
  let selectedNode = $derived(app.state.nodes.find(n => n.id === app.state.selectedNodeId) || currentNode);
  let selectedNodeLoot = $derived(selectedNode ? (app.state.sceneLoot || []).filter(lt => (lt.nodeId || app.state.location) === selectedNode.id) : []);
  let travelHours = $derived(calcTravelHours(app.state.players));
  let wildAmbushPct = $derived(Math.round(Math.min(0.85, (watcherId ? 0.025 : 0.055) * (Number(currentNode?.danger) || 3) * restHours) * 100));

  let visibleNodes = $derived((app.state.dmMapMode && app.isHost) ? app.state.nodes : app.state.nodes.filter(n => app.state.known.includes(n.id) || app.state.visited.includes(n.id)));
  let visibleEdges = $derived.by(() => {
    const ids = new Set(visibleNodes.map(n => n.id));
    const seen = new Set();
    const out = [];
    for (const n of visibleNodes) {
      for (const lk of (n.links || [])) {
        if (!ids.has(lk)) continue;
        const key = [n.id, lk].sort().join('--');
        if (seen.has(key)) continue;
        seen.add(key);
        const t = app.state.nodes.find(x => x.id === lk);
        if (t) out.push({ key, x1: n.x, y1: n.y, x2: t.x, y2: t.y });
      }
    }
    return out;
  });

  function isAdjacent(node) {
    if (!currentNode || !node) return false;
    return (currentNode.links || []).includes(node.id) || (node.links || []).includes(currentNode.id);
  }
  async function handleDetour() {
    if (!detour.name.trim()) return;
    showDetour = false;
    await dispatchAction('create_detour', { name: detour.name, danger: detour.danger, desc: detour.desc, moveNow: true });
    detour = { name: '', danger: 3, desc: '' };
  }
</script>

<div class="flex flex-col h-full min-h-0 p-3 space-y-3 overflow-y-auto">
  <div class="flex items-center justify-between flex-wrap gap-2 text-xs">
    <div>📍 <strong class="text-indigo-300">{currentNode?.icon} {currentNode?.name}</strong> <span class="text-slate-400 ml-1">耗时 {travelHours}h</span></div>
    <div class="flex gap-1.5">
      {#if app.isHost}
        <button onclick={() => dispatchAction('toggle_dm_map')} class="px-2 py-1 rounded-lg border text-[11px] {app.state.dmMapMode ? 'bg-violet-600/30 border-violet-500 text-violet-200' : 'bg-slate-800 border-slate-700 text-slate-400'}">
          {app.state.dmMapMode ? '👁️ DM透视开' : '🔒 隐藏设定'}
        </button>
      {/if}
      <button onclick={() => (showDetour = !showDetour)} class="px-2 py-1 rounded-lg text-[11px] bg-indigo-600/20 border border-indigo-500/40 text-indigo-300">🧭 开辟新地点</button>
    </div>
  </div>

  {#if showDetour}
    <div class="rounded-xl bg-slate-900 border border-indigo-500/40 p-3 space-y-2 text-xs">
      <div class="grid grid-cols-3 gap-2">
        <input bind:value={detour.name} placeholder="地点名称" class="col-span-2 inp py-1.5" />
        <input type="number" min="1" max="5" bind:value={detour.danger} class="inp py-1.5" />
        <input bind:value={detour.desc} placeholder="地点简述" class="col-span-3 inp py-1.5" />
      </div>
      <div class="flex justify-end gap-2">
        <button onclick={() => (showDetour = false)} class="px-2.5 py-1 bg-slate-800 rounded">取消</button>
        <button onclick={handleDetour} class="px-3 py-1 bg-indigo-600 text-white rounded font-medium">开辟并前往</button>
      </div>
    </div>
  {/if}

  <div class="relative rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
    <div class="absolute right-2 top-2 z-10 flex gap-1 text-[11px]">
      <button onclick={() => zoomMap(0.2)} title="放大" class="px-2 py-0.5 rounded bg-slate-800/90 border border-slate-700 text-slate-200">+</button>
      <button onclick={() => zoomMap(-0.2)} title="缩小" class="px-2 py-0.5 rounded bg-slate-800/90 border border-slate-700 text-slate-200">−</button>
      <button onclick={resetMapView} title="重置视角" class="px-2 py-0.5 rounded bg-slate-800/90 border border-slate-700 text-slate-200">重置</button>
    </div>
    <svg
      viewBox="0 0 600 320"
      class="w-full h-52 sm:h-64 select-none cursor-grab active:cursor-grabbing touch-none"
      onpointerdown={onMapDown}
      onpointermove={onMapMove}
      onpointerup={onMapUp}
      onpointerleave={onMapUp}
      onpointercancel={onMapUp}
    >
      <g transform={`translate(${pan.x} ${pan.y}) scale(${pan.scale})`}>
        {#each visibleEdges as edge (edge.key)}<line x1={edge.x1} y1={edge.y1} x2={edge.x2} y2={edge.y2} stroke="#334155" stroke-width="2" stroke-dasharray="5 4" />{/each}
        {#each visibleNodes as n (n.id)}
          <g
            role="button" tabindex="0" aria-label={`选择地图节点：${n.name}`}
            onclick={() => selectNodeSafe(n.id)}
            onkeydown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); dispatchAction('select_node', { nodeId: n.id }); } }}
            class="cursor-pointer">
            <circle cx={n.x} cy={n.y} r="24" fill={n.id === app.state.location ? '#4f46e5' : app.state.visited.includes(n.id) ? '#1e293b' : '#0f172a'} stroke={n.id === app.state.selectedNodeId ? '#a5b4fc' : n.safe ? '#10b981' : '#475569'} stroke-width={n.id === app.state.selectedNodeId ? 3 : 2} />
            <text x={n.x} y={n.y + 6} text-anchor="middle" font-size="18">{n.icon}</text>
            <text x={n.x} y={n.y + 39} text-anchor="middle" fill="#e2e8f0" font-size="11" font-weight="600">{n.name}</text>
          </g>
        {/each}
      </g>
    </svg>
  </div>

  <div class="flex flex-wrap gap-1.5">
    {#each visibleNodes as n (n.id)}
      <button onclick={() => dispatchAction('select_node', { nodeId: n.id })} class="px-2.5 py-1.5 rounded-lg border text-xs transition {n.id === app.state.selectedNodeId ? 'bg-indigo-600/30 border-indigo-500 text-white' : 'bg-slate-900 border-slate-800 text-slate-300'}">
        {n.icon} {n.name} {#if n.id === app.state.location}<span class="text-emerald-400">●</span>{/if}{#if (app.state.sceneLoot || []).some(lt => (lt.nodeId || app.state.location) === n.id)}<span class="ml-1 text-amber-300" title="此地有可拾取物品">🎁</span>{/if}
      </button>
    {/each}
  </div>

  {#if selectedNode}
    <div class="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-2 text-xs">
      <div class="flex items-center justify-between gap-2">
        <div class="font-bold text-sm text-slate-100">{selectedNode.icon} {selectedNode.name} <span class="text-[11px] font-normal text-amber-300 ml-1">{selectedNode.safe ? '安全点' : `危险度 ${selectedNode.danger || 1}/5`}</span></div>
        {#if selectedNode.id !== app.state.location && isAdjacent(selectedNode)}
          <button onclick={() => dispatchAction('travel', { nodeId: selectedNode.id })} disabled={app.dmBusy || app.state.combat.active} class="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium disabled:opacity-40">🚶 前往 ({travelHours}h)</button>
        {:else if selectedNode.id !== app.state.location}
          <span class="text-[11px] text-slate-500">需先至相邻节点</span>
        {/if}
      </div>
      <p class="text-slate-300">{selectedNode.desc}</p>
      {#if selectedNode.bgm?.label}<div class="text-[11px] text-emerald-300">🎵 推荐曲目：{selectedNode.bgm.label} ({selectedNode.bgm.track})</div>{/if}
      {#if app.isHost && app.state.dmMapMode}<div class="p-2 rounded bg-violet-950/40 border border-violet-500/30 text-violet-200">🔮 DM隐藏：{selectedNode.secret || '无'}</div>{/if}
      {#if selectedNodeLoot.length}
        <div class="pt-2 border-t border-slate-800 space-y-1.5">
          <div class="text-[11px] font-bold text-amber-300">🎁 地面物品（{selectedNode.id === app.state.location ? '点击即可拾取' : '前往该地点后可拾取'}）</div>
          <div class="flex flex-wrap gap-1.5">
            {#each selectedNodeLoot as lt (lt.id)}
              <div class="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 border border-amber-500/40 px-2 py-1 text-[11px] text-amber-100">
                {#if selectedNode.id === app.state.location}
                  <button onclick={() => dispatchAction('pickup_loot', { lootId: lt.id, playerId: app.activePlayerId })} class="hover:underline">拾取：{lt.name} ({lt.slots || 0}格)</button>
                {:else}
                  <span>{lt.name} ({lt.slots || 0}格)</span>
                {/if}
                {#if app.isHost}<button onclick={() => dispatchAction('discard_loot', { lootId: lt.id })} title="彻底销毁" class="text-slate-400 hover:text-rose-400 ml-1">✕</button>{/if}
              </div>
            {/each}
          </div>
        </div>
      {/if}
    </div>
  {/if}

  <div class="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-2 text-xs">
    <div class="flex items-center justify-between"><span class="font-bold">⛺ 按时长休整与望风</span><span class="font-mono text-indigo-300">{restHours} 小时</span></div>
    <div class="flex items-center gap-2">
      <input type="range" min="1" max="12" bind:value={restHours} class="flex-1 accent-indigo-500" />
      {#each [2, 4, 6, 8] as h}<button onclick={() => (restHours = h)} class="px-2 py-0.5 rounded text-[11px] {restHours === h ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-400'}">{h}h</button>{/each}
    </div>
    {#if currentNode?.safe}
      <div class="flex items-center justify-between gap-2">
        <span class="text-emerald-300">安全点约恢复 {Math.min(100, restHours * 15)}% HP/MP</span>
        <button onclick={() => dispatchAction('rest', { hours: restHours, watcherId: '' })} disabled={app.dmBusy || app.state.combat.active} class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-medium">安全休整</button>
      </div>
    {:else}
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="text-slate-400">预计遇袭率 <strong class="text-amber-300">{wildAmbushPct}%</strong></span>
        <div class="flex gap-2">
          <select bind:value={watcherId} class="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs">
            <option value="">无人望风</option>
            {#each app.state.players as p}<option value={p.id}>{p.name} 望风</option>{/each}
          </select>
          <button onclick={() => dispatchAction('rest', { hours: restHours, watcherId })} disabled={app.dmBusy || app.state.combat.active} class="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-medium">🔥 野外休整</button>
        </div>
      </div>
    {/if}
  </div>
</div>
