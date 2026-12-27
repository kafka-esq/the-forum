import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {setImmediate as turn} from 'node:timers/promises';
import {helperLinks} from './helper-links.mjs';

const text = (n, size = 32) => Buffer.alloc(size, n).toString('base64url');
const row = (side, slot, size = 72) => ({side, slot:text(slot), data:text(side + 1, size)});
const ask = (path, side, slot, size, signal = new AbortController().signal) =>
  path.exchange(row(side, slot, size), signal);
const denied = /helper connection is unavailable/;

// Only locally approved handles can send. Passing an ordinary chat frame
// through receive() must return false, including after a helper failure.
function setup(t, versions = [helperLinks, helperLinks, helperLinks], support = [false,false,false]) {
  const wires = [], changes = [0, 0, 0], take = [null, null];
  const clients = versions.map((factory, i) => factory({onChange:() => changes[i]++}));
  const [a, b, h] = clients;
  const drops = [new AbortController(), new AbortController()];
  const incoming = [], outgoing = [];
  for (const [i, client] of [a, b].entries()) {
    const base = {private:true, authenticated:true, signal:drops[i].signal, again:support[3]===true};
    function pass(host, frame) {
      const copy = structuredClone(frame);
      wires.push({host, i, frame:copy});
      assert.ok(Buffer.byteLength(JSON.stringify(copy)) <= 49152);
      const deliver = () => host ? client.receive(incoming[i], copy) : h.receive(outgoing[i], copy);
      return host && take[i] ? take[i](copy, deliver) : deliver();
    }
    outgoing.push({...base, timed:support[i], matching:true, local:text(3), peer:text(i+1), send:f => pass(true, f)});
    incoming.push({...base, timed:support[2], matching:true, local:text(i+1), peer:text(3), send:f => pass(false, f)});
    h.attach(outgoing[i]);
    client.attach(incoming[i]);
  }
  t.after(() => { for (const c of clients) c.close(); });
  function connect(mode = 'carry') {
    h.offer(outgoing, mode);
    return [a,b].map(c => c.use(c.offers()[0]));
  }
  return {a,b,h,drops,incoming,outgoing,wires,changes,take,connect};
}

for (const mode of ['meet', 'carry']) {
  test('named ' + mode + ' keeps the offer period across a boundary without extending its deadline', async t => {
    const clock = t.mock.method(Date, 'now', () => 599999);
    const {a,b,h,wires,outgoing} = setup(t, undefined, [true,true,true]);
    h.offer(outgoing, mode);
    const x = a.use(a.offers()[0]);
    clock.mock.mockImplementation(() => 600001);
    const y = b.use(b.offers()[0]);
    assert.equal(x.period, 1);
    assert.equal(y.period, 1);
    assert.equal(x.origin, y.origin);
    assert.match(x.origin, /^https:\/\/help-[a-f0-9]{32}\.invalid$/);
    for (const {frame} of wires) {
      assert.deepEqual(frame, {type:'HELPOFFER', mode, sequence:1, lease:wires[0].frame.lease, period:1});
    }
    const finish = 599999 + (mode === 'meet' ? 60000 : 300000);
    clock.mock.mockImplementation(() => finish - 1);
    assert.ok(h.hosting());
    clock.mock.mockImplementation(() => finish);
    assert.equal(h.hosting(), null);
    assert.ok(x.signal.aborted && y.signal.aborted);
  });

  test('matching support alone cannot change either named ' + mode + ' offer', t => {
    for (const flags of [[false,true,true], [true,false,true], [false,false,true]]) {
      const {connect,wires} = setup(t, undefined, flags);
      const paths = connect(mode);
      assert.equal(wires.length, 2);
      assert.ok(wires.every(({frame}) => !Object.hasOwn(frame, 'period')));
      assert.ok(paths.every(path => !Object.hasOwn(path, 'period')));
    }
  });
}

