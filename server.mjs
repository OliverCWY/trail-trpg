#!/usr/bin/env node
/**
 * 星穹旅途 v10 · 服务端权威引擎（Node.js 18+ / Bun 1.x 单端口全栈）
 * 新增：CLI 打印多端 ADMIN_KEY 管理员提权接口（POST /api/admin/claim），任意设备可安全认领管理员
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runServerDmTurn, streamLlmOnceServer } from './engine/dm-runner.mjs';
import { buildTimelineEntries, appendTimeline, classifyActionSource, computeAtomicDiff, deepEqual, formatDiffValue } from './engine/state-yaml.mjs';
import { WORLD_PRESETS, createDefaultCampaign } from './engine/presets.mjs';
import { getRuleset } from './engine/rulesets.mjs';
import { applyStatePatches, sanitizeStateForPlayer } from './engine/rules.mjs';
import { rollCheck } from './engine/actions.mjs';
import { currentCombatActor } from './engine/balance.mjs';
import { executeCommand, validateCampaignState } from './engine/commands.mjs';
import { previewWorldTransition, transitionWorld } from './engine/worlds.mjs';
import { recordCombat } from './engine/events.mjs';
import { migrateCampaignState, migrateDataDir } from './engine/migrate.mjs';
import { checkGithubUpdate, downloadFileTo, applyZipUpdate, DEFAULT_UPDATE_REPO } from './engine/updater.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CURRENT_VERSION = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version || '13.6.0'; } catch { return '13.6.0'; } })();
let latestUpdateInfo = { ok: true, repo: DEFAULT_UPDATE_REPO, currentVersion: CURRENT_VERSION, latestVersion: CURRENT_VERSION, hasUpdate: false, checkedAt: 0 };
const PORT = Number(process.env.PORT || 8080);

const DIST_DIR = path.join(__dirname, 'client', 'dist');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const BGM_DIR = path.join(DATA_DIR, 'bgm');
const SAVE_PATH = path.join(DATA_DIR, 'campaign.json');
const AI_CFG_PATH = path.join(DATA_DIR, 'ai_config.json');
const LIB_PATH = path.join(DATA_DIR, 'character_library.json');
const WORLDS_PATH = path.join(DATA_DIR, 'custom_worlds.json');
const MEMBERS_PATH = path.join(DATA_DIR, 'room_members.json');
const SNAP_DIR = path.join(DATA_DIR, 'snapshots');
fs.mkdirSync(SNAP_DIR, { recursive: true });

fs.mkdirSync(BGM_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4'
};

function readJson(p, fb) { try { if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf-8')); } catch {} return fb; }
function writeJson(p, d) { fs.writeFileSync(`${p}.tmp`, JSON.stringify(d, null, 2), 'utf-8'); fs.renameSync(`${p}.tmp`, p); }

const startupMig = migrateDataDir(DATA_DIR);
if (startupMig.migratedFiles.length) {
  console.log(`📦 检测到旧版存档，已自动迁移至 v${CURRENT_VERSION}：${startupMig.migratedFiles.join('、')}`);
}
let roomState = migrateCampaignState(readJson(SAVE_PATH, createDefaultCampaign('teyvat_mondstadt')));
if (!Array.isArray(roomState.mods)) roomState.mods = [];
let roomVersion = Number(roomState.version) || 1;
let hostAiConfig = readJson(AI_CFG_PATH, { apiUrl: '', apiKey: '', model: 'deepseek-chat', maxTokens: 4096, reasoningEffort: '' });
let characterLibrary = readJson(LIB_PATH, []);

function loadWorldsMerged() {
  const saved = readJson(WORLDS_PATH, []);
  const customOnly = Array.isArray(saved) ? saved.filter(w => w && !w.builtin && !WORLD_PRESETS[w.id]) : [];
  return [...Object.values(WORLD_PRESETS), ...customOnly];
}
let customWorlds = loadWorldsMerged();

// Members & Multi-device Admin Key
let members = readJson(MEMBERS_PATH, { adminKey: '', sessions: {}, pending: {} });
if (!members.sessions) members.sessions = {};
if (!members.pending) members.pending = {};
// Legacy 8-hex-digit credentials are rotated on first launch; 128-bit minimum.
const storedKey = String(members.adminKey || '');
const envKey = String(process.env.ADMIN_KEY || '').trim();
if (envKey && Buffer.byteLength(envKey, 'utf8') < 16) throw new Error('ADMIN_KEY 必须至少 16 字节');
const ADMIN_KEY = (envKey || (storedKey.length >= 32 ? storedKey : crypto.randomBytes(16).toString('hex'))).toUpperCase();
const failedLogins = new Map();
const streamTickets = new Map();
const aiRate = new Map();
const joinRate = new Map();
function rateLimit(map, key, limit, windowMs) {
  const now = Date.now(); const prev = map.get(key) || [];
  const keep = prev.filter(t => now - t < windowMs);
  if (keep.length >= limit) { map.set(key, keep); return false; }
  keep.push(now); map.set(key, keep); return true;
}
function adminKeyEquals(value) {
  const a = Buffer.from(String(value).trim().toUpperCase()); const b = Buffer.from(ADMIN_KEY);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function getAssignedPlayer(sess) { return sess?.playerId && roomState.players.some(p => p.id === sess.playerId) ? sess.playerId : ''; }
function claimPlayer(sess, pid) {
  if (isAdminSession(sess)) return pid;
  if (getAssignedPlayer(sess)) return sess.playerId;
  const requested = roomState.players.find(p => p.id === pid);
  const owners = new Set(Object.values(members.sessions).filter(s => s.role === 'member').map(s => s.playerId).filter(Boolean));
  const player = requested && !owners.has(requested.id) ? requested : roomState.players.find(p => !owners.has(p.id));
  if (!player) throw new Error('当前无空闲角色，请管理员分配');
  sess.playerId = player.id;
  writeJson(MEMBERS_PATH, members);
  return player.id;
}
function authorizeAction(action, { session, host }) {
  if (host) return;
  const type = action?.type;
  const permitted = new Set(['stage_action', 'withdraw_stage', 'quick_roll', 'combat_action', 'cast_skill_out_of_combat', 'combat_select_enemy', 'use_item', 'pickup_loot', 'toggle_equip', 'add_item', 'update_item', 'remove_item', 'second_wind', 'quantum_flashback', 'remove_private_clue', ...(roomState.allowFreeEdit ? ['edit_player', 'save_skill', 'delete_skill'] : [])]);
  if (!permitted.has(type)) throw new Error('FORBIDDEN: 仅管理员可执行此操作');
  const pid = getAssignedPlayer(session);
  if (!pid) throw new Error('FORBIDDEN: 尚未认领角色');
  if (type !== 'combat_select_enemy' && action.payload?.playerId !== pid) throw new Error('FORBIDDEN: 只能操作自己认领的角色');
  if (type === 'combat_select_enemy') {
    const actor = currentCombatActor(roomState);
    if (!actor || actor.id !== pid) throw new Error('FORBIDDEN: 只允许当前角色选敌人');
  }
}
function syncManualAudit(prevState, nextState, session) {
  const rawDiffs = computeAtomicDiff(prevState, nextState);
  if (!rawDiffs.length) return;
  const playerIdsWithDiff = new Set(rawDiffs.filter(d => d.path.startsWith('players.')).map(d => d.path.split('.')[1]));
  const diffs = rawDiffs.filter(d => {
    if (d.path.startsWith('combat.units.')) {
      const uid = d.path.split('.')[2];
      if (playerIdsWithDiff.has(uid)) return false;
    }
    return true;
  });
  if (!diffs.length) return;

  const who = session?.nickname || '管理员';
  const inCombat = Boolean(nextState.combat?.active && nextState.combat.phase === 'fighting');
  if (!inCombat && !nextState.dmSnapshotSent) return;

  nextState._pendingAudit ||= {};
  for (const d of diffs) {
    const existing = nextState._pendingAudit[d.path];
    if (existing && deepEqual(existing.baseline, d.after)) {
      delete nextState._pendingAudit[d.path];
      if (existing.storyId) nextState.storyLog = (nextState.storyLog || []).filter(m => m.id !== existing.storyId);
      if (existing.auditId && nextState.combat?.auditLog) {
        nextState.combat.auditLog = nextState.combat.auditLog.filter(a => a.id !== existing.auditId);
      }
      if (existing.combatSeq && nextState.combat?.turnEvents) {
        nextState.combat.turnEvents = nextState.combat.turnEvents.filter(e => e.seq !== existing.combatSeq);
      }
      continue;
    }
    const baseline = existing ? existing.baseline : d.before;
    const changeText = `${d.path}: ${formatDiffValue(baseline)} → ${formatDiffValue(d.after)}`;
    if (existing) {
      existing.current = d.after;
      existing.by = who;
      if (existing.storyId) {
        const msg = (nextState.storyLog || []).find(m => m.id === existing.storyId);
        if (msg) {
          msg.text = inCombat
            ? `🕵️【战中数值改动】${who}：${changeText}。战后请 DM 审核并可适度吐槽。`
            : `🕵️【明目张胆改档】${who}：${changeText}（DM 可顺势接梗吐槽）`;
        }
      }
      if (existing.auditId && nextState.combat?.auditLog) {
        const a = nextState.combat.auditLog.find(x => x.id === existing.auditId);
        if (a) { a.change = changeText; a.by = who; a.at = Date.now(); }
      }
      if (existing.combatSeq && nextState.combat?.turnEvents) {
        const ev = nextState.combat.turnEvents.find(x => x.seq === existing.combatSeq);
        if (ev) ev.text = `🕵️【战中数值改动】${who}：${changeText}。战后请 DM 审核并可适度吐槽。`;
      }
      continue;
    }

    if (inCombat) {
      const auditId = 'audit_' + Date.now() + '_' + crypto.randomBytes(2).toString('hex');
      (nextState.combat.auditLog ||= []).push({ id: auditId, by: who, at: Date.now(), path: d.path, change: changeText });
      recordCombat(nextState, `🕵️【战中数值改动】${who}：${changeText}。战后请 DM 审核并可适度吐槽。`);
      const lastStory = nextState.storyLog.at(-1);
      if (lastStory) lastStory.isManualAudit = true;
      const lastEv = nextState.combat.turnEvents?.at(-1);
      nextState._pendingAudit[d.path] = {
        baseline: d.before, current: d.after, by: who,
        storyId: lastStory?.id || '', auditId, combatSeq: lastEv?.seq || 0
      };
    } else {
      const id = 'm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      const now = new Date();
      const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      nextState.storyLog.push({ id, sender: '手动改动', type: 'system', isManualAudit: true, text: `🕵️【明目张胆改档】${who}：${changeText}（DM 可顺势接梗吐槽）`, time });
      nextState._pendingAudit[d.path] = {
        baseline: d.before, current: d.after, by: who,
        storyId: id, auditId: '', combatSeq: 0
      };
    }
  }
}
function commitSnapshot() {
  const id = 'snapshot_' + new Date().toISOString().replace(/[^0-9T]/g, '') + '_' + crypto.randomBytes(3).toString('hex');
  writeJson(path.join(SNAP_DIR, `${id}.json`), roomState);
  return id;
}
function applyCommittedState(next, originSessionId = '', meta = {}) {
  validateCampaignState(next);
  // Record chronological unified-timeline entries ONLY after story has started (dmSnapshotSent === true).
  // Pre-game initial edits are folded cleanly into the initial YAML snapshot without diff noise.
  const shouldTrackTimeline = !['dm_tool', 'world_transition', 'world_rollback'].includes(meta.source) && next?.dmSnapshotSent !== false && (roomState?.dmSnapshotSent === true || Boolean(roomState?.combat?.active) || Boolean(next?.combat?.active));
  if (shouldTrackTimeline) {
    const newEntries = buildTimelineEntries(roomState, next, meta);
    if (newEntries.length) {
      next.pendingTimeline = appendTimeline(
        next.pendingTimeline ?? roomState.pendingTimeline,
        newEntries
      );
    }
  }
  next.version = roomVersion + 1;
  writeJson(SAVE_PATH, next); // If disk write fails, roomState is untouched.
  roomState = next;
  roomVersion = next.version;
  broadcastState(originSessionId);
}

if (members.adminKey !== ADMIN_KEY) { members.adminKey = ADMIN_KEY; writeJson(MEMBERS_PATH, members); }

const dmLock = { busy: false, ownerToken: '', by: '', expiresAt: 0 };
function checkLockExpiry() { if (dmLock.busy && Date.now() > dmLock.expiresAt) { dmLock.busy = false; dmLock.ownerToken = ''; dmLock.by = ''; dmLock.expiresAt = 0; } }

const sseClients = new Map();     // token -> { res, playerId, isHost }
const waitingClients = new Map(); // reqId -> res

function isLocalReq(req) { const ip = req.socket?.remoteAddress || ''; return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1'; }
function getClientIp(req) { return (req.socket?.remoteAddress || '').replace(/^::ffff:/, '') || 'unknown'; }
function newToken() { return crypto.randomBytes(24).toString('hex'); }
function getSession(token) { return token ? (members.sessions[token] || null) : null; }
function isAdminSession(sess) { return Boolean(sess && sess.role === 'host'); }

function getMemberSummary(forHost = false) {
  return {
    approved: Object.entries(members.sessions).map(([tok, s]) => ({
      id: s.id, nickname: s.nickname, role: s.role, playerId: s.playerId || '', online: sseClients.has(tok)
    })),
    // Admission request IDs are bearer secrets: only administrators may receive them.
    pending: forHost ? Object.values(members.pending) : []
  };
}
function broadcastMembers() {
  for (const [tok, info] of sseClients.entries()) {
    if (info.res.destroyed || info.res.writableEnded) { sseClients.delete(tok); continue; }
    try { info.res.write(`event: members\ndata: ${JSON.stringify(getMemberSummary(isAdminSession(getSession(tok))))}\n\n`); }
    catch { sseClients.delete(tok); }
  }
}
function getPresenceMap() {
  const map = {};
  for (const [tok, info] of sseClients.entries()) {
    if (!info.playerId) continue;
    const s = getSession(tok);
    if (!map[info.playerId]) map[info.playerId] = [];
    map[info.playerId].push(s?.id || 'user');
  }
  return map;
}
function broadcastState(originSessionId = '') {
  for (const [tok, info] of sseClients.entries()) {
    const sess = getSession(tok); info.playerId = info.isHost ? info.playerId : getAssignedPlayer(sess);
    if (info.res.destroyed || info.res.writableEnded) { sseClients.delete(tok); continue; }
    const view = sanitizeStateForPlayer(roomState, info.isHost, info.playerId);
    try { info.res.write(`event: state\ndata: ${JSON.stringify({ version: roomVersion, originSessionId, state: view })}\n\n`); } catch { sseClients.delete(tok); }
  }
}
function broadcast(eventName, payload) {
  const msg = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const [tok, info] of sseClients.entries()) {
    const sess = getSession(tok); info.playerId = info.isHost ? info.playerId : getAssignedPlayer(sess);
    if (info.res.destroyed || info.res.writableEnded) { sseClients.delete(tok); continue; }
    try { info.res.write(msg); } catch { sseClients.delete(tok); }
  }
}
/** Library and preset change events must use the same visibility rules as the GET endpoints. */
function publicLibrary(forHost) {
  return forHost ? characterLibrary : characterLibrary.map(({ privateClues, ...player }) => ({ ...player, privateClues: [] }));
}
function publicWorlds(forHost) {
  if (forHost) return customWorlds;
  return customWorlds.map(({ worldBible, scratchpad, chronicle, timedEvents, ...world }) => ({
    ...world,
    nodes: (world.nodes || []).map(({ secret, notes, terrainChanges, ...node }) => node),
    defaultPlayers: (world.defaultPlayers || []).map(({ privateClues, ...player }) => ({ ...player, privateClues: [] })),
    timedEvents: (timedEvents || []).filter(event => event.triggered)
  }));
}
function broadcastScopedCatalog(eventName) {
  for (const [tok, info] of sseClients.entries()) {
    const session = getSession(tok);
    if (!session || info.res.destroyed || info.res.writableEnded) { sseClients.delete(tok); continue; }
    const isHost = isAdminSession(session);
    const payload = eventName === 'worlds' ? { worlds: publicWorlds(isHost) } : { library: publicLibrary(isHost) };
    try { info.res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`); }
    catch { sseClients.delete(tok); }
  }
}
function notifyWaiter(reqId, payload) {
  const res = waitingClients.get(reqId);
  if (!res || res.destroyed || res.writableEnded) { waitingClients.delete(reqId); return; }
  try { res.write(`event: join_status\ndata: ${JSON.stringify(payload)}\n\n`); } catch { waitingClients.delete(reqId); }
}
function getEffectiveCreds() {
  const envBase = (process.env.LLM_BASE_URL || '').replace(/\/+$/, '');
  const envUrl = envBase ? (envBase.endsWith('/chat/completions') ? envBase : `${envBase}/chat/completions`) : '';
  return {
    apiUrl: (hostAiConfig.apiUrl || envUrl || '').trim(),
    apiKey: (hostAiConfig.apiKey || process.env.LLM_API_KEY || '').trim(),
    model: (hostAiConfig.model || process.env.LLM_MODEL || 'deepseek-chat').trim(),
    maxTokens: Number(hostAiConfig.maxTokens || process.env.LLM_MAX_TOKENS || 4096),
    reasoningEffort: String(hostAiConfig.reasoningEffort || '').trim()
  };
}
function maskKey(k) { return !k ? '' : (k.length <= 8 ? '***' : `${k.slice(0, 4)}***${k.slice(-4)}`); }
function sendJson(res, status, obj) { if (res.headersSent) return; const buf = Buffer.from(JSON.stringify(obj), 'utf-8'); res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': buf.length, 'Cache-Control': 'no-store' }); res.end(buf); }
async function readBody(req, limit = 3 * 1024 * 1024) {
  const chunks = []; let total = 0;
  for await (const c of req) { total += c.length; if (total > limit) throw new Error('请求体过大'); chunks.push(c); }
  const s = Buffer.concat(chunks).toString('utf-8');
  return s ? JSON.parse(s) : {};
}
function serveFile(res, baseDir, reqPath, fallbackIndex = false) {
  const safePath = path.normalize(reqPath === '/' ? 'index.html' : decodeURIComponent(reqPath).replace(/^[/\\]+/, ''));
  let filePath = path.resolve(baseDir, safePath);
  if (filePath !== path.resolve(baseDir) && !filePath.startsWith(path.resolve(baseDir) + path.sep)) { res.writeHead(403); res.end('Forbidden'); return; }
  if (fallbackIndex && (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory())) filePath = path.join(baseDir, 'index.html');
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    if (fallbackIndex) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('<h2>请先运行 bun run build（或 npm run build）构建前端！</h2>'); return; }
    res.writeHead(404); res.end('Not Found'); return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=86400' });
  fs.createReadStream(filePath).pipe(res);
}
// No direct in-place writes: route mutations commit through applyCommittedState.

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const p = url.pathname;
  let token = String(req.headers['x-session-token'] || '').trim();

  try {
    if (p.startsWith('/bgm/')) return serveFile(res, BGM_DIR, p.slice(4), false);
    if (!p.startsWith('/api/')) return serveFile(res, DIST_DIR, p, true);

    // Public Join & Multi-Device Admin Login
    if (req.method === 'GET' && p === '/api/join/status') {
      const local = isLocalReq(req);
      const sess = getSession(token);
      if (sess) return sendJson(res, 200, { status: sess.role, isHost: sess.role === 'host', sessionId: sess.id, assignedPlayerId: getAssignedPlayer(sess) });
      const hasAnyHost = Object.values(members.sessions).some(s => s.role === 'host');
      // Localhost is not proof of administrator identity (reverse proxies may appear local).
      // Legacy auto-hosting is an explicit opt-in only; default requires ADMIN_KEY.
      if (!hasAnyHost && local && process.env.TRPG_ALLOW_LOCAL_AUTO_HOST === '1') {
        const tok = newToken(); const sid = 'u_' + crypto.randomBytes(4).toString('hex');
        members.sessions[tok] = { id: sid, nickname: '房主', role: 'host', ip: getClientIp(req), at: Date.now() };
        writeJson(MEMBERS_PATH, members);
        return sendJson(res, 200, { status: 'host', isHost: true, sessionId: sid, token: tok });
      }
      return sendJson(res, 200, { status: 'unknown', isHost: false, isLocal: local });
    }

    if (req.method === 'POST' && p === '/api/admin/claim') {
      const b = await readBody(req);
      const key = String(b.adminKey || '').trim().toUpperCase();
      const ip = getClientIp(req);
      if (!rateLimit(failedLogins, ip, 6, 5 * 60_000)) return sendJson(res, 429, { ok: false, error: '登录过于频繁，请稍后重试' });
      if (!adminKeyEquals(key)) return sendJson(res, 403, { ok: false, error: '管理员密钥（ADMIN_KEY）错误' });
      failedLogins.delete(ip);
      const existing = getSession(token);
      if (existing) {
        existing.role = 'host';
        if (sseClients.has(token)) sseClients.get(token).isHost = true;
        writeJson(MEMBERS_PATH, members);
        broadcastMembers();
        return sendJson(res, 200, { ok: true, status: 'host', isHost: true, sessionId: existing.id, token });
      }
      const tok = newToken(); const sid = 'u_' + crypto.randomBytes(4).toString('hex');
      members.sessions[tok] = { id: sid, nickname: String(b.nickname || '管理员').trim(), role: 'host', ip: getClientIp(req), at: Date.now() };
      writeJson(MEMBERS_PATH, members);
      broadcastMembers();
      return sendJson(res, 200, { ok: true, status: 'host', isHost: true, sessionId: sid, token: tok });
    }

    if (req.method === 'POST' && p === '/api/join/request') {
      if (!rateLimit(joinRate, getClientIp(req), 10, 5 * 60_000)) return sendJson(res, 429, { error: '申请过于频繁，请稍后再试' });
      const b = await readBody(req);
      const nickname = String(b.nickname || '冒险者').trim().slice(0, 20) || '冒险者';
      const reqId = 'req_' + crypto.randomBytes(6).toString('hex');
      members.pending[reqId] = { reqId, nickname, ip: getClientIp(req), at: Date.now() };
      writeJson(MEMBERS_PATH, members);
      broadcastMembers();
      return sendJson(res, 200, { status: 'pending', reqId });
    }

    if (req.method === 'GET' && p === '/api/join/events') {
      const reqId = (url.searchParams.get('reqId') || '').trim();
      if (!reqId) return sendJson(res, 400, { error: '缺少 reqId' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
      waitingClients.set(reqId, res);
      req.on('close', () => waitingClients.delete(reqId));
      return;
    }

    // EventSource cannot supply custom headers: issue a single-use short-lived stream ticket.
    if (req.method === 'GET' && p === '/api/events') {
      const ticket = url.searchParams.get('ticket') || '';
      const info = streamTickets.get(ticket);
      streamTickets.delete(ticket);
      if (!info || info.expires < Date.now()) return sendJson(res, 403, { error: 'SSE 票据过期' });
      token = info.token;
    }
    const session = getSession(token);
    if (!session) return sendJson(res, 403, { error: '无效会话，请先申请加入或输入管理员密钥' });
    const host = isAdminSession(session);

    if (req.method === 'POST' && p === '/api/join/decide') {
      if (!host) return sendJson(res, 403, { error: '仅管理员可审批' });
      const b = await readBody(req);
      const reqId = String(b.reqId || '');
      const reqInfo = members.pending[reqId];
      if (b.approve && reqInfo) {
        const newTok = newToken(); const sid = 'u_' + crypto.randomBytes(4).toString('hex');
        members.sessions[newTok] = { id: sid, nickname: reqInfo.nickname, role: 'member', ip: reqInfo.ip, at: Date.now() };
        delete members.pending[reqId];
        writeJson(MEMBERS_PATH, members);
        notifyWaiter(reqId, { status: 'approved', token: newTok, sessionId: sid });
      } else {
        delete members.pending[reqId];
        writeJson(MEMBERS_PATH, members);
        notifyWaiter(reqId, { status: 'rejected' });
      }
      broadcastMembers();
      return sendJson(res, 200, { ok: true, members: getMemberSummary(true) });
    }

    if (req.method === 'POST' && p === '/api/events/ticket') {
      const ticket = crypto.randomBytes(24).toString('hex');
      streamTickets.set(ticket, { token, expires: Date.now() + 30_000 });
      return sendJson(res, 200, { ticket });
    }
    if (req.method === 'POST' && p === '/api/members/assign') {
      if (!host) return sendJson(res, 403, { error: '仅管理员可分配角色' });
      const b = await readBody(req);
      const target = Object.values(members.sessions).find(x => x.id === b.sessionId);
      if (!target || target.role !== 'member' || !roomState.players.some(x => x.id === b.playerId)) return sendJson(res, 400, { error: '成员或角色不存在' });
      target.playerId = b.playerId;
      writeJson(MEMBERS_PATH, members);
      broadcastMembers(); broadcastState(); return sendJson(res, 200, { ok: true, members: getMemberSummary(true) });
    }
    if (req.method === 'POST' && p === '/api/members/remove') {
      if (!host) return sendJson(res, 403, { error: '仅管理员可移除成员' });
      const b = await readBody(req);
      const entry = Object.entries(members.sessions).find(([, x]) => x.id === b.sessionId);
      if (!entry) return sendJson(res, 404, { error: '找不到该成员' });
      const [targetTok, targetSess] = entry;
      if (targetSess.id === session.id) return sendJson(res, 400, { error: '不能移除自己' });
      delete members.sessions[targetTok];
      const sse = sseClients.get(targetTok);
      if (sse) { try { sse.res.end(); } catch {} sseClients.delete(targetTok); }
      writeJson(MEMBERS_PATH, members);
      broadcastMembers();
      broadcast('presence', { presence: getPresenceMap(), dmBusy: dmLock.busy, dmBusyBy: dmLock.by });
      return sendJson(res, 200, { ok: true, members: getMemberSummary(true) });
    }
    if (req.method === 'POST' && p === '/api/members/role') {
      if (!host) return sendJson(res, 403, { error: '仅管理员可调整成员权限' });
      const b = await readBody(req);
      const newRole = b.role === 'host' ? 'host' : 'member';
      const entry = Object.entries(members.sessions).find(([, x]) => x.id === b.sessionId);
      if (!entry) return sendJson(res, 404, { error: '找不到该成员' });
      const [targetTok, targetSess] = entry;
      if (targetSess.id === session.id && newRole !== 'host') return sendJson(res, 400, { error: '不能取消自己的管理员权限' });
      targetSess.role = newRole;
      const sse = sseClients.get(targetTok);
      if (sse) {
        sse.isHost = newRole === 'host';
        try {
          sse.res.write(`event: role_changed\ndata: ${JSON.stringify({ sessionId: targetSess.id, role: newRole, isHost: newRole === 'host' })}\n\n`);
        } catch {}
      }
      writeJson(MEMBERS_PATH, members);
      broadcastMembers();
      broadcastState();
      return sendJson(res, 200, { ok: true, members: getMemberSummary(true) });
    }
    if (req.method === 'GET' && p === '/api/bgm/list') {
      const files = fs.existsSync(BGM_DIR) ? fs.readdirSync(BGM_DIR).filter(f => /\.(mp3|ogg|wav|m4a)$/i.test(f)) : [];
      const manifestPath = path.join(BGM_DIR, 'tracks.json');
      let tracks = [];
      try { const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); if (Array.isArray(manifest)) tracks = manifest.filter(t => t && typeof t.file === 'string' && files.includes(t.file)).map(t => ({ file: t.file, moods: (Array.isArray(t.moods) ? t.moods : []).filter(m => ['town','explore','dungeon','cyber','space','battle','boss'].includes(m)), license: String(t.license || '') })); } catch { /* manifest is optional */ }
      return sendJson(res, 200, { files, tracks });
    }

    if (req.method === 'GET' && p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
      sseClients.set(token, { res, playerId: getAssignedPlayer(session), isHost: host });
      checkLockExpiry();
      broadcast('presence', { presence: getPresenceMap(), dmBusy: dmLock.busy, dmBusyBy: dmLock.by }); broadcastMembers();
      req.on('close', () => { sseClients.delete(token); broadcast('presence', { presence: getPresenceMap(), dmBusy: dmLock.busy, dmBusyBy: dmLock.by }); broadcastMembers(); });
      return;
    }

    if (req.method === 'POST' && p === '/api/presence') {
      const b = await readBody(req);
      const pid = claimPlayer(session, b.playerId || '');
      if (sseClients.has(token)) sseClients.get(token).playerId = pid;
      checkLockExpiry();
      broadcast('presence', { presence: getPresenceMap(), dmBusy: dmLock.busy, dmBusyBy: dmLock.by });
      return sendJson(res, 200, { ok: true, playerId: pid, presence: getPresenceMap() });
    }

    if (req.method === 'POST' && p === '/api/busy/acquire') {
      if (!host) return sendJson(res, 403, { ok: false, error: '仅管理员可取得 DM 锁' });
      checkLockExpiry();
      const b = await readBody(req);
      if (dmLock.busy && dmLock.ownerToken !== token) return sendJson(res, 409, { ok: false, error: `DM 忙碌（${dmLock.by}）` });
      dmLock.busy = true; dmLock.ownerToken = token; dmLock.by = String(b.by || 'AI DM 正在结算…'); dmLock.expiresAt = Date.now() + 120000;
      broadcast('busy', { dmBusy: true, dmBusyBy: dmLock.by });
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'POST' && p === '/api/busy/release') {
      if (!host) return sendJson(res, 403, { ok: false, error: '仅管理员可释放 DM 锁' });
      if (dmLock.busy && dmLock.ownerToken !== token) return sendJson(res, 403, { ok: false, error: '无权释放他人锁' });
      dmLock.busy = false; dmLock.ownerToken = ''; dmLock.by = ''; dmLock.expiresAt = 0;
      broadcast('busy', { dmBusy: false, dmBusyBy: '' });
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'GET' && p === '/api/state') {
      checkLockExpiry();
      const pid = host ? (sseClients.get(token)?.playerId || '') : getAssignedPlayer(session);
      return sendJson(res, 200, { version: roomVersion, state: sanitizeStateForPlayer(roomState, host, pid), assignedPlayerId: pid, presence: getPresenceMap(), members: getMemberSummary(host), isHost: host, sessionId: session.id, dmBusy: dmLock.busy, dmBusyBy: dmLock.by, updateInfo: latestUpdateInfo });
    }


    if (req.method === 'GET' && p === '/api/update/status') {
      return sendJson(res, 200, { ok: true, info: latestUpdateInfo });
    }
    if (req.method === 'POST' && p === '/api/update/check') {
      try {
        const info = await checkGithubUpdate(CURRENT_VERSION);
        latestUpdateInfo = info;
        if (info.hasUpdate) broadcast('update_available', info);
        return sendJson(res, 200, { ok: true, info });
      } catch (e) {
        return sendJson(res, 502, { ok: false, error: e.message || '检查更新失败' });
      }
    }
    if (req.method === 'POST' && p === '/api/update/apply') {
      if (!host) return sendJson(res, 403, { ok: false, error: '仅管理员可执行更新' });
      const b = await readBody(req);
      const mode = b.mode || 'apply';
      try {
        if (mode === 'local_zip') {
          const zipPath = path.resolve(__dirname, String(b.localZipPath || '').trim());
          const applied = await applyZipUpdate(zipPath, __dirname, { dataDir: DATA_DIR, currentVersion: CURRENT_VERSION });
          const restarting = process.env.TRAIL_TRPG_SUPERVISED === '1';
          sendJson(res, 200, { ok: true, ...applied, restarting });
          if (restarting) setTimeout(() => process.exit(42), 400);
          return;
        }
        if (!latestUpdateInfo?.downloadUrl) {
          latestUpdateInfo = await checkGithubUpdate(CURRENT_VERSION);
        }
        if (!latestUpdateInfo?.downloadUrl) {
          return sendJson(res, 400, { ok: false, error: '未找到可用的 GitHub Release 更新包' });
        }
        const saveDir = path.resolve(__dirname, String(b.targetDir || process.env.UPDATE_ZIP_DIR || './updates'));
        const destZip = path.join(saveDir, latestUpdateInfo.assetName || `trail-trpg-v${latestUpdateInfo.latestVersion}-ready.zip`);
        const dl = await downloadFileTo(latestUpdateInfo.downloadUrl, destZip);
        if (mode === 'download_only') {
          return sendJson(res, 200, { ok: true, savedPath: dl.path, size: dl.size });
        }
        const applied = await applyZipUpdate(dl.path, __dirname, { dataDir: DATA_DIR, currentVersion: CURRENT_VERSION });
        const restarting = process.env.TRAIL_TRPG_SUPERVISED === '1';
        sendJson(res, 200, { ok: true, ...applied, savedPath: dl.path, restarting });
        if (restarting) setTimeout(() => process.exit(42), 400);
        return;
      } catch (e) {
        return sendJson(res, 500, { ok: false, error: e.message || '应用更新失败' });
      }
    }

    if (req.method === 'POST' && p === '/api/action') {
      const b = await readBody(req);
      try { authorizeAction(b, { session, host }); }
      catch (err) { return sendJson(res, 403, { ok: false, error: err.message }); }
      if (b.expectedVersion != null && Number(b.expectedVersion) !== roomVersion) return sendJson(res, 409, { ok: false, error: '状态版本冲突，请刷新后重试' });
      checkLockExpiry();
      if (dmLock.busy && ['combat_action','use_item','toggle_equip','second_wind','travel','rest','pickup_loot','add_item','update_item','remove_item','edit_player','save_skill','delete_skill','mod_resource','combat_resume_after_dm','combat_start_demo','start_combat','dm_end_combat'].includes(b.type)) return sendJson(res, 409, { ok: false, error: 'DM 正在回复与结算，请等待完成后再操作' });
      const { nextState, result } = executeCommand(roomState, b);
      const editMode = (host && b.editMode === 'dm_canon') ? 'dm_canon' : 'player_cheat';
      if (editMode !== 'dm_canon' && ['edit_player', 'add_item', 'update_item', 'remove_item', 'save_skill', 'delete_skill', 'mod_resource'].includes(b.type)) {
        syncManualAudit(roomState, nextState, session);
      }
      applyCommittedState(nextState, session.id, { source: 'action', sourceLabel: classifyActionSource(b.type, host, editMode) });
      const pid = host ? (sseClients.get(token)?.playerId || '') : getAssignedPlayer(session);
      return sendJson(res, 200, { ok: true, version: roomVersion, state: sanitizeStateForPlayer(roomState, host, pid), entryId: result.entryId || null, triggerDmPrompt: host ? result.triggerDmPrompt || null : null });
    }

    // DM tool authority is never inferred from a client-provided busy lock.
    if (req.method === 'POST' && p === '/api/patch') {
      if (!host) return sendJson(res, 403, { ok: false, error: '仅管理员可写入全局补丁' });
      const b = await readBody(req);
      const nextState = structuredClone(roomState);
      const patchRes = applyStatePatches(nextState, b.ops || []);
      if (!patchRes.ok) return sendJson(res, 400, { ok: false, error: patchRes.error, results: patchRes.results });
      if (b.source !== 'dm_tool') {
        syncManualAudit(roomState, nextState, session);
      }
      applyCommittedState(nextState, session.id, { source: b.source === 'dm_tool' ? 'dm_tool' : 'manual_patch', sourceLabel: b.source === 'dm_tool' ? 'DM' : '管理员手动补丁' });
      return sendJson(res, 200, { ok: true, version: roomVersion, state: sanitizeStateForPlayer(roomState, host), results: patchRes.results });
    }
    if (req.method === 'POST' && p === '/api/tool/roll') {
      if (!host) return sendJson(res, 403, { ok: false, error: '无权限' });
      const b = await readBody(req); const next = structuredClone(roomState);
      const r = rollCheck(next, b.player_id, b.stat, b.dc, b.reason);
      applyCommittedState(next, session.id);
      return sendJson(res, 200, { ok: true, result: r, state: sanitizeStateForPlayer(roomState, host) });
    }
    const makeDmCtx = (sess) => ({
      getState: () => roomState,
      getCreds: () => getEffectiveCreds(),
      runAction: (type, payload = {}, meta = { source: 'dm_tool' }) => {
        const out = executeCommand(roomState, { type, payload });
        applyCommittedState(out.nextState, sess?.id || 'server_dm', meta);
        return out;
      },
      applyPatch: (ops, source = 'dm_tool') => {
        const nextState = structuredClone(roomState);
        const res = applyStatePatches(nextState, ops || []);
        if (!res.ok) return res;
        applyCommittedState(nextState, sess?.id || 'server_dm', { source: source || 'dm_tool' });
        return res;
      },
      broadcastStream: (payload) => broadcast('dm_stream', payload),
      acquireBusy: (by) => {
        checkLockExpiry();
        if (dmLock.busy) return false;
        dmLock.busy = true;
        dmLock.ownerToken = 'server_dm';
        dmLock.by = by || 'AI DM 正在构思与结算…';
        dmLock.expiresAt = Date.now() + 180000;
        broadcast('busy', { dmBusy: true, dmBusyBy: dmLock.by, busy: true, by: dmLock.by });
        return true;
      },
      releaseBusy: () => {
        dmLock.busy = false;
        dmLock.ownerToken = '';
        dmLock.by = '';
        dmLock.expiresAt = 0;
        broadcast('busy', { dmBusy: false, dmBusyBy: '', busy: false, by: '' });
      }
    });

    if (req.method === 'POST' && p === '/api/dm/run') {
      if (!host) return sendJson(res, 403, { ok: false, error: '仅管理员可调用 AI DM' });
      const b = await readBody(req);
      checkLockExpiry();
      if (dmLock.busy) return sendJson(res, 409, { ok: false, error: 'DM 忙碌中' });
      const ctx = makeDmCtx(session);
      void runServerDmTurn(ctx, String(b.prompt || ''), {
        requireStatePatch: Boolean(b.requireStatePatch),
        forceTools: Boolean(b.forceTools),
        busyLabel: b.busyLabel || 'AI DM 正在构思与结算…'
      });
      return sendJson(res, 200, { ok: true, started: true });
    }
    if (req.method === 'POST' && p === '/api/dm/settle') {
      if (!host) return sendJson(res, 403, { ok: false, error: '仅管理员可结算战斗' });
      if (!roomState.combat?.active || roomState.combat.phase === 'fighting' || roomState.combat.dmSettled) {
        return sendJson(res, 400, { ok: false, error: '当前无需战后结算' });
      }
      checkLockExpiry();
      if (dmLock.busy) return sendJson(res, 409, { ok: false, error: 'DM 忙碌中' });
      const ctx = makeDmCtx(session);
      const elapsedMins = roomState.combat?.elapsedMinutes || 1;
      const settlePrompt = `【本场战斗结束（共耗时约 ${elapsedMins} 分钟，已自动计入游戏时间），请写战报并结算】请基于已有对话与因果时间线，用沉浸式小说体写一段 150~300 字战报（若玩家战时改了夸张数值或装备，请当成世界内荒诞奇观幽默吐槽，但不要擅自还原/没收）。\n\n【结算落账提示】战斗已结束并由引擎自动同步了全员最终 HP/MP/护盾与耗时，你无需在 patch_state 中修改任何 combat.* 字段；只需通过 patch_state 发放合理战利品/资源或写入一条 notes 世界纪事（若无额外奖励只需 push notes 即可），切勿虚构未实际落账的奖励。严禁输出“我将调用补丁/已写入归档/字段不允许”等任何系统旁白，只向玩家输出纯中文故事战报。`;
      void runServerDmTurn(ctx, settlePrompt, {
        requireStatePatch: true,
        forceTools: true,
        busyLabel: '📰 AI DM 正在撰写战报与战后落账…'
      }).then((r) => {
        try { if (r?.ok) ctx.runAction('combat_mark_settled', {}); } catch (e) { console.error('[settle mark]', e.message); }
      }).catch((e) => console.error('[settle]', e));
      return sendJson(res, 200, { ok: true, started: true });
    }
    if (req.method === 'POST' && p === '/api/dm/chronicle') {
      if (!host) return sendJson(res, 403, { ok: false, error: '仅管理员可生成冒险手记' });
      checkLockExpiry();
      if (dmLock.busy) return sendJson(res, 409, { ok: false, error: 'DM 忙碌中' });
      const ctx = makeDmCtx(session);
      const creds = getEffectiveCreds();
      if (roomState.aiMeta?.mode === 'demo' || !creds.apiUrl || !creds.apiKey) {
        const line = `【冒险手记】小队在 ${roomState.world.title} 完成了本阶段探索（共记录 ${roomState.storyLog.length} 条日志）。`;
        ctx.runAction('add_note', { text: line });
        ctx.runAction('append_story', { sender: '冒险手记', msgType: 'dm', text: `📰 **${line}**` });
        return sendJson(res, 200, { ok: true, started: true });
      }
      ctx.acquireBusy('📰 正在撰写本场冒险手记…');
      void (async () => {
        try {
          const recent = roomState.storyLog.slice(-18).map(m => `[${m.sender}] ${m.text}`).join('\n');
          const { content } = await streamLlmOnceServer(creds, [
            { role: 'system', content: '你是跑团记录官，请根据以下冒险片段，写一段 80~140 字、有画面感的中文《冒险手记》，禁止编造未发生事件。' },
            { role: 'user', content: recent }
          ], false, null);
          if (content) {
            ctx.runAction('add_note', { text: content.slice(0, 180) });
            ctx.runAction('append_story', { sender: '冒险手记', msgType: 'dm', text: `📰 **冒险手记**\n${content}` });
          }
        } catch (e) {
          ctx.runAction('append_story', { sender: '系统错误', msgType: 'system', text: `⚠️ 冒险手记生成失败：${e.message}` });
        } finally {
          ctx.releaseBusy();
        }
      })();
      return sendJson(res, 200, { ok: true, started: true });
    }
    if (req.method === 'POST' && p === '/api/dm/compact') {
      if (!host) return sendJson(res, 403, { ok: false, error: '仅管理员可压缩记忆' });
      checkLockExpiry();
      if (dmLock.busy) return sendJson(res, 409, { ok: false, error: 'DM 忙碌中' });
      const ctx = makeDmCtx(session);
      const creds = getEffectiveCreds();
      if ((roomState.llmHistory || []).length < 4) return sendJson(res, 400, { ok: false, error: '历史消息较少，无需压缩' });
      ctx.acquireBusy('🗜️ 正在压缩 AI DM 长记忆…');
      void (async () => {
        try {
          const oldText = (roomState.llmHistory || []).map(m => `${m.role}: ${m.content}`).join('\n').slice(0, 14000);
          const { content } = await streamLlmOnceServer(creds, [
            { role: 'system', content: '将以下跑团对话历史压缩成 300 字以内关键事实摘要（NPC、地点变化、承诺、未解伏笔、重要道具）。' },
            { role: 'user', content: `${roomState.summaryPrefix || ''}\n\n${oldText}` }
          ], false, null);
          if (content) ctx.runAction('set_compaction', { summary: content });
        } catch (e) {
          ctx.runAction('append_story', { sender: '系统错误', msgType: 'system', text: `⚠️ 记忆压缩失败：${e.message}` });
        } finally {
          ctx.releaseBusy();
        }
      })();
      return sendJson(res, 200, { ok: true, started: true });
    }
    if (req.method === 'POST' && p === '/api/tool/end_combat') {
      if (!host) return sendJson(res, 403, { ok: false, error: '仅管理员可执行 DM 结束战斗工具' });
      const b = await readBody(req);
      const { nextState } = executeCommand(roomState, { type: 'dm_end_combat', payload: b });
      applyCommittedState(nextState, session.id);
      return sendJson(res, 200, { ok: true, state: sanitizeStateForPlayer(roomState, host) });
    }
    if (req.method === 'POST' && p === '/api/tool/start_combat') {
      if (!host) return sendJson(res, 403, { ok: false, error: '无权限' });
      const b = await readBody(req);
      const { nextState, result } = executeCommand(roomState, { type: 'start_combat', payload: b });
      applyCommittedState(nextState, session.id);
      return sendJson(res, 200, { ok: true, state: sanitizeStateForPlayer(roomState, host), triggerDmPrompt: host ? result.triggerDmPrompt || null : null });
    }

    if (req.method === 'POST' && p === '/api/world/preview') {
      if (!host) return sendJson(res, 403, { error: '仅管理员可预览世界转换' });
      const b = await readBody(req);
      const w = customWorlds.find(x => x.id === b.worldId);
      if (!w) return sendJson(res, 404, { error: '世界预设不存在' });
      return sendJson(res, 200, { ok: true, preview: previewWorldTransition(roomState, w, b.keepPlayers !== false) });
    }
    if (req.method === 'GET' && p === '/api/world/snapshots') {
      if (!host) return sendJson(res, 403, { error: '仅管理员可查看快照' });
      const snapshots = fs.readdirSync(SNAP_DIR).filter(f => /^snapshot_[a-zA-Z0-9_]+\.json$/.test(f)).sort().reverse().slice(0, 30).map(f => ({ id: f.slice(0, -5), createdAt: fs.statSync(path.join(SNAP_DIR, f)).mtime.toISOString() }));
      return sendJson(res, 200, { snapshots });
    }
    if (req.method === 'POST' && p === '/api/world/rollback') {
      if (!host) return sendJson(res, 403, { error: '仅管理员可回滚' });
      const b = await readBody(req);
      const id = String(b.snapshotId || '');
      if (!/^snapshot_[a-zA-Z0-9_]+$/.test(id)) return sendJson(res, 400, { error: '非法快照 ID' });
      const fp = path.join(SNAP_DIR, `${id}.json`);
      if (!fs.existsSync(fp)) return sendJson(res, 404, { error: '快照不存在' });
      const next = readJson(fp, null);
      if (!next) return sendJson(res, 400, { error: '快照损坏' });
      commitSnapshot(); // Restoring never destroys the currently active version.
      if (roomState?.dmSnapshotSent) {
        next.pendingTimeline = appendTimeline(next.pendingTimeline, [{
          time: new Date().toTimeString().slice(0, 5),
          source: '世界观变动',
          kind: 'world',
          text: `时间线回滚至快照 ${id}（世界：${next.world?.title || '未知'} / 规则：${next.rulesetId || ''}）`
        }]);
        next.dmSnapshotSent = false;
      }
      applyCommittedState(next, session.id, { source: 'world_rollback', sourceLabel: '世界观变动' });
      return sendJson(res, 200, { ok: true, state: roomState, version: roomVersion });
    }
    if (req.method === 'POST' && p === '/api/world/apply') {
      if (!host) return sendJson(res, 403, { error: '仅管理员可切换世界观' });
      const b = await readBody(req);
      if (b.expectedVersion != null && Number(b.expectedVersion) !== roomVersion) return sendJson(res, 409, { error: '战役版本冲突，请重新预览' });
      const w = customWorlds.find(x => x.id === b.worldId);
      if (!w) return sendJson(res, 404, { error: '世界预设不存在' });
      const { nextState, preview } = transitionWorld(roomState, w, b.keepPlayers !== false);
      const snapshotId = commitSnapshot();
      const keepPlayers = b.keepPlayers !== false;
      if (keepPlayers && roomState?.dmSnapshotSent) {
        nextState.pendingTimeline = [{
          time: new Date().toTimeString().slice(0, 5),
          source: '世界观变动',
          kind: 'world',
          text: `小队穿越至新世界：由【${roomState.world?.title || ''}(${roomState.rulesetId || ''})】进入【${nextState.world?.title || ''}(${nextState.rulesetId || ''})】（保留当前小队与装备）`
        }];
      } else {
        // Brand-new campaign / restart: completely wipe DM memory & timeline with zero carryover.
        nextState.pendingTimeline = [];
        nextState.pendingEvents = [];
        nextState.llmHistory = [];
        nextState.summaryPrefix = '';
        nextState._pendingAudit = {};
      }
      nextState.dmSnapshotSent = false;
      applyCommittedState(nextState, session.id, { source: 'world_transition', sourceLabel: '世界观变动' });
      return sendJson(res, 200, { ok: true, version: roomVersion, state: roomState, preview, snapshotId });
    }

    if (req.method === 'GET' && p === '/api/library') return sendJson(res, 200, { library: publicLibrary(host) });
    if (req.method === 'POST' && p === '/api/library') { if (!host) return sendJson(res, 403, { error: '仅管理员可编辑角色库' }); const b = await readBody(req); if (Array.isArray(b.library)) { characterLibrary = b.library; writeJson(LIB_PATH, characterLibrary); broadcastScopedCatalog('library'); } return sendJson(res, 200, { ok: true }); }
    if (req.method === 'GET' && p === '/api/worlds') {
      const worlds = publicWorlds(host);
      return sendJson(res, 200, { worlds });
    }
    if (req.method === 'POST' && p === '/api/worlds') {
      if (!host) return sendJson(res, 403, { error: '仅管理员可修改世界库' });
      const b = await readBody(req);
      if (Array.isArray(b.worlds)) {
        const customOnly = b.worlds.filter(w => w && typeof w.id === 'string' && /^cw_[a-z0-9_]+$/i.test(w.id) && !w.builtin && !WORLD_PRESETS[w.id] && w.title && Array.isArray(w.nodes) && w.nodes.length > 0 && Array.isArray(w.defaultPlayers) && w.defaultPlayers.length > 0 && Object.keys({ genshin_reaction:1, hsr_combat:1, classic_trpg:1, xianxia_cultivation:1, cthulhu_d100:1, dos2_tactics:1 }).includes(w.rulesetId)).slice(0, 150);
        writeJson(WORLDS_PATH, customOnly);
        customWorlds = [...Object.values(WORLD_PRESETS), ...customOnly];
        broadcastScopedCatalog('worlds');
      }
      return sendJson(res, 200, { ok: true, worlds: customWorlds });
    }

    if (req.method === 'GET' && p === '/api/ai/config') { const c = getEffectiveCreds(); return sendJson(res, 200, { configured: Boolean(c.apiUrl && c.apiKey), apiUrl: host ? c.apiUrl : '(由管理员托管)', apiKeyMasked: maskKey(c.apiKey), model: c.model, maxTokens: c.maxTokens, reasoningEffort: c.reasoningEffort || '', isHost: host }); }
    if (req.method === 'POST' && p === '/api/ai/config') {
      if (!host) return sendJson(res, 403, { error: '仅管理员可修改 AI 配置' });
      const b = await readBody(req);
      if (typeof b.apiUrl === 'string' && b.apiUrl.trim()) hostAiConfig.apiUrl = b.apiUrl.trim();
      if (typeof b.apiKey === 'string' && b.apiKey.trim()) hostAiConfig.apiKey = b.apiKey.trim();
      if (typeof b.model === 'string' && b.model.trim()) hostAiConfig.model = b.model.trim();
      if (b.maxTokens) hostAiConfig.maxTokens = Number(b.maxTokens);
      if (typeof b.reasoningEffort === 'string') hostAiConfig.reasoningEffort = b.reasoningEffort.trim();
      writeJson(AI_CFG_PATH, hostAiConfig);
      const c = getEffectiveCreds();
      roomState.aiMeta.hostConfigured = Boolean(c.apiUrl && c.apiKey);
      if (roomState.aiMeta.hostConfigured) roomState.aiMeta.mode = 'api';
      if (c.model) roomState.aiMeta.model = c.model;
      if (c.maxTokens) roomState.aiMeta.maxTokens = c.maxTokens;
      applyCommittedState(structuredClone(roomState), session.id);
      return sendJson(res, 200, { ok: true, configured: Boolean(c.apiUrl && c.apiKey), apiUrl: c.apiUrl, apiKeyMasked: maskKey(c.apiKey), model: c.model, maxTokens: c.maxTokens, reasoningEffort: c.reasoningEffort || '' });
    }
    if (req.method === 'POST' && p === '/api/ai/test') {
      if (!host) return sendJson(res, 403, { ok: false, error: '仅管理员可测试' });
      const c = getEffectiveCreds();
      if (!c.apiUrl || !c.apiKey) return sendJson(res, 400, { ok: false, error: '尚未保存凭据' });
      const up = await fetch(c.apiUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.apiKey}` }, body: JSON.stringify({ model: c.model, messages: [{ role: 'user', content: '回复OK' }], max_tokens: 16, stream: false }) });
      if (!up.ok) return sendJson(res, up.status, { ok: false, error: `HTTP ${up.status}` });
      return sendJson(res, 200, { ok: true, model: c.model, message: 'API 连通成功！' });
    }
    if (req.method === 'POST' && p === '/api/ai/stream') {
      if (!host || !dmLock.busy || dmLock.ownerToken !== token) return sendJson(res, 403, { error: '仅房主当前 DM 会话可调用 AI' });
      if (!rateLimit(aiRate, token, 12, 60_000)) return sendJson(res, 429, { error: 'AI 请求配额超限' });
      const b = await readBody(req, 160 * 1024);
      const input = b.payload || {};
      if (!Array.isArray(input.messages) || input.messages.length > 48) return sendJson(res, 400, { error: 'AI 对话格式错误' });
      const payload = { ...input, model: undefined, max_tokens: undefined };
      const c = getEffectiveCreds();
      if (!c.apiUrl || !c.apiKey) return sendJson(res, 400, { error: '管理员尚未保存 API 凭据' });
      payload.model = c.model; payload.max_tokens = Math.max(128, Math.min(8192, c.maxTokens));
      const up = await fetch(c.apiUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.apiKey}`, Accept: 'text/event-stream, application/json' }, body: JSON.stringify(payload) });
      if (!up.ok) return sendJson(res, up.status, { error: `上游 LLM HTTP ${up.status}` });
      res.writeHead(up.status, { 'Content-Type': up.headers.get('content-type') || 'application/json; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
      if (up.body) { const reader = up.body.getReader(); while (true) { const { done, value } = await reader.read(); if (done) break; if (!res.destroyed) res.write(value); } }
      res.end(); return;
    }

    sendJson(res, 404, { error: 'Not Found' });
  } catch (err) {
    if (!res.headersSent) sendJson(res, 400, { error: err.message });
    else res.end();
  }
});

setInterval(() => {
  for (const [k, info] of sseClients.entries()) { if (info.res.destroyed || info.res.writableEnded) sseClients.delete(k); else { try { info.res.write(': keepalive\n\n'); } catch { sseClients.delete(k); } } }
  for (const [k, wres] of waitingClients.entries()) { if (wres.destroyed || wres.writableEnded) waitingClients.delete(k); else { try { wres.write(': keepalive\n\n'); } catch { waitingClients.delete(k); } } }
}, 15000).unref();

server.listen(PORT, '0.0.0.0', () => {
  if (PORT !== 0 && process.env.DISABLE_UPDATE_CHECK !== '1') {
    const runBgCheck = async () => {
      try {
        const info = await checkGithubUpdate(CURRENT_VERSION);
        latestUpdateInfo = info;
        if (info.hasUpdate) {
          console.log(`⬆️  发现新版本 v${info.latestVersion}（当前 v${CURRENT_VERSION}）：${info.releaseUrl}`);
          broadcast('update_available', info);
        }
      } catch {}
    };
    setTimeout(runBgCheck, 4000).unref();
    setInterval(runBgCheck, 30 * 60 * 1000).unref();
  }

  const ips = Object.values(os.networkInterfaces()).flat().filter(n => n && n.family === 'IPv4' && !n.internal).map(n => n.address);
  console.log('='.repeat(66));
  console.log(`  星穹旅途 v13.3 · Svelte 5 + 可组合 Mod 全栈服务端已启动（端口 ${PORT}）`);
  console.log('='.repeat(66));
  console.log(`  多端管理员密钥 (ADMIN_KEY):  ${ADMIN_KEY}   <-- 任意手机/电脑可凭此认领管理员`);
  console.log(`  房主本机访问:                http://127.0.0.1:${PORT}`);
  for (const ip of [...new Set(ips)]) console.log(`  局域网/组网访问:             http://${ip}:${PORT}`);
  console.log(`  本地 BGM 目录:               ${BGM_DIR}`);
  console.log('='.repeat(66));
});
