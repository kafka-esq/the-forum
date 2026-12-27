// Local tests only. Use real site links and two loopback relay servers
// inside this test runner. No browser profile or persistence at the helper.
import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';
import nacl from 'tweetnacl';
import {createSiteLink} from '../src/site-link.mjs';
import {openMeeting} from '../src/meet-server.mjs';
import {guestCaller, guestHost, guestCode} from './guest-link.mjs';
import {relayExchange, relayOrigin} from './guest-host.mjs';

const encode = bytes => Buffer.from(bytes).toString('base64url');
const callbacks = {onActive:() => {}, onCompare:() => {}, onClose:() => {}};
async function until(test) {
  for (let i=0; i<300; i++) {
    if (test()) return;
    await pause(10);
  }
  assert.fail('The expected guest step never arrived.');
}
function invite(t, extra={}) {
  const host = guestHost({...callbacks, nacl, ...extra});
  t.after(host.stop);
  return host;
}
function prepare(t, ticket, extra={}) {
  const guest = guestCaller({...callbacks, nacl, ticket, ...extra});
  t.after(guest.stop);
  return guest;
}
async function site(t) {
  const relay = await openMeeting({port:0, relay:true});
  t.after(() => relay.close());
  return {origin:relay.address, exchange:relayExchange(relay.address)};
}

test('only the local operator chooses bare trusted origins', () => {
  for (const name of ['http://127.0.0.1:8080', 'http://[::1]:8092', 'https://forum.example'])
    assert.equal(relayOrigin(name), name);
  for (const value of ['http://forum.example','http://127.0.0.1@forum.example','http://localhost.localdomain',
    'https://name@forum.example','https://forum.example/path','https://forum.example?ticket',
    'https://forum.example#frag','file:///','https://forum.example/','http://localhost:0',null])
    assert.throws(() => relayOrigin(value));
});

test('reject a redirect, malformed response and oversized body without following a new address', async t => {
  const site = 'https://forum.example';
  const queue = [() => Response.redirect('https://other.example', 307),
    () => new Response('{"data":"x","data":"y"}', {headers:{'Content-Type':'application/json'}}),
    () => new Response('x'.repeat(90001), {headers:{'Content-Type':'application/json'}})];
  const spy = t.mock.method(globalThis,'fetch', async (url, init) => {
    assert.equal(url, site+'/relay');
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.headers.Origin, site);
    return queue.shift()();
  });
  const row = {slot:encode(nacl.randomBytes(32)), side:0, data:encode(nacl.randomBytes(72))};
  for (let n=0; n<3; n++) await assert.rejects(relayExchange(site)(row, new AbortController().signal), /pass the message/);
  assert.equal(spy.mock.callCount(),3);
});

test('no contacts, URLs, stale tickets or ordinary cards in the guest parser', t => {
  const host = invite(t);
  const ticket = host.tickets[0];
  assert.notEqual(ticket,host.tickets[1]);
  for (const bad of ['CRC2.'+ticket, 'https://example.org', ticket+'.', ticket+'#', null,
    ticket.replace(/\.\d+\./, '.'+(Date.now()-2000)+'.'),
    ticket.replace(/\.\d+\./, '.'+(Date.now()+900000)+'.')])
    assert.throws(() => prepare(t,bad));
  const other = prepare(t,ticket), next = prepare(t,ticket);
  assert.notEqual(other.reply,next.reply);
  assert.throws(() => other.use('123456'));
  assert.throws(() => other.approve(''));
});

test('rejecting a reply for the other seat terminates the offer before any request', async t => {
  let ended = 0, requests = 0;
  const host = invite(t, {onClose:() => ended++});
  const guest = prepare(t, host.tickets[0]);
  const opts = {origin:'https://forum.example', exchange:() => {requests++;}};
  await assert.rejects(host.connect(1, guest.reply, opts));
  await assert.rejects(host.connect(0, guest.reply, opts));
  assert.equal(requests,0);
  assert.equal(ended,1);
});

test('suspended setup expires on access, even before its timer can run', async t => {
  let stopped = 0;
  const end = {onClose:() => stopped++};
  const host = invite(t,end), guest = prepare(t, host.tickets[0],end);
  const late = Date.now()+310000;
  t.mock.method(Date,'now',() => late);
  host.refresh();
  guest.refresh();
  assert.equal(stopped,2);
  await assert.rejects(guest.start({origin:'https://forum.example',exchange:assert.fail}));
});

