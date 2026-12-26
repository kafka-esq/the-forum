import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newIdentity } from '../src/core.mjs';
import { loadKeys, WEEK } from '../src/private.mjs';
import { createMailbox } from '../src/mailbox.mjs';

// Exercise the real mailbox and encrypted disk snapshots with an adjustable
// clock. The queue stands in for the authenticated transport.
async function network(t, count = 3) {
  const root = mkdtempSync(join(tmpdir(),'mailbox-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  let time = 1_800_000_000_000;
  const queue = [], wire = [], nodes = new Map();
  for (let i=0; i<count; i++) {
    const dir = join(root,String(i));
    mkdirSync(dir);
    const identity = await newIdentity();
    const keys = loadKeys(dir,identity), id = identity.id;
    nodes.set(id,{dir,identity,keys,id,connected:new Set()});
  }
  const roster = [...nodes.values()].map(n=>({id:n.id,box:n.keys.box,proof:n.keys.proof}));
  function flush() {
    let limit = 2000;
    while (queue.length) {
      assert(--limit > 0, 'excessive mailbox traffic');
      const {from,to,frame} = queue.shift();
      nodes.get(to).box.receive(from,frame);
    }
  }
  for (const n of nodes.values()) {
    n.box = createMailbox({...n,roster,now:()=>time,send(to,frame) {
      if (!n.connected.has(to)) return false;
      const copy = structuredClone({from:n.id,to,frame});
      queue.push(copy);
      wire.push(copy);
      return true;
    }});
    n.configure = (approved=[],options={}) => {
      n.box.configure({enabled:true,limit:64,approved:approved.map(p=>p.id),...options});
      flush();
    };
    n.off = () => {
      n.active = false;
      for (const id of n.connected) nodes.get(id).connected.delete(n.id);
      n.connected.clear();
    };
    n.on = () => {
      for (const p of nodes.values()) if (n!==p && p.active) {
        p.connected.add(n.id); n.connected.add(p.id);
        p.box.sync(n.id); n.box.sync(p.id);
      }
      n.active = true;
      flush();
    };
    n.view = () => n.box.view();
    n.send = (to,content) => { n.box.post(to.id,content); flush(); };
    n.on();
  }
  return {peers:[...nodes.values()],wire,advance:ms=>time+=ms,flush};
}

test('only the endpoints get text, expiration drops all pending copies, old envelopes stay expired',async t=>{
  const {peers:[sam,alice,bob],wire,advance} = await network(t);
  bob.configure(); alice.configure([bob]); alice.off();
  const message = 'Original private Unicode text 🐦';
  sam.send(alice,message);
  assert.equal(bob.view().mailbox.count,1);
  assert.equal(sam.view().messages[0].status,'stored');
  assert(!JSON.stringify(wire).includes(message));
  const mail = wire.find(w=>w.frame.type==='MAIL').frame;
  bob.box.receive(sam.id,mail);
  assert.equal(bob.view().mailbox.count,1);
  advance(WEEK-1);
  assert(bob.view().mailbox.used>0);
  advance(1);
  assert.equal(bob.view().mailbox.used,0);
  assert.equal(sam.view().messages[0].status,'expired');
  assert.equal(sam.view().messages[0].content,message);
  bob.box.receive(sam.id,mail);
  alice.on();
  alice.box.receive(bob.id,mail);
  assert.deepEqual(alice.view().messages,[]);
  assert.equal(bob.view().mailbox.count,0);
});

test('recipient controls copy target beyond three, host quotas and withdrawal are respected',async t=>{
  const {peers:[sam,alice,...hosts]} = await network(t,7);
  for (const h of hosts) h.configure();
  hosts[0].configure([],{limit:0});
  alice.configure(hosts,{copies:4});
  alice.off();
  sam.send(alice,'Use four available hosts.');
  assert.deepEqual(hosts.map(h=>h.view().mailbox.count),[0,1,1,1,1]);
  assert.equal(sam.view().messages[0].copies,4);
  hosts[2].configure([],{enabled:false});
  assert.equal(hosts[2].view().mailbox.used,0);
  assert.equal(sam.view().messages[0].copies,3);
  hosts[0].configure([],{limit:64});
  assert.equal(sam.view().messages[0].copies,4);
  alice.on();
  assert.equal(alice.view().messages.length,1);
  assert.equal(sam.view().messages[0].status,'delivered');
  assert(hosts.every(h=>h.view().mailbox.count===0));
});

test('no permission means local queue, only the recipient can sign delivery',async t=>{
  const {peers:[sam,alice,bob],wire} = await network(t);
  bob.configure(); alice.off();
  sam.send(alice,'For Alice');
  assert.equal(sam.view().messages[0].status,'queued');
  assert(!wire.some(w=>w.frame.type==='MAIL'));
  assert.equal(bob.view().mailbox.count,0);
  assert.throws(()=>sam.send(sam,'Cannot message self'));
  assert.throws(()=>sam.send(alice,'    '));
  assert.throws(()=>sam.send(alice,'1'.repeat(2001)));
  assert.throws(()=>sam.configure([sam]));
  assert.throws(()=>sam.configure([alice,alice]));
  assert.throws(()=>sam.configure([alice],{copies:0}));
  assert.throws(()=>sam.configure([],{limit:-1}));
  alice.on();
  const receipt = wire.find(w=>w.frame.type==='MAIL_ACK').frame.receipt;
  assert.throws(()=>sam.box.receive(bob.id,{type:'MAIL_ACK',receipt:{...receipt,to:bob.id}}));
  assert.equal(alice.view().messages[0].via,sam.id);
  assert.equal(sam.view().messages[0].status,'delivered');
  assert.equal(bob.view().mailbox.count,0);
});

test('a newer grant revokes a mailbox and a stale copy cannot restore it',async t=>{
  const {peers:[sam,alice,bob],wire} = await network(t);
  bob.configure();
  alice.configure([bob]);
  const grant = wire.find(w=>w.from===alice.id && w.frame.policy?.approved.includes(bob.id)).frame;
  alice.configure([]);
  sam.box.receive(bob.id,grant);
  alice.off();
  sam.send(alice,'Stay local.');
  assert.equal(sam.view().messages[0].status,'queued');
  assert.equal(bob.view().mailbox.count,0);
});

test('a full mailbox refuses additional deposits without losing the existing one, then retries',async t=>{
  const {peers:[sam,alice,bob],flush} = await network(t);
  bob.configure([],{limit:1});
  alice.configure([bob]);
  alice.off();
  sam.send(alice,'x'.repeat(250));
  sam.send(alice,'y'.repeat(250));
  assert.deepEqual(sam.view().messages.map(m=>m.status),['stored','queued']);
  assert(bob.view().mailbox.used<=1024);
  sam.box.retry(); flush();
  assert.equal(bob.view().mailbox.count,1);
  bob.configure([],{limit:3});
  assert.equal(bob.view().mailbox.count,2);
  alice.on();
  assert.equal(bob.view().mailbox.used,0);
  assert.equal(alice.view().messages.length,2);
});
