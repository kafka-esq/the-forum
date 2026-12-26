// Research only. Model one temporary, authorized session at a time. A
// successful dial below is an assumption, not a connection to any device.
// Use the same ranks, sampling, offer order and outage as volunteer-routes.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createPeer,newIdentity} from '../src/core.mjs';

const count=3000, posts=500, cap=8, room='workshop';
const users=[];
for(let i=0;i<count;i+=100)
  users.push(...await Promise.all(Array.from({length:100},()=>newIdentity())));
users.sort((a,b)=>a.id<b.id?-1:1);
const members=Object.freeze(users.map(u=>u.id));
const rank=new Map(members.map((id,i)=>[id,i]));
const author=members[0], rooms=[{id:room,members}];
const peers=new Map(), replies=[];
for(const identity of users) {
  const peer=await createPeer({identity,rooms,neighbours:()=>[],now:()=>1,
    send(to,frame){replies.push({from:identity.id,to,frame});},
    onError:e=>{throw e;}});
  peers.set(identity.id,peer);
}
const records=[];
for(let i=0;i<posts;i++)
  records.push(await peers.get(author).post(room,'Workshop decision '+i));

async function deliver(from,to,event) {
  const peer=peers.get(to);
  assert.equal(peer.get(event.id),undefined);
  assert(await peer.receive(from,{type:'EVENT',room,event}));
  assert.deepEqual(peer.get(event.id),event);
  assert.equal(replies.length,0); // No inventory or onward gossip.
}

