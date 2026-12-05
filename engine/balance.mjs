/** v11.3: Shared, browser-safe combat tuning. No IO and no random state here. */
export const BALANCE = Object.freeze({
  defenseCoefficient: 2.5,
  speedMin: 40, speedMax: 9999, agilitySpeed: 6,
  shieldFraction: 0.5, defendShieldFraction: 0.08,
  attackMp: 5, defendMp: 3, bypassMp: 3,
  freeChainLimit: 2, oneMoreLimit: 1,
  stackBurstMult: 1.35, summonMult: 0.7,
  aoeExponent: 0.5, controlDelayFraction: 0.5,
  advanceFraction: 0.5, maxAutoSteps: 256,
  maxCombatants: 24
});
export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export const finiteNumber = (value, fallback = 0) => {
  const n = Number(value ?? fallback);
  return Number.isFinite(n) ? n : fallback;
};
export function mitigation(raw, def) {
  return raw <= 0 ? 0 : Math.max(1, Math.round(raw * 100 / (100 + Math.max(0, def) * BALANCE.defenseCoefficient)));
}
// Two targets retain the full listed multiplier; larger groups gain sublinearly.
export function areaFactor(_count) { return 1; }
export function shieldLimit(unit) { return Math.max(0, Math.round(finiteNumber(unit.maxHp, 0) * BALANCE.shieldFraction)); }
export function grantShield(state, unit, amount) {
  const before = Math.max(0, finiteNumber(unit.shield));
  // Do not erase an explicit DM-authored oversized shield; simply prevent further stacking.
  const gained = Math.max(0, Math.min(Math.round(finiteNumber(amount)), shieldLimit(unit) - before));
  unit.shield = before + gained;
  if (unit.isPlayer) {
    const p = state.players.find(p => p.id === unit.id);
    if (p) p.shield = unit.shield;
  }
  return gained;
}
export function baseAv(state, unit) {
  const speed = state.ruleModules?.turnMode === 'round_robin' ? 100 : clamp(finiteNumber(unit.spd, 100), BALANCE.speedMin, BALANCE.speedMax);
  return 1000 / speed;
}
// A control hit can delay at most half a base action, and repeated controls cannot
// push an already delayed target beyond 1.5 base actions (explicit DM patches may).
export function delayAction(state, unit, amount) {
  const av = Math.max(0, finiteNumber(unit.av));
  const cycle = baseAv(state, unit);
  const delayed = Math.min(Math.max(0, amount), cycle * BALANCE.controlDelayFraction, Math.max(0, cycle * 1.5 - av));
  unit.av = Math.round((av + delayed) * 10) / 10;
  return Math.round(delayed * 10) / 10;
}
export function advanceAction(state, unit, amount) {
  const av = Math.max(0, finiteNumber(unit.av));
  const delta = Math.min(av, baseAv(state, unit) * BALANCE.advanceFraction, Math.max(0, finiteNumber(amount)));
  unit.av = Math.round((av - delta) * 10) / 10;
  return Math.round(delta * 10) / 10;
}
export function isHostile(unit) { return !unit.isPlayer && !unit.isSummon && !unit.isFate && !unit.isEnv && (unit.faction || 'enemy') === 'enemy'; }
export function isLivingHostile(unit) { return isHostile(unit) && unit.hp > 0; }
export function normalizeAura(aura) { return aura === '水' ? '潮湿' : (aura || ''); }
// Reapplications refresh/upgrade rather than indefinitely stack identical effects.
export function upsertStatus(unit, buff) {
  unit.buffs ||= [];
  const prior = unit.buffs.find(b => b.name === buff.name && b.stat === buff.stat);
  if (!prior) { unit.buffs.push(buff); return buff; }
  const stronger = Math.abs(finiteNumber(buff.delta)) >= Math.abs(finiteNumber(prior.delta)) ? buff.delta : prior.delta;
  Object.assign(prior, { ...buff, id: prior.id, turns: Math.max(finiteNumber(prior.turns), finiteNumber(buff.turns)), delta: stronger, dot: Math.max(finiteNumber(prior.dot), finiteNumber(buff.dot)) });
  return prior;
}

