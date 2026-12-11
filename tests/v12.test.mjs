import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultCampaign, WORLD_PRESETS } from '../engine/presets.mjs';
import { previewWorldTransition, transitionWorld } from '../engine/worlds.mjs';
import { applyServerAction, startCombatState, advanceCombatQueue, rollCheck } from '../engine/actions.mjs';
import { applyStatePatches, buildDmRulesPrompt, getEffectiveSpeed } from '../engine/rules.mjs';
import { extractDmState, formatInitialStateYaml } from '../engine/state-yaml.mjs';
import { resolveSkillPower, normalizeElement, BALANCE, MCMC_FORMULA, applyAdvancePct } from '../engine/balance.mjs';
import { resolveDamage, resolveGenshinReaction } from '../engine/damage.mjs';

test('v12: 两策略技能强度解析（数字 powerTier 自动算倍率 vs 手动倍率）与速度上限解除', () => {
  const autoSingle = resolveSkillPower({ scope: 'single', powerTier: 2 });
  assert.equal(autoSingle.autoComputed, true);
  assert.ok(autoSingle.mult >= 1.9 && autoSingle.mult <= 2.2);
  const autoHalf = resolveSkillPower({ scope: 'aoe_enemies', powerTier: 2.5 });
  assert.equal(autoHalf.autoComputed, true);
  assert.ok(autoHalf.mult > 0.82 && autoHalf.mult < 1.25);
  const manual = resolveSkillPower({ scope: 'single', mult: 1.75, cost: 9 });
  assert.equal(manual.autoComputed, false);
  assert.equal(manual.mult, 1.75);
  assert.equal(manual.cost, 9);

  // 速度无 160 硬上限
  assert.ok(BALANCE.speedMax >= 999);
  const s = createDefaultCampaign('teyvat_mondstadt');
  s.players[0].mods['敏捷'] = 10;
  s.players[0].items.push({ id: 'spd_boot', name: '疾风靴', type: 'gear', slots: 1, equipped: true, mods: { spd: 50 } });
  assert.ok(getEffectiveSpeed(s.players[0]) > 160);
});

test('v12: 修仙五行同源映射（金≡雷、木≡草、土≡岩）与弹射 5 段逐段结算', () => {
  assert.equal(normalizeElement('金'), '雷');
  assert.equal(normalizeElement('木'), '草');
  assert.equal(normalizeElement('土'), '岩');

  const s = createDefaultCampaign('xianxia_qingyun');
  startCombatState(s, [
    { name: '木灵妖狼A', hp: 180, atk: 10, def: 2, spd: 80, pos: '近身', aura: '木' },
    { name: '木灵妖狼B', hp: 180, atk: 10, def: 2, spd: 78, pos: '远处', aura: '木' }
  ]);
  // Ensure xx_p1 acts first
  const p1u = s.combat.units.find(u => u.id === 'xx_p1');
  p1u.av = 0;
  s.combat.units.forEach(u => { if (u.id !== 'xx_p1') u.av = 20; });

  applyServerAction(s, {
    type: 'combat_action',
    payload: { playerId: 'xx_p1', actionType: 'skill', skillId: 'xx_sk1' }
  });
  const totalHpLost = s.combat.units.filter(u => !u.isPlayer && !u.isEnv).reduce((acc, e) => acc + (e.maxHp - e.hp), 0);
  assert.ok(totalHpLost > 0, '弹射应造成伤害');
  const logText = s.storyLog.map(m => m.text).join('\n');
  assert.ok(logText.includes('弹射【庚金散剑诀】'), '应记录弹射日志');
  assert.ok(logText.includes('激化'), '金(雷)命中木(草)应触发激化反应');
});

test('v12: 技能 bonusBuff、advancePct 与 customEffect 暂停唤醒 DM', () => {
  const s = createDefaultCampaign('xianxia_qingyun');
  startCombatState(s, [{ name: '试剑傀儡', hp: 120, atk: 10, def: 4, spd: 90, pos: '近身' }]);
  const p2u = s.combat.units.find(u => u.id === 'xx_p2');
  const p1u = s.combat.units.find(u => u.id === 'xx_p1');
  p2u.av = 0;
  p1u.av = 15;
  s.combat.units.forEach(u => { if (!u.isPlayer) u.av = 25; });

  applyServerAction(s, {
    type: 'combat_action',
    payload: { playerId: 'xx_p2', actionType: 'skill', skillId: 'xx_sk4' }
  });
  assert.ok(s.players[0].buffs.some(b => b.name === '灵脉鼓舞'), '友方全体应获得 bonusBuff');
  assert.ok(p1u.av < 15, '拉条 25% 应缩短队友 AV');

  // Test customEffect pauses combat and emits triggerDmPrompt
  const s2 = createDefaultCampaign('cthulhu_mistport');
  startCombatState(s2, [{ name: '深潜者', hp: 100, atk: 12, def: 3, spd: 80 }]);
  const cp2 = s2.combat.units.find(u => u.id === 'coc_p2');
  cp2.av = 0;
  s2.combat.units.forEach(u => { if (u.id !== 'coc_p2') u.av = 25; });
  const res = applyServerAction(s2, {
    type: 'combat_action',
    payload: { playerId: 'coc_p2', actionType: 'skill', skillId: 'coc_sk4' }
  });
  assert.equal(s2.combat.awaitingDm, true, '带 customEffect 的技能应暂停战斗等待 DM');
  assert.ok(String(res.triggerDmPrompt || '').includes('自定义技能特效待裁定'));
});

