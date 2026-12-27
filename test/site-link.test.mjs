import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';
import nacl from 'tweetnacl';
import {createSiteLink} from '../src/site-link.mjs';

const encode = bytes => Buffer.from(bytes).toString('base64url');
const randomId = () => encode(nacl.randomBytes(32));
const origin = 'https://friends.example';
const now = () => 1800000000000;

function person(name) {
  const signing = nacl.sign.keyPair(), keys = nacl.box.keyPair();
  const id = encode(signing.publicKey), box = encode(keys.publicKey);
  const bytes = Buffer.from(JSON.stringify(['common-room.box.v1', id, box]));
  const proof = encode(nacl.sign.detached(bytes, signing.secretKey));
  return {profile:{id, name, box, proof}, secret:keys.secretKey};
}

const contacts = () => [person('River Hamilton'), person('Morgan Rhodes')];

async function until(done) {
  const end = performance.now() + 10000;
  while (!done()) {
    assert.ok(performance.now() < end, 'Timed out waiting for the site link');
    await pause(2);
  }
}

// Match opposite requests only. Never inspect the payload to route it.
// Capture the rows so tests can check the wire independently of either client.
function broker() {
  const waiting = new Map(), rows = [];
  return {
    waiting, rows,
    async exchange(row, signal) {
      signal.throwIfAborted();
      rows.push(row);
      const other = waiting.get(row.slot);
      if (other) {
        if (other.row.side === row.side) throw Error('Duplicate waiter');
        other.finish(row.data);
        return other.row.data;
      }
      return new Promise((resolve, reject) => {
        function finish(data) {
          signal.removeEventListener('abort', cancel);
          waiting.delete(row.slot);
          if (signal.aborted) reject(signal.reason);
          else resolve(data);
        }
        const cancel = () => finish();
        waiting.set(row.slot, {row, finish, signal});
        signal.addEventListener('abort', cancel, {once:true});
      });
    }
  };
}

function rig(t, {people = contacts(), room = '', relay = broker(), receive, response} = {}) {
  const frames = [[], []], states = [[], []];
  const signals = new Set();
  const controllers = people.map(() => new AbortController());
  const links = people.map(({profile:me, secret}, i) => createSiteLink({
    me, secret, peer:people[1-i].profile, room, nacl, origin, now,
    signal:controllers[i].signal,
    async exchange(row, signal) {
      signals.add(signal);
      const data = await relay.exchange(row, signal);
      return response ? response(i, data) : data;
    },
    onStatus:status => states[i].push(status),
    async onFrame(frame) {
      if (receive) await receive(i, frame);
      frames[i].push(frame);
    }
  }));
  t.after(() => {
    for (const link of links) link.close();
    for (const controller of controllers) controller.abort();
    for (const {signal} of relay.waiting.values()) assert.ok(!signals.has(signal));
  });
  async function open() {
    await Promise.all(links.map(link => link.start()));
    const binding = links[0].info().binding;
    assert.match(binding, /^[\w-]{43}$/);
    assert.deepEqual(frames, [[], []]);
    for (const [i, link] of links.entries()) {
      assert.equal(link.info().status, 'connected');
      assert.equal(states[i].at(-1), 'connected');
      assert.equal(link.info().binding, binding);
      assert.deepEqual(link.info().remote, people[1-i].profile);
    }
    return binding;
  }
  return {links, controllers, states, frames, relay, open};
}

test('a pinned pair and a shared group can connect independently without disclosing profiles or posts', async t => {
  const people = contacts(), room = randomId(), relay = broker();
  const pair = rig(t, {people, relay}), group = rig(t, {people, room, relay});
  const [one, two] = await Promise.all([pair.open(), group.open()]);
  assert.notEqual(one, two);
  const privateFrame = {type:'MESSAGE', text:'A personal conversation on Saturday.'};
  const groupFrame = {type:'MESSAGE', room, text:'An agenda for the whole group.'};
  assert.ok(pair.links[1].send(privateFrame));
  assert.ok(group.links[0].send(groupFrame));
  await until(() => pair.frames[0].length && group.frames[1].length);
  assert.deepEqual(pair.frames, [[privateFrame], []]);
  assert.deepEqual(group.frames, [[], [groupFrame]]);
  const hidden = [one, two, room, privateFrame.text, groupFrame.text,
    ...people.flatMap(p => [...Object.values(p.profile), encode(p.secret)])];
  for (const row of relay.rows) {
    assert.deepEqual(Object.keys(row).sort(), ['data', 'side', 'slot']);
    assert.ok(row.side === 0 || row.side === 1);
    assert.match(row.slot, /^[\w-]{43}$/);
    const bytes = Buffer.from(row.data, 'base64url');
    assert.equal(encode(bytes), row.data);
    assert.ok(bytes.length >= 72 && bytes.length <= 65576);
    assert.ok(JSON.stringify(row).length <= 90000);
    for (const value of hidden) {
      assert.ok(!JSON.stringify(row).includes(value));
      assert.ok(!bytes.includes(value));
    }
  }
});

