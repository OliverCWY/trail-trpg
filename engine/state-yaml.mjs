import { formatGameClock } from './rules.mjs';

function indexById(arr, mapper) {
  const out = {};
  for (const item of (arr || [])) {
    if (!item || !item.id) continue;
    out[item.id] = mapper ? mapper(item) : item;
  }
  return out;
}

/**
 * Extracts the canonical, ID-keyed DM-visible state whose dot-paths match \`patch_state\` 1-to-1.
 */
export function extractDmState(state) {
  if (!state) return {};
  const hasStress = (state.mods || []).includes('sanity_stress');
  const clk = formatGameClock(state);
  const out = {
    world: {
      id: state.world?.id || '',
      title: state.world?.title || '',
      rulesetId: state.rulesetId || ''
    },
    mods: [...(state.mods || [])],
    location: state.location || '',
    weather: state.weather || '晴朗',
    resources: { ...(state.resources || {}) },
    players: indexById(state.players, (p) => {
      const po = {
        name: p.name,
        role: p.role,
        hp: p.hp,
        maxHp: p.maxHp,
        mp: p.mp,
        maxMp: p.maxMp,
        shield: Number(p.shield) || 0,
        atk: p.atk,
        def: p.def,
        pos: p.pos || '近身',
        mods: { ...(p.mods || {}) },
        buffs: indexById(p.buffs, (b) => ({
          name: b.name,
          ...(b.stat ? { stat: b.stat, delta: b.delta } : {}),
          ...(b.desc ? { desc: b.desc } : {}),
          turns: b.turns
        })),
        items: indexById(p.items, (it) => ({
          name: it.name,
          type: it.type,
          slots: it.slots,
          ...(it.equipped ? { equipped: true } : {}),
          ...(it.locked ? { locked: true } : {}),
          ...(it.dmJudged ? { dmJudged: true } : {}),
          ...(it.mods && Object.keys(it.mods).length ? { mods: it.mods } : {}),
          ...(it.effect && Object.keys(it.effect).length ? { effect: it.effect } : {}),
          ...(it.note ? { note: it.note } : {})
        })),
        skills: indexById(p.skills, (sk) => ({
          name: sk.name,
          cost: sk.cost,
          damageType: sk.damageType || sk.element || '物理',
          scope: sk.scope || 'single',
          ...(sk.powerTier != null ? { powerTier: sk.powerTier } : {}),
          ...(sk.advancePct ? { advancePct: sk.advancePct } : {}),
          ...(sk.bonusBuff ? { bonusBuff: sk.bonusBuff } : {}),
          ...(sk.customEffect ? { customEffect: sk.customEffect } : {}),
          ...(sk.archetype ? { archetype: sk.archetype } : {}),
          ...(sk.desc ? { desc: sk.desc } : {})
        }))
      };
      if (hasStress) po.stress = Number(p.stress) || 0;
      if (p.proficiency && Object.keys(p.proficiency).length) po.proficiency = { ...p.proficiency };
      if (p.privateClues?.length) po.privateClues = [...p.privateClues];
      return po;
    }),
    nodes: indexById(state.nodes, (n) => ({
      name: n.name,
      safe: Boolean(n.safe),
      visited: Boolean((state.visited || []).includes(n.id)),
      danger: n.danger || 1,
      desc: n.desc || '',
      ...(n.secret ? { secret: n.secret } : {}),
      ...(n.notes?.length ? { notes: [...n.notes] } : {}),
      ...(n.terrainChanges?.length ? { terrainChanges: [...n.terrainChanges] } : {}),
      links: [...(n.links || [])]
    })),
    sceneLoot: indexById(state.sceneLoot, (lt) => ({
      name: lt.name,
      slots: lt.slots || 0,
      ...(lt.nodeId ? { nodeId: lt.nodeId } : {}),
      ...(lt.note ? { note: lt.note } : {})
    })),
    quests: indexById(state.quests, (q) => ({ title: q.title, progress: q.progress, max: q.max, done: Boolean(q.done) })),
    clocks: indexById(state.clocks, (c) => ({ title: c.title, progress: c.progress, max: c.max, triggered: Boolean(c.triggered), event: c.event })),
    timedEvents: indexById(state.timedEvents, (te) => ({ triggerHour: te.triggerHour, title: te.title, triggered: Boolean(te.triggered) })),
    notes: [...(state.notes || [])],
    dmScratchpad: state.dmScratchpad || ''
  };

  if (state.combat?.active) {
    out.combat = {
      active: true,
      phase: state.combat.phase,
      reason: state.combat.reason || '',
      actionCount: state.combat.actionCount || 0,
      awaitingDm: Boolean(state.combat.awaitingDm),
      ...(state.combat.dendroCores ? { dendroCores: state.combat.dendroCores } : {}),
      ...(state.combat.surfaces ? { surfaces: { ...state.combat.surfaces } } : {}),
      units: indexById(state.combat.units, (u) => ({
        name: u.name,
        faction: u.isPlayer ? 'ally' : (u.faction || (u.isEnv || u.isFate ? 'neutral' : 'enemy')),
        ...(u.dmControlled ? { dmControlled: true } : {}),
        hp: u.hp,
        maxHp: u.maxHp,
        ...(u.shield ? { shield: u.shield } : {}),
        ...(u.physArmor ? { physArmor: u.physArmor } : {}),
        ...(u.magicArmor ? { magicArmor: u.magicArmor } : {}),
        av: u.av,
        pos: u.pos || '近身',
        ...(Array.isArray(u.elements) && u.elements.some(x => x !== '物理') ? { elements: u.elements } : {}),
        ...(u.aura ? { aura: u.aura } : {}),
        ...(u.maxToughness ? { toughness: `${u.toughness}/${u.maxToughness}` } : {})
      }))
    };
  } else {
    out.combat = { active: false };
  }
  return out;
}

