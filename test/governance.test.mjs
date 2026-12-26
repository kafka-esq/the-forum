import test from 'node:test';
import assert from 'node:assert/strict';
import { newIdentity } from '../src/core.mjs';
import { createGovernance } from '../src/governance.mjs';
import { historicalRecord } from '../bench/governance.mjs';

async function group(n,opts={}) {
  const keys=await Promise.all(Array.from({length:n},()=>newIdentity()));
  const members=Object.freeze(keys.map(k=>k.id));
  const peer=(i,initial=[])=>createGovernance({identity:keys[i],members,initial});
  const {archivedVoters,...config}=typeof opts==='function'?opts(members):opts;
  const name='Trail club';
  const archived=archivedVoters ? [historicalRecord(keys[0],members,{
    action:'create',author:keys[0].id,name,format:'board',model:'representative',
    voters:[...archivedVoters].sort(),leaders:[keys[0].id]
  })] : [];
  const peers=await Promise.all(keys.map((_,i)=>peer(i,archived)));
  const charter=archived[0]??await peers[0].act({action:'create',name,...config});
  async function broadcast(record) { await Promise.all(peers.map(p=>p.accept(record))); return record; }
  await broadcast(charter);
  function act(i,cmd,share=true){
    return peers[i].act(cmd).then(r=>share?broadcast(r):r);
  }
  const propose=(i,type,value,extra={},share=true)=>act(i,
    {action:'propose',community:charter.id,type,value,...extra},share);
  const vote=(i,p,yes=true,share=true)=>act(i,{action:'vote',proposal:p.id,yes},share);
  const view=(i=0)=>peers[i].view()[0];
  return {keys,members,peer,peers,charter,propose,vote,broadcast,act,view};
}

test('archived sole elector governs alone, observer opts in, two need both and a fresh attempt after rejection',async()=>{
  const g=await group(3,m=>({archivedVoters:[m[0]]}));
  assert.equal(g.view().model,'representative');
  await g.propose(0,'notice','Members meet on Tuesday');
  assert.equal(g.view().notice,'Members meet on Tuesday');
  await assert.rejects(g.propose(0,'admit',g.members[1]),/apply/);
  await g.act(1,{action:'apply',community:g.charter.id});
  await g.propose(0,'admit',g.members[1]);
  assert.equal(g.view().voters.length,2);
  const first=await g.propose(0,'model','direct');
  assert.equal(g.view().model,'representative');
  await assert.rejects(g.vote(2,first),/electorate/);
  await g.vote(1,first,false);
  assert.equal(g.view().proposals.at(-1).status,'rejected');
  const second=await g.propose(0,'model','direct');
  assert.notEqual(first.id,second.id);
  await g.vote(1,second);
  assert.equal(g.view().model,'direct');
  assert.deepEqual(g.view().leaders,[]);
  await assert.rejects(g.propose(1,'leadership',[g.members[0]]),/no officers/);
  const reversed=await g.peer(0,g.peers[0].records().reverse());
  assert.deepEqual(reversed.view()[0],g.view());
});

test('member majority can remove the founder without a founder vote and overturn a leader notice',async()=>{
  const g=await group(3,{model:'founder'});
  const note=await g.propose(0,'notice','First announcement');
  assert.equal(g.view().notice,note.value);
  await g.vote(1,note,false);await g.vote(2,note,false);
  assert.equal(g.view().notice,'');
  const change=await g.propose(1,'leadership',[g.members[1]]);
  await assert.rejects(g.vote(1,change),/already voted/);
  await g.vote(2,change);
  assert.deepEqual(g.view().leaders,[g.members[1]]);
  await g.propose(0,'notice','A former leader');
  assert.equal(g.view().notice,'');
  const lock=await g.propose(2,'notice','Majority decision');
  await g.vote(0,lock);
  await g.propose(1,'notice','Unilateral overwrite');
  assert.equal(g.view().notice,lock.value);
  assert.equal(g.view().lockedNotice,true);
});

test('council needs majority support for a provisional notice, direct democracy needs a community vote',async()=>{
  const g=await group(5,m=>({model:'council',leaders:m.slice(0,3)}));
  const note=await g.propose(0,'notice','Trail closed');
  assert.equal(g.view().notice,'');
  await g.vote(1,note);
  assert.equal(g.view().notice,note.value);
  const change=await g.propose(2,'model','direct');
  await g.vote(3,change); await g.vote(4,change);
  assert.equal(g.view().notice,'');
  assert.equal(g.view().model,'direct');
  assert.equal(g.view().proposals.find(p=>p.id===note.id).status,'superseded');
  await assert.rejects(g.vote(2,note),/closed/);
  const direct=await g.propose(1,'notice','New trail');
  await g.vote(0,direct);assert.equal(g.view().notice,'');
  await g.vote(2,direct);assert.equal(g.view().notice,direct.value);
  const back=await g.propose(1,'model','council',{leaders:g.members.slice(0,2)});
  await g.vote(0,back);await g.vote(3,back);
  assert.equal(g.view().leaders.length,2);
});

