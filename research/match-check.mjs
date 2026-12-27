// One already-approved private link per person. Only the adapters see
// incoming frames. No browser, server, addresses or external contacts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {getEventListeners} from 'node:events';
import {helperLinks} from './helper-links.mjs';

const token = (n, size = 32) => Buffer.alloc(size, n).toString('base64url');
const row = (side, slot, size = 72) => ({side, slot:token(slot), data:token(90 + side, size)});
// Observe rejections immediately even when another participant wins the race.
const seek = (path, side, slot, signal = new AbortController().signal, size = 72) =>
  path.exchange(row(side, slot, size), signal).then(value => value, () => null);

function setup(t, count = 4, legacy = -1) {
  const host = helperLinks(), links = [], arms = [], wire = [], queue = [];
  let delayed = false;
  for (let i = 0; i < count; i++) {
    const client = helperLinks(), drop = new AbortController();
    const trusted = {signal:drop.signal, authenticated:true, private:true, matching:i !== legacy};
    function pass(fromHost, packet) {
      const frame = structuredClone(packet);
      wire.push({i, fromHost, frame});
      const deliver = () => fromHost ? client.receive(link, frame) : host.receive(out, frame);
      if (delayed) queue.push(deliver);
      else deliver();
      return true;
    }
    const out = {...trusted, local:token(21), peer:token(i+1), send:f => pass(true, f)};
    const link = {...trusted, local:out.peer, peer:out.local, send:f => pass(false, f)};
    host.attach(out);
    client.attach(link);
    links.push(out);
    arms.push({client, link, drop, choose:() => client.use(client.offers()[0])});
  }
  function drain() {
    while (queue.length) queue.shift()();
    delayed = false;
  }
  t.after(() => {
    host.close();
    for (const {client, drop} of arms) {
      client.close();
      assert.equal(getEventListeners(drop.signal, 'abort').length, 0);
    }
  });
  return {host, links, arms, wire, delay:() => { delayed = true; }, drain,
    open() { host.available(links); return host.hosting(); },
    start() { return arms.map(arm => arm.choose()); }};
}

function pair(view, a, b) {
  assert.ok(Object.isFrozen(view.pair));
  assert.equal(view.pair.length, 2);
  assert.ok(view.pair.includes(a) && view.pair.includes(b));
}

test('explicit approval covers three to eight distinct capable local handles only', t => {
  const {host, links, wire} = setup(t, 10, 9);
  const [a,b,c] = links;
  for (const invalid of [[], [a,b], [a,b,b], [a,b,{...c}], [a,b,links[9]], links.slice(0,9)])
    assert.throws(() => host.available(invalid));
  assert.equal(host.hosting(), null);
  assert.equal(wire.length, 0);
  host.available(links.slice(0,8));
  assert.equal(wire.length, 8);
  assert.throws(() => host.available([a,b,c]));
  assert.throws(() => host.offer([a,b], 'carry'));
  host.hosting().stop();
  host.offer([a,b], 'carry');
  assert.throws(() => host.available([a,b,c]));
});

test('waking a caller retires its expired attempt before any response',async t=>{
  const f=setup(t);
  f.open();
  const [a,b,c]=f.start();
  const result=seek(a,0,7);
  const now=Date.now();
  t.mock.method(Date,'now',()=>now+20001);
  f.arms[0].client.refresh();
  assert.ok(a.signal.aborted && !b.signal.aborted && !c.signal.aborted);
  assert.equal(await result,null);
  assert.deepEqual(await Promise.all([seek(b,0,6),seek(c,1,6)]),[token(91,72),token(90,72)]);
});

