// Deterministic policy stress test. Public delivery is a workload generator,
// not a network benchmark. See propagation.mjs for a separate link simulation.
import assert from 'node:assert/strict';
import { createMemory, DAY } from '../src/memory.mjs';
import { createPlan } from '../src/routing.mjs';

const seed = Number(process.argv[2] ?? 42);
const size = Number(process.argv[3] ?? 3000);
assert(Number.isInteger(size) && size >= 60 && size % 6 === 0);
let randomState = seed >>> 0;
const random = () => ((randomState = (Math.imul(1664525,randomState) + 1013904223) >>> 0) / 2**32);
const pick = list => list[Math.floor(random() * list.length)];
const n = 60;
let clock = 1_800_000_000_000;
const now = () => clock;
const patterns = ['passive','occasional','returning','collectors','social','filters'];
const ids = Array.from({length:size},(_,i) => 'p' + String(i).padStart(5,'0'));
const plan = createPlan(ids,'memory-test-'+seed);
const peers = ids.map((id,i) => ({id, kind:patterns[i%6], m:createMemory({me:id,now}),
  i, online:true, last:-1, neighbours:new Set(), saved:new Set(), hidden:new Set(), actions:0}));
const byId = new Map(peers.map(p => [p.id,p]));
const events = new Map(), days = [];
const report = {seed, size, days:n+1, sessions:0, missedVisits:0, disconnects:0, returns:0, actions:{}, evictions:0,
  delivered:0, recall:{}, samples:[], cohorts:[]};

function action(p,action,id) {
  p.m.act({action,id});
  if (action==='save') p.saved.add(id);
  if (action==='hide') p.hidden.add(id);
  report.actions[action] = (report.actions[action] ?? 0) + 1;
  p.actions++;
}

function emit(id,author,room='gear',parent=null) {
  const event = {id, author, room, parent, time:clock, content:'Sample public text for ' + id};
  events.set(id,event);
  days.at(-1).push(event);
}
function deliver(p,e) {
  if (!p.m.has(e.id)) {
    p.m.track(e);
    report.delivered++;
  }
}
function copies(id) { return peers.filter(p => p.m.has(id)).length; }

function connect(day) {
  for (const p of peers) {
    // Everyone attends the initial event. Later attendance varies by cohort.
    const present = !day || random() < [0.72,0.41,0.86,0.78,0.93,0.64][p.i%6];
    if (present !== p.online) report[present?'returns':'disconnects']++;
    p.online = present;
    p.neighbours.clear();
  }
  // Model the two rings after detours settle. Only use these links for recall.
  for (const ring of plan.rings(now())) {
    for (const p of peers) {
      if (!p.online) continue;
      let q = byId.get(ring.get(p.id));
      while (!q.online) q = byId.get(ring.get(q.id));
      p.neighbours.add(q);
      q.neighbours.add(p);
    }
  }
}

