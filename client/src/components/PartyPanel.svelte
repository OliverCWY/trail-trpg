<script>
  import { resolveSkillPower } from '@engine/balance.mjs';
  import {
    app, STAT_NAMES, getCombatRules, setActivePlayer, dispatchAction,
    playerSlots, getEncumbrance, getEffectiveStatMod, getEffectiveAtk,
    getEffectiveDef, getEffectiveSpeed, getEffectiveMpCost, savePlayerToLibrary, showToast
  } from '@/lib/game.svelte.js';

  let { onOpenLibrary } = $props();
  let collapsedSkills = $state({});
  let expandedClues = $state({});

  let rs = $derived(getCombatRules(app.state));
  let hasStressMod = $derived((app.state.mods || []).includes('sanity_stress'));
  let pct = (c, m) => `${Math.max(0, Math.min(100, Math.round((c / Math.max(1, m)) * 100)))}%`;
  let fmtMod = (n) => (n >= 0 ? `+${n}` : String(n));
  let scopeLabel = (sc) => ({ single: '单体', splash: '扩散', aoe_enemies: '敌全', bounce: '弹射5段', ally_single: '友单', aoe_allies: '友全', self: '自身' }[sc] || sc);
  let hasTeammate = (pid) => (app.presenceMap[pid] || []).some(sid => sid !== app.sessionId);

  let charModal = $state({ open: false, playerId: '', form: { name: '', avatar: '', role: '', pos: '近身', maxHp: 100, maxMp: 40, atk: 18, def: 6, bio: '', mods: {} } });
  function openCharEdit(p) {
    charModal = { open: true, playerId: p.id, form: { name: p.name, avatar: p.avatar, role: p.role, pos: p.pos, maxHp: p.maxHp, maxMp: p.maxMp, atk: p.atk, def: p.def, bio: p.bio || '', mods: { ...p.mods } } };
  }
  async function saveCharEdit() {
    if (await dispatchAction('edit_player', { playerId: charModal.playerId, fields: charModal.form })) charModal.open = false;
  }

  const emptyStatMods = () => Object.fromEntries(STAT_NAMES.map(k => [k, 0]));
  let itemModal = $state({ open: false, isNew: true, playerId: '', itemId: '', form: { name: '', type: 'consumable', slots: 1, slotType: 'weapon', modAtk: 0, modDef: 0, modSpd: 0, statMods: emptyStatMods(), effHp: 35, effMp: 0, effRevive: false, note: '', locked: false } });
  function openItemModal(p, it = null) {
    const sm = emptyStatMods();
    if (it?.mods) for (const st of STAT_NAMES) sm[st] = Number(it.mods[st]) || 0;
    itemModal = {
      open: true, isNew: !it, playerId: p.id, itemId: it?.id || '',
      form: it
        ? {
            name: it.name || '',
            type: it.type || (it.dmJudged ? 'dm_judged' : 'consumable'),
            slots: it.slots ?? 1,
            slotType: it.slotType || 'weapon',
            modAtk: it.mods?.atk || 0,
            modDef: it.mods?.def || 0,
            modSpd: it.mods?.spd || it.mods?.['速度'] || 0,
            statMods: sm,
            effHp: it.effect?.hp ?? 0,
            effMp: it.effect?.mp ?? 0,
            effRevive: Boolean(it.effect?.revive),
            note: it.note || '',
            locked: Boolean(it.locked)
          }
        : { name: '', type: 'consumable', slots: 1, slotType: 'weapon', modAtk: 0, modDef: 0, modSpd: 0, statMods: emptyStatMods(), effHp: 35, effMp: 0, effRevive: false, note: '', locked: false }
    };
  }
  async function saveItem() {
    const f = itemModal.form;
    if (!f.name.trim()) return showToast('请输入物品名称');
    const item = { name: f.name.trim(), type: f.type, slots: f.slots, locked: f.locked, dmJudged: f.type === 'dm_judged', note: f.note.trim() };
    if (f.type === 'gear') {
      item.slotType = f.slotType;
      item.mods = {};
      if (f.modAtk) item.mods.atk = Number(f.modAtk);
      if (f.modDef) item.mods.def = Number(f.modDef);
      if (f.modSpd) item.mods.spd = Number(f.modSpd);
      for (const st of STAT_NAMES) { if (Number(f.statMods?.[st])) item.mods[st] = Number(f.statMods[st]); }
    }
    else if (f.type === 'consumable') { item.effect = { hp: f.effHp || 0, mp: f.effMp || 0, revive: Boolean(f.effRevive), actionCost: 0.9 }; }
    const ok = itemModal.isNew
      ? await dispatchAction('add_item', { playerId: itemModal.playerId, item })
      : await dispatchAction('update_item', { playerId: itemModal.playerId, itemId: itemModal.itemId, item });
    if (ok) itemModal.open = false;
  }

  let skillTab = $state('basic');
  let skillModal = $state({ open: false, isNew: true, playerId: '', form: { id: '', name: '', damageType: '物理', scalingStat: '力量', scope: 'single', archetype: '直伤', cost: 7, mult: 1.4, shieldVal: 0, counterCharges: 2, powerTier: '', advancePct: 0, applyDot: false, surface: '', customEffect: '', buffEnabled: false, buffTarget: 'self', buffName: '', buffStat: 'atk', buffDelta: 3, buffTurns: 2, actionCost: 1.1, toughnessDmg: 20, tauntForce: '', desc: '' } });
  function openSkillModal(p, sk) {
    skillTab = 'basic';
    const bb = sk?.bonusBuff || null;
    skillModal = {
      open: true, isNew: !sk, playerId: p.id,
      form: sk
        ? {
            damageType: sk.damageType || sk.element || '物理', scalingStat: sk.scalingStat || '力量', archetype: sk.archetype || '直伤',
            toughnessDmg: sk.toughnessDmg ?? 20, tauntForce: sk.tauntForce || '',
            shieldVal: sk.shieldVal ?? 0,
            counterCharges: sk.counterCharges ?? (sk.archetype === '反击' ? 2 : 0),
            ...sk,
            powerTier: sk.powerTier ?? '',
            advancePct: Math.round((Number(sk.advancePct) || 0) * 100),
            applyDot: Boolean(sk.applyDot),
            surface: sk.surface || '',
            customEffect: sk.customEffect || '',
            buffEnabled: Boolean(bb?.name),
            buffTarget: bb?.target || 'self',
            buffName: bb?.name || '',
            buffStat: bb?.stat || 'atk',
            buffDelta: bb?.delta ?? 3,
            buffTurns: bb?.turns ?? 2
          }
        : { id: '', name: '', damageType: rs.elements[0], scalingStat: '力量', scope: 'single', archetype: '直伤', cost: 7, mult: 1.4, shieldVal: 0, counterCharges: 2, powerTier: '', advancePct: 0, applyDot: false, surface: '', customEffect: '', buffEnabled: false, buffTarget: 'self', buffName: '', buffStat: 'atk', buffDelta: 3, buffTurns: 2, actionCost: 1.1, toughnessDmg: 20, tauntForce: '', desc: '' }
    };
  }
  async function castOutOfCombat(p, sk) {
    let targetId = p.id;
    if (sk.scope === 'ally_single' && app.state.players.length > 1) {
      const injured = [...app.state.players].filter(x => x.hp > 0).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      targetId = injured?.id || p.id;
    }
    await dispatchAction('cast_skill_out_of_combat', { playerId: p.id, skillId: sk.id, targetId });
  }
  async function saveSkill() {
    if (!skillModal.form.name.trim()) return showToast('请输入技能名称');
    const f = skillModal.form;
    const payload = {
      ...f,
      powerTier: f.powerTier === '' || f.powerTier === null ? null : Number(f.powerTier),
      advancePct: (Number(f.advancePct) || 0) / 100,
      applyDot: Boolean(f.applyDot),
      surface: f.surface || '',
      customEffect: String(f.customEffect || '').trim(),
      bonusBuff: f.buffEnabled && f.buffName.trim()
        ? { target: f.buffTarget, name: f.buffName.trim(), stat: f.buffStat, delta: Number(f.buffDelta) || 0, turns: Number(f.buffTurns) || 2 }
        : null
    };
    if (await dispatchAction('save_skill', { playerId: skillModal.playerId, isNew: skillModal.isNew, skill: payload })) skillModal.open = false;
  }
