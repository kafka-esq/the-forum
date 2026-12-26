// Observations about the private beta, never a normative interpretation.
// No accounts, traffic, persistent logs or changes to the live protocol.
import assert from 'node:assert/strict';
import {newIdentity,signPost} from '../src/core.mjs';
import {createGovernance} from '../src/governance.mjs';
import {createMemory,DAY} from '../src/memory.mjs';

async function club(count){
  const keys=await Promise.all(Array.from({length:count},()=>newIdentity()));
  const members=Object.freeze(keys.map(k=>k.id));
  const peers=await Promise.all(keys.map(identity=>createGovernance({identity,members})));
  async function share(who,cmd){
    const record=await peers[who].act(cmd);
    await Promise.all(peers.map(p=>p.accept(record)));
    return record;
  }
  const {id:community}=await share(0,{action:'create',name:'Workshop',model:'founder'});
  const propose=(who,type,value)=>share(who,{community,action:'propose',type,value});
  const approve=(who,proposal)=>share(who,{action:'vote',proposal:proposal.id,yes:true});
  const view=()=>peers[0].view()[0];
  return {keys,members,peers,community,propose,approve,view};
}

{
  const {members,view,propose}=await club(2);
  await propose(1,'leadership',[members[1]]);
  assert.equal(view().proposals[0].needed,2);
  assert.equal(view().proposals[0].status,'open');
  assert.deepEqual(view().leaders,[members[0]]);
  console.log('Two voters. A lone challenger can propose recall, but cannot replace the other voter alone.');
}
{
  const {members,view,propose,approve}=await club(10);
  assert.deepEqual(view().voters,[...members].sort());
  const motion=await propose(1,'leadership',[members[1]]);
  for(const who of [2,3,4,5]) await approve(who,motion);
  assert.equal(view().proposals[0].status,'open');
  await approve(6,motion);
  assert.deepEqual(view().leaders,[members[1]]);
  assert.equal(view().voters.length,10);
  assert.equal(view().proposals[0].approvals.length,6);
  console.log('Ten voters. Five did not replace the founder. Six did. The group can see who approved.');

  // A notice can make a claim that the underlying protocol cannot enact.
  const words='Only officers may appeal.';
  await assert.rejects(propose(1,'remove-appeal',words),/Unknown proposal/);
  const notice=await propose(1,'notice',words);
  assert.equal(view().notice,words);
  assert(view().proposals.find(p=>p.id===notice.id).provisional);
  for(const who of [2,3,4,5,6]) await approve(who,notice);
  assert(view().lockedNotice);
  await propose(7,'notice','');
  assert.equal(view().voters.length,10);
  console.log('A majority published text denying an appeal. It changed no rights. There is no appeal service yet.');
}
{
  const {members,view,propose,approve,keys,community}=await club(3);
  // In this scenario the *same human* controls keys 1 and 2. This is
  // an assumption about the custodians of two admitted signing identities.
  const motion=await propose(1,'leadership',[members[1]]);
  await approve(2,motion);
  assert.deepEqual(view().leaders,[members[1]]);
  console.log('Three admitted keys. Two held by one person can elect that person.');

  let time=0;
  const memories=members.map(me=>createMemory({me,now:()=>time}));
  const post=await signPost(keys[0],community,'Workshop minutes',null,time);
  memories.forEach(m=>m.track(post));
  memories[1].act({action:'mute',id:post.id});
  assert.deepEqual(memories.map(m=>m.view().feed.length),[1,0,1]);
  memories[1].act({action:'save',id:post.id});
  time=90*DAY;
  for (const m of memories) m.drop(m.expiring());
  assert.deepEqual(memories.map(m=>m.has(post.id)),[true,true,false]);
  assert.equal(memories[2].get(post.id).author,post.author);
  assert.equal(memories[1].view().feed.length,0);
  assert.equal(view().voters.length,3);
  console.log('After 90 simulated days the author and muted saver kept the body. The third peer kept its index entry.');
}
