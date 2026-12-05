import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import net from 'node:net';
import { spawn } from 'node:child_process';

async function allocatePort() {
  const srv=net.createServer();
  await new Promise((resolve,reject)=>srv.once('error',reject).listen(0,'127.0.0.1',resolve));
  const port=srv.address().port;
  await new Promise(r=>srv.close(r));
  return port;
}

async function spawnServer(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'trail-v10-test-'));
  const port=await allocatePort();
  const key=crypto.randomBytes(20).toString('hex');
  const child=spawn(process.execPath,['server.mjs'],{
    cwd: new URL('..',import.meta.url).pathname,
    env: {...process.env,PORT:String(port), DATA_DIR:dir, ADMIN_KEY:key},
    stdio:['ignore','pipe','pipe']
  });
  let output='';child.stdout.on('data',buf=>output+=buf);child.stderr.on('data',buf=>output+=buf);
  t.after(async()=>{
    if(child.exitCode===null) child.kill('SIGTERM');
    await new Promise(resolve=>{if(child.exitCode!==null) return resolve();child.once('exit',resolve);setTimeout(resolve,1200);});
    fs.rmSync(dir,{recursive:true,force:true});
  });
  const base=`http://127.0.0.1:${port}`;
  let started=false;
  for(let i=0;i<50;i++) {
    if(child.exitCode!==null) throw new Error(`服务端退出: ${output}`);
    try {const r=await fetch(`${base}/api/join/status`); if(r.ok) {started=true;break;}}
    catch{}
    await new Promise(r=>setTimeout(r,75));
  }
  assert.ok(started,`HTTP 服务启动失败: ${output}`);
  const post=async(route,token,body={})=>{
    const r=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json','X-Session-Token':token||''},body:JSON.stringify(body)});
    const d=await r.json();return {status:r.status,d};
  };
  const get=async(route,token)=>{
    const r=await fetch(base+route,{headers:{'X-Session-Token':token||''}});const d=await r.json();return {status:r.status,d};
  };
  return {dir,key,post,get,base};
}

test('HTTP: 普通成员不能获取 DM 锁、patch、AI 调用及管理指令', async t=>{
  const srv=await spawnServer(t);
  const {d:host}=await srv.post('/api/admin/claim','',{adminKey:srv.key,nickname:'房主'});
  assert.equal(host.status,'host');
  const {d:req}=await srv.post('/api/join/request','',{nickname:'玩家A'});
  const decision=await srv.post('/api/join/decide',host.token,{reqId:req.reqId,approve:true});
  assert.equal(decision.status,200);
  // Approved token is normally sent via the waiting-room SSE, but it is also persisted for server tests.
  const memberSessions=JSON.parse(fs.readFileSync(path.join(srv.dir,'room_members.json'),'utf8')).sessions;
  const [memberToken]=Object.entries(memberSessions).find(([,s])=>s.nickname==='玩家A');
  assert.ok(memberToken);
  const c=await srv.post('/api/presence',memberToken,{playerId:'gs1'});
  assert.equal(c.status,200);
  assert.equal((await srv.post('/api/busy/acquire',memberToken,{by:'恶意占锁'})).status,403);
  assert.equal((await srv.post('/api/patch',memberToken,{ops:[{op:'push',path:'notes',value:'被入侵'}]})).status,403);
  assert.equal((await srv.post('/api/tool/roll',memberToken,{player_id:'gs1',stat:'感知',dc:5})).status,403);
  assert.equal((await srv.post('/api/tool/start_combat',memberToken,{enemies:[]})).status,403);
  assert.equal((await srv.post('/api/ai/stream',memberToken,{payload:{messages:[]}})).status,403);
  assert.equal((await srv.post('/api/action',memberToken,{type:'edit_player',payload:{playerId:'gs1',fields:{atk:999}}})).status,403);
  // v12.0: 成员可增改自己认领角色(gs1)的背包物品，但不能越权修改队友(gs2)的背包
  assert.equal((await srv.post('/api/action',memberToken,{type:'add_item',payload:{playerId:'gs1',item:{name:'干粮',type:'consumable',slots:1,effect:{hp:20}}}})).status,200);
  assert.equal((await srv.post('/api/action',memberToken,{type:'add_item',payload:{playerId:'gs2',item:{name:'越权物品',type:'consumable',slots:1}}})).status,403);
  assert.equal((await srv.post('/api/action',memberToken,{type:'update_item',payload:{playerId:'gs2',itemId:'git2',item:{name:'越权修改'}}})).status,403);
  const state=await srv.get('/api/state',memberToken);
  assert.equal(state.status,200);
  assert.equal(state.d.assignedPlayerId,'gs1');
  assert.equal(state.d.state.players[0].atk<999,true);
  assert.ok(!('dmScratchpad' in state.d.state));
  assert.ok(!('worldBible' in state.d.state.world));
});

