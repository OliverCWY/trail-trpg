import { getCombatRules } from './rulesets.mjs';
import { getEffectiveAtk, getEffectiveStatMod, calcActionValue } from './rules.mjs';
import { resolveDamage, resolveHsrHit, resolveGenshinReaction } from './damage.mjs';
import { recordCombat, emitCombatEvent, consumeFreeChain } from './events.mjs';
import { BALANCE, areaFactor, grantShield, advanceAction, upsertStatus, isLivingHostile, clamp, finiteNumber } from './balance.mjs';

/** Reaction and break are independent and resolved in a documented order: reaction first, then break. */
export function resolveElementHit(state, target, element, amount, skill = {}, ctx = {}) {
  const rs = getCombatRules(state);
  let result = { dmg: amount, note: '', broke: false, reacted: false };
  if (!target || target.hp <= 0 || !(amount > 0)) return result;
  if (rs.hasReactions) {
    const r = resolveGenshinReaction(state, target, element, result.dmg, ctx);
    result = { ...result, dmg: r.dmg, note: (r.note || ''), reacted: Boolean(r.reacted) };
  }
  if (rs.hasToughness) {
    const before = target.toughness;
    const b = resolveHsrHit(state, target, element, result.dmg, skill, ctx);
    result = { ...result, dmg: b.dmg, note: result.note + (b.note || ''), broke: before > 0 && target.toughness === 0 };
  }
  return result;
}

