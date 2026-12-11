import { validateCampaignState } from './state-validation.mjs';
import { STAT_NAMES } from './presets.mjs';
import { getRuleset, getCombatRules, RULE_MODS } from './rulesets.mjs';
import { BALANCE, clamp, finiteNumber, normalizeAura, applyAdvancePct } from './balance.mjs';
import { normalizeSkill } from './skill-schema.mjs';

export function playerSlots(p) {
  return (p.items || []).reduce((s, it) => s + (Number(it.slots) || 0), 0);
}

export function getEncumbrance(p) {
  const slots = playerSlots(p);
  if (slots <= 5) return { tier: 'light', label: '⚡ 轻装 (+10%速)', mult: 1.10, mpMult: 0.90, dexBonus: 0 };
  if (slots <= 10) return { tier: 'normal', label: '标准负重', mult: 1.0, mpMult: 1.0, dexBonus: 0 };
  if (slots <= 13) return { tier: 'heavy', label: '超重 (-20%速)', mult: 0.8, mpMult: 1.0, dexBonus: 0 };
  return { tier: 'max', label: '满载上限', mult: 0.8, mpMult: 1.0, dexBonus: 0 };
}

export function getGearModSum(p, key) {
  return (p.items || []).reduce((sum, it) => {
    if (it.type === 'gear' && it.equipped && it.mods && it.mods[key]) return sum + (Number(it.mods[key]) || 0);
    return sum;
  }, 0);
}

export function getBuffStatDelta(entity, stat) {
  return (entity.buffs || []).reduce((sum, b) => sum + (b.stat === stat ? (Number(b.delta) || 0) : 0), 0);
}

export function getEffectiveStatMod(p, stat) {
  const base = Number(p.mods?.[stat]) || 0;
  const buff = getBuffStatDelta(p, stat);
  const gear = getGearModSum(p, stat);
  const lightDex = 0;
  return base + buff + gear + lightDex;
}

export function getEffectiveAtk(p) {
  return Math.max(1, (Number(p.atk) || 10) + getGearModSum(p, 'atk') + getBuffStatDelta(p, 'atk'));
}

export function getEffectiveDef(p) {
  return Math.max(0, (Number(p.def) || 0) + getGearModSum(p, 'def') + getBuffStatDelta(p, 'def'));
}

export function getEffectiveSpeed(p) {
  if (!p.mods) return clamp(finiteNumber(p.spd, 100), BALANCE.speedMin, BALANCE.speedMax);
  const agi = getEffectiveStatMod(p, '敏捷');
  const spdBonus = getGearModSum(p, 'spd') + getGearModSum(p, '速度') + getBuffStatDelta(p, 'spd') + getBuffStatDelta(p, '速度');
  return clamp(Math.round((100 + agi * BALANCE.agilitySpeed + spdBonus) * getEncumbrance(p).mult), BALANCE.speedMin, BALANCE.speedMax);
}

export function formatGameClock(state) {
  const res = state?.resources || {};
  const rawHours = Number(res['时间(小时)'] ?? res['时间'] ?? 0) || 0;
  const startHour = Number(state?.world?.startHour ?? 8);
  const totalMinutes = Math.max(0, Math.round((startHour + rawHours) * 60));
  const day = Math.floor(totalMinutes / 1440) + 1;
  const dayMin = totalMinutes % 1440;
  const hh = Math.floor(dayMin / 60);
  const mm = dayMin % 60;
  const pad = (n) => String(n).padStart(2, '0');
  const period = hh < 5 ? '深夜' : hh < 8 ? '清晨' : hh < 11 ? '上午' : hh < 14 ? '正午' : hh < 17 ? '下午' : hh < 20 ? '黄昏' : '夜晚';
  const weather = state?.weather || '晴朗';
  return { day, hh, mm, period, weather, hoursElapsed: Math.round(rawHours * 100) / 100, clockStr: `第${day}天 ${period} ${pad(hh)}:${pad(mm)}` };
}

const WEATHER_GRAPH = {
  '晴朗': ['多云', '大风', '浓雾'],
  '多云': ['晴朗', '细雨', '大风', '降雪'],
  '大风': ['晴朗', '多云', '细雨'],
  '细雨': ['多云', '雷暴', '晴朗'],
  '雷暴': ['细雨', '多云'],
  '浓雾': ['晴朗', '多云'],
  '降雪': ['多云', '暴雪'],
  '暴雪': ['降雪', '多云']
};

export function isOutdoorNode(state) {
  const node = (state.nodes || []).find(n => n.id === state.location);
  if (!node) return true;
  if (node.indoor === true) return false;
  if (node.indoor === false) return true;
  const txt = String(node.name || '');
  return !/(舱|室|馆|酒馆|洞|地牢|回廊|矿井|室内|基地|神殿内部)/.test(txt);
}

export function maybeTransitionWeather(state, hoursDelta = 1) {
  const h = Math.max(0, Number(hoursDelta) || 0);
  if (h <= 0) return { changed: false };
  const prob = Math.min(0.35, Math.max(0.05, h * 0.09));
  if (Math.random() >= prob) return { changed: false };
  const prev = state.weather || '晴朗';
  const nextPool = WEATHER_GRAPH[prev] || ['晴朗', '多云', '细雨'];
  const next = nextPool[Math.floor(Math.random() * nextPool.length)];
  if (next === prev) return { changed: false };
  state.weather = next;
  return { changed: true, prev, next };
}

export function calcActionValue(speed, actionCost = 1.0) {
  return Math.max(1, Math.round((1000 / clamp(finiteNumber(speed, 100), BALANCE.speedMin, BALANCE.speedMax)) * clamp(finiteNumber(actionCost, 1), 0.8, 2) * 10) / 10);
}

export function getEffectiveMpCost(p, baseCost) {
  const cost = Math.max(0, finiteNumber(baseCost));
  if (!cost) return 0;
  return Math.max(1, Math.round(cost * getEncumbrance(p).mpMult));
}

export function calcTravelHours(players) {
  if (!players || !players.length) return 2;
  const minSpd = Math.min(...players.map(getEffectiveSpeed));
  return Math.max(1, Math.round((220 / Math.max(40, minSpd)) * 10) / 10);
}

export function pickEnemyTarget(enemyUnit, alivePlayers) {
  if (!alivePlayers.length) return null;
  const fixate = (enemyUnit.buffs || []).find(b => b.kind === 'fixate' && b.targetId);
  if (fixate) {
    const locked = alivePlayers.find(u => u.id === fixate.targetId);
    if (locked) return locked;
  }
  const weighted = alivePlayers.map(u => {
    let w = u.pos === '近身' ? 40 : (u.pos === '远处' ? 18 : 14);
    for (const b of (u.buffs || [])) { if (b.aggro) w += Number(b.aggro); }
    return { u, w: Math.max(2, w) };
  });
  const total = weighted.reduce((s, x) => s + x.w, 0);
  let r = Math.random() * total;
  for (const x of weighted) { r -= x.w; if (r <= 0) return x.u; }
  return weighted[0].u;
}

export function calcMeleeBypassChance(attackerPlayer) {
  const agi = getEffectiveStatMod(attackerPlayer, '敏捷');
  return Math.max(25, Math.min(92, 50 + agi * 10));
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'aiMeta', 'version']);

