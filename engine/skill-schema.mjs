import { resolveSkillPower } from './balance.mjs';
const ALLOWED = new Set(['damage', 'heal', 'shield', 'status', 'summon', 'advance', 'counter']);
const NUMERIC = {
  base: [0, 100], mult: [0, 2], scalingFactor: [-4, 4], amount: [0, 20],
  dot: [0, 30], delta: [-6, 6], turns: [1, 4], attack: [1, 50], speed: [40, 160]
};
function checkedEffect(effect) {
  if (!effect || typeof effect !== 'object' || !ALLOWED.has(effect.type)) throw new Error('不支持的技能效果类型');
  const e = structuredClone(effect);
  for (const [key, [low, high]] of Object.entries(NUMERIC)) {
    if (e[key] == null) continue;
    const n = Number(e[key]);
    if (!Number.isFinite(n) || n < low || n > high) throw new Error(`效果参数 ${key} 不在 ${low}~${high} 范围内（超出效果预算）`);
    e[key] = n;
  }
  if (e.duration?.count != null) {
    const n = Number(e.duration.count);
    if (!Number.isInteger(n) || n < 1 || n > 4) throw new Error('状态持续时间限定 1~4 次行动');
    e.duration.count = n;
  }
  if (e.target && !['self', 'ally', 'enemy'].includes(e.target)) throw new Error('无效效果目标');
  for (const key of ['name','element','targetId','statusId','stat']) if (e[key] != null) e[key] = String(e[key]).slice(0, 60);
  return e;
}
/** Limits custom effects without executing user-provided JavaScript. */
export function validateSkillEffects(effects, triggers, mpCost) {
  if (!Array.isArray(effects) || effects.length > 6) throw new Error('技能最多有 6 个组合效果');
  if (!Array.isArray(triggers) || triggers.length > 3) throw new Error('技能最多有 3 个触发器');
  const normalized = effects.map(checkedEffect);
  const normalizedTriggers = triggers.map(tr => {
    if (!tr || !['onAllyAttack', 'onBreak', 'onCounter', 'onDotTick'].includes(tr.event) || !Array.isArray(tr.effects) || tr.effects.length > 3) throw new Error('无效技能触发器');
    return { ...tr, effects: tr.effects.map(checkedEffect) };
  });
  // Budget measured in approximate value at attack=25 and ability modifier=3.
  const power = e => {
    const value = (e.base || 0) + (e.mult || 0) * 25 + Math.abs(e.scalingFactor || 0) * 3;
    if (['damage','heal','shield'].includes(e.type)) return value * (e.type === 'shield' ? 0.8 : 1);
    if (e.type === 'advance') return (e.amount ?? 10) * 2;
    if (e.type === 'counter') return 22;
    if (e.type === 'summon') return (e.attack ?? 18) * (e.turns ?? 3) * 0.8;
    return 5 + (Math.abs(e.delta || 0) * 3 + (e.dot || 0)) * (e.turns ?? e.duration?.count ?? 2);
  };
  const total = normalized.reduce((sum,e) => sum + power(e), 0);
  if (total > 30 + Math.max(0, Number(mpCost) || 0) * 5) throw new Error('组合技能效果预算超限：请降低效果或提高 MP 消耗');
  if (Number(mpCost) < 5 && normalized.some(e => e.type === 'advance')) throw new Error('行动提前效果至少消耗 5 MP');
  for (const tr of normalizedTriggers) {
    if (tr.effects.some(e => ['advance','summon','counter'].includes(e.type))) throw new Error('被动触发器不能生成召唤、反击姿态或行动提前');
    if (tr.effects.reduce((sum,e) => sum + power(e), 0) > 20) throw new Error('免费被动效果预算不能超过 20');
  }
  return { effects: normalized, triggers: normalizedTriggers };
}

