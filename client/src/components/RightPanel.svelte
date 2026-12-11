<script>
  import { app, STAT_NAMES, RULE_MODS, dispatchAction, assignMemberPlayer, removeMember, setMemberRole, compactHistory, generateAdventureChronicle, showToast } from '@/lib/game.svelte.js';
  let showScratchpad = $state(false);
  let resKey = $state(''); let resValue = $state(0);
  let teTitle = $state(''); let teHour = $state(12); let teDesc = $state('');
  let noteText = $state(''); let questName = $state(''); let clockName = $state(''); let clockMax = $state(6); let clockEvent = $state('新的危机降临');
  let flashback = $state('');
  async function saveResource() {
    if (!resKey.trim()) return;
    if (await dispatchAction('mod_resource', { key: resKey.trim(), setVal: resValue })) resKey = '';
  }
  async function saveTimer() {
    if (!teTitle.trim()) return;
    if (await dispatchAction('add_timed_event', { title: teTitle, triggerHour: teHour, desc: teDesc })) teTitle = '';
  }
  async function submitFlashback() {
    if (!flashback.trim()) return;
    if (await dispatchAction('quantum_flashback', { playerId: app.activePlayerId, text: flashback })) flashback = '';
  }
</script>

<div class="space-y-3 text-xs">
  {#if app.isHost}
    <details open class="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-2">
      <summary class="cursor-pointer font-bold text-slate-200">👥 房间成员与角色分配 ({(app.roomMembers.approved || []).length})</summary>
      <div class="pt-1 space-y-1.5">
        {#each (app.roomMembers.approved || []) as m (m.id)}
          <div class="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 space-y-1">
            <div class="flex items-center justify-between gap-1.5">
              <span class="truncate text-slate-200">
                <span class="inline-block w-1.5 h-1.5 rounded-full mr-1 {m.online ? 'bg-emerald-400' : 'bg-slate-600'}" title={m.online ? '在线' : '离线'}></span>
                {m.role === 'host' ? '👑' : '🧑'} {m.nickname}{#if m.id === app.sessionId} <span class="text-[10px] text-slate-400">(我)</span>{/if}
              </span>
              {#if m.id !== app.sessionId}
                <div class="flex items-center gap-1 shrink-0">
                  <button type="button" onclick={() => setMemberRole(m.id, m.role === 'host' ? 'member' : 'host')} class="text-[10px] px-1.5 py-0.5 rounded bg-amber-600/20 text-amber-200 hover:bg-amber-600/40">{m.role === 'host' ? '降为成员' : '👑设管理'}</button>
                  <button type="button" onclick={() => { if (confirm(`确定移除成员【${m.nickname}】？`)) removeMember(m.id); }} class="text-[10px] px-1.5 py-0.5 rounded bg-rose-600/20 text-rose-300 hover:bg-rose-600/40">踢出</button>
                </div>
              {/if}
            </div>
            {#if m.role === 'member'}
              <div class="flex items-center justify-between gap-2 text-[11px]">
                <span class="text-slate-500">操控角色：</span>
                <select value={m.playerId || ''} onchange={(e) => assignMemberPlayer(m.id, e.target.value)} class="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-indigo-200">
                  <option value="">未分配</option>
                  {#each app.state.players as pl}<option value={pl.id}>{pl.avatar} {pl.name}</option>{/each}
                </select>
              </div>
            {/if}
          </div>
        {/each}
        <div class="pt-1.5 border-t border-slate-800 flex items-center justify-between gap-2 text-[11px]">
          <span class="text-slate-300">🔓 开放玩家自由改卡</span>
          <button type="button" onclick={() => dispatchAction('toggle_free_edit')} class="px-2 py-0.5 rounded-full border {app.state.allowFreeEdit ? 'bg-emerald-600/30 border-emerald-400 text-emerald-200' : 'bg-slate-800 border-slate-700 text-slate-400'}">{app.state.allowFreeEdit ? '已开放' : '仅管理员'}</button>
        </div>
        {#if !(app.roomMembers.approved || []).some(m => m.role === 'member')}
          <p class="text-[11px] text-slate-500">暂无其他联机成员；好友打开局域网地址申请并批准后，可在此分配角色。</p>
        {/if}
      </div>
    </details>
  {/if}

  <details open class="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-2">
    <summary class="cursor-pointer font-bold text-slate-200">🎲 快速属性检定</summary>
    <div class="grid grid-cols-5 gap-1 pt-2">
      {#each STAT_NAMES as st}<button onclick={() => dispatchAction('quick_roll', { playerId: app.activePlayerId, stat: st, dc: 12 })} class="py-1.5 rounded-lg bg-slate-800 text-slate-200">{st}</button>{/each}
    </div>
  </details>

  <details open class="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-2">
    <summary class="cursor-pointer font-bold text-slate-200">🧩 可组合规则 Mod（{app.state.mods?.length || 0} 已开启）</summary>
    <div class="pt-2 space-y-1.5">
      {#each Object.values(RULE_MODS) as mod}
        <button disabled={!app.isHost} onclick={() => dispatchAction('toggle_mod', { modId: mod.id })} class="w-full text-left p-2 rounded-lg border disabled:opacity-80 {app.state.mods?.includes(mod.id) ? 'bg-indigo-600/25 border-indigo-400' : 'bg-slate-950 border-slate-800'}">
          <span class="font-bold">{app.state.mods?.includes(mod.id) ? '☑' : '☐'} {mod.name}</span>
          <div class="mt-0.5 text-[11px] text-slate-400">{mod.desc}</div>
        </button>
      {/each}
    </div>
  </details>

  <details open class="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-2">
    <summary class="cursor-pointer font-bold text-slate-200">💰 队伍资源槽</summary>
    <div class="grid grid-cols-2 gap-1.5 pt-2">
      {#each Object.entries(app.state.resources || {}) as [key, val]}
        <div class="flex flex-col gap-1 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5" title={`${key}: ${val}`}>
          <span class="text-[11px] text-slate-400 leading-tight break-words">{key}</span>
          <div class="flex items-center justify-between gap-1">
            <button disabled={!app.isHost} onclick={() => dispatchAction('mod_resource', { key, delta: -1 })} class="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-slate-300 disabled:opacity-40">−</button>
            {#if app.isHost}
              <input type="number" step="any" value={val} onchange={(e) => dispatchAction('mod_resource', { key, setVal: Number(e.target.value) })} class="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-center font-mono text-[11px] text-slate-100" />
            {:else}
              <strong class="flex-1 text-center font-mono text-slate-100">{val}</strong>
            {/if}
            <button disabled={!app.isHost} onclick={() => dispatchAction('mod_resource', { key, delta: 1 })} class="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-slate-300 disabled:opacity-40">+</button>
          </div>
        </div>
      {/each}
    </div>
    {#if app.isHost}<div class="flex gap-1 pt-2"><input bind:value={resKey} placeholder="新资源" class="inp min-w-0" /><input type="number" step="any" bind:value={resValue} class="inp w-16" /><button title="添加资源" aria-label="添加资源" onclick={saveResource} class="inline-flex items-center justify-center rounded bg-indigo-600 hover:bg-indigo-500 px-2 text-white shrink-0"><svg viewBox="0 0 20 20" fill="currentColor" class="w-3.5 h-3.5" aria-hidden="true"><path d="M10.75 4.75a.75.75 0 0 0-1.5 0v4.5h-4.5a.75.75 0 0 0 0 1.5h4.5v4.5a.75.75 0 0 0 1.5 0v-4.5h4.5a.75.75 0 0 0 0-1.5h-4.5v-4.5Z"/></svg></button></div>{/if}
  </details>

  <details open class="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-2">
    <summary class="cursor-pointer font-bold text-slate-200">🎯 战役任务（最多三项）</summary>
    <div class="pt-2 space-y-2">
      {#each app.state.quests || [] as q (q.id)}
        <div class="rounded bg-slate-950 p-2 border border-slate-800 space-y-1">
          <div class="flex justify-between"><strong>{q.done ? '✅ ' : ''}{q.title}</strong><span>{q.progress}/{q.max}</span></div>
          <div class="h-1 bg-slate-700 rounded"><div class="h-1 rounded bg-emerald-500" style:width={`${q.progress / q.max * 100}%`}></div></div>
          {#if app.isHost}<div class="flex gap-2"><button onclick={() => dispatchAction('quest_progress', { id: q.id, delta: 1 })}>＋推进</button><button class="text-rose-300" onclick={() => dispatchAction('quest_remove', { id: q.id })}>删除</button></div>{/if}
        </div>
      {/each}
      {#if app.isHost && (app.state.quests || []).filter(q => !q.done).length < 3}<div class="flex gap-1"><input bind:value={questName} class="inp" placeholder="新任务目标" /><button title="添加任务" aria-label="添加任务" onclick={async () => { if (questName.trim() && await dispatchAction('quest_add', { title: questName })) questName = ''; }} class="inline-flex items-center justify-center px-2 bg-indigo-600 hover:bg-indigo-500 rounded text-white shrink-0"><svg viewBox="0 0 20 20" fill="currentColor" class="w-3.5 h-3.5" aria-hidden="true"><path d="M10.75 4.75a.75.75 0 0 0-1.5 0v4.5h-4.5a.75.75 0 0 0 0 1.5h4.5v4.5a.75.75 0 0 0 1.5 0v-4.5h4.5a.75.75 0 0 0 0-1.5h-4.5v-4.5Z"/></svg></button></div>{/if}
    </div>
  </details>

  <details open class="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-2">
    <summary class="cursor-pointer font-bold text-slate-200">⏳ 威胁 / 倒计时时钟</summary>
    <div class="pt-2 space-y-2">
      {#each app.state.clocks || [] as c (c.id)}
        <div class="rounded bg-slate-950 p-2 border border-slate-800 space-y-1">
          <div class="flex justify-between"><strong>{c.triggered ? '🚨' : '⏳'} {c.title}</strong><span>{c.progress}/{c.max}</span></div>
          <div class="h-1 bg-slate-700 rounded"><div class="h-1 rounded bg-rose-500" style:width={`${c.progress / c.max * 100}%`}></div></div>
          {#if app.isHost}<div class="flex gap-2"><button onclick={() => dispatchAction('clock_progress', { id: c.id, delta: 1 })}>＋推进</button><button onclick={() => dispatchAction('clock_remove', { id: c.id })} class="text-rose-300">删除</button></div>{/if}
        </div>
      {/each}
      {#if app.isHost}
        <input bind:value={clockName} class="inp" placeholder="时钟名（如：守卫警戒）" />
        <div class="flex gap-1"><input bind:value={clockEvent} class="inp" placeholder="满格触发事件" /><input type="number" min="2" max="12" bind:value={clockMax} class="inp w-16" /><button title="添加危机时钟" aria-label="添加危机时钟" onclick={async () => { if (clockName.trim() && await dispatchAction('clock_add', { title: clockName, max: clockMax, event: clockEvent })) clockName = ''; }} class="inline-flex items-center justify-center px-2 bg-indigo-600 hover:bg-indigo-500 rounded text-white shrink-0"><svg viewBox="0 0 20 20" fill="currentColor" class="w-3.5 h-3.5" aria-hidden="true"><path d="M10.75 4.75a.75.75 0 0 0-1.5 0v4.5h-4.5a.75.75 0 0 0 0 1.5h4.5v4.5a.75.75 0 0 0 1.5 0v-4.5h4.5a.75.75 0 0 0 0-1.5h-4.5v-4.5Z"/></svg></button></div>
      {/if}
    </div>
  </details>

  {#if app.state.pendingEvents?.length}<div class="rounded-xl bg-violet-950/30 border border-violet-500/40 p-3 space-y-1"><strong>🔔 待统筹事件</strong>{#each app.state.pendingEvents as ev}<div class="text-[11px] text-violet-200">• {ev}</div>{/each}</div>{/if}

  {#if app.state.mods?.includes('quantum_bag')}
    <details class="rounded-xl bg-slate-900 border border-slate-800 p-3">
      <summary class="font-bold cursor-pointer">🎒 每场景量子闪回（限 1 次）</summary>
      <div class="flex gap-1 pt-2"><input bind:value={flashback} placeholder="声明之前做过的准备" class="inp" /><button onclick={submitFlashback} class="bg-violet-600 px-2 rounded">提交</button></div>
    </details>
  {/if}

  <details class="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-2">
    <summary class="font-bold cursor-pointer">⏰ 定时事件</summary>
    {#each app.state.timedEvents || [] as te}<div class="text-[11px] py-1">{te.triggered ? '✅' : '⏰'} 第{te.triggerHour}h · {te.title}</div>{/each}
    {#if app.isHost}<div class="space-y-1"><input bind:value={teTitle} class="inp" placeholder="事件标题" /><input type="number" step="any" bind:value={teHour} class="inp" placeholder="触发小时（支持小数）" /><input bind:value={teDesc} class="inp" placeholder="事件说明" /><button title="添加定时事件" aria-label="添加定时事件" onclick={saveTimer} class="inline-flex items-center justify-center gap-1 bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 rounded text-white"><svg viewBox="0 0 20 20" fill="currentColor" class="w-3.5 h-3.5" aria-hidden="true"><path d="M10.75 4.75a.75.75 0 0 0-1.5 0v4.5h-4.5a.75.75 0 0 0 0 1.5h4.5v4.5a.75.75 0 0 0 1.5 0v-4.5h4.5a.75.75 0 0 0 0-1.5h-4.5v-4.5Z"/></svg><span>定时事件</span></button></div>{/if}
  </details>

  <details open class="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-2">
    <summary class="font-bold cursor-pointer">📜 世界纪事</summary>
    <div class="pt-2 space-y-1">
      <button onclick={generateAdventureChronicle} disabled={!app.isHost || app.dmBusy} class="text-emerald-300 disabled:opacity-50">📰 生成冒险手记</button>
      <ul class="max-h-36 overflow-y-auto text-slate-400">{#each app.state.notes || [] as nt}<li>• {nt}</li>{/each}</ul>
      {#if app.isHost}<div class="flex gap-1"><input bind:value={noteText} placeholder="添加纪事" class="inp" /><button title="添加世界纪事" aria-label="添加世界纪事" onclick={async () => { if (noteText.trim() && await dispatchAction('add_note', { text: noteText })) noteText = ''; }} class="inline-flex items-center justify-center bg-indigo-600 hover:bg-indigo-500 px-2 rounded text-white shrink-0"><svg viewBox="0 0 20 20" fill="currentColor" class="w-3.5 h-3.5" aria-hidden="true"><path d="M10.75 4.75a.75.75 0 0 0-1.5 0v4.5h-4.5a.75.75 0 0 0 0 1.5h4.5v4.5a.75.75 0 0 0 1.5 0v-4.5h4.5a.75.75 0 0 0 0-1.5h-4.5v-4.5Z"/></svg></button></div>{/if}
    </div>
  </details>

  {#if app.isHost && !app.spoilerFreeMode}<details class="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-2">
    <summary class="font-bold cursor-pointer text-violet-300">🤫 DM 私密纸条 / 上下文</summary>
    <div class="pt-2 space-y-2"><button onclick={() => (showScratchpad = !showScratchpad)}>{showScratchpad ? '隐藏纸条' : '展开纸条'}</button>
      {#if showScratchpad}<textarea value={app.state.dmScratchpad || ''} onchange={(e) => dispatchAction('set_scratchpad', { text: e.target.value })} class="inp" rows="3"></textarea>{/if}
      <button onclick={compactHistory} disabled={app.dmBusy} class="block rounded bg-indigo-600/30 px-2 py-1">🗜️ 压缩 AI 记忆</button>
    </div>
  </details>{/if}
</div>
