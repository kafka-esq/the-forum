// Pure policy experiment. No client imports this file. Events stand for already
// authenticated inputs. One space, one subject and one grant per projection.
import assert from 'node:assert/strict';

const grant = {
  id: 'grant-7', room: 'workshop', expires: 480,
  deputies: [10, 11, 12], reviewers: [20, 21]
};
const subject = 12, reporter = 30, cap = 60;
const member = id => Number.isInteger(id) && id >= 0 && id < 3000;
function event(by, changes = {}) {
  return {type:'pause', by, grant:grant.id, room:grant.room, subject, reporter,
    incident:'one', reason:'harassment', start:20, ...changes};
}
function paused(events, now) {
  if (now >= grant.expires) return false;
  const proposals = new Map();
  for (const e of events) {
    if (e.grant !== grant.id || e.room !== grant.room || e.subject !== subject ||
        !member(e.by) || e.by === subject || e.by === reporter) continue;
    // An independent release closes this subject's emergency slot, even if
    // the release arrives before either endorsement.
    if (e.type === 'release' && grant.reviewers.includes(e.by)) return false;
    if (e.type !== 'pause' || !grant.deputies.includes(e.by) || e.reporter !== reporter ||
        e.reason !== 'harassment' || !Number.isSafeInteger(e.start) ||
        e.start < 0 || e.start > now) continue;
    const key = JSON.stringify([e.incident,e.reason,e.start]);
    if (!proposals.has(key)) proposals.set(key,{start:e.start, voters:new Set()});
    proposals.get(key).voters.add(e.by);
  }
  // Retain the first qualified deadline after expiry. Discarding old decisions
  // would let a duplicate or a second proposal restart the clock.
  let first = Infinity;
  for (const p of proposals.values()) if (p.voters.size >= 2) first = Math.min(first,p.start);
  return first !== Infinity && now < first + cap;
}
const a = event(10), b = event(11), release = event(20,{type:'release'});
const reports = Array.from({length: 3000}, (_,i) => event(i,{type:'report'}));
assert.equal(paused([...reports, a, a],21),false);
for (const bad of [event(9),event(subject),event(reporter),event(11,{reporter:11}),
    event(11,{start:21}),event(11,{room:'elsewhere'}),event(11,{grant:'old'}),
    event(11,{incident:'two'}),event(11,{type:'ban'}),event(11,{reason:'dissent'})]) {
  assert.equal(paused([a,bad],21),false);
}
const retry = [10,11].map(by => event(by,{start:79,incident:'two'}));
assert.equal(paused([a,b],19),false);
assert.equal(paused([a,b,...retry],79),true);
assert.equal(paused([a,b,...retry],80),false);
assert.equal(paused([a,b,event(10,{type:'release'})],21),true);
assert.equal(paused([a,b,release],21),false);
assert.equal(paused([10,11].map(by=>event(by,{start:479})),480),false);

// Simulate every arrival order, a partition with one deputy on each side,
// replays, late independent review and a second attempt on the same subject.
function* orders(items) {
  if (!items.length) { yield []; return; }
  for (let i=0;i<items.length;i++) {
    for (const rest of orders(items.filter((_,j)=>i!==j))) yield [items[i],...rest];
  }
}
let runs = 0;
for (const log of orders([a,b,a,...retry,release])) {
  const left = log.filter(x=>x.by===10), right = log.filter(x=>x.by===11);
  assert.equal(paused(left,79) || paused(right,79),false);
  const joined = log.filter(x=>x.type !== 'release');
  assert.equal(paused(joined,79),true);
  assert.equal(paused(joined,80),false);
  assert.equal(paused(log,79),false);
  runs++;
}
assert.equal(runs,720);
// A branch missing the earlier decision can temporarily disagree.
assert.equal(paused(retry,85),true);
assert.equal(paused([...retry,a,b],85),false);
console.log('3000 report records alone plus one duplicated endorsement produced no pause.');
console.log(runs,'delivery permutations passed. A stale branch disagreed until sync.');

// A counterexample, not an estimate. The leader always wants a pause.
// In these invented cases a separate appeal panel upholds only one of five.
const cases = Array.from({length:5},(_,i)=>({leader:true, appeal:i===0}));
const agree = (rule,who) => cases.filter(c => rule(c)===c[who]).length;
const copy = c => c.leader, dissent = c => c.appeal;
const matches = [copy,dissent].map(rule=>['leader','appeal'].map(w=>agree(rule,w)));
assert.deepEqual(matches,[[5,1],[1,5]]);
console.log('Matches out of five [leader, appeal panel] for two deputies:',matches);
