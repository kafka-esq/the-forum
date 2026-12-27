// Real paired adapters, live encrypted exchanges and disposable cards on
// in-memory ordered channels. No machines or users outside this process.
import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {setImmediate as turn,setTimeout as pause} from 'node:timers/promises';
import nacl from 'tweetnacl';
import {newIdentity,relayEncode,signPost,verifyPost} from '../src/core.mjs';
import {pairedCaller,pairedHelper} from './paired-helpers.mjs';
import {pathChoice} from './path-choice.mjs';

const id=n=>Buffer.alloc(32,n).toString('base64url');
const room=id(99);
async function until(check) {
  for (let i=0;i<1500;i++) {
    if (check()) return;
    await pause(2);
  }
  assert.fail('Expected state never arrived');
}
async function person() {
  const keys=nacl.box.keyPair(), identity=await newIdentity();
  return {identity,card:{id:identity.id,box:relayEncode(keys.publicKey)},secret:keys.secretKey};
}
function route(people,index) {
  const wires=[], parents=[], peers=[], edges=[[],[],[],[]];
  const names=[people[0].card.id,id(10+index),id(20+index),people[1].card.id];
  const pending=[];
  let drop=()=>false;
  for (const [a,b] of [[0,1],[1,2],[2,3]]) {
    const {signal}=new AbortController();
    parents.push(signal);
    for (const [i,j] of [[a,b],[b,a]]) {
      edges[i][j]=Object.freeze({signal,local:names[i],peer:names[j],
        authenticated:true,direct:true,private:true,send(packet) {
          const frame=structuredClone(packet);
          wires.push({i,j,type:frame.type});
          const deliver=()=>queueMicrotask(()=>peers[j].receive(edges[j][i],frame));
          if (drop(i,j,frame.type)) pending.push(deliver);
          else deliver();
          return true;
        }});
    }
  }
  const a=peers[0]=pairedCaller(edges[0][1]);
  const left=peers[1]=pairedHelper({role:'match',contacts:[edges[1][0]],bridge:edges[1][2]});
  const right=peers[2]=pairedHelper({role:'pass',contacts:[edges[2][3]],bridge:edges[2][1]});
  const b=peers[3]=pairedCaller(edges[3][2]);
  return {a,b,names,left,right,wires,parents,pending,
    async open() {
      left.offer();
      await turn();
      right.approve(right.review());
      await turn();
    },
    hold:fn=>{drop=fn;},
    release() { drop=()=>false; for (const deliver of pending.splice(0)) deliver(); },
    closed:()=>[left,right].every(h=>h.info().phase==='closed' && !h.info().waiting),
    close:()=>peers.forEach(peer=>peer.stop())};
}
async function setup(t,count=3) {
  const people=await Promise.all([person(),person()]);
  // The lower public ID nominates. The two clients can still review their
  // lists in any order.
  people.sort((a,b)=>a.card.id<b.card.id?-1:1);
  const paths=Array.from({length:count},(_,i)=>route(people,i));
  const abort=[new AbortController(),new AbortController()], received=[[],[]], links=[];
  await Promise.all(paths.map(r=>r.open()));
  function client(i,order,custom={}) {
    const link=pathChoice({me:people[i].card,peer:people[1-i].card,secret:people[i].secret,
      signal:abort[i].signal,room,nacl,callers:order.map(n=>i?paths[n].b:paths[n].a),
      async onFrame(frame) {
        if (frame.type==='EVENT') {
          const event=await verifyPost(frame.event);
          assert.equal(event.author,people[1-i].card.id);
          assert.equal(event.room,room);
        }
        received[i].push(frame);
      },...custom});
    links.push(link);
    return link;
  }
  async function clean() {
    for (const link of links) link.close();
    for (const r of paths) r.close();
    await turn();
    for (const r of paths) {
      assert.ok(r.closed());
      for (const s of r.parents) {
        assert.equal(s.aborted,false);
        assert.equal(getEventListeners(s,'abort').length,0);
      }
    }
    for (const c of abort) assert.equal(getEventListeners(c.signal,'abort').length,0);
  }
  t?.after(clean);
  return {people,paths,abort,received,client,clean};
}

const begin=link=>link.start(link.review()).then(()=>true,()=>false);
function winner(f,a,b) {
  const x=a.info(),y=b.info();
  assert.ok(x.binding && x.binding===y.binding);
  const i=f.paths.findIndex(r=>r.names[1]===x.via);
  assert.ok(i>=0 && f.paths[i].names[2]===y.via);
  return i;
}

