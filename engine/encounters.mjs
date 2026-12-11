/** Lightweight authored encounters & standardized enemy templates so DM doesn't have to invent raw stats. */
import { getCombatRules } from './rulesets.mjs';

export const DIFFICULTIES = Object.freeze({
  training: { label: '教学演练', hp: 1, atk: 1 },
  standard: { label: '标准遭遇', hp: 1.65, atk: 1.30 },
  challenge: { label: '挑战遭遇', hp: 2.1, atk: 1.55 }
});

/**
 * Standardized enemy templates with balanced HP/ATK/DEF/SPD/toughness matching player speed (~110-125).
 * DM can simply pick `template` + `name` + `element`/`weaknesses` instead of guessing stats.
 */
export const ENEMY_TEMPLATES = Object.freeze({
  minion_melee: {
    label: '近战杂兵',
    tier: 'normal',
    hp: 58,
    atk: 15,
    def: 5,
    spd: 110,
    pos: '近身',
    toughness: 40
  },
  minion_ranged: {
    label: '远程杂兵',
    tier: 'normal',
    hp: 48,
    atk: 17,
    def: 4,
    spd: 116,
    pos: '远处',
    toughness: 35
  },
  fast_skirmisher: {
    label: '高速游击',
    tier: 'normal',
    hp: 52,
    atk: 16,
    def: 4,
    spd: 126,
    pos: '近身',
    toughness: 40
  },
  tank_bruiser: {
    label: '重甲护卫',
    tier: 'elite',
    hp: 96,
    atk: 18,
    def: 10,
    shield: 18,
    spd: 104,
    pos: '近身',
    toughness: 60
  },
  elite: {
    label: '精英单位',
    tier: 'elite',
    hp: 135,
    atk: 22,
    def: 8,
    spd: 118,
    pos: '近身',
    toughness: 75
  },
  boss: {
    label: '首领 Boss',
    tier: 'boss',
    hp: 230,
    atk: 26,
    def: 10,
    shield: 25,
    spd: 122,
    pos: '近身',
    toughness: 110
  }
});

export function resolveEnemyFromTemplate(raw = {}) {
  const key = typeof raw.template === 'string' ? raw.template.trim() : '';
  const tpl = Object.hasOwn(ENEMY_TEMPLATES, key) ? ENEMY_TEMPLATES[key] : null;
  const baseTier = raw.tier || tpl?.tier || ((Number(raw.hp) || 60) >= 140 ? 'boss' : (Number(raw.hp) || 60) >= 85 ? 'elite' : 'normal');
  const defaultSpdByTier = baseTier === 'boss' ? 122 : baseTier === 'elite' ? 116 : 110;
  return {
    ...tpl,
    ...raw,
    tier: baseTier,
    hp: raw.hp != null ? raw.hp : (tpl?.hp ?? 60),
    atk: raw.atk != null ? raw.atk : (tpl?.atk ?? 16),
    def: raw.def != null ? raw.def : (tpl?.def ?? 5),
    spd: raw.spd != null ? raw.spd : (tpl?.spd ?? defaultSpdByTier),
    shield: raw.shield != null ? raw.shield : (tpl?.shield ?? 0),
    pos: raw.pos || tpl?.pos || '近身',
    toughness: raw.toughness != null ? raw.toughness : (tpl?.toughness ?? (baseTier === 'boss' ? 100 : baseTier === 'elite' ? 70 : 45))
  };
}

export function makeDemoEncounter(state, difficulty = 'training') {
  if (!Object.hasOwn(DIFFICULTIES, difficulty)) throw new Error('无效遭遇难度');
  const rs = getCombatRules(state);
  const party = Math.max(1, state.players.filter(p => p.hp > 0).length);
  const base = rs.id === 'hsr_combat' ? [
    { name: '逆相守备机（精英）', template: 'elite', hp: 125, atk: 18, def: 7, spd: 114, pos: '近身', weaknesses: ['物理', '火', '雷', '量子'], toughness: 65 },
    { name: '失控维修机兵', template: 'minion_ranged', hp: 60, atk: 15, def: 4, spd: 118, pos: '远处', weaknesses: ['雷', '量子', '风'], toughness: 40 }
  ] : [
    { name: '遗迹重锤暴徒（精英）', template: 'elite', hp: 112, atk: 18, def: 7, spd: 112, pos: '近身' },
    { name: '迷雾弓手', template: 'minion_ranged', hp: 54, atk: 15, def: 4, spd: 118, pos: '远处' }
  ];
  const profile = DIFFICULTIES[difficulty];
  if (difficulty === 'training') {
    const scale = Math.max(0.55, 1 + (party - 2) * 0.42);
    return { enemies: base.map(e => ({ ...e, hp: Math.round(e.hp * scale) })), reason: profile.label };
  }
  const baseHp = base.reduce((n, e) => n + e.hp, 0);
  const enemies = [...base];
  for (let i = 2; i < party; i++) {
    enemies.push({ ...base[1], name: `${base[1].name}·增援${i - 1}`, pos: i % 2 === 0 ? '近身' : '远处', spd: base[1].spd - 4 });
  }
  const scale = profile.hp * (party / 2) * baseHp / enemies.reduce((n, e) => n + e.hp, 0);
  return {
    reason: profile.label,
    enemies: enemies.map(e => ({
      ...e,
      hp: Math.max(10, Math.round(e.hp * scale)),
      atk: Math.max(1, Math.round(e.atk * profile.atk * (party === 1 ? 0.75 : 1)))
    }))
  };
}
