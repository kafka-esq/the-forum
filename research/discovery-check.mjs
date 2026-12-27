// Disposable callers and real offer views. No sockets or saved contacts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import nacl from 'tweetnacl';
import {helperLinks, offerLookup} from './helper-links.mjs';

const id = n => Buffer.alloc(32, n).toString('base64url');
const ref = fields => createHash('sha512').update(JSON.stringify(fields)).digest().readUInt32BE();
test('a route number uses the shared temporary offer without either volunteer’s identity', t => {
  const left = helperLinks({digest:nacl.hash}), right = helperLinks({digest:nacl.hash});
  t.after(() => {left.close();right.close();});
  const lease = '01'.repeat(16), second = '02'.repeat(16);
  const expected = String(ref(['forum.two-offer.v1',lease]) % 1000000).padStart(6,'0');
  assert.equal(left.routeNumber(lease), expected);
  assert.equal(right.routeNumber(lease), expected);
  assert.notEqual(left.routeNumber(second), expected);
  for (const bad of ['', null, [], 'x'.repeat(32), lease.slice(1), lease+'f', [lease]]) {
    assert.throws(() => left.routeNumber(bad));
  }
  // Deliberately repeat a display number. No link or offer is created.
  const repeated = helperLinks({digest:() => new Uint8Array(64)});
  assert.equal(repeated.routeNumber(lease), '000000');
  assert.equal(repeated.routeNumber(second), '000000');
  assert.deepEqual(repeated.offers(), []);
  repeated.close();
});

test('opposite arrivals keep the original two-helper choices in a common order', t => {
  const client = helperLinks({digest:nacl.hash});
  t.after(() => client.close());
  const common = ['001234','924018','230001'];
  const make = (name,numbers) => Object.freeze(numbers.map((number,i) =>
    Object.freeze({number, name:name+i})));
  const a = make('left', [...common,'000000']);
  const b = make('right', ['999999',...common.slice().reverse()]);
  const score = n => ref(['forum.two-choice.v1', ...[id(1), id(2)].sort(), n]);
  const order = common.slice().sort((x,y) => score(y)-score(x) || (x<y?-1:x>y?1:0));
  for (const [who,other,rows] of [[1,2,a],[2,1,b]]) {
    const shown = client.routeOrder(id(who),id(other),rows);
    assert.deepEqual(shown.map(r => r.number).filter(n => common.includes(n)),order);
    assert.equal(shown.length,rows.length);
    for (const row of rows) assert.ok(shown.includes(row));
  }
  const ties = helperLinks({digest:() => new Uint8Array(64)});
  t.after(() => ties.close());
  const repeated = make('local',['001234','000000','001234']);
  const shown = ties.routeOrder(id(1),id(2),repeated);
  assert.deepEqual(shown,[repeated[1],repeated[0],repeated[2]]);
  assert.equal(shown[1],repeated[0]);
  assert.equal(shown[2],repeated[2]);
  assert.deepEqual(client.offers(),[]);
});

function caller(t, who, digest = nacl.hash) {
  const local = id(who), sent = [], links = new Map();
  const client = helperLinks({digest});
  t.after(() => client.close());
  function offer(n, kind = 'carry', serial = 1) {
    const peer = id(n);
    if (!links.has(n)) {
      const link = {local, peer, authenticated:true, private:true, matching:true, timed:true,
        signal:new AbortController().signal, send:frame => (sent.push({peer,frame}), true)};
      links.set(n, link);
      client.attach(link);
    }
    const matching = kind === 'window', mode = matching ? 'carry' : kind;
    const lease = (100*n+serial).toString(16).padStart(32,'0');
    const frame = {type:matching?'HELPWINDOW':'HELPOFFER', mode, sequence:serial+who,
      period:Math.floor(Date.now()/300000), lease};
    const link = links.get(n);
    client.receive(link, frame);
    const view = client.offers().find(v => v.link === link);
    assert.ok(view && Object.isFrozen(view));
    if (digest === nacl.hash) {
      const expected = ref(['forum.offer.v1', peer, lease, mode, matching]) % 1000000;
      assert.equal(view.number, String(expected).padStart(6,'0'));
    }
    return {view, end:() => client.receive(link,{type:'HELPSTOP',lease})};
  }
  return {client, offer, sent, list:n => client.offers(id(n))};
}

