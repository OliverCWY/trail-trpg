/**
 * 统一伤害与反应管线（Unified Damage Pipeline）
 * 修复：所有直接/溅射/反应/DoT伤害统一走护盾；超导仅降低物理防御；伤害类型与属性缩放解耦。
 */

import { getEffectiveStatMod, getEffectiveDef } from './rules.mjs';
import { emitCombatEvent } from './events.mjs';
import { mitigation, finiteNumber, normalizeAura, normalizeElement, areaFactor, grantShield, delayAction, upsertStatus, isLivingHostile } from './balance.mjs';
import { getCombatRules } from './rulesets.mjs';

export function getUnitEffectiveDef(unit, state, damageType = '物理') {
  let base = unit.isPlayer
    ? getEffectiveDef(state.players.find(p => p.id === unit.id) || unit)
    : (Number(unit.def) || 0);

  for (const b of ((unit.isPlayer ? state.players.find(p => p.id === unit.id)?.buffs : unit.buffs) || [])) {
    if (!unit.isPlayer && b.stat === 'def') base += Number(b.delta) || 0;
    // Superconduct ONLY shreds physical defense!
    if (b.stat === 'physDef' && damageType === '物理') base += Number(b.delta) || 0;
  }
  if (unit.pos === '掩体') base += 3;
  return Math.max(0, base);
}

/**
 * 唯一伤害入口：统一处理防御、暴击、护盾吸收、血量同步与击杀。
 */
export function resolveDamage({
  state,
  source = null,
  target,
  rawAmount,
  damageType = '物理',
  canCrit = false,
  ignoreDef = false,
  ignoreShield = false
}) {
  if (!target || target.hp <= 0 || finiteNumber(rawAmount) <= 0) return { finalDmg: 0, hpLost: 0, shieldAbsorbed: 0, isCrit: false };

  let isCrit = false;
  let dmg = Math.max(1, Math.round(finiteNumber(rawAmount)));

  if (canCrit && source) {
    const srcPlayer = source.isPlayer ? state.players.find(p => p.id === source.id) : null;
    const per = srcPlayer ? getEffectiveStatMod(srcPlayer, '感知') : 0;
    const critChance = Math.max(5, Math.min(45, 8 + per * 5));
    if (Math.random() * 100 < critChance) {
      isCrit = true;
      dmg = Math.round(dmg * 1.45);
    }
  }

  if (!ignoreDef) {
    const def = getUnitEffectiveDef(target, state, damageType);
    dmg = mitigation(dmg, def);
  }

  let rem = dmg;
  let armorAbsorbed = 0;
  const rs = getCombatRules(state);
  if (rs.hasDualArmor && !ignoreShield) {
    const armorKey = damageType === '物理' ? 'physArmor' : 'magicArmor';
    const arm = Number(target[armorKey]) || 0;
    if (arm > 0 && rem > 0) {
      const abs = Math.min(arm, rem);
      armorAbsorbed = abs;
      target[armorKey] = arm - abs;
      rem -= abs;
    }
  }

  let shieldAbsorbed = 0;
  if (!ignoreShield && rem > 0) {
    const sh = Number(target.shield) || 0;
    if (sh > 0) {
      const absorbed = Math.min(sh, rem);
      shieldAbsorbed = absorbed;
      target.shield = sh - absorbed;
      rem -= absorbed;
    }
  }

  const hpLost = Math.min(target.hp, rem);
  target.hp = Math.max(0, target.hp - hpLost);
  if (target.isPlayer) {
    const po = state.players.find(p => p.id === target.id);
    if (po) {
      po.hp = target.hp;
      po.shield = target.shield;
      if (rs.hasDualArmor) {
        po.physArmor = target.physArmor || 0;
        po.magicArmor = target.magicArmor || 0;
      }
    }
  }
  if (state.combat?.active) emitCombatEvent(state, {
    kind: 'damage', actorId: source?.id || state.combat.currentActorId || null, targetId: target.id,
    dmg, hpLost, shieldAbsorbed, armorAbsorbed, text: `${source?.name || '环境'} → ${target.name}：HP -${hpLost}${armorAbsorbed ? `，双甲吸收 ${armorAbsorbed}` : ''}${shieldAbsorbed ? `，护盾吸收 ${shieldAbsorbed}` : ''}${isCrit ? ' 💥暴击' : ''}`
  });
  return { finalDmg: dmg, hpLost, shieldAbsorbed, armorAbsorbed, isCrit };
}

