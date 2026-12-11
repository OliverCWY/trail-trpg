import { makeDemoEncounter, resolveEnemyFromTemplate } from './encounters.mjs';
import { STAT_NAMES } from './presets.mjs';
import { getRuleset, getCombatRules } from './rulesets.mjs';
import { recordCombat, consumeFreeChain, emitCombatEvent } from './events.mjs';
import { applySkillEffects, triggerSkillPassives, resolveElementHit } from './effects.mjs';
import { normalizeSkill } from './skill-schema.mjs';
import { BALANCE, MCMC_FORMULA, clamp, finiteNumber, areaFactor, grantShield, advanceAction, applyAdvancePct, resolveSkillPower, baseAv, upsertStatus, isHostile, isLivingHostile, normalizeAura, currentCombatActor } from './balance.mjs';
import { applyWeatherPulse } from './weather.mjs';
import {
  playerSlots,
  getEffectiveStatMod,
  getEffectiveAtk,
  getEffectiveDef,
  getEffectiveSpeed,
  calcActionValue,
  getEffectiveMpCost,
  calcTravelHours,
  pickEnemyTarget,
  calcMeleeBypassChance,
  maybeTransitionWeather
} from './rules.mjs';
import { resolveDamage, resolveGenshinReaction, resolveHsrHit, resolveSurfaceInteraction } from './damage.mjs';

function actionAv(state, speed, multiplier = 1) {
  return calcActionValue(getCombatRules(state).turnMode === 'round_robin' ? 100 : speed, multiplier);
}


export function nowTime() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function addStory(state, sender, type, text) {
  const id = 'm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
  state.storyLog.push({ id, sender, type, text, time: nowTime() });
  if (state.storyLog.length > 400) state.storyLog.splice(0, state.storyLog.length - 400);
  return id;
}

export function addEvent(state, text) {
  if (!Array.isArray(state.eventLog)) state.eventLog = [];
  state.eventLog.push(`[${nowTime()}] ${text}`);
  if (state.eventLog.length > 200) state.eventLog.shift();
}

export function pushPendingEvent(state, text) {
  if (!Array.isArray(state.pendingEvents)) state.pendingEvents = [];
  if (!state.pendingEvents.includes(text)) state.pendingEvents.push(text);
}

export function hasMod(state, modId) {
  return Array.isArray(state.mods) && state.mods.includes(modId);
}

export function checkTimedEvents(state) {
  const hourKey = Object.keys(state.resources || {}).find(k => k.includes('时间'));
  if (!hourKey) return [];
  const curHour = Number(state.resources[hourKey]) || 0;
  const triggered = [];
  for (const ev of (state.timedEvents || [])) {
    if (!ev.triggered && curHour >= Number(ev.triggerHour)) {
      ev.triggered = true;
      triggered.push(ev);
      const msg = `⏰ **定时事件触发（第 ${curHour}h）**：【${ev.title}】— ${ev.desc}`;
      addStory(state, '世界时钟', 'system', msg);
      addEvent(state, msg);
      pushPendingEvent(state, `定时事件触发（第${curHour}h）：【${ev.title}】${ev.desc}`);
    }
  }
  return triggered;
}

export function rollCheck(state, playerId, stat, dc, reason = '') {
  const p = state.players.find(x => x.id === playerId) || state.players[0];
  const st = STAT_NAMES.includes(stat) ? stat : '敏捷';
  const mod = getEffectiveStatMod(p, st);
  const rs = getCombatRules(state);
  if (rs.checkMode === 'd100') {
    const raw = Math.floor(Math.random() * 100) + 1;
    const rawDc = Number(dc) || 12;
    const targetRate = rawDc > 25 ? clamp(Math.round(rawDc), 10, 95) : clamp(55 + mod * 10 - (rawDc - 12) * 5, 10, 95);
    let tier = 'fail';
    let label = '❌ 失败';
    if (raw <= 5) { tier = 'crit_success'; label = '🌟 大成功'; }
    else if (raw >= 96) { tier = 'crit_fail'; label = '💀 大失败'; }
    else if (raw <= targetRate) { tier = 'success'; label = '✅ 成功'; }
    else if (raw <= Math.min(95, targetRate + 10)) { tier = 'partial'; label = '⚠️ 勉强成功（带代价）'; }
    const summary = `🎲 ${p.name}【${st}】(${reason || 'd100检定'})：d100(**${raw}**) / 成功率 ${targetRate}% → ${label}`;
    addStory(state, '骰子检定', 'dice', summary);
    addEvent(state, summary);
    return { player: p.name, playerId: p.id, stat: st, raw, mod, total: raw, dc: targetRate, mode: 'd100', tier, label, summary };
  }
  const raw = Math.floor(Math.random() * 20) + 1;
  const total = raw + mod;
  const targetDc = Math.max(5, Math.min(25, Number(dc) || 12));
  let tier = 'fail';
  let label = '❌ 失败';
  if (raw === 1) { tier = 'crit_fail'; label = '💀 大失败'; }
  else if (raw === 20 || total >= targetDc + 6) { tier = 'crit_success'; label = '🌟 大成功'; }
  else if (total >= targetDc) { tier = 'success'; label = '✅ 完全成功'; }
  else if (total >= targetDc - 2 && raw !== 1) { tier = 'partial'; label = '⚠️ 勉强成功（带代价）'; }
  else if (raw === 1 || total <= targetDc - 6) { tier = 'crit_fail'; label = '💀 大失败'; }
  const summary = `🎲 ${p.name}【${st}】(${reason || '检定'})：d20(${raw}) ${mod >= 0 ? '+' : ''}${mod} = **${total}** / DC ${targetDc} → ${label}`;
  addStory(state, '骰子检定', 'dice', summary);
  addEvent(state, summary);
  return { player: p.name, playerId: p.id, stat: st, raw, mod, total, dc: targetDc, mode: 'd20', tier, label, summary };
}

function chooseNextEnemyIntent(enemy) {
  const skills = enemy.skills || [];
  if (!skills.length) return { type: 'attack', label: '普攻袭击' };
  if (Math.random() < 0.45) {
    const sk = skills[Math.floor(Math.random() * skills.length)];
    return { type: 'skill', skill: sk, label: `⚠️ 蓄力：${sk.name} (${sk.scope === 'aoe_allies' ? '我方全体' : '强力单体'})` };
  }
  return { type: 'attack', label: '普通攻击' };
}

export function startCombatState(state, enemies = [], playerPositions = {}, reason = '遭遇战斗') {
  if (state.combat?.active && state.combat.phase === 'fighting') throw new Error('当前战斗尚未结束');
  if (!Array.isArray(enemies) || !enemies.some(e => !e.faction || e.faction === 'enemy')) throw new Error('遭遇战至少需要一名敌人');
  if (enemies.length + state.players.length + 2 > BALANCE.maxCombatants) throw new Error('战斗单位超过上限');
  const rs = getCombatRules(state);
  const units = [];
  for (const p of state.players) {
    if (playerPositions && playerPositions[p.id]) p.pos = playerPositions[p.id];
    const spd = getEffectiveSpeed(p);
    units.push({
      id: p.id, name: p.name, avatar: p.avatar, isPlayer: true, isSummon: false, isFate: false, isEnv: false, faction: 'ally', dmControlled: false,
      hp: p.hp, maxHp: p.maxHp, shield: Number(p.shield) || 0,
      physArmor: rs.hasDualArmor ? (Number(p.physArmor) || Math.round(p.maxHp * 0.35)) : 0,
      maxPhysArmor: rs.hasDualArmor ? (Number(p.physArmor) || Math.round(p.maxHp * 0.35)) : 0,
      magicArmor: rs.hasDualArmor ? (Number(p.magicArmor) || Math.round(p.maxHp * 0.3)) : 0,
      maxMagicArmor: rs.hasDualArmor ? (Number(p.magicArmor) || Math.round(p.maxHp * 0.3)) : 0,
      stacks: Number(p.stacks) || 0,
      atk: getEffectiveAtk(p), def: getEffectiveDef(p),
      spd, pos: p.pos || '近身', aura: '', buffs: p.buffs || [],
      guardingId: '', counterReady: false, counterCharges: 0, chainCount: 0, isExtraTurn: false,
      av: actionAv(state,spd, 0.9)
    });
  }
  enemies.forEach((rawEnemy, idx) => {
    const e = resolveEnemyFromTemplate(rawEnemy);
    const tier = e.tier;
    const spd = clamp(finiteNumber(e.spd, 110), BALANCE.speedMin, BALANCE.speedMax);
    const maxHp = Math.max(10, Math.round(finiteNumber(e.hp, 60)));
    const elList = Array.isArray(e.elements) && e.elements.length
      ? e.elements.slice(0, 2).map(x => String(x || '物理'))
      : (e.element ? [String(e.element)] : ['物理']);
    const primaryEl = elList[0] || '物理';
    const nonPhysEls = elList.filter(x => x && x !== '物理');
    const elementChance = clamp(finiteNumber(e.elementChance, nonPhysEls.length >= 2 ? 0.75 : (nonPhysEls.length === 1 ? 0.65 : 0)), 0, 1);
    const defaultSkills = tier === 'normal' ? [] : [
      { name: tier === 'boss' ? '超载震荡波' : '重击猛砸', mult: tier === 'boss' ? 1.1 : 1.35, scope: tier === 'boss' ? 'aoe_allies' : 'single', element: nonPhysEls.length >= 2 ? '' : primaryEl }
    ];
    const unit = {
      id: `en_${Date.now().toString(36)}_${idx}`,
      name: e.name || `敌人 ${idx + 1}`,
      avatar: tier === 'boss' ? '👹' : tier === 'elite' ? '🛡️' : '👾',
      element: primaryEl, elements: elList, elementChance,
      tier, isPlayer: false, isSummon: false, isFate: false, isEnv: false, faction: ['ally','enemy','neutral'].includes(e.faction) ? e.faction : 'enemy', dmControlled: Boolean(e.dmControlled),
      hp: maxHp, maxHp, shield: Number(e.shield) || 0,
      physArmor: rs.hasDualArmor ? finiteNumber(e.physArmor, Math.round(maxHp * 0.3)) : 0,
      maxPhysArmor: rs.hasDualArmor ? finiteNumber(e.physArmor, Math.round(maxHp * 0.3)) : 0,
      magicArmor: rs.hasDualArmor ? finiteNumber(e.magicArmor, Math.round(maxHp * 0.25)) : 0,
      maxMagicArmor: rs.hasDualArmor ? finiteNumber(e.magicArmor, Math.round(maxHp * 0.25)) : 0,
      atk: Math.max(1, finiteNumber(e.atk, 15)),
      def: Math.max(0, finiteNumber(e.def, 5)),
      spd, pos: e.pos || '近身', aura: normalizeAura(e.aura), buffs: [],
      weaknesses: rs.hasToughness ? (e.weaknesses || rs.elements.filter(x => x !== '物理').slice(0, 3)) : [],
      toughness: rs.hasToughness ? (finiteNumber(e.toughness, (tier === 'boss' ? 90 : 50))) : 0,
      maxToughness: rs.hasToughness ? (finiteNumber(e.toughness, (tier === 'boss' ? 90 : 50))) : 0,
      skills: Array.isArray(e.skills) && e.skills.length ? e.skills : defaultSkills,
      av: actionAv(state,spd, 1.0)
    };
    unit.nextIntent = chooseNextEnemyIntent(unit);
    units.push(unit);
  });

  // Mod: Fate / Environment Track unit on AV Queue!
  if (hasMod(state, 'fate_track')) {
    units.push({
      id: 'fate_track', name: '命运/环境轨', avatar: '🌀',
      isPlayer: false, isSummon: false, isFate: true,
      hp: 9999, maxHp: 9999, atk: 0, def: 99, spd: 72, pos: '全场', buffs: [],
      escalation: 0, av: actionAv(state,72, 1.0)
    });
  }

  // Environment / Weather / Sudden Event Track on AV Queue (can be hidden in UI)
  units.push({
    id: 'env_track', name: `环境·${state.weather || '晴朗'}`, avatar: '🌦️',
    isPlayer: false, isSummon: false, isFate: false, isEnv: true, faction: 'neutral', dmControlled: false,
    hp: 9999, maxHp: 9999, atk: 0, def: 99, spd: 100, pos: '全场', buffs: [],
    av: actionAv(state, 100, 1.0)
  });

  const node = state.nodes.find(n => n.id === state.location) || state.nodes[0];
  state.combat = {
    active: true, phase: 'fighting', resultTitle: '', reason,
    locationName: node.name, startedAt: nowTime(), actionCount: 0, elapsedAv: 0, elapsedMinutes: 0,
    selectedEnemyId: units.find(u => isHostile(u))?.id || null,
    awaitingDm: false, dmTakeoverChance: Number(state.dmTakeoverChance) || 0,
    envEffects: [], dendroCores: 0, surfaces: rs.hasSurfaces ? { 近身: '', 远处: '', 掩体: '' } : null, units,
    turnEvents: [], eventSeq: 0, auditLog: [], currentActorId: null, freeChainUsed: 0, maxChainPerTurn: 2, battleId: 'b_' + Date.now()
  };
  state.combat.storyStartId = recordCombat(state, `⚔️ **战斗触发**：${reason}（共 ${enemies.length} 名敌人）`);
  return advanceCombatQueue(state);
}

