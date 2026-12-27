// Node 24. Run after npm run build:web. Two loopback sites and a shared
// source IP. Synthetic approvals, no real user data or external network.
import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';
import nacl from 'tweetnacl';
import {openMeeting} from '../src/meet-server.mjs';
import {createSiteLink} from '../src/site-link.mjs';
import {guestCaller, guestHost} from './guest-link.mjs';
import {relayExchange} from './guest-host.mjs';

const encode = bytes => Buffer.from(bytes).toString('base64url');
const labels = new Set();
const responses = new Set();
const counts = {setup:0, admitted:0, deliveries:0, stopped:0, lostSite:0};
const sites = await Promise.all([0,1].map(() => openMeeting({port:0,relay:true})));
const config = sites.map(s => ({origin:s.address,exchange:relayExchange(s.address)}));
async function wait(test,label) {
  const until = performance.now()+14000;
  while (!test()) {
    assert.ok(performance.now()<until,'Timed out '+label);
    await pause(20);
  }
}
async function setup(n) {
  const bindings = [], observed = [], offers = [];
  const closes = new Set();
  const host = guestHost({nacl,onCompare:(i,b) => {bindings[i]=b;},
    onActive:num => {offers[2]=num;},onClose:() => closes.add(2)});
  const guests = host.tickets.map((ticket,i) => guestCaller({ticket,nacl,
    onActive:num => {offers[i]=num;}, onCompare:b => {observed[i]=b;},onClose:() => closes.add(i)}));
  for (const ticket of host.tickets) {
    assert.ok(!labels.has(ticket));
    labels.add(ticket);
  }
  const inner = [], controller = new AbortController();
  function stop() {
    host.stop();
    controller.abort();
    for(const guest of guests) guest.stop();
  }
  try {
    await Promise.all(guests.flatMap((g,i) => [g.start(config[i]),host.connect(i,g.reply,config[i])]));
    assert.deepEqual(bindings,observed);
    counts.setup++;
    host.approve(bindings);
    guests[0].approve(observed[0]);
    assert.deepEqual(offers,[]);
    guests[1].approve(observed[1]);
    await wait(() => offers.filter(Boolean).length===3,'starting route');
    assert.equal(new Set(offers).size,1);
    const keys = guests.map(() => nacl.box.keyPair());
    const cards = keys.map(k => ({id:encode(nacl.randomBytes(32)),box:encode(k.publicKey)}));
    const paths = guests.map((g,i) => g.use(offers[i]));
    const payload = i => 'pair-'+n+'-sender-'+i+'-'+'x'.repeat(n%4 ? 64 : 39000);
    const received = [];
    for(const [i,p] of paths.entries()) {
      inner.push(createSiteLink({nacl,me:cards[i],peer:cards[1-i],origin:p.origin,secret:keys[i].secretKey,
        exchange:p.exchange,now:() => p.period*300000,signal:controller.signal,
        onFrame:frame => received.push([i,frame])}));
    }
    await Promise.all(inner.map(x => x.start()));
    assert.equal(inner[0].info().binding,inner[1].info().binding);
    counts.admitted++;
    for (const [i,x] of inner.entries()) assert.ok(x.send({type:'SAMPLE',value:payload(i)}));
    await wait(() => received.length===2,'receiving two messages');
    for (const [i,frame] of received) {
      const tag = n+'-'+i;
      assert.ok(!responses.has(tag));
      assert.deepEqual(frame,{type:'SAMPLE',value:payload(1-i)});
      responses.add(tag);
      counts.deliveries++;
    }
    return {stop, async end(hard) {
      try {
        if (!hard) {
          if (n%3===2) host.stop();
          else paths[n%3].stop();
        }
        await wait(() => closes.size===3,'closing all participants');
        assert.ok(paths.every(p => p.signal.aborted));
        assert.equal(received.length,2);
        if (hard) counts.lostSite++;
        else counts.stopped++;
      } finally { stop(); }
    }};
  } catch(e) { stop(); throw e; }
}
try {
  const batch = 8;
  for(let group=0;group<8;group++) {
    const clients = await Promise.all(Array.from({length:batch},(_,i) => setup(group*batch+i)));
    const hard = group===7;
    if (hard) await sites[0].close();
    await Promise.all(clients.map(c => c.end(hard)));
    await wait(() => sites.every(s => !s.pending()),'releasing pending relay slots');
  }
  assert.deepEqual(counts,{setup:64,admitted:64,deliveries:128,stopped:56,lostSite:8});
  console.log('PASS 64 guest pairs in eight waves across two real local relay servers');
  console.log('PASS 128 exact deliveries including 32 large payloads, 56 deliberate stops and 8 routes interrupted by site loss');
  console.log('PASS all participants ended and both relay queues emptied after every wave');
} finally {
  await Promise.all(sites.map(s => s.close()));
}
