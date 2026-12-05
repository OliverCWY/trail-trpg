/** Lightweight authored encounters. The DM can still pass exact custom enemy stats. */
import { getCombatRules } from './rulesets.mjs';
export const DIFFICULTIES = Object.freeze({
  training: { label: '教学演练', hp: 1, atk: 1 },
  standard: { label: '标准遭遇', hp: 1.65, atk: 1.30 },
  challenge: { label: '挑战遭遇', hp: 2.1, atk: 1.55 }
});
export function makeDemoEncounter(state, difficulty = 'training') {
  if (!Object.hasOwn(DIFFICULTIES, difficulty)) throw new Error('无效遭遇难度');
  const rs = getCombatRules(state);
  const party = Math.max(1, state.players.filter(p => p.hp > 0).length);
  const base = rs.id === 'hsr_combat' ? [
    { name: '逆相守备机（精英）', tier: 'elite', hp: 120, atk: 16, def: 6, spd: 96, pos: '近身', weaknesses: ['物理','火','雷','量子'], toughness: 60 },
    { name: '失控维修机兵', tier: 'normal', hp: 60, atk: 14, def: 4, spd: 112, pos: '远处', weaknesses: ['雷','量子','风'], toughness: 40 }
  ] : [
    { name: '遗迹重锤暴徒（精英）', tier: 'elite', hp: 108, atk: 16, def: 6, spd: 94, pos: '近身' },
    { name: '迷雾弓手', tier: 'normal', hp: 54, atk: 15, def: 3, spd: 114, pos: '远处' }
  ];
  const profile = DIFFICULTIES[difficulty];
  if (difficulty === 'training') {
    const scale = Math.max(0.55, 1 + (party - 2) * 0.42);
    return { enemies: base.map(e=>({...e,hp:Math.round(e.hp*scale)})), reason: profile.label };
  }
  const baseHp = base.reduce((n,e)=>n+e.hp,0);
  const enemies = [...base];
  for(let i=2;i<party;i++) enemies.push({...base[1], name:`${base[1].name}·增援${i-1}`,pos:i%2===0?'近身':'远处',spd:base[1].spd-5});
  const scale = profile.hp * (party / 2) * baseHp / enemies.reduce((n,e)=>n+e.hp,0);
  return { reason: profile.label, enemies: enemies.map(e=>({...e,hp:Math.max(10,Math.round(e.hp*scale)),atk:Math.max(1,Math.round(e.atk*profile.atk*(party===1?0.75:1))) })) };
}
