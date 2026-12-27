// Run with Node 24 and the locked dependencies. All participants and parent
// connections are synthetic. Each request uses the actual live handshake.
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import nacl from 'tweetnacl';
import {helperLinks} from './helper-links.mjs';
import {createSiteLink} from '../src/site-link.mjs';

const encode = bytes => Buffer.from(bytes).toString('base64url');
const id = () => encode(nacl.randomBytes(32));
const stats = {unmatched:0, stray:0, contenders:0, interrupted:0, deliveries:0};
const issued = new Set();

async function trial(n) {
  const scenario = n%4, helper = helperLinks(), local = id();
  const clients = Array.from({length:4},()=>helperLinks());
  const keys = clients.map(()=>nacl.box.keyPair());
  const cards = keys.map(key=>({id:id(),box:encode(key.publicKey)}));
  const drops = clients.map(()=>new AbortController());
  const searches = clients.map(()=>Promise.withResolvers());
  const seen = new Set(), sent = new Set(), got = clients.map(()=>[]);
  const arms = clients.map((client,i)=>{
    const peer = cards[i].id;
    const common = {signal:drops[i].signal, private:true, authenticated:true, matching:true};
    function pass(recipient, link, packet) {
      const frame = structuredClone(packet);
      queueMicrotask(()=>{
        if (common.signal.aborted) return;
        if (frame.type==='HELPSEEK') {
          assert.deepEqual(Object.keys(frame).sort(),['lease','slot','type']);
          assert.ok(!seen.has(i));
          seen.add(i);
          searches[i].resolve();
        }
        if (frame.type==='HELP1') sent.add(i);
        assert.ok(recipient.receive(link,frame));
      });
      return true;
    }
    const out = {...common,local,peer,send:f=>pass(client,back,f)};
    const back = {...common,local:peer,peer:local,send:f=>pass(helper,out,f)};
    helper.attach(out);
    client.attach(back);
    return out;
  });
  const offer = helper.available(arms);
  await turn();
  const paths = clients.map(client=>client.use(client.offers()[0]));
  assert.ok(!issued.has(paths[0].origin));
  issued.add(paths[0].origin);
  // Circular requests, two unrelated callers, competing pairs or two withdrawals.
  const target = [[1,2,3,0],[1,0,0,1],[1,0,3,2],[1,0,1,0]][scenario];
  const received = clients.map(()=>Promise.withResolvers());
  const links = paths.map(({origin,period,exchange,signal},i)=>createSiteLink({
    me:cards[i],peer:cards[target[i]],secret:keys[i].secretKey,nacl,
    now:()=>period*300000,origin,exchange,signal,
    onFrame:frame=>{got[i].push(frame); received[i].resolve();}
  }));
  const results = [];
  const start = i=>{results[i]=links[i].start().then(()=>true,()=>false);};
  try {
    // Force the stray requests to arrive before the mutually interested pair.
    // For the competing case, start both pairs in the same turn.
    if (scenario!==2) {
      start(2); start(3);
      await Promise.all([searches[2].promise,searches[3].promise]);
      assert.equal(offer.pair,null);
      if (scenario===3) {
        paths[2].stop();
        drops[3].abort();
        await turn();
        assert.equal(helper.hosting(),offer);
      }
    } else { start(2); start(3); }
    start(0); start(1);
    if (scenario===0) {
      await Promise.all(searches.map(s=>s.promise));
      assert.equal(offer.pair,null);
      offer.stop();
    }
    const connected = await Promise.all(results);
    const winners = connected.flatMap((ok,i)=>ok?[i]:[]);
    if (scenario===0) {
      assert.deepEqual(winners,[]);
      stats.unmatched++;
    } else {
      assert.equal(winners.length,2);
      const [a,b]=winners;
      assert.equal(target[a],b);
      assert.equal(target[b],a);
      assert.ok(offer.pair.includes(arms[a]) && offer.pair.includes(arms[b]));
      assert.equal(links[a].info().binding,links[b].info().binding);
      for (const i of winners) assert.ok(links[i].send({type:'TRIAL',window:n,sender:i}));
      await Promise.all(winners.map(i=>received[i].promise));
      if (scenario===1) stats.stray++;
      if (scenario===2) stats.contenders++;
      if (scenario===3) stats.interrupted++;
      offer.stop();
    }
    await turn();
    assert.deepEqual([...sent].sort(),winners);
    assert.equal(helper.hosting(),null);
    for (const [i,path] of paths.entries()) {
      assert.ok(path.signal.aborted);
      assert.deepEqual(got[i],connected[i]?[{type:'TRIAL',window:n,sender:target[i]}]:[]);
      stats.deliveries+=got[i].length;
    }
  } finally {
    for (const link of links) link.close();
    for (const path of paths) path.stop();
    helper.close();
    for (const client of clients) client.close();
  }
}

const timer = setTimeout(()=>{throw Error('Pending volunteer window');},90000);
try {
  // Limit simultaneous CPU work so a slow machine need not receive more
  // than forty windows inside the normal 20-second matching deadline.
  for(let i=0;i<600;i+=40)await Promise.all(Array.from({length:40},(_,j)=>trial(i+j)));
  assert.equal(issued.size,600);
  assert.deepEqual(stats,{unmatched:150,stray:150,contenders:150,interrupted:150,deliveries:900});
  console.log('PASS 3,000 simulated peers in 600 windows, 40 windows at a time');
  console.log('PASS 150 circular requests with no connection, 150 earlier stray pairs of requests');
  console.log('PASS 150 simultaneous competitions, 150 withdrawals and losses, 900 exact deliveries');
} finally { clearTimeout(timer); }