export function currentCombatActor(state) {
  const combat = state.combat;
  if (!combat?.active || combat.phase !== 'fighting' || combat.awaitingDm) return null;
  const alive = combat.units.filter(u => u.hp > 0).sort((a,b) => a.av - b.av);
  return alive.find(u => u.id === combat.currentActorId && u.av === 0) || alive[0] || null;
}


export const MCMC_FORMULA = Object.freeze({
  single: 2.0,
  splashMain: 1.45,
  splashAdjSamePos: 0.8,
  splashAdjDiffPos: 0.0,
  aoe: 0.82,
  bounceHits: 5,
  bounceHitMult: 0.49,
  bounceDecay: 0.76,
  dotInitial: 0.65,
  dotInit: 0.65,
  dotTick: 0.85,
  dotDetonate: 1.15,
  coverMitigation: 0.85
});

export const ELEMENT_ALIASES = Object.freeze({
  '金': '雷',
  '木': '草',
  '土': '岩'
});

export function normalizeElement(el) {
  const s = String(el || '物理');
  return ELEMENT_ALIASES[s] || s;
}

const TIER_MAP = { light: 1, standard: 2, heavy: 3, ultimate: 4 };

/**
 * Two-strategy skill power resolver:
 * 1) If skill.powerTier is set (numeric 1..4 or light/standard/heavy/ultimate), auto-compute mult & cost.
 * 2) Otherwise honor explicit manual mult & cost.
 */
export function resolveSkillPower(skill = {}) {
  const rawTier = skill.powerTier;
  if (rawTier !== undefined && rawTier !== null && rawTier !== '') {
    const t = typeof rawTier === 'string' && TIER_MAP[rawTier.toLowerCase()]
      ? TIER_MAP[rawTier.toLowerCase()]
      : clamp(finiteNumber(rawTier, 2), 0.5, 5);
    const tierScale = 0.5 + t * 0.275; // 1->0.775, 2->1.05, 3->1.325, 4->1.60
    const sc = skill.scope || 'single';
    const baseByScope = {
      single: MCMC_FORMULA.single,
      splash: MCMC_FORMULA.splashMain,
      aoe_enemies: MCMC_FORMULA.aoe,
      bounce: MCMC_FORMULA.bounceHitMult,
      ally_single: 1.25,
      aoe_allies: 0.85,
      self: 0
    }[sc] ?? 1.3;
    let riders = 0;
    if (skill.archetype === 'DoT' || skill.applyDot) riders++;
    if (Number(skill.advancePct)) riders++;
    if (skill.bonusBuff && skill.bonusBuff.stat) riders++;
    if (skill.customEffect) riders++;
    const riderFactor = Math.max(0.65, 1 - riders * 0.1);
    const mult = sc === 'self' ? 0 : Math.round(baseByScope * tierScale * riderFactor * 100) / 100;
    const cost = Math.max(0, Math.min(30, Math.round(3 + t * 2 + riders * 1.5)));
    return { mult, cost, autoComputed: true, tier: t };
  }
  return {
    mult: finiteNumber(skill.mult, 1.3),
    cost: finiteNumber(skill.cost, 6),
    autoComputed: false,
    tier: null
  };
}

/**
 * Percentage-based AV advance (pct > 0) or delay (pct < 0).
 * Delegates to advanceAction/delayAction so cumulative anti-stunlock caps apply uniformly
 * and returns the ACTUAL AV moved (+advance, -delay) rather than theoretical delta.
 */
export function applyAdvancePct(state, unit, pct) {
  const p = clamp(finiteNumber(pct, 0), -1.0, 1.0);
  if (!p) return 0;
  const cycle = baseAv(state, unit);
  const rawAmt = Math.round(cycle * Math.abs(p) * 10) / 10;
  if (p > 0) {
    return advanceAction(state, unit, rawAmt);
  }
  const delayed = delayAction(state, unit, rawAmt);
  return delayed > 0 ? -delayed : 0;
}
