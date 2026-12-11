import { STAT_NAMES } from './presets.mjs';
import {
  applyStatePatches,
  renderMarkdownStateForDm,
  buildDmRulesPrompt,
  buildPatchSchemaPrompt,
  formatGameClock
} from './rules.mjs';
import { formatInitialStateYaml, formatTimelineForDm } from './state-yaml.mjs';

export const DM_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'roll_check',
      description: '为角色进行五维 d20 检定。凡是需要检定的行动必须调用此工具，严禁口头编造骰子结果！',
      parameters: {
        type: 'object',
        properties: {
          player_id: { type: 'string' },
          stat: { type: 'string', enum: STAT_NAMES },
          dc: { type: 'number' },
          reason: { type: 'string' }
        },
        required: ['player_id', 'stat', 'dc', 'reason']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'apply_damage',
      description: '对一个或多个角色/敌方单位造成伤害，交由引擎自动走护盾/护甲/防御/血量结算（勿直接用 patch_state 覆盖 hp）。',
      parameters: {
        type: 'object',
        properties: {
          reason: { type: 'string', description: '伤害来源说明（如 陷阱爆炸、蒸汽喷射、自由发挥反震）' },
          targets: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                target_id: { type: 'string', description: '目标 ID（如 sr1、en_xxx）或名称' },
                damage: { type: 'number', description: '原始伤害值（正数，引擎会自动扣除护盾与防御）' },
                element: { type: 'string', description: '伤害属性（物理/火/冰/雷/风/量子/虚数/水/草/岩等）' },
                ignore_defense: { type: 'boolean', description: '是否无视防御（如真实伤害/毒气）' },
                ignore_shield: { type: 'boolean', description: '是否穿透护盾' }
              },
              required: ['target_id', 'damage']
            }
          }
        },
        required: ['targets']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'patch_state',
      description:
        '事务型全局状态补丁（任一路径错误将整批回滚）。path 必须使用点分格式（如 players.gs2.mp、enemies.<id>.faction、weather、resources.时间(小时)、suggestions），勿用 / 开头。注意：时间线里已生效的【玩家明目张胆改档】数值无需再次 patch！',
      parameters: {
        type: 'object',
        properties: {
          ops: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                op: { type: 'string', enum: ['add', 'set', 'push', 'remove'] },
                path: { type: 'string' },
                value: {},
                id: { type: 'string' },
                force: { type: 'boolean' }
              },
              required: ['op', 'path']
            }
          }
        },
        required: ['ops']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'add_map_node',
      description: '积极添加新的地图地点节点并自动与当前地点（或指定节点）双向连通，让玩家在地图上看到并自主决定是否前往。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '唯一节点 ID（如 navi_tower、secret_cellar）' },
          name: { type: 'string', description: '地点中文名（如 废弃导航塔）' },
          icon: { type: 'string', description: '地点图标 Emoji（如 🗼、🚪、🏚️）' },
          desc: { type: 'string', description: '玩家可见的地点简介' },
          secret: { type: 'string', description: '仅 DM 可见的隐藏设定/伏笔' },
          danger: { type: 'number', description: '危险度 1~5' },
          safe: { type: 'boolean', description: '是否为安全休整点' },
          connect_to: { type: 'string', description: '要连通的已有节点 ID（默认连通当前所在节点）' }
        },
        required: ['name', 'desc']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'add_scene_loot',
      description: '在当前地点（或指定节点）的地面投放可拾取物品/战利品，玩家可在界面一键拾取。',
      parameters: {
        type: 'object',
        properties: {
          node_id: { type: 'string', description: '可选，节点 ID，默认当前所在地点' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                type: { type: 'string', enum: ['consumable', 'gear', 'dm_judged'] },
                slots: { type: 'number' },
                slotType: { type: 'string', enum: ['weapon', 'armor', 'accessory', 'none'] },
                mods: { type: 'object' },
                effect: { type: 'object' },
                note: { type: 'string' },
                dmJudged: { type: 'boolean' }
              },
              required: ['name']
            }
          }
        },
        required: ['items']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'add_world_event',
      description: '快捷添加定时世界事件 (timed_event)、危机倒计时时钟 (clock) 或活跃任务 (quest)。',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['timed_event', 'clock', 'quest'] },
          title: { type: 'string', description: '事件/时钟/任务标题' },
          desc: { type: 'string', description: '描述或触发后果（clock 的 event / timed_event 的 desc）' },
          trigger_hour: { type: 'number', description: '仅 timed_event：触发的累计游戏小时数' },
          max: { type: 'number', description: '仅 clock/quest：最大格数（默认 clock=6, quest=3）' }
        },
        required: ['kind', 'title']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'start_combat',
      description: '触发回合制战斗。强烈建议为每个敌人指定 template（基准怪物模板）由系统填充平衡攻防速度，避免速度过慢。安全点 (safe:true) 勿随意开战。',
      parameters: {
        type: 'object',
        properties: {
          reason: { type: 'string' },
          playerPositions: { type: 'object' },
          enemies: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                template: {
                  type: 'string',
                  enum: ['minion_melee', 'minion_ranged', 'fast_skirmisher', 'tank_bruiser', 'elite', 'boss'],
                  description: '推荐！基准怪物模板：minion_melee(近战杂兵)/minion_ranged(远程杂兵)/fast_skirmisher(高速游击)/tank_bruiser(重甲护卫)/elite(精英)/boss(首领)'
                },
                tier: { type: 'string' },
                hp: { type: 'number' },
                atk: { type: 'number' },
                def: { type: 'number' },
                spd: { type: 'number' },
                pos: { type: 'string' },
                faction: { type: 'string', enum: ['enemy', 'ally', 'neutral'] },
                dmControlled: { type: 'boolean' },
                element: { type: 'string', description: '小怪/精英的单一元素属性（如 火/冰/雷/水/风/草/岩/量子/虚数）' },
                elements: { type: 'array', items: { type: 'string' }, description: 'Boss 双元素混合数组（最多 2 种，如 ["火","雷"]）' },
                elementChance: { type: 'number', description: '攻击附带元素的概率 0~1（默认单元素 0.65，双元素 Boss 0.75）' },
                weaknesses: { type: 'array', items: { type: 'string' } },
                toughness: { type: 'number' }
              },
              required: ['name']
            }
          }
        },
        required: ['enemies']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'end_combat',
      description: '剧情杀、敌方投降、谈判停火或突发事件时强行结束当前战斗。',
      parameters: {
        type: 'object',
        properties: {
          phase: { type: 'string', enum: ['victory', 'fled', 'defeat'] },
          reason: { type: 'string' },
          closeImmediately: { type: 'boolean' }
        },
        required: ['reason']
      }
    }
  }
];