async function run(seed) {
  const order=(tag,pool)=>pool.map(id=>[id,createHash('sha256')
    .update(JSON.stringify([seed,tag,rank.get(id)])).digest().readUInt32BE()])
    .sort((a,b)=>b[1]-a[1]||rank.get(a[0])-rank.get(b[0])).map(([id])=>id);
  const shuffled=order('people',members.slice(1));
  const pool=shuffled.slice(0,300), newcomers=shuffled.slice(300,330);
  const retired=new Map(pool.slice(60,90).map((id,i)=>[id,newcomers[i]]));
  const replace=id=>retired.get(id)??id;
  const absent=new Set([author,...pool.slice(0,60),...shuffled.slice(330,869)]);
  const readers=shuffled.slice(869,869+posts);
  const online=members.filter(id=>!absent.has(id));
  assert.equal(online.length,2400);
  const stale=new Set(order('stale',online).slice(0,online.length/2));
  const shortlist=records.map((_,i)=>order(i,pool).slice(0,3));
  const copies=records.map(()=>[]);
  const loads=new Map(pool.map(id=>[id,0]));
  let stored=0, transferred=0;
  for(let slot=0;slot<3;slot++) for(const [i,list] of shortlist.entries()) {
    const id=list[slot];
    if(loads.get(id)===cap) continue;
    await deliver(author,id,records[i]);
    loads.set(id,loads.get(id)+1);
    copies[i].push(id);
    stored++;
  }
  // All readers previously received this exact record and let its body expire.
  const history=[];
  for(const [i,reader] of readers.entries()) {
    await deliver(author,reader,records[i]);
    const {id,room,author:signer}=peers.get(reader).get(records[i].id);
    history.push({id,room,author:signer});
    peers.get(reader).evict([id]);
  }
  // Each online volunteer loses paths from exactly a quarter of the readers.
  // Either draw a different set per volunteer or reuse the same set for all.
  const blocked=tag=>new Set(order(tag,readers).slice(0,posts/4));
  const common=blocked('shared');
  const separate=new Map(pool.map(id=>[id,blocked('link/'+rank.get(id))]));
  const rows=[];
  async function trial(policy,moved=false) {
    const row={policy,found:0,unavailable:0,attempts:0,offline:0,blocked:0,
      unsupported:0,empty:0,silent:0,skipped:0,first:0,second:0,third:0};
    for(const [i,reader] of readers.entries()) {
      const {id,room}=history[i], peer=peers.get(reader);
      assert.equal(peer.get(id),undefined);
      const holders=(moved?copies[i].map(replace):copies[i]).filter(who=>!absent.has(who));
      const silent=policy==='refusal'?holders.shift():undefined;
      if(!holders.length) row.unavailable++;
      // A reader's address book may lag behind the holder change. Assume
      // separate, current consent information. Never call a known retiree.
      const old=policy==='old'||(policy==='split'&&stale.has(reader));
      const candidates=moved&&!old?shortlist[i].map(replace):shortlist[i];
      let attempt=0;
      for(const who of candidates) {
        if(moved&&retired.has(who)){row.skipped++;continue;}
        assert.notEqual(who,reader);
        row.attempts++;
        attempt++;
        if(absent.has(who)){row.offline++;continue;}
        if((policy==='independent'&&separate.get(who).has(reader))||
           (policy==='shared'&&common.has(reader))){row.blocked++;continue;}
        if(policy==='legacy'&&stale.has(who)){row.unsupported++;continue;}
        if(who===silent){row.silent++;continue;}
        // Model a narrow single-ID exchange using real core handlers.
        // The released runtime does not admit WANT on mail-only sessions.
        assert(await peers.get(who).receive(reader,{type:'WANT',room,ids:[id]}));
        if(!replies.length){assert(!holders.includes(who));row.empty++;continue;}
        assert.equal(replies.length,1);
        const {from,to,frame}=replies.pop();
        assert.equal(from,who);
        assert.equal(to,reader);
        assert(holders.includes(who));
        assert.equal(frame.type,'EVENT');
        assert.equal(frame.room,room);
        assert.equal(frame.event.id,id);
        assert.equal(frame.event.author,history[i].author);
        assert(await peer.receive(who,frame)); // Original signature and room checks.
        assert.deepEqual(peer.get(id),records[i]);
        peer.evict([id]);
        row.found++;
        row[['first','second','third'][attempt-1]]++;
        break;
      }
    }
    assert.equal(row.attempts,row.found+row.offline+row.blocked+row.unsupported+row.silent+row.empty);
    assert.equal(row.found,row.first+row.second+row.third);
    assert(row.attempts<=3*posts&&row.found+row.unavailable<=posts);
    if(['direct','refusal','current'].includes(policy))assert.equal(row.found+row.unavailable,posts);
    rows.push(row);
  }
  for(const policy of ['direct','independent','shared','legacy','refusal']) await trial(policy);
  // Move every accepted copy in a retiring slot before the holder leaves.
  for(const [i,list] of copies.entries()) for(const from of list) {
    if(!retired.has(from)) continue;
    const id=records[i].id;
    await deliver(from,replace(from),peers.get(from).get(id));
    peers.get(from).evict([id]);
    transferred++;
  }
  for(const policy of ['old','split','current']) await trial(policy,true);
  for(const who of [...pool,...newcomers]) {
    const peer=peers.get(who);
    assert(peer.events().length<=cap);
    peer.evict(peer.events().map(e=>e.id));
    assert.equal(peer.events().length,0);
  }
  return {seed,stored,transferred,rows};
}

const runs=[];
for(const seed of [17,42,121]) runs.push(await run(seed));
const sum=field=>runs.reduce((n,run)=>n+run[field],0);
assert.equal(sum('stored'),4394);
assert.equal(sum('transferred'),433);
const totals=runs[0].rows.map(({policy,...counts},i)=>{
  const row={policy};
  for(const key of Object.keys(counts))row[key]=runs.reduce((n,r)=>n+r.rows[i][key],0);
  return {...row,missed:runs.length*posts-row.found-row.unavailable};
});
assert.equal(totals[0].unavailable,13);
assert.equal(totals.find(r=>r.policy==='refusal').unavailable,162);
for(const run of runs)console.log(JSON.stringify(run));
console.log(JSON.stringify({searches:runs.length*posts,stored:sum('stored'),transferred:sum('transferred'),rows:totals}));