function tickUnitBuffsAndDots(state, u) {
  const list = u.isPlayer ? (state.players.find(p => p.id === u.id)?.buffs || []) : (u.buffs || []);
  if (u.isPlayer) u.buffs = list;
  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i];
    if (b.kind === 'fixate') continue;
    if (b.dot && u.hp > 0) {
      const r = resolveDamage({ state, target: u, rawAmount: b.dot, damageType: b.dotType || '物理', ignoreDef: true });
      recordCombat(state, `🔥 ${u.name} 受到【${b.name}】DoT，护盾 -${r.shieldAbsorbed} / HP -${r.hpLost}！`);
      triggerSkillPassives(state, 'onDotTick', { actor: u, target: u });
    }
    b.turns = (Number(b.turns) || 1) - 1;
    if (b.turns <= 0) {
      recordCombat(state, `⏳ ${u.name} 的状态【${b.name}】已结束。`);
      list.splice(i, 1);
      if (b.name === '⚔️反击架势') { u.counterReady = false; u.counterCharges = 0; }
    }
  }
  if (u.isPlayer) u.buffs = list;
}

function checkCombatEnd(state) {
  const aliveP = state.combat.units.filter(u => u.isPlayer && u.hp > 0);
  const aliveE = state.combat.units.filter(u => isLivingHostile(u));
  if (!aliveP.length) { finishCombat(state, 'defeat', '💀 全员倒地…'); return true; }
  if (!aliveE.length) { finishCombat(state, 'victory', '🏆 战斗胜利！'); return true; }
  return false;
}

function finishCombat(state, phase, title) {
  if (state.combat.phase !== 'fighting') return;
  state.combat.phase = phase;
  state.combat.awaitingDm = false;
  delete state.combat.pendingDmPrompt;
  state.combat.resultTitle = title;
  for (const u of state.combat.units.filter(u => u.isPlayer)) {
    const p = state.players.find(p => p.id === u.id);
    if (p) { u.shield = p.shield = 0; u.counterReady = false; u.counterCharges = 0; u.guardingId = ''; p.stacks = u.stacks = 0; p.buffs = (p.buffs || []).filter(b => b.kind !== 'combat' && !['防御闪避','口头嘲讽','⚔️反击架势'].includes(b.name)); u.buffs = p.buffs; }
  }
  const elapsedAv = Number(state.combat.elapsedAv) || 0;
  const mins = elapsedAv > 0
    ? Math.max(1, Math.round((elapsedAv / 10) * 10) / 10)
    : Math.max(1, Math.round(((Number(state.combat.actionCount) || 1) * 0.35) * 10) / 10);
  state.combat.elapsedMinutes = mins;
  const hoursDelta = Math.round((mins / 60) * 100) / 100;
  const timeKey = state.resources && ('时间(小时)' in state.resources) ? '时间(小时)' : (state.resources && ('时间' in state.resources) ? '时间' : null);
  if (timeKey && hoursDelta > 0) {
    state.resources[timeKey] = Math.round(((Number(state.resources[timeKey]) || 0) + hoursDelta) * 100) / 100;
  }
  checkTimedEvents(state);
  const wChg = maybeTransitionWeather(state, Math.max(0.2, hoursDelta));
  recordCombat(state, `${title}（本场耗时约 ${mins} 分钟${wChg.changed ? ` · 🌦️天气转为【${wChg.next}】` : ''}）`);

  // Rewards are granted only by an explicit DM settlement, not speculatively here.

  if (!Array.isArray(state.battleHistory)) state.battleHistory = [];
  state.battleHistory.unshift({
    id: 'bh_' + Date.now(),
    title: `${state.combat.locationName || '未知地点'} · ${state.combat.reason || '遭遇战'}`,
    result: title, phase, time: nowTime(), turns: state.combat.actionCount,
    enemies: state.combat.units.filter(u => isHostile(u)).map(e => `${e.name}(HP ${e.maxHp})`),
    storyStartId: state.combat.storyStartId || '', storyEndId: state.storyLog.at(-1)?.id || '', auditLog: [...(state.combat.auditLog || [])], dmSettled: false
  });
  addStory(state, '战役归档', 'combat', `${title}（共 ${state.combat.actionCount} 动，已存入历史战绩）`);
  pushPendingEvent(state, `刚刚结束了战斗【${state.combat.reason}】，结果：${title}（共 ${state.combat.actionCount} 动，耗时约 ${mins} 分钟，已自动计入游戏时间）`);
}

function applyStressIfMod(state, playerUnit, amount) {
  if (!hasMod(state, 'sanity_stress')) return;
  const p = state.players.find(x => x.id === playerUnit.id);
  if (!p) return;
  p.stress = Math.min(100, (Number(p.stress) || 0) + amount);
  if (p.stress >= 100) {
    p.stress = 20;
    const virtue = Math.random() < 0.25;
    if (virtue) {
      p.buffs.push({ id: 'b_vir_' + Date.now(), name: '✨美德觉醒', stat: 'atk', delta: 5, turns: 3 });
      recordCombat(state, `🌟 ${p.name} 压力爆表却觉醒了【美德】！(攻+5/3回)`);
    } else {
      p.buffs.push({ id: 'b_aff_' + Date.now(), name: '😵精神折磨', stat: '敏捷', delta: -2, turns: 3 });
      recordCombat(state, `🧠 ${p.name} 压力崩溃陷入【折磨】！(敏捷-2/3回)`);
    }
  }
}

