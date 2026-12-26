// Synthetic, sequential lookups for records already selected by the group.
// No list of saves. A short list of possible holders is a pure function of
// the agreed record number, group seed and each relay's volunteer roster.
// The harness alone knows which offers were accepted, lost or refused.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync,copyFileSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createPlan} from '../src/routing.mjs';
import {createRecall,RECALL_LIMITS as limits} from '../src/recall.mjs';
import {newIdentity,createPeer} from '../src/core.mjs';

async function predictor() {
  const dir=mkdtempSync(join(tmpdir(),'forum-volunteers-'));
  try {
    copyFileSync(new URL('../src/routing.mjs',import.meta.url),join(dir,'routing.mjs'));
    const text=readFileSync(new URL('../src/recall.mjs',import.meta.url),'utf8');
    // Only change the next-hop predictor. Replies still require the original
    // author, room, signature and ID. No actual frame contains a holder list.
    const hint='const hint=lookup(r.id)?.author;';
    assert.equal(text.split(hint).length,2);
    const path=join(dir,'recall.mjs');
    const choices='const choices=[...neighbours]';
    assert.equal(text.split(choices).length,2);
    writeFileSync(path,text.replace(choices,'let choices=[...neighbours]').replace(hint,
      'const info=lookup(r.id), hint=info.target(key); choices=info.prefer(choices,hint);'));
    return (await import(pathToFileURL(path))).createRecall;
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
const directed=await predictor();
const count=3000, posts=500, cap=8, room='workshop';
const users=[];
for(let i=0;i<count;i+=100)
  users.push(...await Promise.all(Array.from({length:100},()=>newIdentity())));
users.sort((a,b)=>a.id<b.id?-1:1);
const members=Object.freeze(users.map(u=>u.id));
const rooms=[{id:room,members}], author=members[0];
const peers=new Map();
for(const identity of users) {
  const peer=await createPeer({identity,rooms,neighbours:()=>[],now:()=>1,
    send(){throw Error('Unexpected gossip');},onError:e=>{throw e;}});
  peers.set(identity.id,peer);
}
const records=[];
for(let i=0;i<posts;i++)
  records.push(await peers.get(author).post(room,'Workshop decision '+i));

async function run(seed) {
  // Ranks substitute for the fresh keys so sampling repeats exactly. Record
  // numbers stand for an agreed mapping to the signed IDs of these 500 posts.
  const rank=new Map(members.map((id,i)=>[id,i]));
  const order=(tag,pool)=>pool.map(id=>[id,createHash('sha256')
    .update(JSON.stringify([seed,tag,rank.get(id)])).digest().readUInt32BE()])
    .sort((a,b)=>b[1]-a[1]||rank.get(a[0])-rank.get(b[0])).map(([id])=>id);
  const shuffled=order('people',members.slice(1));
  const pool=shuffled.slice(0,300), newcomers=shuffled.slice(300,330);
  const withdrawn=new Set(pool.slice(60,90));
  const updated=pool.filter(id=>!withdrawn.has(id)).concat(newcomers);
  // Pair each retiring volunteer with one new volunteer of equal capacity.
  // Keep every other position in each three-person shortlist unchanged.
  const replacements=new Map([...withdrawn].map((id,i)=>[id,newcomers[i]]));
  const replace=id=>replacements.get(id)??id;
  const absent=new Set([author,...pool.slice(0,60),...shuffled.slice(330,869)]);
  const readers=shuffled.slice(869,869+posts);
  const online=members.filter(id=>!absent.has(id));
  assert.equal(online.length,2400);
  const stale=new Set(order('stale',online).slice(0,online.length/2));
  const links=new Map(online.map(id=>[id,new Set()]));
  const group='volunteers/'+seed;
  for(const ring of createPlan(members,group).rings(0)) for(const id of online) {
    let next=ring.get(id);
    while(absent.has(next)) next=ring.get(next);
    links.get(id).add(next);
    links.get(next).add(id);
  }

  // Cache the deterministic computation once per distinct roster. Offer one
  // slot per record in each round. A full volunteer declines without referral.
  const shortlist=roster=>records.map((_,i)=>order(i,roster).slice(0,3));
  const before=shortlist(pool), after=shortlist(updated);
  const stable=before.map(list=>list.map(replace));
  const loads=new Map(pool.map(id=>[id,0]));
  const copies=records.map(()=>[]);
  for(let slot=0;slot<3;slot++) for(const [i,list] of before.entries()) {
    const id=list[slot];
    if(loads.get(id)===cap) continue;
    loads.set(id,loads.get(id)+1);
    copies[i].push(id);
  }
  const stored=copies.reduce((n,list)=>n+list.length,0);
  assert.equal([...loads.values()].reduce((a,b)=>a+b,0),stored);
  assert(Math.max(...loads.values())<=cap);

  // A graceful handoff assumes a designated willing recipient, permission
  // and a working path before retirement. Check receipt of every signed
  // body in memory. The harness stores the placement for later scenarios.
  let transferred=0;
  const successorLoads=new Map(newcomers.map(id=>[id,0]));
  for(const [j,holders] of copies.entries()) for(const from of holders) {
    if(!withdrawn.has(from)) continue;
    const to=replace(from), recipient=peers.get(to), event=records[j];
    assert(online.includes(from)&&online.includes(to)&&stable[j].includes(to));
    assert.equal(recipient.get(event.id),undefined);
    assert(await recipient.receive(from,{type:'EVENT',room,event}));
    assert.deepEqual(recipient.get(event.id),event);
    recipient.evict([event.id]);
    successorLoads.set(to,successorLoads.get(to)+1);
    assert(successorLoads.get(to)<=cap);
    transferred++;
  }
  assert.equal(transferred,[...withdrawn].reduce((n,id)=>n+loads.get(id),0));

  const queue=[], touched=new Set();
  let policy, i, event, reader, available, silent, clock, turn, sequence=0;
  function oldClient(me){
    return (policy==='partial'||policy==='prefer')&&me!==reader&&stale.has(me);
  }
  function target(me,key) {
    // Simulation tokens communicate only which of the three attempts this is.
    const slot=Buffer.from(key,'base64url')[0];
    if(policy==='oracle') return available[slot];
    if(policy==='stable'||policy==='handoff')
      return (stale.has(me)?before:stable)[i][slot];
    if(policy==='complete') return stable[i][slot];
    const changed=policy==='updated'||(policy==='split'&&!stale.has(me));
    return (changed?after:before)[i][slot];
  }
  function prefer(choices,hint){
    // Optimistic local capability knowledge only. Old relays can still
    // answer a direct hit. Keep all choices if no compatible one exists.
    if(policy!=='prefer'||choices.includes(hint)) return choices;
    const compatible=choices.filter(id=>!oldClient(id));
    return compatible.length?compatible:choices;
  }
  function network(factory) {
    return new Map(online.map(me=>[me,factory({me,group,members,neighbours:links.get(me),
      now:()=>clock,token(){
        const bytes=Buffer.alloc(16);
        bytes[0]=turn;
        bytes.writeUInt32BE(++sequence,1);
        return bytes.toString('base64url');
      },
      lookup:id=>id===event.id?{author,room,target:key=>target(me,key),prefer}:undefined,
      get:id=>id===event.id&&available.includes(me)?event:peers.get(me).get(id),
      deliver:(from,frame)=>{
        assert.equal(me,reader);
        assert.deepEqual(frame.event,event);
        return peers.get(me).receive(from,frame);
      },
      send(to,frame) {
        assert(links.get(me).has(to));
        queue.push({from:me,to,frame});
        touched.add(to);
        return true;
      }
    })]));
  }
  const current=network(createRecall), alternate=network(directed);
  // Unmodified old relays independently select the author as the next-hop
  // hint even if the previous sender was using volunteer-aware routing.
  const node=id=>(policy==='author'||oldClient(id)?current:alternate).get(id);
  async function attempt() {
    clock=0;
    touched.add(reader);
    const client=node(reader);
    assert.equal(client.request(room,[event.id]),1);
    clock=limits.grace;
    client.tick();
    for(const {from,to,frame} of queue) {
      assert(queue.length<=2*limits.hops);
      clock+=50;
      if(to!==silent) await node(to).receive(from,frame);
    }
    const frames=queue.length;
    queue.length=0;
    for(const id of touched) node(id).clear();
    touched.clear();
    return frames;
  }

  const rows=[];
  // A withdrawn volunteer drops the copy but still relays requests. In the
  // refusal scenario the first online holder drops both for that one record.
  for(policy of ['author','oracle','agreed','partial','prefer','withdrawn','updated','split',
      'stable','handoff','complete','refusal']) {
    const loss=['withdrawn','updated','split','stable'].includes(policy);
    const moved=['handoff','complete'].includes(policy);
    const row={policy,unavailable:0,found:0,direct:0,attempts:0,frames:0};
    for(i=0;i<posts;i++) {
      event=records[i];
      reader=readers[i];
      const peer=peers.get(reader);
      assert.equal(peer.get(event.id),undefined);
      const assigned=moved?copies[i].map(replace):copies[i];
      available=assigned.filter(id=>!absent.has(id)&&!(loss&&withdrawn.has(id)));
      silent=policy==='refusal'?available.shift():undefined;
      if(!available.length) row.unavailable++;
      // Model the direct neighbour responses first. Frame counts below are
      // the additional RECALL and RECALL_REPLY traffic, as in repair-routes.
      for(const from of links.get(reader)) if(available.includes(from))
        await peer.receive(from,{type:'EVENT',room,event});
      if(peer.get(event.id)) row.direct++;
      const budget=policy==='author'?1:policy==='oracle'?available.length:3;
      for(turn=0;turn<budget&&!peer.get(event.id);turn++) {
        row.frames+=await attempt();
        row.attempts++;
      }
      if(peer.get(event.id)) {
        assert(available.length);
        assert.deepEqual(peer.get(event.id),event);
        row.found++;
        peer.evict([event.id]);
      }
    }
    assert(row.found>=row.direct && row.found<=posts-row.unavailable);
    assert(row.frames<=2*limits.hops*row.attempts);
    const control=rows.find(r=>r.policy===(loss?'withdrawn':'author'));
    if(control&&policy!=='refusal') {
      if(!moved) assert.equal(row.direct,control.direct);
      assert.equal(row.unavailable,control.unavailable);
    }
    if(policy==='complete') assert.equal(row.direct,rows.find(r=>r.policy==='handoff').direct);
    rows.push(row);
  }
  return {seed,posts,online:online.length,volunteers:pool.length,cap,stored,transferred,rows};
}
for(const seed of [17,42,121]) console.log(JSON.stringify(await run(seed)));
