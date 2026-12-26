// Independent cold lookups on the actual two-ring schedule. The virtual
// network knows who is online and who holds each copy. The lookup code sees
// only a local neighbour set, one reader's metadata and that reader's store.
// node bench/recall.mjs [peers=3000] [seed=42] [trialsPerRow=500]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createPeer,newIdentity } from '../src/core.mjs';
import { createPlan } from '../src/routing.mjs';
import { createRecall,RECALL_LIMITS as limits } from '../src/recall.mjs';

const count=Number(process.argv[2]??3000), seed=Number(process.argv[3]??42);
const attempts=Number(process.argv[4]??500);
assert(Number.isSafeInteger(count) && count>=30 && count<=10000);
assert(Number.isSafeInteger(seed) && seed>0 && seed<=0xffffffff);
assert(Number.isSafeInteger(attempts) && attempts>0 && attempts<=10000);
let random=seed;
function draw(n) {
  random=(Math.imul(random,1664525)+1013904223)>>>0;
  return Math.floor(random*n/4294967296);
}
function pick(pool,n) {
  const result=new Set();
  while(result.size<n) result.add(pool[draw(pool.length)]);
  return result;
}

// Sorting fresh identities by key gives a repeatable mapping of ranks to
// positions. The seed controls the shortcut permutation and every placement.
const identities=[];
for(let i=0;i<count;i+=100) identities.push(...await Promise.all(
  Array.from({length:Math.min(100,count-i)},newIdentity)));
identities.sort((a,b)=>a.id<b.id?-1:1);
const members=Object.freeze(identities.map(i=>i.id));
const room='runs', rooms=[{id:room,members}], group='recall/'+seed;
const author=members[draw(count)];
const plan=createPlan(members,group);
const nodes=new Map(), queue=[], touched=new Set();
let clock=0, reader, holders, metadata, direct;
const wants=[];
let tokenCounter=0;
function token() {
  // Keep simulated token choices independent of custody and outage draws.
  return createHash('sha256').update(seed+'/'+(++tokenCounter)).digest().subarray(0,16).toString('base64url');
}
for(let i=0;i<count;i+=100) await Promise.all(identities.slice(i,i+100).map(async identity=>{
  const me=identity.id, links=new Set();
  const peer=await createPeer({identity,rooms,now:()=>clock,
    // Count discovery and retrieval only. Exclude the subsequent ordinary
    // HAVE gossip that both methods trigger after successful import.
    neighbours:()=>direct?links:[],
    send(to,frame) { assert.equal(frame.type,'WANT'); wants.push(to); },
    onError:error=>{throw error;}
  });
  const recall=createRecall({me,members,group,neighbours:links,now:()=>clock,token,
    get:id=>id===event.id && (holders.has(me) || (reader===me && peer.events().length))?event:null,
    lookup:id=>id===event.id && (me===reader || metadata.has(me))?index:undefined,
    deliver:(from,frame)=>{
      assert.equal(me,reader);
      assert.deepEqual(frame.event,event);
      return peer.receive(from,frame);
    },
    send(to,frame) {
      assert(links.has(to));
      touched.add(to);
      queue.push({from:me,to,frame});
      return true;
    }
  });
  nodes.set(me,{peer,links,recall});
}));
const event=await nodes.get(author).peer.post(room,'A signed record that has fallen out of working memory.');
const index={id:event.id,author,room};
const others=members.filter(id=>id!==author);
const results=[];
for(const [scenario,asleep,authorOnline,knowledge] of [
  ['healthy',0,true,1],
  ['settled outage',Math.floor(count/5),true,1],
  ['partial index',Math.floor(count/5),true,0.5],
  ['absent author',Math.floor(count/5),false,1]
]) {
  const absent=pick(others,asleep-(authorOnline?0:1));
  if (!authorOnline) absent.add(author);
  const online=members.filter(id=>!absent.has(id));
  const readers=online.filter(id=>id!==author);
  for(const node of nodes.values()) node.links.clear();
  // After failure detection each ring skips absent participants. No contact
  // graph is passed to the engine, which predicts the original schedule.
  for(const ring of plan.rings(0)) for(const id of online) {
    let next=ring.get(id);
    while (absent.has(next)) next=ring.get(next);
    nodes.get(id).links.add(next);
    nodes.get(next).links.add(id);
  }
  metadata=knowledge===1?new Set(online):pick(online,Math.floor(online.length*knowledge));
  for(const copies of [...new Set([...(authorOnline?[]:[0]),1,Math.ceil(count/100),Math.ceil(count/10)])]) {
    let directHits=0, recovered=0, directFrames=0, queries=0, replies=0, maxQuery=0;
    for(let test=0;test<attempts;test++) {
      clock=0;
      holders=pick(readers,copies-(authorOnline?1:0));
      if (authorOnline) holders.add(author);
      do reader=readers[draw(readers.length)]; while (holders.has(reader));
      const {peer,recall}=nodes.get(reader);
      assert.equal(peer.events().length,0);
      touched.add(reader);
      direct=true;
      peer.request(room,[event.id]);
      direct=false;
      assert.equal(recall.request(room,[event.id]),1);
      for (const target of wants) {
        directFrames++;
        if (!holders.has(target)) continue;
        await peer.receive(target,{type:'EVENT',room,event});
        directFrames++;
      }
      wants.length=0;
      const adjacent=peer.events().length===1;
      directHits+=Number(adjacent);
      clock=1000;
      recall.tick();
      if (adjacent) assert.equal(queue.length,0);
      let path=0;
      for (const {from,to,frame} of queue) {
        assert(queue.length<=2*limits.hops);
        clock+=50;
        if (frame.type==='RECALL') { queries++; path++; }
        else replies++;
        await nodes.get(to).recall.receive(from,frame);
      }
      maxQuery=Math.max(maxQuery,path);
      assert(path<=limits.hops);
      if (peer.events().length) {
        assert.deepEqual(peer.events(),[event]);
        recovered++;
        peer.evict([event.id]);
      }
      // Each measurement represents a separate incident after old query
      // state has expired. No recovered copy affects later custody samples.
      queue.length=0;
      for(const id of touched) nodes.get(id).recall.clear();
      touched.clear();
    }
    assert(recovered>=directHits);
    if (!copies) assert.equal(recovered,0);
    results.push({scenario,online:online.length,copies,directHits,recovered,
      directFrames,queries,replies,maxQuery,
      meanExtraFrames:Number(((queries+replies)/attempts).toFixed(2))});
  }
}
console.log(JSON.stringify({count,seed,attemptsPerRow:attempts,limits,results},null,2));