export function advanceCombatQueue(state) {
  if (!state.combat?.active || state.combat.phase !== 'fighting') return null;
  if (state.combat.awaitingDm) return null;
  if (checkCombatEnd(state)) return null;

  const rs = getCombatRules(state);
  let guard = 0;
  while (guard++ < BALANCE.maxAutoSteps) {
    const alive = state.combat.units.filter(u => u.hp > 0);
    if (!alive.length) return;
    alive.sort((a, b) => a.av - b.av || Number(Boolean(b.isExtraTurn)) - Number(Boolean(a.isExtraTurn)));
    const actor = alive[0];
    state.combat.currentActorId = actor.id;
    if (!actor.isExtraTurn) state.combat.freeChainUsed = 0;
    const dt = actor.av;
    state.combat.elapsedAv = Math.round(((Number(state.combat.elapsedAv) || 0) + dt) * 10) / 10;
    for (const u of alive) u.av = Math.max(0, Math.round((u.av - dt) * 10) / 10);

    // Extra actions do not consume holderAction durations or trigger another DoT tick.
    if (!actor.isExtraTurn) tickUnitBuffsAndDots(state, actor);
    if (checkCombatEnd(state)) return;
    if (actor.hp <= 0) continue;

    // 1. Player Turn
    if (actor.isPlayer) {
      if (!actor.isExtraTurn) { actor.chainCount = 0; actor.guardingId = ''; }
      actor.extraTurnActive = Boolean(actor.isExtraTurn);
      actor.isExtraTurn = false;
      const pObj = state.players.find(p => p.id === actor.id);
      if (pObj) { actor.spd = getEffectiveSpeed(pObj); actor.atk = getEffectiveAtk(pObj); actor.def = getEffectiveDef(pObj); }
      const curTarget = state.combat.units.find(u => u.id === state.combat.selectedEnemyId && isLivingHostile(u));
      if (!curTarget) state.combat.selectedEnemyId = state.combat.units.find(u => isLivingHostile(u))?.id || null;
      return null;
    }

    // 1.5 Environment / Weather / Sudden Event Track Turn
    if (actor.isEnv) {
      actor.name = `环境·${state.weather || '晴朗'}`;
      const chance = Number(state.combat.dmTakeoverChance ?? state.dmTakeoverChance ?? 0) || 0;
      const manualTakeover = Boolean(actor.dmControlled);
      const randomTakeover = !manualTakeover && chance > 0 && Math.random() * 100 < chance;
      if (manualTakeover || randomTakeover) {
        actor.dmControlled = false;
        actor.av = actionAv(state, actor.spd || 100, 1.0);
        state.combat.awaitingDm = true;
        recordCombat(state, `🎭【DM 接管环境轨】${manualTakeover ? 'DM 主动接管' : `触发 ${chance}% 随机事件接管`}，等待 DM 演绎天气/突发事件…`);
        return {
          triggerDmPrompt: `【DM 接管环境/天气/突发事件轨】现在轮到战场环境轨（\`combat.units.env_track\`，当前天气：${state.weather || '晴朗'}）行动。请 DM 简短演绎一段环境变动、天气异象或突发事件，并按需通过 patch_state 落账（如修改 weather、地形、单位状态或拉 NPC 进场）。注意：本次接管已自动取消，如下一轮需继续接管请重新将 \`combat.units.env_track.dmControlled\` 设为 \`true\`。`
        };
      }
      const pulse = applyWeatherPulse(state);
      if (pulse.applied) recordCombat(state, pulse.text);
      actor.av = actionAv(state, actor.spd || 100, 1.0);
      if (checkCombatEnd(state)) return null;
      continue;
    }

    // 2. Fate / Environment Track Turn
    if (actor.isFate) {
      actor.escalation = (actor.escalation || 0) + 1;
      const dmgBoost = Math.min(12, actor.escalation * 2);
      const aliveE = state.combat.units.filter(u => isLivingHostile(u));
      // Neutral battlefield event: can hinder either side, rather than always harming enemies.
      const targets = actor.escalation % 2 === 0 ? aliveE : state.combat.units.filter(u => u.isPlayer && u.hp > 0);
      targets.forEach(u => resolveDamage({ state, source: actor, target: u, rawAmount: dmgBoost, ignoreDef: true }));
      recordCombat(state, `🌀【命运轨 ${actor.escalation}】环境余波波及${actor.escalation % 2 === 0 ? '敌方' : '我方'}，基础伤害 ${dmgBoost}`);
      actor.av = actionAv(state,actor.spd, 1.0);
      if (checkCombatEnd(state)) return;
      continue;
    }

    // 3. HSR Summon Auto-Turn
    if (actor.isSummon) {
      const enemies = state.combat.units.filter(u => isLivingHostile(u));
      if (enemies.length) {
        const t = enemies[0];
        const hit = resolveElementHit(state, t, actor.element || '量子', actor.atk, { archetype: '召唤', toughnessDmg: 15 }, { attackerUnit: actor, allEnemies: enemies, combat: state.combat });
        const res = resolveDamage({ state, source: actor, target: t, rawAmount: hit.dmg, damageType: actor.element || '量子' });
        recordCombat(state, `🤖 召唤物【${actor.name}】协同攻击 ${t.name} -${res.finalDmg}！${hit.note}`);
      }
      actor.remainingTurns = (actor.remainingTurns ?? 3) - 1;
      if (actor.remainingTurns <= 0) { actor.hp = 0; recordCombat(state, `💨 召唤物【${actor.name}】退场。`); }
      else actor.av = actionAv(state,actor.spd, 1.0);
      state.combat.actionCount += 1;
      if (checkCombatEnd(state)) return;
      continue;
    }

    // 3.5 DM Unit Takeover (Manual 1-shot or Random Chance) & Ally/Neutral NPC Turn
    const takeoverChance = Number(state.combat.dmTakeoverChance ?? state.dmTakeoverChance ?? 0) || 0;
    const isManualTakeover = Boolean(actor.dmControlled);
    const isRandomTakeover = !isManualTakeover && takeoverChance > 0 && Math.random() * 100 < takeoverChance;
    if (isManualTakeover || isRandomTakeover) {
      actor.dmControlled = false;
      actor.av = actionAv(state, actor.spd || 100, 1.0);
      state.combat.actionCount += 1;
      state.combat.awaitingDm = true;
      const factionLabel = actor.faction === 'ally' ? '友军NPC' : actor.faction === 'neutral' ? '中立单位' : '敌方单位';
      recordCombat(state, `🎭【DM 接管行动】轮到 ${factionLabel}【${actor.name}】，等待 DM 亲自演绎并落账…`);
      return {
        triggerDmPrompt: `【DM 接管单位行动】现在轮到 ${factionLabel}【${actor.name}】(\`${actor.id}\`, HP ${actor.hp}/${actor.maxHp}) 行动（${isManualTakeover ? '由你主动接管' : `触发 ${takeoverChance}% 随机接管`}）。请 DM 演绎它的行动并通过 patch_state 结算伤害/状态/阵营变动（或用 end_combat 结束战斗）。注意：该单位的 \`dmControlled\` 已自动取消恢复自动 AI，如下一回合仍需接管请重新设为 \`true\`。`
      };
    }

    if (actor.faction === 'ally') {
      const hostile = state.combat.units.filter(u => isLivingHostile(u));
      if (hostile.length) {
        const t = hostile[0];
        const r = resolveDamage({ state, source: actor, target: t, rawAmount: actor.atk, damageType: '物理' });
        recordCombat(state, `🤝 友军【${actor.name}】协助攻击 ${t.name}，护盾 -${r.shieldAbsorbed} / HP -${r.hpLost}！`);
      } else {
        recordCombat(state, `🤝 友军【${actor.name}】保持警戒。`);
      }
      actor.av = actionAv(state, actor.spd || 100, 1.0);
      state.combat.actionCount += 1;
      if (checkCombatEnd(state)) return null;
      continue;
    }

    if (actor.faction === 'neutral') {
      recordCombat(state, `🕊️ 中立单位【${actor.name}】在战场边缘观望。`);
      actor.av = actionAv(state, actor.spd || 100, 1.0);
      state.combat.actionCount += 1;
      continue;
    }

    // 4. Enemy Turn (with Defend Cover Guard + Counter-attack!)
    if (rs.hasToughness && actor.maxToughness > 0 && actor.toughness === 0) {
      actor.toughness = actor.maxToughness;
      recordCombat(state, `🔄 ${actor.name} 恢复了韧性条！`);
    }

    const alivePlayers = state.combat.units.filter(u => (u.isPlayer || u.faction === 'ally' || u.isSummon) && !u.isFate && !u.isEnv && u.hp > 0);
    if (!alivePlayers.length) { checkCombatEnd(state); return; }

    const intent = actor.nextIntent || { type: 'attack' };
    state.combat.actionCount += 1;

    const pickEnemyDamageElement = (explicitEl = '') => {
      if (explicitEl && explicitEl !== '物理') return explicitEl;
      const nonPhys = (actor.elements || [actor.element]).filter(x => x && x !== '物理');
      if (nonPhys.length && Math.random() < clamp(finiteNumber(actor.elementChance, nonPhys.length >= 2 ? 0.75 : 0.65), 0, 1)) {
        return nonPhys[Math.floor(Math.random() * nonPhys.length)];
      }
      return '物理';
    };

    const handleSingleHit = (rawTarget, rawDmg, dmgType, labelPrefix, canCover = true) => {
      // Check Defend Cover Guard (援护挡刀)!
      const guardian = canCover && alivePlayers.find(g => g.id !== rawTarget.id && g.guardingId === rawTarget.id && g.hp > 0);
      const actualTarget = guardian || rawTarget;
      if (actualTarget.hp <= 0 || actor.hp <= 0) return;
      const guardTag = guardian ? `（🛡️${guardian.name}援护挡刀！）` : '';
      let finalRaw = rawDmg;
      let elNote = '';
      if (dmgType && dmgType !== '物理') {
        const er = resolveElementHit(state, actualTarget, dmgType, rawDmg, {}, { attackerUnit: actor, allEnemies: alivePlayers, combat: state.combat });
        finalRaw = er.dmg;
        elNote = er.note || '';
        if (rs.hasSurfaces) elNote += resolveSurfaceInteraction(state, actualTarget.pos, dmgType, actor, '');
      }
      const r = resolveDamage({ state, source: actor, target: actualTarget, rawAmount: finalRaw, damageType: dmgType });
      const elTag = dmgType && dmgType !== '物理' ? `[${dmgType}]` : '';
      recordCombat(state, `${labelPrefix}${elTag} ${actualTarget.name}${guardTag}，护盾吸收 ${r.shieldAbsorbed}，HP -${r.hpLost}${elNote}！(余 ${actualTarget.hp}/${actualTarget.maxHp})`);
      if (r.hpLost > 0) applyStressIfMod(state, actualTarget, r.hpLost >= 18 ? 18 : 8);
      if (actualTarget.isSummon && actualTarget.hp <= 0) {
        recordCombat(state, `💥 召唤物【${actualTarget.name}】被击毁退场！`);
      }

      // HSR Counter Archetype (零 AV 自动反击，限定次数!)
      if (actualTarget.counterReady && (actualTarget.counterCharges ?? 1) > 0 && actualTarget.hp > 0 && actor.hp > 0 && consumeFreeChain(state, 'counter')) {
        actualTarget.counterCharges = Math.max(0, (actualTarget.counterCharges ?? 1) - 1);
        const cDmg = resolveDamage({ state, source: actualTarget, target: actor, rawAmount: Math.round(actualTarget.atk * 1.1), damageType: '物理', canCrit: true });
        const remNote = actualTarget.counterCharges > 0 ? `（余 ${actualTarget.counterCharges} 次）` : '（反击次数已耗尽）';
        recordCombat(state, `⚔️【零 AV 反击】${actualTarget.name} 借势反击 ${actor.name}，护盾 ${cDmg.shieldAbsorbed}，HP -${cDmg.hpLost}${remNote}！`);
        if (actualTarget.counterCharges <= 0) {
          actualTarget.counterReady = false;
          const cp = state.players.find(x => x.id === actualTarget.id);
          if (cp) { cp.buffs = (cp.buffs || []).filter(b => b.name !== '⚔️反击架势'); actualTarget.buffs = cp.buffs; }
        }
        triggerSkillPassives(state, 'onCounter', { actor: actualTarget, target: actor });
      }
    };

    if (intent.type === 'skill' && intent.skill) {
      const sk = intent.skill;
      if (sk.scope === 'aoe_allies') {
        const hitStrs = [];
        for (const tp of alivePlayers) {
          handleSingleHit(tp, Math.round(actor.atk * (sk.mult ?? 1.0) * areaFactor(alivePlayers.length)), pickEnemyDamageElement(sk.element), `👹${actor.name} 群攻命中`, false);
          hitStrs.push(tp.name);
        }
        recordCombat(state, `👹 ${actor.name} 施放群攻【${sk.name}】：${hitStrs.join('，')}！`);
      } else {
        const target = pickEnemyTarget(actor, alivePlayers);
        handleSingleHit(target, Math.round(actor.atk * (sk.mult ?? 1.3)), pickEnemyDamageElement(sk.element), `👹 ${actor.name} 施放【${sk.name}】命中`);
      }
      if ((actor.tier === 'elite' || actor.tier === 'boss') && Math.random() < 0.15) {
        pushPendingEvent(state, `精英/Boss【${actor.name}】施放了【${sk.name}】，可由 DM 补充戏剧化演出。`);
      }
    } else {
      const target = pickEnemyTarget(actor, alivePlayers);
      const pObj = state.players.find(p => p.id === target.id);
      const dodge = Math.max(5, Math.min(40, 8 + (pObj ? getEffectiveStatMod(pObj, '敏捷') : 0) * 5));
      if (Math.random() * 100 < dodge) {
        recordCombat(state, `💨 ${actor.name} 攻击 ${target.name}，被灵巧闪避！`);
        if (target.counterReady && (target.counterCharges ?? 1) > 0 && target.hp > 0 && actor.hp > 0 && consumeFreeChain(state, 'counter')) {
          target.counterCharges = Math.max(0, (target.counterCharges ?? 1) - 1);
          const cDmg = resolveDamage({ state, source: target, target: actor, rawAmount: Math.round(target.atk * 1.1), damageType: '物理', canCrit: true });
          const remNote = target.counterCharges > 0 ? `（余 ${target.counterCharges} 次）` : '（反击次数已耗尽）';
          recordCombat(state, `⚔️【闪避反击】${target.name} 借势反击 ${actor.name}，护盾 ${cDmg.shieldAbsorbed}，HP -${cDmg.hpLost}${remNote}！`);
          if (target.counterCharges <= 0) {
            target.counterReady = false;
            const cp = state.players.find(x => x.id === target.id);
            if (cp) { cp.buffs = (cp.buffs || []).filter(b => b.name !== '⚔️反击架势'); target.buffs = cp.buffs; }
          }
          triggerSkillPassives(state, 'onCounter', { actor: target, target: actor });
        }
      } else handleSingleHit(target, Math.round(actor.atk * (0.9 + Math.random() * 0.2)), pickEnemyDamageElement(), `💢 ${actor.name} 袭击`);
    }

    for (const b of actor.buffs || []) if (b.kind === 'fixate') b.turns -= 1;
    actor.buffs = (actor.buffs || []).filter(b => b.kind !== 'fixate' || b.turns > 0);
    actor.nextIntent = chooseNextEnemyIntent(actor);
    actor.av = actionAv(state,actor.spd, 1.0);
    if (checkCombatEnd(state)) return;
  }
  throw new Error('自动行动过多，战斗已回滚；请 DM 检查行动队列');
}

