import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {setTimeout as pause} from 'node:timers/promises';
import nacl from 'tweetnacl';
import {openMeeting} from '../src/meet-server.mjs';
import {newIdentity,signPost,verifyPost} from '../src/core.mjs';
import {createSiteLink} from '../src/site-link.mjs';
import {openVolunteer} from './volunteer.mjs';
import {volunteerFrames} from './volunteer-frames.mjs';

const encode = bytes => Buffer.from(bytes).toString('base64url');
const id = n => encode(Buffer.alloc(32, n));
const data = (n, length = 72) => encode(Buffer.alloc(length, n));
const denied = /Volunteer connection unavailable/;

function handles() {
  const stops = [new AbortController(), new AbortController()];
  const links = stops.map(({signal}, i) => ({
    local:id(3), peer:id(i + 1), authenticated:true, private:true, signal
  }));
  return {links, stops};
}

function setup(t, options = {}) {
  const {links, stops} = handles();
  const gate = openVolunteer({approved:true, links, ...options});
  t.after(() => gate.close());
  const ask = (i, n, signal = new AbortController().signal, length = 72) =>
    gate.exchange(links[i], {slot:id(n), side:i, data:data(i, length)}, signal);
  return {links, stops, gate, ask};
}

test('requires a host decision, two different live private contacts of this host and finite limits', () => {
  const {links, stops} = handles();
  assert.throws(() => openVolunteer({links}), denied);
  assert.throws(() => openVolunteer({links, approved:false}), denied);
  const [a, b] = links;
  for (const pair of [[a], [a,a], [a,b,a], [a,{...b, private:false}],
    [a,{...b, authenticated:false}], [a,{...b, local:id(9)}],
    [a,{...b, peer:a.local}], [a,{...b, peer:'https://elsewhere.invalid'}]]) {
    assert.throws(() => openVolunteer({approved:true, links:pair}), denied);
  }
  for (const bad of [{lifetimeMs:300001}, {waitMs:20001}, {maxWaiting:5},
    {maxRequests:513}, {maxBytes:4194305}, {maxBytes:0}, {waitMs:NaN}, {url:'elsewhere'}]) {
    assert.throws(() => openVolunteer({approved:true, links, ...bad}), RangeError);
  }
  stops[0].abort();
  assert.throws(() => openVolunteer({approved:true, links}), denied);
});

test('a slot cannot cross approvals or match a copied handle or a second request from the same side', async t => {
  const {gate, links, ask} = setup(t, {maxWaiting:1});
  const other = setup(t);
  const a = ask(0, 8), b = other.ask(1, 8);
  const row = {slot:id(8), side:1, data:data(1)};
  await assert.rejects(gate.exchange({...links[1]}, row, new AbortController().signal), denied);
  await assert.rejects(ask(0, 8), denied);
  await assert.rejects(ask(1, 9), denied);
  assert.equal(gate.info().waiting, 1);
  assert.equal(other.gate.info().waiting, 1);
  assert.equal(await ask(1, 8), data(0));
  assert.equal(await a, data(1));
  assert.equal(await other.ask(0, 8), data(1));
  assert.equal(await b, data(0));
  assert.equal(gate.info().waiting, 0);
});

test('both directions enforce exact rows, canonical lengths and fixed channel roles', async t => {
  for (const invalid of [
    {side:1}, {url:'https://elsewhere.invalid'}, {side:'0'}, {slot:id(0)+'='},
    {slot:id(0).slice(0,-1)+'B'}, {data:data(0, 71)}, {data:data(1, 73)},
    {data:data(0, 65577)}, {data:data(0, 296).slice(0,-1)+'B'}
  ]) {
    const {gate, links} = setup(t);
    const row = {slot:id(0), side:0, data:data(0), ...invalid};
    await assert.rejects(gate.exchange(links[0], row, new AbortController().signal), denied);
    assert.equal(gate.info().closed, true);
  }
  const {ask} = setup(t);
  // Full size at the switch boundary. This would need a bounded carrier
  // adapter to fit across a single 48 KiB application frame.
  assert.deepEqual(await Promise.all([ask(0, 7, undefined, 65576), ask(1, 7)]),
    [data(1), data(0, 65576)]);
});

test('request and byte budgets are cumulative across both links and withdrawn requests', async t => {
  const cost = 2 * JSON.stringify({slot:id(1), side:0, data:data(0)}).length;
  for (const options of [{maxRequests:2}, {maxBytes:2*cost}]) {
    const {gate, ask} = setup(t, options);
    const stop = new AbortController();
    const first = ask(0, 1, stop.signal);
    stop.abort();
    await assert.rejects(first, denied);
    const pending = ask(1, 2);
    assert.deepEqual(gate.info(), {closed:false, waiting:1, requests:2, bytes:cost*2});
    await Promise.all([assert.rejects(ask(0, 2), denied), assert.rejects(pending, denied)]);
    assert.equal(gate.info().waiting, 0);
    assert.equal(gate.info().closed, true);
  }
});