test('timed named offers reject unnegotiated, malformed and stale periods before use', t => {
  const clock = t.mock.method(Date, 'now', () => 899999);
  const frame = {type:'HELPOFFER', lease:'a'.repeat(32), mode:'carry', sequence:1};
  const {a,incoming} = setup(t, undefined, [true,true,true]);
  const legacy = setup(t);
  legacy.a.receive(legacy.incoming[0], {...frame,period:2});
  assert.deepEqual(legacy.a.offers(), []);
  for (const period of [null,undefined,'2',2.5,NaN,Infinity,true,-1,0,4]) {
    a.receive(incoming[0], {...frame, period});
    assert.deepEqual(a.offers(), []);
  }
  // One period behind at receipt, then two behind before the click.
  a.receive(incoming[0], {...frame,period:1});
  const offered = a.offers()[0];
  assert.ok(offered);
  clock.mock.mockImplementation(() => 900001);
  assert.throws(() => a.use(offered), denied);
  assert.deepEqual(a.offers(), []);
});

if (process.env.FORUM_TEST_OLD_HELPER === '1') {
  // Use a separately checked-out copy of the last matching client.
  const {helperLinks:older} = await import('../.previous-helper/research/helper-links.mjs');
  test('all eight old and new combinations exchange on both named routes', async t => {
    for (const mode of ['meet','carry']) for (let mask=0;mask<8;mask++) {
      const versions = [1,2,4].map(bit => mask & bit ? helperLinks : older);
      const {connect,wires} = setup(t, versions, versions.map(v => v === helperLinks));
      const [x,y] = connect(mode);
      assert.equal(wires.length, 2);
      for (const {frame} of wires) assert.equal(Object.hasOwn(frame,'period'), mask===7);
      assert.equal(x.period, y.period);
      assert.equal(x.origin, y.origin);
      const received = await Promise.all([ask(x,0,1), ask(y,1,1)]);
      assert.deepEqual(received, [text(2,72), text(1,72)]);
    }
  });
}

test('only trusted local handles, stable offers and one explicit hosting decision', t => {
  const {a,b,h,incoming,outgoing,wires,changes} = setup(t);
  const [first, second] = outgoing;
  for (const invalid of [{...first}, {...first, peer:text(7), authenticated:false},
    {...first, peer:text(7), private:false}, {...first, peer:text(7), local:text(9)},
    {...first, peer:text(3)}, {...first, peer:'https://elsewhere.invalid'}])
    assert.throws(() => h.attach(invalid), denied);
  assert.throws(() => h.offer([{...first}, second], 'meet'));
  assert.throws(() => h.offer([first, first], 'meet'));
  assert.throws(() => h.offer(outgoing, 'other'));
  assert.deepEqual(changes, [0,0,0]);
  const host = h.offer(outgoing, 'meet');
  assert.equal(h.hosting(), host);
  assert.equal(host.mode, 'meet');
  assert.deepEqual(host.links, outgoing);
  assert.throws(() => h.offer(outgoing, 'carry'));
  const invitation = a.offers()[0];
  assert.equal(invitation, a.offers()[0]);
  assert.deepEqual(invitation, {link:incoming[0], mode:'meet'});
  assert.throws(() => a.use({...invitation}), denied);
  assert.deepEqual(changes, [1,1,1]);
  for (const {i,frame} of wires) {
    assert.deepEqual(Object.keys(frame).sort(), ['lease','mode','sequence','type']);
    assert.ok(!JSON.stringify(frame).includes(outgoing[1-i].peer));
  }
  const x = a.use(invitation);
  assert.match(x.origin, /^https:\/\/help-[a-f0-9]{32}\.invalid$/);
  assert.throws(() => a.use(invitation), denied);
  assert.deepEqual(changes, [2,1,1]);
  host.stop();
  assert.ok(x.signal.aborted);
  assert.deepEqual(changes, [2,2,2]);
  assert.equal(h.hosting(), null);
  assert.deepEqual(b.offers(), []);
  assert.throws(() => a.use(invitation), denied);
  // Replaying an old invitation cannot bring it back.
  assert.equal(a.receive(incoming[0], wires[0].frame), true);
  assert.deepEqual(a.offers(), []);
  assert.deepEqual(changes, [2,2,2]);
});

