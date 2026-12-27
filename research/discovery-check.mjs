// Disposable callers and real offer views. No sockets or saved contacts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import nacl from 'tweetnacl';
import {helperLinks} from './helper-links.mjs';

const id = n => Buffer.alloc(32, n).toString('base64url');
const ref = fields => createHash('sha512').update(JSON.stringify(fields)).digest().readUInt32BE();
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
