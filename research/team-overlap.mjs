// One selected row could tell one local volunteer about the attempt.
// Overlap means both selected one shared live route. No delivery is simulated.
import assert from 'node:assert/strict';
import nacl from 'tweetnacl';
import {helperLinks} from './helper-links.mjs';

const client=helperLinks({digest:nacl.hash}), pairs=1500;
let seed;
function pick(n){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed/2**32*n);}
function shuffle(rows){
  for(let i=rows.length-1;i>0;i--){const j=pick(i+1);[rows[i],rows[j]]=[rows[j],rows[i]];}
}
// A friend reads the shorter list accurately on an existing private call.
// Skip local duplicates. Hidden IDs are only used to score the choices.
function compare(a,b,s){
  for(const row of a){
    const same=o=>o.number===row.number;
    if(a.filter(same).length!==1)continue;
    s.read++;
    const hits=b.filter(same);
    if(hits.length===1)return [[row],hits];
  }
  return [[],[]];
}
function run(scenario,common){
  seed=247;
  const counter=()=>({overlap:0,exposed:0,stopped:0});
  const first=counter(),three=counter(),ordered=counter(),orderedThree=counter();
  const compared={...counter(),read:0},orderedCompare={...counter(),read:0};
  const key=n=>String(n).padStart(42,'A')+'A';
  for(let i=0;i<pairs;i++){
    const [left,right]=[2+pick(5),2+pick(5)].sort((a,b)=>a-b);
    const row=id=>({id,number:client.routeNumber((16*i+id+1).toString(16).padStart(32,'0'))});
    const a=Array.from({length:left},(_,j)=>row(j));
    const b=Array.from({length:right},(_,j)=>row(j<common?j:left+j));
    // Forced display ambiguity. Do not infer frequency from these cases.
    if(scenario==='duplicate')a[1].number=a[0].number;
    if(scenario==='lookalike')b[0].number=a[0].number;
    shuffle(a);shuffle(b);
    // Withdrawal after review, known before submission. Discard each
    // affected selection in full. Never silently substitute a route.
    function score(choices,s){
      const [x,y]=choices.map(rows=>{
        if(scenario!=='withdrawn'||!rows.some(r=>r.id===0))return rows;
        s.stopped++;return [];
      });
      s.exposed+=x.length+y.length;
      if(x.some(u=>y.some(v=>u.id===v.id)))s.overlap++;
    }
    score([a.slice(0,1),b.slice(0,1)],first);
    score([a.slice(0,3),b.slice(0,3)],three);
    score(compare(a,b,compared),compared);
    const x=client.routeOrder(key(2*i),key(2*i+1),a);
    const y=client.routeOrder(key(2*i+1),key(2*i),b);
    score([x.slice(0,1),y.slice(0,1)],ordered);
    score([x.slice(0,3),y.slice(0,3)],orderedThree);
    score(compare(x,y,orderedCompare),orderedCompare);
  }
  assert.ok(first.overlap<=three.overlap&&three.exposed<=pairs*6);
  assert.ok(compared.exposed<=pairs*2&&compared.read<=pairs*6);
  assert.ok(ordered.overlap<=orderedThree.overlap);
  assert.ok(orderedCompare.exposed<=pairs*2&&orderedCompare.read<=pairs*6);
  if(!common||scenario==='withdrawn')
    for(const s of [first,three,compared,ordered,orderedThree,orderedCompare])assert.equal(s.overlap,0);
  if(scenario==='duplicate')assert.equal(compared.overlap,0);
  if(scenario==='lookalike')assert.ok(compared.exposed>0);
  if(scenario==='withdrawn')assert.ok(compared.stopped>0);
  if(scenario==='one')assert.ok(compared.overlap>three.overlap);
  if(scenario==='duplicate')assert.equal(orderedCompare.overlap,0);
  if(scenario==='lookalike')assert.ok(orderedCompare.exposed>0);
  console.log(JSON.stringify({scenario,pairs,first,three,compared,ordered,orderedThree,orderedCompare}));
}
run('none',0);run('one',1);run('two',2);run('withdrawn',1);run('duplicate',1);run('lookalike',0);
client.close();