const SCOPES = new Set(['self', 'single', 'splash', 'aoe_enemies', 'bounce', 'ally_single', 'aoe_allies']);
const STATS = new Set(['力量', '敏捷', '智力', '感知', '魅力']);
const ARCHETYPES = new Set(['直伤', '控制', '支援', 'DoT', '击破', '召唤', '追击', '拉条', '反击', '叠层', '元素反应', '护盾支援', '五行反应', '剑气弹射', '护盾灵阵', '调查', '枪械直伤', '禁忌仪式', '物理破甲', '元素地表']);
let skillSequence = 0;
/** Both the editor and AI patch path use identical validation. */
export function normalizeSkill(raw, existing = {}) {
  const scope = raw.scope ?? existing.scope ?? 'single';
  if (!SCOPES.has(scope)) throw new Error('无效技能范围');
  const rawArch = raw.archetype || existing.archetype || '直伤';
  const archetype = ARCHETYPES.has(rawArch) ? rawArch : '直伤';
  const finite = (value, fallback, min, max) => {
    const n = Number(value ?? fallback);
    if (!Number.isFinite(n)) throw new Error('技能参数必须是有效数字');
    return Math.max(min, Math.min(max, n));
  };
  const cost = finite(raw.cost, existing.cost ?? 6, 0, 30);
  const resolvedForBudget = resolveSkillPower({ ...existing, ...raw, scope, archetype, cost });
  const safe = validateSkillEffects(raw.effects ?? existing.effects ?? [], raw.triggers ?? existing.triggers ?? [], resolvedForBudget.cost);
  const maxMult = scope === 'aoe_enemies' ? 1.25 : scope === 'splash' ? 1.65 : 2.25;
  const tauntForce = raw.tauntForce ?? existing.tauntForce ?? '';
  if (!['', 'all', 'single'].includes(tauntForce)) throw new Error('无效强制嘲讽类型');
  return { ...existing,
    id: existing.id || raw.id || `sk_${Date.now()}_${++skillSequence}`,
    name: String(raw.name ?? existing.name ?? '新技能').trim().slice(0, 40),
    scope, archetype, cost,
    damageType: raw.damageType || raw.element || existing.damageType || '物理',
    scalingStat: STATS.has(raw.scalingStat) ? raw.scalingStat : existing.scalingStat || '力量',
    mult: finite(raw.mult, existing.mult ?? 1.2, 0, maxMult),
    actionCost: finite(raw.actionCost, existing.actionCost ?? 1.1, 0.8, 1.6),
    toughnessDmg: finite(raw.toughnessDmg, existing.toughnessDmg ?? (archetype === '击破' ? 35 : 20), 0, 50),
    summonName: String(raw.summonName ?? existing.summonName ?? '').slice(0, 40),
    summonElement: raw.summonElement ?? existing.summonElement ?? '', tauntForce,
    shieldVal: raw.shieldVal !== undefined && raw.shieldVal !== '' && raw.shieldVal !== null ? finite(raw.shieldVal, 0, 0, 200) : (existing.shieldVal ?? 0),
    counterCharges: raw.counterCharges !== undefined && raw.counterCharges !== '' && raw.counterCharges !== null ? Math.round(finite(raw.counterCharges, 2, 1, 6)) : (existing.counterCharges ?? (archetype === '反击' ? 2 : 0)),
    desc: String(raw.desc ?? existing.desc ?? '').slice(0, 240),
    powerTier: raw.powerTier !== undefined ? (raw.powerTier === '' || raw.powerTier === null ? null : (typeof raw.powerTier === 'string' && ['light','standard','heavy','ultimate'].includes(raw.powerTier) ? raw.powerTier : finite(raw.powerTier, 2, 0.5, 4.5))) : (existing.powerTier ?? null),
    advancePct: finite(raw.advancePct, existing.advancePct ?? 0, -0.6, 0.6),
    applyDot: Boolean(raw.applyDot ?? existing.applyDot ?? false),
    surface: String(raw.surface ?? existing.surface ?? '').slice(0, 16),
    bonusBuff: raw.bonusBuff !== undefined
      ? (raw.bonusBuff && typeof raw.bonusBuff === 'object' && raw.bonusBuff.name
          ? {
              target: ['self', 'ally_single', 'aoe_allies'].includes(raw.bonusBuff.target) ? raw.bonusBuff.target : 'self',
              name: String(raw.bonusBuff.name).slice(0, 32),
              stat: String(raw.bonusBuff.stat || '').slice(0, 16),
              delta: finite(raw.bonusBuff.delta, 0, -15, 25),
              turns: Math.round(finite(raw.bonusBuff.turns, 2, 1, 5))
            }
          : null)
      : (existing.bonusBuff ?? null),
    customEffect: String(raw.customEffect ?? existing.customEffect ?? '').slice(0, 200),
    effects: safe.effects, triggers: safe.triggers,
    tags: Array.isArray(raw.tags) ? raw.tags.slice(0, 8).map(String) : (existing.tags || [])
  };
}
