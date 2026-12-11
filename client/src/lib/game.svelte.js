import { currentCombatActor } from '@engine/balance.mjs';
import { WORLD_PRESETS, STAT_NAMES, createDefaultCampaign } from '@engine/presets.mjs';
import { RULESETS, RULE_MODS, getRuleset, getCombatRules } from '@engine/rulesets.mjs';
import {
  playerSlots,
  getEncumbrance,
  getEffectiveStatMod,
  getEffectiveAtk,
  getEffectiveDef,
  getEffectiveSpeed,
  getEffectiveMpCost,
  calcTravelHours,
  calcMeleeBypassChance,
  formatGameClock
} from '@engine/rules.mjs';

export {
  formatGameClock,
  WORLD_PRESETS,
  RULESETS,
  RULE_MODS,
  STAT_NAMES,
  getRuleset,
  getCombatRules,
  playerSlots,
  getEncumbrance,
  getEffectiveStatMod,
  getEffectiveAtk,
  getEffectiveDef,
  getEffectiveSpeed,
  getEffectiveMpCost,
  calcTravelHours,
  calcMeleeBypassChance
};

const TOKEN_KEY = 'trail_v9_session_token'; // Preserve existing clients' login cookies
const NICK_KEY = 'trail_v9_nickname';

export const app = $state({
  sessionToken: localStorage.getItem(TOKEN_KEY) || '',
  sessionId: '',
  nickname: localStorage.getItem(NICK_KEY) || '',
  joinStatus: 'checking',
  isHost: false,
  spoilerFreeMode: false,
  hostDmMode: false,
  assignedPlayerId: '',
  sseConnected: false,
  presenceMap: {},
  roomMembers: { approved: [], pending: [] },
  dmBusy: false,
  dmBusyBy: '',
  updateInfo: null,
  isLocalBusy: false,
  pendingActions: 0,
  activePlayerId: 'gs1',
  toastMsg: '',
  combatEventCursor: 0,
  combatObservedBattleId: '',
  state: createDefaultCampaign('teyvat_mondstadt'),
  characterLibrary: [],
  customWorlds: Object.values(WORLD_PRESETS),
  localBgmFiles: [],
  localBgmTracks: [],
  hostAiStatus: { configured: false, apiUrl: '', apiKeyMasked: '', model: 'deepseek-chat', maxTokens: 4096, isHost: false }
});

let eventSource = null;
let waiterSource = null;
let toastTimer = null;

export function showToast(msg, duration = 2600) {
  app.toastMsg = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { app.toastMsg = ''; }, duration);
}

export function apiHeaders(extra = {}) {
  return { 'Content-Type': 'application/json', 'X-Session-Token': app.sessionToken, ...extra };
}

function replaceState(next) {
  if (!next || typeof next !== 'object') return;
  if (!Array.isArray(next.mods)) next.mods = [];
  app.state = next;
  if (!app.state.players.some(p => p.id === app.activePlayerId) && app.state.players.length) {
    app.activePlayerId = app.state.players[0].id;
  }
}

export function getCurrentCombatActor() { return currentCombatActor(app.state); }

export async function checkJoinStatus() {
  try {
    const r = await fetch('/api/join/status', { headers: apiHeaders() });
    const d = await r.json();
    app.joinStatus = d.status || 'unknown';
    app.isHost = Boolean(d.isHost);
    if (d.token) { app.sessionToken = d.token; localStorage.setItem(TOKEN_KEY, d.token); }
    if (d.sessionId) app.sessionId = d.sessionId;
    if (d.assignedPlayerId) { app.assignedPlayerId = d.assignedPlayerId; app.activePlayerId = d.assignedPlayerId; }
    if (d.status === 'host' || d.status === 'member') await bootstrapRoom();
  } catch (e) {
    app.joinStatus = 'unknown';
    showToast(`无法连接服务端：${e.message}`);
  }
}

export async function claimAdmin(adminKey, nickname = '') {
  const r = await fetch('/api/admin/claim', {
    method: 'POST',
    headers: apiHeaders(),
    body: JSON.stringify({ adminKey, nickname: nickname || app.nickname || '管理员' })
  });
  const d = await r.json();
  if (!r.ok || !d.ok) { showToast(d.error || '密钥错误'); return false; }
  if (d.token) { app.sessionToken = d.token; localStorage.setItem(TOKEN_KEY, d.token); }
  if (d.sessionId) app.sessionId = d.sessionId;
  app.isHost = true;
  app.joinStatus = 'host';
  await bootstrapRoom();
  showToast('👑 已成功认领管理员权限！');
  return true;
}