test('v12: 克系 d100 检定与神界原罪2 双护甲 + 3站位地表交互', () => {
  const coc = createDefaultCampaign('cthulhu_mistport');
  const r = rollCheck(coc, 'coc_p1', '感知', 65, '观察青铜钟');
  assert.equal(r.mode, 'd100');
  assert.ok(r.raw >= 1 && r.raw <= 100);
  assert.ok(r.summary.includes('d100'));

  const dos = createDefaultCampaign('dos2_fortjoy');
  startCombatState(dos, [{ name: '净源守卫', hp: 100, atk: 12, def: 4, spd: 80, pos: '近身', physArmor: 30, magicArmor: 20 }]);
  assert.deepEqual(dos.combat.surfaces, { 近身: '', 远处: '', 掩体: '' });
  const guard = dos.combat.units.find(u => u.name === '净源守卫');
  const p1u = dos.combat.units.find(u => u.id === 'dos_p1');
  // Dual armor absorbs physical damage before HP
  const dmgRes = resolveDamage({ state: dos, source: p1u, target: guard, rawAmount: 15, damageType: '物理', ignoreDef: true });
  assert.equal(dmgRes.armorAbsorbed, 15);
  assert.equal(dmgRes.hpLost, 0);
  assert.equal(guard.physArmor, 15);

  // Oil + Fire surface explosion!
  p1u.av = 0;
  dos.combat.units.forEach(u => { if (u.id !== 'dos_p1') u.av = 25; });
  applyServerAction(dos, { type: 'combat_action', payload: { playerId: 'dos_p1', actionType: 'skill', skillId: 'dos_sk1' } });
  assert.equal(dos.combat.surfaces['近身'], '燃油');
  p1u.av = 0;
  dos.combat.units.forEach(u => { if (u.id !== 'dos_p1') u.av = 25; });
  applyServerAction(dos, { type: 'combat_action', payload: { playerId: 'dos_p1', actionType: 'skill', skillId: 'dos_sk2' } });
  assert.equal(dos.combat.surfaces['近身'], '火海');
});

test('v12: YAML 与 patch_state 100% 同构（无 clock、支持 visited / sceneLoot.<nodeId>）及 DM 规则提示词', () => {
  const s = createDefaultCampaign('teyvat_mondstadt');
  const dmObj = extractDmState(s);
  assert.equal('clock' in dmObj, false, 'YAML 快照内部不应包含只读 clock 字段');
  assert.equal(dmObj.nodes.n1.visited, true);
  assert.equal(dmObj.nodes.n2.visited, false);
  const yamlText = formatInitialStateYaml(s);
  assert.ok(yamlText.includes('当前游戏时间：'), '时间应在 YAML 代码块外的正文展示');

  const pRes = applyStatePatches(s, [
    { op: 'set', path: 'nodes.n2.visited', value: true },
    { op: 'push', path: 'sceneLoot.n2', value: { name: '风神瞳碎片', slots: 1 } },
    { op: 'set', path: 'clock', value: '第1天 下午 14:00' }
  ]);
  assert.equal(pRes.ok, true, pRes.error);
  assert.ok(s.visited.includes('n2'));
  assert.ok(s.sceneLoot.some(x => x.name === '风神瞳碎片' && x.nodeId === 'n2'));

  const prompt = buildDmRulesPrompt('xianxia_cultivation', ['dos2_surfaces']);
  assert.ok(prompt.includes('powerTier'));
  assert.ok(prompt.includes('bounce'));
  assert.ok(prompt.includes('4 名'));
  assert.ok(prompt.includes('combat.surfaces'));
});

