<script>
  import { DIFFICULTIES } from '@engine/encounters.mjs';
  import { BALANCE, isLivingHostile, resolveSkillPower } from '@engine/balance.mjs';
  import { flip } from 'svelte/animate';
  import { onDestroy } from 'svelte';
  import { marked } from 'marked';
  import DOMPurify from 'dompurify';
  marked.setOptions({ breaks: true, gfm: true });
  const renderMd = (t) => DOMPurify.sanitize(marked.parse(String(t || '')));
  import { app, getCombatRules, getCurrentCombatActor, dispatchAction, getEffectiveMpCost, calcMeleeBypassChance, settleCombatWithDm, callAiDm } from '@/lib/game.svelte.js';

  let { onOpenHistory, onGoStory } = $props();
  // Only presentation is delayed: server state is already authoritative.
  // HP/shield bars stay at pre-hit values during the hit/float animation and drop when the animation finishes!
  const pendingTurnEvents = [];
  let eventTimer = null;
  let playing = false;
  let activeEvent = $state(null);
  let activeTarget = $state('');
  let displayStats = $state({});
  const eventDelayMs = 520;

  function shownHp(unit) {
    if (!unit) return 0;
    return displayStats[unit.id]?.hp ?? unit.hp ?? 0;
  }
  function shownShield(unit) {
    if (!unit) return 0;
    return displayStats[unit.id]?.shield ?? unit.shield ?? 0;
  }

  function applyEventToDisplay(ev) {
    if (!ev?.targetId) return;
    const cur = displayStats[ev.targetId];
    if (!cur) return;
    const next = { ...cur };
    if (ev.kind === 'damage') {
      next.hp = Math.max(0, next.hp - (Number(ev.hpLost) || 0));
      next.shield = Math.max(0, next.shield - (Number(ev.shieldAbsorbed) || 0));
    } else if (ev.kind === 'heal') {
      next.hp = next.hp + (Number(ev.heal) || 0);
    } else if (ev.kind === 'shield') {
      next.shield = next.shield + (Number(ev.shieldGained) || 0);
    }
    displayStats = { ...displayStats, [ev.targetId]: next };
  }

  function playNextEvent() {
    const next = pendingTurnEvents.shift();
    if (!next) {
      playing = false;
      activeTarget = '';
      displayStats = {};
      return;
    }
    playing = true;
    activeEvent = next;
    activeTarget = next.targetId || '';
    eventTimer = setTimeout(() => {
      applyEventToDisplay(next);
      activeTarget = '';
      playNextEvent();
    }, eventDelayMs);
  }

  $effect(() => {
    const c = app.state.combat;
    const seq = c?.eventSeq || 0;
    if ((c?.battleId || '') !== app.combatObservedBattleId) {
      app.combatObservedBattleId = c?.battleId || '';
      app.combatEventCursor = 0; pendingTurnEvents.length = 0;
      if (eventTimer) clearTimeout(eventTimer);
      playing = false; activeEvent = null; activeTarget = ''; displayStats = {};
    }
    if (seq > app.combatEventCursor) {
      const events = (c.turnEvents || []).filter(e => e.seq > app.combatEventCursor);
      app.combatEventCursor = seq;
      // Reconstruct pre-animation HP/shield snapshot by reversing queued numeric events from authoritative units
      const allQueued = [...(activeEvent ? [activeEvent] : []), ...pendingTurnEvents, ...events];
      const snap = {};
      for (const u of (c.units || [])) {
        snap[u.id] = { hp: u.hp ?? 0, shield: u.shield ?? 0 };
      }
      for (let i = allQueued.length - 1; i >= 0; i--) {
        const ev = allQueued[i];
        if (!ev?.targetId || !snap[ev.targetId]) continue;
        if (ev.kind === 'damage') {
          snap[ev.targetId].hp += (Number(ev.hpLost) || 0);
          snap[ev.targetId].shield += (Number(ev.shieldAbsorbed) || 0);
        } else if (ev.kind === 'heal') {
          snap[ev.targetId].hp = Math.max(0, snap[ev.targetId].hp - (Number(ev.heal) || 0));
        } else if (ev.kind === 'shield') {
          snap[ev.targetId].shield = Math.max(0, snap[ev.targetId].shield - (Number(ev.shieldGained) || 0));
        }
      }
      if (!playing) displayStats = snap;
      pendingTurnEvents.push(...events);
      if (!playing) playNextEvent();
    }
  });

  // Long-press (380ms) or right-click to inspect full skill details in combat
  let inspectedSkill = $state(null);
  let pressTimer = null;
  let suppressNextClick = false;
  function startSkillPress(sk) {
    suppressNextClick = false;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => {
      suppressNextClick = true;
      inspectedSkill = sk;
    }, 380);
  }
  function cancelSkillPress() { clearTimeout(pressTimer); }
  function handleSkillClick(sk) {
    if (suppressNextClick) { suppressNextClick = false; return; }
    act('skill', { skillId: sk.id, allyId: selectedAllyId || undefined });
  }
  function scopeText(s) {
    return ({ single: '敌方单体', splash: '战区扩散', aoe_enemies: '敌方全体', bounce: '5段弹射', ally_single: '友方单体', aoe_allies: '友方全体', self: '自身' })[s] || s || '单体';
  }
  onDestroy(() => { if (eventTimer) clearTimeout(eventTimer); clearTimeout(pressTimer); });
  let comboText = $state('');
  let selectedAllyId = $state('');
  let difficulty = $state('standard');
  let selectedAlly = $derived(app.state.players.find(p => p.id === selectedAllyId) || null);
  let localLoot = $derived((app.state.sceneLoot || []).filter(lt => !lt.nodeId || lt.nodeId === app.state.location));
  let expandLog = $state(false);
  let expandFocus = $state(false);
  let hideEnvTrack = $state(false);
  let focusMsg = $derived(app.state.storyLog.filter(m => ['combat', 'dice', 'dm', 'system'].includes(m.type)).at(-1) || null);

  let rs = $derived(getCombatRules(app.state));
  let actor = $derived(getCurrentCombatActor());
  let sortedAlive = $derived([...(app.state.combat.units || [])].filter(u => u.hp > 0 && (!hideEnvTrack || (!u.isEnv && !u.isFate))).sort((a, b) => a.av - b.av));
  let enemies = $derived((app.state.combat.units || []).filter(u => !u.isPlayer && !u.isSummon && !u.isFate && !u.isEnv));
  let summons = $derived((app.state.combat.units || []).filter(u => u.isSummon && u.hp > 0));
  let canAct = $derived(Boolean(actor?.isPlayer && actor.id === app.activePlayerId && !app.dmBusy && !app.state.combat?.awaitingDm));
  let actingPlayer = $derived(actor ? (app.state.players.find(p => p.id === actor.id) || null) : null);

  let bypassHint = $derived.by(() => {
    if (!actor?.isPlayer || actor.pos !== '近身' || !actingPlayer) return '';
    const t = enemies.find(e => e.id === app.state.combat.selectedEnemyId && e.hp > 0);
    if (t && t.pos !== '近身' && enemies.some(e => e.hp > 0 && e.pos === '近身')) return `⚠️ 突防后排成功率 ${calcMeleeBypassChance(actingPlayer)}%`;
    return '';
  });

  function avPillClass(u, idx) {
    if (idx === 0) return 'bg-indigo-600/30 border-indigo-400 text-white font-bold';
    if (u.isEnv) return 'bg-cyan-950/60 border-cyan-500/50 text-cyan-200';
    if (u.isFate) return 'bg-violet-950/60 border-violet-500/50 text-violet-200';
    if (!u.isPlayer && u.faction === 'ally') return 'bg-emerald-950/60 border-emerald-500/50 text-emerald-200';
    if (!u.isPlayer && u.faction === 'neutral') return 'bg-slate-800 border-slate-600 text-slate-300';
    if (u.isSummon) return 'bg-sky-950/50 border-sky-500/40 text-sky-300';
    if (u.isPlayer) return 'bg-slate-800 border-slate-700 text-emerald-300';
    return 'bg-rose-950/50 border-rose-800/60 text-rose-300';
  }

  async function act(actionType, extra = {}) {
    await dispatchAction('combat_action', { playerId: app.activePlayerId, actionType, ...extra });
  }
  async function sendCombo() {
    if (!comboText.trim()) return;
    const t = comboText.trim(); comboText = '';
    await act('duo_combo', { comboText: t });
  }
