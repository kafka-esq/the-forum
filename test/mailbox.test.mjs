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
  let loss;
  function dropNext(from,to,type) {
    loss = {from:from.id,to:to.id,type};
  }
  function flush() {
    let limit = 2000;
    while (queue.length) {
      assert(--limit > 0, 'excessive mailbox traffic');
      const {from,to,frame} = queue.shift();
      if (loss && loss.from===from && loss.to===to && loss.type===frame.type) {
        loss = null;
        continue;
      }
      nodes.get(to).box.receive(from,frame);
    }
  }
  for (const n of nodes.values()) {
    n.restart = () => {
      n.box = createMailbox({...n,roster,now:()=>time,send(to,frame) {
        if (!n.connected.has(to)) return false;
        const copy = structuredClone({from:n.id,to,frame});
        queue.push(copy);
        wire.push(copy);
        return true;
      }});
    };
    n.restart();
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
  return {peers:[...nodes.values()],wire,advance:ms=>time+=ms,flush,dropNext};
}

test('a lost direct receipt is replayed on the live link without a second inbox row',async t=>{
  const {peers:[sam,alice],wire,advance,flush,dropNext} = await network(t);
  dropNext(alice,sam,'MAIL_ACK');
  sam.send(alice,'Direct');
  assert.equal(sam.view().messages[0].status,'queued');
  assert.equal(alice.view().messages.length,1);
  advance(5000); sam.box.retry(); flush();
  const receipts = wire.filter(w=>w.frame.type==='MAIL_ACK');
  assert.equal(receipts.length,2);
  assert.deepEqual(receipts[0].frame,receipts[1].frame);
  assert.equal(alice.view().messages.length,1);
  assert.equal(sam.view().messages[0].status,'delivered');
});

test('a lost storage confirmation retries the same connected relay without another copy',async t=>{
  const {peers:[sam,alice,bob],wire,advance,flush,dropNext} = await network(t);
  bob.configure(); alice.configure([bob]); alice.off();
  dropNext(bob,sam,'MAIL_STORED');
  sam.send(alice,'Store once');
  assert.equal(sam.view().messages[0].status,'queued');
  assert.equal(bob.view().mailbox.count,1);
  advance(5000); sam.box.retry(); flush();
  assert.equal(sam.view().messages[0].status,'stored');
  assert.equal(bob.view().mailbox.count,1);
  advance(5000); sam.box.retry(); flush();
  assert.equal(wire.filter(w=>w.frame.type==='MAIL').length,2);
});

test('a lost relay delivery receipt clears on retry while the sender stays offline',async t=>{
  const {peers:[sam,alice,bob],advance,flush,dropNext} = await network(t);
  bob.configure(); alice.configure([bob]); alice.off();
  sam.send(alice,'Relayed'); sam.off();
  dropNext(alice,bob,'MAIL_ACK');
  alice.on();
  assert.equal(bob.view().mailbox.count,1);
  assert.equal(alice.view().messages.length,1);
  advance(5000); bob.box.retry(); flush();
  assert.equal(bob.view().mailbox.count,0);
  assert.equal(alice.view().messages.length,1);
  alice.off(); sam.on();
  assert.equal(sam.view().messages[0].status,'delivered');
});

test('relay repeats a lost return receipt on the live link until the sender confirms',async t=>{
  const {peers:[sam,alice,bob],wire,advance,flush,dropNext} = await network(t);
  bob.configure(); alice.configure([bob]);
  sam.connected.delete(alice.id); alice.connected.delete(sam.id);
  dropNext(bob,sam,'MAIL_ACK');
  sam.send(alice,'Only the relay can reach both endpoints');
  assert.equal(bob.view().mailbox.count,0);
  assert.equal(sam.view().messages[0].status,'stored');
  advance(5000); bob.box.retry(); flush();
  assert.equal(sam.view().messages[0].status,'delivered');
  const end = wire.length;
  advance(5000); bob.box.retry(); flush();
  assert.equal(wire.length,end);
});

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

