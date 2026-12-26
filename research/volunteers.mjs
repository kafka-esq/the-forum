// Policy model only. No messages, account keys or changes to the client.
// Each record is evaluated as a potential target in a separate dispute.
import assert from 'node:assert/strict';

const volunteers=300, records=500, copies=3, cap=8, trials=30;
const pool=Array.from({length:volunteers},(_,i)=>i);
const policies=['bestHistory','draw','separateCircles'];
function random(seed) {
  // Reproducible sampling for the simulation only.
  let state=seed;
  return ()=>{
    state^=state<<13;state^=state>>>17;state^=state<<5;
    return (state>>>0)/4294967296;
  };
}
function shuffle(roll) {
  const shuffled=pool.slice();
  for(let i=shuffled.length-1;i>0;i--){
    const j=Math.floor(roll()*(i+1));
    [shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];
  }
  return shuffled;
}
function environment(seed){
  const roll=random(seed);
  const score=pool.map(()=>Array.from({length:20},()=>Number(roll()<0.8)).reduce((a,b)=>a+b));
  const offline=new Set(shuffle(roll).slice(0,60));
  // Keep tie-breaking, candidate order, outage and history paired across runs.
  const draws=Array.from({length:records},()=>shuffle(roll));
  return {score,offline,draws};
}
function measure({score,offline,draws},coalition,perfect,policy){
  const observed=score.map((n,i)=>perfect&&coalition.has(i)?20:n);
  const load=pool.map(()=>0);
  const tally={slots:0,controlled:0,ordinaryLoss:0,extraLoss:0};
  for(const order of draws){
    const candidates=policy==='bestHistory'?
      order.slice().sort((a,b)=>observed[b]-observed[a]):order;
    const chosen=[], circles=new Set();
    for(const member of candidates){
      const circle=Math.floor(member/30);
      if(load[member]>=cap||(policy==='separateCircles'&&circles.has(circle)))continue;
      chosen.push(member);
      circles.add(circle);
      load[member]++;
      if(chosen.length===copies)break;
    }
    assert.equal(new Set(chosen).size,copies);
    if(policy==='separateCircles')assert.equal(circles.size,copies);
    const aligned=chosen.filter(id=>coalition.has(id));
    tally.slots+=aligned.length;
    if(aligned.length===copies)tally.controlled++;
    const reachable=chosen.filter(id=>!offline.has(id));
    if(!reachable.length)tally.ordinaryLoss++;
    else if(reachable.every(id=>coalition.has(id)))tally.extraLoss++;
  }
  assert.equal(load.reduce((n,v)=>n+v,0),records*copies);
  assert(Math.max(...load)<=cap);
  assert(tally.ordinaryLoss+tally.extraLoss<=records);
  return tally;
}
function sum(rows){
  return Object.fromEntries(Object.keys(rows[0]).map(k=>[k,rows.reduce((n,v)=>n+v[k],0)]));
}
const samples=Array.from({length:trials},(_,i)=>environment(121+i));
const together=new Set(pool.slice(0,30));
const dispersed=new Set(pool.filter(id=>id%10===0));
assert.equal(together.size,dispersed.size);
const results=[];
for(const policy of policies){
  const baseline=measure(samples[0],new Set(),false,policy);
  assert.equal(baseline.controlled+baseline.extraLoss,0);
  const everybody=measure(samples[0],new Set(pool),false,policy);
  assert.equal(everybody.ordinaryLoss+everybody.extraLoss,records);
  for(const [alignment,coalition] of [['together',together],['dispersed',dispersed]]){
    const run=perfect=>sum(samples.map(sample=>measure(sample,coalition,perfect,policy)));
    const normal=run(false), reliable=run(true);
    if(policy!=='bestHistory')assert.deepEqual(normal,reliable);
    if(policy==='separateCircles'&&alignment==='together')assert.equal(reliable.controlled,0);
    results.push({policy,alignment,normal,reliable});
  }
}
console.log(JSON.stringify({trials,volunteers,records,copies,cap,results},null,2));