test('an ordinary chat READY cannot activate a guest connection', {timeout:10000}, async t => {
  const endpoint = await site(t);
  const keys = nacl.box.keyPair(), box = encode(keys.publicKey), room = encode(nacl.randomBytes(32));
  let binding, ended = 0, offered = 0;
  const guest = prepare(t,['FG1',Date.now()+300000,room,box].join('.'),{
    onClose:() => ended++, onActive:() => offered++, onCompare:b => {binding=b;}
  });
  const other = guest.reply.split('.')[2], controller = new AbortController();
  t.after(() => controller.abort());
  const direct = createSiteLink({...endpoint, me:{id:box,box},peer:{id:other,box:other},
    secret:keys.secretKey,nacl,room,signal:controller.signal,onFrame() {}});
  await Promise.all([guest.start(endpoint),direct.start()]);
  assert.equal(binding,direct.info().binding);
  guest.approve(binding);
  assert.ok(direct.send({type:'READY',room,binding,help:1}));
  await until(() => ended);
  assert.equal(offered,0);
});

test('one ticket can start on opposite sides of a five-minute boundary', {timeout:7000}, async t => {
  const endpoint = await site(t);
  let now = Math.floor(Date.now()/300000)*300000+299950;
  t.mock.method(Date,'now',() => now);
  let actual, compared;
  const host = invite(t,{onCompare:(_,b) => {actual=b;}});
  const guest = prepare(t,host.tickets[0],{onCompare:b => {compared=b;}});
  const first = Promise.withResolvers();
  const pending = guest.start({...endpoint, exchange(row, signal) {
    first.resolve();
    return endpoint.exchange(row,signal);
  }});
  await first.promise;
  now += 100;
  await Promise.all([pending,host.connect(0,guest.reply,endpoint)]);
  assert.ok(actual && compared === actual);
  assert.throws(() => guest.approve('a different binding'));
});

for (const reverse of [false, true]) {
  test('two live sites carry opposite slot orders, reverse = '+reverse, {timeout:15000}, async t => {
    const sites = await Promise.all([site(t),site(t)]);
    const bindings = [], got = [], numbers = [], ended = [];
    const host = invite(t, {onCompare:(i,b) => {bindings[i]=b;},
      onActive:n => {numbers[2]=n;}, onClose:() => ended.push('helper')});
    const guests = host.tickets.map((ticket,i) => prepare(t,ticket,{
      onCompare:b => {got[i]=b;}, onActive:n => {numbers[i]=n;}, onClose:() => ended.push(i)
    }));
    await Promise.all([1,0].flatMap(i => [host.connect(i,guests[i].reply,sites[i]), guests[i].start(sites[i])]));
    assert.deepEqual(got,bindings);
    assert.equal(new Set(bindings).size,2);
    for (const b of bindings) assert.equal(guestCode(b).split(' ').length,5);
    guests[1].approve(got[1]);
    host.approve(bindings);
    await pause(50);
    assert.deepEqual(numbers,[]);
    guests[0].approve(got[0]);
    await until(() => numbers.filter(Boolean).length===3);
    assert.equal(new Set(numbers).size,1);
    const routes = guests.map(g => g.use(numbers[0]));
    assert.throws(() => guests[0].use(numbers[0]));
    const sides = Number(guests[0].reply.split('.')[2] > guests[1].reply.split('.')[2]);
    const slot = encode(nacl.randomBytes(32)), payload = guests.map(() => encode(nacl.randomBytes(72)));
    const results = await Promise.all(routes.map((r,i) => r.exchange(
      {slot,side:sides ^ i ^ Number(reverse),data:payload[i]},new AbortController().signal)));
    assert.deepEqual(results,[payload[1],payload[0]]);
    if (reverse) host.stop();
    else routes[0].stop();
    await until(() => ended.length===3);
    assert.equal(new Set(ended).size,3);
    for (const r of routes) assert.ok(r.signal.aborted);
    assert.throws(() => guests[1].use(numbers[0]));
  });
}
