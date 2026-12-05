import { resolveSkillPower } from '../engine/balance.mjs';
/** Reproducible heuristic playtest, no API keys or dependencies. Usage: node scripts/balance-sim.mjs [original-project-dir] [trials=80] */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const baseline = process.argv[2];
const trials = Math.max(1, Math.min(1000, Number(process.argv[3]) || 80));
const versions = baseline ? [['original',resolve(baseline)],['revised',resolve(new URL('..',import.meta.url).pathname)]] : [['revised',resolve(new URL('..',import.meta.url).pathname)]];
const cases = ['teyvat_mondstadt','hsr_frostbell','fantasy','cyberpunk'].flatMap(world=>['basic','tactical'].map(policy=>({world,policy,size:2,difficulty:'training'}))).concat([1,4,6].map(size=>({world:'teyvat_mondstadt',policy:'tactical',size,difficulty:'training'})));
const added = ['standard','challenge'].flatMap(difficulty=>['teyvat_mondstadt','hsr_frostbell','fantasy','cyberpunk'].flatMap(world=>['basic','tactical'].map(policy=>({world,policy,size:2,difficulty})))).concat(['standard','challenge'].flatMap(difficulty=>[1,4,6].map(size=>({world:'teyvat_mondstadt',policy:'tactical',size,difficulty}))));
const seeded = seed => { let s=seed>>>0; return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;}; };
const results=[];
for(const [version,dir] of versions){
 const { createDefaultCampaign }=await import(pathToFileURL(resolve(dir,'engine/presets.mjs')));
 const { applyServerAction }=await import(pathToFileURL(resolve(dir,'engine/actions.mjs')));
 const { getEffectiveMpCost }=await import(pathToFileURL(resolve(dir,'engine/rules.mjs')));
 let currentActor;
 if(version==='revised') ({currentCombatActor:currentActor}=await import(pathToFileURL(resolve(dir,'engine/balance.mjs'))));
 for(const {world,policy,size,difficulty} of (version==='revised'?[...cases,...added]:cases)){
  let win=0,defeat=0,stall=0,actions=0,remainingHP=0,remainingMP=0,downs=0;
  for(let i=0;i<trials;i++){
   const restore=Math.random; Math.random=seeded(1729+i*7919);
   try{
    const s=createDefaultCampaign(world);const defaults=s.players;
    s.players=Array.from({length:size},(_,j)=>{const p=structuredClone(defaults[j%defaults.length]);p.id=`sim_${j}`;p.name+=`-${j+1}`;return p;});
    applyServerAction(s,{type:'combat_start_demo',payload:{difficulty}});
    let decisions=0;
    while(s.combat.phase==='fighting' && decisions++<160){
     const actor=currentActor?currentActor(s):s.combat.units.filter(u=>u.hp>0).sort((a,b)=>a.av-b.av)[0];
     if(!actor?.isPlayer)break;
     const p=s.players.find(p=>p.id===actor.id);
     const enemies=s.combat.units.filter(u=>u.hp>0&&!u.isPlayer&&!u.isEnv&&!u.isFate&&!u.isSummon&&(u.faction||'enemy')==='enemy');
     const target=enemies.filter(e=>e.pos==='近身').sort((a,b)=>a.hp-b.hp)[0]||enemies.sort((a,b)=>a.hp-b.hp)[0];
     const ally=s.players.filter(p=>p.hp>0).sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp)[0];
     const payload={playerId:p.id,actionType:'attack',targetId:target?.id};
     if(policy==='tactical'){
      const available=p.skills.filter(sk=>getEffectiveMpCost(p,resolveSkillPower(sk).cost)<=p.mp);
      const heal=available.find(sk=>['ally_single','aoe_allies'].includes(sk.scope));
      const summon=available.find(sk=>sk.archetype==='召唤');
      const damage=available.filter(sk=>['single','splash','aoe_enemies','bounce'].includes(sk.scope)&&resolveSkillPower(sk).mult>0).sort((a,b)=>score(b)-score(a))[0];
      function score(sk){const rm=resolveSkillPower(sk).mult;return rm*(sk.scope==='splash'?(enemies.length>1?1.4:1):sk.scope==='aoe_enemies'?enemies.length:sk.scope==='bounce'?3.5:1)*(target?.weaknesses?.includes(sk.damageType)?1.15:1)/(sk.actionCost||1);}
      const sk=heal&&ally.hp/ally.maxHp<0.5?heal:summon&&!s.combat.units.some(u=>u.isSummon&&u.ownerId===p.id&&u.hp>0)&&enemies.reduce((n,e)=>n+e.hp,0)>65?summon:damage;
      if(sk)Object.assign(payload,{actionType:'skill',skillId:sk.id,allyId:ally.id});
     }
     applyServerAction(s,{type:'combat_action',payload});
    }
    if(s.combat.phase==='victory')win++;else if(s.combat.phase==='defeat')defeat++;else stall++;
    actions+=s.combat.actionCount;remainingHP+=s.players.reduce((a,p)=>a+p.hp,0)/s.players.reduce((a,p)=>a+p.maxHp,0);remainingMP+=s.players.reduce((a,p)=>a+p.mp,0)/s.players.reduce((a,p)=>a+p.maxMp,0);downs+=s.players.filter(p=>p.hp<=0).length;
   }catch(e){stall++; if(stall===1)console.error(`${version} ${world} ${policy} ${size}: ${e.message}`);}finally{Math.random=restore;}
  }
  results.push({version,world,policy,size,difficulty,trials,win,defeat,stall,winPct:+(win/trials*100).toFixed(1),meanActions:+(actions/trials).toFixed(1),meanHpPct:+(remainingHP/trials*100).toFixed(1),meanMpPct:+(remainingMP/trials*100).toFixed(1),meanDowns:+(downs/trials).toFixed(2)});
 }
}
console.log(JSON.stringify(results,null,2));