export function isTechnicalMetaChatter(text) {
  const t = String(text || '').trim();
  if (!t || t.length > 260) return false;
  const patterns = [
    /上一次补丁被引擎拒绝|整批变更已回滚|移除该字段操作后重提交|不允许写入\s*[`'"]?combat\./i,
    /我会按战斗日志结算最终|我将调用\s*[`'"]?(?:patch_state|end_combat|roll_check|start_combat|apply_damage|add_map_node)/i,
    /写入一条不含额外奖励的胜利归档|本次不重复修改时间或奖励|未产生部分结算/,
    /(?:patch_state|combat\.awaitingDm|combat\.actionCount|combat\.units\.)/i
  ];
  return patterns.some((re) => re.test(t));
}

export function sliceHistoryAligned(history, maxLen = 48) {
  const arr = Array.isArray(history) ? history : [];
  if (!arr.length) return [];
  let start = Math.max(0, arr.length - maxLen);
  // Always start on a 'user' turn so tool_calls / tool pairs are never orphaned.
  while (start < arr.length && arr[start]?.role !== 'user') start++;
  return arr.slice(start);
}

function stripThinkInline(raw) {
  if (!raw) return { visible: '', inlineThink: '' };
  const thinks = [];
  let visible = String(raw).replace(/<think>([\s\S]*?)<\/think>/gi, (_, inner) => {
    if (inner.trim()) thinks.push(inner.trim());
    return '';
  });
  const openIdx = visible.toLowerCase().indexOf('<think>');
  if (openIdx !== -1) {
    thinks.push(visible.slice(openIdx + 7).trim());
    visible = visible.slice(0, openIdx);
  }
  return { visible: visible.trim(), inlineThink: thinks.join('\n') };
}

function buildStaticSystemPrompt(state) {
  const bible = state.world?.worldBible ? `\n\n${state.world.worldBible}` : '';
  const summary = state.summaryPrefix ? `\n\n## 前情摘要\n${state.summaryPrefix}` : '';
  const opening = state.world?.opening ? `\n- **开场白（已展示给玩家）**：${state.world.opening}` : '';
  return `${state.aiMeta?.persona || '你是公正、生动且富有幽默感的中文 TRPG AI DM。'}\n\n## 世界观设定\n- **战役名称**：${state.world?.title || ''}\n- **背景**：${state.world?.lore || ''}${opening}${bible}${summary}\n\n${buildDmRulesPrompt(state.rulesetId, state.mods)}`;
}

/**
 * Streams a single OpenAI-compatible chat completion on the server.
 * Preserves both visible content and interleaved reasoning_content for multi-step tool calls.
 */
export async function streamLlmOnceServer(creds, messages, useTools, onDelta) {
  if (!creds.apiUrl || !creds.apiKey) throw new Error('尚未配置 AI 接口地址或密钥');
  const payload = {
    model: creds.model || 'deepseek-chat',
    messages,
    stream: true,
    max_tokens: Number(creds.maxTokens || 4096),
    temperature: 0.8
  };
  if (creds.reasoningEffort && ['none', 'low', 'medium', 'high'].includes(creds.reasoningEffort)) {
    payload.reasoning_effort = creds.reasoningEffort;
  }
  if (useTools) payload.tools = DM_TOOLS;

  const res = await fetch(creds.apiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${creds.apiKey}`
    },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}: ${errText.slice(0, 260)}`);
  }

  let rawContent = '';
  let rawReasoning = '';
  const tcMap = new Map();
  let lastEmit = 0;

  const emitProgress = (force = false) => {
    if (!onDelta) return;
    const now = Date.now();
    if (!force && now - lastEmit < 90) return;
    lastEmit = now;
    const { visible, inlineThink } = stripThinkInline(rawContent);
    const thinking = Boolean((rawReasoning || inlineThink) && !visible);
    onDelta(visible, thinking);
  };

  const ctype = res.headers.get('content-type') || '';
  if (!ctype.includes('text/event-stream') && !res.body) {
    const j = await res.json();
    const msg = j.choices?.[0]?.message || {};
    rawContent = msg.content || '';
    rawReasoning = msg.reasoning_content || msg.reasoning || '';
    const { visible, inlineThink } = stripThinkInline(rawContent);
    emitProgress(true);
    return {
      content: visible,
      reasoningContent: rawReasoning || inlineThink,
      toolCalls: msg.tool_calls || []
    };
  }

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const dataStr = trimmed.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') continue;
      let j;
      try {
        j = JSON.parse(dataStr);
      } catch {
        continue;
      }
      const delta = j.choices?.[0]?.delta;
      if (!delta) continue;
      if (delta.reasoning_content) {
        rawReasoning += delta.reasoning_content;
        emitProgress(false);
      } else if (delta.reasoning) {
        rawReasoning += delta.reasoning;
        emitProgress(false);
      }
      if (delta.content) {
        rawContent += delta.content;
        emitProgress(false);
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const idx = tc.index ?? 0;
          if (!tcMap.has(idx)) {
            tcMap.set(idx, {
              id: tc.id || `tc_${idx}`,
              type: 'function',
              function: { name: '', arguments: '' }
            });
          }
          const cur = tcMap.get(idx);
          if (tc.id) cur.id = tc.id;
          if (tc.function?.name) cur.function.name += tc.function.name;
          if (tc.function?.arguments) cur.function.arguments += tc.function.arguments;
        }
      }
    }
  }

  const { visible, inlineThink } = stripThinkInline(rawContent);
  emitProgress(true);
  return {
    content: visible,
    reasoningContent: rawReasoning || inlineThink,
    toolCalls: [...tcMap.values()]
  };
}

