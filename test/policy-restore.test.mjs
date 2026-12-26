// Simulate the independent copies left behind when one mailbox goes back to a
// previous encrypted disk snapshot. Every policy and reconciliation is signed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newIdentity } from '../src/core.mjs';
import { archive,loadKeys } from '../src/private.mjs';
import { createMailbox } from '../src/mailbox.mjs';

async function group(t) {
  const dir=mkdtempSync(join(tmpdir(),'common-room-reconcile-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const nodes=new Map(),queue=[],wire=[];
  for (let i=0;i<4;i++) {
    const home=join(dir,String(i)),identity=await newIdentity();
    mkdirSync(home);
    const keys=loadKeys(home,identity);
    nodes.set(identity.id,{dir:home,id:identity.id,identity,keys,connected:new Set()});
  }
  const peers=[...nodes.values()];
  const roster=peers.map(({id,keys})=>({id,box:keys.box,proof:keys.proof}));

  function flush() {
    let left=128;
    while (queue.length) {
      assert(--left>0,'reconciliation must settle');
      const {from,to,frame}=queue.shift();
      nodes.get(to).box.receive(from,frame);
    }
  }
  function link(a,b) {
    a.connected.add(b.id);
    b.connected.add(a.id);
    a.box.sync(b.id);
    b.box.sync(a.id);
    flush();
  }
  function isolate(node) {
    for (const other of nodes.values()) other.connected.delete(node.id);
    node.connected.clear();
  }
  for (const p of peers) {
    const file=join(p.dir,'mail.enc');
    p.snapshot=()=>readFileSync(file);
    p.policy=(owner=p)=>archive(p.dir,p.keys,roster).read().policies[owner.id];
    p.view=()=>p.box.view().mailbox;
    p.set=(settings={})=>{
      p.box.configure({limit:64,enabled:false,approved:[],...settings});
      flush();
    };
    p.restore=snapshot=>{
      assert.equal(queue.length,0);
      isolate(p);
      if (snapshot) writeFileSync(file,snapshot);
      p.box=createMailbox({...p,roster,send(to,frame) {
        if (!p.connected.has(to)) return false;
        const copy=structuredClone({from:p.id,to,frame});
        queue.push(copy); wire.push(copy);
        return true;
      }});
    };
    p.restore();
  }
  return {peers,wire,link,isolate,flush};
}

test('a restored host learns its signed withdrawal, discards stale deposits and can opt in again',async t=>{
  const {peers:[a,b,c,d],link,isolate,wire,flush}=await group(t);
  link(a,b);link(a,c);link(a,d);
  a.set({enabled:true,approved:[b.id]});
  c.set({approved:[a.id]});
  isolate(c);
  d.box.post(c.id,'Pending private mail');
  flush();
  assert.equal(a.view().count,1);
  a.box.pause(d.id,true);
  const snapshot=a.snapshot();
  const stale=a.policy();
  a.set({copies:1,limit:1});
  const withdrawal=a.policy();
  assert.equal(withdrawal.version,3);
  assert.deepEqual(b.policy(a),withdrawal);
  a.restore(snapshot);
  assert.equal(a.view().count,1);
  wire.length=0;
  link(a,b);
  assert(wire.some(({from,frame})=>from===a.id && frame.type==='MAIL_WANT' && frame.owners.includes(a.id)));
  assert.equal(a.view().version,3,'reuse the exact newer policy without another revision');
  assert.equal(a.view().reconciled,true);
  assert.equal(a.view().enabled,false);
  assert.deepEqual(a.view().approved,[]);
  assert.equal(a.view().limit,64,'local quota stays with the restored device');
  assert.equal(a.view().count,0);
  assert.equal(a.view().copies,1);
  assert.deepEqual(a.policy(),withdrawal);
  assert.deepEqual(a.box.view().paused,[d.id]);
  assert(!wire.some(({from,frame})=>from===a.id && frame.policy?.owner===a.id));
  a.box.receive(b.id,{type:'MAIL_POLICY',policy:stale});
  assert.deepEqual(a.policy(),withdrawal);
  a.restore();
  assert.equal(a.view().reconciled,true);
  link(a,b);
  assert.throws(()=>a.set({version:2,enabled:true}),/permissions changed/);
  assert.deepEqual(a.policy(),withdrawal);
  a.set({version:3,enabled:true,approved:[b.id]});
  assert.equal(a.view().version,4);
  assert.equal(a.view().reconciled,false);
  assert.deepEqual(b.policy(a),a.policy());
  assert.deepEqual(a.view().approved,[b.id]);
});

test('a broader signed policy cannot enable hosting or add approvals after a restore',async t=>{
  const {peers:[a,b,c,d],wire,link}=await group(t);
  link(a,b); link(b,c);
  a.set({approved:[b.id,c.id],copies:2});
  const old=a.snapshot();
  a.set({enabled:true,approved:[c.id,d.id],copies:5});
  a.restore(old);
  wire.length=0;
  link(a,b);
  const settled=a.policy();
  assert.equal(settled.version,4);
  assert.equal(settled.enabled,false);
  assert.equal(settled.copies,2);
  assert.deepEqual(settled.approved,[c.id]);
  assert.deepEqual(b.policy(a),settled);
  assert.deepEqual(c.policy(a),settled);
  assert.equal(wire.filter(({from,frame})=>from===a.id && frame.policy?.owner===a.id).length,1);
  wire.length=0;
  for(let i=0;i<8;i++) {
    link(a,b); link(b,c);
  }
  assert(wire.length>0 && wire.every(({frame})=>frame.type==='MAIL_HAVE'),'matching settings need no extra requests or grants');
  assert(wire.every(({frame})=>frame.versions.every(pair=>pair.length===2)),'legacy inventory pairs stay intact');
  assert.deepEqual(a.policy(),settled);
});

test('conflicting signed revisions of the same number converge after an offline edit',async t=>{
  const {peers:[a,b,c],wire,link}=await group(t);
  link(a,b);
  const old=a.snapshot();
  a.set({approved:[b.id],enabled:true});
  const issued=a.policy();
  a.restore(old);
  a.set({approved:[c.id],enabled:true});
  assert.equal(a.view().version,issued.version);
  wire.length=0;
  link(a,b);
  assert(wire.some(({frame})=>frame.type==='MAIL_HAVE' && frame.ownerSignature===issued.signature));
  assert.equal(a.view().version,3);
  assert.equal(a.view().enabled,true);
  assert.deepEqual(a.view().approved,[]);
  assert.deepEqual(b.policy(a),a.policy());
  wire.length=0;
  link(a,b);
  assert(wire.every(({frame})=>frame.type==='MAIL_HAVE'));
});

test('an already connected owner can learn a later withdrawal through a bridge',async t=>{
  const {peers:[a,b,c],link,wire}=await group(t);
  link(a,b);
  a.set({approved:[b.id,c.id]});
  const snapshot=a.snapshot();
  a.set();
  a.restore(snapshot);
  link(a,c);
  assert.equal(a.view().version,2);
  wire.length=0;
  link(c,b);
  assert.equal(a.view().version,3);
  assert.deepEqual(a.view().approved,[]);
  assert(wire.some(({from,to,frame})=>from===c.id && to===a.id && frame.policy?.version===3));
  assert.deepEqual(a.policy(),b.policy(a));
});

test('unsigned announcements and invalid policy signatures never change local grants',async t=>{
  const {peers:[a,b],link,wire}=await group(t);
  link(a,b);
  a.set({approved:[b.id]});
  const prior=a.snapshot();
  wire.length=0;
  a.box.receive(b.id,{type:'MAIL_HAVE',versions:[[a.id,9]]});
  assert.equal(wire[0].frame.type,'MAIL_WANT');
  assert.deepEqual(a.snapshot(),prior);
  const forged={...a.policy(),version:9,enabled:true};
  assert.throws(()=>a.box.receive(b.id,{type:'MAIL_POLICY',policy:forged}),/signature/);
  delete forged.signature;
  assert.throws(()=>a.box.receive(b.id,{type:'MAIL_POLICY',policy:forged}),/fields/);
  assert.deepEqual(a.snapshot(),prior);
  assert.equal(a.view().reconciled,false);
  assert.equal(a.view().enabled,false);
});
