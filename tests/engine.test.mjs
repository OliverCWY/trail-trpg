import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultCampaign, WORLD_PRESETS } from '../engine/presets.mjs';
import { getUnitEffectiveDef, resolveDamage } from '../engine/damage.mjs';
import { executeCommand } from '../engine/commands.mjs';
import { applyServerAction, startCombatState, advanceCombatQueue, rollCheck } from '../engine/actions.mjs';
import { sanitizeStateForPlayer, getEffectiveDef, getEncumbrance, getEffectiveStatMod } from '../engine/rules.mjs';
import { transitionWorld, previewWorldTransition } from '../engine/worlds.mjs';
import { getCombatRules } from '../engine/rulesets.mjs';
import { consumeFreeChain } from '../engine/events.mjs';
import { migrateCampaignState } from '../engine/migrate.mjs';

const basic = () => createDefaultCampaign('teyvat_mondstadt');
const v = (s, type, payload = {}) => executeCommand(s, { type, payload }).nextState;

test('P1 防御增益只计一次，护盾吸收与 HP 扣除独立计量', () => {
  const s = basic();
  const p = s.players[0]; p.def = 12; p.items = [];
  p.buffs.push({ id: 'testdef', name: '测试护甲', stat: 'def', delta: 10, turns: 3 });
  const u = { id: p.id, name: p.name, hp: 100, maxHp: 100, shield: 100, buffs: p.buffs, def: getEffectiveDef(p), isPlayer: true, pos: '近身' };
  assert.equal(getEffectiveDef(p), 22);
  assert.equal(getUnitEffectiveDef(u, s), 22);
  const r = resolveDamage({ state: s, target: u, rawAmount: 30, ignoreDef: true });
  assert.equal(r.finalDmg, 30);
  assert.equal(r.hpLost, 0);
  assert.equal(r.shieldAbsorbed, 30);
  assert.equal(u.shield, 70);
});

test('P1 保存技能保留 cost=0 / mult=0 / 召唤 / 削韧字段', () => {
  let s = basic(); const p = s.players[0];
  s = v(s, 'save_skill', { playerId: p.id, isNew: true, skill: {
    id: 'zero_test', name: '测试技能', damageType: '岩', scope: 'single', cost: 0, mult: 0,
    actionCost: 1, toughnessDmg: 0, summonName: '召唤测试', summonElement: '草',
    effects: [{ type: 'shield', base: 4 }], triggers: [{ event: 'onCounter', effects: [{ type: 'heal', base: 1 }] }]
  }});
  const sk = s.players[0].skills.find(x => x.id === 'zero_test');
  assert.equal(sk.cost, 0); assert.equal(sk.mult, 0); assert.equal(sk.toughnessDmg, 0);
  assert.equal(sk.summonName, '召唤测试'); assert.equal(sk.summonElement, '草');
  assert.equal(sk.effects[0].type, 'shield'); assert.equal(sk.triggers[0].event, 'onCounter');
});

test('P1 失败操作不会污染原状态与队友叠层', () => {
  const s = createDefaultCampaign('hsr_frostbell');
  startCombatState(s, [{ name: '沙包', hp: 10000, atk: 2, spd: 25, def: 1, weaknesses: ['物理'] }]);
  const before = structuredClone(s);
  const pid = s.combat.units.find(u => u.isPlayer && u.av === 0)?.id || s.players[0].id;
  assert.throws(() => executeCommand(s, { type: 'combat_action', payload: { playerId: pid, actionType: 'skill', skillId: 'nonexistent' } }), /找不到技能/);
  assert.deepEqual(s, before);
});

test('P0 One More 仅真实反应/击破触发，每主行动最多再动一次', () => {
  let s = basic(); s.players = [s.players[0]]; s.mods = ['p5_one_more'];
  const p = s.players[0]; p.mp = 99; p.maxMp = 99;
  const ability = { id: 'one_more_test', name: '反应试验', scope: 'single', cost: 0, mult: 1, damageType: '火', actionCost: 1, effects: [{ type: 'damage', base: 4, element: '火' }] };
  p.skills.push(ability);
  startCombatState(s, [{ name: '高血量靶子', hp: 100000, atk: 1, def: 0, spd: 40, aura: '冰' }]);
  const pid = p.id;
  const u0 = s.combat.units.find(u => u.id === pid);
  const foe = s.combat.units.find(u => !u.isPlayer && !u.isEnv && !u.isFate);
  u0.buffs.push({ name: '测试状态', id:'hold', turns: 3 });
  s = v(s, 'combat_action', { playerId: pid, actionType: 'skill', skillId: ability.id });
  assert.equal(s.combat.units.find(u => u.id === pid).extraTurnActive, true);
  assert.equal(s.players[0].buffs.find(b=>b.id==='hold').turns,3);
  s.combat.units.find(u => u.id === foe.id).aura = '冰';
  s = v(s, 'combat_action', { playerId: pid, actionType: 'skill', skillId: ability.id });
  assert.equal(s.storyLog.filter(m => m.text.includes('P5 One More!')).length,1);
  assert.equal(s.combat.units.find(u => u.id === pid).extraTurnActive,false);
});