test('v12.1: 风/岩 0.5 弱消耗元素量、同站位不限上限战区扩散与规则组示例注入', () => {
  const s = createDefaultCampaign('teyvat_mondstadt');
  startCombatState(s, [
    { name: '火史莱姆A', hp: 120, atk: 10, def: 2, spd: 80, pos: '近身', aura: '火' },
    { name: '冰史莱姆B', hp: 120, atk: 10, def: 2, spd: 79, pos: '近身', aura: '冰' },
    { name: '近战丘丘C', hp: 120, atk: 10, def: 2, spd: 78, pos: '近身' },
    { name: '远程弓手D', hp: 120, atk: 10, def: 2, spd: 77, pos: '远处' }
  ]);
  // Add a zone splash skill + wind skill for testing
  s.players[0].skills.push({ id: 'test_sp', name: '战区爆破', cost: 4, damageType: '火', scope: 'splash', powerTier: 2, mult: 1.45 });
  const p1u = s.combat.units.find(u => u.id === s.players[0].id);
  const enA = s.combat.units.find(u => u.name === '火史莱姆A');
  const enD = s.combat.units.find(u => u.name === '远程弓手D');
  s.combat.selectedEnemyId = enA.id;
  p1u.av = 0;
  s.combat.units.forEach(u => { if (u.id !== p1u.id) u.av = 25; });

  applyServerAction(s, { type: 'combat_action', payload: { playerId: p1u.id, actionType: 'skill', skillId: 'test_sp' } });
  // All 3 same-zone enemies (A, B, C) take damage; different-zone enemy D stays untouched!
  assert.ok(enA.hp < 120);
  assert.ok(s.combat.units.find(u => u.name === '近战丘丘C').hp < 120);
  assert.equal(enD.hp, 120, '跨站位敌人不应被同位扩散波及');

  // Test Wind 0.5 gauge consumption
  enA.aura = '火'; enA.auraGauge = 1.0;
  const r1 = resolveGenshinReaction(s, enA, '风', 20, { allEnemies: [enA], combat: s.combat, reactionBudget: {} });
  assert.equal(r1.reacted, true);
  assert.equal(enA.aura, '火', '风扩散 0.5 消耗后应保留 0.5 火元素量');
  assert.equal(enA.auraGauge, 0.5);
  const r2 = resolveGenshinReaction(s, enA, '风', 20, { allEnemies: [enA], combat: s.combat, reactionBudget: {} });
  assert.equal(r2.reacted, true);
  assert.equal(enA.aura, '', '第 2 次风扩散消耗完剩余 0.5 后应清空');

  const prompt = buildDmRulesPrompt('dos2_tactics', ['dos2_surfaces']);
  assert.ok(prompt.includes('焦油爆弹'), '规则池提示词应包含专属示例');
});

test('v12.2: DoT 首击与重复施加引爆精确伤害、powerTier 治疗统一来源、推拉条实际移动量与上限', () => {
  assert.equal(MCMC_FORMULA.splashMain, 1.45);
  assert.equal(MCMC_FORMULA.splashAdjSamePos, 0.8);
  assert.equal(MCMC_FORMULA.dotInitial, 0.65);
  assert.equal(MCMC_FORMULA.dotDetonate, 1.15);

  const s = createDefaultCampaign('teyvat_mondstadt');
  startCombatState(s, [{ name: '测试靶子', hp: 300, atk: 10, def: 0, spd: 100, pos: '近身' }]);
  const p = s.players[0];
  p.mp = 40;
  p.skills.push({ id: 'dot_sk', name: '腐毒箭', cost: 4, damageType: '草', scope: 'single', mult: 1.5, applyDot: true });
  p.skills.push({ id: 'heal_tier4', name: '大圣光术', cost: 2, mult: 0.2, powerTier: 4, damageType: '水', scope: 'ally_single' });

  const p1u = s.combat.units.find(u => u.id === p.id);
  const en = s.combat.units.find(u => u.name === '测试靶子');
  s.combat.selectedEnemyId = en.id;

  // 1st cast: initial hit MUST deal > 0 damage and attach DoT
  p1u.av = 0; s.combat.units.forEach(u => { if (u.id !== p1u.id) u.av = 25; });
  applyServerAction(s, { type: 'combat_action', payload: { playerId: p.id, actionType: 'skill', skillId: 'dot_sk' } });
  const hpAfterFirst = en.hp;
  assert.ok(hpAfterFirst < 300, `DoT 首击应造成非零伤害，实际 hp=${hpAfterFirst}`);
  assert.ok((en.buffs || []).some(b => b.dot > 0), '应挂载持续伤害 DoT');

  // 2nd cast: re-applying MUST detonate existing DoT at 1.15x (total dmg > 1st hit alone)
  p1u.av = 0; s.combat.units.forEach(u => { if (u.id !== p1u.id) u.av = 25; });
  applyServerAction(s, { type: 'combat_action', payload: { playerId: p.id, actionType: 'skill', skillId: 'dot_sk' } });
  const hpLostSecond = hpAfterFirst - en.hp;
  assert.ok(hpLostSecond > (300 - hpAfterFirst), '重复施加 DoT 应触发 1.15× 引爆额外伤害');

  // powerTier: 4 healing with stale mult=0.2 MUST use resolved mult (~2.0) instead of 0.2!
  p.hp = 10; p1u.hp = 10;
  p1u.av = 0; s.combat.units.forEach(u => { if (u.id !== p1u.id) u.av = 25; });
  applyServerAction(s, { type: 'combat_action', payload: { playerId: p.id, actionType: 'skill', skillId: 'heal_tier4', allyId: p.id } });
  assert.ok(p.hp >= 40, `powerTier=4 治疗应按解析倍率恢复大量 HP，实际 hp=${p.hp}`);

  // applyAdvancePct: actual AV moved & 1.5x cycle anti-stunlock cap
  en.spd = 100; en.av = 1.0;
  const movedAdv = applyAdvancePct(s, en, 0.6);
  assert.equal(movedAdv, 1, '剩余 1 AV 时拉条 60% 应返回实际移动量 1 AV');
  assert.equal(en.av, 0);

  en.av = 10;
  for (let i = 0; i < 4; i++) applyAdvancePct(s, en, -0.6);
  assert.ok(en.av <= 15, `连续推条应受 1.5×周期上限(15 AV)约束，实际 av=${en.av}`);
});

