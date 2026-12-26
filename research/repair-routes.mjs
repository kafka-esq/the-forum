// A routing experiment. No application changes. In a disposable copy the
// next-hop predictor can use an agreed volunteer ID. Every signature and
// reply check still uses the author's original ID. Only synthetic data.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,copyFileSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createPlan} from '../src/routing.mjs';
import {createRecall,RECALL_LIMITS} from '../src/recall.mjs';
import {newIdentity,createPeer} from '../src/core.mjs';

async function experiment() {
  const dir=mkdtempSync(join(tmpdir(),'forum-repair-'));
  try {
    copyFileSync(new URL('../src/routing.mjs',import.meta.url),join(dir,'routing.mjs'));
    const text=readFileSync(new URL('../src/recall.mjs',import.meta.url),'utf8');
    const hint='const hint=lookup(r.id)?.author;';
    assert.equal(text.split(hint).length,2);
    const path=join(dir,'recall.mjs');
    writeFileSync(path,text.replace(hint,'const hint=lookup(r.id)?.volunteer;'));
    return (await import(pathToFileURL(path))).createRecall;
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
}
const directed=await experiment();
const count=3000, trials=500, room='workshop';
const users=[];
for(let i=0;i<count;i+=100)
  users.push(...await Promise.all(Array.from({length:100},()=>newIdentity())));
users.sort((a,b)=>a.id<b.id?-1:1);
const members=Object.freeze(users.map(u=>u.id));
const rooms=[{id:room,members}];
const author=users[0];
const peers=new Map();
for(const identity of users) {
  const peer=await createPeer({identity,rooms,send(){throw Error('Unexpected gossip');},
    neighbours:()=>[],onError:error=>{throw error;}});
  peers.set(identity.id,peer);
}
const original=await peers.get(author.id).post(room,'The workshop agreed to repair the ramp.');
const index={id:original.id,room,author:author.id};
const ids=[original.id];

async function run(seed) {
  let state=seed;
  function draw(limit) {
    state=(Math.imul(1664525,state)+1013904223)>>>0;
    return Math.floor(state*limit/4294967296);
  }
  const absent=new Set([author.id]);
  while(absent.size<count/5) absent.add(members[draw(count)]);
  const online=members.filter(id=>!absent.has(id));
  const links=new Map(online.map(id=>[id,new Set()]));
  const group='repair/'+seed;
  for(const ring of createPlan(members,group).rings(0)) for(const id of online) {
    let next=ring.get(id);
    while(absent.has(next)) next=ring.get(next);
    links.get(id).add(next);
    links.get(next).add(id);
  }
  const queue=[], touched=new Set();
  let reader, holders, silent, volunteer, clock, tokenId=0;
  function token() {
    const bytes=Buffer.alloc(16);
    bytes.writeUInt32BE(++tokenId);
    return bytes.toString('base64url');
  }
  function network(factory) {
    return new Map(online.map(me=>[me,factory({me,group,members,neighbours:links.get(me),
      now:()=>clock,token,
      // All relays know the same volunteer for this attempt. This is an
      // optimistic routing bound. There is no on-wire hint in this test.
      lookup:id=>id===original.id?{...index,volunteer}:undefined,
      get:id=>id===original.id&&holders.includes(me)?original:peers.get(me).get(id),
      deliver:(from,frame)=>{
        assert.equal(me,reader);
        assert.deepEqual(frame.event,original);
        return peers.get(me).receive(from,frame);
      },
      send(to,frame){
        assert(links.get(me).has(to));
        queue.push({from:me,to,frame});
        touched.add(to);
        return true;
      }
    })]));
  }
  const current=network(createRecall), alternate=network(directed);
  async function attempt(nodes,target) {
    volunteer=target;
    clock=0;
    touched.add(reader);
    const client=nodes.get(reader);
    assert.equal(client.request(room,ids),1);
    clock=RECALL_LIMITS.grace;
    client.tick();
    for(const {from,to,frame} of queue) {
      assert(queue.length<=2*RECALL_LIMITS.hops);
      clock+=50;
      // A silent holder neither supplies nor relays this particular record.
      if(!silent.has(to)) await nodes.get(to).receive(from,frame);
    }
    const frames=queue.length;
    queue.length=0;
    for(const id of touched) nodes.get(id).clear();
    touched.clear();
    return frames;
  }

  const rows=new Map();
  async function evaluate(refusals,policy) {
    const name=refusals+'/'+policy;
    if(!rows.has(name)) rows.set(name,{refusals,policy,found:0,direct:0,attempts:0,frames:0});
    const row=rows.get(name), peer=peers.get(reader);
    silent=new Set(holders.slice(0,refusals));
    assert.equal(peer.get(original.id),undefined);
    // As in bench/recall.mjs, model concurrent direct WANTs before routing.
    for(const from of links.get(reader)) {
      if(holders.includes(from)&&!silent.has(from))
        await peer.receive(from,{type:'EVENT',room,event:original});
    }
    if(peer.get(original.id)) row.direct++;
    const targets=policy==='author'?[author.id]:policy==='first'?[holders[0]]:holders;
    for(const target of targets) {
      if(peer.get(original.id)) break;
      row.frames+=await attempt(policy==='author'?current:alternate,target);
      row.attempts++;
    }
    if(peer.get(original.id)) {
      assert.deepEqual(peer.get(original.id),original);
      row.found++;
      peer.evict(ids);
    }
  }
  for(let i=0;i<trials;i++){
    const picks=new Set();
    while(picks.size<4) picks.add(online[draw(online.length)]);
    [reader,...holders]=picks;
    for(const n of [0,1,2,3]) {
      for(const policy of ['author','first','all']) await evaluate(n,policy);
    }
  }
  for(const row of rows.values()){
    assert.equal(row.direct,rows.get(row.refusals+'/author').direct);
    assert(row.found>=row.direct && row.found<=trials);
    assert(row.frames<=2*RECALL_LIMITS.hops*row.attempts);
    if(row.refusals===3) assert.equal(row.found,0);
    if(row.policy==='all') assert(row.found>=rows.get(row.refusals+'/first').found);
  }
  return {seed,trials,online:online.length,rows:[...rows.values()]};
}
for(const seed of [17,42,121]) console.log(JSON.stringify(await run(seed)));
