import { WORLD_PRESETS, createDefaultCampaign, pickRandomDmPersona } from './presets.mjs';
import { RULESETS, getRuleset, getCombatRules } from './rulesets.mjs';

export function previewWorldTransition(state, world, keepPlayers = true) {
  if (!world?.id || !world.title || !Array.isArray(world.nodes) || world.nodes.length === 0) throw new Error('无效世界预设');
  if (!world.rulesetId || !RULESETS[world.rulesetId]) throw new Error('缺少目标规则池');
  const targetElements = world.ruleModules?.elements ? getRuleset(world.ruleModules.elements).elements : getRuleset(world.rulesetId).elements;
  return {
    from: state.world.title, to: world.title, keepPlayers: Boolean(keepPlayers),
    preserved: keepPlayers ? ['角色身份与构筑', '背包与物品', '历史聊天和战绩', '原战役归档'] : ['原战役快照（可回滚）'],
    reset: ['地点与地图探索', '任务/危机时钟', '资源与未完成战斗', '定时事件'],
    incompatibleSkills: keepPlayers ? state.players.flatMap(p => (p.skills || []).filter(sk => !targetElements.includes(sk.damageType || sk.element || '物理')).map(sk => ({ player: p.name, skill: sk.name, element: sk.damageType || sk.element }))) : []
  };
}

export function transitionWorld(state, world, keepPlayers = true) {
  const preview = previewWorldTransition(state, world, keepPlayers);
  const next = createDefaultCampaign('fantasy');
  const rs = getRuleset(world.rulesetId);
  const nodes = structuredClone(world.nodes);
  const players = keepPlayers ? structuredClone(state.players) : structuredClone(world.defaultPlayers || WORLD_PRESETS.fantasy.defaultPlayers);
  next.rulesetId = rs.id;
  next.ruleModules = { ...next.ruleModules, elements: rs.id, reaction: rs.hasReactions ? 'genshin_reaction' : 'none', toughness: rs.hasToughness ? 'hsr_break' : 'none', ...structuredClone(world.ruleModules || {}) };
  next.mods = [...(world.mods || [])];
  next.world = { id: world.id, title: world.title, lore: world.lore || '', worldBible: world.worldBible || '', opening: world.opening || '', startHour: world.startHour ?? 8 };
  next.resources = structuredClone(world.resources || rs.defaultResources);
  next.nodes = nodes;
  next.location = nodes[0].id; next.selectedNodeId = nodes[0].id;
  next.known = [nodes[0].id, ...(nodes[0].links || [])]; next.visited = [nodes[0].id];
  next.players = players;
  next.timedEvents = structuredClone(world.timedEvents || []);
  next.aiMeta = structuredClone(state.aiMeta || next.aiMeta);
  if (!keepPlayers) next.aiMeta.persona = pickRandomDmPersona();
  next.notes = [world.chronicle || `小队抵达了${world.title}。`];
  next.dmScratchpad = world.scratchpad || '';
  next.battleHistory = keepPlayers ? structuredClone(state.battleHistory || []) : [];
  next.archivedCampaigns = structuredClone(state.archivedCampaigns || []);
  next.archivedCampaigns.push({ world: structuredClone(state.world), endedAt: new Date().toISOString(), notes: structuredClone(state.notes || []), battleCount: (state.battleHistory || []).length });
  const msg = { id: 'transition_' + Date.now(), sender: '世界转换', type: 'system', text: `🌌 已进入【${world.title}】。${keepPlayers ? '保留原有角色和历史。' : '已使用目标世界初始角色。'}旧战役已存档。`, time: '转场' };
  next.storyLog = keepPlayers ? [...(state.storyLog || []).slice(-420), msg] : [msg, { id: 'opening_' + Date.now(), sender: 'AI DM', type: 'dm', text: world.opening || '新的冒险开始。', time: '开局' }];
  next.llmHistory = [];
  next.summaryPrefix = '';
  next.pendingTimeline = [];
  next.pendingEvents = [];
  next.pendingExternalDiffs = [];
  next._pendingAudit = {};
  next.lastFailedDmPrompt = '';
  next.lastDmStoryId = '';
  next.dmSnapshotSent = false;
  return { nextState: next, preview };
}