test('v12.3: 新版三大世界预设均可正常预览并完成世界切换', () => {
  const base = createDefaultCampaign('teyvat_mondstadt');
  for (const key of ['xianxia_qingyun', 'cthulhu_mistport', 'dos2_fortjoy']) {
    const w = WORLD_PRESETS[key];
    const pv = previewWorldTransition(base, w, true);
    assert.equal(pv.to, w.title);
    const { nextState } = transitionWorld(base, w, false);
    assert.equal(nextState.rulesetId, w.rulesetId);
    assert.equal(nextState.world.id, w.id);
    if (key === 'cthulhu_mistport') assert.equal(nextState.ruleModules.reaction, 'none');
  }
});

test('v12.5: 战中换装、战斗外强撑起身、提瓦特煎蛋复活、战后 combat.units.<playerId> 兜底', () => {
  const s = createDefaultCampaign('teyvat_mondstadt');
  // 战中换装生效且同步战斗单位
  startCombatState(s, [{ name: '史莱姆', hp: 60, atk: 8, def: 2, spd: 90 }]);
  const p1 = s.players[0];
  p1.items.push({ id: 'cannon', name: '测试大剑', type: 'gear', slotType: 'weapon', slots: 1, equipped: false, mods: { atk: 50 } });
  const p1u = s.combat.units.find(u => u.id === p1.id); p1u.av = 0; s.combat.units.forEach(u => { if (u.id !== p1.id) u.av = 25; });
  const beforeAtk = p1u.atk;
  applyServerAction(s, { type: 'toggle_equip', payload: { playerId: p1.id, itemId: 'cannon' } });
  assert.ok(s.combat.actionCount >= 1, '战中换装应计入行动次数');
  assert.ok(s.combat.units.find(u => u.id === p1.id).atk > beforeAtk, '战中换装应实时同步战斗单位攻击力');

  // 结束战斗后对 combat.units.gs1.hp 打补丁不回滚，自动兜底到 players.gs1.hp
  applyServerAction(s, { type: 'dm_end_combat', payload: { phase: 'defeat', reason: '剧情结束', closeImmediately: true } });
  const pr = applyStatePatches(s, [{ op: 'set', path: 'combat.units.gs1.hp', value: 0 }, { op: 'set', path: 'location', value: 'n2' }, { op: 'set', path: 'notes', value: ['提瓦特被天基炮轰碎'] }]);
  assert.equal(s.location, 'n2');
  assert.deepEqual(s.notes, ['提瓦特被天基炮轰碎']);
  assert.equal(pr.ok, true, pr.error);
  assert.equal(s.players[0].hp, 0);

  // 战斗外支持复活道具（提瓦特煎蛋）与强撑起身
  applyServerAction(s, { type: 'use_item', payload: { playerId: s.players[0].id, itemId: 'git3b' } });
  assert.equal(s.players[0].hp, 30, '提瓦特煎蛋应能将 0 HP 角色复活至 30 HP');

  s.players[0].hp = 0;
  applyServerAction(s, { type: 'second_wind', payload: { playerId: s.players[0].id } });
  assert.ok(s.players[0].hp > 0, '战斗外濒死角色应允许强撑起身');
});