test('opposite arrival, mixed modes and unequal lists keep the common choices in order without probing', t => {
  const a = caller(t,1), b = caller(t,2);
  const kinds = ['meet','carry','window','window'];
  a.offer(7);
  for (const n of [3,4,5,6]) a.offer(n,kinds[n-3]);
  for (const n of [6,5,4,3]) b.offer(n,kinds[n-3]);
  b.offer(8,'window');
  const common = (list, extra) => list.filter(v => v.link.peer !== id(extra)).map(v => [v.link.peer,v.number]);
  assert.deepEqual(common(a.list(2),7), common(b.list(1),8));
  const score = n => ref(['forum.choice.v1',id(1),id(2),id(n),(100*n+1).toString(16).padStart(32,'0'),
    n===3?'meet':'carry', n>=5]);
  assert.deepEqual(common(a.list(2),7).map(([peer]) => peer), [3,4,5,6].sort((x,y)=>score(y)-score(x)).map(id));
  assert.equal(a.sent.length+b.sent.length, 0);
  assert.ok(a.list(2).every(view => !Object.hasOwn(view,'lease')));
});

test('a repeated number and equal scores grant no authority to a stale or copied choice', t => {
  const a = caller(t,1,() => new Uint8Array(64));
  const {view:old,end} = a.offer(4);
  const {view:other} = a.offer(3);
  assert.deepEqual(a.list(2), [other,old]);
  assert.equal(other.number,'000000');
  assert.equal(old.number,other.number);
  end();
  const {view:fresh} = a.offer(4,'carry',2);
  assert.notEqual(old,fresh);
  for (const value of [old,{...fresh},other.number]) assert.throws(()=>a.client.use(value));
  assert.equal(a.sent.length,0);
  const path = a.client.use(fresh);
  assert.match(path.origin,/192\.invalid$/);
  assert.deepEqual(a.list(2),[other]);
  path.stop();
  assert.deepEqual(a.sent.map(x=>[x.peer,x.frame.type]),[[id(4),'HELPSTOP']]);
});

test('a new offer cannot replace a captured choice or change the order of unaffected rows', t => {
  const a = caller(t,1);
  const {view,end} = a.offer(4,'window');
  a.offer(3);
  a.offer(5,'meet');
  const before = a.list(2);
  end();
  const {view:fresh} = a.offer(4,'window',2);
  assert.notEqual(fresh.number,view.number);
  assert.deepEqual(before.filter(v=>v!==view),a.list(2).filter(v=>v!==fresh));
  assert.ok(before.includes(view) && !before.includes(fresh));
  assert.throws(()=>a.client.use(view));
  assert.equal(a.sent.length,0);
});

test('local lookup keeps zeroes and accepts only an entire six digit number', () => {
  const shown = Object.freeze([{number:'000012'}, {number:'123456'}].map(Object.freeze));
  const live = new Set(shown);
  for (const text of ['000012','000 012',' 000 012 ']) {
    assert.deepEqual(offerLookup(text,shown,live), {state:'one',visible:[true,false]});
  }
  for (const text of ['0','123','000 01','12x456','012 3456','000012extra','0 00012',
    '000-012','000\n012','000.12',12,undefined,null]) {
    const result = offerLookup(text,shown,live);
    assert.ok(['invalid','partial'].includes(result.state));
    assert.deepEqual(result.visible,[false,false]);
  }
  assert.deepEqual(offerLookup('654321',shown,live),{state:'missing',visible:[false,false]});
  assert.deepEqual(offerLookup('',shown,live),{state:'all',visible:[true,true]});
});

test('collisions, withdrawal and replacement never transfer a choice or contact a volunteer', t => {
  const a = caller(t,1,() => new Uint8Array(64));
  const first = a.offer(3), second = a.offer(4);
  const shown = Object.freeze(a.list(2));
  const find = () => offerLookup('000 000',shown,new Set(a.list(2)));
  assert.deepEqual(find(),{state:'multiple',visible:[true,true]});
  first.end();
  assert.equal(find().state,'multiple');
  const replacement = a.offer(3,'carry',2);
  assert.notEqual(replacement.view, first.view);
  assert.equal(find().state,'multiple');
  second.end();
  assert.equal(find().state,'ended');
  assert.deepEqual(a.list(2),[replacement.view]);
  assert.throws(() => a.client.use(first.view));
  assert.deepEqual(a.sent,[]);
});

test('a one-helper offer and a two-helper route can have the same displayed number', t => {
  const a = caller(t,1,() => new Uint8Array(64));
  const single = a.offer(3);
  const route = Object.freeze({number:a.client.routeNumber('45'.repeat(16))});
  const shown = Object.freeze([single.view,route]);
  const live = new Set(shown);
  const find = () => offerLookup('000 000',shown,live);
  assert.deepEqual(find(),{state:'multiple',visible:[true,true]});
  single.end();
  live.delete(single.view);
  assert.deepEqual(find(),{state:'multiple',visible:[true,true]});
  // A new announcement cannot stand in for either object on the open screen.
  live.add(a.offer(3,'window',2).view);
  live.delete(route);
  assert.deepEqual(find(),{state:'ended',visible:[true,true]});
  assert.throws(() => a.client.use(single.view));
  assert.deepEqual(a.sent,[]);
});