test('simultaneous sends keep their order even during an asynchronous application write', async t => {
  let busy = false, overlapped = false;
  const {links, open, frames} = rig(t, {async receive(i, frame) {
    if (i) return;
    if (busy) overlapped = true;
    busy = true;
    if (frame.n === 0) await pause(15);
    busy = false;
  }});
  await open();
  const sent = links.map((_, side) => Array.from({length:90}, (_, n) =>
    ({type:'MESSAGE', side, n, text:'Bridge notes ☀ '.repeat(80)})));
  for (const [i, link] of links.entries()) {
    for (const frame of sent[i]) assert.ok(link.send(frame));
  }
  await until(() => frames.every(side => side.length === 90));
  assert.equal(overlapped, false);
  assert.deepEqual(frames, sent.reverse());
});

test('a repeated delivery cannot replace the next message or move to a fresh session', async t => {
  const people = contacts();
  let intercept = false, capture = false, previous;
  function response(i, data) {
    if (i === 1 && capture) previous = data;
    return i === 1 && intercept ? previous : data;
  }
  const first = rig(t, {people, response});
  const binding = await first.open();
  capture = true;
  const frame = {type:'MESSAGE', text:'One delivery only'};
  assert.ok(first.links[0].send(frame));
  await until(() => first.frames[1].length === 1);
  capture = false;
  assert.ok(previous);
  intercept = true;
  assert.ok(first.links[0].send({...frame, text:'Later'}));
  await until(() => first.states[1].includes('failed'));
  assert.deepEqual(first.frames[1], [frame]);
  first.links.forEach(link => link.close());
  intercept = false;
  const next = rig(t, {people, response});
  assert.notEqual(await next.open(), binding);
  intercept = true;
  assert.ok(next.links[0].send(frame));
  await until(() => next.states[1].includes('failed'));
  assert.deepEqual(next.frames, [[], []]);
});

test('the first request is scoped to the contact, keys, room, site and time', async () => {
  const [{profile:me, secret}, {profile:peer}] = contacts();
  const slots = new Set();
  for (const change of [{}, {peer:person(peer.name).profile}, {room:randomId()}, {room:randomId()},
    {origin:'https://elsewhere.example'}, {now:() => now()+86400000}]) {
    const controller = new AbortController();
    let link;
    try {
      link = createSiteLink({
        me, peer, secret, nacl, origin, now, signal:controller.signal, ...change,
        onStatus() {}, onFrame() {},
        async exchange(row) { slots.add(row.slot); throw Error('Disconnected'); }
      });
      await Promise.allSettled([link.start()]);
      assert.notEqual(link.info().status, 'connected');
    } finally { link?.close(); controller.abort(); }
  }
  assert.equal(slots.size, 6);
});

test('self links, invalid rooms and insecure sites are rejected before any network request', async () => {
  const [{profile:me, secret}, {profile:peer}] = contacts();
  for (const invalid of [{peer:me}, {room:'bad-room'}, {origin:'http://friends.example'},
    {origin:origin+'/path'}]) {
    const controller = new AbortController();
    let calls = 0, link;
    try {
      const attempt = async () => {
        link = createSiteLink({
          me, peer, secret, nacl, origin, signal:controller.signal, ...invalid,
          onFrame() {}, onStatus() {},
          exchange() { calls++; throw Error('Unexpected request'); }
        });
        await link.start();
        return link.info().status;
      };
      const [outcome] = await Promise.allSettled([attempt()]);
      assert.ok(outcome.status === 'rejected' || outcome.value === 'failed');
      assert.equal(calls, 0);
    } finally { link?.close(); controller.abort(); }
  }
});

test('a changed box key cannot confirm a saved peer from a captured exchange', async t => {
  const people = contacts();
  const {open, relay} = rig(t, {people});
  await open();
  const [{profile:me}, {profile:peer}] = people;
  const wrong = person('Different profile');
  const controller = new AbortController();
  let connected = false, calls = 0, link;
  try {
    link = createSiteLink({
      me, peer, secret:wrong.secret, nacl, origin, now, signal:controller.signal,
      onStatus:status => { if (status === 'connected') connected = true; },
      onFrame() { connected = true; },
      async exchange(row) {
        calls++;
        const captured = relay.rows.find(r => r.side !== row.side);
        return captured.data;
      }
    });
    await Promise.allSettled([link.start()]);
    assert.ok(calls <= 1);
    assert.equal(connected, false);
  } finally { link?.close(); controller.abort(); }
});