/**
 * Runs a full server-side DM turn (streaming + multi-step tool loop + interleaved thinking).
 * Automatically resumes paused combat after DM finishes and chains at most 2 DM takeover turns.
 */
export async function runServerDmTurn(ctx, userPrompt, opts = {}) {
  const {
    getState,
    getCreds,
    runAction,
    applyPatch,
    broadcastStream,
    acquireBusy,
    releaseBusy
  } = ctx;
  const {
    requireStatePatch = false,
    forceTools = false,
    busyLabel = 'AI DM 正在构思与结算…',
    depth = 0
  } = opts;

  const state0 = getState();
  const creds = getCreds();

  if (state0.aiMeta?.mode === 'demo' || !creds.apiUrl || !creds.apiKey) {
    const node = state0.nodes?.find(n => n.id === state0.location) || state0.nodes?.[0] || { icon: '📍', name: '未知' };
    const pNote = (state0.pendingEvents || []).length
      ? `\n\n> 🔔 已收集 ${state0.pendingEvents.length} 条待处理事件：${state0.pendingEvents.join('；')}`
      : '';
    runAction('append_story', {
      sender: 'AI DM (演示)',
      msgType: 'dm',
      text: `你们在 **${node.icon} ${node.name}** 推进了行动。${pNote}\n\n*(离线演示模式，管理员在右上角「⚙️ AI」配置后解锁完整 AI DM)*`
    });
    if (getState().lastFailedDmPrompt) runAction('set_last_failed_dm', { prompt: '' });
    runAction('push_llm_history', { clearPending: true });
    if (getState().combat?.active && getState().combat.awaitingDm) {
      runAction('append_story', {
        sender: '裁定暂停',
        msgType: 'system',
        text: '⏸️ AI DM 裁定失败，战斗保持暂停以防丢失技能/自由发挥效果。房主可点击「请 DM 裁定」重试，或点击「继续行动条」手动放行。'
      });
    }
    return { ok: true, demo: true };
  }

  const lockOk = acquireBusy(busyLabel);
  if (!lockOk) return { ok: false, error: 'DM 忙碌中' };
  if (getState().lastFailedDmPrompt) runAction('set_last_failed_dm', { prompt: '' });

  let patchApplied = false;
  let finalNarrative = '';
  const committedChunks = [];

  const isDuplicateText = (next) => {
    const b = String(next || '').replace(/\s+/g, '');
    if (!b) return true;
    return committedChunks.some((prev) => {
      const a = String(prev || '').replace(/\s+/g, '');
      if (!a) return false;
      if (a === b) return true;
      if (b.length >= 40 && (a.includes(b) || b.includes(a))) return true;
      return a.length >= 50 && b.length >= 50 && a.slice(0, 50) === b.slice(0, 50);
    });
  };

  try {
    const curState = getState();
    const startTimeKey = curState.resources && Object.hasOwn(curState.resources, '时间(小时)') ? '时间(小时)' : null;
    const startTimeVal = startTimeKey ? Number(curState.resources[startTimeKey]) || 0 : null;
    const wasInCombat = Boolean(curState.combat?.active);

    const needFullSnapshot = !curState.dmSnapshotSent;
    const timelineItems = [...(curState.pendingTimeline || [])];
    const timelineBlock = formatTimelineForDm(timelineItems);
    const pendingEvBlock = (curState.pendingEvents || []).length
      ? `## 待处理引擎事件\n${curState.pendingEvents.map(e => `- ${e}`).join('\n')}`
      : '';
    const clk = formatGameClock(curState);
    const curNode = (curState.nodes || []).find(n => n.id === curState.location);
    const clockHintBlock = `🕒 **当前时间与地点**：${clk.clockStr}（累计 ${clk.hoursElapsed}h）· 天气：${clk.weather} · 位置：${curNode ? `${curNode.name}(${curNode.id}${curNode.safe ? ',安全点' : ''})` : curState.location}${!wasInCombat ? '（若本轮经过了明显耗时请用 patch_state 更新 resources.时间(小时)，否则系统将默认推进约 5 分钟）' : ''}`;

    let stateContextBlock = '';
    if (needFullSnapshot) {
      stateContextBlock = [
        clockHintBlock,
        timelineBlock,
        formatInitialStateYaml(curState),
        buildPatchSchemaPrompt(curState),
        pendingEvBlock
      ].filter(Boolean).join('\n\n');
    } else {
      stateContextBlock = [clockHintBlock, timelineBlock, pendingEvBlock].filter(Boolean).join('\n\n');
    }

    // Drain consumed timeline BEFORE awaiting LLM so concurrent player edits during streaming are preserved!
    runAction('mark_dm_synced', {});

    const userContentForLlm = stateContextBlock
      ? `${userPrompt}\n\n---\n${stateContextBlock}`
      : userPrompt;

    const histUserEntry = needFullSnapshot
      ? [userPrompt, clockHintBlock, timelineBlock, formatInitialStateYaml(curState)].filter(Boolean).join('\n\n')
      : [userPrompt, clockHintBlock, timelineBlock].filter(Boolean).join('\n\n');

    const messages = [
      { role: 'system', content: buildStaticSystemPrompt(curState) },
      ...sliceHistoryAligned(curState.llmHistory, 48),
      { role: 'user', content: userContentForLlm }
    ];
    const turnHistory = [{ role: 'user', content: histUserEntry }];
    const useTools = forceTools || curState.aiMeta?.useTools !== false;

    let pendingOutcomeNarration = false;

    for (let step = 0; step < 6; step++) {
      const streamId = `stream_${Date.now()}_${step}`;
      const { content, reasoningContent, toolCalls } = await streamLlmOnceServer(
        creds,
        messages,
        useTools,
        (visible, thinking) => {
          broadcastStream({ id: streamId, sender: 'AI DM', text: visible, thinking, done: false });
        }
      );
      broadcastStream({ id: streamId, done: true });

      const trimmed = String(content || '').trim();
      const skipMeta = toolCalls.length > 0 && isTechnicalMetaChatter(trimmed);
      let wroteSubstantiveThisStep = false;
      if (trimmed && !skipMeta && !isDuplicateText(trimmed)) {
        committedChunks.push(trimmed);
        finalNarrative = finalNarrative ? `${finalNarrative}\n\n${trimmed}` : trimmed;
        runAction('append_story', { sender: 'AI DM', msgType: 'dm', text: trimmed });
        wroteSubstantiveThisStep = trimmed.length >= 60 || !toolCalls.length;
      }

      if (!toolCalls.length) {
        if (trimmed) {
          turnHistory.push({ role: 'assistant', content: trimmed });
          pendingOutcomeNarration = false;
        }
        break;
      }

      // Preserve interleaved reasoning_content for active multi-step loop; keep clean tool_calls in saved history.
      const assistantMsg = { role: 'assistant', content: content || '', tool_calls: toolCalls };
      if (reasoningContent) assistantMsg.reasoning_content = reasoningContent;
      messages.push(assistantMsg);
      turnHistory.push({ role: 'assistant', content: skipMeta ? '' : (trimmed || ''), tool_calls: toolCalls });

      let triggeredOutcomeTool = false;
      for (const tc of toolCalls) {
        const fname = tc.function?.name;
        let args = {};
        try {
          args = JSON.parse(tc.function?.arguments || '{}');
        } catch {}
        let toolResult = {};

        if (fname === 'roll_check') {
          triggeredOutcomeTool = true;
          const r = runAction('quick_roll', {
            playerId: args.player_id,
            stat: args.stat,
            dc: args.dc || 12,
            reason: args.reason || 'DM 检定'
          });
          toolResult = { ...(r?.result || { ok: true }), note: '检定已完成，请务必结合此骰子结果向玩家完整描述剧情后果！' };
        } else if (fname === 'apply_damage') {
          triggeredOutcomeTool = true;
          const r = runAction('dm_apply_damage', args);
          patchApplied = true;
          toolResult = { ok: true, results: r?.result?.results || [], note: '伤害已由引擎走护盾/防御结算完成，请在正文中描写受击画面。' };
        } else if (fname === 'add_map_node') {
          const pRes = applyPatch([{ op: 'push', path: 'nodes', value: args }], 'dm_tool');
          if (pRes.ok) {
            patchApplied = true;
            const okLogs = (pRes.results || []).map(x => x.detail);
            if (okLogs.length) runAction('append_story', { sender: '状态结算', msgType: 'system', text: `🗺️ **地图更新**：${okLogs.join(' · ')}` });
            toolResult = { ok: true, applied: pRes.results };
          } else {
            triggeredOutcomeTool = true;
            toolResult = { ok: false, error: pRes.error };
          }
        } else if (fname === 'add_scene_loot') {
          const path = args.node_id ? `sceneLoot.${args.node_id}` : 'sceneLoot';
          const pRes = applyPatch([{ op: 'push', path, value: args.items || [] }], 'dm_tool');
          if (pRes.ok) {
            patchApplied = true;
            const okLogs = (pRes.results || []).map(x => x.detail);
            if (okLogs.length) runAction('append_story', { sender: '状态结算', msgType: 'system', text: `🎁 **场景掉落**：${okLogs.join(' · ')}` });
            toolResult = { ok: true, applied: pRes.results };
          } else {
            triggeredOutcomeTool = true;
            toolResult = { ok: false, error: pRes.error };
          }
        } else if (fname === 'add_world_event') {
          let opObj = null;
          if (args.kind === 'timed_event') {
            opObj = { op: 'push', path: 'timedEvents', value: { title: args.title, desc: args.desc || '', triggerHour: Number(args.trigger_hour) || (clk.hoursElapsed + 4) } };
          } else if (args.kind === 'clock') {
            opObj = { op: 'push', path: 'clocks', value: { title: args.title, event: args.desc || '危机爆发', max: Number(args.max) || 6 } };
          } else if (args.kind === 'quest') {
            opObj = { op: 'push', path: 'quests', value: { title: args.title, max: Number(args.max) || 3 } };
          }
          const pRes = opObj ? applyPatch([opObj], 'dm_tool') : { ok: false, error: '未知的事件类型' };
          if (pRes.ok) {
            patchApplied = true;
            const okLogs = (pRes.results || []).map(x => x.detail);
            if (okLogs.length) runAction('append_story', { sender: '状态结算', msgType: 'system', text: `⏰ **世界事件**：${okLogs.join(' · ')}` });
            toolResult = { ok: true, applied: pRes.results };
          } else {
            triggeredOutcomeTool = true;
            toolResult = { ok: false, error: pRes.error };
          }
        } else if (fname === 'patch_state') {
          const pRes = applyPatch(args.ops || [], 'dm_tool');
          if (pRes.ok) {
            patchApplied = true;
            const okLogs = (pRes.results || []).map(x => x.detail);
            if (okLogs.length) {
              runAction('append_story', {
                sender: '状态结算',
                msgType: 'system',
                text: `⚙️ **自动落账**：${okLogs.join(' · ')}`
              });
            }
            toolResult = {
              ok: true,
              applied: pRes.results,
              note: wroteSubstantiveThisStep ? '长段叙事已展示给玩家，无需重复前文；若无需再调用工具请直接结束。' : '状态已落账，若还未向玩家完整描述本轮剧情/骰子后果，请立刻输出生动正文（勿重复前文）。'
            };
          } else {
            triggeredOutcomeTool = true;
            runAction('append_story', {
              sender: '落账回滚',
              msgType: 'system',
              text: `⚠️ ${pRes.error}`
            });
            toolResult = { ok: false, error: pRes.error };
          }
        } else if (fname === 'start_combat') {
          runAction('start_combat', args);
          toolResult = { ok: true, combatStarted: true, note: '战斗已开启，若尚未描写开战场面请补写一段简短开战叙事。' };
        } else if (fname === 'end_combat') {
          triggeredOutcomeTool = true;
          runAction('dm_end_combat', args);
          toolResult = { ok: true, combatEnded: true, note: '战斗已结束，请务必输出一段中文战报与剧情收尾展示给玩家（不要只调用工具不说话）。' };
        }

        const toolMsg = {
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify(toolResult)
        };
        messages.push(toolMsg);
        turnHistory.push(toolMsg);
      }

      if (triggeredOutcomeTool) {
        pendingOutcomeNarration = true;
      } else if (wroteSubstantiveThisStep) {
        pendingOutcomeNarration = false;
      }
      // Continue loop so model naturally finishes without tool_calls, OR exit only if no pending outcome narration AND already wrote substantive narrative this step.
      if (!pendingOutcomeNarration && wroteSubstantiveThisStep) break;
    }

    // Fallback: if all tool-calling steps produced no visible narrative OR left an un-narrated roll/combat outcome,
    // do 1 final tool-free pass so DM ALWAYS narrates the dice results / story!
    if (!finalNarrative.trim() || pendingOutcomeNarration) {
      const fbStreamId = `stream_${Date.now()}_final`;
      const fbInstruction = !finalNarrative.trim()
        ? '所有状态结算已完成。现在请不要再调用任何工具，也不要提及补丁/归档/系统字段，直接用生动的小说体中文写出本轮叙事或战报总结给玩家（若玩家有改档请顺势吐槽）。'
        : '上述检定或状态结算已全部完成。请不要再调用任何工具，也不要重复之前已经说过的开场过渡句，直接用生动的小说体中文完整描写上述结果与场景推进！';
      messages.push({ role: 'user', content: fbInstruction });
      const { content: fbContent } = await streamLlmOnceServer(
        creds,
        messages,
        false,
        (visible, thinking) => {
          broadcastStream({ id: fbStreamId, sender: 'AI DM', text: visible, thinking, done: false });
        }
      );
      broadcastStream({ id: fbStreamId, done: true });
      const fbTrimmed = String(fbContent || '').trim();
      if (fbTrimmed && !isDuplicateText(fbTrimmed)) {
        finalNarrative = finalNarrative ? `${finalNarrative}\n\n${fbTrimmed}` : fbTrimmed;
        runAction('append_story', { sender: 'AI DM', msgType: 'dm', text: fbTrimmed });
        turnHistory.push({ role: 'assistant', content: fbTrimmed });
      }
    }

    // Default gentle exploration clock tick (+0.08h ≈ 5 min) if DM didn't explicitly advance time during a non-combat turn
    if (!wasInCombat && startTimeKey !== null && depth === 0) {
      const afterState = getState();
      const afterVal = Number(afterState.resources?.[startTimeKey]) || 0;
      if (!afterState.combat?.active && Math.abs(afterVal - startTimeVal) < 0.001) {
        const nextHour = Math.round((afterVal + 0.08) * 100) / 100;
        applyPatch([{ op: 'set', path: `resources.${startTimeKey}`, value: nextHour }], 'engine_clock');
      }
    }

    runAction('push_llm_history', {
      messages: turnHistory,
      clearPending: true
    });

    // Resume combat if it was paused waiting for this DM ruling!
    let nextTakeoverPrompt = '';
    const postState = getState();
    if (postState.combat?.active && postState.combat.awaitingDm) {
      const resumeRes = runAction('combat_resume_after_dm', {}, { source: 'engine', sourceLabel: '系统/引擎' });
      nextTakeoverPrompt = resumeRes?.result?.triggerDmPrompt || '';
    }

    releaseBusy();

    // If resuming combat landed on a DM-controlled / random-takeover unit, chain cleanly (max depth 2).
    if (nextTakeoverPrompt && depth < 2) {
      await runServerDmTurn(ctx, nextTakeoverPrompt, {
        busyLabel: '🎭 DM 正在接管单位行动…',
        depth: depth + 1
      });
    }

    return { ok: !requireStatePatch || patchApplied, patchApplied };
  } catch (e) {
    broadcastStream({ done: true });
    runAction('set_last_failed_dm', { prompt: userPrompt });
    runAction('append_story', {
      sender: '系统错误',
      msgType: 'system',
      text: `⚠️ **LLM 错误**：${e.message}\n\n💡 请检查右上角「⚙️ AI」密钥/接口配置后，点击下方「🔄 重试上次 DM 请求」按钮。`
    });
    if (getState().combat?.active && getState().combat.awaitingDm) {
      runAction('combat_resume_after_dm', {});
    }
    releaseBusy();
    return { ok: false, error: e.message };
  }
}
