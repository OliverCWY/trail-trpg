import { STAT_NAMES } from './presets.mjs';
import {
  applyStatePatches,
  renderMarkdownStateForDm,
  buildDmRulesPrompt,
  buildPatchSchemaPrompt
} from './rules.mjs';
import { formatInitialStateYaml, formatTimelineForDm } from './state-yaml.mjs';

export const DM_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'roll_check',
      description: '为角色进行五维 d20 检定。',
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
      name: 'patch_state',
      description:
        '事务型全局状态补丁（任一路径错误将整批回滚）。path 必须使用点分格式（如 players.gs2.hp、enemies.<id>.faction、combat.units.<id>.dmControlled、weather、resources.补给、suggestions），勿用 / 开头。',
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
      name: 'start_combat',
      description: '触发回合制战斗。',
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
                tier: { type: 'string' },
                hp: { type: 'number' },
                atk: { type: 'number' },
                def: { type: 'number' },
                spd: { type: 'number' },
                pos: { type: 'string' },
                faction: { type: 'string', enum: ['enemy', 'ally', 'neutral'] },
                dmControlled: { type: 'boolean' },
                element: { type: 'string', description: '小怪/精英的单一元素属性（如 火/冰/雷/水/风/草/岩/金/木/土）' },
                elements: { type: 'array', items: { type: 'string' }, description: 'Boss 双元素混合数组（最多 2 种，如 ["火","雷"]），攻击时按概率随机造成其中一种元素伤' },
                elementChance: { type: 'number', description: '攻击附带元素的概率 0~1（默认单元素怪 0.65，双元素 Boss 0.75）' },
                weaknesses: { type: 'array', items: { type: 'string' } },
                toughness: { type: 'number' }
              },
              required: ['name', 'hp', 'atk']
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
    /我会按战斗日志结算最终|我将调用\s*[`'"]?(?:patch_state|end_combat|roll_check|start_combat)/i,
    /写入一条不含额外奖励的胜利归档|本次不重复修改时间或奖励|未产生部分结算/,
    /(?:patch_state|combat\.awaitingDm|combat\.actionCount|combat\.units\.)/i
  ];
  return patterns.some((re) => re.test(t));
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
    const needFullSnapshot = !curState.dmSnapshotSent;
    const timelineItems = [...(curState.pendingTimeline || [])];
    const timelineBlock = formatTimelineForDm(timelineItems);
    const pendingEvBlock = (curState.pendingEvents || []).length
      ? `## 待处理引擎事件\n${curState.pendingEvents.map(e => `- ${e}`).join('\n')}`
      : '';

    let stateContextBlock = '';
    if (needFullSnapshot) {
      stateContextBlock = [
        timelineBlock,
        formatInitialStateYaml(curState),
        buildPatchSchemaPrompt(curState),
        pendingEvBlock
      ].filter(Boolean).join('\n\n');
    } else {
      stateContextBlock = [timelineBlock, pendingEvBlock].filter(Boolean).join('\n\n');
    }

    // Drain consumed timeline BEFORE awaiting LLM so concurrent player edits during streaming are preserved!
    runAction('mark_dm_synced', {});

    const userContentForLlm = stateContextBlock
      ? `${userPrompt}\n\n---\n${stateContextBlock}`
      : userPrompt;

    const messages = [
      { role: 'system', content: buildStaticSystemPrompt(curState) },
      ...(curState.llmHistory || []).slice(-32),
      { role: 'user', content: userContentForLlm }
    ];
    const useTools = forceTools || curState.aiMeta?.useTools !== false;

    for (let step = 0; step < 4; step++) {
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
      if (trimmed && !skipMeta && !isDuplicateText(trimmed)) {
        committedChunks.push(trimmed);
        finalNarrative = finalNarrative ? `${finalNarrative}\n\n${trimmed}` : trimmed;
        runAction('append_story', { sender: 'AI DM', msgType: 'dm', text: trimmed });
      }
      if (!toolCalls.length) break;

      // Preserve interleaved reasoning_content when feeding tool calls back to the model.
      const assistantMsg = { role: 'assistant', content: content || '', tool_calls: toolCalls };
      if (reasoningContent) assistantMsg.reasoning_content = reasoningContent;
      messages.push(assistantMsg);

      let needsFollowUp = false;
      for (const tc of toolCalls) {
        const fname = tc.function?.name;
        let args = {};
        try {
          args = JSON.parse(tc.function?.arguments || '{}');
        } catch {}
        let toolResult = {};

        if (fname === 'roll_check') {
          needsFollowUp = true;
          const r = runAction('quick_roll', {
            playerId: args.player_id,
            stat: args.stat,
            dc: args.dc || 12,
            reason: args.reason || 'DM 检定'
          });
          toolResult = r?.result || { ok: true };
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
              note: trimmed ? '叙事已展示给玩家，无需重复前文。' : ''
            };
          } else {
            needsFollowUp = true;
            runAction('append_story', {
              sender: '落账回滚',
              msgType: 'system',
              text: `⚠️ ${pRes.error}`
            });
            toolResult = { ok: false, error: pRes.error };
          }
        } else if (fname === 'start_combat') {
          runAction('start_combat', args);
          toolResult = { ok: true, combatStarted: true };
        } else if (fname === 'end_combat') {
          needsFollowUp = true;
          runAction('dm_end_combat', args);
          toolResult = { ok: true, combatEnded: true, note: '战斗已结束，请务必输出一段中文战报与剧情收尾展示给玩家（不要只调用工具不说话）。' };
        }

        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify(toolResult)
        });
      }

      if (!needsFollowUp && finalNarrative.length >= 20) break;
    }

    // Fallback: if all tool-calling steps produced no visible narrative (e.g. after patch retries),
    // do 1 final tool-free pass so DM never forgets to write the battle summary / story!
    if (!finalNarrative.trim()) {
      const fbStreamId = `stream_${Date.now()}_final`;
      messages.push({ role: 'user', content: '所有状态结算已完成。现在请不要再调用任何工具，也不要提及补丁/归档/系统字段，直接用生动的小说体中文写出本轮叙事或战报总结给玩家（若玩家有战中改档请顺势吐槽）。' });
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
      if (fbTrimmed) {
        finalNarrative = fbTrimmed;
        runAction('append_story', { sender: 'AI DM', msgType: 'dm', text: fbTrimmed });
      }
    }

    const histUserEntry = needFullSnapshot
      ? [userPrompt, timelineBlock, formatInitialStateYaml(curState)].filter(Boolean).join('\n\n')
      : [userPrompt, timelineBlock].filter(Boolean).join('\n\n');
    runAction('push_llm_history', {
      user: histUserEntry,
      assistant: finalNarrative,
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
    return { ok: requireStatePatch && patchApplied, error: e.message };
  }
}