test('match through two links, demultiplex concurrent rows and split a full batch', async t => {
  const {connect,wires,h,outgoing,changes} = setup(t);
  const [x,y] = connect();
  assert.equal(x.origin, y.origin);
  const values = await Promise.all([ask(x,0,5,65576), ask(x,0,6),
    ask(y,1,6,296), ask(y,1,5)]);
  assert.deepEqual(values, [text(2,72), text(2,296), text(1,72), text(1,65576)]);
  assert.equal(wires.filter(w => w.frame.i === 1).length, 2);
  assert.ok(wires.every(w => w.frame.type.startsWith('HELP') && w.frame.lease === wires[0].frame.lease));
  assert.deepEqual(changes, [2,2,1]);
  assert.equal(h.receive(outgoing[0], {type:'HAVE'}), false);
  assert.equal(h.receive(outgoing[0], {type:'HELPFUTURE'}), true);
  const prev = h.hosting();
  x.stop();
  assert.ok(y.signal.aborted);
  assert.equal(h.hosting(), null);
  const [fresh] = connect();
  assert.notEqual(x.origin, fresh.origin);
  prev.stop();
  assert.ok(h.hosting());
  await assert.rejects(ask(x,0,4), denied);
});

test('six meeting requests retire the host without cancelling a slow endpoint', async t => {
  const {connect,take,h,wires} = setup(t);
  const [x,y] = connect('meet');
  await Promise.all([ask(x,0,5), ask(y,1,5)]);
  await Promise.all([ask(x,0,6,32808), ask(y,1,6)]);
  let deliver;
  take[0] = (frame, send) => { deliver = send; return true; };
  const last = ask(x,0,7);
  assert.equal(await ask(y,1,7,32808), text(1,72));
  y.stop();
  await turn();
  assert.equal(h.hosting(), null);
  assert.ok(!x.signal.aborted);
  deliver();
  assert.equal(await last, text(2,32808));
  x.stop();
  assert.ok(!wires.some(w => w.frame.type === 'HELPSTOP'));
});

test('a withdrawn read does not close a separate final send or satisfy a later match', async t => {
  const {connect,h,wires} = setup(t);
  const [x,y] = connect();
  const request = new AbortController();
  const lost = ask(x,0,12,72,request.signal);
  request.abort();
  await assert.rejects(lost, denied);
  assert.equal(getEventListeners(request.signal, 'abort').length, 0);
  assert.ok(h.hosting());
  assert.deepEqual(await Promise.all([ask(y,1,12), ask(x,0,12,296)]), [text(1,296), text(2,72)]);
  assert.equal(wires.filter(w => w.frame.type === 'HELPCANCEL').length, 1);
  const waiting = ask(x,0,13);
  y.stop();
  await assert.rejects(waiting, denied);
  assert.ok(x.signal.aborted && y.signal.aborted);
  assert.equal(h.hosting(), null);
});

test('stale or unapproved control packets are inert, malformed owned data stops only the helper', t => {
  const {connect,a,h,incoming,outgoing,wires} = setup(t);
  const [x,y] = connect();
  const {lease} = wires[0].frame;
  const stop = {type:'HELPSTOP', lease};
  assert.ok(h.receive({...outgoing[0]}, stop));
  assert.ok(h.receive(outgoing[0], {...stop, lease:'0'.repeat(32)}));
  assert.ok(a.receive(incoming[0], {...stop, peer:text(9)}));
  assert.ok(h.hosting() && !x.signal.aborted);
  assert.ok(h.receive(outgoing[0], {type:'HELP1', lease, n:2, i:0, last:0, data:'{}'}));
  assert.equal(h.hosting(), null);
  assert.ok(x.signal.aborted && y.signal.aborted);
  assert.equal(h.receive(outgoing[0], {type:'EVENT'}), false);
  assert.ok(outgoing.every(link => !link.signal.aborted));
});

test('endpoints cannot claim the other role or supply a destination', async t => {
  const {connect,h,wires} = setup(t);
  const [x,y] = connect();
  await assert.rejects(x.exchange({...row(0,1), to:text(4)}, x.signal), denied);
  assert.equal(wires.length, 2);
  await assert.rejects(ask(x,1,1), denied);
  assert.ok(x.signal.aborted && y.signal.aborted);
  assert.equal(h.hosting(), null);
});

