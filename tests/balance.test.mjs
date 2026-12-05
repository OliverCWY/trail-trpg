import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultCampaign } from '../engine/presets.mjs';
import { executeCommand } from '../engine/commands.mjs';
import { startCombatState, advanceCombatQueue } from '../engine/actions.mjs';
import { resolveDamage, resolveGenshinReaction, resolveHsrHit } from '../engine/damage.mjs';
import { resolveElementHit, applySkillEffects, triggerSkillPassives } from '../engine/effects.mjs';
import { applyStatePatches, sanitizeStateForPlayer } from '../engine/rules.mjs';
import { applyWeatherPulse } from '../engine/weather.mjs';
import { BALANCE, areaFactor, delayAction, grantShield, currentCombatActor, upsertStatus, isLivingHostile, mitigation } from '../engine/balance.mjs';
import { buildTimelineEntries } from '../engine/state-yaml.mjs';
const basic = () => createDefaultCampaign('teyvat_mondstadt');
const cmd = (s,type,payload={}) => executeCommand(s,{type,payload}).nextState;
const encounter = (s=basic(), e={}) => { startCombatState(s,[{name:'靶子',hp:1000,atk:1,def:0,spd:40,...e}]); return s; };
const hostile = s => s.combat.units.find(isLivingHostile);
const current = s => currentCombatActor(s);

