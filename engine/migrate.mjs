import fs from 'node:fs';
import path from 'node:path';
import { normalizeAura } from './balance.mjs';
import { getRuleset } from './rulesets.mjs';
import { normalizeSkill } from './skill-schema.mjs';
import { STAT_NAMES } from './presets.mjs';

export const CURRENT_SCHEMA_VERSION = 1360;

function migratePlayer(p) {
  if (!p || typeof p !== 'object') return p;
  p.hp = Number.isFinite(Number(p.hp)) ? Number(p.hp) : (Number(p.maxHp) || 100);
  p.maxHp = Math.max(1, Number.isFinite(Number(p.maxHp)) ? Number(p.maxHp) : 100);
  p.hp = Math.max(0, Math.min(p.maxHp, p.hp));
  p.mp = Number.isFinite(Number(p.mp)) ? Number(p.mp) : (Number(p.maxMp) || 40);
  p.maxMp = Math.max(0, Number.isFinite(Number(p.maxMp)) ? Number(p.maxMp) : 40);
  p.mp = Math.max(0, Math.min(p.maxMp, p.mp));
  p.shield = Math.max(0, Number(p.shield) || 0);
  p.stress = Math.max(0, Math.min(100, Number(p.stress) || 0));
  p.stacks = Math.max(0, Number(p.stacks) || 0);
  p.pos ||= '近身';
  p.mods ||= {};
  for (const st of STAT_NAMES) {
    if (p.mods[st] === undefined) p.mods[st] = 0;
  }
  p.buffs = Array.isArray(p.buffs) ? p.buffs : [];
  p.proficiency = (p.proficiency && typeof p.proficiency === 'object') ? p.proficiency : {};
  p.privateClues = Array.isArray(p.privateClues) ? p.privateClues : [];
  p.items = Array.isArray(p.items) ? p.items : [];
  p.skills = Array.isArray(p.skills) ? p.skills.map(sk => normalizeSkill(sk, sk)) : [];
  return p;
}