function fmtScalar(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean' || typeof v === 'number') return String(v);
  const s = String(v);
  if (s === '') return '""';
  if (/[\n\r:#\[\]{},&*!|>'"%@`]|^\s|\s$/.test(s)) return JSON.stringify(s);
  return s;
}

function isFlatSmallObject(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const entries = Object.entries(obj);
  if (entries.length === 0 || entries.length > 6) return false;
  return entries.every(([, v]) => v === null || typeof v !== 'object');
}

function isFlatSmallArray(arr) {
  if (!Array.isArray(arr) || arr.length > 8) return false;
  return arr.every((v) => v === null || typeof v !== 'object');
}

export function toYaml(val, indent = 0) {
  const pad = '  '.repeat(indent);
  if (val === null || val === undefined || typeof val !== 'object') return fmtScalar(val);
  if (Array.isArray(val)) {
    if (!val.length) return '[]';
    if (isFlatSmallArray(val)) return `[${val.map(fmtScalar).join(', ')}]`;
    return val.map((item) => {
      if (item && typeof item === 'object' && !isFlatSmallObject(item)) {
        return `${pad}-\n${toYaml(item, indent + 2)}`;
      }
      return `${pad}- ${toYaml(item, indent + 1).trimStart()}`;
    }).join('\n');
  }
  const entries = Object.entries(val);
  if (!entries.length) return '{}';
  if (indent > 0 && isFlatSmallObject(val)) {
    return `{ ${entries.map(([k, v]) => `${fmtScalar(k)}: ${fmtScalar(v)}`).join(', ')} }`;
  }
  return entries.map(([k, v]) => {
    const keyStr = fmtScalar(k);
    if (v === null || v === undefined || typeof v !== 'object') return `${pad}${keyStr}: ${fmtScalar(v)}`;
    if (Array.isArray(v)) {
      if (!v.length) return `${pad}${keyStr}: []`;
      if (isFlatSmallArray(v)) return `${pad}${keyStr}: [${v.map(fmtScalar).join(', ')}]`;
      return `${pad}${keyStr}:\n${toYaml(v, indent + 1)}`;
    }
    const subEntries = Object.entries(v);
    if (!subEntries.length) return `${pad}${keyStr}: {}`;
    if (isFlatSmallObject(v)) return `${pad}${keyStr}: ${toYaml(v, indent + 1)}`;
    return `${pad}${keyStr}:\n${toYaml(v, indent + 1)}`;
  }).join('\n');
}

export function deepEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

export function computeAtomicDiff(prevState, nextState) {
  const a = extractDmState(prevState);
  const b = extractDmState(nextState);
  const diffs = [];

  function walk(path, v1, v2) {
    if (deepEqual(v1, v2)) return;
    const isObj1 = v1 && typeof v1 === 'object' && !Array.isArray(v1);
    const isObj2 = v2 && typeof v2 === 'object' && !Array.isArray(v2);
    if (isObj1 && isObj2) {
      const keys = new Set([...Object.keys(v1), ...Object.keys(v2)]);
      for (const k of keys) {
        if (k === 'clock') continue;
        const p = path ? `${path}.${k}` : k;
        walk(p, v1[k], v2[k]);
      }
      return;
    }
    diffs.push({ path, before: v1 === undefined ? null : v1, after: v2 === undefined ? null : v2 });
  }

  walk('', a, b);
  return diffs;
}

export function classifyActionSource(actionType, isHost = false, editMode = 'player_cheat') {
  if (actionType === 'toggle_mod') return 'Mod/规则变动';
  if (actionType === 'world_transition' || actionType === 'world_rollback') return '世界观变动';
  if (['edit_player', 'add_item', 'update_item', 'remove_item', 'save_skill', 'delete_skill', 'mod_resource', 'add_player', 'remove_player', 'import_library_player', 'set_scratchpad'].includes(actionType)) {
    if (isHost && editMode === 'dm_canon') return '联合DM/剧情修正';
    return '玩家明目张胆改档';
  }
  if (actionType === 'manual_patch') return (isHost && editMode === 'dm_canon') ? '联合DM/剧情修正' : '玩家明目张胆改档';
  return '系统/引擎';
}

const STANDARD_ENGINE_DIFF_RE = /^(combat\.(actionCount|awaitingDm|dendroCores|phase|units\.[^.]+\.(hp|shield|av|aura|toughness|pos|dmControlled))|players\.[^.]+\.(hp|mp|shield|pos|buffs\..*|stress)|location|weather|resources\.时间)/;

function formatInlineVal(v) {
  if (v !== null && typeof v === 'object') return toYaml(v, 1).replace(/\n/g, ' ');
  return fmtScalar(v);
}

function nowHHMM() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Builds chronological unified-timeline entries for a single atomic non-DM commit.
 * - Formatted engine/combat logs are emitted once without duplicating standard combat diffs.
 * - Unformatted/manual edits, Mod toggles, worldview shifts, or unknown extension fields
 *   automatically fall back to compact dot-path YAML lines in exact causal order.
 */
export function buildTimelineEntries(prevState, nextState, meta = {}) {
  const entries = [];
  const time = nowHHMM();
  const source = meta.sourceLabel || '系统/引擎';

  const priorIds = new Set((prevState?.storyLog || []).map(m => m.id));
  const newLogs = (nextState?.storyLog || [])
    .filter(m => !priorIds.has(m.id))
    .filter(m => m && m.type !== 'dm' && m.sender !== '状态结算' && m.sender !== '落账回滚' && m.sender !== '手动改动' && !m.isManualAudit && !String(m.text || '').startsWith('🕵️【战中数值改动】'));

  for (const m of newLogs) {
    entries.push({ time: m.time || time, source, kind: 'event', text: `[${m.sender}] ${m.text}` });
  }

  const diffs = computeAtomicDiff(prevState, nextState);
  const isFormattedEngineEvent = source === '系统/引擎' && newLogs.length > 0;
  const relevantDiffs = isFormattedEngineEvent
    ? diffs.filter(d => !STANDARD_ENGINE_DIFF_RE.test(d.path))
    : diffs;

  for (const d of relevantDiffs) {
    entries.push({
      time,
      source,
      kind: 'diff',
      path: d.path,
      before: d.before,
      after: d.after,
      text: `${d.path}: ${formatInlineVal(d.after)}  # 原: ${formatInlineVal(d.before)}`
    });
  }

  return entries;
}

export function appendTimeline(queue, newEntries) {
  const list = Array.isArray(queue) ? [...queue] : [];
  for (const e of (newEntries || [])) {
    if (!e || !e.text) continue;
    if (e.kind === 'diff' && e.path) {
      let merged = false;
      for (let i = list.length - 1; i >= 0; i--) {
        const prev = list[i];
        // Stop at any non-diff event barrier or different source category so causal order is never violated.
        if (prev.kind !== 'diff' || prev.source !== e.source) break;
        if (prev.path === e.path) {
          if (deepEqual(prev.before, e.after)) {
            list.splice(i, 1); // reverted back to original within same contiguous edit block
          } else {
            list[i] = {
              ...prev,
              time: e.time,
              after: e.after,
              text: `${e.path}: ${formatInlineVal(e.after)}  # 原: ${formatInlineVal(prev.before)}`
            };
          }
          merged = true;
          break;
        }
      }
      if (!merged) list.push(e);
    } else {
      list.push(e);
    }
  }
  return list.slice(-120);
}

export function formatTimelineForDm(timeline) {
  if (!Array.isArray(timeline) || !timeline.length) return '';
  const hasCheat = timeline.some(e => e.source === '玩家明目张胆改档');
  const lines = timeline.map((e) => `- [${e.time || ''} ${e.source || '系统'}] ${e.text}`);
  const cheatWarn = hasCheat
    ? '\n> ⚠️ **重要**：上述 \`[玩家明目张胆改档]\` 中的数值/属性改动**已经实时写入并生效于当前存档**，严禁将其误解为“修改申请”而再次调用 \`patch_state\` 重复写入相同数值！请直接围绕已生效的夸张数值犀利吐槽并展开剧情（仅当玩家写了文字特技/升格描述需要补发新技能或额外加成时才补充 \`patch_state\`）。'
    : '';
  return `## 本轮因果时间线（以下变更均已实时生效于当前存档，请勿重复 patch_state 写入）\n${lines.join('\n')}${cheatWarn}`;
}

export function formatInitialStateYaml(state) {
  const clk = formatGameClock(state);
  const schemaComments = [
    '# 结构说明（DM 速查）：',
    '# location: 全队共享的当前所在地图节点 ID（角色只能在当前节点内分头行动，不可分头去不同节点）',
    '# nodes: 已知地图节点表（发现/听闻新场所时请积极调用 add_map_node 添加新节点；safe:true 为安全休整点）',
    '# sceneLoot: 各地点地面可拾取掉落物（用 add_scene_loot 投放，玩家可在界面一键拾取）',
    '# quests: 活跃主/支线任务（最多 3 条） | clocks: 危机倒计时时钟 | timedEvents: 定时世界事件（用 add_world_event 添加）',
    '# notes: 世界纪事——仅记录重大剧情里程碑/转折点，勿写入普通回合流水或战斗小账！',
    '# dmScratchpad: 仅 DM 可见的暗线/伏笔备忘录'
  ].join('\n');
  return `## 当前游戏权威状态快照（YAML 基准，按 ID 键控，点分路径与 patch_state 一一对应）\n当前游戏时间：${clk.clockStr} · 当前天气：${clk.weather}（注：时间由 \`resources.时间(小时)\` 自动推算，勿改 clock）\n\`\`\`yaml\n${schemaComments}\n${toYaml(extractDmState(state))}\n\`\`\``;
}

export function formatDiffValue(v) {
  return formatInlineVal(v);
}

export function formatDiffSummary(diffs) {
  if (!Array.isArray(diffs) || !diffs.length) return '';
  const playerPaths = new Set(diffs.filter(d => d.path.startsWith('players.')).map(d => d.path.split('.')[1]));
  const filtered = diffs.filter(d => {
    if (d.path.startsWith('combat.units.')) {
      const uid = d.path.split('.')[2];
      if (playerPaths.has(uid)) return false;
    }
    return true;
  });
  const list = filtered.length ? filtered : diffs;
  return list.map(d => `${d.path}: ${formatInlineVal(d.before)} → ${formatInlineVal(d.after)}`).join('；');
}