test('abort, unmatched timeout, either disconnection, revocation and expiry release all waiters', async t => {
  const {ask, gate} = setup(t, {waitMs:10});
  const request = new AbortController();
  const held = ask(0, 1, request.signal);
  request.abort();
  await assert.rejects(held, denied);
  await assert.rejects(ask(1, 1, request.signal), denied);
  assert.equal(gate.info().waiting, 0);
  assert.equal(await ask(1, 1), null);
  assert.equal(gate.info().waiting, 0);
  for (const action of ['first', 'second', 'close', 'expiry']) {
    const route = setup(t, {lifetimeMs:action === 'expiry' ? 15 : 300000});
    const {signal} = new AbortController();
    const pending = [route.ask(0, 2, signal), route.ask(1, 3, signal)];
    if (action === 'first') route.stops[0].abort();
    if (action === 'second') route.stops[1].abort();
    if (action === 'close') route.gate.close();
    await Promise.all(pending.map(p => assert.rejects(p, denied)));
    assert.equal(route.gate.info().waiting, 0);
    assert.equal(route.gate.info().closed, true);
    for (const s of [signal, ...route.links.map(link => link.signal)])
      assert.equal(getEventListeners(s, 'abort').length, 0);
    await assert.rejects(route.ask(1, 3), denied);
    route.gate.close();
  }
});

function person(name) {
  const keys = nacl.box.keyPair(), signing = nacl.sign.keyPair();
  const id = encode(signing.publicKey), box = encode(keys.publicKey);
  const proof = encode(nacl.sign.detached(
    Buffer.from(JSON.stringify(['common-room.box.v1', id, box])), signing.secretKey));
  return {profile:{id, name, box, proof}, secret:keys.secretKey};
}

function site(me, peer, options) {
  return createSiteLink({me:me.profile, peer:peer.profile, secret:me.secret, nacl,
    origin:'https://friends.example', now:() => 1800000000000, ...options});
}

// Only the two pre-existing host connections use this in-memory transport.
// Each has its own slots. The endpoints have no shared transport of their own.
function transport() {
  const slots = new Map();
  return (row, signal) => {
    signal.throwIfAborted();
    const old = slots.get(row.slot);
    if (old) {
      assert.notEqual(old.side, row.side);
      old.finish(row.data);
      return old.data;
    }
    return new Promise((resolve, reject) => {
      function finish(value) {
        slots.delete(row.slot);
        signal.removeEventListener('abort', cancel);
        if (signal.aborted) reject(signal.reason);
        else resolve(value);
      }
      const cancel = () => finish();
      signal.addEventListener('abort', cancel, {once:true});
      slots.set(row.slot, {finish, data:row.data, side:row.side});
    });
  };
}

// Test-only request correlation over two real encrypted Forum links. Do
// not await a match in onFrame: the reverse direction must remain readable.
async function leg(t, host, endpoint, forward, carrier={exchange:transport()}) {
  const stop = new AbortController(), {signal} = stop;
  t.after(() => stop.abort());
  const options = {...carrier, signal,
    onStatus:state => { if (state === 'failed' || state === 'closed') stop.abort(); }};
  let n = 0;
  const pending = new Map();
  const up = site(endpoint, host, {...options, onFrame:frame => client.read(frame)});
  const down = site(host, endpoint, {...options, onFrame:frame => server.read(frame)});
  const client = volunteerFrames({signal, send:up.send, stop:() => stop.abort(),
    deliver({key, value, failed}) {
      const call = pending.get(key);
      if (failed) call?.reject(Error('No path'));
      else call?.resolve(value);
    }});
  const server = volunteerFrames({signal, send:down.send, stop:() => stop.abort(),
    deliver({key, row}) {
      forward(handle, row, signal).then(
        value => server.write({key, value}), () => server.write({key, failed:true}));
    }});
  await Promise.all([up.start(), down.start()]);
  assert.equal(up.info().binding, down.info().binding);
  assert.equal(down.info().status, 'connected');
  const handle = Object.freeze({local:host.profile.id, peer:endpoint.profile.id,
    authenticated:true, private:true, signal});
  async function exchange(row, request) {
    request.throwIfAborted();
    signal.throwIfAborted();
    const key = ++n, call = Promise.withResolvers();
    const cancel = () => call.reject(Error('Closed'));
    pending.set(key, call);
    for (const s of [request, signal]) s.addEventListener('abort', cancel, {once:true});
    try {
      if (!client.write({key, row})) throw Error('Carrier refused frame');
      return await call.promise;
    } finally {
      pending.delete(key);
      for (const s of [request, signal]) s.removeEventListener('abort', cancel);
    }
  }
  return {handle, exchange, disconnect:() => down.close()};
}