</script>

<div class="flex flex-col h-full min-h-0 p-3 space-y-3 overflow-y-auto">
  {#if !app.state.combat.active}
    <div class="flex-1 flex flex-col items-center justify-center text-center py-10 space-y-3">
      <div class="text-4xl">⚔️</div>
      <div class="text-sm text-slate-300">当前未处于战斗（规则池：{rs.name}）</div>
      <div class="flex gap-2">
        {#if app.isHost}<select bind:value={difficulty} aria-label="遭遇难度" class="inp text-xs">{#each Object.entries(DIFFICULTIES) as [key,profile]}<option value={key}>{profile.label}</option>{/each}</select>
        <button onclick={() => dispatchAction('combat_start_demo', { difficulty })} class="px-3.5 py-2 rounded-lg bg-rose-600/20 border border-rose-500/40 text-rose-300 text-xs">🎯 开启遭遇战</button>{/if}
        <button onclick={onOpenHistory} class="px-3.5 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 text-xs">📜 历史战役 ({(app.state.battleHistory || []).length})</button>
      </div>
    </div>
  {:else}
    <div class="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-2">
      <div class="flex items-center justify-between flex-wrap gap-2 text-xs">
        <span class="font-bold text-rose-300">⚔️ {app.state.combat.reason} · 第 {app.state.combat.actionCount} 动</span>
        <div class="flex flex-wrap items-center gap-1.5">
          {#if app.state.combat.dendroCores}<span class="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">🌱草原核×{app.state.combat.dendroCores}</span>{/if}
          {#if summons.length}<span class="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300">🤖召唤物×{summons.length}</span>{/if}
          <button type="button" onclick={() => (hideEnvTrack = !hideEnvTrack)} class="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] text-cyan-200 hover:bg-slate-700">{hideEnvTrack ? '👁️ 显环境轨' : '🙈 隐环境轨'}</button>
          {#if app.isHost}
            <label class="inline-flex items-center gap-1 text-[10px] text-violet-200 bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5">
              <span>🎭接管</span>
              <select value={app.state.combat.dmTakeoverChance ?? app.state.dmTakeoverChance ?? 0} onchange={(e) => dispatchAction('set_dm_takeover_chance', { chance: Number(e.target.value) })} class="bg-transparent text-violet-200 outline-none">
                <option value={0}>0%</option>
                <option value={15}>15%</option>
                <option value={30}>30%</option>
                <option value={50}>50%</option>
              </select>
            </label>
          {/if}
        </div>
      </div>

      {#if app.state.combat.surfaces}
        <div class="flex flex-wrap items-center gap-1.5 text-[11px] bg-slate-950/70 border border-amber-500/30 rounded-lg px-2 py-1">
          <span class="text-amber-300 font-bold">🗺️ 地表：</span>
          {#each ['近身', '远处', '掩体'] as z}
            <span class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">{z}：{app.state.combat.surfaces[z] || '无'}</span>
          {/each}
        </div>
      {/if}
      <div class="flex items-center gap-1.5 overflow-x-auto pb-1">
        {#each sortedAlive as u, idx (u.id)}
          <div animate:flip={{ duration: 220 }} class="px-2.5 py-1.5 rounded-lg border text-[11px] shrink-0 flex items-center gap-1 {avPillClass(u, idx)}">
            <span>{u.avatar} {u.name}</span>
            <span class="font-mono text-[10px] opacity-80">AV {u.av}</span>
          </div>
        {/each}
      </div>
      <div class="border-t border-slate-800 pt-2 space-y-1">
        <div class="flex items-center justify-between gap-2 text-[10px]">
          <span class="text-emerald-300 font-bold">👥 我方状态（点选卡片指定治疗/拉条/援护目标{selectedAlly ? ` · 已选：${selectedAlly.name}` : ' · 默认自动'}）</span>
          {#if selectedAlly}<button type="button" onclick={() => (selectedAllyId = '')} class="text-slate-400 hover:text-white shrink-0">取消选定</button>{/if}
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {#each app.state.players as friend (friend.id)}
            {@const unit = app.state.combat.units.find(u => u.id === friend.id)}
            <button type="button" onclick={() => (selectedAllyId = selectedAllyId === friend.id ? '' : friend.id)} class="relative text-left rounded-lg px-2 py-1.5 border transition {selectedAllyId === friend.id ? 'bg-emerald-950/35 border-emerald-400 ring-1 ring-emerald-400/50' : 'bg-slate-950 border-slate-800 hover:border-slate-600'} {activeTarget === friend.id ? 'trpg-shake border-rose-500' : ''}">
              <div class="flex justify-between text-[11px] gap-2">
                <strong class="truncate">{friend.avatar} {friend.name}{#if selectedAllyId === friend.id} <span class="text-[10px] text-emerald-300">🎯</span>{/if}</strong>
                <span class="shrink-0 text-rose-200">HP {unit ? shownHp(unit) : friend.hp}/{friend.maxHp}</span>
              </div>
              <div class="h-1 bg-slate-800 rounded-full overflow-hidden my-1"><div class="h-full bg-emerald-400 transition-all duration-300" style="width:{Math.round(((unit ? shownHp(unit) : friend.hp) / Math.max(1, friend.maxHp)) * 100)}%"></div></div>
              <div class="flex justify-between gap-1 font-mono text-[10px] text-slate-300"><span>🛡️ {unit ? shownShield(unit) : (friend.shield ?? 0)}{#if rs.hasDualArmor} · ⚔️甲{unit?.physArmor ?? 0}/✨甲{unit?.magicArmor ?? 0}{/if}</span><span>💧MP {friend.mp}/{friend.maxMp}</span><span>🌟 {friend.stacks || 0}</span><span>{unit?.counterReady ? `⚔️反击×${unit.counterCharges ?? 1}` : '—'}</span></div>
              {#if activeEvent?.targetId === friend.id && ['damage','heal','shield'].includes(activeEvent?.kind)}<span class="trpg-float">{activeEvent.kind === 'damage' ? `💥 HP-${activeEvent.hpLost} / 盾-${activeEvent.shieldAbsorbed}` : activeEvent.kind === 'heal' ? `💚 +${activeEvent.heal}` : `🛡️ +${activeEvent.shieldGained}`}</span>{/if}
            </button>
          {/each}
          {#each summons as sum (sum.id)}
            <div class="relative text-left rounded-lg px-2 py-1.5 border bg-sky-950/30 border-sky-500/40 {activeTarget === sum.id ? 'trpg-shake border-rose-500' : ''}">
              <div class="flex justify-between text-[11px] gap-2">
                <strong class="truncate text-sky-200">{sum.avatar || '🤖'} {sum.name} <span class="text-[10px] text-sky-400">[{sum.element || '量子'}]</span></strong>
                <span class="shrink-0 text-sky-200 font-mono">HP {shownHp(sum)}/{sum.maxHp}</span>
              </div>
              <div class="h-1 bg-slate-800 rounded-full overflow-hidden my-1"><div class="h-full bg-sky-400 transition-all duration-300" style="width:{Math.round((shownHp(sum) / Math.max(1, sum.maxHp)) * 100)}%"></div></div>
              <div class="flex justify-between gap-1 font-mono text-[10px] text-sky-300/85"><span>⚔️攻 {sum.atk}</span><span>📍{sum.pos || '远处'}</span><span>⏳ 余 {sum.remainingTurns ?? 1} 动</span></div>
              {#if activeEvent?.targetId === sum.id && ['damage','heal','shield'].includes(activeEvent?.kind)}<span class="trpg-float">{activeEvent.kind === 'damage' ? `💥 HP-${activeEvent.hpLost}` : activeEvent.kind === 'heal' ? `💚 +${activeEvent.heal}` : `🛡️ +${activeEvent.shieldGained}`}</span>{/if}
            </div>
          {/each}
        </div>
      </div>
      {#if activeEvent}<div class="bg-slate-950 rounded-lg p-1.5 text-[11px] border border-indigo-500/20 text-indigo-200" aria-live="polite">🎬 {activeEvent.text} <span class="text-slate-500">· 排队 {pendingTurnEvents.length}</span></div>{/if}
    </div>

    {#if app.state.combat.phase !== 'fighting'}
      <div class="rounded-xl p-4 border space-y-2 {app.state.combat.phase === 'victory' ? 'bg-emerald-950/40 border-emerald-500/50' : 'bg-rose-950/40 border-rose-500/50'}">
        <div class="flex items-center justify-between">
          <div class="text-base font-bold text-white">{app.state.combat.resultTitle}</div>
          <div class="flex flex-wrap gap-1.5 justify-end">
            {#if !app.state.combat.dmSettled}<button disabled={!app.isHost || app.dmBusy} onclick={settleCombatWithDm} class="px-3 py-1.5 rounded-lg bg-emerald-600 text-xs font-bold text-white disabled:opacity-40">📰 请 DM 结算本场战斗</button>{:else}<span class="text-emerald-300 text-xs">✅ 战报已结算</span>{/if}
            <button disabled={!app.isHost} onclick={() => dispatchAction('combat_close')} class="px-3.5 py-1.5 rounded-lg bg-indigo-600 text-xs font-bold text-white">✅ 关闭战场</button>
          </div>
        </div>
      </div>
    {/if}

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {#each enemies as en (en.id)}
        <button type="button" disabled={!isLivingHostile(en) || !canAct} onclick={() => dispatchAction('combat_select_enemy', { enemyId: en.id })} class="relative text-left rounded-xl p-3 border transition space-y-1.5 {en.hp <= 0 ? 'opacity-45 bg-slate-900 border-slate-800' : app.state.combat.selectedEnemyId === en.id ? 'bg-rose-950/40 border-rose-500' : 'bg-slate-900 border-slate-800'} {activeTarget === en.id ? 'trpg-shake' : ''}">
          <div class="flex items-center justify-between text-xs"><span class="font-bold {en.faction === 'ally' ? 'text-emerald-200' : en.faction === 'neutral' ? 'text-slate-200' : 'text-rose-200'}">{en.avatar} {en.name}{#if en.faction === 'ally'} <span class="text-[10px] px-1 rounded bg-emerald-500/20 text-emerald-300">友军</span>{:else if en.faction === 'neutral'} <span class="text-[10px] px-1 rounded bg-slate-700 text-slate-300">中立</span>{/if}{#if en.dmControlled} <span class="text-[10px] px-1 rounded bg-violet-500/25 text-violet-200">🎭接管</span>{/if}</span><div class="flex items-center gap-1">{#if en.elements?.some(x => x && x !== '物理')}<span class="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-500/30">✦{en.elements.filter(x => x && x !== '物理').join('/')}</span>{/if}<span class="text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">{en.pos}</span></div></div>
          <div class="h-1.5 bg-slate-800 rounded-full overflow-hidden"><div class="h-full bg-rose-500 transition-all duration-300" style="width:{Math.round((shownHp(en) / Math.max(1, en.maxHp)) * 100)}%"></div></div>
          {#if rs.hasToughness && en.maxToughness > 0}
            <div class="space-y-0.5">
              <div class="h-1 bg-slate-800 rounded-full overflow-hidden"><div class="h-full bg-amber-300 transition-all" style="width:{Math.round((en.toughness / en.maxToughness) * 100)}%"></div></div>
              <div class="text-[10px] text-amber-200/80">弱点：{(en.weaknesses || []).join(' / ')} · 韧性 {en.toughness}/{en.maxToughness}</div>
            </div>
          {/if}
          <div class="flex items-center justify-between text-[11px] text-slate-400">
            <span class="font-mono">HP {shownHp(en)}/{en.maxHp}{#if shownShield(en) > 0} (+{shownShield(en)}盾){/if}{#if rs.hasDualArmor} · 物甲{en.physArmor ?? 0} 魔甲{en.magicArmor ?? 0}{/if} · 攻{en.atk} 防{en.def}</span>
            {#if en.aura}<span class="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300">附着:{en.aura}</span>{/if}
          </div>
          {#if en.hp > 0 && en.nextIntent}<div class="text-[11px] px-2 py-0.5 rounded bg-amber-950/50 border border-amber-500/30 text-amber-200">🎯 意图：{en.nextIntent.label}</div>{/if}
          {#if en.hp > 0 && !en.nextIntent}<div class="text-[10px] text-slate-500">🎯 {en.publicIntent || '意图未侦察'}（感知≥2或洞察可见详情）</div>{/if}
          {#if activeEvent?.targetId === en.id && ['damage','heal','shield'].includes(activeEvent?.kind)}<span class="trpg-float">{activeEvent.kind === 'damage' ? `💥 HP-${activeEvent.hpLost} / 盾-${activeEvent.shieldAbsorbed}` : activeEvent.kind === 'heal' ? `💚 +${activeEvent.heal}` : `🛡️ +${activeEvent.shieldGained}`}</span>{/if}
          {#if en.buffs?.length}<div class="flex flex-wrap gap-1">{#each en.buffs as b}<span class="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200">{b.name}({b.turns}动)</span>{/each}</div>{/if}
        </button>
      {/each}
    </div>

    <!-- High-Contrast Combat / Dice / DM Focus Card -->
    {#if app.dmBusy || app.state.combat.awaitingDm}
      <div class="flex items-center justify-between gap-2 text-xs font-semibold text-indigo-100 px-3.5 py-2.5 rounded-xl bg-indigo-950/70 border border-indigo-400/60 shadow-lg animate-pulse">
        <span>✨ {app.dmBusyBy || '等待 AI DM 裁决与落账（怪物行动已暂停）…'}</span>
        {#if app.isHost && !app.dmBusy && app.state.combat.awaitingDm}
          {#if app.state.combat.pendingDmPrompt}<button type="button" onclick={() => callAiDm(app.state.combat.pendingDmPrompt)} class="px-2 py-0.5 rounded bg-violet-600 text-[11px] font-bold shrink-0">请 DM 裁定</button>{/if}
          <button type="button" onclick={() => dispatchAction('combat_resume_after_dm')} class="px-2 py-0.5 rounded bg-indigo-600 text-[11px] font-bold shrink-0">继续行动条</button>
        {/if}
      </div>
    {:else if activeEvent || focusMsg}
      <div class="rounded-xl px-4 py-3 min-h-[88px] overflow-y-auto border shadow-md space-y-1.5 {expandFocus ? 'max-h-[65dvh]' : 'max-h-52'} {focusMsg?.type === 'dice' ? 'bg-amber-950/50 border-amber-400/60 text-amber-100' : focusMsg?.type === 'dm' ? 'bg-indigo-950/50 border-indigo-400/60 text-indigo-100' : 'bg-rose-950/45 border-rose-400/50 text-rose-100'}">
        <div class="flex items-center justify-between gap-2 text-xs font-bold opacity-90">
          <span>⚡ 最新战况 · {activeEvent ? '实时演出' : focusMsg?.sender}</span>
          <div class="flex items-center gap-2 shrink-0">
            <span class="font-mono text-[11px]">{focusMsg?.time || ''}</span>
            <button type="button" onclick={() => (expandFocus = !expandFocus)} class="px-1.5 py-0.5 rounded bg-black/25 hover:bg-black/40 text-[11px] font-normal">{expandFocus ? '收起 ⤡' : '展开 ⤢'}</button>
          </div>
        </div>
        <div class="md-prose text-sm leading-relaxed">{@html renderMd(activeEvent ? activeEvent.text : focusMsg?.text)}</div>
      </div>
    {/if}

    {#if app.state.combat.phase === 'fighting'}
      <div class="rounded-xl bg-slate-900 border border-indigo-500/40 p-3 space-y-2.5">
        <div class="flex items-center justify-between text-xs">
          <span class="font-bold text-indigo-300">🎯 当前行动：{actor?.name || '结算中'} {#if actor?.id !== app.activePlayerId}<span class="text-amber-400">(队友回合)</span>{/if}</span>
          {#if bypassHint}<span class="text-[11px] text-amber-300">{bypassHint}</span>{/if}
        </div>
        <div class="flex flex-wrap gap-1.5">
          <button onclick={() => act('attack')} disabled={!canAct} class="px-3 py-2 rounded-lg text-xs font-medium bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white">⚔️ 普攻 (+{BALANCE.attackMp}MP)</button>
          <button onclick={() => act('defend', { allyId: selectedAllyId || undefined })} disabled={!canAct} class="px-3 py-2 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white">🛡️ 防御援护</button>
          <button onclick={() => act('verbal_taunt')} disabled={!canAct} class="px-3 py-2 rounded-lg text-xs font-medium bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white">📣 口头嘲讽</button>
          <button onclick={() => act('move', { pos: '近身' })} disabled={!canAct} class="px-2.5 py-2 rounded-lg text-xs bg-slate-700 disabled:opacity-40">近身</button>
          <button onclick={() => act('move', { pos: '远处' })} disabled={!canAct} class="px-2.5 py-2 rounded-lg text-xs bg-slate-700 disabled:opacity-40">远处</button>
          <button onclick={() => act('move', { pos: '掩体' })} disabled={!canAct} class="px-2.5 py-2 rounded-lg text-xs bg-slate-700 disabled:opacity-40">掩体</button>
          <button onclick={() => act('flee')} disabled={!canAct} class="px-2.5 py-2 rounded-lg text-xs bg-slate-800 disabled:opacity-40">💨 撤退</button>
        </div>

        {#if actingPlayer?.skills?.length}
          <div class="flex flex-wrap gap-1.5 pt-1 border-t border-slate-800">
            {#each actingPlayer.skills as sk (sk.id)}
              <button
                type="button"
                title="短按施放 · 长按或右键查看技能详情"
                onpointerdown={() => startSkillPress(sk)}
                onpointerup={cancelSkillPress}
                onpointerleave={cancelSkillPress}
                onpointercancel={cancelSkillPress}
                oncontextmenu={(e) => { e.preventDefault(); inspectedSkill = sk; }}
                onclick={() => handleSkillClick(sk)}
                disabled={!canAct || (actingPlayer.mp < getEffectiveMpCost(actingPlayer, resolveSkillPower(sk).cost) && !(sk.archetype === '叠层' && (actingPlayer.stacks || 0) >= 3))}
                class="px-3 py-2 rounded-lg bg-indigo-600/25 hover:bg-indigo-600/40 disabled:opacity-40 border border-indigo-500/40 text-xs text-indigo-100 select-none"
              >
                ✨ {sk.name} <span class="text-[10px] text-indigo-300">({sk.damageType || sk.element}/{sk.archetype === '叠层' && (actingPlayer.stacks || 0) >= 3 ? '0MP满层!' : getEffectiveMpCost(actingPlayer, resolveSkillPower(sk).cost) + 'MP'}{sk.shieldVal ? '/🛡️' + sk.shieldVal : ''}{sk.archetype && rs.hasToughness ? '/' + sk.archetype : ''}{sk.scope === 'splash' ? (() => { const te = enemies.find(e => e.id === app.state.combat.selectedEnemyId && e.hp > 0); const cnt = te ? enemies.filter(e => e.hp > 0 && e.pos === te.pos).length : 0; return cnt > 1 ? ` · 🔥同位${cnt}敌` : ' · 同位1敌'; })() : ''})</span>
              </button>
            {/each}
            <span class="w-full text-[10px] text-slate-500">💡 提示：长按（或右键）任意技能按钮可查看完整数值与效果详情</span>
          </div>
        {/if}

        <div class="flex gap-1.5 pt-1 border-t border-slate-800">
          <input bind:value={comboText} disabled={!canAct || app.dmBusy} placeholder="🤝 自由发挥 / 合击宣言（默认 1.0×AV，DM 可微调消耗）" class="inp py-1.5 text-xs" />
          <button onclick={sendCombo} disabled={!canAct || app.dmBusy || !comboText.trim()} class="px-3 py-1.5 rounded-lg bg-violet-600 text-xs font-medium text-white shrink-0 disabled:opacity-40">自由发挥</button>
        </div>
      </div>
    {/if}

    {#if localLoot.length}
      <div class="rounded-xl bg-amber-950/20 border border-amber-500/30 p-3 space-y-1.5">
        <div class="text-xs font-bold text-amber-300">🎁 当前地点地面物品</div>
        <div class="flex flex-wrap gap-1.5">{#each localLoot as lt (lt.id)}<button onclick={() => dispatchAction('pickup_loot', { lootId: lt.id, playerId: app.activePlayerId })} class="px-2.5 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/40 text-xs text-amber-100">拾取：{lt.name} ({lt.slots || 0}格)</button>{/each}</div>
      </div>
    {/if}

    <div class="rounded-xl bg-slate-900/90 border border-slate-700/80 p-3 space-y-2 text-xs text-slate-200">
      <div class="flex items-center justify-between">
        <span class="font-bold text-slate-100">📜 战斗 / 骰子 / DM 实时流</span>
        <div class="flex gap-2">
          <button onclick={() => (expandLog = !expandLog)} class="text-slate-400 hover:text-white">{expandLog ? '收起 ▲' : '展开 ▼'}</button>
          <button onclick={onGoStory} class="text-indigo-300 hover:text-indigo-200">完整聊天 ›</button>
        </div>
      </div>
      <div class="{expandLog ? 'max-h-80' : 'max-h-40'} overflow-y-auto space-y-1.5">
        {#each app.state.storyLog.filter(m => ['combat', 'dice', 'dm', 'system'].includes(m.type)).slice(expandLog ? -20 : -6) as msg (msg.id)}
          <div class="pl-2.5 py-1 border-l-2 rounded-r bg-slate-950/60 leading-relaxed {msg.type === 'dice' ? 'border-amber-400 text-amber-200' : msg.type === 'dm' ? 'border-indigo-400 text-indigo-100' : msg.type === 'combat' ? 'border-rose-400 text-rose-100' : 'border-slate-600 text-slate-300'}">
            <span class="text-[10px] opacity-60 mr-1.5">[{msg.time} {msg.sender}]</span>{msg.text}
          </div>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .trpg-shake { animation: trpg-impact 0.38s ease-in-out; }
  .trpg-float { position: absolute; z-index: 3; top: -9px; right: 9px; color: #fde68a; font-size: 12px; font-weight: 800; pointer-events: none; text-shadow: 0 1px 6px #000; animation: trpg-float-up 0.52s ease-out both; }
  @keyframes trpg-impact { 0%,100% { transform: translateX(0) } 20%,60% { transform: translateX(-6px) } 40%,80% { transform: translateX(6px) } }
  @keyframes trpg-float-up { from { transform: translateY(8px); opacity: 0 } 30% { opacity: 1 } to { transform: translateY(-18px); opacity: 0.15 } }
</style>

{#if inspectedSkill}
  {@const sp = resolveSkillPower(inspectedSkill)}
  <div class="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" role="dialog" onclick={() => (inspectedSkill = null)}>
    <div class="bg-slate-900 border border-indigo-500/50 rounded-2xl w-full max-w-sm p-4 space-y-2.5 text-xs shadow-2xl" onclick={(e) => e.stopPropagation()}>
      <div class="flex items-center justify-between gap-2">
        <div class="font-bold text-sm text-indigo-200">✨ {inspectedSkill.name}</div>
        <button type="button" onclick={() => (inspectedSkill = null)} class="text-slate-400 hover:text-white">✕</button>
      </div>
      <div class="flex flex-wrap gap-1.5 text-[11px]">
        <span class="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-200">{inspectedSkill.damageType || inspectedSkill.element || '物理'}</span>
        <span class="px-2 py-0.5 rounded bg-slate-800 text-slate-200">范围：{scopeText(inspectedSkill.scope)}</span>
        <span class="px-2 py-0.5 rounded bg-sky-500/20 text-sky-200">消耗：{actingPlayer ? getEffectiveMpCost(actingPlayer, sp.cost) : sp.cost} MP</span>
        {#if sp.mult > 0}<span class="px-2 py-0.5 rounded bg-rose-500/20 text-rose-200">倍率：{sp.mult}× ({inspectedSkill.scalingStat || '力量'})</span>{/if}
        {#if inspectedSkill.shieldVal}<span class="px-2 py-0.5 rounded bg-amber-500/20 text-amber-200">🛡️ 护盾：{inspectedSkill.shieldVal}+魅力×2</span>{/if}
        {#if inspectedSkill.tauntForce}<span class="px-2 py-0.5 rounded bg-rose-500/20 text-rose-200">🧲 强嘲：{inspectedSkill.tauntForce === 'all' ? '全体2动' : '单体2动'}</span>{/if}
        {#if inspectedSkill.archetype === '反击'}<span class="px-2 py-0.5 rounded bg-amber-500/20 text-amber-200">⚔️ 反击上限：{inspectedSkill.counterCharges || 2} 次</span>{/if}
        {#if inspectedSkill.toughnessDmg && rs.hasToughness}<span class="px-2 py-0.5 rounded bg-amber-500/20 text-amber-200">削韧：{inspectedSkill.toughnessDmg}</span>{/if}
        {#if inspectedSkill.advancePct}<span class="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200">{inspectedSkill.advancePct > 0 ? '⏩ 拉条 +' : '⏬ 推条 '}{Math.round(inspectedSkill.advancePct * 100)}%</span>{/if}
        {#if inspectedSkill.applyDot}<span class="px-2 py-0.5 rounded bg-violet-500/20 text-violet-200">☠️ 附带 DoT</span>{/if}
        {#if inspectedSkill.actionCost}<span class="px-2 py-0.5 rounded bg-slate-800 text-slate-300">行动值：{inspectedSkill.actionCost}×</span>{/if}
      </div>
      {#if inspectedSkill.desc}<p class="text-slate-200 leading-relaxed bg-slate-950/70 rounded-lg p-2.5 border border-slate-800">{inspectedSkill.desc}</p>{/if}
      {#if inspectedSkill.bonusBuff?.name}<div class="text-[11px] text-emerald-300">✨ 附加状态：{inspectedSkill.bonusBuff.name} ({inspectedSkill.bonusBuff.stat} {inspectedSkill.bonusBuff.delta > 0 ? '+' : ''}{inspectedSkill.bonusBuff.delta} / {inspectedSkill.bonusBuff.turns}回合)</div>{/if}
      {#if inspectedSkill.customEffect}<div class="text-[11px] text-violet-300">🎭 自定义裁定：{inspectedSkill.customEffect}</div>{/if}
      <div class="flex justify-end pt-1">
        <button type="button" onclick={() => (inspectedSkill = null)} class="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200">关闭</button>
      </div>
    </div>
  </div>
{/if}
