// Policy experiment only. No messages, real group keys or network traffic.
// Everyone in the group knows the same list of volunteers for this period.
// For each selected post they can independently compute a few places to ask.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const seed=Number(process.argv[2]??121);
assert(Number.isSafeInteger(seed)&&seed>0);
const people=3000, posts=500, volunteers=300, cap=8;
const pool=Array.from({length:volunteers},(_,i)=>i);
const score=(kind,post,id)=>createHash('sha256')
  .update(JSON.stringify([seed,kind,post,id])).digest().readUInt32BE();
const order=(kind,post,members)=>members.map(id=>[id,score(kind,post,id)])
  .sort((a,b)=>b[1]-a[1]||a[0]-b[0]).map(([id])=>id);
const shuffled=order('outage',0,pool);
const asleep=new Set(shuffled.slice(0,60));
const left=new Set(shuffled.slice(60,90));
const newcomers=Array.from({length:left.size},(_,i)=>volunteers+i);
const changedPool=pool.filter(id=>!left.has(id)).concat(newcomers);
// Same candidate orders across all copy counts and outage patterns.
const shortlist=members=>Array.from({length:posts},(_,post)=>order('post',post,members).slice(0,5));
const original=shortlist(pool), changed=shortlist(changedPool);
const cases=[];
for (const [targets,policy] of [[1,'arrival'],[3,'arrival'],[5,'arrival'],[5,'rounds']]) {
  const loads=new Map();
  const copies=Array.from({length:posts},()=>new Set());
  function offer(post,rank){
    const id=original[post][rank],used=loads.get(id)??0;
    if(used===cap)return;
    loads.set(id,used+1);
    copies[post].add(id);
  }
  if(policy==='arrival'){
    for(let post=0;post<posts;post++)for(let i=0;i<targets;i++)offer(post,i);
  }else{
    // Batch comparison only. Give every post a first attempt before seconds.
    for(let i=0;i<targets;i++)for(let post=0;post<posts;post++)offer(post,i);
  }
  const scenarios=[];
  for(const mode of ['available','20% offline','20% offline, 10% withdrew','new roster','all volunteers offline']) {
    let recovered=0,available=0,asked=0;
    const withdrawn=mode.includes('withdrew')||mode==='new roster';
    const online=id=>mode!=='all volunteers offline'&&(mode==='available'||!asleep.has(id))&&(!withdrawn||!left.has(id));
    for(const [post,kept] of copies.entries()) {
      const candidates=(mode==='new roster'?changed:original)[post].slice(0,targets);
      if([...kept].some(online))available++;
      for(const id of candidates) {
        if(withdrawn&&left.has(id))continue;
        asked++;
        if(online(id)&&kept.has(id)){recovered++;break;}
      }
    }
    assert(recovered<=available&&asked<=posts*targets);
    if(mode!=='new roster')assert.equal(recovered,available);
    if(mode==='all volunteers offline')assert.equal(recovered,0);
    scenarios.push({mode,available,recovered,asked});
  }
  const stored=copies.reduce((sum,r)=>sum+r.size,0);
  assert.equal(stored,[...loads.values()].reduce((sum,n)=>sum+n,0));
  const highestLoad=Math.max(...loads.values());
  assert(highestLoad<=cap);
  cases.push({targets,policy,stored,highestLoad,refused:targets*posts-stored,scenarios});
}
console.log(JSON.stringify({seed,people,volunteers,posts,cap,cases},null,2));