test('v12.8: 小怪单元素指定与 Boss 双元素混合按概率触发元素攻击', () => {
  const s = createDefaultCampaign('teyvat_mondstadt');
  startCombatState(s, [
    { name: '火史莱姆', hp: 50, atk: 12, def: 2, spd: 120, element: '火', elementChance: 1.0 },
    { name: '霜雷魔偶', tier: 'boss', hp: 200, atk: 18, def: 5, spd: 115, elements: ['冰', '雷'], elementChance: 1.0 }
  ]);
  const slime = s.combat.units.find(u => u.name === '火史莱姆');
  const boss = s.combat.units.find(u => u.name === '霜雷魔偶');
  assert.deepEqual(slime.elements, ['火']);
  assert.deepEqual(boss.elements, ['冰', '雷']);
  assert.equal(boss.elementChance, 1.0);

  // Make enemies act before players
  slime.av = 0; boss.av = 0.5; s.combat.units.filter(u => u.isPlayer).forEach(u => { u.av = 30; u.mods = {}; });
  s.players.forEach(p => { p.mods['敏捷'] = -3; });
  advanceCombatQueue(s);
  const logs = s.storyLog.map(m => m.text).join('\n');
  assert.ok(/\[火\]|\[冰\]|\[雷\]/.test(logs) || s.combat.units.some(u => u.isPlayer && u.aura), '元素怪/双元素Boss行动应触发元素伤或附着');
});

test('v12.9: 战场提前关闭后执行 combat_mark_settled 不再抛错崩溃', () => {
  const s = createDefaultCampaign('teyvat_mondstadt');
  startCombatState(s, [{ name: '史莱姆', hp: 50, atk: 5, def: 1, spd: 80 }]);
  applyServerAction(s, { type: 'dm_end_combat', payload: { phase: 'victory', reason: '秒杀', closeImmediately: true } });
  assert.equal(s.combat.active, false);
  // Must NOT throw even though combat is already closed!
  applyServerAction(s, { type: 'combat_mark_settled', payload: {} });
  assert.equal(s.battleHistory[0].dmSettled, true);
});

test('v13.0: 撤离战场第3次保底必成、自由改卡开关与禁止状态栏/剧透提示词', () => {
  const s = createDefaultCampaign('teyvat_mondstadt');
  startCombatState(s, [{ name: '铁甲守卫', hp: 200, atk: 5, def: 5, spd: 50 }]);
  s.combat.fleeAttempts = 2;
  const p1u = s.combat.units.find(u => u.id === s.players[0].id);
  p1u.av = 0; s.combat.units.forEach(u => { if (u.id !== p1u.id) u.av = 30; });
  applyServerAction(s, { type: 'combat_action', payload: { playerId: s.players[0].id, actionType: 'flee' } });
  assert.equal(s.combat.phase, 'fled', '第 3 次撤退尝试必须保底成功');

  applyServerAction(s, { type: 'toggle_free_edit', payload: {} });
  assert.equal(s.allowFreeEdit, true);

  const prompt = buildDmRulesPrompt('cthulhu_d100', ['private_clues']);
  assert.ok(prompt.includes('严禁在回复末尾手动拼接'));
  assert.ok(prompt.includes('严禁把具体密文写进公开正文'));
});

test('v13.2: 补丁容错（幂等删除物品、inventory别名、未知体系降级、set skills/items upsert、combat.phase容错）', () => {
  const s = createDefaultCampaign('xianxia_qingyun');
  const res = applyStatePatches(s, [
    { op: 'remove', path: 'players.xx_p1.inventory', value: '不存在的圣人丸' },
    { op: 'set', path: 'players.xx_p1.items.xx_loot_core', value: { name: '妖兽灵核', slots: 1 } },
    { op: 'set', path: 'players.xx_p1.skills.xx_sk5', value: { name: '天道圣裁', scope: 'aoe_enemies', archetype: '未知自定义体系', powerTier: 4 } },
    { op: 'set', path: 'combat.phase', value: 'victory' }
  ]);
  assert.equal(res.ok, true, res.error);
  assert.ok(s.players[0].items.some(it => it.name === '妖兽灵核'));
  assert.ok(s.players[0].skills.some(sk => sk.id === 'xx_sk5' && sk.archetype === '直伤'));
});

