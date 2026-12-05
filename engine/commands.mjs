import { validateCampaignState } from './state-validation.mjs';
export { validateCampaignState } from './state-validation.mjs';
import { applyServerAction } from './actions.mjs';
/** Pure from caller perspective: any exception discards the working snapshot. */
export function executeCommand(state, action, ctx = {}) {
  if (!action || typeof action.type !== 'string') throw new Error('无效指令');
  if (ctx.authorize) ctx.authorize(action, ctx);
  const nextState = structuredClone(state);
  const result = applyServerAction(nextState, action) || {};
  validateCampaignState(nextState);
  return { nextState, result };
}