test('P0 免费连锁公共预算包含追击与反击', () => {
  const s = basic(); s.combat = { active: true, freeChainUsed: 0 };
  assert.equal(consumeFreeChain(s,'counter'),true);
  assert.equal(consumeFreeChain(s,'followup'),true);
  assert.equal(consumeFreeChain(s,'oneMore'),false);
});

test('反击架势施放时不造成伤害，受击后才零 AV 自动反击', () => {
  let s = basic(); s.players = [s.players[0]];
  const p = s.players[0]; p.hp = 100; p.maxHp = 100; p.mp = 100; p.maxMp = 100;
  p.skills.push({ id: 'counter_test', name: '战术反击', archetype: '反击', scope: 'self', cost: 0, actionCost: 1 });
  startCombatState(s, [{ name: '单独的敌方', hp: 500, atk: 10, def: 0, spd: 25 }]);
  const enemy = s.combat.units.find(u => !u.isPlayer && !u.isSummon && !u.isFate);
  enemy.av = 9999;
  s = v(s, 'combat_action', { playerId: p.id, actionType: 'skill', skillId: 'counter_test' });
  const u = s.combat.units.find(u => u.id === p.id);
  const foe = s.combat.units.find(x => x.id === enemy.id);
  assert.equal(foe.hp, 500, '挂姿态不能主动打伤害');
  assert.equal(u.counterReady,true);
  assert.ok(u.shield > 0);
  // Force the enemy to act and hit the only player.
  foe.av = 0; u.av = 500;
  const originalRandom = Math.random;
  try { Math.random = () => 0.99; advanceCombatQueue(s); }
  finally { Math.random = originalRandom; }
  assert.ok(foe.hp < 500, '被击中后自动反击敌人');
  assert.ok(s.storyLog.some(m => m.text.includes('零 AV 反击')));
});

test('自然 1 强制大失败 / 自然 20 强制大成功', () => {
  const s = basic(); const p = s.players[0]; p.mods['感知'] = 100;
  const rand = Math.random;
  try { Math.random = () => 0; assert.equal(rollCheck(s, p.id, '感知', 5).tier, 'crit_fail');
    Math.random = () => 0.999; p.mods['感知'] = -100; assert.equal(rollCheck(s, p.id, '感知', 25).tier, 'crit_success'); }
  finally { Math.random = rand; }
});

test('视角过滤敌方意图/DM 设定/私密线索，感知或洞察解锁', () => {
  const s = basic(); const p1 = s.players[0], p2 = s.players[1];
  p1.mods['感知'] = 1; p2.privateClues = [{ title: '我知道的秘密' }];
  s.world.worldBible = 'DM 不公开的世界秘密';
  s.dmScratchpad = 'DM 私人手记';
  startCombatState(s, [{ name: '敌人', hp: 100, atk: 8, def: 1, spd: 35 }]);
  const enemy = s.combat.units.find(u => !u.isPlayer && !u.isSummon && !u.isFate);
  enemy.nextIntent = { label: 'AOE 全队危险', type: 'attack' };
  let view = sanitizeStateForPlayer(s, false, p1.id);
  assert.equal(view.combat.units.find(u => u.id === enemy.id).nextIntent, undefined);
  assert.equal(view.players[1].privateClues.length, 0);
  assert.equal(view.dmScratchpad, undefined);
  assert.equal(view.world.worldBible, undefined);
  p1.mods['感知'] = 2;
  view = sanitizeStateForPlayer(s, false, p1.id);
  assert.equal(view.combat.units.find(u => u.id === enemy.id).nextIntent.label, 'AOE 全队危险');
  p1.mods['感知'] = 1; p1.items.push({ name: '侦测器', type: 'consumable', tags: ['洞察'], slots: 1 });
  view = sanitizeStateForPlayer(s, false, p1.id);
  assert.ok(view.combat.units.find(u => u.id === enemy.id).nextIntent);
  assert.equal(sanitizeStateForPlayer(s, true, '').dmScratchpad, 'DM 私人手记');
});

test('世界转移预览冲突、保留角色/剧情、目标初始角色模式', () => {
  const s = basic(); const initialP = structuredClone(s.players); const target = WORLD_PRESETS.hsr_frostbell;
  const preview = previewWorldTransition(s, target, true);
  assert.equal(preview.keepPlayers,true);
  const kept = transitionWorld(s, target, true).nextState;
  assert.deepEqual(kept.players,initialP);
  assert.equal(kept.world.id,target.id);
  assert.ok(kept.storyLog.length >= s.storyLog.length);
  assert.ok(kept.archivedCampaigns.length >= 1);
  const fresh = transitionWorld(s, target, false).nextState;
  assert.equal(fresh.players[0].name,target.defaultPlayers[0].name);
});