test('v13.4 audit coalescing: clamped edits & +1/-1 undo cancel cleanly in timeline', async () => {
  const { buildTimelineEntries, appendTimeline, computeAtomicDiff } = await import('../engine/state-yaml.mjs');
  const { executeCommand } = await import('../engine/commands.mjs');
  const { createDefaultCampaign } = await import('../engine/presets.mjs');

  const s0 = createDefaultCampaign();
  s0.dmSnapshotSent = true;
  const pid = s0.players[0].id;
  // 1. Clamped edit: set 力量 to 99 (clamps to 6), then set 力量 to 99 again (0 diff!)
  const { nextState: s1 } = executeCommand(s0, { type: 'edit_player', payload: { playerId: pid, fields: { mods: { 力量: 99 } } } });
  const d1 = computeAtomicDiff(s0, s1);
  assert.equal(d1.length, 1);
  assert.equal(d1[0].after, 6);

  const { nextState: s1Repeat } = executeCommand(s1, { type: 'edit_player', payload: { playerId: pid, fields: { mods: { 力量: 99 } } } });
  assert.equal(computeAtomicDiff(s1, s1Repeat).length, 0);

  // 2. Undo edit (+1 then -1) with manual audit storyLog line present: must cancel to 0 timeline entries!
  const { nextState: sPlus } = executeCommand(s0, { type: 'mod_resource', payload: { key: '补给', delta: 1 } });
  sPlus.storyLog.push({ id: 'm_audit_1', sender: '手动改动', type: 'system', isManualAudit: true, text: '🕵️【明目张胆改档】qq：resources.补给: 5 → 6', time: '02:00' });
  let tl = appendTimeline([], buildTimelineEntries(s0, sPlus, { sourceLabel: '玩家明目张胆改档' }));
  assert.equal(tl.length, 1);

  const { nextState: sUndo } = executeCommand(sPlus, { type: 'mod_resource', payload: { key: '补给', delta: -1 } });
  tl = appendTimeline(tl, buildTimelineEntries(sPlus, sUndo, { sourceLabel: '玩家明目张胆改档' }));
  assert.equal(tl.length, 0);
});

test('v13.4 patch_state tolerates read-only combat.* fields & remove combat.units.<id>, and meta-chatter filter works', async () => {
  const { applyStatePatches } = await import('../engine/rules.mjs');
  const { isTechnicalMetaChatter } = await import('../engine/dm-runner.mjs');
  const { createDefaultCampaign } = await import('../engine/presets.mjs');

  const st = createDefaultCampaign();
  st.combat.active = true;
  st.combat.units = [{ id: 'sum_1', name: '浮游炮', isPlayer: false, isSummon: true, hp: 10, maxHp: 10 }];
  const res = applyStatePatches(st, [
    { op: 'set', path: 'combat.awaitingDm', value: false },
    { op: 'set', path: 'combat.actionCount', value: 12 },
    { op: 'remove', path: 'combat.units.sum_1' },
    { op: 'push', path: 'notes', value: '战后归档' }
  ]);
  assert.equal(res.ok, true);
  assert.equal(st.combat.units.length, 0);

  assert.equal(isTechnicalMetaChatter('上一次补丁被引擎拒绝，因为当前快照不允许写入 `combat.awaitingDm`；整批变更已回滚。'), true);
  assert.equal(isTechnicalMetaChatter('我会按战斗日志结算最终生命、护盾与已消耗的奇珍胶囊，写入一条不含额外奖励的胜利归档。'), true);
  assert.equal(isTechnicalMetaChatter('接驳舱的应急灯在硝烟中闪烁，岚星甩了甩发烫的重锤，脚下是一地冒烟的机兵零件。'), false);
});

test('v13.5 updater: semver compare works cleanly', async () => {
  const { isNewerVersion, parseSemver } = await import('../engine/updater.mjs');
  assert.deepEqual(parseSemver('v13.5.0'), [13, 5, 0]);
  assert.equal(isNewerVersion('13.5.0', '13.4.0'), true);
  assert.equal(isNewerVersion('v13.5.1', '13.5.0'), true);
  assert.equal(isNewerVersion('13.5.0', '13.5.0'), false);
  assert.equal(isNewerVersion('13.4.9', '13.5.0'), false);
});

test('v13.6 migration: migrateDataDir backs up & migrates legacy saves, buff title fallback works', async () => {
  const fsMod = await import('node:fs');
  const osMod = await import('node:os');
  const pathMod = await import('node:path');
  const { migrateDataDir, CURRENT_SCHEMA_VERSION } = await import('../engine/migrate.mjs');
  const { applyStatePatches, buildDmRulesPrompt } = await import('../engine/rules.mjs');
  const { createDefaultCampaign } = await import('../engine/presets.mjs');

  const tmp = fsMod.mkdtempSync(pathMod.join(osMod.tmpdir(), 'trail-mig-'));
  try {
    const legacy = createDefaultCampaign();
    delete legacy.schemaVersion;
    delete legacy.allowFreeEdit;
    delete legacy.players[0].privateClues;
    fsMod.writeFileSync(pathMod.join(tmp, 'campaign.json'), JSON.stringify(legacy));
    fsMod.writeFileSync(pathMod.join(tmp, 'ai_config.json'), JSON.stringify({ apiUrl: 'http://x', model: 'm' }));

    const res = migrateDataDir(tmp, { backupLabel: 'test-upgrade' });
    assert.ok(res.backupDir && fsMod.existsSync(pathMod.join(res.backupDir, 'campaign.json')));
    assert.ok(res.migratedFiles.includes('campaign.json'));
    assert.ok(res.migratedFiles.includes('ai_config.json'));

    const migrated = JSON.parse(fsMod.readFileSync(pathMod.join(tmp, 'campaign.json'), 'utf8'));
    assert.equal(migrated.schemaVersion, CURRENT_SCHEMA_VERSION);
    assert.ok(Array.isArray(migrated.players[0].privateClues));

    // Buff title fallback + anti-monkey-paw prompt
    const st = createDefaultCampaign();
    const pRes = applyStatePatches(st, [{ op: 'push', path: `players.${st.players[0].id}.buffs`, value: { title: '毁灭星神降临', turns: 3 } }]);
    assert.equal(pRes.ok, true);
    assert.equal(st.players[0].buffs.at(-1).name, '毁灭星神降临');
    assert.ok(buildDmRulesPrompt('hsr_combat', []).includes('禁止猴爪式削弱'));
  } finally {
    fsMod.rmSync(tmp, { recursive: true, force: true });
  }
});