async function until(condition) {
  const deadline = performance.now() + 5000;
  while (!condition()) {
    assert.ok(performance.now() < deadline, 'Timed out waiting for the encrypted links');
    await pause(2);
  }
}

test('an opted-in third peer carries a mutually pinned site link without receiving its plaintext', async t => {
  const host = person('Volunteer'), people = [person('River Fields'), person('Morgan Rhodes')];
  const rows = [], received = [[], []];
  let gate;
  const routes = await Promise.all(people.map(peer => leg(t, host, peer, (handle, row, signal) => {
    rows.push(row); // only the test observes the host boundary
    return gate.exchange(handle, row, signal);
  })));
  gate = openVolunteer({links:routes.map(p => p.handle), approved:true});
  t.after(() => gate.close());
  const room = id(55);
  const pair = people.map((p, i) => site(p, people[1-i], {
    signal:new AbortController().signal, room, exchange:routes[i].exchange,
    onFrame:frame => received[i].push(frame)
  }));
  t.after(() => pair.forEach(link => link.close()));
  await Promise.all(pair.map(link => link.start()));
  const binding = pair[0].info().binding;
  assert.equal(binding, pair[1].info().binding);
  assert.deepEqual(received, [[], []]);
  const sent = people.map((p, i) => [
    {type:'MESSAGE', text:'Bring the sketches on Sunday ' + i},
    {type:'MESSAGE', text:'A second private note ' + i}
  ]);
  pair.forEach((link, i) => sent[i].forEach(frame => assert.ok(link.send(frame))));
  await until(() => received.every(frames => frames.length === 2) && gate.info().waiting === 2);
  assert.deepEqual(received, [sent[1], sent[0]]);
  const hidden = [binding, room, ...sent.flat().map(f => f.text),
    ...people.flatMap(p => [...Object.values(p.profile), encode(p.secret)])];
  for (const row of rows) {
    assert.deepEqual(Object.keys(row).sort(), ['data', 'side', 'slot']);
    const raw = Buffer.from(row.data, 'base64url');
    for (const value of hidden) {
      assert.ok(!JSON.stringify(row).includes(value));
      assert.ok(!raw.includes(value));
    }
  }
  // Batch two full-size messages. The encrypted row no longer fits a
  // single outer frame and must be reassembled without truncation.
  const large = [{type:'MESSAGE', text:'a'.repeat(44000)}, {type:'MESSAGE', text:'b'.repeat(19500)}];
  for (const p of large) assert.equal(pair[0].send(p), true);
  await until(() => received[1].length === 4);
  assert.ok(received[1].slice(2).every((p, i) => p.text === large[i].text));
  assert.ok(rows.some(row => row.data.length > 80000));
  routes[0].disconnect();
  assert.equal(gate.info().closed, true);
  assert.equal(gate.info().waiting, 0);
  await until(() => pair.every(link => link.info().status === 'failed'));
  assert.equal(pair[1].send({type:'MESSAGE', text:'No fallback'}), false);
});

test('the largest permitted row fits two frames, gaps and reordered or replayed pieces stop that leg', () => {
  let frames = [], delivered = [], closed = 0;
  const make = () => volunteerFrames({signal:new AbortController().signal,
    send:frame => frames.push(frame), deliver:packet => delivered.push(packet), stop:() => closed++});
  const writer = make(), row = {key:512, row:{data:data(8,65576), slot:id(5), side:0}};
  assert.ok(writer.write(row));
  assert.equal(frames.length, 2);
  for (const f of frames) assert.ok(Buffer.byteLength(JSON.stringify(f)) <= 49152);
  const reader = make();
  assert.ok(reader.read(frames[0]));
  assert.equal(delivered.length, 0);
  assert.ok(reader.read(frames[1]));
  assert.deepEqual(delivered, [row]);
  assert.equal(reader.read(frames[1]), false);
  for (const invalid of [frames[1], {...frames[0], n:2}, {...frames[0], last:2},
      {...frames[0], data:'x'}, {...frames[0], data:'x'.repeat(45000)},
      {...frames[0], target:'someone else'}]) assert.equal(make().read(invalid), false);
  assert.equal(closed, 7);
  assert.equal(delivered.length, 1);
  writer.close();
});

test('losing a link between fragments discards the partial message', () => {
  const stop = new AbortController();
  let received = 0, closed = 0;
  const link = volunteerFrames({signal:stop.signal, deliver:() => received++, stop:() => closed++});
  const head = {type:'HELP1', n:1, i:0, last:1, data:'x'.repeat(44000)};
  assert.ok(link.read(head));
  stop.abort();
  assert.equal(link.read({...head, i:1, data:'x'}), false);
  assert.equal(received, 0);
  assert.equal(closed, 1);
});

