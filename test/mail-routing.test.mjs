import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newIdentity } from '../src/core.mjs';
import { loadKeys } from '../src/private.mjs';
import { createMailbox } from '../src/mailbox.mjs';

// The test explicitly connects a few neighbours. Successful on-demand dials
// are asynchronous and every cross-device copy goes through a recorded frame.
async function setup(t, names = ['Sam','Alice','Bob','Bridge','Other']) {
  const root = mkdtempSync(join(tmpdir(),'common-room-sparse-mail-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  let time = 1_800_000_000_000;
  const nodes = new Map(), wire = [], requests = [], queue = [];
  for (const name of names) {
    const identity = await newIdentity(), dir = join(root,name);
    mkdirSync(dir);
    nodes.set(identity.id,{id:identity.id,identity,dir,name,keys:loadKeys(dir,identity),online:true,connected:new Set()});
  }
  const peers = [...nodes.values()];
  const roster = peers.map(p=>({id:p.id,box:p.keys.box,proof:p.keys.proof}));
  function link(a,b) {
    if (!a.online || !b.online || a.connected.has(b.id)) return;
    a.connected.add(b.id); b.connected.add(a.id);
    a.box.sync(b.id); b.box.sync(a.id);
  }
  function cut(a) {
    a.online = false;
    for (const other of a.connected) nodes.get(other).connected.delete(a.id);
    a.connected.clear();
  }
  function flush() {
    let max = 2000;
    while (queue.length) {
      assert(--max>0, 'routing failed to settle');
      queue.shift()();
    }
  }
  function advance(dt,action='tick') {
    time += dt;
    for (const peer of peers) if (peer.online) peer.box[action]();
    flush();
  }
  for (const p of peers) {
    p.box = createMailbox({...p,roster,now:()=>time,
      request(id) {
        const other = nodes.get(id);
        requests.push([p.name,other.name]);
        queue.push(()=>link(p,other));
      },
      send(id,frame) {
        if (!p.connected.has(id)) return false;
        const other = nodes.get(id), copy = structuredClone(frame);
        wire.push({from:p.name,to:other.name,...copy});
        if (p.loseNextDeposit && copy.type==='MAIL') {
          p.loseNextDeposit=false;
          queue.push(()=>cut(other));
        } else queue.push(()=>other.box.receive(p.id,copy));
        return true;
      }
    });
    p.set = (approved=[],enabled=false) => p.box.configure({approved:approved.map(a=>a.id),limit:64,enabled});
    p.inbox = () => p.box.view().messages;
    p.held = () => p.box.view().mailbox.count;
  }
  return {peers,wire,requests,link,cut,flush,advance};
}

test('direct DM opens a temporary link without sending private frames into the public path',async t=>{
  const {peers:[sam,alice,bob,bridge],wire,requests,link,flush,advance} = await setup(t);
  link(sam,bridge); link(bridge,bob); link(bob,alice);
  flush();
  assert.deepEqual(wire,[], 'new LAN devices do not flood default policies');
  bob.set([],true); alice.set([bob]); flush();
  sam.box.post(alice.id,'A direct message');
  assert.deepEqual(requests,[['Sam','Alice']]);
  assert(!wire.some(f=>f.type==='MAIL'));
  flush();
  advance(1000);
  assert.equal(sam.inbox()[0].status,'delivered');
  assert.equal(alice.inbox()[0].via,sam.id);
  assert.equal(bob.held(),0);
  assert.equal(bridge.held(),0);
  assert.deepEqual(wire.filter(f=>f.type==='MAIL').map(f=>f.to),['Alice']);
  assert.equal(wire.some(f=>JSON.stringify(f).includes('A direct message')),false);
});

test('a late sender learns grants over sparse links, then a relay handles delivery and the return receipt',async t=>{
  const {peers:[sam,alice,bob,bridge,other],wire,requests,link,cut,flush,advance} = await setup(t);
  link(alice,bridge); link(bob,bridge); link(other,bridge);
  bob.set([],true); other.set([],true); alice.set([bob]); flush();
  cut(alice);
  link(sam,bridge); flush();
  assert(wire.some(f=>f.type==='MAIL_WANT' && f.from==='Sam' && f.owners.includes(alice.id)));
  sam.box.post(alice.id,'For Alice');
  flush();
  advance(749);
  assert.equal(bob.held(),0);
  advance(1);
  assert.equal(sam.inbox()[0].status,'stored');
  assert.equal(bob.held(),1);
  assert.equal(other.held(),0);
  assert(requests.some(([from,to])=>from==='Sam' && to==='Bob'));
  assert(requests.some(([from,to])=>from==='Bob' && to==='Alice'));
  cut(sam);
  alice.online=true;
  alice.box.resume(); flush();
  assert.equal(alice.inbox()[0].content,'For Alice');
  assert.equal(alice.inbox()[0].via,bob.id);
  assert.equal(bob.held(),0);
  assert(requests.some(([from,to])=>from==='Alice' && to==='Bob'));
  cut(alice);
  sam.online=true;
  advance(5001,'retry');
  assert.equal(sam.inbox()[0].status,'delivered');
  assert(requests.some(([from,to])=>from==='Bob' && to==='Sam'));
  assert(!wire.some(f=>['MAIL','MAIL_ACK','MAIL_STORED'].includes(f.type) &&
    [f.from,f.to].some(n=>n==='Bridge'||n==='Other')));
  cut(sam);
  const after = requests.length;
  advance(65000,'retry');
  assert.equal(requests.length,after, 'relay stops dialling once the sender confirms the receipt');
});

test('policy withdrawals cross a partition on rejoin and failed dials back off',async t=>{
  const {peers:[sam,alice,bob,bridge],wire,requests,link,cut,flush,advance} = await setup(t);
  link(sam,bridge); link(alice,bridge); link(bob,bridge);
  bob.set([],true); alice.set([bob]); flush();
  cut(sam); alice.set([]); flush(); cut(alice);
  sam.online=true; link(sam,bridge); flush();
  sam.box.post(alice.id,'No approved hosts');
  sam.box.post(alice.id,'One dial only');
  flush();
  advance(1000);
  assert.deepEqual(requests,[['Sam','Alice']]);
  advance(4000,'retry');
  assert.equal(requests.length,2);
  advance(5000,'retry');
  assert.equal(requests.length,2);
  advance(5000,'retry');
  assert.equal(requests.length,3);
  assert(!wire.some(f=>f.type==='MAIL'));
  assert(sam.inbox().every(m=>m.status==='queued'));
});

test('startup polls for approved hosts are paced and finite',async t=>{
  const {peers:[alice,...hosts],requests,flush,advance} = await setup(t,Array.from({length:11},(_,i)=>String(i)));
  alice.set(hosts);
  alice.box.resume(); flush();
  assert.equal(requests.length,4);
  advance(500);
  assert.equal(requests.length,4);
  advance(500);
  assert.equal(requests.length,8);
  advance(1000);
  assert.equal(requests.length,10);
  advance(60000,'retry');
  assert.equal(requests.length,10);
});

test('an unconfirmed deposit is retried with the same host after a dropped link',async t=>{
  const {peers:[sam,alice,bob,bridge],requests,link,cut,flush,advance} = await setup(t);
  link(sam,bridge); link(bob,bridge); link(alice,bridge);
  bob.set([],true); alice.set([bob]); flush();
  cut(alice);
  sam.loseNextDeposit = true;
  sam.box.post(alice.id,'Please retry');
  flush();
  advance(1000);
  assert.equal(sam.inbox()[0].status,'queued');
  assert.equal(bob.held(),0);
  bob.online=true;
  advance(5000,'retry');
  assert.equal(bob.held(),1);
  assert.equal(sam.inbox()[0].status,'stored');
  assert.equal(requests.filter(([from,to])=>from==='Sam' && to==='Bob').length,2);
});

test('a quota change learned over a bridge rechecks the old deposit and finds a willing replacement',async t=>{
  const {peers:[sam,alice,bob,bridge,other],requests,link,cut,flush,advance} = await setup(t);
  link(sam,bridge); link(alice,bridge); link(bob,bridge); link(other,bridge);
  bob.set([],true); other.set([],true);
  alice.box.configure({approved:[bob.id,other.id],limit:64,enabled:false,copies:1});
  flush(); cut(alice);
  sam.box.post(alice.id,'Stay available after the mailbox shrinks');
  flush(); advance(1000);
  assert.equal(bob.held(),1); assert.equal(other.held(),0);
  assert.equal(sam.inbox()[0].status,'stored');
  // Bob evicts the message while Sam is away. Sam reconnects to a different
  // peer, never receiving Bob's live refusal on the original connection.
  cut(sam);
  bob.box.configure({approved:[],limit:0,enabled:true});
  flush();
  assert.equal(bob.held(),0);
  sam.online=true; link(sam,bridge); flush();
  advance(5000,'retry');
  assert.equal(other.held(),1);
  assert.equal(bob.held(),0);
  assert.equal(sam.inbox()[0].copies,1);
  assert.equal(requests.filter(([from,to])=>from==='Sam' && to==='Bob').length,2);
  cut(sam); alice.online=true; alice.box.resume(); flush();
  assert.equal(alice.inbox()[0].via,other.id);
  assert.equal(other.held(),0);
});

test('a returning author checks existing holders while their receipt retries are backing off',async t=>{
  const {peers:[sam,alice,bob,bridge],requests,link,cut,flush,advance}=await setup(t);
  link(sam,bridge); link(alice,bridge); link(bob,bridge);
  bob.set([],true); alice.set([bob]); flush();
  cut(alice);
  sam.box.post(alice.id,'Keep me posted'); flush(); advance(1000);
  assert.equal(sam.inbox()[0].status,'stored');
  cut(sam);
  alice.online=true; alice.box.resume(); flush();
  assert.equal(alice.inbox().length,1);
  assert.equal(bob.held(),0);
  cut(alice);
  // The relay already tried twice and will wait ten seconds for its next attempt.
  advance(6000,'retry');
  requests.length=0;
  sam.online=true; sam.box.resume(); flush();
  assert.equal(sam.inbox()[0].status,'delivered');
  assert.equal(requests.filter(([a,b])=>a==='Sam'&&b==='Bob').length,1);
  assert.equal(bob.held(),0);
  assert.equal(alice.inbox().length,1);
});
