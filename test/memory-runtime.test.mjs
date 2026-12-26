import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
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