for (let day=0; day<=n; day++,clock+=DAY) {
  connect(day);
  const active = peers.filter(p => p.online);
  const posters = active.filter(p => p.kind==='social');
  days.push([]);
  if (!day) {
    emit('festival',ids[4]);
    emit('guide',ids[10]);
    emit('bulletin',ids[17]);
    emit('local',ids[17],'runs');
  }
  emit('gear-'+day,pick(posters).id);
  emit('runs-'+day,pick(posters).id,'runs');
  if (day % 2 === 0) emit('answer-'+day,pick(posters).id,'gear','gear-'+day);
  if (day===35) {
    const author = pick(active.filter(p => p.m.has('festival')));
    emit('return',author.id,'gear','festival');
  }

  // Time passes for offline caches too. Do not supply a vanished copy when
  // catching up. The daily seven-day window models a healthy connected group.
  for (const p of peers) {
    const evict = p.m.expiring();
    for (const id of evict) {
      assert.notEqual(events.get(id).author,p.id);
      assert(!p.saved.has(id));
    }
    p.m.drop(evict);
    report.evictions+=evict.length;
    if (!p.online) continue;
    for (let d=Math.max(day-6,p.last+1); d<=day; d++) {
      for (const event of days[d]) deliver(p,event);
    }
    p.last = day;
  }
  // Frozen start-of-round holdings prevent a favourable iteration order from
  // turning one neighbour lookup into a network-wide search.
  if (day>=35 && day<=41) {
    const recover = [];
    let need = 0;
    for (const p of active) {
      if (!p.m.has('return') || p.m.has('festival')) continue;
      assert(p.m.wants('festival'));
      need++;
      if ([...p.neighbours].some(q => q.m.has('festival'))) recover.push(p);
    }
    report.recall[day] = {need, recovered:recover.length};
    for (const p of recover) deliver(p,events.get('festival'));
  }
  let visible = 0, topFive = 0, distinct = new Set();
  for (const p of active) {
    const {kind,m} = p;
    const {feed} = m.view();
    report.sessions++;
    const first = feed.slice(0,5);
    for (const card of feed) {
      assert(!p.hidden.has(card.id));
      assert(card.available && m.has(card.id));
    }
    distinct.add(first.map(c=>c.id).join(','));
    if (feed.some(c=>c.id==='festival')) visible++;
    if (first.some(c=>c.id==='festival')) topFive++;

    if (kind==='occasional' && random()<0.45) action(p,'open',pick(first).id);
    if (kind==='returning' && day<=20 && day%3===0) {
      if (m.has('festival')) action(p,'open','festival');
      else report.missedVisits++;
    }
    if (kind==='collectors') {
      if (!day) action(p,'save','guide');
      if (random()<0.13) action(p,'save',pick(first).id);
    }
    if (kind==='social') {
      if (!day) action(p,'trust','bulletin');
      if (day>=10 && m.view().trusted.length) action(p,'untrust','bulletin');
      if (random()<0.7) action(p,'open',pick(first).id);
    }
    if (kind==='filters') {
      if (!day) action(p,'hide','festival');
      if (random()<0.25) action(p,'hide',pick(first).id);
    }
    if (!day) {
      const f = m.view().feed.concat(m.view().hidden);
      assert.equal(f.find(c=>c.id==='bulletin').trusted,kind==='social');
      assert.equal(f.find(c=>c.id==='local').trusted,false);
    }
    if (day>=10 && kind==='social') assert.equal(m.view().trusted.length,0);
  }
  if ([0,6,7,14,21,34,35,36,37,41,42,60].includes(day))
    report.samples.push({day,online:active.length,festival:copies('festival'),guide:copies('guide'),
      visible,topFive,distinctTopFives:distinct.size});
  if (day%10===0) console.error('seed',seed,'day',day,'sessions',report.sessions);
}

report.events = events.size;
let kept = 0, seen = 0;
for (const kind of patterns) {
  const group = peers.filter(p=>p.kind===kind);
  const row = {kind, peers:group.length, actions:0, kept:0, seen:0, saved:0, hidden:0, festival:0, guide:0};
  for (const p of group) {
    row.actions+=p.actions;
    row.saved+=p.saved.size;
    row.hidden+=p.hidden.size;
    row.festival+=Number(p.m.has('festival'));
    row.guide+=Number(p.m.has('guide'));
    for (const event of events.values()) {
      if (event.author===p.id || p.saved.has(event.id)) assert(p.m.has(event.id));
      row.seen+=Number(!!p.m.get(event.id));
      row.kept+=Number(p.m.has(event.id));
    }
  }
  kept+=row.kept;
  seen+=row.seen;
  report.cohorts.push(row);
}
assert.equal(report.delivered-report.evictions,kept);
report.final = {kept,seen,percentFewerBodies:+((1-kept/seen)*100).toFixed(2)};
console.log(JSON.stringify(report,null,2));