test('cancelling a pending start and closing an established link release all waits', async t => {
  const attempt = rig(t);
  const pending = Promise.allSettled([attempt.links[0].start()]);
  await until(() => attempt.relay.waiting.size === 1);
  attempt.controllers[0].abort();
  await pending;
  assert.equal(attempt.relay.waiting.size, 0);
  assert.ok(!attempt.states[0].includes('connected'));
  const pair = rig(t);
  await pair.open();
  await until(() => pair.relay.waiting.size === 2);
  pair.links[0].close();
  pair.controllers[1].abort();
  await until(() => pair.relay.waiting.size === 0);
  for (const link of pair.links) assert.equal(link.send({type:'LATE'}), false);
});

test('a malformed response or failed owner write ends delivery', async t => {
  for (const mode of ['short', 'oversized', 'write']) {
    let sending = false;
    const {links, open, frames, states} = rig(t, {
      response(i, data) {
        if (!sending || i !== 1 || mode === 'write') return data;
        return mode === 'short' ? 'incomplete' : 'a'.repeat(90000);
      },
      receive() { if (mode === 'write') throw Error('Owner storage unavailable'); }
    });
    await open();
    sending = true;
    assert.ok(links[0].send({type:'MESSAGE', text:'Pending save'}));
    await until(() => states[1].includes('failed'));
    assert.deepEqual(frames, [[], []]);
    assert.equal(links[1].send({type:'LATE'}), false);
  }
});

test('UTF-8 frame size and queued bytes and frame counts are bounded', async t => {
  const limit = 48 * 1024, header = Buffer.byteLength(JSON.stringify({text:''}));
  const pair = rig(t);
  await pair.open();
  const largest = {text:'x'.repeat(limit-header)};
  assert.ok(pair.links[0].send(largest));
  await until(() => pair.frames[1].length === 1);
  assert.deepEqual(pair.frames[1][0], largest);
  assert.equal(pair.links[0].send({text:'☀'.repeat(limit / 3)}), false);
  for (const [count, frame] of [[256, {text:'tiny'}], [21, largest]]) {
    const {links, open} = rig(t);
    await open();
    let accepted = 0;
    // Keep this synchronous so no transport completion frees a slot.
    while (accepted < count + 2 && links[0].send(frame)) accepted++;
    assert.ok(accepted >= count && accepted <= count + 1);
    assert.equal(links[0].send({text:'LATE'}), false);
  }
});

test('an unmatched hello can retry, but a timeout on a live batch ends the session', async t => {
  let sent = false;
  const calls = [0, 0];
  const pair = rig(t, {response(i, data) {
    return ++calls[i] === 1 || sent ? null : data;
  }});
  await pair.open();
  assert.deepEqual(calls, [3, 3]);
  sent = true;
  assert.ok(pair.links[0].send({type:'MESSAGE', text:'No automatic resend'}));
  await until(() => pair.states.every(log => log.includes('failed')));
  assert.deepEqual(calls, [4, 4]);
  assert.deepEqual(pair.frames, [[], []]);

  const absent = rig(t, {response:() => null});
  const results = await Promise.allSettled(absent.links.map(link => link.start()));
  assert.ok(results.every(r => r.status === 'rejected'));
  assert.equal(absent.relay.rows.length, 6);
  assert.ok(absent.states.every(log => !log.includes('connected')));
});

test('idle keepalives carry no application frames and unanswered requests stop', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const {links, open, relay, frames, states} = rig(t);
  await open();
  await until(() => relay.waiting.size === 2);
  const count = relay.rows.length;
  t.mock.timers.tick(10000);
  await until(() => relay.rows.length === count+4 && relay.waiting.size === 2);
  assert.deepEqual(frames, [[], []]);
  assert.ok(links[0].send({type:'MESSAGE', text:'After the pause'}));
  await until(() => frames[1].length === 1 && relay.waiting.size === 2);
  links[0].close();
  t.mock.timers.tick(26000);
  await until(() => states[1].includes('failed'));
  assert.equal(relay.waiting.size, 0);
});

