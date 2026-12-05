import { BALANCE } from './balance.mjs';
/** Single source of truth: combat entries join storyLog; only presentation events are queued. */
export function emitCombatEvent(state, event = {}) {
  const combat = state.combat;
  if (!combat) return null;
  combat.eventSeq = (Number(combat.eventSeq) || 0) + 1;
  const actor = combat.units?.find(u => u.id === (event.actorId || combat.currentActorId));
  const entry = {
    seq: combat.eventSeq, side: event.side || (actor?.isPlayer ? 'ally' : actor?.isSummon ? 'summon' : actor?.isFate ? 'fate' : 'enemy'),
    actorId: event.actorId || actor?.id || null, targetId: event.targetId || null,
    dmg: event.dmg ?? 0, hpLost: event.hpLost ?? 0, shieldAbsorbed: event.shieldAbsorbed ?? 0,
    heal: event.heal ?? 0, shieldGained: event.shieldGained ?? 0,
    kind: event.kind || 'text', text: String(event.text || ''),
    at: Date.now()
  };
  if (!Array.isArray(combat.turnEvents)) combat.turnEvents = [];
  combat.turnEvents.push(entry);
  if (combat.turnEvents.length > 100) combat.turnEvents.splice(0, combat.turnEvents.length - 100);
  return entry;
}
export function recordCombat(state, text, detail = {}) {
  const line = String(text);
  if (!Array.isArray(state.storyLog)) state.storyLog = [];
  const entry = { id: 'cmb_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8), sender: '战斗系统', type: 'combat', text: line, time: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) };
  state.storyLog.push(entry);
  if (state.storyLog.length > 500) state.storyLog.splice(0, state.storyLog.length - 500);
  emitCombatEvent(state, { kind: 'text', text: line, ...detail });
  return entry.id;
}
/** Per normal action window, no more than two free actions/reactions across units. */
export function consumeFreeChain(state, kind = 'free') {
  const c = state.combat;
  if (!c) return false;
  c.maxChainPerTurn = BALANCE.freeChainLimit;
  if ((c.freeChainUsed || 0) >= c.maxChainPerTurn) return false;
  c.freeChainUsed = (c.freeChainUsed || 0) + 1;
  return true;
}
