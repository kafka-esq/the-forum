import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';

async function ports() {
  for (let n=0;n<30;n++) {
    // The child binds all 24 listeners after this probe. Stay clear of the
    // runtime suite and the usual Linux ephemeral range during that gap.
    const base=randomInt(21100,32000), reserved=[];
    try {
      for (let i=0;i<24;i++) {
        const server=createServer();
        server.listen(base+i,'127.0.0.1');
        await once(server,'listening');
        reserved.push(server);
      }
      return base;
    } catch(error) {
      if (error.code!=='EADDRINUSE') throw error;
    } finally { await Promise.all(reserved.map(s=>new Promise(ok=>s.close(ok)))); }
  }
  throw Error('Could not reserve 24 ports.');
}

test('mesh demo relays public posts, calls a non-neighbour privately and releases the link',
  {timeout:45000},async t=>{
    const dir=mkdtempSync(join(tmpdir(),'mesh-demo-'));
    const base=await ports();
    const exe=process.env.COMMON_ROOM_TEST_EXECUTABLE;
    const child=spawn(exe?resolve(exe):process.execPath,
      exe?['mesh']:[resolve(import.meta.dirname,'..','peer.mjs'),'mesh'],
      {cwd:dir,env:{...process.env,RELAY_HOME:dir,RELAY_WEB_PORT:String(base),RELAY_PEER_PORT:String(base+12)}});
    let done=false, out='', err='';
    const stop=new Promise(ok=>child.once('close',()=>{done=true;ok();}));
    child.stdout.on('data',chunk=>{out+=chunk;});
    child.stderr.on('data',chunk=>{err+=chunk;});
    t.after(async()=>{
      if (!done) child.kill('SIGTERM');
      await stop;
      rmSync(dir,{recursive:true,force:true});
    });
    async function wait(check,timeout=10000) {
      const end=Date.now()+timeout;
      while (Date.now()<end) {
        assert(!done,'mesh process exited '+err);
        const result=await check();
        if (result) return result;
        await pause(100);
      }
      throw Error('Timeout waiting for '+check+' '+err);
    }
    await wait(()=>out.includes('Press Ctrl+C'));
    const links=[...out.matchAll(/(http:\/\/127\.0\.0\.1:\d+)\/#key=([\w-]+)/g)];
    assert.equal(links.length,12);
    const peers=links.map(([,origin,key])=>async(path='state',data)=>{
      const res=await fetch(origin+'/api/'+path,{
        headers:{origin, authorization:'Bearer '+key,'content-type':'application/json'},
        ...(data?{method:'POST',body:JSON.stringify(data)}:{})
      });
      assert.equal(res.status,200);
      return res.json();
    });
    const states=()=>Promise.all(peers.map(get=>get()));
    const s=await wait(async()=>{
      const all=await states();
      return all.every(x=>x.neighbours.length>=2) && all[0].neighbours.length<=5 && all;
    });
    const sender=s[0].me;
    await peers[0]('post',{room:'runs',content:'A public note'});
    const delivered = await wait(async()=>{
      const rows=await states();
      return rows.every(x=>x.events.length===1) && rows;
    });
    const i = delivered.findIndex((x,j)=>j>0 && !delivered[0].connected.includes(x.me)
      && x.via[x.events[0].id]!==sender);
    assert(i>0,'expected an indirect path to a peer outside the neighbourhood');
    const to=delivered[i].me;
    const content='Direct note across the mesh';
    await peers[0]('dm',{to,content});
    await wait(async()=>(await peers[0]()).private.messages[0]?.status==='delivered');
    const after=await states();
    assert.equal(after[i].private.messages[0].via,sender);
    assert(after[0].connected.includes(to));
    for (const p of after) if (p.me!==sender && p.me!==to) assert(!JSON.stringify(p).includes(content));
    // A rotation may promote the same link to a persistent public neighbour.
    await wait(async()=>{
      const current=await peers[0]();
      return !current.connected.includes(to) || current.neighbours.includes(to);
    },21000);
    // Run an election across the real sparse overlay. A tied motion
    // cannot change office, including while the founder is disconnected.
    const {id:community}=await peers[0]('governance',{action:'create',name:'Club',format:'board'});
    await wait(async()=>(await states()).every(p=>p.governance[0]?.id===community));
    await peers[0]('online',{online:false});
    const {id:proposal}=await peers[1]('governance',{action:'propose',community,
      type:'leadership',value:[s[1].me]});
    const active=async check=>(await states()).slice(1).every(x=>check(x.governance[0]));
    await wait(()=>active(c=>c.proposals[0]?.id===proposal));
    const yes=peer=>peer('governance',{action:'vote',proposal,yes:true});
    await Promise.all(peers.slice(2,7).map(yes));
    await wait(()=>active(c=>c.proposals[0].yes===6 && c.leaders[0]===sender));
    await yes(peers[7]);
    await wait(()=>active(c=>c.leaders[0]===s[1].me));
    await peers[0]('online',{online:true});
    await wait(async()=>(await states()).every(x=>x.governance[0].revision===proposal));
  });