test('真实 DM start_combat 指令接入事务分发；拒绝空遭遇和覆盖战斗',()=>{
  const s=basic();
  assert.throws(()=>cmd(s,'start_combat',{enemies:[]}),/至少需要/);
  const n=cmd(s,'start_combat',{enemies:[{name:'守卫',hp:50,atk:7,def:0,spd:80}]});
  assert.equal(n.combat.phase,'fighting'); assert.equal(hostile(n).def,0); assert.equal(s.combat.active,false);
  assert.throws(()=>cmd(n,'start_combat',{enemies:[{name:'新敌人'}]}),/尚未结束/);
});
test('伤害为零不扣盾不扣血；过量伤害只记录实际 HP 损失',()=>{
  const s=encounter(), u=hostile(s); u.hp=3;u.shield=4;
  assert.deepEqual(resolveDamage({state:s,target:u,rawAmount:0}),{finalDmg:0,hpLost:0,shieldAbsorbed:0,isCrit:false});
  assert.equal(u.hp,3);assert.equal(u.shield,4);
  const r=resolveDamage({state:s,target:u,rawAmount:90,ignoreDef:true});
  assert.equal(r.hpLost,3);assert.equal(r.shieldAbsorbed,4);assert.equal(u.hp,0);assert.equal(s.combat.turnEvents.at(-1).hpLost,3);
});
test('减伤曲线单调且非零攻击不会因高防变成零；群攻收益次线性',()=>{
  for(const raw of [1,12,25,50,100]) for(let def=0;def<100;def++) assert.ok(mitigation(raw,def)>=mitigation(raw,def+1));
  assert.equal(mitigation(1,1000),1);assert.equal(areaFactor(2),1);
  assert.equal(areaFactor(6),1);assert.equal(areaFactor(3),1);
});
test('护盾受 50% HP 上限约束并同步角色；显式 DM 旧盾不被自动删除',()=>{
  const s=encounter(), u=current(s), p=s.players.find(p=>p.id===u.id); const cap=Math.round(u.maxHp*BALANCE.shieldFraction);
  assert.equal(grantShield(s,u,10000),cap);assert.equal(u.shield,cap);assert.equal(p.shield,cap);assert.equal(grantShield(s,u,9),0);
  u.shield=p.shield=cap+9;assert.equal(grantShield(s,u,4),0);assert.equal(u.shield,cap+9);
});
test('降雨附着潮湿并触发蒸发；大风通过护盾伤害管线',()=>{
  const s=encounter();s.nodes.find(n=>n.id===s.location).indoor=false;s.weather='细雨'; const e=hostile(s);
  applyWeatherPulse(s);assert.equal(e.aura,'潮湿');
  const r=resolveGenshinReaction(s,e,'火',20);assert.equal(r.dmg,26);assert.equal(r.reacted,true);
  e.aura='水';assert.equal(resolveGenshinReaction(s,e,'火',20).dmg,26);
  s.weather='大风';e.aura='火';e.shield=100;const hp=e.hp;applyWeatherPulse(s);assert.equal(e.hp,hp);assert.ok(e.shield<100);
});
test('零削韧不削韧；击破/反应使用结构化标记且控制不能永久推条',()=>{
  const s=encounter(createDefaultCampaign('hsr_frostbell'),{weaknesses:['火'],toughness:30}); const e=hostile(s);
  resolveHsrHit(s,e,'火',20,{toughnessDmg:0});assert.equal(e.toughness,30);
  const a=resolveElementHit(s,e,'火',20,{toughnessDmg:15});assert.equal(a.broke,false);assert.equal(a.reacted,false);
  const b=resolveElementHit(s,e,'火',20,{toughnessDmg:15});assert.equal(b.broke,true);
  e.av=0;e.spd=100;for(let i=0;i<10;i++)delayAction(s,e,100);assert.equal(e.av,15);
});
test('相同状态刷新而非无限叠加；组合效果的实际护盾增量正确',()=>{
  const s=encounter(),u=current(s),p=s.players.find(p=>p.id===u.id);
  upsertStatus(p,{id:'a',name:'测试',stat:'atk',delta:2,turns:2});upsertStatus(p,{id:'b',name:'测试',stat:'atk',delta:3,turns:3});
  assert.equal(p.buffs.filter(b=>b.name==='测试').length,1);assert.equal(p.buffs.find(b=>b.name==='测试').delta,3);
  applySkillEffects(s,u,p,{name:'盾',scope:'self',effects:[{type:'shield',base:999}]});
  assert.equal(s.combat.turnEvents.at(-1).shieldGained,Math.round(u.maxHp*BALANCE.shieldFraction));
  applySkillEffects(s,u,p,{name:'盾',scope:'self',effects:[{type:'shield',base:5}]});assert.equal(s.combat.turnEvents.at(-1).shieldGained,0);
});
test('组合被动不会将友军 DoT 误作敌方目标；环境与中立单位不被群攻命中',()=>{
  const s=encounter(),u=current(s),p=s.players.find(p=>p.id===u.id),e=hostile(s),env=s.combat.units.find(u=>u.isEnv);
  p.skills.push({name:'被动',scope:'single',triggers:[{event:'onDotTick',effects:[{type:'damage',base:20}]}]});
  const hp=e.hp;triggerSkillPassives(s,'onDotTick',{actor:u,target:u});assert.equal(e.hp,hp);
  const old=env.hp;applySkillEffects(s,u,p,{name:'群攻',scope:'aoe_enemies',effects:[{type:'damage',base:15}]});assert.equal(env.hp,old);assert.ok(e.hp<hp);
});
test('草原核在融化等提前返回反应前引爆；同一群攻的扩散最多一波',()=>{
  const s=encounter(basic(),{aura:'冰'});const e=hostile(s);s.combat.dendroCores=2;const hp=e.hp;
  const r=resolveGenshinReaction(s,e,'火',20,{allEnemies:[e],combat:s.combat});assert.equal(s.combat.dendroCores,0);assert.equal(e.hp,hp-20);assert.equal(r.dmg,30);
  const a={...e,id:'a',hp:100,aura:'火'},b={...e,id:'b',hp:100,aura:'火'};const budget={};
  resolveGenshinReaction(s,a,'风',20,{allEnemies:[a,b],reactionBudget:budget});const hpA=a.hp;resolveGenshinReaction(s,b,'风',20,{allEnemies:[a,b],reactionBudget:budget});assert.equal(a.hp,hpA);
});
test('AI 补丁与手工创建共享技能预算；整批非法补丁回滚',()=>{
  const s=basic(),p=s.players[0],before=structuredClone(s);
  const r=applyStatePatches(s,[{op:'add',path:'resources.摩拉',value:12},{op:'push',path:`players.${p.id}.skills`,value:{name:'巨盾',cost:0,effects:[{type:'shield',base:100}]}}]);
  assert.equal(r.ok,false);assert.deepEqual(s,before);
  const r2=applyStatePatches(s,[{op:'set',path:`players.${p.id}.hp`,value:'bad'}]);assert.equal(r2.ok,false);assert.deepEqual(s,before);
});
test('DM 修改角色上限、战斗护盾和位置时双方状态同步；重复 ID 回滚',()=>{
  const s=encounter(),u=current(s),p=s.players.find(p=>p.id===u.id);
  const r=applyStatePatches(s,[{op:'set',path:`players.${p.id}.maxHp`,value:70},{op:'set',path:`combat.units.${p.id}.shield`,value:13},{op:'set',path:`combat.units.${p.id}.pos`,value:'掩体'}]);assert.equal(r.ok,true);
  const pp=s.players.find(p=>p.id===u.id),uu=s.combat.units.find(x=>x.id===u.id);assert.equal(pp.hp,uu.hp);assert.equal(pp.maxHp,uu.maxHp);assert.equal(pp.shield,uu.shield);assert.equal(pp.pos,uu.pos);
  const before=structuredClone(s);assert.equal(applyStatePatches(s,[{op:'push',path:'combat.units',value:{id:uu.id,hp:20}}]).ok,false);assert.deepEqual(s,before);
});
test('等待 DM 时不能继续执行战斗/物品；房主可读取持久化待裁定请求',()=>{
  let s=encounter();const u=current(s);
  s=cmd(s,'combat_action',{playerId:u.id,actionType:'duo_combo',comboText:'尝试推倒石柱'});
  assert.equal(s.combat.awaitingDm,true);assert.match(s.combat.pendingDmPrompt,/推倒石柱/);assert.equal(sanitizeStateForPlayer(s,false,u.id).combat.pendingDmPrompt,undefined);
  assert.throws(()=>cmd(s,'combat_action',{playerId:u.id,actionType:'attack'}),/等待 DM/);
  s=cmd(s,'combat_resume_after_dm');assert.equal(s.combat.awaitingDm,false);assert.equal(s.combat.pendingDmPrompt,undefined);
});
test('战斗归档不包含环境轨；战后清理战斗护盾且不能重复结算',()=>{
  let s=encounter();const u=current(s),p=s.players.find(p=>p.id===u.id);grantShield(s,u,20);
  s=cmd(s,'dm_end_combat',{phase:'victory'});assert.equal(s.players.find(x=>x.id===p.id).shield,0);assert.equal(s.battleHistory[0].enemies.length,1);
  const gold=s.resources.摩拉;s=cmd(s,'combat_settle_demo');assert.equal(s.resources.摩拉-gold,35);assert.throws(()=>cmd(s,'combat_settle_demo'),/不能重复/);
});
test('普通弱点攻击与 DoT 注入不会误触 One More；公共预警仍保护具体技能',()=>{
  let s=encounter(createDefaultCampaign('hsr_frostbell'),{toughness:1000,weaknesses:['物理']});s.mods=['p5_one_more'];const u=current(s),p=s.players.find(p=>p.id===u.id);
  s=cmd(s,'combat_action',{playerId:p.id,actionType:'attack'});assert.equal(s.storyLog.filter(m=>m.text.includes('P5 One More!')).length,0);
  const e=hostile(s);e.nextIntent={type:'skill',label:'秘密技能名',skill:{scope:'aoe_allies'}};s.players[0].mods['感知']=0;
  const view=sanitizeStateForPlayer(s,false,s.players[0].id).combat.units.find(x=>x.id===e.id);assert.equal(view.nextIntent,undefined);assert.equal(view.publicIntent,'群体重击预警');
});
test('日志达到长度上限后，时间线仍能按新消息 ID 捕获事件',()=>{
  const s=basic();s.storyLog=Array.from({length:500},(_,i)=>({id:`id${i}`,sender:'系统',type:'system',text:`旧${i}`}));const n=structuredClone(s);n.storyLog.shift();n.storyLog.push({id:'new',sender:'系统',type:'system',text:'新事件'});
  assert.ok(buildTimelineEntries(s,n).some(e=>e.text.includes('新事件')));
});