test('pausing an inbox is private and reversible for direct and relayed delivery',async t=>{
  const {peers:[sam,alice,bob],wire,flush,advance}=await network(t);
  bob.configure();alice.configure([bob]);
  const before=wire.length;
  assert.throws(()=>alice.box.pause(alice.id,true));
  assert.throws(()=>alice.box.pause(sam.id,'yes'));
  alice.box.pause(sam.id,true);
  assert.equal(wire.length,before);
  sam.send(alice,'still waiting');
  assert.equal(alice.view().messages.length,0);
  assert.deepEqual(alice.view().paused,[sam.id]);
  assert(!wire.some(w=>w.from===alice.id&&w.frame.type==='MAIL_ACK'));
  alice.off();sam.send(alice,'via mailbox');sam.off();alice.on();
  assert.equal(alice.view().messages.length,0);
  assert(bob.view().mailbox.count>0);
  bob.send(alice,'another person');
  assert.deepEqual(alice.view().messages.map(m=>m.content),['another person']);
  alice.box.pause(sam.id,false);
  alice.off();alice.on();sam.on();advance(100);flush();
  assert.equal(alice.view().messages.length,3);
  assert.equal(bob.view().mailbox.count,0);
  assert(!JSON.stringify(wire).includes('paused'));
});

test('resuming fetches waiting relay copies while the original sender stays offline',async t=>{
  const {peers:[sam,alice,bob],wire,flush,advance}=await network(t);
  bob.configure(); alice.configure([bob]); alice.box.pause(sam.id,true);
  alice.off(); sam.send(alice,'deliver me later'); sam.off(); alice.on();
  assert.equal(bob.view().mailbox.count,1);
  assert.equal(alice.view().messages.length,0);
  alice.box.pause(sam.id,false);
  flush();
  const requests=wire.filter(w=>w.frame.type==='MAIL_FETCH');
  assert.equal(requests.length,1);
  assert.deepEqual(requests[0].frame,{type:'MAIL_FETCH'});
  for(let i=0;i<10;i++)bob.box.receive(alice.id,requests[0].frame);
  const n=wire.length;
  advance(5000);
  bob.box.retry();flush();
  assert.equal(wire.slice(n).filter(w=>w.frame.type==='MAIL').length,1);
  assert.equal(alice.view().messages[0].content,'deliver me later');
  assert.equal(bob.view().mailbox.count,0);
  sam.on();
  assert.equal(sam.view().messages[0].status,'delivered');
});

test('conversation markers are local and monotonic even when another message arrives',async t=>{
  const {peers:[sam,alice,bob],wire}=await network(t);
  sam.send(alice,'a');sam.send(alice,'b');
  const [a,b]=alice.view().messages;
  const old=wire.length;
  assert.deepEqual(alice.view().seen,{});
  assert.throws(()=>alice.box.seen(bob.id,a.id));
  alice.box.seen(sam.id,a.id);
  assert.equal(alice.view().seen[sam.id],1);
  alice.box.seen(sam.id,b.id);
  alice.box.seen(sam.id,a.id);
  assert.equal(wire.length,old);
  assert.equal(alice.view().seen[sam.id],2);
  assert.deepEqual(sam.view().seen,{});
  const roster=[sam,alice,bob].map(n=>({id:n.id,proof:n.keys.proof,box:n.keys.box}));
  const restarted=createMailbox({...alice,roster,send:()=>false,now:()=>a.time});
  assert.equal(restarted.view().seen[sam.id],2);
});

test('a late signed receipt survives withdrawal and a sender restart without reauthorizing the relay',async t=>{
  const {peers:[sam,alice,bob],wire,advance,flush,dropNext}=await network(t);
  bob.configure(); alice.configure([bob]);
  // Only Bob has a working route to both endpoints. Alice gets the message,
  // then revokes hosting before Sam receives the cached delivery receipt.
  sam.connected.delete(alice.id); alice.connected.delete(sam.id);
  dropNext(bob,sam,'MAIL_ACK');
  sam.send(alice,'A delivery before the permission change');
  assert.equal(alice.view().messages.length,1);
  assert.equal(sam.view().messages[0].status,'stored');
  alice.configure([]); alice.off();
  assert.equal(sam.view().messages[0].copies,0);
  sam.restart();
  const before=wire.length;
  advance(5000); bob.box.retry(); flush();
  assert.equal(sam.view().messages[0].status,'delivered');
  assert(!wire.slice(before).some(w=>w.frame.type==='MAIL'));
  assert(wire.slice(before).some(w=>w.from===sam.id && w.to===bob.id && w.frame.type==='MAIL_ACK'));
  const after=wire.length;
  advance(5000); bob.box.retry(); flush();
  assert.equal(wire.length,after,'the former relay should stop retrying');
  sam.send(alice,'Stay queued');
  assert.equal(sam.view().messages[1].status,'queued');
  assert.equal(bob.view().mailbox.count,0);
});