// Independent relay origins, both limited to this host. The volunteer is the
// sole participant with a connection to both. Neither site is configured with the other URL.
async function isolatedSite(t){
  const service=await openMeeting({port:0,relay:true});
  t.after(()=>service.close());
  const origin=service.address;
  assert.match(origin,/^http:\/\/127\.0\.0\.1:[0-9]+$/);
  const trace=[];
  const exchange=async(row,signal)=>{
    trace.push(row);
    const response=await fetch(origin+'/relay',{method:'POST',body:JSON.stringify(row),signal,
      redirect:'error',credentials:'omit',headers:{Origin:origin,'Content-Type':'application/json'}});
    if(response.status===204)return null;
    assert.equal(response.status,200);
    return (await response.json()).data;
  };
  return {service,trace,carrier:{origin,exchange}};
}

async function writer(name){
  const identity=await newIdentity(), keys=nacl.box.keyPair();
  const id=identity.id, box=encode(keys.publicKey);
  const key=await crypto.subtle.importKey('pkcs8',Buffer.from(identity.secret,'base64url'),'Ed25519',false,['sign']);
  const proof=encode(await crypto.subtle.sign('Ed25519',key,Buffer.from(JSON.stringify(['common-room.box.v1',id,box]))));
  return {identity,contact:{profile:{id,name,box,proof},secret:keys.secretKey}};
}

for(const missing of [0,1])test('one volunteer links two separate local relay sites until site '+missing+' stops',async t=>{
  const sites=await Promise.all([isolatedSite(t),isolatedSite(t)]);
  assert.notEqual(sites[0].carrier.origin,sites[1].carrier.origin);
  const host=person('Volunteer'),people=await Promise.all(['River','Robin'].map(writer));
  const rows=[],received=[[],[]],room=encode(nacl.randomBytes(32));
  let gate;
  function forward(handle,row,signal){
    rows.push(row);
    return gate.exchange(handle,row,signal);
  }
  const legs=await Promise.all(people.map(({contact},i)=>leg(t,host,contact,forward,sites[i].carrier)));
  gate=openVolunteer({approved:true,links:legs.map(r=>r.handle)});
  t.after(()=>gate.close());
  // The inner link uses a shared, reserved context only. No HTTP call can
  // go to that name. Every exchange goes over the two selected connections.
  const confirmed=[false,false],remote=[false,false];
  const links=people.map(({contact},i)=>site(contact,people[1-i].contact,{
    origin:'https://volunteer.invalid',room,signal:new AbortController().signal,
    exchange:legs[i].exchange,async onFrame(frame){
      if(frame.type==='READY'){
        assert.equal(frame.room,room);
        assert.equal(frame.binding,links[i].info().binding);
        remote[i]=true;
        return;
      }
      assert.ok(confirmed[i]&&remote[i]);
      assert.equal(frame.type,'EVENT');
      const event=await verifyPost(frame.event);
      assert.equal(event.author,people[1-i].identity.id);
      assert.equal(event.room,room);
      received[i].push(event);
    }
  }));
  t.after(()=>links.forEach(l=>l.close()));
  await Promise.all(links.map(l=>l.start()));
  const binding=links[0].info().binding;
  assert.ok(binding&&binding===links[1].info().binding);
  function approve(i){
    assert.ok(links[i].send({type:'READY',binding,room}));
    confirmed[i]=true;
  }
  const send=(i,event)=>confirmed[i]&&remote[i]&&links[i].send({type:'EVENT',room,event});
  const plan=await signPost(people[0].identity,room,'Meet on the covered platform at nine.');
  approve(0);
  await until(()=>remote[1]);
  assert.equal(send(0,plan),false);
  assert.deepEqual(received,[[],[]]);
  approve(1);
  await until(()=>remote[0]);
  assert.ok(send(0,plan));
  await until(()=>received[1].length);
  const answer=await signPost(people[1].identity,room,'I will bring the printed map.',received[1][0].id);
  assert.ok(send(1,answer));
  await until(()=>received[0].length&&gate.info().waiting===2);
  assert.deepEqual(received,[[answer],[plan]]);
  for(const trace of [sites[0].trace,sites[1].trace,rows]){
    assert.ok(trace.length);
    for(const row of trace){
      const bytes=Buffer.from(row.data,'base64url');
      for(const value of [plan.content,answer.content,room,binding,plan.id,answer.id,...sites.map(s=>s.carrier.origin)]){
        assert.ok(!JSON.stringify(row).includes(value)&&!bytes.includes(value));
      }
    }
  }
  await sites[missing].service.close();
  await until(()=>gate.info().closed&&links.every(l=>l.info().status==='failed'));
  assert.equal(gate.info().waiting,0);
  assert.equal(send(0,plan),false);
});