/**
 * 提瓦特 / 通用规则池：7 元素反应结算（所有溅射均走 resolveDamage + 护盾）
 */
export function resolveGenshinReaction(state, target, rawElement, baseDmg, ctx = {}) {
  const { allEnemies = [], attackerUnit = null, combat = null, reactionBudget = {} } = ctx;
  const element = normalizeElement(rawElement);
  const takeSplash = () => { if (reactionBudget.splashUsed) return false; reactionBudget.splashUsed = true; return true; };
  if (!element || element === '物理' || !target || target.hp <= 0) return { dmg: baseDmg, note: '' };
  const aura = normalizeAura(normalizeElement(target.aura));
  target.aura = aura;
  if (aura && !(Number(target.auraGauge) > 0)) target.auraGauge = 1.0;
  if (!aura) target.auraGauge = 0;
  const consumeGauge = (unit, amt = 1.0) => {
    const rem = Math.round(Math.max(0, (Number(unit.auraGauge) || (unit.aura ? 1.0 : 0)) - amt) * 10) / 10;
    unit.auraGauge = rem;
    if (rem <= 0) unit.aura = '';
    return rem;
  };
  if (!target.buffs) target.buffs = [];

  let dmg = baseDmg;
  let bonusNote = '';
  if ((element === '雷' || element === '草') && target.buffs.some(b => b.name === '激化易伤')) {
    dmg = Math.round(dmg * 1.3);
    bonusNote = ' ⚡🌿[激化+30%]';
  }

  let coreNote = '';
  if (combat && !reactionBudget.coresUsed && combat.dendroCores > 0 && (element === '火' || element === '雷')) {
    const cDmg = Math.round(combat.dendroCores * 10 * areaFactor(allEnemies.filter(isLivingHostile).length));
    combat.dendroCores = 0;
    reactionBudget.coresUsed = true;
    allEnemies.filter(e => isLivingHostile(e)).forEach(e => {
      resolveDamage({ state, source: attackerUnit, target: e, rawAmount: cDmg, damageType: '草', ignoreDef: true });
    });
    coreNote = ` 💥🌱【${element === '火' ? '烈绽放' : '超绽放'} 引爆草原核 全体-${cDmg}】`;
  }

  bonusNote += coreNote;

  if ((element === '火' && aura === '冰') || (element === '冰' && aura === '火')) {
    target.aura = '';
    return { reacted: true, dmg: Math.round(dmg * 1.5), note: `${bonusNote} 🔥❄️【融化 1.5×】` };
  }
  if ((element === '火' && aura === '潮湿') || (element === '水' && aura === '火')) {
    target.aura = '';
    return { reacted: true, dmg: Math.round(dmg * 1.3), note: `${bonusNote} 💨【蒸发 1.3×】` };
  }
  if ((element === '冰' && aura === '潮湿') || (element === '水' && aura === '冰')) {
    target.aura = '冻结';
    const delay = delayAction(state, target, 8);
    return { reacted: true, dmg, note: `${bonusNote} 🧊【冻结 推条+${delay}AV】` };
  }
  if ((element === '雷' && aura === '潮湿') || (element === '水' && aura === '雷')) {
    target.aura = '潮湿';
    const delay = delayAction(state, target, 2);
    const dot = Math.max(5, Math.round(dmg * 0.35));
    upsertStatus(target, { id: 'b_ec_' + Date.now(), name: '感电麻痹', dot, dotType: '雷', unit: 'holderAction', turns: 2 });
    return { reacted: true, dmg, note: `${bonusNote} ⚡💧【感电 2回合电弧${dot}+推条${delay}AV】` };
  }
  if ((element === '火' && aura === '雷') || (element === '雷' && aura === '火')) {
    target.aura = '';
    const sp = takeSplash() ? Math.max(6, Math.round(dmg * 0.35 * areaFactor(allEnemies.filter(isLivingHostile).length))) : 0;
    if (sp > 0) allEnemies.filter(e => isLivingHostile(e) && e.id !== target.id).forEach(e => {
      resolveDamage({ state, source: attackerUnit, target: e, rawAmount: sp, damageType: '火', ignoreDef: true });
    });
    upsertStatus(target, { id: 'b_ol_' + Date.now(), name: '超载破防', stat: 'def', delta: -3, unit: 'holderAction', turns: 2 });
    return { reacted: true, dmg: Math.round(dmg * 1.15), note: `${bonusNote} 💥【超载 爆炸溅射${sp}+破防】` };
  }
  if ((element === '冰' && aura === '雷') || (element === '雷' && aura === '冰')) {
    target.aura = '';
    // Fixed: Superconduct ONLY shreds physical defense (physDef)!
    upsertStatus(target, { id: 'b_sc_' + Date.now(), name: '超导物理破甲', stat: 'physDef', delta: -5, unit: 'holderAction', turns: 2 });
    return { reacted: true, dmg, note: `${bonusNote} ❄️⚡【超导 物理破甲-5/2回】` };
  }
  if (element === '风' && ['火', '潮湿', '冰', '雷'].includes(aura)) {
    const spread = aura;
    const remG = consumeGauge(target, 0.5);
    const sp = takeSplash() ? Math.max(4, Math.round(dmg * 0.30)) : 0;
    let chainNote = '';
    allEnemies.filter(e => isLivingHostile(e) && e.id !== target.id).forEach(e => {
      if (sp > 0) resolveDamage({ state, source: attackerUnit, target: e, rawAmount: sp, damageType: '风', ignoreDef: true });
      const ea = normalizeAura(normalizeElement(e.aura));
      if (!ea) {
        e.aura = spread;
        e.auraGauge = 0.5;
      } else if (ea !== spread) {
        // Secondary elemental reaction on spread consumes 1.0 gauge!
        const secRaw = Math.max(6, Math.round(dmg * 0.45));
        resolveDamage({ state, source: attackerUnit, target: e, rawAmount: secRaw, damageType: spread === '潮湿' ? '水' : spread, ignoreDef: true });
        e.aura = '';
        e.auraGauge = 0;
        chainNote += `→${e.name}二次反应-${secRaw}`;
      }
    });
    return { reacted: true, dmg, note: `${bonusNote} 🌪️【扩散[${spread}](余量${remG})${sp ? ` 溅射${sp}` : ''}${chainNote}】` };
  }
  if ((element === '草' && aura === '火') || (element === '火' && aura === '草')) {
    target.aura = '火';
    const dot = Math.max(6, Math.round(dmg * 0.38));
    upsertStatus(target, { id: 'b_br_' + Date.now(), name: '燃烧灼痛', dot, dotType: '火', unit: 'holderAction', turns: 2 });
    return { reacted: true, dmg, note: `${bonusNote} 🔥🌿【燃烧 2回合灼烧${dot}】` };
  }
  if ((element === '草' && aura === '雷') || (element === '雷' && aura === '草')) {
    target.aura = '';
    upsertStatus(target, { id: 'b_qk_' + Date.now(), name: '激化易伤', unit: 'holderAction', turns: 2 });
    return { reacted: true, dmg: Math.round(dmg * 1.2), note: `${bonusNote} 🌿⚡【激化 雷草易伤+30%/2回】` };
  }
  if ((element === '草' && aura === '潮湿') || (element === '水' && aura === '草')) {
    target.aura = '';
    if (combat) combat.dendroCores = Math.min(3, (combat.dendroCores || 0) + 1);
    return { reacted: true, dmg, note: `${bonusNote} 🌱💧【绽放 生成草原核(${combat?.dendroCores || 1}枚)】` };
  }
  if (element === '岩' && ['火', '潮湿', '冰', '雷'].includes(aura)) {
    const remG = consumeGauge(target, 0.5);
    const sh = attackerUnit ? grantShield(state, attackerUnit, Math.max(8, Math.round(dmg * 0.45))) : 0;
    return { reacted: true, dmg, note: `${bonusNote} 🪨【结晶(余量${remG}) 护盾+${sh}】` };
  }

  if (['火', '水', '冰', '雷', '草'].includes(element)) {
    target.aura = element === '水' ? '潮湿' : element;
    target.auraGauge = 1.0;
    return { reacted: Boolean(coreNote), dmg, note: `${bonusNote} (附着[${target.aura}])` };
  }
  return { reacted: Boolean(coreNote), dmg, note: `${bonusNote}` };
}