test('either leg dropping cancels both arms, including unclaimed offers and partial packets', async t => {
  for (const side of [0,1]) {
    const {a,b,h,incoming,outgoing,drops,wires} = setup(t);
    h.offer(outgoing, 'carry');
    const path = a.use(a.offers()[0]);
    const waiting = ask(path,0,1);
    const {lease} = wires[0].frame;
    a.receive(incoming[0], {type:'HELP1', lease, n:1, i:0, last:1, data:'A'.repeat(44000)});
    drops[side].abort();
    await assert.rejects(waiting, denied);
    assert.equal(h.hosting(), null);
    assert.deepEqual(b.offers(), []);
    assert.ok(path.signal.aborted && !drops[1-side].signal.aborted);
    h.close(); a.close(); b.close();
    for (const {signal} of drops) assert.equal(getEventListeners(signal,'abort').length, 0);
  }
});

test('cover both waiting limits, shared byte and total request limits', async t => {
  for (const [mode,count] of [['meet',1], ['carry',4]]) {
    const {connect,h} = setup(t);
    const [x,y] = connect(mode);
    const pending = Array.from({length:count}, (_,i) => ask(x,0,i));
    const results = await Promise.allSettled([...pending, ask(y,1,7)]);
    assert.ok(results.every(r => r.status === 'rejected'));
    assert.equal(h.hosting(), null);
  }
  for (const [size,count] of [[65576,11], [72,256]]) {
    const {connect,h} = setup(t);
    const [x,y] = connect();
    for (let i = 0; i < count; i++)
      await Promise.all([ask(x,0,i,size), ask(y,1,i,size)]);
    await assert.rejects(Promise.all([ask(x,0,1,size), ask(y,1,1,size)]));
    assert.equal(h.hosting(), null);
  }
});

test('sleep and use do not renew a meeting, shutdown is reversible', async t => {
  const {a,b,h,outgoing,incoming} = setup(t);
  const start = Date.now();
  const clock = t.mock.method(Date, 'now', () => start);
  h.offer(outgoing, 'meet');
  clock.mock.mockImplementation(() => start + 59000);
  const path = a.use(a.offers()[0]);
  const waiting = ask(path,0,1);
  clock.mock.mockImplementation(() => start + 61000);
  assert.deepEqual(a.offers(), []);
  await assert.rejects(waiting);
  assert.ok(path.signal.aborted && !b.offers().length && !h.hosting());
  for (const c of [a,b,h]) c.close();
  h.attach(outgoing[0]); h.attach(outgoing[1]);
  a.attach(incoming[0]); b.attach(incoming[1]);
  h.offer(outgoing, 'carry');
  assert.equal(a.offers().length, 1);
  h.close();
  assert.deepEqual(b.offers(), []);
});

async function reserve(t) {
  const f=setup(t,undefined,[true,true,true,true]);
  const {h,outgoing,a,b}=f;
  f.permission=h.repeat(outgoing);
  assert.equal(f.permission.round,1);
  const start=()=>[a,b].map((c,i)=>c.use(c.offers(text(2-i))[0],text(2-i)));
  assert.throws(()=>a.use(a.offers()[0]));
  const [x,y]=start();
  await Promise.all([ask(x,0,1),ask(y,1,1)]);
  return {...f,x,y,start};
}