test('no identities or payloads before a match, no search by merely accepting an offer', async t => {
  const {host, arms, links, open, start, wire} = setup(t);
  const view = open();
  assert.equal(host.hosting(), view);
  assert.equal(view.mode, 'carry');
  assert.equal(view.matching, true);
  assert.deepEqual(view.links, links);
  assert.equal(view.pair, null);
  const {lease} = wire[0].frame;
  assert.match(lease, /^[a-f0-9]{32}$/);
  for (const [i,{client, link}] of arms.entries()) {
    assert.deepEqual(wire[i], {i, fromHost:true, frame:{type:'HELPWINDOW', lease, mode:'carry', sequence:1, period:wire[0].frame.period}});
    const [item] = client.offers();
    assert.equal(item, client.offers()[0]);
    assert.deepEqual(item, {link, mode:'carry', matching:true});
    assert.throws(() => client.use({...item}));
  }
  const paths = start();
  assert.ok(paths.every(p => p.origin === 'https://match-' + lease + '.invalid' && p.period === wire[0].frame.period));
  assert.equal(wire.length, 4);
  const first = seek(paths[0], 0, 11), mismatch = seek(paths[1], 0, 12);
  await turn();
  assert.equal(view.pair, null);
  assert.deepEqual(wire.slice(4), [11,12].map((n,i) => ({i, fromHost:false,
    frame:{type:'HELPSEEK', lease, slot:token(n)}})));
  const second = seek(paths[2], 1, 11);
  assert.deepEqual(await Promise.all([first, second, mismatch]), [token(91,72), token(90,72), null]);
  assert.equal(host.hosting(), view);
  pair(view, links[0], links[2]);
  for (let i = 0; i < 4; i++) {
    const won = i === 0 || i === 2;
    const steps = wire.filter(w => w.i === i).map(w => w.frame);
    const type = won ? 'HELPMATCH' : 'HELPSTOP';
    assert.deepEqual(steps.filter(f => f.type === type), [{type, lease}]);
    const data = steps.findIndex(f => f.type === 'HELP1');
    assert.ok(won ? data > steps.findIndex(f => f.type === type) : data === -1);
    assert.equal(paths[i].signal.aborted, !won);
  }
  assert.equal(host.receive(links[0], {type:'HAVE'}), false);
  assert.deepEqual(await Promise.all([seek(paths[0],0,42,undefined,65576), seek(paths[2],1,42)]),
    [token(91,72), token(90,65576)]);
  paths[0].stop();
  assert.ok(paths[2].signal.aborted);
  assert.equal(host.hosting(), null);
  assert.ok(links.every(link => !link.signal.aborted));
});

test('two simultaneous candidate pairs cannot split the window or mix traffic', async t => {
  const {host, links, open, start, wire, delay, drain} = setup(t);
  const view = open(), paths = start();
  delay();
  const requests = [seek(paths[0],0,11), seek(paths[1],0,12),
    seek(paths[2],1,11), seek(paths[3],1,12)];
  await turn();
  assert.equal(view.pair, null);
  drain();
  assert.deepEqual(await Promise.all(requests), [token(91,72), null, token(90,72), null]);
  pair(view, links[0], links[2]);
  const selected = view.pair;
  host.interrupt(links[3]);
  for (const {i, frame} of wire.filter(w => w.frame.type === 'HELPSEEK'))
    host.receive(links[i], frame);
  assert.equal(view.pair, selected);
  assert.equal(wire.filter(w => w.frame.type === 'HELPMATCH').length, 2);
  assert.deepEqual(await Promise.all([seek(paths[2],1,23), seek(paths[0],0,23)]),
    [token(90,72),token(91,72)]);
  host.interrupt(links[2]);
  assert.ok(paths[0].signal.aborted && paths[2].signal.aborted);
  assert.equal(host.hosting(), null);
});

test('cancel, dropped link and pause remove only that seeker and never reuse a withdrawn slot', async t => {
  for (const method of ['cancel', 'drop', 'pause', 'stop']) {
    const {host, arms, links, open, start} = setup(t, 3);
    const view = open(), [a,b,c] = start();
    const ctrl = new AbortController(), pending = seek(a, 0, 20, ctrl.signal);
    if (method === 'cancel') ctrl.abort();
    if (method === 'drop') arms[0].drop.abort();
    if (method === 'pause') host.interrupt(links[0]);
    if (method === 'stop') a.stop();
    assert.equal(await pending, null);
    assert.equal(host.hosting(), view);
    const waiting = seek(b, 0, 20);
    await turn();
    assert.equal(view.pair, null);
    assert.deepEqual(await Promise.all([waiting, seek(c, 1, 20)]), [token(91,72),token(90,72)]);
    pair(view, links[1], links[2]);
  }
});

test('loss of the penultimate contact or host withdrawal clears pending and unused offers', async t => {
  const {host, arms, links, open} = setup(t, 3);
  open();
  const x = arms[0].choose(), waiting = seek(x,0,7);
  host.interrupt(links[1]);
  assert.ok(host.hosting());
  host.interrupt(links[2]);
  assert.equal(await waiting, null);
  assert.equal(host.hosting(), null);
  assert.ok(arms.every(a => !a.client.offers().length));
  const next = open(), y = arms[1].choose();
  const pending = seek(y,1,8);
  next.stop();
  assert.equal(await pending, null);
  assert.ok(y.signal.aborted && arms.every(a => !a.client.offers().length));
});