test('a live file import combines adjacent announcements without crossing room or inventory boundaries',async t=>{
  const {links,open,frames}=rig(t);
  await open();
  const ids=Array.from({length:2000},(_,i)=>Buffer.from(String(i).padStart(32,'0')).toString('base64url'));
  for(const id of ids)assert.ok(links[0].send({type:'HAVE',room:'chat',ids:[id]}));
  const other={type:'HAVE',room:'board',ids:[ids[0]]};
  const inventory={...other,page:1};
  for(const item of [other,inventory,other])assert.ok(links[0].send(item));
  await until(()=>frames[1].length===19);
  assert.deepEqual(frames[1].slice(0,16).flatMap(frame=>frame.ids),ids);
  assert.ok(frames[1].slice(0,16).every(f=>f.room==='chat'&&f.ids.length<=128));
  assert.deepEqual(frames[1].slice(16),[other,inventory,other]);
});

async function approved(pair, room=''){
  const binding=await pair.open();
  const ready={type:'READY',binding,end:1,...(room?{room}:{})};
  for(const link of pair.links)assert.ok(link.send(ready));
  await until(()=>pair.frames.every(log=>log.length===1)&&pair.relay.waiting.size===2);
  return {type:'END',binding,...(room?{room}:{})};
}

test('explicit end stops local sends and uses one ordinary encrypted row in this scope',async t=>{
  for(const room of ['',randomId()]){
    const pair=rig(t,{room});
    const last=await approved(pair,room);
    const [a,b]=pair.links;
    const count=pair.relay.rows.length;
    assert.ok(a.send({type:'MESSAGE',text:'unsent'}));
    if(room)await Promise.resolve(); // the writer has started preparing its slot
    a.end();
    a.end();
    assert.equal(a.info().status,'closed');
    assert.equal(a.send({type:'MESSAGE',text:'too late'}),false);
    await until(()=>pair.frames[1].length===2&&pair.states[0].at(-1)==='closed');
    assert.deepEqual(pair.frames[1].slice(1),[last]);
    assert.equal(pair.frames[0].length,1);
    b.close();
    const writes=pair.relay.rows.slice(count).filter(row=>Buffer.from(row.data,'base64url').length>72);
    assert.equal(writes.length,1);
    assert.equal(Buffer.from(writes[0].data,'base64url').length,296);
    assert.ok(!JSON.stringify(writes).includes(last.binding));
    assert.equal(pair.relay.waiting.size,0);
  }
});

test('no final frame replaces a queued approval or follows a legacy approval or silent close',async t=>{
  for(const action of ['queued','legacy','cancel']){
    const pair=rig(t);
    const [a]=pair.links;
    const binding=await pair.open();
    if(action==='legacy'){
      assert.ok(a.send({type:'READY',binding}));
      await until(()=>pair.frames[1].length===1);
    }
    if(action==='queued')assert.ok(a.send({type:'READY',binding,end:1}));
    if(action==='cancel')a.close();
    else a.end();
    await until(()=>pair.states[0].at(-1)==='closed');
    assert.deepEqual(pair.frames[1],action==='legacy'?[{type:'READY',binding}]:[]);
    assert.equal(pair.relay.rows.filter(row=>Buffer.from(row.data,'base64url').length>72).length,
      action==='legacy'?1:0);
  }
});

test('end follows an in-flight batch without repeating a slot or sending later work',async t=>{
  const block=Promise.withResolvers();
  let hold=false,paused=false;
  const pair=rig(t,{async response(i,data){
    if(hold&&i===0){paused=true;await block.promise;}
    return data;
  }});
  const last=await approved(pair), [a]=pair.links;
  hold=true;
  const first={type:'MESSAGE',text:'already sent'};
  a.send(first);
  await until(()=>paused);
  a.send({type:'MESSAGE',text:'still queued'});
  a.end();
  block.resolve();
  await until(()=>pair.frames[1].length===3&&pair.states[0].at(-1)==='closed');
  assert.deepEqual(pair.frames[1].slice(1),[first,last]);
  const slots=pair.relay.rows.map(row=>row.slot+' '+row.side);
  assert.equal(new Set(slots).size,slots.length);
});

test('simultaneous exits and an unreachable reader stop within one second without retries',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const both of [false,true]){
    const pair=rig(t);
    await approved(pair);
    const [a,b]=pair.links;
    if(both)b.end();else b.close();
    const count=pair.relay.rows.length;
    a.end();
    await until(()=>pair.relay.rows.length===count+(both?2:1));
    t.mock.timers.tick(1000);
    await until(()=>pair.states.every(log=>log.at(-1)==='closed'));
    assert.equal(pair.relay.waiting.size,0);
    t.mock.timers.tick(30000);
    assert.equal(pair.relay.rows.length,count+(both?2:1));
    assert.ok(pair.frames.every(log=>log.length===1));
  }
});
