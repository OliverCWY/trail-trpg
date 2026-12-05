import { normalizeAura } from './balance.mjs';
import { getRuleset } from './rulesets.mjs';
/** Small, idempotent v9.1 data compatibility shim (not a general plugin version migrator). */
export function migrateCampaignState(raw) {
  const state = structuredClone(raw);
  if (!state || !Array.isArray(state.players)) throw new Error('战役存档格式无效');
  const rs = getRuleset(state.rulesetId);
  state.mods ||= [];
  state.ruleModules ||= { elements: rs.id, reaction: rs.hasToughness ? 'none' : 'genshin_reaction', toughness: rs.hasToughness ? 'hsr_break' : 'none', turnMode: 'av' };
  state.quests ||= []; state.clocks ||= []; state.sceneSerial ??= 0;
  state.archivedCampaigns ||= [];
  state.storyLog ||= [];
  state.combat ||= { active: false, phase: 'idle', units: [] };
  state.combat.turnEvents ||= [];
  state.combat.eventSeq ||= 0;
  state.combat.auditLog ||= [];
  state.combat.freeChainUsed ||= 0;
  state.combat.maxChainPerTurn = 2;
  state.combat.units ||= [];
  for (const u of state.combat.units) {
    u.aura = normalizeAura(u.aura);
    if (u.isPlayer) {
      const p = state.players.find(p => p.id === u.id);
      if (p) { u.hp = p.hp; u.maxHp = p.maxHp; u.shield = Number(p.shield) || 0; u.buffs = p.buffs ||= []; u.pos = p.pos || u.pos; }
    }
  }
  const legacy = [];
  if (Array.isArray(state.combat.log)) legacy.push(...state.combat.log);
  for (const entry of state.battleHistory || []) {
    if (Array.isArray(entry.log)) legacy.push(...entry.log);
    delete entry.log;
  }
  if (legacy.length) {
    const existing = new Set(state.storyLog.map(m => m.text));
    for (const text of legacy.slice(-300)) {
      const line = typeof text === 'string' ? text : text?.text;
      if (!line || existing.has(line)) continue;
      existing.add(line);
      state.storyLog.push({ id: 'legacy_cmb_' + state.storyLog.length, sender: '历史战斗', type: 'combat', text: line, time: '旧存档' });
    }
    state.storyLog = state.storyLog.slice(-500);
  }
  delete state.combat.log;
  return state;
}