export function applyServerAction(state, action) {
  const { type, payload = {} } = action || {};
  let triggerDmPrompt = null;
  const rs = getCombatRules(state);

  switch (type) {
    case 'stage_action': {
      const { playerId, text, skip } = payload;
      if (!state.players.some(p => p.id === playerId)) throw new Error('无效的角色 ID');
      if (!state.stagedActions) state.stagedActions = {};
      state.stagedActions[playerId] = skip ? { type: 'skip', text: '（本回合观望）', at: nowTime() } : { type: 'action', text: String(text || '').trim(), at: nowTime() };
      break;
    }
    case 'withdraw_stage': { if (state.stagedActions) delete state.stagedActions[payload.playerId]; break; }
    case 'commit_staged': {
      if (state.combat.active) throw new Error('战斗中禁止自由叙事');
      const entries = Object.entries(state.stagedActions || {});
      if (!entries.length) throw new Error('尚未有玩家暂存行动');
      const lines = [];
      const stagedMap = state.stagedActions || {};
      for (const p of (state.players || [])) {
        const act = stagedMap[p.id];
        if (act && !act.skip) {
          lines.push(`- **${p.name}** (\`${p.id}\`)：${act.text}`);
          addStory(state, p.name, 'player', act.text);
        } else {
          lines.push(`- **${p.name}** (\`${p.id}\`)：【原地观望 / 保持戒备】`);
        }
      }
      state.stagedActions = {};
      triggerDmPrompt = `本回合小队联合声明：\n${lines.join('\n')}`;
      break;
    }
    case 'quick_roll': { const r = rollCheck(state, payload.playerId, payload.stat, payload.dc || 12, payload.reason || '手动检定'); return { result: r }; }
    case 'edit_player': {
      const p = state.players.find(x => x.id === payload.playerId);
      if (!p) throw new Error('找不到角色');
      const f = payload.fields || {};
      if (f.name !== undefined) p.name = String(f.name).trim() || p.name;
      if (f.role !== undefined) p.role = String(f.role).trim() || p.role;
      if (f.avatar !== undefined) p.avatar = String(f.avatar).trim() || '🧑';
      if (f.bio !== undefined) p.bio = String(f.bio);
      if (f.pos !== undefined) p.pos = String(f.pos);
      if (f.maxHp !== undefined) { p.maxHp = Math.max(10, Number(f.maxHp) || p.maxHp); p.hp = Math.min(p.hp, p.maxHp); }
      if (f.maxMp !== undefined) { p.maxMp = Math.max(0, Number(f.maxMp) || p.maxMp); p.mp = Math.min(p.mp, p.maxMp); }
      if (f.atk !== undefined) p.atk = Math.max(1, Number(f.atk) || p.atk);
      if (f.def !== undefined) p.def = Math.max(0, Number(f.def) || 0);
      if (f.mods) { for (const st of STAT_NAMES) if (f.mods[st] !== undefined) p.mods[st] = Math.max(-3, Math.min(6, Number(f.mods[st]) || 0)); }
      const u = state.combat?.units?.find(u => u.id === p.id);
      if (u) Object.assign(u, { hp: p.hp, maxHp: p.maxHp, name: p.name, avatar: p.avatar, pos: p.pos, atk: getEffectiveAtk(p), def: getEffectiveDef(p), spd: getEffectiveSpeed(p) });
      break;
    }
    case 'add_player': {
      if (state.combat?.active && state.combat.phase === 'fighting') throw new Error('战斗中不能改变队伍成员');
      if (state.players.length >= 6) throw new Error('小队最多 6 人');
      const src = payload.player || {};
      state.players.push({
        id: 'p_' + Date.now().toString(36), name: src.name || `新冒险者 ${state.players.length + 1}`,
        role: src.role || '自由佣兵', avatar: src.avatar || '🧑', bio: src.bio || '',
        hp: Number(src.maxHp) || 95, maxHp: Number(src.maxHp) || 95,
        mp: Number(src.maxMp) || 40, maxMp: Number(src.maxMp) || 40,
        atk: Number(src.atk) || 17, def: Number(src.def) || 6, shield: 0, stress: 0, stacks: 0, pos: src.pos || '近身',
        mods: src.mods ? { ...src.mods } : { '力量': 1, '敏捷': 1, '智力': 1, '感知': 1, '魅力': 0 },
        buffs: [], proficiency: {}, privateClues: [], skills: [], items: []
      });
      break;
    }
    case 'remove_player': {
      if (state.combat?.active && state.combat.phase === 'fighting') throw new Error('战斗中不能改变队伍成员');
      if (state.players.length <= 1) throw new Error('至少保留 1 名角色');
      state.players = state.players.filter(p => p.id !== payload.playerId);
      if (state.stagedActions) delete state.stagedActions[payload.playerId];
      break;
    }
    case 'import_library_player': {
      if (state.combat?.active && state.combat.phase === 'fighting') throw new Error('战斗中不能替换角色');
      const { charObj, slotIdx } = payload;
      const clone = JSON.parse(JSON.stringify(charObj));
      clone.hp = clone.maxHp; clone.mp = clone.maxMp; clone.shield = 0;
      if (slotIdx === -1) {
        if (state.players.length >= 6) throw new Error('小队最多 6 人');
        clone.id = 'p_' + Date.now().toString(36); state.players.push(clone);
      } else if (state.players[slotIdx]) { clone.id = state.players[slotIdx].id; state.players[slotIdx] = clone; }
      break;
    }
    case 'save_skill': {
      const p = state.players.find(x => x.id === payload.playerId);
      if (!p) throw new Error('找不到角色');
      const raw = payload.skill || {};
      const existing = payload.isNew ? {} : p.skills.find(sk => sk.id === raw.id);
      if (!existing) throw new Error('找不到要编辑的技能');
      const sk = normalizeSkill(raw, existing);
      if (payload.isNew && p.skills.some(x => x.id === sk.id)) throw new Error('技能 ID 已存在');
      if (payload.isNew) p.skills.push(sk);
      else { const idx = p.skills.findIndex(s => s.id === sk.id); if (idx !== -1) p.skills[idx] = sk; }
      break;
    }
    case 'reorder_skill': {
      const p = state.players.find(x => x.id === payload.playerId);
      if (!p) throw new Error('找不到角色');
      const idx = p.skills.findIndex(x => x.id === payload.skillId);
      const next = idx + (payload.direction === 'up' ? -1 : payload.direction === 'down' ? 1 : 0);
      if (idx === -1 || next < 0 || next >= p.skills.length) break;
      [p.skills[idx], p.skills[next]] = [p.skills[next], p.skills[idx]];
      break;
    }
    case 'quantum_flashback': {
      if (!hasMod(state, 'quantum_bag')) throw new Error('尚未启用量子行囊 Mod');
      const player = state.players.find(x => x.id === payload.playerId);
      if (!player) throw new Error('无效角色');
      player.quantumUsedScene = player.quantumUsedScene || null;
      if (player.quantumUsedScene === `${state.world.id}:${state.sceneSerial || 0}`) throw new Error('本场景闪回机会已使用');
      player.quantumUsedScene = `${state.world.id}:${state.sceneSerial || 0}`;
      const text = String(payload.text || '紧急闪回准备').slice(0, 180);
      addStory(state, player.name, 'system', `🎒【量子闪回】${player.name} 声明：${text}（本场景已用，待 DM 裁定）`);
      pushPendingEvent(state, `【量子闪回】${player.name}: ${text}`);
      triggerDmPrompt = `角色 ${player.name} 使用本场景唯一一次量子闪回：${text}，请 DM 裁定合理后果。`;
      break;
    }
    case 'delete_skill': { const p = state.players.find(x => x.id === payload.playerId); if (p) p.skills = p.skills.filter(s => s.id !== payload.skillId); break; }
    case 'add_item': {
      const p = state.players.find(x => x.id === payload.playerId);
      if (!p) throw new Error('找不到角色');
      const it = payload.item;
      if (!it || typeof it !== 'object') throw new Error('无效物品');
      const sl = Math.max(0, Number(it.slots) || 0);
      if (playerSlots(p) + sl > 13) throw new Error('超过 13 格负重上限');
      p.items.push({ ...it, id: 'it_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), slots: sl, equipped: false });
      break;
    }
    case 'update_item': {
      const p = state.players.find(x => x.id === payload.playerId);
      if (!p) throw new Error('找不到角色');
      const idx = p.items.findIndex(x => x.id === payload.itemId);
      if (idx === -1) throw new Error('找不到物品');
      const prev = p.items[idx];
      const it = payload.item || {};
      const sl = Math.max(0, Number(it.slots ?? prev.slots) || 0);
      const delta = sl - (Number(prev.slots) || 0);
      if (delta > 0 && playerSlots(p) + delta > 13) throw new Error('超过 13 格负重上限');
      const nextMods = it.type === 'gear' ? { ...(it.mods || {}) } : undefined;
      p.items[idx] = {
        ...prev,
        ...it,
        id: prev.id,
        slots: sl,
        equipped: it.type === 'gear' ? Boolean(prev.equipped) : false,
        dmJudged: Boolean(it.dmJudged || it.type === 'dm_judged'),
        ...(it.type === 'gear' ? { mods: nextMods, effect: undefined } : it.type === 'consumable' ? { effect: it.effect, mods: undefined } : { mods: undefined, effect: undefined })
      };
      break;
    }
    case 'remove_item': {
      const p = state.players.find(x => x.id === payload.playerId);
      if (!p) throw new Error('找不到角色');
      const it = p.items.find(x => x.id === payload.itemId);
      if (!it) throw new Error('找不到物品');
      if (state.combat?.active && state.combat.phase === 'fighting' && it.equipped) throw new Error('战斗中不能丢弃已装备物品');
      if (it.locked) throw new Error('该物品不可丢弃');
      p.items = p.items.filter(x => x.id !== payload.itemId);
      if (!Array.isArray(state.sceneLoot)) state.sceneLoot = [];
      const curNode = (state.nodes || []).find(n => n.id === state.location);
      state.sceneLoot.push({ ...it, id: 'sl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5), equipped: false, nodeId: state.location || '', droppedBy: p.name });
      addStory(state, p.name, 'system', `📦 **${p.name}** 将【${it.name}】丢弃在了「${curNode?.name || '当前地点'}」地面（可在地图或战场拾取）。`);
      break;
    }
    case 'discard_loot': {
      if (!Array.isArray(state.sceneLoot)) state.sceneLoot = [];
      state.sceneLoot = state.sceneLoot.filter(x => x.id !== payload.lootId);
      break;
    }
    case 'toggle_equip': {
      const p = state.players.find(x => x.id === payload.playerId);
      if (!p) throw new Error('找不到角色');
      const it = p.items.find(x => x.id === payload.itemId);
      if (!it || it.type !== 'gear') throw new Error('不可装备');
      let combatActor = null;
      if (state.combat?.active && state.combat.phase === 'fighting') {
        if (state.combat.awaitingDm) throw new Error('等待 DM 裁定，暂不可换装');
        combatActor = currentCombatActor(state);
        if (!combatActor || combatActor.id !== p.id) throw new Error(`当前是 ${combatActor?.name || '他人'} 的回合，轮到你时才可战中换装`);
      }
      if (it.equipped) it.equipped = false;
      else {
        if (it.slotType && it.slotType !== 'none') for (const o of p.items) if (o.id !== it.id && o.type === 'gear' && o.slotType === it.slotType && o.equipped) o.equipped = false;
        it.equipped = true;
      }
      const cu = state.combat?.units?.find(u => u.id === p.id);
      if (cu) {
        cu.atk = getEffectiveAtk(p);
        cu.def = getEffectiveDef(p);
        cu.spd = getEffectiveSpeed(p);
      }
      if (combatActor) {
        combatActor.av = Math.max(combatActor.deferredAv || 0, actionAv(state, getEffectiveSpeed(p), 0.8));
        combatActor.deferredAv = 0;
        combatActor.extraTurnActive = false;
        state.combat.actionCount += 1;
        recordCombat(state, `🎒【战中换装】${p.name} ${it.equipped ? '装备了' : '卸下了'}【${it.name}】（0.8×AV）。`);
        triggerDmPrompt = advanceCombatQueue(state)?.triggerDmPrompt || null;
      }
      break;
    }
    case 'use_item': {
      const p = state.players.find(x => x.id === payload.playerId);
      if (!p) throw new Error('找不到角色');
      const it = p.items.find(x => x.id === payload.itemId);
      if (!it) throw new Error('找不到物品');
      let combatActor = null;
      if (it.type === 'gear') throw new Error('装备不能作为消耗品使用');
      const isReviveItem = Boolean(it.effect?.revive);
      if (p.hp <= 0 && !isReviveItem) throw new Error('倒地角色只能使用复活道具（或点击强撑起身）');
      if (state.combat.active && state.combat.phase === 'fighting') {
        if (state.combat.awaitingDm) throw new Error('等待 DM 裁定，暂不可行动');
        combatActor = currentCombatActor(state);
        if (!combatActor || combatActor.id !== p.id) throw new Error(`当前是 ${combatActor?.name || '他人'} 的回合`);
      }
      if (it.dmJudged || it.type === 'dm_judged') {
        const noteStr = it.note ? `（物品说明：${it.note}）` : '';
        addStory(state, p.name, 'system', `🎒 **${p.name}** 声明使用【${it.name}】（DM 现场裁定，默认保留在背包）`);
        pushPendingEvent(state, `玩家 ${p.name}(\`${p.id}\`) 声明使用现场裁定道具【${it.name}】${noteStr}，默认未移除，请 DM 裁定效果。`);
        if (combatActor) { combatActor.av = Math.max(combatActor.deferredAv || 0, actionAv(state, getEffectiveSpeed(p), 0.9)); combatActor.deferredAv = 0; combatActor.extraTurnActive = false; state.combat.actionCount += 1; state.combat.awaitingDm = true; }
        triggerDmPrompt = `【现场裁定物品】${p.name}(\`${p.id}\`) 正在${combatActor ? '战斗中' : '当前场景'}使用【${it.name}】${noteStr}。请 DM 结合当前场景与战况立刻裁定其具体效果，并通过 patch_state 落账（若判定为一次性消耗品请主动移除，否则保留在背包）。`;
        break;
      }
      const eff = it.effect || { hp: 30, mp: 0, actionCost: 0.9 };
      const targetP = eff.revive
        ? (state.players.find(x => x.id === payload.targetPlayerId && x.hp <= 0) || (p.hp <= 0 ? p : state.players.find(x => x.hp <= 0)) || p)
        : p;
      const wasDown = targetP.hp <= 0;
      if (eff.revive && wasDown) {
        targetP.hp = Math.min(targetP.maxHp, Math.max(1, Number(eff.hp) || Math.round(targetP.maxHp * 0.25)));
      } else if (eff.hp) {
        targetP.hp = Math.min(targetP.maxHp, targetP.hp + Number(eff.hp));
      }
      if (eff.mp) targetP.mp = Math.min(targetP.maxMp, targetP.mp + Number(eff.mp));
      p.items = p.items.filter(x => x.id !== it.id);
      const targetCu = state.combat?.units?.find(u => u.id === targetP.id);
      if (targetCu) {
        targetCu.hp = targetP.hp;
        if (eff.revive && wasDown) targetCu.av = actionAv(state, getEffectiveSpeed(targetP), 1.0);
      }
      if (combatActor) {
        combatActor.hp = p.hp; combatActor.av = Math.max(combatActor.deferredAv || 0, actionAv(state,getEffectiveSpeed(p), finiteNumber(eff.actionCost, 0.9))); combatActor.deferredAv = 0; combatActor.extraTurnActive = false;
        state.combat.actionCount += 1;
        recordCombat(state, eff.revive && wasDown
          ? `🍳 ${p.name} 使用复活道具【${it.name}】，将 **${targetP.name}** 拉起至 ${targetP.hp}/${targetP.maxHp} HP！`
          : `🧪 ${p.name} 使用【${it.name}】(HP+${eff.hp || 0} MP+${eff.mp || 0})`);
        triggerDmPrompt = advanceCombatQueue(state)?.triggerDmPrompt || null;
      } else addStory(state, p.name, 'system', eff.revive && wasDown
        ? `🍳 **${p.name}** 使用【${it.name}】复活了 **${targetP.name}**（恢复至 ${targetP.hp}/${targetP.maxHp} HP）！`
        : `🧪 **${p.name}** 使用了【${it.name}】`);
      break;
    }
    case 'pickup_loot': {
      const idx = state.sceneLoot.findIndex(x => x.id === payload.lootId);
      if (idx === -1) throw new Error('掉落物已拾取');
      const item = state.sceneLoot[idx];
      if (item.nodeId && item.nodeId !== state.location) throw new Error('该物品在别的地图节点，请先前往对应地点再拾取');
      const p = state.players.find(x => x.id === payload.playerId) || state.players[0];
      if (playerSlots(p) + (Number(item.slots) || 0) > 13) throw new Error('超过 13 格上限');
      const { nodeId: _n, droppedBy: _d, ...cleanItem } = item;
      p.items.push({ ...cleanItem, id: 'it_' + Date.now() });
      state.sceneLoot.splice(idx, 1);
      addStory(state, '拾取物品', 'system', `🎒 **${p.name}** 拾取了【${item.name}】。`);
      break;
    }
    case 'second_wind': {
      // 0 HP Dramatic Choice: stand back up with 25% HP + 1-slot locked Scar!
      const p = state.players.find(x => x.id === payload.playerId);
      if (!p || p.hp > 0) throw new Error('仅濒死角色可发动强撑起身');
      const inFight = Boolean(state.combat?.active && state.combat.phase === 'fighting');
      if (inFight && p.secondWindBattleId === state.combat.battleId) throw new Error('本场战斗已经强撑起身');
      if (inFight) p.secondWindBattleId = state.combat.battleId;
      p.hp = Math.min(p.maxHp, Math.max(1, Math.round(p.maxHp * 0.25)));
      p.items.push({ id: 'scar_' + Date.now(), name: '重伤旧患', slots: 1, type: 'dm_judged', locked: true, dmJudged: true, note: '濒死强撑留下的伤势，治愈前占 1 格不可丢弃' });
      const cu = state.combat?.units?.find(u => u.id === p.id);
      if (cu) { cu.hp = p.hp; cu.av = actionAv(state,getEffectiveSpeed(p), 1.0); }
      addStory(state, p.name, 'combat', `❤️‍🩹 **${p.name}** 咬牙强撑起身（恢复 ${p.hp} HP，背负 1 格不可弃【重伤旧患】）！`);
      if (state.combat.active) recordCombat(state, `❤️‍🩹 ${p.name} 强撑起身继续战斗！`);
      break;
    }
    case 'travel': {
      if (state.combat.active) throw new Error('战斗中无法移动');
      const cur = state.nodes.find(n => n.id === state.location);
      const target = state.nodes.find(n => n.id === payload.nodeId);
      if (!cur || !target) throw new Error('无效目标节点');
      if (cur.id === target.id) break;
      if (!(cur.links || []).includes(target.id) && !(target.links || []).includes(cur.id)) throw new Error(`【${target.name}】与当前位置不相邻`);
      const hours = calcTravelHours(state.players);
      const timeKey = Object.keys(state.resources || {}).find(k => k.includes('时间')) || '时间(小时)';
      state.resources[timeKey] = Math.round(((Number(state.resources[timeKey]) || 0) + hours) * 10) / 10;
      const isFirst = !state.visited.includes(target.id);
      state.location = target.id; state.selectedNodeId = target.id; state.sceneSerial = (state.sceneSerial || 0) + 1;
      if (isFirst) state.visited.push(target.id);
      for (const lk of (target.links || [])) if (!state.known.includes(lk)) state.known.push(lk);
      const triggered = checkTimedEvents(state);
      const weather = maybeTransitionWeather(state, hours);
      if (weather.changed) addStory(state, '天气', 'system', `🌦️ 天气转为【${weather.next}】`);
      addStory(state, '地图移动', 'system', `🧭 耗时 **${hours}h** 抵达 **${target.icon} ${target.name}**。`);
      if (isFirst || (!target.safe && Math.random() < 0.25) || triggered.length) triggerDmPrompt = `小队耗时 ${hours}h 抵达【${target.name}】（${isFirst ? '首次探索' : '重访事件'}），请描写遭遇。`;
      break;
    }
    case 'create_detour': {
      if (state.combat.active) throw new Error('战斗中无法开辟');
      const cur = state.nodes.find(n => n.id === state.location) || state.nodes[0];
      const nid = 'n_' + Date.now().toString(36);
      state.nodes.push({ id: nid, name: String(payload.name || '新地点').trim(), icon: '🗺️', x: Math.min(540, Math.max(60, (cur.x || 200) + (Math.random() * 140 - 70))), y: Math.min(280, Math.max(50, (cur.y || 150) + (Math.random() * 120 - 60))), safe: false, danger: Math.max(1, Math.min(5, Number(payload.danger) || 3)), bgm: payload.bgm || null, desc: String(payload.desc || '玩家新开辟地点').trim(), secret: '', notes: ['新路径'], terrainChanges: [], links: [cur.id] });
      cur.links.push(nid); state.known.push(nid);
      if (payload.moveNow !== false) triggerDmPrompt = applyServerAction(state, { type: 'travel', payload: { nodeId: nid } }).triggerDmPrompt;
      break;
    }
    case 'rest': {
      if (state.combat.active) throw new Error('战斗中无法休整');
      const hours = Math.max(1, Math.min(12, Number(payload.hours) || 4));
      const watcherId = payload.watcherId || '';
      if (watcherId && !state.players.some(p => p.id === watcherId && p.hp > 0)) throw new Error('望风角色无效或已倒地');
      const node = state.nodes.find(n => n.id === state.location) || state.nodes[0];
      const timeKey = Object.keys(state.resources || {}).find(k => k.includes('时间')) || '时间(小时)';
      if (node.safe) {
        state.resources[timeKey] = Math.round(((Number(state.resources[timeKey]) || 0) + hours) * 10) / 10;
        const pct = Math.min(1, hours * 0.15);
        for (const p of state.players) { p.hp = Math.min(p.maxHp, p.hp + Math.round(p.maxHp * pct)); p.mp = Math.min(p.maxMp, p.mp + Math.round(p.maxMp * pct)); if (p.stress) p.stress = Math.max(0, p.stress - hours * 8); }
        checkTimedEvents(state);
        maybeTransitionWeather(state, hours);
        addStory(state, '安全休整', 'system', `⛺ 安全点休整 **${hours}h**，恢复 ${Math.round(pct * 100)}% HP/MP。`);
        break;
      }
      const danger = Number(node.danger) || 3;
      const ambushed = Math.random() < Math.min(0.85, (watcherId ? 0.025 : 0.055) * danger * hours);
      const actualH = ambushed ? Math.max(1, Math.round(hours * 0.5)) : hours;
      state.resources[timeKey] = Math.round(((Number(state.resources[timeKey]) || 0) + actualH) * 10) / 10;
      for (const p of state.players) { const pct = Math.min(0.85, actualH * (p.id === watcherId ? 0.05 : 0.10)); p.hp = Math.min(p.maxHp, p.hp + Math.round(p.maxHp * pct)); p.mp = Math.min(p.maxMp, p.mp + Math.round(p.maxMp * pct)); }
      checkTimedEvents(state);
      maybeTransitionWeather(state, actualH);
      addStory(state, '野外休整', 'system', ambushed ? `⚠️ 野外休整第 ${actualH}h 遭遇突袭打断！` : `🔥 野外平安休整 ${hours}h。`);
      if (ambushed) { pushPendingEvent(state, `野外休整第 ${actualH}h 遇袭打断`); triggerDmPrompt = `小队在【${node.name}】野外休整遇袭，请安排遭遇并视情况调用 start_combat。`; }
      break;
    }
    case 'combat_select_enemy': { if (state.combat.active) { if (!state.combat.units.some(u => u.id === payload.enemyId && isLivingHostile(u))) throw new Error('请选择存活敌方目标'); state.combat.selectedEnemyId = payload.enemyId; } break; }
    case 'start_combat': {
      const result = startCombatState(state, payload.enemies, payload.playerPositions, payload.reason || '遭遇战斗');
      triggerDmPrompt = result?.triggerDmPrompt || null;
      break;
    }
    case 'combat_start_demo': {
      const encounter = makeDemoEncounter(state, payload.difficulty || 'training');
      triggerDmPrompt = startCombatState(state, encounter.enemies, {}, encounter.reason)?.triggerDmPrompt || null;
      break;
    }
    case 'combat_mark_settled': {
      if (state.combat?.active && state.combat.phase === 'fighting') throw new Error('战斗尚未结束');
      if (state.combat) state.combat.dmSettled = true;
      state.lastFailedDmPrompt = '';
      const latest = (state.battleHistory || [])[0];
      if (latest) latest.dmSettled = true;
      break;
    }
    case 'combat_settle_demo': {
      if (!state.combat.active || state.combat.phase === 'fighting' || state.combat.dmSettled) throw new Error('这场战斗不能重复结算');
      const won = state.combat.phase === 'victory';
      if (won) {
        const goldKey = Object.keys(state.resources || {}).find(k => /金币|摩拉|信用点|货币|钱/.test(k));
        if (goldKey) {
          const amount = 20 + state.combat.units.filter(u => isHostile(u)).length * 15;
          state.resources[goldKey] = (Number(state.resources[goldKey]) || 0) + amount;
        }
        state.sceneLoot.push({ id: 'sl_reward_' + Date.now(), name: '战后待鉴定战利品', slots: 1, type: 'dm_judged', dmJudged: true, note: '由 DM 鉴定', equipped: false });
      }
      const cheats = (state.combat.auditLog || []).length;
      const msg = `📰 **战场简报（离线演示）**：${state.combat.resultTitle}。战士们经历 ${state.combat.actionCount} 次行动，${cheats ? `期间出现 ${cheats} 次战中数值改动，DM 已记下这笔账！` : '全员按规则行动。'}${won ? '战利品已结算，掉落物等待鉴定。' : '撤退或战败暂不发放胜利奖励。'}`;
      addStory(state, 'AI DM (离线战报)', 'dm', msg);
      state.notes.push(msg.slice(0, 150));
      state.combat.dmSettled = true;
      if (state.battleHistory?.[0]) state.battleHistory[0].dmSettled = true;
      break;
    }
    case 'combat_resume_after_dm': {
      if (!state.combat?.active) break;
      state.combat.awaitingDm = false;
      delete state.combat.pendingDmPrompt;
      if (state.combat.phase === 'fighting') {
        const advRes = advanceCombatQueue(state);
        if (advRes?.triggerDmPrompt) triggerDmPrompt = advRes.triggerDmPrompt;
      }
      break;
    }
    case 'set_dm_takeover_chance': {
      const v = Math.max(0, Math.min(100, Number(payload.chance) || 0));
      state.dmTakeoverChance = v;
      if (state.combat) state.combat.dmTakeoverChance = v;
      break;
    }
    case 'dm_end_combat': {
      if (!state.combat?.active) break;
      const phase = ['victory', 'fled', 'defeat'].includes(payload.phase) ? payload.phase : 'victory';
      const title = payload.reason ? `🎬 DM 裁定结束战斗：${payload.reason}` : (phase === 'fled' ? '🏃 双方脱离接触，战斗结束' : phase === 'defeat' ? '💀 战局崩盘，战斗结束' : '🏆 DM 裁定战斗结束');
      if (state.combat.phase === 'fighting') finishCombat(state, phase, title);
      if (payload.closeImmediately) {
        state.combat.active = false;
        state.combat.phase = 'idle';
        state.combat.units = [];
      }
      break;
    }
    case 'combat_close': { if (state.combat.active && state.combat.phase === 'fighting') throw new Error('请先结束战斗'); state.combat.active = false; state.combat.phase = 'idle'; break; }
    case 'combat_action': {
      if (!state.combat.active || state.combat.phase !== 'fighting') throw new Error('未在战斗中');
      if (state.combat.awaitingDm) throw new Error('等待 DM 裁定，暂不可行动');
      const actor = currentCombatActor(state);
      if (!actor || !actor.isPlayer) throw new Error('不是我方回合');
      if (payload.playerId && actor.id !== payload.playerId) throw new Error(`当前是 ${actor.name} 的回合`);
      const p = state.players.find(x => x.id === actor.id);
      const enemies = state.combat.units.filter(u => isLivingHostile(u));
      const allies = state.combat.units.filter(u => u.isPlayer && u.hp > 0);
      const targetEnemy = enemies.find(e => e.id === (payload.targetId || state.combat.selectedEnemyId)) || enemies[0];
      const targetAlly = allies.find(a => a.id === payload.allyId) || null;
      const actType = payload.actionType;
      if (!['attack','defend','verbal_taunt','move','skill','duo_combo','flee'].includes(actType)) throw new Error('未知战斗行动');
      let actionCost = 1.0;
      let grantOneMore = false;
      state.combat.currentActorId = actor.id;

      const effAtk = getEffectiveAtk(p);
      const chaBonus = getEffectiveStatMod(p, '魅力');

      // Any ally action feeds Stacking Burst (叠层) units!
      for (const allyUnit of actor.extraTurnActive ? [] : allies) {
        if (allyUnit.id !== actor.id) {
          const ap = state.players.find(x => x.id === allyUnit.id);
          if (ap?.skills?.some(s => s.archetype === '叠层')) {
            ap.stacks = Math.min(3, (Number(ap.stacks) || 0) + 1);
            allyUnit.stacks = ap.stacks;
          }
        }
      }

      if (actType === 'attack') {
        if (!targetEnemy) throw new Error('无目标');
        if (actor.pos === '近身' && targetEnemy.pos !== '近身' && enemies.some(e => e.pos === '近身')) {
          const ch = calcMeleeBypassChance(p);
          if (Math.random() * 100 > ch) {
            p.mp = Math.min(p.maxMp, p.mp + BALANCE.bypassMp);
            recordCombat(state, `🛡️ ${p.name} 突防后排被截停（${ch}%），回蓝+${BALANCE.bypassMp}。`);
            actor.av = Math.max(actor.deferredAv || 0, actionAv(state,getEffectiveSpeed(p), 1.0)); actor.deferredAv = 0; actor.extraTurnActive = false; state.combat.actionCount += 1; triggerDmPrompt = advanceCombatQueue(state)?.triggerDmPrompt || null; break;
          }
        }
        const scale = actor.pos === '近身' ? getEffectiveStatMod(p, '力量') * 2 : getEffectiveStatMod(p, '敏捷');
        const raw = effAtk + scale;
        const hsrNote = resolveElementHit(state, targetEnemy, '物理', raw, { toughnessDmg: 15 }, { attackerUnit: actor, allEnemies: enemies, combat: state.combat });
        if (hsrNote.broke) grantOneMore = hasMod(state, 'p5_one_more');
        const res = resolveDamage({ state, source: actor, target: targetEnemy, rawAmount: hsrNote.dmg, damageType: '物理', canCrit: true });
        if (hsrNote.broke) triggerSkillPassives(state, 'onBreak', { actor, target: targetEnemy });
        p.mp = Math.min(p.maxMp, p.mp + BALANCE.attackMp);
        recordCombat(state, `⚔️ ${p.name} 普攻 ${targetEnemy.name}${res.isCrit ? '💥暴击' : ''} 盾-${res.shieldAbsorbed}/HP-${res.hpLost}${hsrNote.note} (回蓝+${BALANCE.attackMp})`);
        triggerSkillPassives(state, 'onAllyAttack', { actor, target: targetEnemy });
      } else if (actType === 'defend') {
        actionCost = 1;
        p.mp = Math.min(p.maxMp, p.mp + BALANCE.defendMp);
        const gained = grantShield(state, actor, Math.round(p.maxHp * BALANCE.defendShieldFraction));
        upsertStatus(p, { id: 'b_' + Date.now(), name: '防御闪避', stat: 'def', delta: 3, aggro: 20, unit: 'holderAction', turns: 1, kind: 'combat' });
        actor.buffs = p.buffs;
        // Cover Guard: automatically guards lowest-HP backline ally!
        const backAlly = (targetAlly && targetAlly.id !== actor.id ? targetAlly : null) || allies.filter(a => a.id !== actor.id).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
        if (backAlly) actor.guardingId = backAlly.id;
        recordCombat(state, `🛡️ ${p.name} 防御闪避${backAlly ? `并援护【${backAlly.name}】挡刀` : ''}（护盾+${gained}、防御+3、回蓝+${BALANCE.defendMp}，1.0×AV）`);
      } else if (actType === 'verbal_taunt') {
        actionCost = 0.8;
        const aggro = 110 + Math.max(0, chaBonus) * 35;
        upsertStatus(p, { id: 'b_' + Date.now(), name: '口头嘲讽', stat: '', delta: 0, aggro, unit: 'holderAction', turns: 2 });
        actor.buffs = p.buffs;
        recordCombat(state, `📣 ${p.name} 口头嘲讽（仇恨+${aggro}，2回合，0.8×AV）`);
      } else if (actType === 'move') {
        if (!['近身','远处','掩体'].includes(payload.pos)) throw new Error('无效战斗站位');
        actionCost = 0.8; actor.pos = payload.pos; p.pos = actor.pos;
        recordCombat(state, `🏃 ${p.name} 切换站位至【${actor.pos}】。`);
      } else if (actType === 'skill') {
        const sk = p.skills.find(s => s.id === payload.skillId);
        if (!sk) throw new Error('找不到技能');

        // Two-strategy power resolution (numeric powerTier auto-calc vs manual mult/cost)
        const resolvedPower = resolveSkillPower(sk);
        const effMult = resolvedPower.mult;
        const effBaseCost = resolvedPower.cost;
        // HSR Stacking Burst (叠层): full 3 stacks = 0 MP + 1.6x damage!
        const isStackBurst = sk.archetype === '叠层' && (Number(p.stacks) || 0) >= 3;
        const mpCost = isStackBurst ? 0 : getEffectiveMpCost(p, effBaseCost);
        if (p.mp < mpCost) throw new Error(`MP 不足（需 ${mpCost}）`);
        p.mp -= mpCost;
        if (isStackBurst) { p.stacks = 0; actor.stacks = 0; }
        actionCost = clamp(finiteNumber(sk.actionCost, 1.1), 0.8, 1.6);

        // Dual-track Forced Taunt & Explicit Shield Value
        let grantedShieldText = '';
        if (sk.tauntForce === 'all' || sk.tauntForce === 'single') {
          const lockTargets = sk.tauntForce === 'all' ? enemies : (targetEnemy ? [targetEnemy] : []);
          for (const e of lockTargets) {
            if (!e.buffs) e.buffs = [];
            e.buffs = e.buffs.filter(b => b.kind !== 'fixate');
            e.buffs.push({ id: 'fix_' + Date.now(), kind: 'fixate', targetId: p.id, name: `🔒锁定:${p.name}`, turns: 2 });
          }
          const baseSh = Number(sk.shieldVal) > 0 ? Number(sk.shieldVal) + Math.max(0, chaBonus) * 2 : (14 + Math.max(0, chaBonus) * 3);
          const sh = grantShield(state, actor, baseSh);
          emitCombatEvent(state, { kind: 'shield', actorId: actor.id, targetId: actor.id, shieldGained: sh, text: `${sk.name} +${sh} 护盾` });
          grantedShieldText = ` 🛡️+${sh}护盾`;
        } else if (Number(sk.shieldVal) > 0 && sk.archetype !== '反击' && !(Array.isArray(sk.effects) && sk.effects.length)) {
          const baseSh = Number(sk.shieldVal) + Math.max(0, chaBonus) * 2;
          const sh = grantShield(state, actor, baseSh);
          emitCombatEvent(state, { kind: 'shield', actorId: actor.id, targetId: actor.id, shieldGained: sh, text: `${sk.name} +${sh} 护盾` });
          grantedShieldText = ` 🛡️+${sh}护盾`;
        }

        // New composable skills take precedence; unchanged legacy skills retain their original semantics.
        if (Array.isArray(sk.effects) && sk.effects.length) {
          const effectResult = applySkillEffects(state, actor, p, sk, { targetEnemy, targetAlly, allies, enemies, damageMult: isStackBurst ? BALANCE.stackBurstMult : 1 });
          if (hasMod(state, 'p5_one_more') && effectResult.triggerOneMore) grantOneMore = true;
          if (sk.effects.some(e => e.type === 'damage')) triggerSkillPassives(state, 'onAllyAttack', { actor, target: targetEnemy });
          recordCombat(state, `✨ ${p.name} 使用组合技能【${sk.name}】(-${mpCost}MP)`);
        } else if (sk.archetype === '拉条') {
          const ally = targetAlly || allies.filter(a => a.id !== actor.id).sort((a, b) => b.av - a.av)[0] || actor;
          if (ally.id === actor.id) throw new Error('拉条需选择其他队友');
          const moved = advanceAction(state, ally, baseAv(state, ally) * BALANCE.advanceFraction);
          recordCombat(state, `⏩【协同行动】${p.name} 施放【${sk.name}】(-${mpCost}MP)，令 **${ally.name}** 提前 ${moved} AV！`);
        } else if (sk.archetype === '反击') {
          const charges = Math.max(1, Number(sk.counterCharges) || 2);
          actor.counterReady = true;
          actor.counterCharges = charges;
          const baseSh = Number(sk.shieldVal) > 0 ? Number(sk.shieldVal) : Math.max(6, Math.round(effAtk * 0.65));
          const sh = grantShield(state, actor, baseSh);
          upsertStatus(p, { id: 'b_cnt_' + Date.now(), name: '⚔️反击架势', stat: 'def', delta: 2, aggro: 90, turns: 2 });
          actor.buffs = p.buffs;
          emitCombatEvent(state, { kind: 'shield', actorId: actor.id, targetId: actor.id, shieldGained: sh, text: `反击架势 +${sh} 护盾` });
          recordCombat(state, `⚔️【反击架势】${p.name} 施放【${sk.name}】(-${mpCost}MP)，获 +${sh} 护盾，受击时零 AV 自动反击（最多 ${charges} 次）！`);
        } else if (sk.archetype === '召唤') {
          const sumId = `sum_${p.id}`;
          const sumMaxHp = Math.max(30, Math.round(p.maxHp * 0.45));
          state.combat.units = state.combat.units.filter(u => u.id !== sumId);
          state.combat.units.push({
            id: sumId, name: sk.summonName || `${p.name}的召唤物`, avatar: '🤖',
            isPlayer: false, isSummon: true, isFate: false, isEnv: false, faction: 'ally', ownerId: p.id,
            hp: sumMaxHp, maxHp: sumMaxHp, shield: 0, atk: Math.round(effAtk * BALANCE.summonMult), def: Math.max(5, Math.round(getEffectiveDef(p) * 0.8)), spd: 115,
            element: sk.summonElement || sk.damageType || '量子', pos: '远处', buffs: [],
            remainingTurns: 3, av: actionAv(state, 115, 0.7)
          });
          recordCombat(state, `🤖 ${p.name} 部署独立召唤物【${sk.summonName || '召唤物'}】（HP ${sumMaxHp} · 持续 3 动）！`);
        } else if (sk.scope === 'self') {
          recordCombat(state, `✨ ${p.name} 施放【${sk.name}】(-${mpCost}MP)${grantedShieldText}${sk.tauntForce ? ` 🧲强制敌方下 2 次行动锁定自己！` : ''}`);
        } else if (sk.scope === 'ally_single' || sk.scope === 'aoe_allies') {
          const scaleStat = getEffectiveStatMod(p, sk.scalingStat || '智力');
          const targets = sk.scope === 'aoe_allies' ? allies : [targetAlly || [...allies].sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0]].filter(Boolean);
          const heal = Math.max(0, Math.round((effAtk + scaleStat * 2) * effMult * (sk.scope === 'aoe_allies' ? (resolvedPower.autoComputed ? 1.0 : 0.7) * areaFactor(targets.length) : 1.0)));
          for (const a of targets) {
            const actual = Math.max(0, Math.min(a.maxHp - a.hp, heal));
            a.hp += actual;
            const ap = state.players.find(x => x.id === a.id);
            if (ap) ap.hp = a.hp;
            emitCombatEvent(state, { kind: 'heal', actorId: actor.id, targetId: a.id, heal: actual, text: `${p.name} 治疗 ${a.name} +${actual} HP` });
          }
          recordCombat(state, `💚 ${p.name} 施放【${sk.name}】(-${mpCost}MP)，为 ${targets.map(a => a.name).join('、')} 恢复 **${heal}** HP！`);
        } else if (sk.scope === 'bounce') {
          const dmgType = sk.damageType || sk.element || '物理';
          const scaleMod = getEffectiveStatMod(p, sk.scalingStat || '敏捷');
          const hitLogs = [];
          const hitCounts = new Map();
          const reactionBudget = { splashUsed: false, coresUsed: false };
          const basePerHit = (effAtk + scaleMod * 2) * effMult * (isStackBurst ? BALANCE.stackBurstMult : 1.0);
          const hits = MCMC_FORMULA.bounceHits || 5;
          const decay = MCMC_FORMULA.bounceDecay || 0.76;
          for (let h = 0; h < hits; h++) {
            const living = state.combat.units.filter(u => isLivingHostile(u));
            if (!living.length) break;
            const t = living[Math.floor(Math.random() * living.length)];
            const prevHits = hitCounts.get(t.id) || 0;
            hitCounts.set(t.id, prevHits + 1);
            const raw = Math.max(1, Math.round(basePerHit * Math.pow(decay, prevHits)));
            const reacted = resolveElementHit(state, t, dmgType, raw, { ...sk, toughnessDmg: Math.max(4, Math.round(finiteNumber(sk.toughnessDmg, 20) * 0.35)) }, { attackerUnit: actor, allEnemies: living, combat: state.combat, reactionBudget });
            if (hasMod(state, 'p5_one_more') && (reacted.reacted || reacted.broke)) grantOneMore = true;
            const res = resolveDamage({ state, source: actor, target: t, rawAmount: reacted.dmg, damageType: dmgType, canCrit: true });
            const surfNote = rs.hasSurfaces ? resolveSurfaceInteraction(state, t.pos, dmgType, actor, sk.surface || '') : '';
            hitLogs.push(`#${h + 1}${t.name}${res.isCrit ? '💥' : ''}-${res.hpLost}${reacted.note}${surfNote}`);
            if (reacted.broke) triggerSkillPassives(state, 'onBreak', { actor, target: t });
          }
          recordCombat(state, `⚡ ${p.name} 施放弹射【${sk.name}】(-${mpCost}MP)：${hitLogs.join(' → ')}`);
          triggerSkillPassives(state, 'onAllyAttack', { actor, target: targetEnemy });
        } else {
          const dmgType = sk.damageType || sk.element || '物理';
          const scaleMod = getEffectiveStatMod(p, sk.scalingStat || '力量');
          const targets = sk.scope === 'aoe_enemies' ? enemies : (targetEnemy ? [targetEnemy] : []);
          const hitLogs = [];
          const reactionBudget = { splashUsed: false, coresUsed: false };
          const baseStatPower = effAtk + scaleMod * 2;
          for (const t of targets) {
            if (t.hp <= 0) continue;
            const mult = effMult * (isStackBurst ? BALANCE.stackBurstMult : 1.0);
            const raw = Math.round(baseStatPower * mult * (sk.applyDot ? (MCMC_FORMULA.dotInitial / Math.max(0.5, effMult)) : 1));
            const reacted = resolveElementHit(state, t, dmgType, raw, sk, { attackerUnit: actor, allEnemies: enemies, combat: state.combat, reactionBudget });
            if (hasMod(state, 'p5_one_more') && (reacted.reacted || reacted.broke)) {
              grantOneMore = true;
            }
            const res = resolveDamage({ state, source: actor, target: t, rawAmount: reacted.dmg, damageType: dmgType, canCrit: true });
            let dotNote = '';
            if (sk.applyDot && t.hp > 0) {
              const dotVal = Math.max(5, Math.round(baseStatPower * MCMC_FORMULA.dotTick));
              const existingDot = (t.buffs || []).find(b => b.dot > 0 && b.name === `${sk.name}·持续伤`);
              if (existingDot) {
                const det = Math.round(existingDot.dot * MCMC_FORMULA.dotDetonate);
                const dr = resolveDamage({ state, source: actor, target: t, rawAmount: det, damageType: dmgType, ignoreDef: true });
                dotNote = ` ☠️【引爆旧DoT -${dr.hpLost}】`;
              }
              upsertStatus(t, { id: 'b_skdot_' + Date.now(), name: `${sk.name}·持续伤`, dot: dotVal, dotType: dmgType, unit: 'holderAction', turns: 2 });
              dotNote += ` ☠️[挂DoT:${dotVal}/2回]`;
            }
            const surfNote = rs.hasSurfaces ? resolveSurfaceInteraction(state, t.pos, dmgType, actor, sk.surface || '') : '';
            hitLogs.push(`${t.name}${res.isCrit ? '💥' : ''}盾-${res.shieldAbsorbed}/HP-${res.hpLost}${reacted.note}${dotNote}${surfNote}`);
            if (reacted.broke) triggerSkillPassives(state, 'onBreak', { actor, target: t });
          }
          if (sk.scope === 'splash' && targetEnemy) {
            const sameZoneEnemies = enemies.filter(e => e.id !== targetEnemy.id && e.hp > 0 && e.pos === targetEnemy.pos);
            sameZoneEnemies.forEach(e => {
              const adjRatio = MCMC_FORMULA.splashAdjSamePos / MCMC_FORMULA.splashMain;
              const spRaw = Math.round(baseStatPower * effMult * adjRatio);
              const r = resolveDamage({ state, source: actor, target: e, rawAmount: spRaw, damageType: dmgType });
              hitLogs.push(`同位扩散${e.name}-${r.finalDmg}`);
            });
          }
          recordCombat(state, `🔥 ${p.name} 施放【${sk.name}】${isStackBurst ? '🌟满层终结爆发(0MP)' : `(-${mpCost}MP)`}：${hitLogs.join('，')}`);
          triggerSkillPassives(state, 'onAllyAttack', { actor, target: targetEnemy });
          if (sk.archetype === '追击' && targetEnemy && targetEnemy.hp > 0 && consumeFreeChain(state, 'followup')) {
            const fuRes = resolveDamage({ state, source: actor, target: targetEnemy, rawAmount: Math.round(effAtk * 0.55), damageType: dmgType, canCrit: true });
            recordCombat(state, `⚡【追加攻击】${p.name} 追击 ${targetEnemy.name} -${fuRes.finalDmg}！`);
          }
        }

        // Universal v12.0 Skill Riders: advancePct (拉条/推条), bonusBuff (给队友/自己加Buff), customEffect (唤醒DM)
        if (sk.advancePct && Number(sk.advancePct) !== 0) {
          const pct = Number(sk.advancePct);
          if (pct > 0) {
            const advTargets = sk.scope === 'aoe_allies' ? allies : [targetAlly || actor];
            const movedNotes = advTargets.map(a => `${a.name}提前${Math.abs(applyAdvancePct(state, a, pct))}AV`);
            recordCombat(state, `⏩【拉条 ${Math.round(pct * 100)}%】${movedNotes.join('、')}`);
          } else {
            const delTargets = (sk.scope === 'aoe_enemies' || sk.scope === 'bounce') ? state.combat.units.filter(u => isLivingHostile(u)) : (targetEnemy && targetEnemy.hp > 0 ? [targetEnemy] : []);
            const movedNotes = delTargets.map(e => `${e.name}推迟${Math.abs(applyAdvancePct(state, e, pct))}AV`);
            if (movedNotes.length) recordCombat(state, `⏬【推条 ${Math.round(Math.abs(pct) * 100)}%】${movedNotes.join('、')}`);
          }
        }
        if (sk.bonusBuff && sk.bonusBuff.name) {
          const bb = sk.bonusBuff;
          const bTargets = bb.target === 'aoe_allies' ? allies : (bb.target === 'ally_single' ? [targetAlly || actor] : [actor]);
          for (const bt of bTargets) {
            const po = state.players.find(x => x.id === bt.id);
            const bObj = { id: 'bb_' + Date.now() + Math.random().toString(36).slice(2, 4), name: bb.name, stat: bb.stat || '', delta: Number(bb.delta) || 0, turns: Math.max(1, Number(bb.turns) || 2), kind: 'combat' };
            upsertStatus(po || bt, bObj);
            if (po) bt.buffs = po.buffs;
          }
          recordCombat(state, `✨【技能增益】${bTargets.map(x => x.name).join('、')} 获得【${bb.name}】(${bb.stat ? `${bb.stat}${Number(bb.delta) >= 0 ? '+' : ''}${bb.delta}` : '特效'}/${bb.turns || 2}回)`);
        }
        if (sk.customEffect && String(sk.customEffect).trim()) {
          state.combat.awaitingDm = true;
          triggerDmPrompt = `【自定义技能特效待裁定】${p.name}(\`${p.id}\`) 刚施放【${sk.name}】，基础伤害/消耗已自动结算，但其附带自定义效果：「${sk.customEffect}」。请 DM 立刻裁定该效果并通过 patch_state 落账！`;
          recordCombat(state, `🎭【自定义特效】「${sk.customEffect}」→ 等待 DM 现场裁定…`);
        }
      } else if (actType === 'duo_combo') {
        actionCost = 1.0;
        recordCombat(state, `🤝 ${p.name} 发起自由发挥/合击：${payload.comboText}`);
        triggerDmPrompt = `【战斗自由发挥/合击】发起者：${p.name}(\`${p.id}\`)，系统默认已按 1.0×AV 推进。行动内容：${payload.comboText}。请 DM 裁定效果、伤害与资源消耗（凡叙事中提到的扣血/状态/阵营变动都必须用 patch_state 实际落账，勿只写口头数字）；注意 AV 是行动倒计时（0=立刻行动，数值越大越晚行动），若动作耗时更长应加大 AV 或用负 advancePct 推条，切勿把 AV 改小！`;
      } else if (actType === 'flee') {
        state.combat.fleeAttempts = (Number(state.combat.fleeAttempts) || 0) + 1;
        const att = state.combat.fleeAttempts;
        if (att >= 3) {
          recordCombat(state, `🏃 第 ${att} 次掩护撤退触发保底机制，小队抓住破绽成功脱离战场！`);
          finishCombat(state, 'fled', '🏃 成功撤离战场（保底脱身）');
          break;
        }
        const fleeDc = att === 1 ? 13 : 10;
        const chk = rollCheck(state, p.id, '敏捷', fleeDc, `脱离战场(第${att}次，第3次必成)`);
        if (chk.tier.includes('success') || chk.tier === 'partial') {
          finishCombat(state, 'fled', chk.tier === 'partial' ? '🏃 惊险撤离战场' : '🏃 成功撤离战场');
          break;
        }
        actionCost = 1.1;
      }

      if (grantOneMore && !actor.extraTurnActive && (actor.chainCount || 0) < BALANCE.oneMoreLimit && consumeFreeChain(state, 'oneMore')) {
        actor.chainCount = (actor.chainCount || 0) + 1;
        actor.isExtraTurn = true;
        actor.deferredAv = actionAv(state, getEffectiveSpeed(p), actionCost);
        actor.av = 0;
        recordCombat(state, `⚡【P5 One More!】${p.name} 完成击破/元素反应，获得本主行动唯一一次额外行动！`);
      } else {
        actor.isExtraTurn = false;
        actor.av = Math.max(actor.deferredAv || 0, actionAv(state,getEffectiveSpeed(p), actionCost));
        actor.deferredAv = 0;
        actor.extraTurnActive = false;
      }
      state.combat.actionCount += 1;
      if (actType === 'duo_combo' || state.combat.awaitingDm) {
        state.combat.awaitingDm = true;
      } else {
        const advRes = advanceCombatQueue(state);
        if (advRes?.triggerDmPrompt && !triggerDmPrompt) triggerDmPrompt = advRes.triggerDmPrompt;
      }
      break;
    }
    case 'quest_add': {
      state.quests ||= [];
      if (state.quests.filter(q => !q.done).length >= 3) throw new Error('只能同时追踪 1~3 条活跃任务');
      const title = String(payload.title || '').trim().slice(0, 80);
      if (!title) throw new Error('任务标题不能为空');
      state.quests.push({ id: 'q_' + Date.now(), title, progress: 0, max: Math.max(1, Math.min(20, Number(payload.max ?? 1))), done: false });
      addStory(state, '任务板', 'system', `🎯 任务新增：【${title}】`);
      break;
    }
    case 'clock_add': {
      state.clocks ||= [];
      if (state.clocks.length >= 12) throw new Error('最多维护 12 个危机时钟');
      const title = String(payload.title || '').trim().slice(0, 80);
      if (!title) throw new Error('时钟标题不能为空');
      state.clocks.push({ id: 'cl_' + Date.now(), title, progress: 0, max: Math.max(2, Math.min(12, Number(payload.max ?? 6))), triggered: false, event: String(payload.event || '威胁降临').slice(0, 180) });
      break;
    }
    case 'quest_progress': case 'clock_progress': {
      const kind = type.startsWith('quest_') ? 'quests' : 'clocks';
      const obj = (state[kind] || []).find(q => q.id === payload.id);
      if (!obj) throw new Error('任务或时钟不存在');
      const delta = Number(payload.delta ?? 1);
      if (!Number.isFinite(delta)) throw new Error('无效进度');
      obj.progress = Math.max(0, Math.min(obj.max, obj.progress + delta));
      if (obj.progress >= obj.max) {
        if (kind === 'quests' && !obj.done) { obj.done = true; addStory(state, '任务板', 'system', `✅ 任务完成：【${obj.title}】`); }
        if (kind === 'clocks' && !obj.triggered) { obj.triggered = true; pushPendingEvent(state, `⏰ 时钟【${obj.title}】满格：${obj.event}`); addStory(state, '威胁时钟', 'system', `🚨【${obj.title}】满格：${obj.event}`); }
      }
      break;
    }
    case 'quest_remove': case 'clock_remove': {
      const kind = type.startsWith('quest_') ? 'quests' : 'clocks';
      state[kind] = (state[kind] || []).filter(q => q.id !== payload.id);
      break;
    }
    case 'mod_resource': {
      const { key, delta, setVal, remove } = payload;
      if (remove) delete state.resources[key];
      else if (setVal !== undefined) state.resources[key] = Math.round((Number(setVal) || 0) * 100) / 100;
      else state.resources[key] = Math.round(((Number(state.resources[key]) || 0) + Number(delta || 0)) * 100) / 100;
      if (String(key).includes('时间')) checkTimedEvents(state);
      break;
    }
    case 'toggle_free_edit': {
      state.allowFreeEdit = !Boolean(state.allowFreeEdit);
      addStory(state, '房间设置', 'system', state.allowFreeEdit ? '🔓 房主已开放普通玩家自由修改自己角色的属性与技能。' : '🔒 房主已关闭普通玩家自由改卡权限（仍可整理自己背包）。');
      break;
    }
    case 'toggle_mod': {
      if (!Array.isArray(state.mods)) state.mods = [];
      const mid = payload.modId;
      if (state.mods.includes(mid)) state.mods = state.mods.filter(x => x !== mid);
      else state.mods.push(mid);
      break;
    }
    case 'remove_private_clue': {
      const p = state.players.find(x => x.id === payload.playerId);
      if (!p || !Array.isArray(p.privateClues)) break;
      if (payload.clearAll) { p.privateClues = []; break; }
      const idx = Number(payload.index);
      if (Number.isInteger(idx) && idx >= 0 && idx < p.privateClues.length) p.privateClues.splice(idx, 1);
      else if (payload.text) p.privateClues = p.privateClues.filter(c => c !== payload.text);
      break;
    }
    case 'add_note': { if (payload.text) state.notes.push(String(payload.text).trim()); break; }
    case 'add_timed_event': { state.timedEvents.push({ id: 'te_' + Date.now(), triggerHour: Number(payload.triggerHour) || 12, title: String(payload.title || '定时事件').trim(), desc: String(payload.desc || '').trim(), triggered: false }); break; }
    case 'set_scratchpad': { state.dmScratchpad = String(payload.text || ''); break; }
    case 'toggle_dm_map': { state.dmMapMode = !state.dmMapMode; break; }
    case 'select_node': { state.selectedNodeId = payload.nodeId; break; }
    case 'update_ai_meta': { Object.assign(state.aiMeta, payload.patch || {}); break; }
    case 'append_story': { return { ok: true, entryId: addStory(state, payload.sender, payload.msgType, payload.text), triggerDmPrompt }; }
    case 'cast_skill_out_of_combat': {
      if (state.combat?.active) throw new Error('战斗中请在战场面板施放技能');
      const p = state.players.find(x => x.id === payload.playerId);
      if (!p) throw new Error('找不到角色');
      if (p.hp <= 0) throw new Error('倒地角色无法施放技能');
      const sk = (p.skills || []).find(x => x.id === payload.skillId);
      if (!sk) throw new Error('找不到技能');
      const resolvedPower = resolveSkillPower(sk);
      const mpCost = getEffectiveMpCost(p, resolvedPower.cost);
      if (p.mp < mpCost) throw new Error(`MP 不足（需 ${mpCost}）`);
      p.mp -= mpCost;
      const effAtk = getEffectiveAtk(p);
      const scaleMod = getEffectiveStatMod(p, sk.scalingStat || '智力');
      const chaBonus = getEffectiveStatMod(p, '魅力');
      const notes = [];
      if (sk.scope === 'ally_single' || sk.scope === 'aoe_allies') {
        const aliveAllies = state.players.filter(x => x.hp > 0);
        const targetAlly = state.players.find(x => x.id === payload.targetId && x.hp > 0) || aliveAllies.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
        const targets = sk.scope === 'aoe_allies' ? aliveAllies : (targetAlly ? [targetAlly] : []);
        const heal = Math.max(0, Math.round((effAtk + scaleMod * 2) * resolvedPower.mult * (sk.scope === 'aoe_allies' ? (resolvedPower.autoComputed ? 1.0 : 0.7) * areaFactor(targets.length) : 1.0)));
        for (const a of targets) {
          const actual = Math.max(0, Math.min(a.maxHp - a.hp, heal));
          a.hp += actual;
          notes.push(`${a.name} HP +${actual} (${a.hp}/${a.maxHp})`);
        }
      }
      if (Number(sk.shieldVal) > 0) {
        const sh = Number(sk.shieldVal) + Math.max(0, chaBonus) * 2;
        p.shield = Math.min(p.maxHp, (Number(p.shield) || 0) + sh);
        notes.push(`护盾 +${sh}`);
      }
      if (sk.bonusBuff?.name) {
        const bb = sk.bonusBuff;
        const bTargets = bb.target === 'aoe_allies' ? state.players.filter(x => x.hp > 0) : (bb.target === 'ally_single' ? [state.players.find(x => x.id === payload.targetId) || p] : [p]);
        for (const bt of bTargets) {
          upsertStatus(bt, { id: 'b_ooc_' + Date.now() + '_' + bt.id, name: bb.name, stat: bb.stat || 'atk', delta: Number(bb.delta) || 2, turns: Math.max(1, Number(bb.turns) || 2) });
        }
        notes.push(`附加【${bb.name}】`);
      }
      if (sk.customEffect) {
        pushPendingEvent(state, `战外技能【${p.name}·${sk.name}】自定义效果：${sk.customEffect}`);
        notes.push(`待 DM 裁定：${sk.customEffect}`);
      } else if (!notes.length) {
        pushPendingEvent(state, `${p.name} 在非战斗中施放了【${sk.name}】(${sk.desc || sk.damageType})`);
        notes.push(sk.desc || '已向环境施放，供 DM 承接演绎');
      }
      addStory(state, '技能施放', 'system', `✨ ${p.name} 在探索中施放【${sk.name}】(-${mpCost}MP)：${notes.join('；')}`);
      break;
    }
    case 'dm_apply_damage': {
      const list = Array.isArray(payload.targets) ? payload.targets : (payload.target_id ? [payload] : []);
      if (!list.length) throw new Error('apply_damage 至少需要一个目标');
      const results = [];
      for (const item of list) {
        const tid = String(item.target_id || item.id || '').trim();
        const rawAmt = Math.max(0, Math.round(Number(item.damage ?? item.amount ?? 0)));
        const dmgType = String(item.element || item.damageType || '物理');
        const ignoreDef = Boolean(item.ignore_defense || item.ignoreDefense);
        const ignoreShield = Boolean(item.ignore_shield || item.ignoreShield);
        const reason = String(item.reason || payload.reason || '剧情/环境伤害');
        let targetUnit = null;
        let playerObj = state.players.find(x => x.id === tid || x.name === tid);
        if (state.combat?.active) {
          targetUnit = state.combat.units.find(u => u.id === tid || u.name === tid || (playerObj && u.id === playerObj.id));
        }
        if (targetUnit) {
          const fakeSource = { id: 'dm_env', name: reason, isPlayer: false, isEnv: true, atk: rawAmt, mods: {} };
          const r = resolveDamage({ state, source: fakeSource, target: targetUnit, rawAmount: rawAmt, damageType: dmgType, ignoreDefense: ignoreDef, ignoreShield });
          const msg = `${targetUnit.name}[-${r.hpLost}HP${r.shieldAbsorbed ? `/盾-${r.shieldAbsorbed}` : ''}, 余${targetUnit.hp}/${targetUnit.maxHp}]`;
          results.push({ id: targetUnit.id, name: targetUnit.name, hpLost: r.hpLost, shieldAbsorbed: r.shieldAbsorbed, hp: targetUnit.hp, maxHp: targetUnit.maxHp, summary: msg });
        } else if (playerObj) {
          const effDef = ignoreDef ? 0 : getEffectiveDef(playerObj);
          const afterDef = Math.max(1, Math.round(rawAmt - effDef * 0.4));
          let rem = afterDef;
          let shieldAbsorbed = 0;
          if (!ignoreShield && (Number(playerObj.shield) || 0) > 0) {
            shieldAbsorbed = Math.min(Number(playerObj.shield) || 0, rem);
            playerObj.shield = Math.max(0, (Number(playerObj.shield) || 0) - shieldAbsorbed);
            rem -= shieldAbsorbed;
          }
          const hpLost = Math.min(playerObj.hp, rem);
          playerObj.hp = Math.max(0, playerObj.hp - hpLost);
          const msg = `${playerObj.name}[-${hpLost}HP${shieldAbsorbed ? `/盾-${shieldAbsorbed}` : ''}, 余${playerObj.hp}/${playerObj.maxHp}]`;
          results.push({ id: playerObj.id, name: playerObj.name, hpLost, shieldAbsorbed, hp: playerObj.hp, maxHp: playerObj.maxHp, summary: msg });
        } else {
          results.push({ id: tid, error: `找不到目标 ${tid}` });
        }
      }
      const okSummaries = results.filter(x => !x.error).map(x => x.summary);
      if (okSummaries.length) {
        addStory(state, '伤害结算', state.combat?.active ? 'combat' : 'system', `💥 **${payload.reason || '系统伤害结算'}**：${okSummaries.join(' · ')}`);
      }
      if (state.combat?.active) checkCombatEnd(state);
      return { ok: true, results, triggerDmPrompt };
    }
    case 'push_llm_history': {
      if (!Array.isArray(state.llmHistory)) state.llmHistory = [];
      if (Array.isArray(payload.messages) && payload.messages.length) {
        for (const m of payload.messages) {
          if (m && m.role) state.llmHistory.push(m);
        }
      } else {
        if (payload.user) state.llmHistory.push({ role: 'user', content: payload.user });
        if (payload.assistant) state.llmHistory.push({ role: 'assistant', content: payload.assistant });
      }
      if (state.llmHistory.length > 90) {
        let cut = state.llmHistory.length - 90;
        // Align cut to a 'user' message boundary so we never orphan 'tool' responses!
        while (cut < state.llmHistory.length && state.llmHistory[cut]?.role !== 'user') cut++;
        state.llmHistory.splice(0, cut);
      }
      if (payload.clearPending) state.pendingEvents = [];
      break;
    }
    case 'set_last_failed_dm': {
      state.lastFailedDmPrompt = String(payload.prompt || '');
      break;
    }
    case 'mark_dm_synced': {
      state.dmSnapshotSent = true;
      state.pendingTimeline = [];
      state.pendingExternalDiffs = [];
      state._pendingAudit = {};
      state.lastDmStoryId = (state.storyLog || []).at(-1)?.id || '';
      break;
    }
    case 'set_compaction': {
      state.summaryPrefix = String(payload.summary || '');
      state.dmSnapshotSent = false;
      state.pendingTimeline = [];
      state.pendingExternalDiffs = [];
      state.lastDmStoryId = '';
      state.llmHistory = []; state.eventLog = [];
      addStory(state, '上下文压缩', 'system', `🗜️ **历史压缩完成**：\n> ${state.summaryPrefix}`);
      break;
    }
    default:
      throw new Error(`未知动作类型: ${type}`);
  }

  if (triggerDmPrompt && state.combat?.awaitingDm) state.combat.pendingDmPrompt = triggerDmPrompt;
  return { ok: true, triggerDmPrompt };
}