test('review binds one peer and one to three distinct live offers, no probes before consent',async t=>{
  const f=await setup(t,4);
  for (const ids of [[],[0,0],[0,1,2,3]]) assert.throws(()=>f.client(0,ids));
  const a=f.client(0,[1,0]);
  const review=a.review();
  assert.ok(Object.isFrozen(review) && Object.isFrozen(review.helpers));
  assert.equal(review.target,f.people[1].card.id);
  assert.deepEqual(review.helpers,[f.paths[1].names[1],f.paths[0].names[1]]);
  await assert.rejects(a.start({...review}));
  f.paths[1].right.stop();
  await turn();
  await assert.rejects(a.start(review));
  assert.ok(!f.paths.some(p=>p.wires.some(w=>w.type==='TWOSEEK')));
  assert.ok(f.paths[0].a.review());
});

test('private sync stays in the pinned chat and board, and loss notifies the client once',async t=>{
  const f=await setup(t,1),board=id(101),ended=[];
  const a=f.client(0,[0],{board,onStatus:s=>ended.push(s)}),b=f.client(1,[0],{board});
  assert.deepEqual(await Promise.all([begin(a),begin(b)]),[true,true]);
  const ready={type:'READY',binding:a.info().binding};
  const have={type:'HAVE',room:board,ids:[id(44)],page:1};
  assert.ok(!a.send(have) && !a.send({...ready,groups:1}));
  assert.ok(a.send(ready) && b.send(ready));
  await until(()=>a.info().approved && b.info().approved);
  for (const type of ['GROUP','HELP1','TWOFIND','END','RESYNC','READY'])
    assert.equal(a.send({...have,type}),false);
  assert.equal(a.send({...have,room:id(102)}),false);
  assert.equal(a.send({type:'EVENT',room:board,event:{room}}),false);
  assert.ok(a.send(have) && a.send({type:'WANT',room,ids:[id(12)]}) &&
    a.send({type:'NEXT',room:board,page:1}));
  await until(()=>f.received[1].length===4);
  assert.deepEqual(f.received[1][1],have);
  f.paths[0].left.stop();
  await until(()=>ended.length>0);
  a.close();
  assert.deepEqual(ended,['failed']);
  assert.equal(a.info().remote.id,f.people[1].card.id);
});

test('a single shared route carries one signed post only after both approvals',async t=>{
  const f=await setup(t);
  const a=f.client(0,[0,1]), b=f.client(1,[2,1]);
  assert.deepEqual(await Promise.all([begin(a),begin(b)]),[true,true]);
  const index=winner(f,a,b);
  assert.equal(index,1);
  await until(()=>f.paths[0].closed() && f.paths[2].closed());
  for (const n of [0,2]) {
    const wires=f.paths[n].wires;
    assert.equal(wires.filter(w=>w.type==='TWOSEEK' && (w.i===0||w.i===3)).length,1);
    assert.ok(!wires.some(w=>w.type==='TWO1'));
  }
  const binding=a.info().binding, ready={type:'READY',binding};
  const event=await signPost(f.people[0].identity,room,'Meet by the south entrance');
  const packet={type:'EVENT',room,event};
  assert.equal(a.send(packet),false);
  assert.equal(a.send({type:'READY',binding:'stale'}),false);
  assert.equal(a.send(ready),true);
  assert.equal(a.send(ready),false);
  await until(()=>f.received[1].length===1);
  assert.ok(!a.send(packet) && !b.send(packet));
  assert.ok(b.send(ready));
  await until(()=>a.info().approved && b.info().approved);
  assert.ok(!a.send({...packet,room:id(100)}) && !a.send({type:'PICK',binding}));
  assert.ok(a.send(packet));
  await until(()=>f.received[1].length===2);
  assert.deepEqual(f.received.map(list=>list.map(frame=>frame.type)),[['READY'],['READY','EVENT']]);
  assert.equal(f.received[1][1].event.id,event.id);
  f.paths[index].left.stop();
  await until(()=>a.info().status==='failed' && b.info().status==='failed');
  assert.equal(a.send(packet),false);
  assert.equal(a.info().binding,null);
});

