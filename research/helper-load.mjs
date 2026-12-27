// Synthetic transport exercise. Node 24 with the locked dependencies.
// No server, WebRTC, real accounts, participant data or local browser profiles.
// One process simulates the ordered private links after mutual approval.
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import nacl from 'tweetnacl';
import {createSiteLink} from '../src/site-link.mjs';
import {helperLinks} from './helper-links.mjs';

const encode = bytes => Buffer.from(bytes).toString('base64url');
const identity = () => encode(nacl.randomBytes(32));
const time = Date.now();
const total = 1000;
const count = {interrupted:0, stopped:0, lost:0, received:0, batches:0};
const leases = new Set(), bindings = new Set();
const synthetic = i => 'synthetic delivery '+i+' / '+'.'.repeat(i%25 ? 80 : 34000);

function trial(i) {
  const host = helperLinks(), local = identity(), caller = [helperLinks(), helperLinks()];
  const drops = [new AbortController(), new AbortController()];
  const secrets = caller.map(()=>nacl.box.keyPair());
  const contacts = secrets.map(k=>({id:identity(), box:encode(k.publicKey)}));
  const arms = [];
  const waitingRow = Promise.withResolvers();
  const payload = synthetic(i);
  function push(target, link, frame) {
    const wire = JSON.stringify(frame);
    assert.ok(Buffer.byteLength(wire) <= 49152);
    assert.ok(!wire.includes('synthetic delivery'));
    count.batches++;
    queueMicrotask(()=>{
      assert.ok(target.receive(link,JSON.parse(wire)));
      if(target===host && frame.type==='HELP1')waitingRow.resolve();
    });
    return true;
  }
  for(const [j,c] of caller.entries()){
    const shared = {private:true, authenticated:true, signal:drops[j].signal};
    const peer = contacts[j].id;
    const fromHost = {...shared,local,peer,send:frame=>push(c,toHost,frame)};
    const toHost = {...shared,local:peer,peer:local,send:frame=>push(host,fromHost,frame)};
    host.attach(fromHost);
    c.attach(toHost);
    arms.push(fromHost);
  }
  return async () => {
    const offer = host.offer(arms,'carry');
    await turn();
    const paths = caller.map(c=>c.use(c.offers()[0]));
    assert.equal(paths[0].origin,paths[1].origin);
    assert.ok(!leases.has(paths[0].origin));
    leases.add(paths[0].origin);
    const arrived = caller.map(()=>Promise.withResolvers());
    const deliveries = [0,0];
    const links = paths.map(({origin,exchange,signal},j)=>createSiteLink({
      me:contacts[j],peer:contacts[1-j],secret:secrets[j].secretKey,nacl,
      now:()=>time,origin,exchange,signal,
      onFrame:frame=>{deliveries[j]++; arrived[j].resolve(frame);}
    }));
    try {
      if(i%4===0) {
        // The first endpoint tries to meet. Lose the other leg with
        // no answer. It must not hang until the route's normal expiry.
        const waiting = assert.rejects(links[0].start());
        await waitingRow.promise;
        drops[1].abort();
        await waiting;
        count.interrupted++;
      } else {
        await Promise.all(links.map(link=>link.start()));
        const {binding} = links[0].info();
        assert.ok(binding && binding === links[1].info().binding && !bindings.has(binding));
        bindings.add(binding);
        for(const [j,link] of links.entries())
          assert.ok(link.send({type:'TRIAL',sender:j,payload}));
        const messages = await Promise.all(arrived.map(x=>x.promise));
        for(const [j,frame] of messages.entries()){
          assert.deepEqual(frame,{type:'TRIAL',sender:1-j,payload});
          count.received++;
        }
        if(i%4===1) {
          offer.stop();
          count.stopped++;
        } else {
          drops[i%2].abort();
          count.lost++;
        }
      }
      await turn();
      assert.equal(host.hosting(),null);
      assert.deepEqual(deliveries,i%4===0?[0,0]:[1,1]);
      for (const [j,c] of caller.entries()) {
        assert.ok(paths[j].signal.aborted);
        assert.equal(c.offers().length,0);
        assert.equal(links[j].send({type:'TRIAL',sender:j,payload}),false);
      }
    } finally {
      for(const link of links) link.close();
      for(const path of paths) path.stop();
      host.close();
      for(const c of caller)c.close();
    }
  };
}

const start = Array.from({length:total},(_,i)=>trial(i));
const timer = setTimeout(()=>{throw Error('Simulated routes failed to settle.');},90000);
try {
  await Promise.all(start.map(run=>run()));
  assert.equal(leases.size,total);
  assert.equal(bindings.size,750);
  assert.equal(count.interrupted,250);
  assert.equal(count.received,1500);
  assert.ok(count.batches>count.received);
  assert.equal(count.stopped,250);
  assert.equal(count.lost,500);
  console.log('PASS 3,000 simulated peers, 1,000 independent volunteer routes in memory');
  console.log('PASS 250 interrupted starts, 750 distinct live connections, 1,500 exact test payloads');
  console.log('PASS 250 volunteer withdrawals and 500 dropped legs stopped both endpoints');
} finally {
  clearTimeout(timer);
}
