// Virtual TCP links, real identities, routing, signed posts and HAVE/WANT/EVENT.
// Usage: node bench/propagation.mjs [even peer count] [seed] [immediate|slow|serial] > run.json
import assert from 'node:assert/strict';
import { createPeer, newIdentity } from '../src/core.mjs';
import { createPlan, createRoutes, STEP } from '../src/routing.mjs';

const profile = process.argv[4] ?? 'immediate';
if (!['immediate','slow','serial'].includes(profile)) throw Error('Unknown profile.');
const slow = profile!=='immediate';
const count = Number(process.argv[2] ?? 3000), seed = Number(process.argv[3] ?? 17);
assert(Number.isSafeInteger(count) && count>=20 && count%2===0);
assert(Number.isSafeInteger(seed) && seed>0 && seed<=0xffffffff);
const quantum = 50, finish = 180000, room = 'runs';
let clock = 0, rng = seed, partition = false, duplicateStores = 0;
function rand(n) {
  rng = (Math.imul(rng,1664525)+1013904223)>>>0;
  return Math.floor(n*rng/4294967296);
}
function subset(list,n) {
  const a = [...list];
  for (let i=0; i<n; i++) {
    const j = i + rand(a.length-i);
    [a[i],a[j]] = [a[j],a[i]];
  }
  return a.slice(0,n);
}
const identities = [];
while (identities.length<count) {
  identities.push(...await Promise.all(Array.from({length:Math.min(100,count-identities.length)},newIdentity)));
}
identities.sort((a,b)=>a.id<b.id?-1:1);
const ids = Object.freeze(identities.map(p=>p.id)), plan = createPlan(ids,'stress/'+seed);
const rooms = [{id:room,members:ids}], index = new Map(ids.map((id,i)=>[id,i]));
const agents = ids.map((id,i)=>({
  id,i, live:true, dialing:new Map(), generation:0, side:Number(i>=count/2), links:new Map(), router:createRoutes(plan,id), targets:new Set()
}));
const pending = new Map();
const edges = new Map(), queue = new Map(), readings = [], messages = new Map(), cuts = [];
const traffic = {HAVE:0,WANT:0,EVENT:0,staleFrames:0,opened:0,refused:0,offlineTransitions:0,returns:0};
const reachable = (a,b) => a.live && b.live && (!partition || a.side===b.side);
const keyOf = (a,b) => Math.min(a.i,b.i)*count+Math.max(a.i,b.i);
function unlink(edge) {
  const {key,a,b} = edge;
  a.links.delete(b.id); b.links.delete(a.id); edges.delete(key);
}
function send(a,id,frame) {
  const edge = a.links.get(id);
  if (!edge) return false;
  const at = clock+edge.latency;
  if (!queue.has(at)) queue.set(at,[]);
  queue.get(at).push({edge,src:a,dst:agents[index.get(id)],frame});
  traffic[frame.type]++;
  return true;
}
for (let i=0; i<count; i+=100) {
  await Promise.all(agents.slice(i,i+100).map(async a=>{
    a.peer = await createPeer({
      identity:identities[a.i], rooms, now:()=>clock, neighbours:()=>a.links.keys(),
      send:(id,frame)=>send(a,id,frame),
      onError(error){throw error;},
      onEvent(event,source) {
        const m = messages.get(event.id);
        if (source===null) return;
        assert(m && m.event.signature===event.signature,'altered or unknown event');
        if (m.at[a.i]>=0) duplicateStores++;
        m.at[a.i]=clock;
      }
    });
  }));
}
function flip(a,live) {
  if (a.live===live) return;
  a.live=live;
  if (live) traffic.returns++;
  else {
    traffic.offlineTransitions++;
    for (const edge of a.links.values()) unlink(edge);
    for (const probe of a.dialing.values()) probe.cancelled=true;
    a.dialing.clear();
    a.generation++;
    for (const m of messages.values()) if (clock-m.start<=5000) m.stayed.delete(a.i);
    a.router.reset(); a.targets.clear();
  }
}
function connect(a,b) {
  const key = keyOf(a,b);
  // Edge delays are independent of the churn PRNG. Each strategy encounters
  // identical delays for the same pair, the same outages and the same writers.
  const delay = Math.imul(key ^ seed, 0x9e3779b1) >>> 0;
  const edge = {key,a,b,latency:quantum*(1+(delay>>>8)%3)};
  edges.set(key,edge); a.links.set(b.id,edge); b.links.set(a.id,edge);
  a.router.up(b.id); b.router.up(a.id); traffic.opened++;
  a.peer.sync(b.id); b.peer.sync(a.id);
}
function resolveDials() {
  const due = pending.get(clock);
  if (!due) return;
  pending.delete(clock);
  for (const probe of due) {
    const {a,b,ok,generation} = probe;
    if (probe.cancelled) continue;
    a.dialing.delete(b.id);
    if (a.links.has(b.id)) continue;
    if (!ok || !reachable(a,b) || generation!==b.generation) {
      a.router.failed(b.id,clock); traffic.refused++;
    } else if (a.targets.has(b.id)) connect(a,b);
  }
}
function updateLinks() {
  // The planner only sees local links and past failed attempts. The simulated
  // transport checks reachability after a dial, never as a selection oracle.
  for (const a of agents) if (a.live) a.targets = a.router.targets(clock,a.links);
  for (const edge of edges.values()) {
    const {a,b} = edge;
    if (!reachable(a,b) || (!a.targets.has(b.id) && !b.targets.has(a.id))) unlink(edge);
  }
  for (const a of agents) if (a.live) for (const id of a.targets) {
    if (a.links.has(id) || a.dialing.has(id)) continue;
    const b = agents[index.get(id)], ok = reachable(a,b);
    if (slow) {
      // Serial control withholds pending probe age from the planner. It must
      // wait out a failed dial before trying the next candidate.
      if (profile!=='serial') a.router.begin(id,clock);
      const when = clock + (ok ? 250 : 5000);
      const probe = {a,b,ok,generation:b.generation};
      if (!pending.has(when)) pending.set(when,[]);
      pending.get(when).push(probe);
      a.dialing.set(id,probe);
    } else if (!ok) {
      a.router.failed(id,clock); traffic.refused++;
    } else connect(a,b);
  }
}
async function deliver() {
  const batch = queue.get(clock);
  if (!batch) return;
  queue.delete(clock);
  const tasks = [];
  for (const {edge,src,dst,frame} of batch) {
    if (edges.get(edge.key)!==edge) { traffic.staleFrames++; continue; }
    tasks.push(dst.peer.receive(src.id,frame));
    if (tasks.length>=512) { await Promise.all(tasks); tasks.length=0; }
  }
  await Promise.all(tasks);
}
async function post(phase,author,waitUntil=clock) {
  const event = await author.peer.post(room,'Sample '+messages.size+' at '+clock);
  const at = new Int32Array(count).fill(-1);
  at[author.i] = clock;
  const stayed = new Set(agents.filter(p=>p.live && p!==author).map(p=>p.i));
  messages.set(event.id,{phase,author:author.i,event,start:clock,waitUntil,at,stayed});
}
function sample() {
  let online=0, isolated=0, maxDegree=0, received=0;
  for (const a of agents) if (a.live) {
    online++;
    if (!a.links.size) isolated++;
    maxDegree=Math.max(maxDegree,a.links.size);
  }
  for (const m of messages.values()) for (const t of m.at) if (t>=0) received++;
  readings.push({s:clock/1000,online,links:edges.size,isolated,maxDegree,posts:messages.size,received});
}
const offline = Math.floor(count/4), swap = Math.floor(count/20);
const pickOnline = ()=>subset(agents.filter(a=>a.live),1)[0];
let absent;
for (clock=0;clock<=finish;clock+=quantum) {
  const s = clock/1000;
  if (s===16) for (const a of subset(agents,offline)) flip(a,false);
  if (s>=18 && s<=76 && !(s%2)) {
    const leaving = subset(agents.filter(a=>a.live),swap);
    const joining = subset(agents.filter(a=>!a.live),swap);
    for (const a of leaving) flip(a,false);
    for (const a of joining) flip(a,true);
  }
  if (s===78) for (const a of agents) flip(a,a.i%2===0);
  if (s===96) for (const a of agents) flip(a,true);
  if (s===110) partition=true;
  if (s===135) {
    for (const m of messages.values()) if (m.phase==='split') {
      let reached=0;
      for (const a of agents) if (m.at[a.i]>=0) {
        assert.equal(a.side,agents[m.author].side,'partition crossed');
        reached++;
      }
      cuts.push({postAt:m.start/1000,reached,eligible:count/2});
    }
    partition=false;
  }
  if (s===164) flip(absent,true);
  if (slow) resolveDials();
  if (clock%STEP===0) updateLinks();
  await deliver();
  if ([3,7,11].includes(s)) await post('steady',pickOnline());
  if ([18,25,32,39,46,53,60,67,74].includes(s)) await post('churn',pickOnline());
  if (s===79 || s===89) await post('half',pickOnline(),96000);
  if (s===85) await post('offline writer',agents[1],96000);
  if (s===112 || s===125) await post('split',agents[s===112?0:count-1],135000);
  if (slow && s===145) {
    for (const author of subset(agents,12)) await post('burst',author);
  }
  if (s===155) {
    absent=pickOnline();
    await post('immediate disconnect',absent,164000);
    flip(absent,false); // no packet can arrive before this writer leaves
  }
  if (Number.isInteger(s)) sample();
}
function percentile(values,p) {
  return values.length ? values.slice().sort((a,b)=>a-b)[Math.ceil(values.length*p)-1] : null;
}
const posts = [], all = [];
for (const m of messages.values()) {
  const delays = [], regular = [];
  for (const a of agents) if (a.i!==m.author && m.at[a.i]>=0) {
    const delay = m.at[a.i]-m.start;
    delays.push(delay); all.push(delay);
    if (m.stayed.has(a.i)) regular.push(delay);
  }
  const last = delays.length===count-1?Math.max(...delays):null;
  posts.push({phase:m.phase,s:m.start/1000,delivered:delays.length,eligible:count-1,
    stayed:m.stayed.size,by5s:regular.filter(d=>d<=5000).length,by5sAll:delays.filter(d=>d<=5000).length,
    p50ms:percentile(delays,.5),p95ms:percentile(delays,.95),lastMs:last,
    afterRecoveryMs:m.waitUntil>m.start && last!=null ? last-(m.waitUntil-m.start):null});
}
const expected = messages.size*(count-1);
const result={count,seed,profile,seconds:finish/1000,traffic,expected,received:all.length,duplicateStores,
  p50ms:percentile(all,.50),p95ms:percentile(all,.95),p99ms:percentile(all,.99),cuts,posts,readings};
console.log(JSON.stringify(result,null,2));
if (duplicateStores || all.length!==expected) process.exitCode=1;