</script>

<div class="space-y-3">
  <div class="flex items-center justify-between gap-1">
    <h2 class="text-sm font-bold text-slate-200">👥 小队 ({app.state.players.length}/6)</h2>
    <div class="flex gap-1">
      <button title="新增队员" aria-label="新增队员" onclick={() => dispatchAction('add_player', { player: { name: `新冒险者 ${app.state.players.length + 1}`, role: '游历者', avatar: '🧭', pos: '近身' } })} disabled={app.state.players.length >= 6} class="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border border-emerald-500/40 disabled:opacity-40"><svg viewBox="0 0 20 20" fill="currentColor" class="w-3.5 h-3.5" aria-hidden="true"><path d="M10.75 4.75a.75.75 0 0 0-1.5 0v4.5h-4.5a.75.75 0 0 0 0 1.5h4.5v4.5a.75.75 0 0 0 1.5 0v-4.5h4.5a.75.75 0 0 0 0-1.5h-4.5v-4.5Z"/></svg></button>
      <button onclick={onOpenLibrary} class="text-[11px] px-2 py-1 rounded-lg bg-indigo-600/20 text-indigo-300 border border-indigo-500/40">📚 角色库</button>
    </div>
  </div>

  {#each app.state.players as p (p.id)}
    <div class="rounded-xl border p-3 transition space-y-2.5 {app.activePlayerId === p.id ? 'bg-slate-900 border-indigo-500' : 'bg-slate-900/60 border-slate-800'}">
      <div class="flex items-start justify-between gap-2">
        <button type="button" onclick={() => setActivePlayer(p.id)} class="flex items-center gap-2 min-w-0 text-left">
          <span class="text-2xl">{p.avatar || '🧑'}</span>
          <div class="min-w-0">
            <div class="font-bold text-sm text-slate-100 truncate">{p.name}</div>
            <div class="text-[11px] text-slate-400 truncate">{p.role} · {p.pos}</div>
          </div>
        </button>
        <div class="flex flex-col items-end gap-1 shrink-0">
          <div class="flex items-center gap-1">
            <button onclick={() => openCharEdit(p)} class="text-[11px] px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300">✏️</button>
            {#if app.state.players.length > 1}
              <button onclick={() => { if (confirm(`移除【${p.name}】？`)) dispatchAction('remove_player', { playerId: p.id }); }} class="text-[11px] px-1.5 py-0.5 rounded bg-slate-800 hover:bg-rose-600/40 text-slate-400">✕</button>
            {/if}
            {#if app.activePlayerId === p.id}
              <span class="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">🟢 我</span>
            {:else}
              <button onclick={() => setActivePlayer(p.id)} class="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 hover:bg-indigo-600 hover:text-white">操控</button>
            {/if}
          </div>
          {#if hasTeammate(p.id)}<span class="text-[10px] px-1.5 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-500/40">🔵 队友选角</span>{/if}
        </div>
      </div>

      {#if p.hp <= 0}
        <div class="p-2 rounded-lg bg-rose-950/60 border border-rose-500/50 flex items-center justify-between text-xs">
          <span class="text-rose-200 font-bold">💀 濒死倒地</span>
          <button onclick={() => dispatchAction('second_wind', { playerId: p.id })} class="px-2.5 py-1 rounded bg-rose-600 text-white font-bold">❤️‍🩹 强撑起身 (背1格旧伤)</button>
        </div>
      {/if}

      <div class="grid grid-cols-2 gap-2 text-xs">
        <div>
          <div class="flex justify-between text-[11px] mb-0.5"><span class="text-rose-300">HP {#if p.shield}<span class="text-amber-300">(+{p.shield}盾)</span>{/if}</span><span class="font-mono">{p.hp}/{p.maxHp}</span></div>
          <div class="h-1.5 bg-slate-800 rounded-full overflow-hidden"><div class="h-full bg-rose-500 transition-all" style="width:{pct(p.hp, p.maxHp)}"></div></div>
        </div>
        <div>
          <div class="flex justify-between text-[11px] mb-0.5"><span class="text-sky-300">MP</span><span class="font-mono">{p.mp}/{p.maxMp}</span></div>
          <div class="h-1.5 bg-slate-800 rounded-full overflow-hidden"><div class="h-full bg-sky-500 transition-all" style="width:{pct(p.mp, p.maxMp)}"></div></div>
        </div>
      </div>

      {#if hasStressMod}
        <div class="text-[11px]">
          <div class="flex justify-between text-violet-300 mb-0.5"><span>🧠 压力值</span><span class="font-mono">{p.stress || 0}/100</span></div>
          <div class="h-1 bg-slate-800 rounded-full overflow-hidden"><div class="h-full bg-violet-500" style="width:{p.stress || 0}%"></div></div>
        </div>
      {/if}

      <div class="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-300">
        <span class="px-1.5 py-0.5 rounded bg-slate-800">⚔️攻 {getEffectiveAtk(p)}</span>
        <span class="px-1.5 py-0.5 rounded bg-slate-800">🛡️防 {getEffectiveDef(p)}</span>
        <span class="px-1.5 py-0.5 rounded bg-slate-800">⚡速 {getEffectiveSpeed(p)}</span>
        <span class="px-1.5 py-0.5 rounded border border-slate-700 bg-slate-800">{getEncumbrance(p).label} ({playerSlots(p)}/10，超重上限13)</span>
        {#if p.stacks}<span class="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">🌟叠层 {p.stacks}/3</span>{/if}
      </div>

      <div class="grid grid-cols-5 gap-1 text-center">
        {#each STAT_NAMES as st}
          <div class="bg-slate-950/80 border border-slate-800 rounded-lg py-1">
            <div class="text-[10px] text-slate-400">{st}</div>
            <div class="text-xs font-mono font-bold mt-0.5 {getEffectiveStatMod(p, st) > 0 ? 'text-emerald-300' : getEffectiveStatMod(p, st) < 0 ? 'text-rose-400' : 'text-slate-300'}">{fmtMod(getEffectiveStatMod(p, st))}</div>
          </div>
        {/each}
      </div>

      {#if p.privateClues?.length && (!app.spoilerFreeMode || p.id === app.activePlayerId)}
        <div class="p-2 rounded-lg bg-violet-950/40 border border-violet-500/40 text-[11px] text-violet-200 space-y-1">
          <div class="flex items-center justify-between gap-2">
            <button type="button" onclick={() => (expandedClues[p.id] = !(expandedClues[p.id] ?? p.privateClues.length <= 2))} class="font-bold text-left hover:text-white">
              {(expandedClues[p.id] ?? p.privateClues.length <= 2) ? '▼' : '▶'} 🕵️ 私密线索 ({p.privateClues.length})
            </button>
            {#if app.isHost || p.id === app.activePlayerId}
              <button type="button" onclick={() => { if (confirm(`清空【${p.name}】的全部私密线索？`)) dispatchAction('remove_private_clue', { playerId: p.id, clearAll: true }); }} class="text-[10px] text-violet-300/80 hover:text-rose-300 shrink-0">清空</button>
            {/if}
          </div>
          {#if (expandedClues[p.id] ?? p.privateClues.length <= 2)}
            <div class="max-h-32 overflow-y-auto space-y-1 pt-0.5">
              {#each p.privateClues as cl, idx}
                <div class="flex items-start justify-between gap-1.5 group">
                  <span class="break-words">• {cl}</span>
                  {#if app.isHost || p.id === app.activePlayerId}
                    <button type="button" title="删除此线索" onclick={() => dispatchAction('remove_private_clue', { playerId: p.id, index: idx })} class="text-violet-400/70 hover:text-rose-400 shrink-0 px-0.5">✕</button>
                  {/if}
                </div>
              {/each}
            </div>
          {/if}
        </div>
      {/if}

      <div class="pt-1.5 border-t border-slate-800/80 space-y-1.5">
        <div class="flex items-center justify-between text-[11px]">
          <button onclick={() => (collapsedSkills[p.id] = !collapsedSkills[p.id])} class="font-semibold text-slate-300">{collapsedSkills[p.id] ? '▶' : '▼'} ⚡ 技能 ({(p.skills || []).length})</button>
          <div class="flex gap-2">
            <button title="新增技能" aria-label="新增技能" onclick={() => openSkillModal(p, null)} class="inline-flex items-center justify-center w-5 h-5 rounded bg-indigo-600/25 hover:bg-indigo-600/45 text-indigo-300"><svg viewBox="0 0 20 20" fill="currentColor" class="w-3.5 h-3.5" aria-hidden="true"><path d="M10.75 4.75a.75.75 0 0 0-1.5 0v4.5h-4.5a.75.75 0 0 0 0 1.5h4.5v4.5a.75.75 0 0 0 1.5 0v-4.5h4.5a.75.75 0 0 0 0-1.5h-4.5v-4.5Z"/></svg></button>
            <button onclick={() => savePlayerToLibrary(p)} class="text-emerald-400 hover:text-emerald-300">💾 存库</button>
          </div>
        </div>
        {#if !collapsedSkills[p.id]}
        {#each (p.skills || []) as sk, idx (sk.id)}
          <div class="flex items-center justify-between gap-1 bg-slate-950/60 border border-slate-800/80 rounded-lg px-2 py-1 text-[11px]">
            <div class="min-w-0 truncate">
              <span class="font-medium text-slate-200">{sk.name}</span>
              <span class="text-slate-400 ml-1">{sk.damageType || sk.element}/{sk.scalingStat || '力量'}·{scopeLabel(sk.scope)}·{getEffectiveMpCost(p, resolveSkillPower(sk).cost)}MP</span>
              {#if sk.shieldVal}<span class="ml-1 text-amber-300">🛡️{sk.shieldVal}</span>{/if}
              {#if sk.tauntForce}<span class="ml-1 text-rose-300">🧲强嘲</span>{/if}
              {#if sk.archetype && rs.hasToughness}<span class="ml-1 text-sky-300">[{sk.archetype}]</span>{/if}
            </div>
            <div class="flex gap-1 shrink-0 items-center">
              {#if !app.state.combat.active}
                <button type="button" title="战斗外施放技能" disabled={app.dmBusy || p.hp <= 0 || p.mp < getEffectiveMpCost(p, resolveSkillPower(sk).cost) || (!app.isHost && p.id !== app.activePlayerId)} onclick={() => castOutOfCombat(p, sk)} class="text-[10px] px-1.5 py-0.5 rounded bg-emerald-600/25 hover:bg-emerald-600/45 text-emerald-200 disabled:opacity-40">✨施放</button>
              {/if}
              <button disabled={!app.isHost} onclick={() => dispatchAction('reorder_skill', { playerId: p.id, skillId: sk.id, direction: 'up' })} class="text-slate-400" aria-label="技能上移">↑</button>
              <button disabled={!app.isHost} onclick={() => dispatchAction('reorder_skill', { playerId: p.id, skillId: sk.id, direction: 'down' })} class="text-slate-400" aria-label="技能下移">↓</button>
              <button onclick={() => openSkillModal(p, sk)} class="text-slate-400 hover:text-indigo-300">✏️</button>
              <button onclick={() => dispatchAction('delete_skill', { playerId: p.id, skillId: sk.id })} class="text-slate-400 hover:text-rose-400">🗑️</button>
            </div>
          </div>
        {/each}
        {/if}

        <div class="flex items-center justify-between text-[11px] pt-1">
          <span class="font-semibold text-slate-300">🎒 背包与装备 ({playerSlots(p)}/10 · 上限13)</span>
          <button disabled={!app.isHost && p.id !== app.activePlayerId} title="添加物品到背包" aria-label="添加物品到背包" onclick={() => openItemModal(p)} class="inline-flex items-center justify-center w-5 h-5 rounded bg-indigo-600/25 hover:bg-indigo-600/45 text-indigo-300 disabled:opacity-40"><svg viewBox="0 0 20 20" fill="currentColor" class="w-3.5 h-3.5" aria-hidden="true"><path d="M10.75 4.75a.75.75 0 0 0-1.5 0v4.5h-4.5a.75.75 0 0 0 0 1.5h4.5v4.5a.75.75 0 0 0 1.5 0v-4.5h4.5a.75.75 0 0 0 0-1.5h-4.5v-4.5Z"/></svg></button>
        </div>
        {#each (p.items || []) as it (it.id)}
          <div class="flex items-center justify-between gap-1 bg-slate-950/60 border rounded-lg px-2 py-1 text-[11px] {it.equipped ? 'border-emerald-500/40' : 'border-slate-800'}">
            <div class="min-w-0 truncate">
              {#if it.equipped}<span class="text-emerald-400 mr-1">[已装]</span>{/if}
              <span class="text-slate-200">{it.name}</span>
              <span class="text-slate-500 ml-1">({it.slots}格)</span>
              {#if it.dmJudged || it.type === 'dm_judged'}<span class="ml-1 text-violet-300">🎲DM</span>{/if}
              {#if it.locked}<span class="ml-1 text-amber-400">🔒</span>{/if}
            </div>
            <div class="flex gap-1 shrink-0">
              {#if it.type === 'gear'}
                <button disabled={app.dmBusy || (!app.isHost && p.id !== app.activePlayerId)} onclick={() => dispatchAction('toggle_equip', { playerId: p.id, itemId: it.id })} class="text-[10px] px-1.5 py-0.5 rounded bg-indigo-600/25 hover:bg-indigo-600/40 text-indigo-200 disabled:opacity-40">{it.equipped ? '卸下' : '装备'}</button>
              {:else}
                <button disabled={app.dmBusy || (!app.isHost && p.id !== app.activePlayerId)} onclick={() => dispatchAction('use_item', { playerId: p.id, itemId: it.id })} class="text-[10px] px-1.5 py-0.5 rounded bg-emerald-600/25 text-emerald-200">使用</button>
              {/if}
              <button disabled={!app.isHost && p.id !== app.activePlayerId} title="编辑物品" onclick={() => openItemModal(p, it)} class="text-[10px] px-1 text-slate-400 hover:text-indigo-300 disabled:opacity-40">✏️</button>
              {#if !it.locked}<button title="丢弃到当前地图地面" onclick={() => dispatchAction('remove_item', { playerId: p.id, itemId: it.id })} class="text-slate-500 hover:text-rose-400">✕</button>{/if}
            </div>
          </div>
        {/each}
      </div>
    </div>
  {/each}
</div>

{#if charModal.open}
  <div class="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog">
    <div class="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-lg max-h-[88dvh] overflow-y-auto p-4 space-y-3 text-xs">
      <h3 class="font-bold text-sm text-slate-100">✏️ 编辑角色卡</h3>
      <div class="grid grid-cols-2 gap-2">
        <label><span class="text-slate-400">名称</span><input bind:value={charModal.form.name} class="inp mt-1" /></label>
        <label><span class="text-slate-400">头像 Emoji</span><input bind:value={charModal.form.avatar} class="inp mt-1" /></label>
        <label><span class="text-slate-400">职业</span><input bind:value={charModal.form.role} class="inp mt-1" /></label>
        <label><span class="text-slate-400">站位</span><select bind:value={charModal.form.pos} class="inp mt-1"><option value="近身">近身</option><option value="远处">远处</option><option value="掩体">掩体</option></select></label>
        <label><span class="text-slate-400">HP上限</span><input type="number" bind:value={charModal.form.maxHp} class="inp mt-1" /></label>
        <label><span class="text-slate-400">MP上限</span><input type="number" bind:value={charModal.form.maxMp} class="inp mt-1" /></label>
        <label><span class="text-slate-400">攻击</span><input type="number" bind:value={charModal.form.atk} class="inp mt-1" /></label>
        <label><span class="text-slate-400">防御</span><input type="number" bind:value={charModal.form.def} class="inp mt-1" /></label>
        <div class="col-span-2 grid grid-cols-5 gap-1.5">{#each STAT_NAMES as st}<label class="text-center"><span class="text-[11px] text-slate-400">{st}</span><input type="number" step="any" bind:value={charModal.form.mods[st]} class="inp mt-1 text-center" /></label>{/each}</div>
      </div>
      <div class="flex justify-end gap-2 pt-2"><button onclick={() => (charModal.open = false)} class="px-3 py-1.5 rounded-lg bg-slate-800">取消</button><button onclick={saveCharEdit} class="px-4 py-1.5 rounded-lg bg-indigo-600 text-white font-bold">保存</button></div>
    </div>
  </div>
{/if}

{#if itemModal.open}
  <div class="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog">
    <div class="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md max-h-[88dvh] overflow-y-auto p-4 space-y-3 text-xs">
      <h3 class="font-bold text-sm text-slate-100">{itemModal.isNew ? "🎒 添加物品 / 装备" : "✏️ 编辑物品 / 装备"}</h3>
      <div class="grid grid-cols-2 gap-2">
        <label class="col-span-2"><span class="text-slate-400">物品名称</span><input bind:value={itemModal.form.name} class="inp mt-1" /></label>
        <label><span class="text-slate-400">类型</span><select bind:value={itemModal.form.type} class="inp mt-1"><option value="gear">🛡️ 装备</option><option value="consumable">🧪 消耗品</option><option value="dm_judged">🎲 DM现场裁定</option></select></label>
        <label><span class="text-slate-400">格数</span><input type="number" min="0" max="6" bind:value={itemModal.form.slots} class="inp mt-1" /></label>
        {#if itemModal.form.type === 'gear'}
          <label><span class="text-slate-400">槽位</span><select bind:value={itemModal.form.slotType} class="inp mt-1"><option value="weapon">武器</option><option value="armor">护甲</option><option value="accessory">饰品</option><option value="none">不限</option></select></label>
          <label><span class="text-slate-400">速度+</span><input type="number" step="any" bind:value={itemModal.form.modSpd} class="inp mt-1" /></label>
          <label><span class="text-slate-400">攻击+</span><input type="number" step="any" bind:value={itemModal.form.modAtk} class="inp mt-1" /></label>
          <label><span class="text-slate-400">防御+</span><input type="number" step="any" bind:value={itemModal.form.modDef} class="inp mt-1" /></label>
          <div class="col-span-2 grid grid-cols-5 gap-1">
            {#each STAT_NAMES as st}<label class="text-center"><span class="text-[10px] text-slate-400">{st}+</span><input type="number" step="any" bind:value={itemModal.form.statMods[st]} class="inp mt-0.5 text-center px-1 py-1 text-xs" /></label>{/each}
          </div>
        {:else if itemModal.form.type === 'consumable'}
          <label><span class="text-slate-400">回HP</span><input type="number" bind:value={itemModal.form.effHp} class="inp mt-1" /></label>
          <label><span class="text-slate-400">回MP</span><input type="number" bind:value={itemModal.form.effMp} class="inp mt-1" /></label>
          <label class="col-span-2 flex items-center gap-2"><input type="checkbox" bind:checked={itemModal.form.effRevive} /><span>🍳 复活道具（可拉起 0 HP 倒地队友或自己）</span></label>
        {/if}
        <label class="col-span-2"><span class="text-slate-400">备注</span><input bind:value={itemModal.form.note} class="inp mt-1" /></label>
        <label class="col-span-2 flex items-center gap-2"><input type="checkbox" bind:checked={itemModal.form.locked} /><span>不可丢弃</span></label>
      </div>
      <div class="flex justify-end gap-2 pt-2"><button onclick={() => (itemModal.open = false)} class="px-3 py-1.5 rounded-lg bg-slate-800">取消</button><button onclick={saveItem} class="px-4 py-1.5 rounded-lg bg-indigo-600 text-white font-bold">{itemModal.isNew ? "放入背包" : "保存修改"}</button></div>
    </div>
  </div>
{/if}

{#if skillModal.open}
  <div class="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog">
    <div class="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md max-h-[88dvh] overflow-y-auto p-4 space-y-3 text-xs">
      <div class="flex items-center justify-between gap-2">
        <h3 class="font-bold text-sm text-slate-100">{skillModal.isNew ? '新增技能' : '编辑技能'}</h3>
        <button type="button" onclick={() => (skillModal.open = false)} class="text-slate-400 hover:text-white">✕</button>
      </div>
      <div class="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800 text-[11px]">
        <button type="button" onclick={() => (skillTab = 'basic')} class="py-1.5 rounded-lg font-medium transition {skillTab === 'basic' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'}">📋 基础数值</button>
        <button type="button" onclick={() => (skillTab = 'special')} class="py-1.5 rounded-lg font-medium transition {skillTab === 'special' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'}">✨ 特效与Buff</button>
        <button type="button" onclick={() => (skillTab = 'advanced')} class="py-1.5 rounded-lg font-medium transition {skillTab === 'advanced' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'}">⚙️ 高级JSON</button>
      </div>

      {#if skillTab === 'basic'}
        <div class="grid grid-cols-2 gap-2">
          <label class="col-span-2"><span class="text-slate-400">技能名</span><input bind:value={skillModal.form.name} class="inp mt-1" /></label>
          <label><span class="text-slate-400">伤害属性</span><select bind:value={skillModal.form.damageType} class="inp mt-1">{#each rs.elements as el}<option value={el}>{el}</option>{/each}</select></label>
          <label><span class="text-slate-400">缩放属性</span><select bind:value={skillModal.form.scalingStat} class="inp mt-1">{#each STAT_NAMES as st}<option value={st}>{st}</option>{/each}</select></label>
          <label><span class="text-slate-400">范围</span><select bind:value={skillModal.form.scope} class="inp mt-1"><option value="single">敌方单体 (2.0×)</option><option value="splash">敌方扩散 (1.45+0.8×)</option><option value="aoe_enemies">敌方全体 (0.82×)</option><option value="bounce">敌方弹射 (5段随机)</option><option value="ally_single">友方单体</option><option value="aoe_allies">友方全体</option><option value="self">自身</option></select></label>
          {#if rs.hasToughness}
            <label><span class="text-slate-400">流派体系</span><select bind:value={skillModal.form.archetype} class="inp mt-1">{#each rs.archetypes as ar}<option value={ar}>{ar}</option>{/each}</select></label>
          {:else}
            <label><span class="text-slate-400">强度档位 (1~4)</span><input type="number" step="0.5" min="0.5" max="4" placeholder="留空则手动" bind:value={skillModal.form.powerTier} class="inp mt-1" /></label>
          {/if}
          <label><span class="text-slate-400">耗蓝 (MP)</span><input type="number" bind:value={skillModal.form.cost} class="inp mt-1" /></label>
          <label><span class="text-slate-400">倍率</span><input type="number" step="0.1" bind:value={skillModal.form.mult} class="inp mt-1" /></label>
          <label><span class="text-slate-400">行动值倍率</span><input type="number" min="0.8" max="1.6" step="0.1" bind:value={skillModal.form.actionCost} class="inp mt-1" /></label>
          {#if rs.hasToughness}
            <label><span class="text-slate-400">削韧值</span><input type="number" min="0" max="50" bind:value={skillModal.form.toughnessDmg} class="inp mt-1" /></label>
          {:else}
            <label><span class="text-slate-400">基础护盾值</span><input type="number" min="0" max="200" bind:value={skillModal.form.shieldVal} class="inp mt-1" /></label>
          {/if}
          <label class="col-span-2"><span class="text-slate-400">技能描述</span><input bind:value={skillModal.form.desc} class="inp mt-1" /></label>
        </div>
      {:else if skillTab === 'special'}
        <div class="grid grid-cols-2 gap-2">
          <label><span class="text-slate-400">🛡️ 基础护盾值</span><input type="number" min="0" max="200" bind:value={skillModal.form.shieldVal} class="inp mt-1" /></label>
          <label><span class="text-slate-400">🧲 强制嘲讽</span><select bind:value={skillModal.form.tauntForce} class="inp mt-1"><option value="">无</option><option value="single">锁定单体 (2动)</option><option value="all">锁定全体 (2动)</option></select></label>
          {#if skillModal.form.archetype === '反击'}
            <label><span class="text-slate-400">⚔️ 反击次数上限</span><input type="number" min="1" max="6" bind:value={skillModal.form.counterCharges} class="inp mt-1" /></label>
          {/if}
          {#if skillModal.form.archetype === '召唤'}
            <label><span class="text-slate-400">🤖 召唤物名称</span><input bind:value={skillModal.form.summonName} class="inp mt-1" /></label>
            <label><span class="text-slate-400">召唤属性</span><select bind:value={skillModal.form.summonElement} class="inp mt-1">{#each rs.elements as el}<option value={el}>{el}</option>{/each}</select></label>
          {/if}
          <label><span class="text-slate-400">强度档位 (可选1~4)</span><input type="number" step="0.5" min="0.5" max="4" placeholder="留空则手动" bind:value={skillModal.form.powerTier} class="inp mt-1" /></label>
          <label><span class="text-slate-400">拉条/推条 %</span><input type="number" step="5" min="-60" max="60" bind:value={skillModal.form.advancePct} class="inp mt-1" /></label>
          <label class="col-span-2 flex items-center gap-2"><input type="checkbox" bind:checked={skillModal.form.applyDot} /><span>☠️ 附带 2 回合 DoT（重复施加时 1.15× 引爆）</span></label>
          <div class="col-span-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2 space-y-1.5">
            <label class="flex items-center gap-2 font-medium text-emerald-300"><input type="checkbox" bind:checked={skillModal.form.buffEnabled} /><span>✨ 附带队友/自身 Buff</span></label>
            {#if skillModal.form.buffEnabled}
              <div class="grid grid-cols-2 gap-1.5">
                <select bind:value={skillModal.form.buffTarget} class="inp"><option value="self">自身</option><option value="ally_single">友方单体</option><option value="aoe_allies">友方全体</option></select>
                <input bind:value={skillModal.form.buffName} placeholder="Buff 名称（如 战吼）" class="inp" />
                <select bind:value={skillModal.form.buffStat} class="inp"><option value="atk">攻击</option><option value="def">防御</option><option value="spd">速度</option>{#each STAT_NAMES as st}<option value={st}>{st}</option>{/each}</select>
                <div class="grid grid-cols-2 gap-1"><input type="number" bind:value={skillModal.form.buffDelta} placeholder="数值" class="inp" /><input type="number" min="1" max="5" bind:value={skillModal.form.buffTurns} placeholder="回合" class="inp" /></div>
              </div>
            {/if}
          </div>
          <label class="col-span-2"><span class="text-slate-400">🎭 自定义效果（非空则施放时暂停战斗唤醒 DM 裁定）</span><input bind:value={skillModal.form.customEffect} placeholder="例如：震碎敌方武器或改变地形" class="inp mt-1" /></label>
        </div>
      {:else}
        <div class="space-y-2">
          <label class="block"><span class="text-slate-400">效果组合（JSON 数组；空表示使用经典流派规则）</span><textarea value={JSON.stringify(skillModal.form.effects || [], null, 2)} onchange={(e) => { try { skillModal.form.effects = JSON.parse(e.target.value); } catch { showToast('效果 JSON 无效，未保存本次修改'); } }} rows="4" class="inp mt-1 font-mono text-xs" placeholder={'[{"type":"shield","base":16}]'}></textarea></label>
          <label class="block"><span class="text-slate-400">触发器（JSON 数组，onAllyAttack/onBreak/onCounter/onDotTick）</span><textarea value={JSON.stringify(skillModal.form.triggers || [], null, 2)} onchange={(e) => { try { skillModal.form.triggers = JSON.parse(e.target.value); } catch { showToast('触发器 JSON 无效'); } }} rows="3" class="inp mt-1 font-mono text-xs"></textarea></label>
        </div>
      {/if}

      <div class="flex justify-end gap-2 pt-2"><button onclick={() => (skillModal.open = false)} class="px-3 py-1.5 rounded-lg bg-slate-800">取消</button><button onclick={saveSkill} class="px-4 py-1.5 rounded-lg bg-indigo-600 text-white font-bold">保存</button></div>
    </div>
  </div>
{/if}