test('HTTP: 世界转场自动快照、保留角色，回滚可恢复世界与角色',async t=>{
  const srv=await spawnServer(t);
  const claim=await srv.post('/api/admin/claim','',{adminKey:srv.key,nickname:'房主'});
  const token=claim.d.token;
  const old=(await srv.get('/api/state',token)).d;
  assert.equal(old.state.world.id,'teyvat_mondstadt');
  const p=(await srv.post('/api/world/preview',token,{worldId:'hsr_frostbell',keepPlayers:true}));
  assert.equal(p.status,200);
  const result=await srv.post('/api/world/apply',token,{worldId:'hsr_frostbell',keepPlayers:true,expectedVersion:old.version});
  assert.equal(result.status,200);
  assert.equal(result.d.state.world.id,'hsr_frostbell');
  assert.deepEqual(result.d.state.players,old.state.players);
  assert.ok(result.d.snapshotId.startsWith('snapshot_'));
  const snaps=(await srv.get('/api/world/snapshots',token));
  assert.equal(snaps.status,200);
  assert.ok(snaps.d.snapshots.some(s=>s.id===result.d.snapshotId));
  const rollback=await srv.post('/api/world/rollback',token,{snapshotId:result.d.snapshotId});
  assert.equal(rollback.status,200);
  assert.equal(rollback.d.state.world.id,'teyvat_mondstadt');
  assert.deepEqual(rollback.d.state.players,old.state.players);
});

test('HTTP: 世界转场拒绝越权和未知预设；重复提交版本冲突',async t=>{
  const srv=await spawnServer(t);
  const token=(await srv.post('/api/admin/claim','',{adminKey:srv.key})).d.token;
  const pre=(await srv.get('/api/state',token)).d;
  const denied=await srv.post('/api/world/apply',token,{worldId:'ghost',expectedVersion:pre.version});
  assert.equal(denied.status,404);
  const applied=await srv.post('/api/world/apply',token,{worldId:'fantasy',expectedVersion:pre.version});
  assert.equal(applied.status,200);
  const stale=await srv.post('/api/world/apply',token,{worldId:'cyberpunk',expectedVersion:pre.version});
  assert.equal(stale.status,409);
  const badRollback=await srv.post('/api/world/rollback',token,{snapshotId:'../../foo'});
  assert.equal(badRollback.status,400);
});


test('HTTP: 未批准申请的私密 reqId 不向普通成员广播或回传',async t=>{
  const srv=await spawnServer(t);
  const token=(await srv.post('/api/admin/claim','',{adminKey:srv.key,nickname:'房主'})).d.token;
  const first=(await srv.post('/api/join/request','',{nickname:'第一名玩家'})).d;
  await srv.post('/api/join/decide',token,{reqId:first.reqId,approve:true});
  const sessions=JSON.parse(fs.readFileSync(path.join(srv.dir,'room_members.json'),'utf8')).sessions;
  const memberToken=Object.keys(sessions).find(t=>sessions[t].nickname==='第一名玩家');
  const req2=(await srv.post('/api/join/request','',{nickname:'第二名玩家'})).d;
  const member=(await srv.get('/api/state',memberToken)).d;
  const host=(await srv.get('/api/state',token)).d;
  assert.deepEqual(member.members.pending,[]);
  assert.ok(host.members.pending.some(e=>e.reqId===req2.reqId));
  assert.ok(!JSON.stringify(member).includes(req2.reqId));
  const w=(await srv.get('/api/worlds',memberToken)).d;
  assert.ok(w.worlds.every(item=>!('worldBible' in item)));
});