test('one silent path can fail before selection, delayed packets cannot switch the winner',async t=>{
  const f=await setup(t,2);
  const first=f.paths[0];
  first.hold((i,j,type)=>i===2 && j===1 && type==='TWO1');
  const a=f.client(0,[0,1]), b=f.client(1,[0,1]);
  const delayed=f.paths[1];
  delayed.hold((i,j,type)=>type==='TWOPICK');
  const starts=[begin(a),begin(b)];
  await until(()=>first.pending.length && delayed.pending.length);
  delayed.release();
  assert.deepEqual(await Promise.all(starts),[true,true]);
  assert.equal(winner(f,a,b),1);
  await until(first.closed);
  first.release();
  await turn();
  assert.equal(winner(f,a,b),1);
  assert.deepEqual(f.received,[[],[]]);
});

for (const sender of [0,3]) test('lost '+(sender?'acceptance':'nomination')+' ends the attempt without switching',async t=>{
  const clock=t.mock.method(Date,'now',()=>1200000);
  const f=await setup(t,2);
  const a=f.client(0,[0,1]),b=f.client(1,[1,0]);
  for (const r of f.paths) r.hold((i,j,type)=>type==='TWO1' && i===sender &&
    (sender===0?a:b).info().status==='confirming');
  const starts=[begin(a),begin(b)];
  await until(()=>f.paths.some(p=>p.pending.length));
  clock.mock.mockImplementation(()=>1220001);
  assert.equal(a.info().binding,null);
  assert.equal(b.info().binding,null);
  for (const r of f.paths) r.release();
  assert.deepEqual(await Promise.all(starts),[false,false]);
  assert.deepEqual(f.received,[[],[]]);
  await until(()=>f.paths.every(p=>p.closed()));
});

test('aborting one search clears its listeners and a concurrent attempt cannot reuse the pair',async t=>{
  const f=await setup(t,2);
  const a=f.client(0,[0]), another=f.client(0,[1]);
  const pending=begin(a);
  const stale=another.review();
  await assert.rejects(another.start(stale));
  assert.ok(!f.paths[1].wires.some(w=>w.type==='TWOSEEK'));
  f.abort[0].abort();
  assert.equal(await pending,false);
  // The conversation signal was cancelled, invalidating its open reviews
  // as well as the running search. Reopening needs a fresh decision.
  assert.equal(getEventListeners(f.abort[0].signal,'abort').length,0);
  assert.equal(another.review(),undefined);
  await assert.rejects(another.start(stale));
  assert.ok(f.paths[1].a.review());
  assert.ok(!f.paths[1].wires.some(w=>w.type==='TWOSEEK'));
  f.abort[0]=new AbortController();
  const fresh=f.client(0,[1]), b=f.client(1,[1]);
  await assert.rejects(fresh.start(stale));
  assert.deepEqual(await Promise.all([begin(fresh),begin(b)]),[true,true]);
  assert.equal(winner(f,fresh,b),1);
});

test('all 49 pairs of nonempty subsets of three paths, opposite preferences, no split choices',async t=>{
  const clock=t.mock.method(Date,'now',()=>1200000);
  const rows=mask=>[0,1,2].filter(n=>mask & (1<<n));
  let joined=0,separate=0;
  for (let l=1;l<8;l++) for (let r=1;r<8;r++) {
    clock.mock.mockImplementation(()=>1200000);
    const f=await setup();
    try {
      const a=f.client(0,rows(l)), b=f.client(1,rows(r).reverse());
      const starts=[begin(a),begin(b)];
      if (l&r) {
        assert.deepEqual(await Promise.all(starts),[true,true]);
        const n=winner(f,a,b);
        assert.ok((l&r)&(1<<n));
        await until(()=>f.paths.every((p,i)=>i===n || !((l|r)&(1<<i)) || p.closed()));
        joined++;
      } else {
        await until(()=>f.paths.every((p,i)=>!((l|r)&(1<<i)) || p.wires.some(w=>w.type==='TWOSEEK')));
        clock.mock.mockImplementation(()=>1220001);
        assert.equal(a.info().binding,null);
        assert.equal(b.info().binding,null);
        assert.deepEqual(await Promise.all(starts),[false,false]);
        assert.ok(f.paths.every(p=>!p.wires.some(w=>w.type==='TWO1')));
        separate++;
      }
      assert.deepEqual(f.received,[[],[]]);
    } finally { await f.clean(); }
  }
  assert.deepEqual([joined,separate],[37,12]);
});