test('预设遭遇有三档难度，人数较多时增加敌方行动单位；自定义 DM 敌人不缩放', async()=>{
  const {makeDemoEncounter}=await import('../engine/encounters.mjs');
  const s=basic(); const total=x=>x.enemies.reduce((n,e)=>n+e.hp,0);
  assert.ok(total(makeDemoEncounter(s,'training'))<total(makeDemoEncounter(s,'standard')));
  assert.ok(total(makeDemoEncounter(s,'standard'))<total(makeDemoEncounter(s,'challenge')));
  s.players=Array.from({length:6},(_,i)=>({...structuredClone(s.players[i%s.players.length]),id:`test${i}`}));
  assert.equal(makeDemoEncounter(s,'training').enemies.length,2);
  assert.equal(makeDemoEncounter(s,'standard').enemies.length,6);
  assert.throws(()=>makeDemoEncounter(s,'invalid'),/无效遭遇难度/);
  const n=cmd(s,'start_combat',{enemies:[{name:'自定义',hp:53,atk:2,def:0,spd:70}]});
  assert.equal(hostile(n).maxHp,53);
});
test('原版三种规则池的技能体系均能通过新版统一技能校验', async()=>{
  const {normalizeSkill}=await import('../engine/skill-schema.mjs');
  const {RULESETS}=await import('../engine/rulesets.mjs');
  for(const rs of Object.values(RULESETS)) for(const archetype of rs.archetypes) assert.equal(normalizeSkill({archetype}).archetype,archetype);
  assert.throws(()=>normalizeSkill({effects:[{type:'status',duration:{count:99}}]}),/持续时间/);
});