test('two independent requests retire the old ticket and preserve one stop control',async t=>{
  const {h,a,b,x,y,start,permission,wires,incoming,outgoing}=await reserve(t);
  assert.equal(x.requested,false);
  x.requestAgain();
  assert.equal(x.requested,true);
  assert.equal(y.requested,false);
  const request=wires.at(-1).frame;
  assert.deepEqual(Object.keys(request).sort(),['lease','type']);
  assert.equal(request.type,'HELPAGAIN');
  assert.throws(()=>x.requestAgain());
  h.receive(outgoing[0],request);
  h.receive(outgoing[1],{...request,extra:1});
  assert.equal(h.hosting().round,1);
  assert.ok(!x.signal.aborted && !y.signal.aborted);
  y.requestAgain();
  assert.equal(h.hosting(),permission);
  assert.equal(x.requested,false);
  assert.equal(y.requested,false);
  assert.equal(permission.round,2);
  assert.ok(x.signal.aborted && y.signal.aborted);
  const next=wires.filter(r=>r.frame.type==='HELPNEXT');
  assert.equal(next.length,2);
  assert.notEqual(next[0].frame.lease,request.lease);
  assert.equal(next[1].frame.lease,next[0].frame.lease);
  assert.deepEqual(a.offers(text(7)),[]);
  assert.throws(()=>a.use(a.offers()[0],text(7)));
  assert.ok(b.offers(text(1))[0].last);
  const [u,v]=start();
  a.receive(incoming[0],next[0].frame);
  h.receive(outgoing[0],request);
  assert.equal(u.requestAgain,undefined);
  assert.notEqual(u.origin,x.origin);
  await Promise.all([ask(u,0,2),ask(v,1,2)]);
  permission.stop();
  assert.ok(u.signal.aborted && v.signal.aborted);
  assert.equal(h.hosting(),null);
  assert.ok(outgoing.every(leg=>!leg.signal.aborted));
});

test('withdrawal, interruption, cancellation and expiry never auto-renew a standing permission',async t=>{
  for (const end of ['stop','pause','disconnect','drop']) {
    const {h,x,y,permission,wires,outgoing,drops}=await reserve(t);
    x.requestAgain();
    if (end==='stop') permission.stop();
    if (end==='pause') h.interrupt(outgoing[0]);
    if (end==='disconnect') y.stop();
    if (end==='drop') drops[1].abort();
    assert.ok(x.signal.aborted && y.signal.aborted);
    assert.equal(h.hosting(),null);
    assert.throws(()=>y.requestAgain());
    assert.ok(!wires.some(w=>w.frame.type==='HELPNEXT'));
  }
  const {h,x,y,wires}=await reserve(t);
  x.requestAgain();
  const now=Date.now();
  t.mock.method(Date,'now',()=>now+21000);
  assert.equal(h.hosting(),null);
  assert.throws(()=>y.requestAgain());
  assert.ok(!wires.some(w=>w.frame.type==='HELPNEXT'));
});

test('two rounds share the original deadline even across a sleeping tab',async t=>{
  const clock=t.mock.method(Date,'now',()=>600000);
  const {h,a,b,x,y}=await reserve(t);
  clock.mock.mockImplementation(()=>899990);
  x.requestAgain();
  y.requestAgain();
  assert.equal(h.hosting().round,2);
  clock.mock.mockImplementation(()=>900000);
  assert.equal(h.hosting(),null);
  assert.deepEqual(a.offers(),[]);
  assert.deepEqual(b.offers(),[]);
});

test('returning cannot buy additional byte or request allowance',async t=>{
  for (const [size,count] of [[65576,11],[72,252]]) {
    const {h,x,y,start}=await reserve(t);
    for (let i=1;i<count;i++) await Promise.all([ask(x,0,i,size),ask(y,1,i,size)]);
    x.requestAgain();
    y.requestAgain();
    const [u,v]=start();
    for (let j=0;j<(size===72?4:1);j++)
      await Promise.all([ask(u,0,j,size),ask(v,1,j,size)]);
    await assert.rejects(Promise.all([ask(u,0,4,size),ask(v,1,4,size)]));
    assert.equal(h.hosting(),null);
  }
});

test('compressed offers after sleep cannot strand an accepted return at the arrival limit',async t=>{
  const clock=t.mock.method(performance,'now',()=>0);
  const {h,a,b,outgoing,take}=setup(t,undefined,[true,true,true,true]);
  const queue=[];
  take[0]=(packet,deliver)=>{ queue.push(deliver); return true; };
  h.offer(outgoing,'carry').stop();
  h.offer(outgoing,'carry').stop();
  clock.mock.mockImplementation(()=>6000);
  h.repeat(outgoing);
  take[0]=null;
  for (const deliver of queue) deliver();
  assert.deepEqual(a.offers(),[]);
  assert.deepEqual(b.offers(),[]);
  assert.equal(h.hosting(),null);
  clock.mock.mockImplementation(()=>12000);
  h.repeat(outgoing);
  const x=a.use(a.offers()[0],text(2)), y=b.use(b.offers()[0],text(1));
  await Promise.all([ask(x,0,1),ask(y,1,1)]);
  x.requestAgain();
  y.requestAgain();
  assert.ok(a.offers()[0].last && b.offers()[0].last);
});