/** Idempotent campaign save migrator (v9.1 → v13.6+). */
export function migrateCampaignState(raw) {
  const state = structuredClone(raw);
  if (!state || !Array.isArray(state.players)) throw new Error('战役存档格式无效');
  const rs = getRuleset(state.rulesetId);
  state.rulesetId = rs.id;
  state.mods = Array.isArray(state.mods) ? state.mods : [];
  state.ruleModules ||= {
    elements: rs.id,
    reaction: rs.hasToughness ? 'none' : 'genshin_reaction',
    toughness: rs.hasToughness ? 'hsr_break' : 'none',
    turnMode: 'av'
  };
  state.quests = Array.isArray(state.quests) ? state.quests : [];
  state.clocks = Array.isArray(state.clocks) ? state.clocks : [];
  state.timedEvents = Array.isArray(state.timedEvents) ? state.timedEvents : [];
  state.sceneLoot = Array.isArray(state.sceneLoot) ? state.sceneLoot : [];
  state.notes = Array.isArray(state.notes) ? state.notes : [];
  state.pendingEvents = Array.isArray(state.pendingEvents) ? state.pendingEvents : [];
  state.pendingTimeline = Array.isArray(state.pendingTimeline) ? state.pendingTimeline : [];
  state.battleHistory = Array.isArray(state.battleHistory) ? state.battleHistory : [];
  state.archivedCampaigns = Array.isArray(state.archivedCampaigns) ? state.archivedCampaigns : [];
  state.storyLog = Array.isArray(state.storyLog) ? state.storyLog : [];
  state.suggestions = Array.isArray(state.suggestions) ? state.suggestions : [];
  state.stagedActions = (state.stagedActions && typeof state.stagedActions === 'object') ? state.stagedActions : {};
  state.sceneSerial ??= 0;
  state.dmScratchpad ??= '';
  state.lastFailedDmPrompt ??= '';
  state.allowFreeEdit = Boolean(state.allowFreeEdit);
  state.aiMeta = {
    mode: 'demo',
    useTools: true,
    reasoningEffort: '',
    ...(state.aiMeta || {})
  };

  for (const p of state.players) migratePlayer(p);

  for (const n of (state.nodes || [])) {
    n.notes = Array.isArray(n.notes) ? n.notes : [];
    n.terrainChanges = Array.isArray(n.terrainChanges) ? n.terrainChanges : [];
    n.links = Array.isArray(n.links) ? n.links : [];
    n.danger = Math.max(1, Math.min(5, Number(n.danger) || 1));
  }

  state.combat ||= { active: false, phase: 'idle', units: [] };
  state.combat.turnEvents = Array.isArray(state.combat.turnEvents) ? state.combat.turnEvents : [];
  state.combat.eventSeq ||= 0;
  state.combat.auditLog = Array.isArray(state.combat.auditLog) ? state.combat.auditLog : [];
  state.combat.envEffects = Array.isArray(state.combat.envEffects) ? state.combat.envEffects : [];
  state.combat.dendroCores ||= 0;
  state.combat.freeChainUsed ||= 0;
  state.combat.maxChainPerTurn = 2;
  state.combat.elapsedAv ||= 0;
  state.combat.elapsedMinutes ||= 0;
  state.combat.units = Array.isArray(state.combat.units) ? state.combat.units : [];
  for (const u of state.combat.units) {
    u.aura = normalizeAura(u.aura);
    u.physArmor = Math.max(0, Number(u.physArmor) || 0);
    u.maxPhysArmor = Math.max(0, Number(u.maxPhysArmor) || 0);
    u.magicArmor = Math.max(0, Number(u.magicArmor) || 0);
    u.maxMagicArmor = Math.max(0, Number(u.maxMagicArmor) || 0);
    if (!u.isPlayer && !u.isEnv && !u.isFate && !u.isSummon) {
      if (!Array.isArray(u.elements) || !u.elements.length) u.elements = [u.element || '物理'];
      u.element ||= u.elements[0] || '物理';
      u.elementChance ??= 0;
    }
    if (u.isPlayer) {
      const p = state.players.find(p => p.id === u.id);
      if (p) {
        u.hp = p.hp;
        u.maxHp = p.maxHp;
        u.shield = Number(p.shield) || 0;
        u.buffs = p.buffs ||= [];
        u.pos = p.pos || u.pos;
      }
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

  state.schemaVersion = CURRENT_SCHEMA_VERSION;
  return state;
}

export function backupDataDir(dataDir, label = 'backup') {
  if (!dataDir || !fs.existsSync(dataDir)) return '';
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const safeLabel = String(label || 'backup').replace(/[^a-zA-Z0-9._-]/g, '_');
  const backupDir = path.join(dataDir, 'backups', `${safeLabel}_${ts}`);
  const files = ['campaign.json', 'ai_config.json', 'character_library.json', 'custom_worlds.json', 'room_members.json'];
  let copied = 0;
  for (const fn of files) {
    const src = path.join(dataDir, fn);
    if (fs.existsSync(src)) {
      fs.mkdirSync(backupDir, { recursive: true });
      fs.copyFileSync(src, path.join(backupDir, fn));
      copied++;
    }
  }
  return copied > 0 ? backupDir : '';
}

function readJsonSafe(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return null; }
}
function writeJsonAtomic(filePath, data) {
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

/**
 * Automatically migrates all runtime JSON files in dataDir (campaign, AI config, character library, custom worlds, members).
 * Optionally creates a timestamped backup first (used before/after hot-updates).
 */
export function migrateDataDir(dataDir, { backupLabel = '' } = {}) {
  const migratedFiles = [];
  if (!dataDir || !fs.existsSync(dataDir)) {
    return { migratedFiles, backupDir: '', schemaVersion: CURRENT_SCHEMA_VERSION };
  }
  const backupDir = backupLabel ? backupDataDir(dataDir, backupLabel) : '';

  // 1. campaign.json
  const campPath = path.join(dataDir, 'campaign.json');
  const rawCamp = readJsonSafe(campPath);
  if (rawCamp && Array.isArray(rawCamp.players)) {
    const beforeStr = JSON.stringify(rawCamp);
    const migrated = migrateCampaignState(rawCamp);
    if (JSON.stringify(migrated) !== beforeStr) {
      writeJsonAtomic(campPath, migrated);
      migratedFiles.push('campaign.json');
    }
  }

  // 2. ai_config.json
  const aiPath = path.join(dataDir, 'ai_config.json');
  const rawAi = readJsonSafe(aiPath);
  if (rawAi && typeof rawAi === 'object') {
    const beforeStr = JSON.stringify(rawAi);
    const nextAi = { apiUrl: '', apiKey: '', model: '', maxTokens: 4096, reasoningEffort: '', ...rawAi };
    if (JSON.stringify(nextAi) !== beforeStr) {
      writeJsonAtomic(aiPath, nextAi);
      migratedFiles.push('ai_config.json');
    }
  }

  // 3. character_library.json
  const libPath = path.join(dataDir, 'character_library.json');
  const rawLib = readJsonSafe(libPath);
  if (Array.isArray(rawLib)) {
    const beforeStr = JSON.stringify(rawLib);
    const nextLib = rawLib.map(c => migratePlayer(structuredClone(c)));
    if (JSON.stringify(nextLib) !== beforeStr) {
      writeJsonAtomic(libPath, nextLib);
      migratedFiles.push('character_library.json');
    }
  }

  // 4. custom_worlds.json
  const worldsPath = path.join(dataDir, 'custom_worlds.json');
  const rawWorlds = readJsonSafe(worldsPath);
  if (Array.isArray(rawWorlds)) {
    const beforeStr = JSON.stringify(rawWorlds);
    const nextWorlds = rawWorlds.map(w => ({
      ...w,
      rulesetId: w.rulesetId || 'teyvat_elemental',
      mods: Array.isArray(w.mods) ? w.mods : [],
      opening: w.opening || '',
      worldBible: w.worldBible || '',
      nodes: Array.isArray(w.nodes) ? w.nodes : []
    }));
    if (JSON.stringify(nextWorlds) !== beforeStr) {
      writeJsonAtomic(worldsPath, nextWorlds);
      migratedFiles.push('custom_worlds.json');
    }
  }

  // 5. room_members.json
  const memPath = path.join(dataDir, 'room_members.json');
  const rawMem = readJsonSafe(memPath);
  if (rawMem && typeof rawMem === 'object') {
    const beforeStr = JSON.stringify(rawMem);
    const nextMem = {
      adminKey: rawMem.adminKey || '',
      sessions: (rawMem.sessions && typeof rawMem.sessions === 'object') ? rawMem.sessions : {},
      pending: (rawMem.pending && typeof rawMem.pending === 'object') ? rawMem.pending : {}
    };
    if (JSON.stringify(nextMem) !== beforeStr) {
      writeJsonAtomic(memPath, nextMem);
      migratedFiles.push('room_members.json');
    }
  }

  return { migratedFiles, backupDir, schemaVersion: CURRENT_SCHEMA_VERSION };
}