test('replayed search, changed search and malformed keys never win a second chance', async t => {
  const {host, links, open, start, wire} = setup(t, 6);
  const view = open(), paths = start();
  const initial = seek(paths[0],0,1);
  await turn();
  const query = wire.find(w => w.frame.type === 'HELPSEEK').frame;
  host.receive(links[0], query);
  assert.equal(view.pair, null);
  host.receive(links[0], {...query, slot:token(2)});
  host.receive(links[1], {...query, slot:token(2), side:0});
  host.receive(links[2], {...query, slot:'invalid'});
  host.receive(links[3], {...query, slot:'invalid'});
  assert.equal(view.pair, null);
  const a = seek(paths[4],0,2);
  await turn();
  assert.equal(view.pair, null);
  assert.deepEqual(await Promise.all([a, seek(paths[5],1,2)]), [token(91,72),token(90,72)]);
  pair(view, links[4], links[5]);
  assert.equal(await initial, null);
});

test('stale offers, replies and copied local handles cannot activate a new window', async t => {
  const {host, links, arms, open, wire} = setup(t, 3);
  const previous = open(), old = wire[0].frame;
  previous.stop();
  arms[0].client.receive(arms[0].link, old);
  assert.deepEqual(arms[0].client.offers(), []);
  const next = open(), a = arms[0].choose();
  const waiting = seek(a, 0, 4);
  await turn();
  const current = wire.find(w => w.frame.type === 'HELPSEEK').frame;
  assert.notEqual(old.lease, current.lease);
  host.receive(links[1], {...current, lease:old.lease});
  host.receive({...links[1]}, current);
  arms[0].client.receive(arms[0].link, {type:'HELPMATCH', lease:old.lease});
  previous.stop();
  assert.equal(next.pair, null);
  assert.ok(!wire.some(w => w.frame.type === 'HELP1'));
  assert.deepEqual(await Promise.all([waiting, seek(arms[1].choose(),1,4)]),
    [token(91,72),token(90,72)]);
  pair(next, links[0], links[1]);
});

test('an unmatched attempt ends within twenty seconds without extending or polling', async t => {
  t.mock.timers.enable({apis:['setTimeout','Date']});
  const {host, links, open, start, wire} = setup(t, 3);
  const view = open(), [a,b,c] = start();
  const waiting = seek(a,0,6);
  await turn();
  t.mock.timers.tick(20001);
  await turn();
  assert.ok(a.signal.aborted);
  assert.equal(await waiting, null);
  assert.equal(wire.filter(w => w.frame.type === 'HELPSEEK').length, 1);
  assert.equal(host.hosting(), view);
  assert.deepEqual(await Promise.all([seek(b,0,6),seek(c,1,6)]), [token(91,72),token(90,72)]);
  pair(view, links[1], links[2]);
});

test('matching late does not renew the original five-minute permission', async t => {
  const initial = Date.now();
  const clock = t.mock.method(Date, 'now', () => initial);
  const {host, open, start} = setup(t, 3);
  const view = open(), [a,b] = start();
  clock.mock.mockImplementation(() => initial + 299000);
  await Promise.all([seek(a,0,5),seek(b,1,5)]);
  assert.equal(host.hosting(), view);
  assert.ok(view.pair);
  const waiting = seek(a,0,11);
  clock.mock.mockImplementation(() => initial + 300001);
  assert.equal(host.hosting(), null);
  assert.equal(await waiting, null);
  assert.ok(a.signal.aborted && b.signal.aborted);
});

test('a local cancellation during match confirmation releases both arms before a first packet', async t => {
  const {host, open, start, wire} = setup(t, 3);
  const view = open(), [a,b] = start();
  const request = new AbortController();
  const left = seek(a,0,9,request.signal), right = seek(b,1,9);
  // Both confirmations arrived, but neither participant has yet resumed
  // its awaiting exchange. Cancel the initiating request in this gap.
  assert.ok(view.pair);
  request.abort();
  await turn();
  assert.equal(await left, null);
  assert.ok(!host.hosting(), 'A cancelled match must not reserve the helper');
  assert.equal(await right, null);
  assert.ok(a.signal.aborted && b.signal.aborted);
  assert.ok(!wire.some(w => w.i === 0 && !w.fromHost && w.frame.type === 'HELP1'));
});

test('a new five-minute period does not split a match, and stale periods are ignored', t => {
  const clock = t.mock.method(Date, 'now', () => 599999);
  const {open,arms,wire} = setup(t,3);
  const offer = open();
  const a = arms[0].choose();
  clock.mock.mockImplementation(() => 600001);
  const b = arms[1].choose();
  assert.equal(a.period,1);
  assert.equal(b.period,1);
  assert.equal(a.origin,b.origin);
  offer.stop();
  const {client,link} = arms[0];
  for(const period of [undefined,0,4,'2',2.5,null]){
    client.receive(link,{...wire[0].frame,period,sequence:2});
    assert.deepEqual(client.offers(),[]);
  }
});