test('v13.6 restart wipes DM memory: transitionWorld(keepPlayers=false) leaves zero llmHistory/summary/timeline/audit', async () => {
  const { transitionWorld } = await import('../engine/worlds.mjs');
  const { createDefaultCampaign, WORLD_PRESETS } = await import('../engine/presets.mjs');
  const prev = createDefaultCampaign('hsr_combat');
  prev.dmSnapshotSent = true;
  prev.llmHistory = [{ role: 'user', content: 'old' }, { role: 'assistant', content: 'old reply' }];
  prev.summaryPrefix = 'old summary';
  prev.pendingTimeline = [{ time: '01:00', source: '玩家明目张胆改档', kind: 'diff', text: 'old cheat' }];
  prev.pendingEvents = ['old event'];
  prev._pendingAudit = { 'resources.补给': { baseline: 5, current: 99 } };

  const { nextState } = transitionWorld(prev, Object.values(WORLD_PRESETS)[0], false);
  assert.equal(nextState.llmHistory.length, 0);
  assert.equal(nextState.summaryPrefix, '');
  assert.equal(nextState.pendingTimeline.length, 0);
  assert.equal(nextState.pendingEvents.length, 0);
  assert.equal(nextState.dmSnapshotSent, false);
  assert.deepEqual(nextState._pendingAudit, {});
});


test('v14.0: enemy templates, apply_damage settlement, explicit shieldVal, counterCharges limit & summon HP', async () => {
  const { ENEMY_TEMPLATES, resolveEnemyFromTemplate } = await import('../engine/encounters.mjs');
  assert.ok(ENEMY_TEMPLATES.minion_melee.spd >= 108);
  const resolved = resolveEnemyFromTemplate({ name: '脉冲机兵', template: 'fast_skirmisher' });
  assert.equal(resolved.spd, 126);
  assert.equal(resolved.hp, 52);

  const state = createDefaultCampaign('hsr_frostbell');
  // 1. Out-of-combat skill cast (heal & shield)
  state.players[0].hp = 60;
  const mpBefore = state.players[1].mp;
  applyServerAction(state, { type: 'cast_skill_out_of_combat', payload: { playerId: 'sr2', skillId: 'srk6', targetId: 'sr1' } });
  assert.ok(state.players[0].hp > 60, '战外治疗技能应恢复血量');
  assert.ok(state.players[1].mp < mpBefore, '战外施法应消耗 MP');

  // 2. dm_apply_damage routes through shield & def
  state.players[0].shield = 20;
  const hpPre = state.players[0].hp;
  const dmgRes = applyServerAction(state, {
    type: 'dm_apply_damage',
    payload: { reason: '高压蒸汽管道爆裂', targets: [{ target_id: 'sr1', damage: 25, element: '火' }] }
  });
  assert.equal(dmgRes.ok, true);
  assert.ok(dmgRes.results[0].shieldAbsorbed > 0, 'apply_damage 应优先扣除护盾');
  assert.ok(state.players[0].hp <= hpPre);

  // 3. Explicit shieldVal on 琥珀壁垒 & counterCharges limit on 战术反击架势 & real summon HP
  const srk2 = state.players[0].skills.find(s => s.id === 'srk2');
  assert.equal(srk2.shieldVal, 20);
  const srk3 = state.players[0].skills.find(s => s.id === 'srk3');
  assert.equal(srk3.counterCharges, 2);

  applyServerAction(state, {
    type: 'start_combat',
    payload: {
      reason: '模板遇敌测试',
      enemies: [
        { name: '速攻机兵A', template: 'fast_skirmisher', element: '雷' },
        { name: '近战机兵B', template: 'minion_melee', element: '物理' }
      ]
    }
  });
  const enA = state.combat.units.find(u => u.name === '速攻机兵A');
  assert.equal(enA.spd, 126);

  // Cast 琥珀壁垒 -> grants shield & emits shield event
  state.combat.units.forEach(u => { u.av = u.id === 'sr1' ? 0 : 30; });
  applyServerAction(state, { type: 'combat_action', payload: { playerId: 'sr1', actionType: 'skill', skillId: 'srk2' } });
  const sr1Unit = state.combat.units.find(u => u.id === 'sr1');
  assert.ok(sr1Unit.shield >= 20, '琥珀壁垒应按 shieldVal 发放护盾');
  assert.ok(state.combat.turnEvents.some(e => e.kind === 'shield' && e.targetId === 'sr1'));

  // Cast 召唤 -> real HP (not 999)
  state.combat.units.forEach(u => { u.av = u.id === 'sr2' ? 0 : 30; });
  applyServerAction(state, { type: 'combat_action', payload: { playerId: 'sr2', actionType: 'skill', skillId: 'srk5' } });
  const sumUnit = state.combat.units.find(u => u.isSummon);
  assert.ok(sumUnit && sumUnit.maxHp >= 30 && sumUnit.maxHp < 200, '召唤物应拥有真实血量上限而非999');

  // Cast 反击架势 -> sets counterCharges = 2
  state.combat.units.forEach(u => { u.av = u.id === 'sr1' ? 0 : 30; });
  applyServerAction(state, { type: 'combat_action', payload: { playerId: 'sr1', actionType: 'skill', skillId: 'srk3' } });
  assert.equal(sr1Unit.counterReady, true);
  assert.equal(sr1Unit.counterCharges, 2);
});