/**
 * 星穹铁道规则池：弱点削韧、击破与五大体系效果（直伤 / DoT / 击破 / 召唤 / 追击）
 */
export function resolveHsrHit(state, target, element, baseDmg, skill = {}, ctx = {}) {
  const { attackerUnit = null } = ctx;
  if (!target || target.hp <= 0) return { dmg: baseDmg, note: '' };
  if (!target.buffs) target.buffs = [];

  let dmg = baseDmg;
  const notes = [];

  // 1. Weakness & Toughness Break
  const weaknesses = target.weaknesses || ['物理', '火'];
  const toughnessDmg = Math.max(0, finiteNumber(skill.toughnessDmg, skill.archetype === '击破' ? 35 : 20));
  if (target.maxToughness > 0 && target.toughness > 0 && weaknesses.includes(element)) {
    target.toughness = Math.max(0, target.toughness - toughnessDmg);
    notes.push(`削韧-${toughnessDmg}`);
    if (target.toughness === 0) {
      const breakBonus = Math.round(baseDmg * (skill.archetype === '击破' ? 0.9 : 0.55));
      dmg += breakBonus;
      const delay = delayAction(state, target, element === '虚数' ? 14 : element === '冰' ? 12 : 8);
      const dotMap = { 物理: '裂伤', 火: '灼烧', 雷: '触电', 风: '风化' };
      if (dotMap[element]) {
        upsertStatus(target, { id: 'b_brk_' + Date.now(), name: `${dotMap[element]}DoT`, dot: Math.max(8, Math.round(baseDmg * 0.4)), dotType: element, unit: 'holderAction', turns: 2 });
        notes.push(`💥【弱点击破 +${breakBonus}伤/推条+${delay}AV/${dotMap[element]}】`);
      } else if (element === '冰') {
        notes.push(`🧊【弱点击破 冻结推条+${delay}AV】`);
      } else if (element === '虚数') {
        notes.push(`⏳【弱点击破 禁锢推条+${delay}AV】`);
      } else {
        upsertStatus(target, { id: 'b_ent_' + Date.now(), name: '量子纠缠', dot: Math.max(10, Math.round(baseDmg * 0.45)), dotType: '量子', unit: 'holderAction', turns: 2 });
        notes.push(`🌌【弱点击破 量子纠缠】`);
      }
    }
  } else if (target.maxToughness > 0 && target.toughness === 0 && skill.archetype === '击破') {
    // Super Break (超击破) on already broken target!
    const sb = Math.round(baseDmg * 0.45);
    dmg += sb;
    notes.push(`⚡【超击破 +${sb}】`);
  }

  // 2. DoT Detonation (卡芙卡式引爆)
  if (skill.archetype === 'DoT') {
    const existingDots = target.buffs.filter(b => b.dot > 0);
    if (existingDots.length) {
      const det = existingDots.reduce((s, b) => s + Math.round(b.dot * 0.75), 0);
      dmg += det;
      notes.push(`☠️【引爆DoT +${det}】`);
    } else {
      upsertStatus(target, { id: 'b_dot_' + Date.now(), name: `${element}持续伤`, dot: Math.max(7, Math.round(baseDmg * 0.35)), dotType: element, unit: 'holderAction', turns: 2 });
      notes.push(`☠️【挂DoT/2回】`);
    }
  }

  return { dmg, note: notes.length ? ' ' + notes.join(' ') : '' };
}