test('HTTP + SSE: 世界目录/角色库更新对成员逐连接过滤隐藏字段', async t => {
  const srv = await spawnServer(t);
  const hostToken = (await srv.post('/api/admin/claim', '', {adminKey:srv.key})).d.token;
  const request = (await srv.post('/api/join/request', '', {nickname:'SSE观察员'})).d;
  await srv.post('/api/join/decide', hostToken, {reqId:request.reqId, approve:true});
  const sessions = JSON.parse(fs.readFileSync(path.join(srv.dir,'room_members.json'),'utf8')).sessions;
  const memberToken = Object.keys(sessions).find(token => sessions[token].nickname === 'SSE观察员');
  assert.ok(memberToken);
  const memberWorlds = await srv.get('/api/worlds', memberToken);
  const hostWorlds = await srv.get('/api/worlds', hostToken);
  assert.ok(hostWorlds.d.worlds.some(w => w.nodes.some(n => n.secret)));
  assert.ok(memberWorlds.d.worlds.every(w => w.nodes.every(n => !('secret' in n))));

  const ticket = (await srv.post('/api/events/ticket', memberToken)).d.ticket;
  const controller = new AbortController();
  t.after(() => controller.abort());
  const response = await fetch(`${srv.base}/api/events?ticket=${ticket}`, {signal:controller.signal});
  assert.equal(response.status,200);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  async function readEvent(type) {
    for (let n=0;n<20;n++) {
      let boundary;
      while ((boundary=buffer.indexOf('\n\n'))>=0) {
        const packet=buffer.slice(0,boundary);
        buffer=buffer.slice(boundary+2);
        if (!packet.includes(`event: ${type}\n`)) continue;
        const data=packet.split('\n').find(line=>line.startsWith('data: '));
        if (data) return JSON.parse(data.slice(6));
      }
      const res=await Promise.race([reader.read(),new Promise((_,reject)=>setTimeout(()=>reject(new Error('SSE 响应超时')),3500))]);
      if (res.done) throw new Error('SSE 提前结束');
      buffer+=decoder.decode(res.value,{stream:true});
    }
    throw new Error('未找到 SSE 事件 '+type);
  }
  const fullPlayer = {id:'lib_protected',name:'保密角色',privateClues:['只有 DM 知道的线索']};
  assert.equal((await srv.post('/api/library',hostToken,{library:[fullPlayer]})).status,200);
  const memberLibraryEvent=await readEvent('library');
  assert.deepEqual(memberLibraryEvent.library[0].privateClues,[]);
  const originalLibrary=(await srv.get('/api/library',hostToken)).d.library;
  assert.equal(originalLibrary[0].privateClues[0],'只有 DM 知道的线索');

  assert.equal((await srv.post('/api/worlds',hostToken,{worlds:[]})).status,200);
  const memberWorldEvent=await readEvent('worlds');
  assert.ok(memberWorldEvent.worlds.every(w=>w.nodes.every(n=>!('secret' in n))));
  assert.ok(memberWorldEvent.worlds.every(w=>!('worldBible' in w)));
  controller.abort();
});

test('HTTP: 未授权本机连接默认不能自动领取房主会话',async t=>{
  const srv=await spawnServer(t);
  const status=await srv.get('/api/join/status','');
  assert.equal(status.status,200);
  assert.equal(status.d.status,'unknown');
  assert.equal(status.d.isHost,false);
  assert.equal('token' in status.d,false);
  const unauthorized=await srv.post('/api/patch','',{ops:[]});
  assert.equal(unauthorized.status,403);
});

test('HTTP: 两个管理员不可互相释放正在使用的 DM 锁', async t => {
  const srv=await spawnServer(t);
  const hostA=(await srv.post('/api/admin/claim','',{adminKey:srv.key,nickname:'房主A'})).d.token;
  const hostB=(await srv.post('/api/admin/claim','',{adminKey:srv.key,nickname:'房主B'})).d.token;
  assert.notEqual(hostA,hostB);
  assert.equal((await srv.post('/api/busy/acquire',hostA,{by:'A 正在主持'})).status,200);
  assert.equal((await srv.post('/api/busy/release',hostB,{})).status,403);
  assert.equal((await srv.post('/api/busy/acquire',hostB,{by:'抢锁'})).status,409);
  assert.equal((await srv.post('/api/busy/release',hostA,{})).status,200);
  assert.equal((await srv.post('/api/busy/acquire',hostB,{by:'继续主持'})).status,200);
});