test('v14.0: set nodes.<newId> auto-creates map node, aligned tool-call llmHistory, preset clocks & YAML comments', async () => {
  const { sliceHistoryAligned, DM_TOOLS } = await import('../engine/dm-runner.mjs');
  const { formatGameClock } = await import('../engine/rules.mjs');
  const { formatInitialStateYaml, formatTimelineForDm } = await import('../engine/state-yaml.mjs');

  // 1. DM_TOOLS includes new helper tools
  const toolNames = new Set(DM_TOOLS.map(x => x.function.name));
  for (const name of ['apply_damage', 'add_map_node', 'add_scene_loot', 'add_world_event']) {
    assert.ok(toolNames.has(name), `DM_TOOLS 应包含 ${name}`);
  }

  // 2. set nodes.<newId> creates node without throwing rollback error
  const state = createDefaultCampaign('hsr_frostbell');
  const pRes = applyStatePatches(state, [
    { op: 'set', path: 'nodes.navi_tower', value: { name: '废弃导航塔', icon: '🗼', desc: '建站期遗留设施', danger: 3 } }
  ]);
  assert.equal(pRes.ok, true);
  const nt = state.nodes.find(n => n.id === 'navi_tower');
  assert.ok(nt && nt.name === '废弃导航塔');
  assert.ok(state.known.includes('navi_tower'));
  assert.ok(state.nodes.find(n => n.id === state.location).links.includes('navi_tower'));

  // 3. push_llm_history preserves tool_calls + tool responses & sliceHistoryAligned never orphans tool msgs
  applyServerAction(state, {
    type: 'push_llm_history',
    payload: {
      messages: [
        { role: 'user', content: '行动1' },
        { role: 'assistant', content: '', tool_calls: [{ id: 'tc1', type: 'function', function: { name: 'roll_check', arguments: '{}' } }] },
        { role: 'tool', tool_call_id: 'tc1', content: '{"ok":true}' },
        { role: 'assistant', content: '检定结果描写' },
        { role: 'user', content: '行动2' },
        { role: 'assistant', content: '回复2' }
      ]
    }
  });
  assert.equal(state.llmHistory.length, 6);
  const sliced = sliceHistoryAligned(state.llmHistory, 4);
  assert.equal(sliced[0].role, 'user');
  assert.equal(sliced[0].content, '行动2');

  // 4. Preset startHour & timedEvents sanity
  const xx = createDefaultCampaign('xianxia_qingyun');
  assert.equal(xx.world.startHour, 17);
  xx.resources['时间(小时)'] = 6;
  assert.ok(formatGameClock(xx).clockStr.includes('23:00'), '修仙子时事件应在 23:00 触发');

  const cp = createDefaultCampaign('cyberpunk');
  assert.equal(cp.world.startHour, 2);
  assert.ok(formatGameClock(cp).clockStr.includes('02:00'), '赛博开场白凌晨两点应对齐 02:00');

  // 5. YAML schema comments & anti-repatch cheat header
  const yamlSnap = formatInitialStateYaml(state);
  assert.ok(yamlSnap.includes('# 结构说明') && yamlSnap.includes('add_map_node'));
  const tl = formatTimelineForDm([{ time: '23:13', source: '玩家明目张胆改档', text: 'resources.信用点: 2000000' }]);
  assert.ok(tl.includes('已经实时写入并生效于当前存档'));
});
