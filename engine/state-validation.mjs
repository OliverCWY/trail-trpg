/** Shared commit-time invariants. Used by engine commands and DM patch batches. */
export function validateCampaignState(state) {
  if (!Array.isArray(state.players) || state.players.length < 1 || state.players.length > 6) throw new Error('队伍人数不合法');
  if (!Array.isArray(state.storyLog) || !Array.isArray(state.nodes)) throw new Error('战役状态损坏');
  const unique = (arr, label) => {
    const ids = arr.map(x => x.id);
    if (ids.some(x => typeof x !== 'string' || !x) || new Set(ids).size !== ids.length) throw new Error(`${label} ID 非法或重复`);
  };
  unique(state.players, '角色');
  for (const p of state.players) {
    if (![p.hp, p.mp, p.maxHp, p.maxMp].every(Number.isFinite)) throw new Error('角色资源包含非法数字');
    if (p.maxHp <= 0 || p.maxMp < 0 || p.hp < 0 || p.hp > p.maxHp || p.mp < 0 || p.mp > p.maxMp) throw new Error('角色资源越界');
    if (p.shield != null && (!Number.isFinite(p.shield) || p.shield < 0)) throw new Error('角色护盾非法');
    if ([p.atk, p.def].some(n => n != null && (!Number.isFinite(n) || n < 0))) throw new Error('角色攻防非法');
  }
  for (const v of Object.values(state.resources || {})) if (!Number.isFinite(Number(v))) throw new Error('资源含非法数字');
  if (state.combat?.active && state.combat.phase === 'fighting') {
    const units = state.combat.units;
    if (!Array.isArray(units) || !units.length) throw new Error('战斗单位列表损坏');
    unique(units, '战斗单位');
    for (const u of units) {
      if (![u.hp,u.maxHp,u.av,u.atk,u.def,u.spd].every(Number.isFinite) || u.maxHp <= 0 || u.hp < 0 || u.hp > u.maxHp || u.av < 0 || u.spd <= 0 || u.atk < 0 || u.def < 0) throw new Error(`战斗单位数值非法：${u.name}`);
      for (const n of [u.shield, u.toughness, u.maxToughness]) if (n != null && (!Number.isFinite(n) || n < 0)) throw new Error(`战斗单位护盾/韧性非法：${u.name}`);
      if (u.toughness > u.maxToughness) throw new Error('韧性超过上限');
      if (u.isPlayer) {
        const p = state.players.find(p => p.id === u.id);
        if (!p || p.hp !== u.hp || p.maxHp !== u.maxHp || (p.shield || 0) !== (u.shield || 0)) throw new Error(`角色与战斗状态不同步：${u.name}`);
      }
    }
  }
}
