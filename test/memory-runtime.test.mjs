import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { Server as HttpsServer } from 'node:https';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { newIdentity } from '../src/core.mjs';
import { DAY } from '../src/memory.mjs';
import { loadKeys } from '../src/private.mjs';
import { runPeer } from '../src/runtime.mjs';

test('real peers prune signed bodies, suppress replay, request copies and preserve only local preferences',async t=>{
  const dir = mkdtempSync(join(tmpdir(),'room-memory-'));
  const reserved = [], running = new Set();
  t.after(async()=>{
    for (const server of reserved) if (server.listening) server.close();
    for (const peer of running) await peer.close();
    rmSync(dir,{recursive:true,force:true});
  });
  async function port() {
    const server = createServer();
    reserved.push(server);
    await new Promise((resolve,reject)=>server.on('error',reject).listen(0,'127.0.0.1',resolve));
    return server.address().port;
  }
  const roster = [];
  let clock = Date.now();
  async function device(name) {
    const path = join(dir,name);
    mkdirSync(path);
    const identity = await newIdentity();
    const keys = loadKeys(path,identity), webPort = await port();
    roster.push({name,id:identity.id,box:keys.box,proof:keys.proof,host:'127.0.0.1',port:await port()});
    let p;
    const journal = join(path,'events.jsonl');
    async function start() {
      p = await runPeer({dir:path,identity,keys,webPort,roster,now:()=>clock});
      running.add(p);
    }
    async function stop() { await p.close(); running.delete(p); }
    async function request(route='state',body,key=true,code=200) {
      const response = await fetch(p.origin+'/api/'+route,{method:body?'POST':'GET',headers:{
        'content-type':'application/json',origin:p.origin,
        ...(key?{authorization:'Bearer '+p.url.split('#key=')[1]}:{})
      },body:body?JSON.stringify(body):undefined});
      assert.equal(response.status,code);
      return response.json();
    }
    async function wait(check) {
      const end = Date.now()+12000;
      do {
        const state = await request();
        if (check(state)) return state;
        await delay(40);
      } while (Date.now()<end);
      throw Error('Timeout waiting for '+name+' '+check);
    }
    return {start,stop,request,wait,journal};
  }
  const a = await device('Sam'), b = await device('Alice');
  for (const s of reserved) await new Promise(ok=>s.close(ok));
  await a.start(); await b.start();
  for (const content of ['recall me','keep me','new reply','v0.3 history'])
    await a.request('post',{room:'gear',content});
  const state = await b.wait(s=>s.events.length===4);
  const [recall,keep,bump] = state.events;
  assert(!('memory' in await b.request('state',null,false)));
  await b.request('memory',{action:'save',id:keep.id},false,403);
  await b.request('memory',{action:'save',id:keep.id});
  await b.request('memory',{action:'trust',id:keep.id});
  assert.deepEqual((await a.request()).memory.trusted,[]);
  await b.stop();
  // Seed one authentic old-format record with no local receipt timestamp.
  const rows = readFileSync(b.journal,'utf8').trim().split('\n').map(s=>JSON.parse(s));
  delete rows.find(r=>r.event.content==='v0.3 history').received;
  writeFileSync(b.journal,rows.map(r=>JSON.stringify(r)+'\n').join(''));
  clock+=8*DAY;
  await b.start();
  const restart = await b.wait(s=>s.neighbours.length && s.log.some(e=>e.type==='HAVE'&&e.dir==='in'));
  assert.equal(restart.memory.trusted.length,1);
  assert.equal(restart.memory.saved[0].id,keep.id);
  assert.equal(restart.memory.expired.length,2);
  assert(!restart.log.some(e=>e.type==='WANT' && e.ids.includes(recall.id)));
  assert(!readFileSync(b.journal,'utf8').includes('recall me'));
  assert(readFileSync(b.journal,'utf8').includes('v0.3 history'));
  assert(!JSON.stringify(restart).includes('recall me'));
  assert.equal((await b.request('memory',{action:'recall',id:recall.id})).requested,1);
  const repaired = await b.wait(s=>s.events.some(e=>e.id===recall.id));
  assert.deepEqual(repaired.events.find(e=>e.id===recall.id),recall);
  await a.request('post',{room:'gear',content:'back again',parent:bump.id});
  const revived = await b.wait(s=>s.memory.feed.some(c=>c.id===bump.id&&c.replies===1));
  assert.equal(revived.memory.feed[0].id,bump.id);
  assert.deepEqual(revived.events.find(e=>e.id===bump.id),bump);
  await b.request('memory',{action:'untrust',room:'gear',author:keep.author});
  await b.stop(); await b.start();
  const resumed = await b.request();
  assert.equal(resumed.memory.trusted.length,0);
  assert.equal(resumed.events.length,5);
});