/** Runtime for JSON-only effects. Never evaluate arbitrary user code. */
export function applySkillEffects(state, actor, p, skill, { targetEnemy, targetAlly, enemies, allies, allowPassives = true, damageMult = 1 } = {}) {
  if (!state.combat || !Array.isArray(skill.effects)) return { triggerOneMore: false };
  const combat = state.combat;
  const allAllies = allies || combat.units.filter(u => u.isPlayer && u.hp > 0);
  const allEnemies = (enemies || combat.units).filter(isLivingHostile);
  const selected = targetEnemy ? (allEnemies.find(e => e.id === targetEnemy.id) || null) : allEnemies[0];
  const scope = skill.scope || 'single';
  let triggerOneMore = false;
  const reactionBudget = { splashUsed: false, coresUsed: false };
  const choose = (effect) => {
    const side = effect.target || (['heal', 'shield', 'counter', 'advance'].includes(effect.type) ? 'ally' : 'enemy');
    if (side === 'self' || (!effect.target && scope === 'self')) return [actor];
    if (side === 'ally') return scope === 'aoe_allies' ? allAllies : [allAllies.find(u => u.id === effect.targetId) || (targetAlly && allAllies.find(u => u.id === targetAlly.id)) || allAllies.find(u => u.id === actor.id) || allAllies[0]].filter(Boolean);
    return scope === 'aoe_enemies' ? allEnemies : [selected].filter(Boolean);
  };
  for (const effect of skill.effects.slice(0, 6)) {
    if (!effect || !['damage', 'heal', 'shield', 'status', 'summon', 'advance', 'counter'].includes(effect.type)) continue;
    const targets = choose(effect);
    const scalar = getEffectiveStatMod(p, effect.scalingStat || skill.scalingStat || '力量');
    const base = Math.max(0, Math.round((finiteNumber(effect.base) + finiteNumber(effect.scalingFactor) * scalar + finiteNumber(effect.mult) * getEffectiveAtk(p)) * (targets.length > 1 ? areaFactor(targets.length) : 1) * (effect.type === 'damage' ? damageMult : 1)));
    for (const target of targets) {
      if (!target || target.hp <= 0) continue;
      const sourceId = actor.id;
      if (effect.type === 'damage' && target.hp > 0) {
        const before = target.toughness;
        const reacted = resolveElementHit(state, target, effect.element || skill.damageType || '物理', base, skill, { attackerUnit: actor, allEnemies, combat, reactionBudget });
        const dmg = resolveDamage({ state, source: actor, target, rawAmount: reacted.dmg, damageType: effect.element || skill.damageType || '物理', canCrit: true });
        if (reacted.broke || reacted.reacted) triggerOneMore = true;
        recordCombat(state, `✨【${skill.name}】${actor.name} → ${target.name}：HP -${dmg.hpLost} / 护盾 -${dmg.shieldAbsorbed} ${reacted.note}`);
        if (allowPassives && before > 0 && target.toughness === 0) triggerSkillPassives(state, 'onBreak', { actor, target });
      } else if (effect.type === 'heal') {
        const healed = Math.max(0, Math.min(target.maxHp - target.hp, base));
        target.hp += healed;
        const po = state.players.find(x => x.id === target.id);
        if (po) po.hp = target.hp;
        emitCombatEvent(state, { kind: 'heal', actorId: sourceId, targetId: target.id, heal: healed, text: `${actor.name} 治疗 ${target.name} +${healed}` });
      } else if (effect.type === 'shield') {
        const gained = grantShield(state, target, base);
        emitCombatEvent(state, { kind: 'shield', actorId: sourceId, targetId: target.id, shieldGained: gained, text: `${actor.name} 赋予 ${target.name} 护盾 +${gained}` });
      } else if (effect.type === 'status') {
        const buff = { id: 'effect_' + Date.now() + Math.random().toString(36).slice(2,5), name: String(effect.name || effect.statusId || '状态'), stat: effect.stat || '', delta: Number(effect.delta ?? 0), dot: Number(effect.dot ?? 0), kind: 'combat', turns: clamp(finiteNumber(effect.turns ?? effect.duration?.count, 2), 1, 4) };
        const po = state.players.find(x => x.id === target.id);
        upsertStatus(po || target, buff);
        if (po) target.buffs = po.buffs;
        recordCombat(state, `🪄 ${target.name} 获得【${buff.name}】(${buff.turns}回合)`);
      } else if (effect.type === 'advance') {
        if (target.id === actor.id) continue;
        advanceAction(state, target, finiteNumber(effect.amount, 10));
        emitCombatEvent(state, { kind: 'advance', actorId: sourceId, targetId: target.id, text: `${actor.name} 推动 ${target.name} 行动条` });
      } else if (effect.type === 'counter') {
        target.counterReady = true;
        const po = state.players.find(x => x.id === target.id);
        upsertStatus(po || target, { id: 'counter_' + Date.now(), name: '⚔️反击架势', stat: 'def', delta: 2, aggro: 80, turns: 2, kind: 'combat' });
        if (po) target.buffs = po.buffs;
        recordCombat(state, `⚔️ ${target.name} 进入受击后零 AV 反击架势`);
      } else if (effect.type === 'summon') {
        const summonId = `sum_${p.id}`;
        combat.units = combat.units.filter(u => u.id !== summonId);
        const spd = clamp(finiteNumber(effect.speed, 115), BALANCE.speedMin, BALANCE.speedMax);
        combat.units.push({ id: summonId, name: String(effect.name || `${p.name}召唤物`), avatar: '🤖', isPlayer: false, isSummon: true, isFate: false, ownerId: p.id, hp: 999, maxHp: 999, atk: Math.max(1, Math.min(finiteNumber(effect.attack, Math.round(getEffectiveAtk(p) * BALANCE.summonMult)), Math.round(getEffectiveAtk(p) * 1.1))), def: 10, spd, element: effect.element || skill.damageType || '物理', pos: '远处', buffs: [], remainingTurns: clamp(finiteNumber(effect.turns, 3), 1, 4), av: calcActionValue(getCombatRules(state).turnMode === 'round_robin' ? 100 : spd, 0.7) });
        recordCombat(state, `🤖 ${actor.name} 召唤【${effect.name || p.name + '召唤物'}】`);
        break;
      }
    }
  }
  return { triggerOneMore };
}

/** At most two triggered/free actions per normal action; no recursive dispatch. */
export function triggerSkillPassives(state, event, context = {}) {
  if (!state.combat?.active || !['onAllyAttack', 'onBreak', 'onCounter', 'onDotTick'].includes(event)) return;
  if (event === 'onDotTick' && !isLivingHostile(context.target || {})) return;
  const units = state.combat.units.filter(u => u.isPlayer && u.hp > 0);
  for (const unit of units) {
    const po = state.players.find(p => p.id === unit.id);
    if (!po) continue;
    if (event === 'onAllyAttack' && context.actor?.id === unit.id) continue;
    if (event === 'onCounter' && context.actor?.id !== unit.id) continue;
    for (const skill of po.skills || []) {
      for (const trig of skill.triggers || []) {
        if (trig.event !== event || !consumeFreeChain(state, event)) continue;
        const triggerSkill = { ...skill, scope: trig.scope || skill.scope, effects: trig.effects };
        applySkillEffects(state, unit, po, triggerSkill, { targetEnemy: context.target, allowPassives: false });
        recordCombat(state, `⚡ ${po.name} 触发【${skill.name}·${event}】（免费连锁预算已消耗）`);
      }
    }
  }
}