/**
 * 神界原罪2 (DOS2) 3站位地表交互：近身 / 远处 / 掩体
 * 支持地表：水洼 / 燃油 / 毒雾 / 火海 / 冰面 / 通电水面 / 蒸汽云
 */
export function resolveSurfaceInteraction(state, zone, rawElement, attackerUnit = null, explicitSurface = '') {
  if (!state.combat?.surfaces || !zone) return '';
  if (!['近身', '远处', '掩体'].includes(zone)) return '';
  const el = normalizeElement(rawElement);
  const cur = state.combat.surfaces[zone] || '';
  const inZone = (state.combat.units || []).filter(u => !u.isFate && !u.isEnv && !u.isSummon && u.hp > 0 && u.pos === zone);

  if (explicitSurface && !cur) {
    state.combat.surfaces[zone] = explicitSurface;
    return ` 🗺️【${zone}生成${explicitSurface}】`;
  }
  if (el === '火' && (cur === '燃油' || cur === '毒雾')) {
    const bonus = cur === '毒雾' ? 12 : 10;
    state.combat.surfaces[zone] = '火海';
    inZone.forEach(u => resolveDamage({ state, source: attackerUnit, target: u, rawAmount: bonus, damageType: '火', ignoreDef: true }));
    return ` 🔥💥【${zone}${cur}引爆→火海！区内全员-${bonus}】`;
  }
  if (el === '火' && (cur === '水洼' || cur === '冰面' || cur === '通电水面')) {
    state.combat.surfaces[zone] = '蒸汽云';
    return ` ☁️【${zone}${cur}蒸发→蒸汽云】`;
  }
  if (el === '水' && cur === '火海') {
    state.combat.surfaces[zone] = '蒸汽云';
    return ` ☁️【${zone}火海熄灭→蒸汽云】`;
  }
  if (el === '冰' && (cur === '水洼' || cur === '通电水面')) {
    state.combat.surfaces[zone] = '冰面';
    inZone.forEach(u => { if (!u.isPlayer && !(Number(u.physArmor) > 0)) delayAction(state, u, 4); });
    return ` 🧊【${zone}结冰→冰面(滑倒推条)】`;
  }
  if (el === '雷' && (cur === '水洼' || cur === '蒸汽云')) {
    state.combat.surfaces[zone] = '通电水面';
    inZone.forEach(u => {
      resolveDamage({ state, source: attackerUnit, target: u, rawAmount: 6, damageType: '雷', ignoreDef: true });
      if (!(Number(u.magicArmor) > 0)) delayAction(state, u, 4);
    });
    return ` ⚡【${zone}${cur}通电→通电水面(区内-6+麻痹推条)】`;
  }
  if (!cur) {
    if (el === '水') { state.combat.surfaces[zone] = '水洼'; return ` 💧【${zone}生成水洼】`; }
    if (el === '火') { state.combat.surfaces[zone] = '火海'; return ` 🔥【${zone}燃起火海】`; }
    if (el === '冰') { state.combat.surfaces[zone] = '冰面'; return ` 🧊【${zone}凝结冰面】`; }
    if (el === '草') { state.combat.surfaces[zone] = '毒雾'; return ` ☠️【${zone}弥漫毒雾】`; }
  }
  return '';
}