test('a remainder below the opening cost cannot advertise a second connection',async t=>{
  for (const bytes of [false,true]) {
    const {x,y,h,wires}=await reserve(t);
    const sizes=bytes ? [...Array(11).fill(65576),64296] : Array(253).fill(72);
    for (const n of sizes) await Promise.all([ask(x,0,2,n),ask(y,1,2,n)]);
    x.requestAgain();
    y.requestAgain();
    assert.equal(h.hosting(),null);
    assert.ok(x.signal.aborted && y.signal.aborted);
    assert.ok(!wires.some(w=>w.frame.type==='HELPNEXT'));
  }
});

test('repeat needs support on both links and a free slot for the return',t=>{
  const old=setup(t,undefined,[true,true,true]);
  assert.throws(()=>old.h.repeat(old.outgoing));
  assert.equal(old.wires.length,0);
  const {h,outgoing,wires}=setup(t,undefined,[true,true,true,true]);
  h.offer(outgoing,'carry').stop();
  h.offer(outgoing,'carry').stop();
  const n=wires.length;
  assert.throws(()=>h.repeat(outgoing),/Wait a minute/);
  assert.equal(wires.length,n);
  assert.equal(h.hosting(),null);
});

test('a 26-second caller deadline holds even if a reply runs before a suspended timer',async t=>{
  const {a,h,take,connect}=setup(t);
  const [x,y]=connect();
  let held;
  take[0]=(frame,deliver)=>{
    if (frame.type!=='HELP1') return deliver();
    held=deliver;
    return true;
  };
  const result=ask(x,0,1).then(()=>true,()=>false);
  await ask(y,1,1);
  await turn();
  assert.equal(typeof held,'function');
  const now=performance.now();
  t.mock.method(performance,'now',()=>now+26001);
  held();
  assert.equal(await result,false);
  assert.ok(x.signal.aborted && y.signal.aborted);
  assert.equal(h.hosting(),null);
  assert.deepEqual(a.offers(),[]);
});

test('unsolicited offer cycles have a per-link burst and rolling-minute limit', t => {
  const {a,changes,incoming} = setup(t);
  const clock = t.mock.method(performance, 'now', () => 0);
  function cycle(n, keep = false) {
    const lease = n.toString(16).padStart(32, '0');
    const link = incoming[0];
    a.receive(link, {type:'HELPOFFER', mode:'carry', lease, sequence:n});
    if (!keep) a.receive(link, {type:'HELPSTOP', lease});
  }
  for (let n = 1; n <= 50; n++) cycle(n);
  assert.equal(changes[0], 6);
  clock.mock.mockImplementation(() => 5000);
  for (let n = 51; n <= 100; n++) cycle(n);
  assert.equal(changes[0], 12);
  clock.mock.mockImplementation(() => 59000);
  cycle(101);
  assert.equal(changes[0], 12);
  clock.mock.mockImplementation(() => 60000);
  cycle(102, true);
  const path = a.use(a.offers()[0]);
  a.receive(incoming[0], {type:'HELPSTOP', lease:(102).toString(16).padStart(32,'0')});
  assert.ok(path.signal.aborted);
});

test('a pause retires a route without resetting replay checks on the live chat', t => {
  const {h,a,b,outgoing,incoming,wires,connect} = setup(t);
  const [x,y] = connect();
  const first = wires[0].frame;
  a.interrupt(incoming[0]);
  assert.ok(x.signal.aborted && y.signal.aborted);
  assert.equal(h.hosting(), null);
  a.receive(incoming[0], first);
  assert.deepEqual(a.offers(), []);
  const newOffer = h.offer(outgoing,'meet');
  assert.notEqual(wires.at(-1).frame.lease, first.lease);
  assert.equal(a.offers().length, 1);
  h.interrupt(outgoing[1]);
  assert.deepEqual(a.offers(), []);
  assert.deepEqual(b.offers(), []);
  newOffer.stop();
});