test('提瓦特元素与星铁韧性混搭不映射属性', () => {
  const s = basic(); s.ruleModules = { elements: 'genshin_reaction', reaction: 'genshin_reaction', toughness: 'hsr_break', turnMode: 'round_robin' };
  const rules = getCombatRules(s);
  assert.ok(rules.elements.includes('草') && rules.elements.includes('岩'));
  assert.equal(rules.hasToughness,true);
  assert.equal(rules.hasReactions,true);
  startCombatState(s,[{name:'测试怪',hp:200,atk:5,spd:40,weaknesses:['草','岩'],toughness:80}]);
  const enemy = s.combat.units.find(u => !u.isPlayer && !u.isSummon && !u.isFate);
  assert.deepEqual(enemy.weaknesses,['草','岩']);
});

test('战役时钟满格进入 pendingEvents 与量子行囊每场景 1 次', () => {
  let s = basic(); s.mods = ['quantum_bag'];
  s = v(s,'clock_add',{ title:'敌人逼近',max:2 });
  const clock = s.clocks[0];
  s = v(s,'clock_progress',{ id:clock.id,delta:2 });
  assert.equal(s.clocks[0].progress,2);
  assert.ok(s.pendingEvents.some(x=>x.includes('敌人逼近')));
  const pid=s.players[0].id;
  s = v(s,'quantum_flashback',{ playerId:pid,text:'我预先准备了火把' });
  assert.throws(()=>v(s,'quantum_flashback',{ playerId:pid,text:'再次准备' }),/已使用/);
});

test('轻装不再额外增加敏捷且仍降低 MP 成本', () => {
  const s = basic(); const p = s.players[0]; p.items=[]; p.mods['敏捷']=3;
  assert.equal(getEncumbrance(p).dexBonus,0);
  assert.equal(getEffectiveStatMod(p,'敏捷'),3);
  assert.equal(getEncumbrance(p).mpMult,0.9);
});

test('战斗动作进入主 storyLog，并产出有序事件，不重复写 combat.log', () => {
  const s = basic(); s.players=[s.players[0]];
  startCombatState(s, [{name:'训练假人',hp:1000,spd:30,atk:1,def:0}]);
  assert.equal('log' in s.combat,false);
  const initialSeq=s.combat.eventSeq;
  const pid=s.players[0].id;
  const next=v(s,'combat_action',{playerId:pid,actionType:'attack'});
  assert.ok(next.combat.eventSeq>initialSeq);
  assert.ok(next.combat.turnEvents.some(e=>e.kind==='damage' && e.actorId===pid));
  assert.ok(next.storyLog.some(m=>m.type==='combat' && m.text.includes('普攻')));
  assert.equal('log' in next.combat,false);
});


test('v9.1 存档兼容迁移：旧战斗日志归并 storyLog 且没有重复字段', () => {
  const old = basic();
  delete old.ruleModules; delete old.quests; delete old.clocks; delete old.sceneSerial;
  old.combat.log = ['旧版普攻记录','旧版护盾记录'];
  const next = migrateCampaignState(old);
  assert.ok(next.ruleModules);
  assert.deepEqual(next.quests, []); assert.deepEqual(next.clocks, []);
  assert.equal('log' in next.combat,false);
  assert.ok(next.storyLog.some(m=>m.text==='旧版普攻记录'));
  const reloaded = migrateCampaignState(next);
  assert.equal(reloaded.storyLog.filter(m=>m.text==='旧版普攻记录').length,1);
});

test('组合技能效果预算阻止 0MP 超大盾和非法数字', () => {
  const s=basic();const pid=s.players[0].id;
  assert.throws(()=>v(s,'save_skill',{playerId:pid,isNew:true,skill:{id:'broken',name:'无穷盾',scope:'self',cost:0,effects:[{type:'shield',base:300}]}}),/预算/);
  assert.throws(()=>v(s,'save_skill',{playerId:pid,isNew:true,skill:{id:'nan',name:'非法盾',scope:'self',cost:8,effects:[{type:'shield',base:'oops'}]}}),/效果参数/);
});

test('单次战斗强撑起身有使用次数标记，不能反复发动', () => {
  let s=basic(); s.players=[s.players[0]];
  startCombatState(s,[{name:'高血量的敌人',hp:1000,atk:10,def:1,spd:40}]);
  s.players[0].hp=0; s.combat.units.find(u=>u.isPlayer).hp=0;
  // Once battle would end automatically if hit zero; emulate immediate post-hit choice.
  s=v(s,'second_wind',{playerId:s.players[0].id});
  assert.ok(s.players[0].hp>0);
  s.players[0].hp=0;s.combat.units.find(u=>u.isPlayer).hp=0;
  assert.throws(()=>v(s,'second_wind',{playerId:s.players[0].id}),/已经强撑/);
});