test('an unavailable LAN on startup leaves the independent device usable without binding elsewhere',async t=>{
  const root=mkdtempSync(join(tmpdir(),'room-roaming-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const roster=[];
  for(const name of ['Rowan','Skye']){
    const dir=join(root,name);
    mkdirSync(dir);
    const identity=await newIdentity(),keys=loadKeys(dir,identity);
    roster.push({name,dir,identity,keys,id:identity.id,box:keys.box,proof:keys.proof});
  }
  const {dir,identity,keys}=roster[0];
  const reserved=createServer();
  await new Promise(resolve=>reserved.listen(0,'127.0.0.1',resolve));
  const webPort=reserved.address().port;
  await new Promise(resolve=>reserved.close(resolve));
  let attempts=0;
  const transport=()=>({
    async start(){if(!attempts++)throw Object.assign(Error('no saved address'),{code:'EADDRNOTAVAIL'});},
    async stop(){}, request(){}, send(){throw Error('No connection expected');}
  });
  let clock=1_800_000_000_000;
  const peer=await runPeer({dir,identity,keys,roster,webPort,transport,now:()=>clock});
  t.after(()=>peer.close());
  const api=async(route='state',body)=>{
    const r=await fetch(peer.origin+'/api/'+route,{
      headers:{origin:peer.origin,'content-type':'application/json',authorization:'Bearer '+peer.url.split('#key=')[1]},
      method:body?'POST':'GET', body:body&&JSON.stringify(body)
    });
    assert.equal(r.status,200);
    return r.json();
  };
  assert.equal((await api()).online,false);
  assert.match((await api()).offlineReason,/unavailable/);
  await api('post',{room:'runs',content:'Store while disconnected'});
  await api('dm',{to:roster[1].id,content:'Send when back'});
  const offline=await api();
  assert(offline.events[0].signature);
  assert.equal(offline.private.messages[0].status,'queued');
  assert.equal(offline.private.messages[0].time,clock);
  clock+=7*DAY;
  assert.equal((await api()).private.messages[0].status,'expired');
  assert.equal(attempts,1);
  await api('online',{online:true});
  const back=await api();
  assert.equal(back.online,true);
  assert.equal(back.offlineReason,'');
  assert.deepEqual(back.events,offline.events);
  assert.equal(attempts,2);
});

test('an unavailable optional link address leaves the owner and group usable without a fallback listener',async t=>{
  if(spawnSync('openssl',['version'],{stdio:'ignore'}).error?.code==='ENOENT')
    return t.skip('OpenSSL is required for the disposable TLS certificate');
  const root=mkdtempSync(join(tmpdir(),'room-link-roaming-'));
  let peer;
  t.after(async()=>{await peer?.close();rmSync(root,{recursive:true,force:true});});
  const certFile=join(root,'public.pem'),keyFile=join(root,'secret.pem');
  execFileSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1',
    '-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1',
    '-keyout',keyFile,'-out',certFile],{stdio:'pipe'});
  const roster=[];
  for(const name of ['Rowan','Skye']){
    const dir=join(root,name);
    mkdirSync(dir);
    const identity=await newIdentity(),keys=loadKeys(dir,identity);
    roster.push({name,dir,identity,keys,id:identity.id,box:keys.box,proof:keys.proof});
  }
  const {dir,identity,keys}=roster[0];
  const reservation=createServer();
  await new Promise(ok=>reservation.listen(0,'127.0.0.1',ok));
  const webPort=reservation.address().port;
  await new Promise(ok=>reservation.close(ok));
  const transport=()=>({async start(){},async stop(){},request(){},send(){return false;}});
  const linkConfig={address:'127.0.0.1:8443',certFile,keyFile};
  const launch=()=>runPeer({dir,identity,keys,roster,webPort,transport,linkConfig});
  // Model a laptop changing networks. Never bind a test listener off loopback.
  let code='EADDRINUSE',attempts=0;
  t.mock.method(HttpsServer.prototype,'listen',function(port,address){
    attempts++;
    assert.equal(address,'127.0.0.1'); assert.equal(port,8443);
    process.nextTick(()=>this.emit('error',Object.assign(Error(code),{code})));
    return this;
  });
  await assert.rejects(launch(),{code:'EADDRINUSE'});
  code='EADDRNOTAVAIL';
  peer=await launch();
  const headers={origin:peer.origin,authorization:'Bearer '+peer.url.split('#key=')[1],'content-type':'application/json'};
  const state=await (await fetch(peer.origin+'/api/state',{headers})).json();
  assert.equal(state.online,true);
  assert(!state.linking);
  assert.match(state.linkUnavailable,/restart/i);
  const denied=await fetch(peer.origin+'/api/devices',{headers,method:'POST',body:'{"action":"invite"}'});
  assert.equal(denied.status,403);
  assert.equal(attempts,2,'never try another address');
});