test('an archived community admission never adds a voter to an older ballot and signing twice in parallel yields one record',async()=>{
  const g=await group(5,m=>({archivedVoters:m.slice(0,4)}));
  const challenge=await g.propose(1,'leadership',[g.members[2]]);
  await g.act(4,{action:'apply',community:g.charter.id});
  const admission=await g.propose(0,'admit',g.members[4]);
  await assert.rejects(g.vote(4,challenge),/outside/);
  const two=await Promise.allSettled([g.vote(2,admission),g.vote(2,admission)]);
  assert.equal(two.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(g.view().voters.length,4);
  await g.vote(3,admission);
  assert.equal(g.view().voters.length,5);
  assert.equal(g.view().proposals.find(p=>p.id===challenge.id).electorateSize,4);
  await assert.rejects(g.vote(4,challenge),/closed/);
  await assert.rejects(g.propose(1,'notice','Out of date',{base:g.charter.id}),/rules changed/);
});

test('opposite ballots from cloned state spoil one key, duplicates never change the total',async()=>{
  const g=await group(5);
  const motion=await g.propose(0,'notice','Vote');
  const clone=await g.peer(1,[g.charter,motion]);
  const a=await g.vote(1,motion);
  const b=await clone.act({action:'vote',proposal:motion.id,yes:false});
  await g.broadcast(b);
  assert.equal(await g.peers[0].accept(a),false);
  assert.equal(g.view().proposals[0].yes,1);
  assert.deepEqual(g.view().proposals[0].spoiled,[g.members[1]]);
  await g.vote(2,motion);assert(!g.view().lockedNotice);
  await g.vote(3,motion);assert(g.view().lockedNotice);
  const again=await g.peer(0,g.peers[0].records().reverse());
  assert.deepEqual(again.view()[0],g.view());
});

test('conflicting majorities merge to the previous slate and permit a fresh vote',async()=>{
  const g=await group(3);
  const a=await g.propose(0,'leadership',[g.members[1]]);
  const b=await g.propose(2,'leadership',[g.members[2]]);
  const x=await g.vote(2,a,true,false),y=await g.vote(0,b,true,false);
  assert.notDeepEqual(g.view(2).leaders,g.view(0).leaders);
  await g.broadcast(x);await g.broadcast(y);
  assert(g.view().proposals.every(m=>m.status==='contested'));
  assert.deepEqual(g.view().leaders,[g.members[0]]);
  const fresh=await g.propose(0,'leadership',[g.members[1]]);
  await g.vote(2,fresh);
  for (const peer of g.peers) assert.deepEqual(peer.view()[0].leaders,[g.members[1]]);
});

test('charters and decisions are scoped to the roster, independently verified and recoverable',async()=>{
  const g=await group(3);
  await assert.rejects(g.propose(0,'leadership',[g.members[0],g.members[0]]),/distinct/);
  await assert.rejects(g.propose(1,'model','council',{leaders:[g.members[1]]}),/number/);
  const q=await g.propose(2,'notice','Good');
  const yes=await g.vote(0,q);
  const blank=await g.peer(1);
  for(const bad of [{...q,value:'Altered'},{...q,author:g.members[0]},{...yes,yes:false},
    {...q,weight:1000},{...yes,signature:q.signature},{...g.charter,model:'founder'},null]){
    assert.equal(await blank.accept(bad),false);
  }
  const outsider=await group(2);
  assert(!await outsider.peers[1].accept(g.charter));
  await assert.rejects(g.peer(0,[{...q,value:'Altered'}]),/verify/);
  await blank.accept(yes);await blank.accept(q);
  assert.equal(blank.view().length,0);
  await blank.accept(g.charter);
  assert.equal(blank.view()[0].notice,'Good');
  assert(Object.isFrozen(blank.view()[0].voters));
});

test('new communities require every pinned voter regardless of leadership model',async()=>{
  const g=await group(4);
  const {members,peers}=g;
  assert.equal(g.view().legacyRestricted,false);
  const create=(model,voters,leaders)=>peers[0].act({action:'create',name:'Field club',model,voters,leaders});
  for(const [model,leaders] of [
    ['direct',[]],['council',members.slice(0,2)],['representative',[members[1]]],['founder',[members[0]]]
  ]) {
    await assert.rejects(create(model,members.slice(0,-1),leaders),/Every pinned member/);
    const complete=await create(model,[...members].reverse(),leaders);
    assert.deepEqual(complete.voters,[...members].sort());
    assert.equal(await peers[1].accept(complete),true);
  }
  await assert.rejects(create('direct',[...members.slice(0,-1),members[0]],[]),/distinct/);
  await assert.rejects(create('direct',Array(4),[]),/distinct/);
  assert.equal(peers[0].records().length,5);
});

test('only the verified local archive can restore a restricted electorate',async()=>{
  const g=await group(4,m=>({archivedVoters:m.slice(0,2)}));
  assert(g.view().legacyRestricted);
  assert.equal(g.view().voters.length,2);
  const offline=await g.peer(3);
  const proposal=await g.propose(0,'notice','Before the upgrade');
  const yes=await g.vote(1,proposal);
  // A lagging peer receives descendants before their old charter. No caller
  // or sender can set a migration flag on an incoming record.
  assert(await offline.accept(yes));
  assert(await offline.accept(proposal));
  assert.equal(await offline.accept(g.charter,{restoring:true}),false);
  assert.equal(await offline.accept({...g.charter,legacyRestricted:true}),false);
  assert.equal(offline.has(g.charter.id),false);
  assert.deepEqual(offline.view(),[]);
  assert.deepEqual((await g.peer(3,offline.records())).view(),[]);
  await assert.rejects(g.peer(3,[{...g.charter,name:'Edited'}]),/verify/);
  const loaded=await g.peer(3,[g.charter,proposal,yes]);
  assert.equal(loaded.view()[0].notice,'Before the upgrade');
  const next=await g.peers[0].act({action:'create',name:'New home'});
  assert(await offline.accept(next));
  assert.deepEqual(offline.view()[0].voters,[...g.members].sort());
  assert.equal(offline.view()[0].legacyRestricted,false);
});

test('even signed observer self-votes cannot change an admission threshold',async()=>{
  const g=await group(4,m=>({archivedVoters:m.slice(0,3)}));
  await g.act(3,{action:'apply',community:g.charter.id});
  const admission=await g.propose(0,'admit',g.members[3]);
  const selfVote=historicalRecord(g.keys[3],g.members,{
    action:'vote',author:g.members[3],proposal:admission.id,yes:true
  });
  await g.broadcast(selfVote);
  // A record can arrive before its proposal. Only eligible keys count when
  // the complete round is resolved, in every delivery order.
  assert.equal(g.view().proposals[0].yes,1);
  assert.equal(g.view().proposals[0].needed,2);
  assert.equal(g.view().voters.length,3);
  await g.vote(1,admission);
  assert.equal(g.view().voters.length,4);
  assert.deepEqual(g.view().proposals[0].approvals,[...g.members.slice(0,2)].sort());
  assert.deepEqual((await g.peer(0,g.peers[0].records().reverse())).view()[0],g.view());
});

test('a disconnected founder learns the outcome on rejoin without reducing the threshold',async()=>{
  const g=await group(4,{model:'founder'});
  const offline=await g.peer(0,[g.charter]);
  const motion=await g.propose(1,'leadership',[g.members[1]]);
  const second=await g.vote(2,motion);
  assert.equal(g.view(1).proposals[0].needed,3);
  assert.deepEqual(g.view(1).leaders,[g.members[0]]);
  const third=await g.vote(3,motion);
  assert.deepEqual(g.view(1).leaders,[g.members[1]]);
  assert.deepEqual(offline.view()[0].leaders,[g.members[0]]);
  for(const r of [third,second,motion]) await offline.accept(r);
  assert.deepEqual(offline.view()[0],g.view());
});

test('a late contrary ballot suspends a narrow mandate and dependent decisions until restored',async()=>{
  const g=await group(5);
  const motion=await g.propose(1,'leadership',[g.members[1]]);
  const oldDevice=await g.peer(2,[g.charter,motion]);
  await g.vote(2,motion);
  await g.vote(3,motion);
  const change=await g.propose(1,'model','direct');
  await g.vote(3,change);
  await g.vote(4,change);
  assert.equal(g.view().model,'direct');
  await g.broadcast(await oldDevice.act({action:'vote',proposal:motion.id,yes:false}));
  assert.equal(g.view().model,'representative');
  assert.deepEqual(g.view().leaders,[g.members[0]]);
  assert.equal(g.view().proposals.length,1);
  assert.deepEqual(g.view().proposals[0].spoiled,[g.members[2]]);
  await g.vote(4,motion);
  assert.equal(g.view().model,'direct');
  assert.deepEqual((await g.peer(0,g.peers[0].records().reverse())).view()[0],g.view());
});

test('reaffirming the same leaders and model keeps a majority notice protected across replay',async()=>{
  const g=await group(3);
  const note=await g.propose(1,'notice','Save the trees');
  await g.vote(2,note);
  for(const [type,value,extra] of [
    ['leadership',[g.members[0]],{}],
    ['model','representative',{leaders:[g.members[0]]}]
  ]){
    const again=await g.propose(1,type,value,extra);
    await g.vote(2,again);
    assert.equal(g.view().lockedNotice,true);
    await g.propose(0,'notice','Changed unilaterally');
    assert.equal(g.view().notice,note.value);
  }
  assert.deepEqual((await g.peer(0,g.peers[0].records().reverse())).view()[0],g.view());
  const change=await g.propose(1,'leadership',[g.members[1]]);
  await g.vote(2,change);
  assert.equal(g.view().lockedNotice,false);
  assert.equal(g.view().notice,note.value);
});