export function applyStatePatches(state, ops = []) {
  if (!Array.isArray(ops) || !ops.length) return { ok: true, results: [] };
  const working = structuredClone(state);
  const results = [];

  for (const opObj of ops) {
    const { op, path, value, id, force } = opObj || {};
    if (!op || !path) return { ok: false, error: '补丁缺少 op 或 path', results };
    const normalizedPath = String(path).trim().replace(/^\/+/, '').replace(/\//g, '.');
    const parts = normalizedPath.split('.').filter(Boolean);
    if (!parts.length) return { ok: false, error: `无效路径: ${path}`, results };
    if (['characters', 'party', 'heroes'].includes(parts[0])) parts[0] = 'players';
    if (['map', 'locations'].includes(parts[0])) parts[0] = 'nodes';
    if (['enemies', 'enemy', 'units', 'monsters'].includes(parts[0]) && parts[1]) {
      parts.splice(0, 1, 'combat', 'units');
    }
    if (parts[0] === 'players' && parts[1] && ['status', 'statuses', 'effects', 'debuffs'].includes(parts[2])) {
      parts[2] = 'buffs';
    }
    if (parts[0] === 'players' && parts[1] && ['inventory', 'bag', 'backpack'].includes(parts[2])) {
      parts[2] = 'items';
    }
    if (parts.some(k => FORBIDDEN_KEYS.has(k))) return { ok: false, error: `禁止修改受保护路径: ${path}`, results };
    try {
      const detail = executeSinglePatch(working, op, parts, value, id, Boolean(force));
      results.push({ path, op, ok: true, detail });
    } catch (e) {
      return { ok: false, error: `补丁失败已整批回滚 (${path}): ${e.message}`, results };
    }
  }
  try { validateCampaignState(working); } catch (e) { return { ok: false, error: `补丁校验失败已整批回滚：${e.message}`, results }; }
  for (const k of Object.keys(working)) state[k] = working[k];
  return { ok: true, results };
}

function executeSinglePatch(state, op, parts, value, id, force) {
  const root = parts[0];

  if (root === 'world' && parts[1] && ['title', 'lore', 'worldBible', 'opening'].includes(parts[1])) {
    state.world[parts[1]] = String(value ?? '');
    return `更新世界.${parts[1]}`;
  }
  if (root === 'resources') {
    const resolveResKey = (rawKey) => {
      if (rawKey in (state.resources || {})) return rawKey;
      const lower = String(rawKey).toLowerCase();
      const existing = Object.keys(state.resources || {});
      const aliasMap = {
        supplies: ['补给'], supply: ['补给'],
        gold: ['金币', '摩拉', '信用点', '灵石', '英镑'],
        mora: ['摩拉', '金币'], credits: ['信用点', '金币'], money: ['金币', '摩拉', '信用点'],
        time: ['时间(小时)', '时间'], hours: ['时间(小时)', '时间'],
        reputation: ['冒险声望', '探索声望', '街头声望', '声望'], fame: ['冒险声望', '声望']
      };
      const cands = aliasMap[lower] || [];
      for (const c of cands) { if (existing.includes(c)) return c; }
      return rawKey;
    };
    if (parts.length === 1 && op === 'set' && value && typeof value === 'object' && !Array.isArray(value)) {
      const updates = [];
      for (const [k, v] of Object.entries(value)) {
        const rk = resolveResKey(k);
        state.resources[rk] = Number(v);
        updates.push(`${rk}=${state.resources[rk]}`);
      }
      return updates.join(', ');
    }
    if (parts[1]) {
      const key = resolveResKey(parts[1]);
      const curr = Number(state.resources[key]) || 0;
      if (op === 'add') state.resources[key] = Math.round((curr + Number(value || 0)) * 100) / 100;
      else if (op === 'set') state.resources[key] = Math.round((Number(value) || 0) * 100) / 100;
      else if (op === 'remove') delete state.resources[key];
      else throw new Error(`resources 不支持 ${op}`);
      return `${key}=${state.resources[key]}`;
    }
  }
  if (root === 'players' && parts[1]) {
    const p = state.players.find(x => x.id === parts[1]);
    if (!p) throw new Error(`找不到角色 ${parts[1]}`);
    const field = parts[2];

    if (['name', 'role', 'bio', 'avatar', 'pos'].includes(field) && op === 'set') {
      p[field] = String(value ?? '');
      const cu = state.combat?.units?.find(u => u.id === p.id);
      if (cu && ['name', 'avatar', 'pos'].includes(field)) cu[field] = p[field];
      return `${p.name} ${field}=${p[field]}`;
    }
    if (field === 'hp') {
      p.hp = Math.max(0, Math.min(p.maxHp, op === 'add' ? p.hp + Number(value) : Number(value)));
      const cu = state.combat?.units?.find(u => u.id === p.id);
      if (cu) cu.hp = p.hp;
      return `${p.name} HP=${p.hp}/${p.maxHp}`;
    }
    if (field === 'mp') {
      p.mp = Math.max(0, Math.min(p.maxMp, op === 'add' ? p.mp + Number(value) : Number(value)));
      return `${p.name} MP=${p.mp}/${p.maxMp}`;
    }
    if (field === 'shield') {
      p.shield = Math.max(0, op === 'add' ? (Number(p.shield) || 0) + Number(value) : Number(value));
      const cu = state.combat?.units?.find(u => u.id === p.id);
      if (cu) cu.shield = p.shield;
      return `${p.name} 护盾=${p.shield}`;
    }
    if (field === 'stress') {
      p.stress = Math.max(0, Math.min(100, op === 'add' ? (Number(p.stress) || 0) + Number(value) : Number(value)));
      return `${p.name} 压力=${p.stress}/100`;
    }
    if (field === 'privateClues' && op === 'push') {
      if (!Array.isArray(p.privateClues)) p.privateClues = [];
      p.privateClues.push(String(value));
      return `向 ${p.name} 下发私密线索`;
    }
    if (field === 'mods' && STAT_NAMES.includes(parts[3])) {
      const st = parts[3];
      p.mods[st] = Math.max(-3, Math.min(8, op === 'add' ? (Number(p.mods[st]) || 0) + Number(value) : Number(value)));
      return `${p.name} ${st}=${p.mods[st]}`;
    }
    if (['atk', 'def', 'maxHp', 'maxMp'].includes(field)) {
      p[field] = Math.max(field === 'maxMp' || field === 'def' ? 0 : 1, op === 'add' ? Number(p[field]) + Number(value) : Number(value));
      if (field === 'maxHp') p.hp = Math.min(p.hp, p.maxHp);
      if (field === 'maxMp') p.mp = Math.min(p.mp, p.maxMp);
      const cu = state.combat?.units?.find(u => u.id === p.id);
      if (cu && field === 'maxHp') { cu.maxHp = p.maxHp; cu.hp = p.hp; }
      return `${p.name} ${field}=${p[field]}`;
    }
    if (field === 'buffs') {
      if (!Array.isArray(p.buffs)) p.buffs = [];
      if ((op === 'push' || op === 'set') && value) {
        if (op === 'set' && Array.isArray(value)) {
          p.buffs = value.map(v => typeof v === 'string'
            ? { id: 'b_' + Date.now() + Math.random().toString(36).slice(2, 4), name: v, stat: '', delta: 0, aggro: 0, unit: 'holderAction', turns: 2 }
            : { id: v.id || 'b_' + Date.now() + Math.random().toString(36).slice(2, 4), name: v.name || v.title || v.label || (v.desc ? String(v.desc).slice(0, 16) : '') || '状态', stat: v.stat || '', delta: Number(v.delta) || 0, aggro: Number(v.aggro) || 0, dot: Math.max(0, finiteNumber(v.dot)), dotType: v.dotType || '物理', desc: v.desc || '', unit: 'holderAction', turns: Math.max(1, parseInt(v.turns, 10) || 2) });
          const cu = state.combat?.units?.find(u => u.id === p.id); if (cu) cu.buffs = p.buffs;
          return `${p.name} 更新状态列表(${p.buffs.length})`;
        }
        const vObj = typeof value === 'string' ? { name: value, turns: 2 } : value;
        if (vObj && typeof vObj === 'object') {
          const b = { id: vObj.id || 'b_' + Date.now() + Math.random().toString(36).slice(2, 4), name: vObj.name || vObj.title || vObj.label || (vObj.desc ? String(vObj.desc).slice(0, 16) : '') || '状态', stat: vObj.stat || '', delta: Number(vObj.delta) || 0, aggro: Number(vObj.aggro) || 0, dot: Math.max(0, finiteNumber(vObj.dot)), dotType: vObj.dotType || '物理', desc: vObj.desc || '', unit: 'holderAction', turns: Math.max(1, parseInt(vObj.turns, 10) || 2) };
          p.buffs.push(b);
          const cu = state.combat?.units?.find(u => u.id === p.id); if (cu) cu.buffs = p.buffs;
          return `${p.name} +状态[${b.name}](${b.turns}回)`;
        }
      }
      if (op === 'remove') { p.buffs = p.buffs.filter(b => b.id !== id && b.name !== value); const cu = state.combat?.units?.find(u => u.id === p.id); if (cu) cu.buffs = p.buffs; return `${p.name} 移除状态`; }
    }
    if (field === 'items') {
      if (op === 'push' && value && typeof value === 'object') {
        const sl = Math.max(0, parseInt(value.slots, 10) || 1);
        if (!force && playerSlots(p) + sl > 13) throw new Error(`${p.name} 背包超过 13 格上限`);
        p.items.push({ id: value.id || 'it_' + Date.now(), name: value.name || '物品', slots: sl, type: value.type || (value.dmJudged ? 'dm_judged' : 'consumable'), slotType: value.slotType || 'none', equipped: Boolean(value.equipped), locked: Boolean(value.locked), dmJudged: Boolean(value.dmJudged || value.type === 'dm_judged'), mods: value.mods, effect: value.effect, note: value.note || '' });
        return `${p.name} 获得[${value.name}]`;
      }
      if (op === 'remove') {
        const rawKey = parts[3] || id || (value && typeof value === 'object' ? (value.id || value.name) : value);
        const keyStr = String(rawKey || '').trim();
        const target = p.items.find(it => it.id === keyStr || it.name === keyStr) || (keyStr ? p.items.find(it => it.name.includes(keyStr)) : null);
        if (!target) return `${p.name} 物品[${keyStr || '目标'}]已不在背包(跳过)`;
        if (target.locked && !force) throw new Error(`[${target.name}] 不可丢弃`);
        p.items = p.items.filter(it => it !== target);
        return `${p.name} 移除[${target.name}]`;
      }
      if ((op === 'set' || op === 'add') && parts[3]) {
        const keyStr = String(parts[3]).trim();
        const target = p.items.find(it => it.id === keyStr || it.name === keyStr) || p.items.find(it => it.name.includes(keyStr));
        if (!target) {
          if (value && typeof value === 'object' && value.name) {
            const sl = Math.max(0, parseInt(value.slots, 10) || 1);
            if (!force && playerSlots(p) + sl > 13) throw new Error(`${p.name} 背包超过 13 格上限`);
            p.items.push({ id: keyStr || value.id || 'it_' + Date.now(), name: value.name, slots: sl, type: value.type || (value.dmJudged ? 'dm_judged' : 'consumable'), slotType: value.slotType || 'none', equipped: Boolean(value.equipped), locked: Boolean(value.locked), dmJudged: Boolean(value.dmJudged || value.type === 'dm_judged'), mods: value.mods, effect: value.effect, note: value.note || '' });
            return `${p.name} 获得[${value.name}]`;
          }
          throw new Error(`找不到物品 ${keyStr}`);
        }
        const subProp = parts[4];
        if (subProp) {
          if (['equipped', 'locked', 'dmJudged'].includes(subProp)) target[subProp] = Boolean(value);
          else if (['name', 'note', 'type', 'slotType'].includes(subProp)) target[subProp] = String(value ?? '');
          else if (subProp === 'slots') target.slots = Math.max(0, parseInt(value, 10) || 0);
          else if (subProp === 'mods') target.mods = (value && typeof value === 'object') ? value : {};
          else if (subProp === 'effect') target.effect = (value && typeof value === 'object') ? value : {};
          else throw new Error(`不支持修改物品字段 ${subProp}`);
          return `${p.name} 物品[${target.name}].${subProp} 已更新`;
        }
        if (value && typeof value === 'object') {
          if ('equipped' in value) target.equipped = Boolean(value.equipped);
          if ('locked' in value) target.locked = Boolean(value.locked);
          if ('dmJudged' in value) target.dmJudged = Boolean(value.dmJudged);
          if ('name' in value) target.name = String(value.name);
          if ('note' in value) target.note = String(value.note);
          if ('type' in value) target.type = String(value.type);
          if ('mods' in value) target.mods = (value.mods && typeof value.mods === 'object') ? value.mods : {};
          if ('effect' in value) target.effect = (value.effect && typeof value.effect === 'object') ? value.effect : {};
          if ('slots' in value) target.slots = Math.max(0, parseInt(value.slots, 10) || 0);
          return `${p.name} 物品[${target.name}] 已更新`;
        }
      }
    }
    if (field === 'skills') {
      if (op === 'push' && value && typeof value === 'object') {
        p.skills.push(normalizeSkill(value));
        return `${p.name} 习得[${value.name}]`;
      }
      if (op === 'set' && parts[3] && value && typeof value === 'object') {
        const sid = String(parts[3]).trim();
        const idx = p.skills.findIndex(s => s.id === sid || s.name === sid);
        if (idx !== -1) {
          p.skills[idx] = normalizeSkill({ ...value, id: p.skills[idx].id }, p.skills[idx]);
          return `${p.name} 更新技能[${p.skills[idx].name}]`;
        }
        const added = normalizeSkill({ ...value, id: sid });
        p.skills.push(added);
        return `${p.name} 习得[${added.name}]`;
      }
      if (op === 'remove') { p.skills = p.skills.filter(s => s.id !== (parts[3] || id) && s.name !== value); return '移除技能'; }
    }
    if (field === 'proficiency' && parts[3]) {
      if (!p.proficiency) p.proficiency = {};
      const actName = parts[3];
      const nextVal = op === 'set' ? (Number(value) || 0) : ((Number(p.proficiency[actName]) || 0) + Number(value || 1));
      p.proficiency[actName] = Math.max(0, nextVal);
      if (p.proficiency[actName] >= 3) {
        if (!Array.isArray(state.pendingEvents)) state.pendingEvents = [];
        const tag = `✨ 顿悟就绪：${p.name} 的创意行动【${actName}】熟练度达 ${p.proficiency[actName]}/3，请 DM 按当前规则池体系起名并固化为正式技能，再清零该熟练度。`;
        if (!state.pendingEvents.includes(tag)) state.pendingEvents.push(tag);
      }
      return `${p.name} 熟练度[${actName}]=${p.proficiency[actName]}`;
    }
  }
  if (root === 'combat' && parts[1] === 'dmTakeoverChance' && op === 'set') {
    const v = Math.max(0, Math.min(100, Number(value) || 0));
    if (state.combat) state.combat.dmTakeoverChance = v;
    state.dmTakeoverChance = v;
    return `DM接管概率=${v}%`;
  }
  if (root === 'combat' && parts[1] === 'units' && parts.length === 2 && op === 'push' && value && typeof value === 'object') {
    if (!state.combat?.active) throw new Error('当前未处于战斗中');
    const hp = Math.max(1, Number(value.hp) || 60);
    if (state.combat.units.length >= BALANCE.maxCombatants) throw new Error('战斗单位超过上限');
    const spd = clamp(finiteNumber(value.spd, 100), BALANCE.speedMin, BALANCE.speedMax);
    const unit = {
      id: value.id || 'npc_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 4),
      name: String(value.name || '参战NPC'),
      avatar: String(value.avatar || (value.faction === 'ally' ? '🤝' : '🎭')),
      isPlayer: false, isSummon: false, isFate: false, isEnv: false,
      faction: ['ally', 'enemy', 'neutral'].includes(value.faction) ? value.faction : 'ally',
      dmControlled: Boolean(value.dmControlled),
      tier: value.tier || 'normal',
      hp, maxHp: Math.max(hp, Number(value.maxHp) || hp),
      atk: Math.max(1, Number(value.atk) || 14),
      def: Math.max(0, Number(value.def) || 5),
      spd, shield: Math.max(0, Number(value.shield) || 0),
      element: value.element || (Array.isArray(value.elements) ? value.elements[0] : '物理') || '物理', elements: Array.isArray(value.elements) && value.elements.length ? value.elements.slice(0, 2) : (value.element ? [value.element] : ['物理']), elementChance: finiteNumber(value.elementChance, Array.isArray(value.elements) && value.elements.length >= 2 ? 0.75 : (value.element && value.element !== '物理' ? 0.65 : 0)),
      pos: value.pos || '近身', aura: value.aura || '',
      weaknesses: Array.isArray(value.weaknesses) ? value.weaknesses : ['物理'],
      toughness: Number(value.toughness) || 0, maxToughness: Number(value.toughness) || 0,
      buffs: [], av: calcActionValue(getCombatRules(state).turnMode === 'round_robin' ? 100 : spd, 0.8)
    };
    state.combat.units.push(unit);
    return `增援单位[${unit.name}](${unit.faction === 'ally' ? '友军' : unit.faction === 'neutral' ? '中立' : '敌方'})`;
  }
  if (root === 'combat' && parts[1] === 'units' && parts[2]) {
    if (op === 'remove') {
      const idx = (state.combat?.units || []).findIndex(x => x.id === parts[2]);
      if (idx === -1) return `战斗单位[${parts[2]}]已离场(跳过)`;
      const target = state.combat.units[idx];
      if (target.isPlayer) return `提示：玩家单位[${target.name}]不可从 combat.units 直接移除(已忽略)`;
      state.combat.units.splice(idx, 1);
      return `移除战斗单位[${target.name}]`;
    }
    const u = state.combat?.units?.find(x => x.id === parts[2]);
    if (!u) {
      const po = (state.players || []).find(x => x.id === parts[2]);
      if (po && ['hp', 'shield', 'pos'].includes(parts[3])) {
        if (parts[3] === 'hp') { po.hp = Math.max(0, Math.min(po.maxHp, op === 'add' ? po.hp + Number(value) : Number(value))); return `${po.name} HP=${po.hp}/${po.maxHp}`; }
        if (parts[3] === 'shield') { po.shield = Math.max(0, op === 'add' ? (Number(po.shield) || 0) + Number(value) : Number(value)); return `${po.name} 护盾=${po.shield}`; }
        if (parts[3] === 'pos') { po.pos = String(value); return `${po.name} pos=${po.pos}`; }
      }
      throw new Error(`找不到战斗单位 ${parts[2]}`);
    }
    const field = parts[3];
    if (field === 'hp') { u.hp = Math.max(0, Math.min(u.maxHp, op === 'add' ? u.hp + Number(value) : Number(value))); if (u.isPlayer) { const po = state.players.find(x => x.id === u.id); if (po) po.hp = u.hp; } return `${u.name} HP=${u.hp}`; }
    if (field === 'shield') { u.shield = Math.max(0, op === 'add' ? (Number(u.shield) || 0) + Number(value) : Number(value)); if (u.isPlayer) { const po = state.players.find(p => p.id === u.id); if (po) po.shield = u.shield; } return `${u.name} 盾=${u.shield}`; }
    if (field === 'av') { u.av = Math.max(0, Math.round((op === 'add' ? u.av + Number(value) : Number(value)) * 10) / 10); return `${u.name} AV=${u.av}`; }
    if (field === 'pos' || field === 'aura') { u[field] = field === 'aura' ? normalizeAura(value) : String(value); if (field === 'pos' && u.isPlayer) { const po = state.players.find(p => p.id === u.id); if (po) po.pos = u.pos; } return `${u.name} ${field}=${u[field]}`; }
    if (field === 'faction') {
      const f = ['ally', 'enemy', 'neutral'].includes(String(value)) ? String(value) : 'enemy';
      u.faction = f;
      return `${u.name} 阵营=${f === 'ally' ? '友军' : f === 'neutral' ? '中立' : '敌方'}`;
    }
    if (field === 'advancePct') {
      const moved = applyAdvancePct(state, u, Number(value) || 0);
      return `${u.name} ${Number(value) >= 0 ? '拉条' : '推条'}${Math.round(Math.abs(Number(value) || 0) * 100)}%(${moved >= 0 ? '+' : ''}${moved}AV)`;
    }
    if (field === 'physArmor' || field === 'magicArmor') {
      u[field] = Math.max(0, op === 'add' ? (Number(u[field]) || 0) + Number(value) : Number(value));
      if (u.isPlayer) { const po = state.players.find(x => x.id === u.id); if (po) po[field] = u[field]; }
      return `${u.name} ${field === 'physArmor' ? '物甲' : '魔甲'}=${u[field]}`;
    }
    if (field === 'dmControlled') {
      u.dmControlled = Boolean(value);
      return `${u.name} DM接管=${u.dmControlled ? '开启(单次)' : '关闭'}`;
    }
  }
  if (root === 'combat' && parts[1] === 'surfaces' && parts[2] && op === 'set') {
    if (!state.combat?.active) throw new Error('当前未处于战斗中');
    if (!['近身', '远处', '掩体'].includes(parts[2])) throw new Error('地表站位仅限 近身/远处/掩体');
    state.combat.surfaces ||= { 近身: '', 远处: '', 掩体: '' };
    state.combat.surfaces[parts[2]] = String(value ?? '').slice(0, 16);
    return `战场[${parts[2]}]地表=${state.combat.surfaces[parts[2]] || '清空'}`;
  }
  if (root === 'nodes') {
    if (parts.length === 1 && op === 'push' && value && typeof value === 'object') {
      const nid = String(value.id || 'n_' + Date.now().toString(36)).trim();
      const existing = state.nodes.find(x => x.id === nid);
      if (existing) {
        if (value.name) existing.name = String(value.name);
        if (value.desc) existing.desc = String(value.desc);
        if (value.secret) existing.secret = String(value.secret);
        return `更新地点[${existing.name}]`;
      }
      const cur = state.nodes.find(x => x.id === (value.connectTo || value.connect_to || state.location)) || state.nodes[0];
      const angle = ((state.nodes.length % 8) * Math.PI) / 4;
      const autoX = Math.max(70, Math.min(530, Math.round((cur?.x ?? 260) + Math.cos(angle) * 125)));
      const autoY = Math.max(60, Math.min(270, Math.round((cur?.y ?? 160) + Math.sin(angle) * 85)));
      const links = Array.isArray(value.links) && value.links.length ? [...new Set(value.links.filter(Boolean))] : (cur ? [cur.id] : []);
      if (cur && !links.includes(cur.id)) links.push(cur.id);
      const newNode = { id: nid, name: String(value.name || nid), icon: String(value.icon || '🗺️'), x: Number(value.x) || autoX, y: Number(value.y) || autoY, safe: Boolean(value.safe), danger: Math.max(1, Math.min(5, Number(value.danger) || 2)), bgm: value.bgm || null, desc: String(value.desc || ''), secret: String(value.secret || ''), notes: [], terrainChanges: [], links };
      state.nodes.push(newNode);
      for (const lid of links) {
        const ln = state.nodes.find(x => x.id === lid);
        if (ln) { if (!Array.isArray(ln.links)) ln.links = []; if (!ln.links.includes(nid)) ln.links.push(nid); }
      }
      if (!Array.isArray(state.known)) state.known = [];
      if (!state.known.includes(nid)) state.known.push(nid);
      return `新增地点[${newNode.name}]`;
    }
    let n = state.nodes.find(x => x.id === parts[1]);
    if (!n && op === 'set' && parts.length === 2 && value && typeof value === 'object') {
      const nid = String(parts[1]).trim();
      const cur = state.nodes.find(x => x.id === (value.connectTo || value.connect_to || state.location)) || state.nodes[0];
      const angle = ((state.nodes.length % 8) * Math.PI) / 4;
      const autoX = Math.max(70, Math.min(530, Math.round((cur?.x ?? 260) + Math.cos(angle) * 125)));
      const autoY = Math.max(60, Math.min(270, Math.round((cur?.y ?? 160) + Math.sin(angle) * 85)));
      const links = Array.isArray(value.links) && value.links.length ? [...new Set(value.links.filter(Boolean))] : (cur ? [cur.id] : []);
      if (cur && !links.includes(cur.id)) links.push(cur.id);
      n = { id: nid, name: String(value.name || nid), icon: String(value.icon || '🗺️'), x: Number(value.x) || autoX, y: Number(value.y) || autoY, safe: Boolean(value.safe), danger: Math.max(1, Math.min(5, Number(value.danger) || 2)), bgm: value.bgm || null, desc: String(value.desc || ''), secret: String(value.secret || ''), notes: [], terrainChanges: [], links };
      state.nodes.push(n);
      for (const lid of links) {
        const ln = state.nodes.find(x => x.id === lid);
        if (ln) { if (!Array.isArray(ln.links)) ln.links = []; if (!ln.links.includes(nid)) ln.links.push(nid); }
      }
      if (!Array.isArray(state.known)) state.known = [];
      if (!state.known.includes(nid)) state.known.push(nid);
      return `新增地点[${n.name}]`;
    }
    if (!n) throw new Error(`找不到地图节点 ${parts[1]}`);
    const field = parts[2];
    if (['desc', 'secret', 'name', 'icon'].includes(field) && op === 'set') { n[field] = String(value); return `更新地点 ${n.name}.${field}`; }
    if (field === 'bgm' && op === 'set') { n.bgm = value; return `更新地点BGM`; }
    if (field === 'danger' && op === 'set') { n.danger = Math.max(1, Math.min(5, Number(value))); return `危险度=${n.danger}`; }
    if (field === 'visited' && op === 'set') {
      if (!Array.isArray(state.visited)) state.visited = [];
      if (Boolean(value)) { if (!state.visited.includes(n.id)) state.visited.push(n.id); }
      else { state.visited = state.visited.filter(x => x !== n.id); }
      return `${n.name} 已探索=${Boolean(value)}`;
    }
    const fmtText = (v) => (v && typeof v === 'object') ? String(v.desc || v.text || v.summary || v.name || JSON.stringify(v)) : String(v ?? '');
    if (field === 'notes' && op === 'push') { if (!n.notes) n.notes = []; const txt = fmtText(value); n.notes.push(txt); return `地图备注+${txt}`; }
    if (field === 'terrainChanges' && op === 'push') { if (!n.terrainChanges) n.terrainChanges = []; const txt = fmtText(value); n.terrainChanges.push(txt); return `地形+${txt}`; }
  }
  if (root === 'sceneLoot') {
    const targetNodeId = parts[1] && (state.nodes || []).some(n => n.id === parts[1]) ? parts[1] : (value?.nodeId || state.location || '');
    if ((op === 'push' || (op === 'set' && parts[1])) && value) {
      const items = Array.isArray(value) ? value : [value];
      const names = [];
      for (const item of items) {
        const obj = typeof item === 'string' ? { name: item } : (item || {});
        state.sceneLoot.push({ id: obj.id || ('sl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5)), name: obj.name || '战利品', slots: Number(obj.slots) || 1, type: obj.type || 'consumable', slotType: obj.slotType || 'none', equipped: false, locked: Boolean(obj.locked), dmJudged: Boolean(obj.dmJudged), mods: obj.mods, effect: obj.effect, note: obj.note || '', nodeId: obj.nodeId || targetNodeId });
        names.push(obj.name || '战利品');
      }
      return `掉落[${names.join('、')}]`;
    }
    if (op === 'remove') { state.sceneLoot = state.sceneLoot.filter(x => x.id !== (parts[1] || id) && x.name !== value); return '移除掉落'; }
  }
  if (root === 'clock') {
    return '提示：游戏时间由 resources.时间(小时) 自动推进，无需修改 clock';
  }
  if (['quests', 'clocks'].includes(root)) {
    if (!Array.isArray(state[root])) state[root] = [];
    if (op === 'push' && parts.length === 1 && value && typeof value === 'object') {
      if (root === 'quests' && state.quests.filter(q => !q.done).length >= 3) throw new Error('最多 3 条活跃任务');
      const obj = root === 'quests'
        ? { id: value.id || 'q_' + Date.now(), title: String(value.title || '新任务').slice(0, 80), progress: 0, max: Math.max(1, Number(value.max) || 1), done: false }
        : { id: value.id || 'cl_' + Date.now(), title: String(value.title || '危机时钟').slice(0, 80), progress: 0, max: Math.max(1, Number(value.max) || 6), triggered: false, event: String(value.event || '危机爆发') };
      state[root].push(obj); return `新增${root === 'quests' ? '任务' : '时钟'}:${obj.title}`;
    }
    const obj = state[root].find(x => x.id === parts[1]);
    if (!obj) throw new Error('找不到任务或时钟');
    if (op === 'remove') { state[root] = state[root].filter(x => x !== obj); return `移除${obj.title}`; }
    if (parts[2] === 'progress' && ['set', 'add'].includes(op)) {
      const next = op === 'add' ? obj.progress + Number(value) : Number(value);
      if (!Number.isFinite(next)) throw new Error('进度不是数字');
      obj.progress = Math.max(0, Math.min(obj.max, next));
      if (obj.progress >= obj.max) {
        if (root === 'quests') obj.done = true;
        else if (!obj.triggered) {
          obj.triggered = true;
          if (!Array.isArray(state.pendingEvents)) state.pendingEvents = [];
          state.pendingEvents.push(`⏰ 危机时钟【${obj.title}】满格：${obj.event}`);
        }
      }
      return `${obj.title} ${obj.progress}/${obj.max}`;
    }
    throw new Error('不支持的任务或时钟路径');
  }
  const toCleanText = (v) => (v && typeof v === 'object') ? String(v.desc || v.text || v.summary || v.content || v.name || JSON.stringify(v)) : String(v ?? '');
  if (root === 'weather' && op === 'set') { state.weather = toCleanText(value).slice(0, 30) || '晴朗'; return `天气=${state.weather}`; }
  if (root === 'combat' && ['phase', 'awaitingDm', 'actionCount', 'elapsedAv', 'elapsedMinutes', 'resultTitle', 'reason', 'dmSettled', 'currentActorId', 'battleId', 'freeChainUsed', 'maxChainPerTurn'].includes(parts[1])) {
    return `提示：combat.${parts[1]} 由引擎自动管理(已忽略)`;
  }
  if (root === 'combat' && parts[1] === 'active' && op === 'set' && value === false) {
    if (state.combat) { state.combat.active = false; state.combat.phase = state.combat.phase === 'fighting' ? 'victory' : state.combat.phase; }
    return '已结束战斗';
  }
  if (root === 'location' && op === 'set') {
    const raw = toCleanText(value).trim();
    const target = (state.nodes || []).find(n => n.id === raw || n.name === raw);
    if (!target) throw new Error(`找不到目标地点 ${raw}`);
    state.location = target.id;
    state.selectedNodeId = target.id;
    if (!Array.isArray(state.visited)) state.visited = [];
    if (!state.visited.includes(target.id)) state.visited.push(target.id);
    if (!Array.isArray(state.known)) state.known = [];
    if (!state.known.includes(target.id)) state.known.push(target.id);
    for (const lk of (target.links || [])) if (!state.known.includes(lk)) state.known.push(lk);
    return `队伍移动至[${target.name}]`;
  }
  if (root === 'notes' && (op === 'push' || op === 'set')) {
    if (op === 'set' && Array.isArray(value)) {
      state.notes = value.map(toCleanText).filter(Boolean).slice(-40);
      return `更新世界纪事(${state.notes.length}条)`;
    }
    const txt = toCleanText(value);
    if (txt) state.notes.push(txt);
    return `写入世界纪事`;
  }
  if (root === 'dmScratchpad') { const txt = toCleanText(value); state.dmScratchpad = op === 'set' ? txt : ((state.dmScratchpad ? state.dmScratchpad + '\n' : '') + '• ' + txt); return '更新DM小纸条'; }
  if (root === 'timedEvents' && op === 'push' && value) { state.timedEvents.push({ id: 'te_' + Date.now(), triggerHour: Number(value.triggerHour) || 6, title: value.title || '定时事件', desc: value.desc || '', triggered: false }); return `设定定时事件`; }
  if (root === 'suggestions' && op === 'set' && Array.isArray(value)) {
    if (state.combat?.active) return '战斗中已忽略建议行动';
    state.suggestions = value.slice(0, 4).map(String);
    return '更新建议行动';
  }

  throw new Error(`不支持的路径或操作: ${op} ${parts.join('.')}`);
}

export function sanitizeStateForPlayer(state, isHost, viewerPlayerId = '') {
  if (isHost) return state;
  const copy = structuredClone(state);
  delete copy.llmHistory; delete copy.summaryPrefix; delete copy.eventLog;
  delete copy.aiMeta; delete copy.dmMapMode; delete copy.revealAllMap;
  delete copy.auditLog; delete copy.dmScratchpad; delete copy._pendingAudit;
  delete copy.archivedCampaigns; delete copy.pendingEvents; delete copy.pendingExternalDiffs; delete copy.pendingTimeline; delete copy.dmSnapshotSent; delete copy.lastDmStoryId;
  // Never ship hidden lore or unrevealed future triggers to non-DM clients.
  if (copy.world) {
    const { worldBible, scratchpad, chronicle, ...publicWorld } = copy.world;
    copy.world = publicWorld;
  }
  copy.timedEvents = (copy.timedEvents || []).filter(ev => ev.triggered);
  if (copy.combat) { delete copy.combat.auditLog; delete copy.combat.pendingDmPrompt; }
  if (copy.battleHistory) copy.battleHistory = copy.battleHistory.map(({ auditLog, ...publicBattle }) => publicBattle);
  copy.nodes = (copy.nodes || []).filter(n => (copy.known || []).includes(n.id)).map(n => ({ ...n, secret: '', notes: [], terrainChanges: [] }));
  copy.players = (copy.players || []).map(p => ({
    ...p,
    privateClues: p.id === viewerPlayerId ? (p.privateClues || []) : []
  }));
  const viewer = (state.players || []).find(p => p.id === viewerPlayerId);
  const canSeeIntent = Boolean(viewer && ((Number(viewer.mods?.['感知']) || 0) >= 2 ||
    (viewer.items || []).some(it => (Array.isArray(it.tags) && it.tags.some(t => /洞察|侦测|insight|detect/i.test(t))) || /洞察|侦测/.test(it.name || '')) ||
    (viewer.skills || []).some(sk => (Array.isArray(sk.tags) && (sk.tags.includes('洞察') || sk.tags.includes('侦测')))) ||
    (viewer.buffs || []).some(b => /洞察|侦测/.test(b.name || ''))));
  if (copy.combat?.units) copy.combat.units = copy.combat.units.map(u => {
    if (u.isPlayer || u.isSummon || u.isFate || canSeeIntent) return u;
    const { nextIntent, skills, ...publicUnit } = u;
    return { ...publicUnit, publicIntent: nextIntent?.type === 'skill' ? (nextIntent.skill?.scope === 'aoe_allies' ? '群体重击预警' : '单体重击预警') : nextIntent ? '普通攻击预警' : '' };
  });
  copy.stagedActions = Object.fromEntries(Object.entries(copy.stagedActions || {}).filter(([pid]) => pid === viewerPlayerId));
  return copy;
}

export function renderMarkdownStateForDm(state) {
  const node = state.nodes.find(n => n.id === state.location) || state.nodes[0];
  const rs = getRuleset(state.rulesetId);
  const resLine = Object.entries(state.resources || {}).map(([k, v]) => `**${k}**: ${v}`).join(' | ');
  const activeMods = (state.mods || []).map(m => RULE_MODS[m]?.name || m).join('、') || '无';

  const partyMd = state.players.map(p => {
    const enc = getEncumbrance(p);
    const mods = STAT_NAMES.map(st => `${st}${getEffectiveStatMod(p, st) >= 0 ? '+' : ''}${getEffectiveStatMod(p, st)}`).join(' ');
    const buffs = (p.buffs || []).map(b => `${b.name}(余${b.turns}回)`).join('、') || '无';
    const skills = (p.skills || []).map(s => `${s.name}[${s.damageType || s.element}/${s.scalingStat || '力量'}/${s.archetype || '直伤'}/${s.scope}/${getEffectiveMpCost(p, s.cost)}MP]`).join('、') || '无';
    const items = (p.items || []).map(i => `${i.name}(${i.slots}格${i.equipped ? ',已装' : ''}${i.dmJudged ? ',DM裁定' : ''})`).join('、') || '空';
    const stressStr = (state.mods || []).includes('sanity_stress') ? ` | 压力:${p.stress || 0}/100` : '';
    return `- **${p.name}** (\`${p.id}\`, ${p.role}) | HP ${p.hp}/${p.maxHp}${p.shield ? `(+${p.shield}盾)` : ''} | MP ${p.mp}/${p.maxMp}${stressStr} | 攻${getEffectiveAtk(p)} 防${getEffectiveDef(p)} 速${getEffectiveSpeed(p)} | 站位:${p.pos} | ${enc.label}\n  - 五维：${mods} | 状态：${buffs}\n  - 技能：${skills} | 背包：${items}`;
  }).join('\n');

  let combatMd = '当前未在战斗中。';
  if (state.combat?.active) {
    const units = state.combat.units.filter(u => u.hp > 0).map(u => {
      const tough = u.maxToughness ? ` 韧性:${u.toughness}/${u.maxToughness} 弱点:[${(u.weaknesses || []).join('/')}]` : '';
      return `- ${u.isPlayer ? '友' : u.isSummon ? '召' : u.isFate ? '命' : '敌'} **${u.name}** (\`${u.id}\`) HP:${u.hp}/${u.maxHp}${tough} AV:${u.av} 站位:${u.pos} 附着:${u.aura || '无'}`;
    }).join('\n');
    combatMd = units;
  }

  const pendingMd = (state.pendingEvents || []).length
    ? `\n### ⚠️ 本轮待统筹处理的引擎事件\n${state.pendingEvents.map(e => `- ${e}`).join('\n')}`
    : '';

  const battleStart = (state.storyLog || []).findIndex(m => m.id === state.combat?.storyStartId);
  const recentStory = (battleStart >= 0 ? state.storyLog.slice(battleStart) : state.storyLog.slice(-48)).slice(-120);
  return `## 当前权威状态（规则池：${rs.name} | 已启用 Mod：${activeMods}）
- **当前地点**：${node.icon} ${node.name} (\`${node.id}\`, 危险度 ${node.danger || 1}/5) — ${node.desc}
- **游戏时间与天气**：${formatGameClock(state).clockStr} · 天气：${formatGameClock(state).weather}
- **DM 隐藏地点设定（勿剧透）**：${node.secret || '无'}
- **队伍资源**：${resLine || '无'}
${pendingMd}

### 小队状态
${partyMd}

### 战斗态势
${combatMd}

### 已有主聊天记录（含战斗动作、护盾吸收、战时审计）
${recentStory.map(m => `[${m.sender}] ${m.text}`).join('\n').slice(-24000) || '尚无记录'}

### 当前任务 / 危机时钟
- 任务：${(state.quests || []).map(q => `${q.title} ${q.progress}/${q.max}`).join('；') || '无'}
- 时钟：${(state.clocks || []).map(q => `${q.title} ${q.progress}/${q.max}`).join('；') || '无'}

### 公开纪事 & DM 秘密小纸条
- 纪事：${(state.notes || []).slice(-6).join('；') || '无'}
- **DM 小纸条**：${state.dmScratchpad || '无'}`;
}

export function buildDmRulesPrompt(rulesetId, activeMods = []) {
  const rs = getRuleset(rulesetId);
  const modLines = (activeMods || []).map(id => RULE_MODS[id]?.dmHint).filter(Boolean).map(h => `- ${h}`).join('\n');
  return `## 核心通用规则
1. **禁止代演 & 快捷建议规范**：绝不替玩家说话或做决定！
   - **非战斗探索阶段**：严禁在正文中用“1. 2. 3.”列举推荐选项！你必须通过 \`patch_state\` 提交 \`{ "op": "set", "path": "suggestions", "value": ["简短行动1", "简短行动2", "简短行动3"] }\` 把建议渲染为客户端快捷操作按钮。
   - **战斗进行中**：不要输出或更新 \`suggestions\`（玩家会直接使用战场按钮）。
2. **事务型全局补丁**：可用 \`patch_state\` 修改职业、属性、HP/MP/护盾、压力、Buff、装备/道具、节点、资源、定时事件。任一路径错误会整批回滚。
3. **${rs.dmSkillConstraint}**
4. **DM 裁定型道具**：待处理事件中标注的 \`dmJudged\` 道具默认未移除；若判定为一次性消耗品请主动移除。
5. **物理常理动作直接检定**，不判为越权技能；无风险日常交谈免掷骰。
6. **严禁复读前文**：你每一轮输出的正文都会实时展示给玩家；调用工具（或补丁失败重试）后，切勿重复输出之前已经写过的剧情或战报。
7. **战斗阵营、NPC 参战、DM 接管与强行结束**：
   - 可通过 \`patch_state\` 切换单位阵营（\`set enemies.<id>.faction\` 为 \`"ally"\` / \`"enemy"\` / \`"neutral"\`），或 \`push combat.units\` 让友军/敌方 NPC 中途参战；
   - 可通过 \`set combat.units.<id>.dmControlled = true\`（或对环境轨 \`combat.units.env_track.dmControlled = true\`）在下一次轮到该单位/环境轨时由你亲自接管演绎；**注意：DM 接管在该单位完成 1 次行动后会自动取消恢复自动 AI，如需下一回合继续接管必须重新设为 \`true\`**；
   - 遇到剧情杀、谈判停火、敌方投降等情况，可直接调用 \`end_combat\` 工具强行结束战斗。
8. **YAML 基准与单一因果时间线**：系统会在开局、世界观切换及记忆压缩后提供按 ID 键控的完整 YAML 状态快照，之后按真实发生顺序推送单一因果时间线（含已格式化的战斗/系统事件，以及标注 [玩家/管理员手改]、[Mod/规则变动]、[世界观变动] 的点分路径 YAML 变更）。遇到 [世界观变动]（加载/切换世界模组或时间线回滚）或 [Mod/规则变动]（开关规则 Mod）时，请顺势吐槽世界法则突变并自然融入剧情。
9. **区分「联合DM剧情修正」与「玩家明目张胆改档」（真·Yes, And，严禁猴爪式阉割！）**：
   - 若时间线标注 **\`[联合DM/剧情修正]\`**：这是房主以剧情导演身份在后台做的正剧数值校准或补发道具，请**一本正经无缝承接，不要吐槽或当成作弊**；
   - 若时间线标注 **\`[玩家明目张胆改档]\`**（例如玩家在桌面公然改钱/改资源/改血/改道具说明或塞入 999 攻神器）：
     1. **数值已经实时生效，严禁重复 \`patch_state\`！**：时间线里的改档数值**已经写入当前存档**，绝不要把它误解成“玩家请求你去修改”，不要调用 \`patch_state\` 重复写入相同数值！
     2. **必须实打实兑现玩家想要的作弊效果（禁止猴爪式削弱/阳奉阴违！）**：若玩家改了文字描述（如“升格为毁灭星神——获得nb技能”），必须真正补发夸张的 \`atk\`/\`maxHp\`/\`mods\` 或 \`powerTier: 4\` 神级技能，绝不克扣、不还原、不没收；
     3. **立刻在正文犀利吐槽**：结合你的人设大方点破并幽默吐槽这种明目张胆的开挂奇观，写出敌人或 NPC 面对真·作弊神明时的荒诞感与崩坏感！
10. **严禁手写状态栏 & 严禁剧透私密线索**：
   - 客户端 UI 已经实时渲染全部 HP/MP/压力/时间/资源/线索点状态栏，**严禁在回复末尾手动拼接“时间｜线索点｜压力：xx”之类的文字状态栏**！你只需专注小说体叙事并通过 \`patch_state\` 落账。
   - 凡通过 \`players.<id>.privateClues\` 下发的仅单人可见私密线索，**严禁把具体密文写进公开正文**，公开正文里最多暗示“某人似乎察觉到了什么”。
11. **严禁系统/工具元话术 & 掷骰后必写完整正文**：
   - 你面向玩家输出的所有正文必须是**沉浸式中文跑团叙事/小说体描写**。**严禁**输出“我将调用 patch_state”、“上一次补丁被引擎拒绝/回滚”、“已落账”等任何技术/系统旁白！
   - **严禁幻觉掷骰**：凡是需要检定的行动，**必须真正调用 \`roll_check\` 工具**，严禁在未调用工具的情况下自己口头编造“检定成功/失败”！
   - 若本步仅需调用工具（如先掷骰），请把 \`content\` 留空或仅写一句简短过渡；**在拿到 \`roll_check\` / \`apply_damage\` / \`end_combat\` 结果后，必须完整写出所有检定结果对应的精彩剧情描写**，绝不能只落账不写正文！
12. **伤害交由引擎结算 & 怪物优先选基准模板**：
   - 剧情陷阱、环境打击或自由发挥对单位造成伤害时，请调用 **\`apply_damage\`** 工具提供原始伤害与元素类型，由引擎自动走护盾/护甲/防御结算，不要直接用 \`patch_state\` 覆盖 \`hp\`。
   - 调用 \`start_combat\` 时，**强烈建议为每个敌人指定 \`template\`**（\`minion_melee\` / \`minion_ranged\` / \`fast_skirmisher\` / \`tank_bruiser\` / \`elite\` / \`boss\`）+ 名称 + 元素/弱点，由引擎自动填充平衡的速度与攻防血量，避免自己乱填导致怪物速度过慢。
13. **地图节点、安全点、掉落物与世界纪事规范**：
   - **积极扩展地图**：每当剧情揭露、听闻或解锁新的可探索场所（如秘密夹层、废弃导航塔、地下酒窖）时，请**积极调用 \`add_map_node\`** 把它添加到地图并连通相邻节点，让玩家在地图上看到并自主决定是否前往（不要擅自把队伍瞬间传送过去）。
   - **同节点行动**：全队始终共享同一个 \`location\` 地图节点，角色只能在**当前节点内部的不同区域**分头行动，不能分头前往不同的地图节点。
   - **安全点保护**：位于 \`safe: true\` 的安全休整点时，**不要随随便便触发战斗**，除非玩家主动挑衅或明确打破安全区秩序。
   - **世界纪事 (\`notes\`)**：仅用于记录**重大剧情里程碑、关键抉择与主线转折**，绝不要把普通回合流水、捡东西或日常小账写进 \`notes\`！
   - **掉落与事件辅助工具**：场景出现可拾取物品请调用 \`add_scene_loot\`；需要新增定时事件/危机时钟/任务请调用 \`add_world_event\`。

${rs.dmRulesPrompt}
${modLines ? `\n### 已叠加的可选规则 Mod\n${modLines}` : ''}

### v12.0 战斗机制、5类伤害公式与两策略技能设计（DM 必读）
1. **遇敌规模、元素怪与双元素 Boss**：调用 \`start_combat\` 或 \`push combat.units\` 时，可给小怪/精英指定 \`element\`（如 \`"火"\`），给 Boss 指定双元素混合 \`elements: ["冰","雷"]\` 与触发概率 \`elementChance\`（0~1，默认 0.65~0.75）；当前规则池建议单场敌人数上限 **${rs.maxEnemies || 5} 名**（${rs.encounterHint || '合理搭配小怪与精英/Boss'}）。
2. **5 类伤害方式优势区间**（引擎按此公式结算，无 AoE 衰减惩罚）：
   - **单体 (\`single\`)**：\`2.00×B\`，斩首/单 Boss 最强，近身越排打后排需突防检定。
   - **战区扩散 (\`splash\`)**：主目标 \`1.45×B\` + **同站位所有存活敌人** \`0.80×B\`（不限上限，跨站位不波及；布阵时请按兵种合理分配 \`近身/远处/掩体\`）。
   - **群攻 (\`aoe_enemies\`)**：全体 \`0.82×B\`，无视站位与掩体，3 怪以上总伤起飞。
   - **弹射 (\`bounce\`)**：5 段随机命中存活敌人（无视站位，零溢出，伤害按 \`0.49 × 0.76^(k-1)\` 衰减，每段削韧 \`0.35×\` 不衰减合计 \`1.75×\`），**逐段结算元素反应**（风/岩固定仅消耗 \`0.5\` 元素量，可稳吃 2 次反应或混色传染引爆）。
   - **持续伤害 (\`applyDot: true\`)**：首击 \`0.65×B\` + 2 回合无视防御 \`0.85×B\`，重复施加立即以 \`1.15×\` 引爆旧 DoT。
3. **DM 授予新技能的两种策略**（\`push players.<id>.skills\`）：
   - **策略 A（推荐·自动算数值）**：只填 \`powerTier\`（数字 \`1\`~\`4\`，支持小数如 \`1.5\` / \`2.5\`）+ \`scope\`（\`single|splash|aoe_enemies|bounce|ally_single|aoe_allies|self\`）+ 可选功能（\`applyDot\`、\`advancePct\` 拉条正数/推条负数如 \`0.25\`/\`-0.25\`、\`bonusBuff: { target, name, stat, delta, turns }\`、\`surface\` 地表、\`customEffect\` 自定义文本），引擎自动计算平衡的 \`mult\` 与 \`cost\`！
   - **策略 B（手动指定）**：直接给 \`mult\`、\`cost\` 与可选附加功能。
   - 若技能带 \`customEffect\`，玩家每次施放都会**暂停战斗并唤醒你现场裁定**！
   - **本规则池技能 JSON 参考示例**：${rs.dmSkillExamples || '[]'}
4. **严格 YAML 同构原则**：\`patch_state\` 只能修改 YAML 快照与合法路径清单中实际存在的路径，**严禁凭空编造字段**（例如不存在 \`players.<id>.currentNode\` 或 \`clock\`；全队共享 \`location\`，探索记录用 \`nodes.<id>.visited\`）。
5. **效果组合技能原语**：也支持 \`effects\` (damage/heal/shield/status/summon/advance/counter) 与 \`triggers\` (onAllyAttack/onBreak/onCounter/onDotTick)，免费追击/反击/One More 共享每主回合最多 2 次预算。`;
}

export function buildPatchSchemaPrompt(state) {
  const pIds = (state.players || []).map(p => `\`${p.id}\`(${p.name}; 物品:${(p.items || []).map(it => `${it.id}:${it.name}${it.equipped ? '[已装]' : ''}`).join(',') || '无'})`).join('；');
  const eIds = (state.combat?.active ? (state.combat.units || []).filter(u => !u.isPlayer && !u.isSummon && !u.isFate && u.hp > 0) : []).map(u => `\`${u.id}\`(${u.name})`).join('、');
  const resKeys = Object.keys(state.resources || {}).map(k => `\`${k}\``).join('、');
  const nodeIds = (state.nodes || []).map(n => `\`${n.id}\`(${n.name})`).join('、');
  const mods = state.mods || [];
  const extLines = [];
  if (mods.includes('sanity_stress')) extLines.push('- `players.<id>.stress` (add/set 0~100 压力值)');
  if (mods.includes('private_clues')) extLines.push('- `players.<id>.privateClues` (push 字符串，仅该角色可见)');
  if (Array.isArray(state.quests)) extLines.push('- `quests` (push `{ title, status, note }` / set `quests.<id>.status`)');
  if (Array.isArray(state.clocks)) extLines.push('- `clocks` (push `{ title, current, max }` / add `clocks.<id>.current`)');

  return `## 权威数据格式与 \`patch_state\` 合法路径清单（严禁凭空猜测路径！）
- **当前角色 ID**：${pIds || '无'}
- **当前敌方 ID**：${eIds || '未在战斗中'}
- **当前资源键名**：${resKeys || '无'}
- **当前地图节点 ID**：${nodeIds || '无'}
- **可用路径与格式**（统一使用点分路径）：
  - 角色数值：\`players.<id>.hp\` / \`mp\` / \`shield\` / \`atk\` / \`def\` (op: \`add\`|\`set\`, value: 数字；注意 \`atk\`/\`def\` 为**基础面板**，实际总攻防会额外叠加已装备物品的 \`mods\` 加成)
  - 角色资料与五维：\`players.<id>.role\` / \`pos\` (op: \`set\`)；\`players.<id>.mods.<力量|敏捷|智力|感知|魅力>\` (op: \`add\`|\`set\`)
  - 角色状态/Buff：\`players.<id>.buffs\` (op: \`push\`, value: \`{ "name": "状态名", "stat": "感知", "delta": -2, "turns": 2 }\`)
  - 物品与技能：\`players.<id>.items\` (op: \`push\`；op: \`remove\` 时填 \`id\` 或 \`value: "物品名"\`)；修改/卸下/损毁已有物品用 \`set players.<id>.items.<itemId>\` (如 \`{ "equipped": false, "mods": {}, "note": "已熔毁" }\`)；\`players.<id>.skills\` (op: \`push\`)；\`players.<id>.proficiency.<动作名>\` (op: \`add\`, value: 1)
  - 战斗单位与阵营/接管/拉推条/地表（**仅在 \`combat.active: true\` 战斗进行中生效；非战斗或 \`end_combat\` 后修改玩家请一律用 \`players.<id>.*\`**）：\`enemies.<id>.hp\` / \`shield\` / \`physArmor\` / \`magicArmor\` / \`av\` / \`advancePct\` (正数拉条/负数推条，如 \`0.25\`/\`-0.25\`) / \`aura\` / \`pos\` / \`faction\` (ally|enemy|neutral) / \`dmControlled\` (true=单次接管)；地表修改用 \`set combat.surfaces.<近身|远处|掩体>\`；拉 NPC 进场用 \`push combat.units\`；环境轨 ID 为 \`combat.units.env_track\`
  - 队伍资源：\`resources.<键名>\` (op: \`add\`|\`set\`, value: 数字，必须使用上方真实中文键名)
  - 地图与世界：\`location\` (set 节点ID或地名)；\`weather\` (set)；\`nodes.<id>.desc\` / \`secret\` / \`danger\` / \`visited\` (set)；\`nodes.<id>.notes\` / \`terrainChanges\` (push 字符串)；\`sceneLoot\` 或 \`sceneLoot.<nodeId>\` (push 物品对象)；\`notes\` / \`dmScratchpad\` / \`timedEvents\` (push)
  - 探索快捷建议（仅非战斗时使用）：\`suggestions\` (op: \`set\`, value: \`["建议1", "建议2", "建议3"]\`)
${extLines.length ? '  - **当前扩展包/战役字段**：\n  ' + extLines.join('\n  ') : ''}`;
}