export async function requestJoin(nickname) {
  const nick = String(nickname || '').trim() || '冒险者';
  app.nickname = nick;
  localStorage.setItem(NICK_KEY, nick);
  const r = await fetch('/api/join/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nickname: nick }) });
  const d = await r.json();
  app.joinStatus = d.status || 'pending';
  if (d.reqId) listenWaitingRoom(d.reqId);
}

function listenWaitingRoom(reqId) {
  if (waiterSource) { waiterSource.close(); waiterSource = null; }
  waiterSource = new EventSource(`/api/join/events?reqId=${encodeURIComponent(reqId)}`);
  waiterSource.addEventListener('join_status', async (ev) => {
    try {
      const d = JSON.parse(ev.data);
      if (d.status === 'approved' && d.token) {
        app.sessionToken = d.token; app.sessionId = d.sessionId || '';
        localStorage.setItem(TOKEN_KEY, d.token);
        app.joinStatus = 'member';
        waiterSource.close(); waiterSource = null;
        await bootstrapRoom();
      } else app.joinStatus = d.status || 'rejected';
    } catch {}
  });
}



export async function removeMember(sessionId) {
  const r = await fetch('/api/members/remove', { method: 'POST', headers: apiHeaders(), body: JSON.stringify({ sessionId }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return showToast(d.error || '移除成员失败');
  if (d.members) app.roomMembers = d.members;
  showToast('已移除成员');
}

export async function setMemberRole(sessionId, role) {
  const r = await fetch('/api/members/role', { method: 'POST', headers: apiHeaders(), body: JSON.stringify({ sessionId, role }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return showToast(d.error || '修改权限失败');
  if (d.members) app.roomMembers = d.members;
  showToast(role === 'host' ? '👑 已设为管理员' : '已降为普通成员');
}

export async function assignMemberPlayer(sessionId, playerId) {
  const r = await fetch('/api/members/assign', { method: 'POST', headers: apiHeaders(), body: JSON.stringify({ sessionId, playerId }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return showToast(d.error || '分配角色失败');
  if (d.members) app.roomMembers = d.members;
  showToast('✅ 已更新成员角色分配');
}

export async function decideJoin(reqId, approve) {
  const r = await fetch('/api/join/decide', { method: 'POST', headers: apiHeaders(), body: JSON.stringify({ reqId, approve }) });
  const d = await r.json();
  if (!r.ok) return showToast(d.error || '审批失败');
  app.roomMembers = d.members || app.roomMembers;
  showToast(approve ? '已批准加入！' : '已拒绝申请');
}

export async function bootstrapRoom() {
  const [stRes, libRes, wRes, aiRes, bgmRes] = await Promise.all([
    fetch('/api/state', { headers: apiHeaders() }),
    fetch('/api/library', { headers: apiHeaders() }),
    fetch('/api/worlds', { headers: apiHeaders() }),
    fetch('/api/ai/config', { headers: apiHeaders() }),
    fetch('/api/bgm/list', { headers: apiHeaders() })
  ]);
  if (stRes.ok) {
    const d = await stRes.json();
    replaceState(d.state);
    app.presenceMap = d.presence || {};
    app.roomMembers = d.members || { approved: [], pending: [] };
    app.isHost = Boolean(d.isHost);
    app.sessionId = d.sessionId || app.sessionId;
    if (d.assignedPlayerId) { app.assignedPlayerId = d.assignedPlayerId; app.activePlayerId = d.assignedPlayerId; }
    app.dmBusy = Boolean(d.dmBusy);
    app.dmBusyBy = d.dmBusyBy || '';
  }
  if (libRes.ok) app.characterLibrary = (await libRes.json()).library || [];
  if (wRes.ok) { const d = await wRes.json(); if (Array.isArray(d.worlds) && d.worlds.length) app.customWorlds = d.worlds; }
  if (aiRes.ok) app.hostAiStatus = await aiRes.json();
  if (bgmRes.ok) { const bgm = await bgmRes.json(); app.localBgmFiles = bgm.files || []; app.localBgmTracks = bgm.tracks || []; }
  await notifyPresence();
  await connectSSE();
}

let reconnectTimer = null;
export async function connectSSE() {
  if (eventSource) { eventSource.close(); eventSource = null; }
  if (!app.sessionToken) return;
  const r = await fetch('/api/events/ticket', { method: 'POST', headers: apiHeaders(), body: '{}' });
  if (!r.ok) { app.sseConnected = false; return; }
  const { ticket } = await r.json();
  const source = new EventSource(`/api/events?ticket=${encodeURIComponent(ticket)}`);
  eventSource = source;
  source.onopen = () => { app.sseConnected = true; };
  source.onerror = () => {
    if (source !== eventSource) return;
    app.sseConnected = false;
    source.close(); eventSource = null;
    clearTimeout(reconnectTimer); reconnectTimer = setTimeout(() => connectSSE().catch(() => {}), 1700);
  };
  source.addEventListener('state', (ev) => {
    try { const d = JSON.parse(ev.data); if (d.originSessionId === app.sessionId && app.isLocalBusy) return; replaceState(d.state); } catch {}
  });
  source.addEventListener('presence', (ev) => {
    try { const d = JSON.parse(ev.data); app.presenceMap = d.presence || {}; app.dmBusy = Boolean(d.dmBusy); app.dmBusyBy = d.dmBusyBy || ''; } catch {}
  });
  async function syncRoleChange(nextIsHost) {
    if (Boolean(nextIsHost) === Boolean(app.isHost)) return;
    app.isHost = Boolean(nextIsHost);
    app.joinStatus = app.isHost ? 'host' : 'member';
    showToast(app.isHost ? '👑 权限已同步：你现在是房间管理员！' : 'ℹ️ 权限已同步：你已调整为普通成员');
    if (app.isHost) {
      try {
        const [aiRes, stRes] = await Promise.all([
          fetch('/api/ai/config', { headers: apiHeaders() }),
          fetch('/api/state', { headers: apiHeaders() })
        ]);
        if (aiRes.ok) app.hostAiStatus = await aiRes.json();
        if (stRes.ok) { const d = await stRes.json(); if (d.state) replaceState(d.state); }
      } catch {}
    }
  }
  source.addEventListener('role_changed', (ev) => {
    try {
      const d = JSON.parse(ev.data);
      if (!d.sessionId || d.sessionId === app.sessionId) syncRoleChange(Boolean(d.isHost || d.role === 'host'));
    } catch {}
  });
  source.addEventListener('members', (ev) => {
    try {
      const m = JSON.parse(ev.data);
      app.roomMembers = m;
      const me = (m?.approved || []).find(x => x.id === app.sessionId);
      if (me) syncRoleChange(me.role === 'host');
    } catch {}
  });
  source.addEventListener('busy', (ev) => { try { const d = JSON.parse(ev.data); app.dmBusy = Boolean(d.dmBusy ?? d.busy); app.dmBusyBy = d.dmBusyBy || d.by || ''; } catch {} });
  source.addEventListener('update_available', (ev) => { try { app.updateInfo = JSON.parse(ev.data); } catch {} });
  source.addEventListener('dm_stream', (ev) => {
    try {
      const d = JSON.parse(ev.data);
      if (d.done) {
        app.state.storyLog = (app.state.storyLog || []).filter(x => !String(x.id || '').startsWith('stream_'));
        return;
      }
      const displayTxt = d.text || (d.thinking ? '💭 *AI DM 正在深度思考…*' : '');
      if (!displayTxt) return;
      const sid = d.id || 'stream_live';
      const existing = (app.state.storyLog || []).find(x => x.id === sid);
      if (existing) existing.text = displayTxt;
      else app.state.storyLog = [...(app.state.storyLog || []), { id: sid, sender: d.sender || 'AI DM', type: 'dm', text: displayTxt, time: '流式' }];
    } catch {}
  });
  source.addEventListener('library', (ev) => { try { app.characterLibrary = JSON.parse(ev.data).library || []; } catch {} });
  source.addEventListener('worlds', (ev) => { try { app.customWorlds = JSON.parse(ev.data).worlds || []; } catch {} });
}
export async function notifyPresence() {
  if (!app.sessionToken) return;
  try {
    const r = await fetch('/api/presence', { method: 'POST', headers: apiHeaders(), body: JSON.stringify({ playerId: app.activePlayerId }) });
    if (!r.ok) return;
    const d = await r.json();
    if (!app.isHost && d.playerId) {
      app.assignedPlayerId = d.playerId; app.activePlayerId = d.playerId;
      const fresh = await fetch('/api/state', { headers: apiHeaders() });
      if (fresh.ok) replaceState((await fresh.json()).state);
    }
  } catch {}
}
export function setActivePlayer(pid) {
  if (!app.isHost && app.assignedPlayerId && pid !== app.assignedPlayerId) return showToast('成员身份由服务端绑定，切换角色需要管理员分配');
  app.activePlayerId = pid;
  notifyPresence();
}

export async function dispatchAction(type, payload = {}, { autoDm = true } = {}) {
  try {
    const r = await fetch('/api/action', { method: 'POST', headers: apiHeaders(), body: JSON.stringify({ type, payload, ...(['combat_action','use_item','second_wind'].includes(type) ? { expectedVersion: app.state.version } : {}) }) });
    const d = await r.json();
    if (!r.ok || !d.ok) { showToast(d.error || '操作失败'); return null; }
    replaceState(d.state);
    if (autoDm && d.triggerDmPrompt && app.isHost) await callAiDm(d.triggerDmPrompt);
    return d;
  } catch (e) { showToast(`网络错误：${e.message}`); return null; }
}

export async function callAiDm(userPrompt, { requireStatePatch = false, forceTools = false } = {}) {
  if (!app.isHost) { showToast('仅房主可调用 AI DM 及落账'); return false; }
  const r = await fetch('/api/dm/run', {
    method: 'POST',
    headers: apiHeaders(),
    body: JSON.stringify({ prompt: userPrompt, requireStatePatch, forceTools })
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { showToast(d.error || 'DM 启动失败'); return false; }
  return true;
}

export async function generateAdventureChronicle() {
  if (!app.isHost) return showToast('仅管理员可生成冒险手记');
  const r = await fetch('/api/dm/chronicle', { method: 'POST', headers: apiHeaders(), body: JSON.stringify({}) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return showToast(d.error || '生成失败');
  return true;
}

export async function compactHistory() {
  if (!app.isHost) return showToast('仅管理员可压缩 AI DM 记忆');
  const r = await fetch('/api/dm/compact', { method: 'POST', headers: apiHeaders(), body: JSON.stringify({}) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return showToast(d.error || '记忆压缩失败');
  showToast('已启动服务端记忆压缩…');
  return true;
}

export async function previewWorld(worldId, keepPlayers = true) {
  const r = await fetch('/api/world/preview', { method: 'POST', headers: apiHeaders(), body: JSON.stringify({ worldId, keepPlayers }) });
  const d = await r.json();
  if (!r.ok) { showToast(d.error || '预览失败'); return null; }
  return d.preview;
}
export async function applyWorldOnServer(w, keepPlayers = true) {
  const r = await fetch('/api/world/apply', { method: 'POST', headers: apiHeaders(), body: JSON.stringify({ worldId: w.id, keepPlayers, expectedVersion: app.state.version }) });
  const d = await r.json();
  if (!r.ok) { showToast(d.error || '切换失败'); return false; }
  replaceState(d.state); notifyPresence(); showToast(`已切换世界观：${w.title}，快照 ${d.snapshotId}`);
  return true;
}
export async function listSnapshots() {
  const r = await fetch('/api/world/snapshots', { headers: apiHeaders() });
  return r.ok ? (await r.json()).snapshots || [] : [];
}
export async function rollbackSnapshot(snapshotId) {
  const r = await fetch('/api/world/rollback', { method: 'POST', headers: apiHeaders(), body: JSON.stringify({ snapshotId }) });
  const d = await r.json();
  if (!r.ok) { showToast(d.error || '回滚失败'); return false; }
  replaceState(d.state); showToast('战役已从快照恢复'); return true;
}
export async function settleCombatWithDm() {
  if (!app.isHost) return showToast('仅管理员可结算战斗');
  if (!app.state.combat?.active || app.state.combat.phase === 'fighting' || app.state.combat.dmSettled) return;
  if (app.state.aiMeta.mode === 'demo' || !app.hostAiStatus.configured) {
    await dispatchAction('combat_settle_demo', {}, { autoDm: false });
    return;
  }
  const r = await fetch('/api/dm/settle', { method: 'POST', headers: apiHeaders(), body: JSON.stringify({}) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) showToast(d.error || '战后结算启动失败');
}
export async function saveCustomWorlds(list) {
  const r = await fetch('/api/worlds', { method: 'POST', headers: apiHeaders(), body: JSON.stringify({ worlds: list }) });
  const d = await r.json();
  if (r.ok && d.worlds) app.customWorlds = d.worlds;
}
export async function saveLibrary(list) {
  app.characterLibrary = list;
  await fetch('/api/library', { method: 'POST', headers: apiHeaders(), body: JSON.stringify({ library: list }) });
}
export async function savePlayerToLibrary(player) {
  const copy = JSON.parse(JSON.stringify(player)); copy.id = 'lib_' + Date.now().toString(36);
  await saveLibrary([copy, ...app.characterLibrary]); showToast(`已保存【${player.name}】到角色库`);
}
export async function saveHostAiConfig(cfg) {
  const r = await fetch('/api/ai/config', { method: 'POST', headers: apiHeaders(), body: JSON.stringify(cfg) });
  const d = await r.json();
  if (r.ok) app.hostAiStatus = { ...app.hostAiStatus, ...d };
  return d;
}
export async function testHostAiConfig() {
  return await (await fetch('/api/ai/test', { method: 'POST', headers: apiHeaders(), body: JSON.stringify({}) })).json();
}
