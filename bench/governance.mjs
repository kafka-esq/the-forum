// Use actual signed records. Each simulated voter has an independent local
// view. Three observers reconcile the tallies without an all-to-all broadcast.
import assert from 'node:assert/strict';
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { newIdentity } from '../src/core.mjs';
import { createGovernance } from '../src/governance.mjs';

// Independent v0.5 fixture writer. No production command can opt into
// signing a restricted charter. Tests and this benchmark can replay one.
export function historicalRecord(identity,members,fields) {
  const hash=data=>createHash('sha256').update(data).digest('base64url');
  const scope=hash(JSON.stringify(['common-room.voters.v1',[...members].sort()]));
  const bytes=Buffer.from(JSON.stringify(['common-room.governance.v1',scope,fields]));
  const key=createPrivateKey({key:Buffer.from(identity.secret,'base64url'),format:'der',type:'pkcs8'});
  return {id:hash(bytes),...fields,signature:sign(null,bytes,key).toString('base64url')};
}

if (process.argv[1]===fileURLToPath(import.meta.url)) await run();

async function run() {
  const seed=Number(process.argv[2]??42), size=Number(process.argv[3]??3000);
  assert(Number.isSafeInteger(size) && size>=60 && size%20===0);
  const half=size/2, quota=half+1;
  let rng=seed;
  const rand=()=>((rng=(Math.imul(1664525,rng)+1013904223)>>>0)/4294967296);
  function shuffle(list) {
    const a=[...list];
    for(let i=a.length-1;i>0;i--){
      const j=Math.floor(rand()*(i+1));
      [a[i],a[j]]=[a[j],a[i]];
    }
    return a;
  }
  async function batch(list,fn) {
    const out=[];
    for(let i=0;i<list.length;i+=48)
      out.push(...await Promise.all(list.slice(i,i+48).map(fn)));
    return out;
  }
  const indexes=Array.from({length:size},(_,i)=>i);
  const people=await batch(indexes,()=>newIdentity());
  const members=Object.freeze(people.map(p=>p.id));
  const replica=(i=0,roster=members)=>createGovernance({identity:people[i],members:roster});
  const participants=await batch(indexes,i=>replica(i));
  const report={seed,users:size,majority:quota};
  const state=(peer,id)=>peer.view().find(c=>c.id===id);
  const acceptAll=async(peer,records)=>batch(records,r=>peer.accept(r));
  const create=async(name,opts={})=>participants[0].act({action:'create',name,format:'board',...opts});
  const propose=async(i,community,type,value)=>participants[i].act({action:'propose',community,type,value});
  const vote=async(i,p,yes=true)=>participants[i].act({action:'vote',proposal:p.id,yes});

  const club=await create('Community election');
  await batch(participants.slice(1),p=>p.accept(club));
  const takeover=await propose(1,club.id,'leadership',[members[1]]);
  await batch(participants.filter((_,i)=>i!==1),p=>p.accept(takeover));
  const order=[1,...shuffle(indexes.filter(i=>i!==0&&i!==1)),0];
  const ballots=await batch(order.slice(1),i=>vote(i,takeover));
  const monitor=await replica();
  await acceptAll(monitor,[club,takeover]);
  report.takeover=[];
  let count=1;
  for(const n of [Math.floor(size/10), Math.floor(size/3),half,quota,Math.floor(0.7*size)]) {
    await acceptAll(monitor,ballots.slice(count-1,n-1));
    count=n;
    const view=state(monitor,club.id),changed=view.leaders[0]===members[1];
    assert.equal(changed,n>=quota);
    assert.equal(view.proposals[0].yes,n);
    report.takeover.push({controlledEligibleKeys:n,changed});
    if (n===quota) {
      // A simulated device restored from an older snapshot signs the opposite
      // choice. Its key goes from decisive to spoiled. Test recovery separately.
      const clone=await replica(order[1]);
      await acceptAll(clone,[club,takeover]);
      const contrary=await clone.act({action:'vote',proposal:takeover.id,yes:false});
      const delayed=await replica();
      await acceptAll(delayed,monitor.records());
      assert.equal(state(delayed,club.id).leaders[0],members[1]);
      await delayed.accept(contrary);
      const after=state(delayed,club.id);
      assert.equal(after.leaders[0],members[0]);
      assert.equal(after.proposals[0].spoiled.length,1);
      await delayed.accept(ballots[half]);
      assert.equal(state(delayed,club.id).leaders[0],members[1]);
      report.lateConflict={originalSupport:n,afterConflict:after.proposals[0].yes,
        resultReversed:true,additionalHonestVotesToRestore:1};
    }
    // Repeat the same valid ballots against the half-vote boundary.
    if(n===half) {
      const replay=await acceptAll(monitor,Array.from({length:10000},(_,i)=>ballots[i%(half-1)]));
      assert(!replay.some(Boolean));
      assert.equal(state(monitor,club.id).proposals[0].yes,half);
      report.duplicates={attempted:replay.length,extraVotes:replay.filter(Boolean).length};
    }
  }
  console.error('Completed takeover thresholds for',size,'eligible keys, seed',seed);

  // Check both the creator and an independent receiver. A valid signature
  // from a v0.5 device cannot silently introduce a restricted electorate.
  const legacyCharter=(name,n)=>historicalRecord(people[0],members,{
    action:'create',author:members[0],name,format:'board',model:'founder',
    voters:members.slice(0,n).sort(),leaders:[members[0]]
  });
  await assert.rejects(create('Three founding voters',{voters:members.slice(0,3)}),/Every pinned member/);
  const closed=legacyCharter('Three founding voters',3);
  const restored=await createGovernance({identity:people[1],members,initial:[closed]});
  assert.equal(state(restored,closed.id).voters.length,3);
  assert.equal(state(restored,closed.id).legacyRestricted,true);
  assert.equal(await participants[1].accept(closed),false);
  assert(!participants[1].has(closed.id));
  assert.equal(state(participants[1],club.id).voters.length,size);
  report.foundingSafeguard={pinned:size,attemptedElectorate:3,restrictedCreationBlocked:true,
    signedDowngradeBlocked:true,retainedLegacyElectorate:state(restored,closed.id).voters.length,
    unaffectedElectorate:state(participants[1],club.id).voters.length};

  // Electorate packing: a quarter of the roster applies simultaneously during
  // a recall. Hundreds of applications alone must not change any denominator.
  const eligible=size*3/4;
  const admissions=legacyCharter('Admission rush',eligible);
  const restore=i=>createGovernance({identity:people[i],members,initial:[admissions]});
  const previousPeers=await batch(indexes,restore);
  const recall=await previousPeers[2].act({action:'propose',community:admissions.id,type:'leadership',value:[members[2]]});
  await batch(previousPeers.filter((_,i)=>i!==2),p=>p.accept(recall));
  const outsiders=indexes.slice(eligible);
  const applications=await batch(outsiders,i=>previousPeers[i].act({action:'apply',community:admissions.id}));
  const blocked=await batch(outsiders,async i=>{
    try {await previousPeers[i].act({action:'vote',proposal:recall.id,yes:false});return false;}catch(e){assert.match(e.message,/electorate/);return true;}
  });
  const audit=await restore(0);
  await acceptAll(audit,[recall,...applications]);
  const admissionState=state(audit,admissions.id);
  assert.equal(admissionState.applicants.length,outsiders.length);
  assert.equal(admissionState.voters.length,eligible);
  assert.equal(admissionState.proposals[0].needed,Math.floor(eligible/2)+1);
  assert(blocked.every(Boolean));
  report.packing={legacyArchive:true,applicants:outsiders.length,refusedVotes:blocked.length,
    eligibleBefore:eligible,eligibleAfter:admissionState.voters.length,needed:admissionState.proposals[0].needed};

  // Withhold 30% of the eligible keys (including the founder). Vary honest
  // attendance while maintaining the exact same frozen denominator.
  const majority=Math.floor(eligible/2)+1;
  const residents=shuffle(indexes.slice(1,eligible).filter(i=>i!==2));
  const honest=[2,...residents.slice(0,Math.floor(eligible*0.7)-1)];
  const votes=await batch(honest.slice(1),i=>previousPeers[i].act({action:'vote',proposal:recall.id,yes:true}));
  let previous=1;
  report.recall=[];
  for(const rate of [0.5,0.7,0.75,0.85,1]){
    const present=Math.floor(honest.length*rate);
    await acceptAll(audit,votes.slice(previous-1,present-1));
    previous=present;
    const view=state(audit,admissions.id);
    assert.equal(view.proposals[0].yes,present);
    assert.equal(view.leaders[0]===members[2],present>=majority);
    report.recall.push({supportersOnline:present,supportersTotal:honest.length,removed:present>=majority});
  }

  // Scrambled deliveries. One replica receives votes before their motion or
  // charter. A late second majority forces a contested round and a new ballot.
  const competing=await propose(3,club.id,'leadership',[members[3]]);
  await batch(participants.filter((_,i)=>i!==3),p=>p.accept(competing));
  const supporters=shuffle(indexes.filter(i=>i!==3)).slice(0,half);
  const other=await batch(supporters,i=>vote(i,competing));
  const branch1=[club,takeover,...ballots.slice(0,half)],branch2=[club,competing,...other];
  const views=await Promise.all([replica(),replica(),replica()]);
  await Promise.all([acceptAll(views[0],branch1),acceptAll(views[1],branch2),
    acceptAll(views[2],shuffle([...branch1,...branch2]))]);
  assert.equal(views[0].view()[0].leaders[0],members[1]);
  assert.equal(views[1].view()[0].leaders[0],members[3]);
  await Promise.all([acceptAll(views[0],branch2),acceptAll(views[1],branch1)]);
  for(const p of views) {
    assert.equal(p.view()[0].leaders[0],members[0]);
    assert(p.view()[0].proposals.every(x=>x.status==='contested'));
    assert.deepEqual(p.view(),views[0].view());
  }
  report.partition={locallyDifferentWinners:2,reconciledReplicas:views.length,
    contested:views[0].view()[0].proposals.length,priorLeaderRemains:true};
  const tampered=await replica();
  const changed=await batch(ballots.slice(0,1000),b=>tampered.accept({...b,yes:false}));
  const unrelated=await replica(0,Object.freeze(members.slice(0,-1)));
  const crossed=await batch(ballots.slice(0,1000),b=>unrelated.accept(b));
  assert(!changed.some(Boolean) && !crossed.some(Boolean));
  report.validation={changedChoicesRejected:changed.length,wrongGroupRejected:crossed.length};
  console.log(JSON.stringify(report,null,2));
}
