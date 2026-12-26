// A finite backlog at ONE returning reviewer. Synthetic tokens only.
// Inputs are already authorized, conflict checked and delivered with consent.
// One slot reads one statement. No finding, sanction or trust score exists.
import assert from 'node:assert/strict';

const group = 'club', room = 'repairs';
const report = (by,post,id) => ({kind:'report',group,room,by,post,id});
const appeal = (by,decision,id) => ({kind:'appeal',group,room,by,decision,id});
const key = (...parts) => JSON.stringify(parts);

function batches(items, identify) {
  const queues = new Map();
  for (const item of items) {
    const k = identify(item);
    if (!queues.has(k)) queues.set(k,[]);
    queues.get(k).push(item);
  }
  return [...queues.values()];
}

// Every nonempty queue gets one turn per round, oldest first within a queue.
// Only retain active queues for the next pass.
function rotate(queues) {
  const order = [];
  for (let i=0; queues.length; i++) {
    const more = [];
    for (const queue of queues) {
      order.push(queue[i]);
      if (queue.length > i+1) more.push(queue);
    }
    queues = more;
  }
  return order;
}

// Alternate which principle selects the next unread report. A statement
// already picked on one list costs no further attention on either list.
function alternate(left,right) {
  const seen = new Set();
  const next = [0,0];
  for (let i=0; i<left.length; i++) {
    const side = i%2, list = side ? right : left;
    while (seen.has(list[next[side]])) next[side]++;
    seen.add(list[next[side]++]);
  }
  return [...seen];
}

function schedule(input, policy) {
  // A statement ID stands for a validated, immutable record. Different
  // accounts can submit separate statements about the same event.
  const distinct = batches(input,s => key(s.group,s.room,s.kind,s.by,s.id)).map(q=>q[0]);
  if (policy==='arrival') return distinct;
  const requests = distinct.filter(s=>s.kind==='report');
  const appeals = distinct.filter(s=>s.kind==='appeal');
  const cases = batches(requests,s=>key(s.group,s.room,s.post));
  // Taking turns by case also takes turns between people on each case.
  const inside = cases.map(q=>rotate(batches(q,s=>s.by)));
  const byCase = rotate(inside);
  let reports;
  if (policy==='cases') reports = byCase;
  else if (policy==='openers') {
    const byFirstReporter = batches(inside,q=>q[0].by);
    reports = rotate(rotate(byFirstReporter));
  } else {
    assert.equal(policy,'alternating');
    reports = alternate(byCase,rotate(batches(requests,s=>s.by)));
  }
  const challenges = rotate(batches(appeals,s=>key(s.group,s.room,s.decision)));
  const result = [];
  let r=0,a=0;
  while (r<reports.length || a<challenges.length) {
    // Reserve the first turn in four for an appeal. Share spare turns.
    if (a<challenges.length && (result.length%4===0 || r===reports.length))
      result.push(challenges[a++]);
    else result.push(reports[r++]);
  }
  return result;
}

const policies = ['arrival','cases','openers','alternating'];
const count = 3000;
const help = report('member','another-post','help');
const challenge = appeal('appellant','another-decision','appeal');
const rows = [];
function trial(label,backlog,request=help) {
  const input = [...backlog,request,challenge];
  const row = {label};
  for (const policy of policies) {
    const order = schedule(input,policy);
    assert.equal(order.length,input.length);
    assert.deepEqual(new Set(order),new Set(input));
    // Network retries, including late retries, buy no extra turns.
    assert.deepEqual(schedule([...input,...input.toReversed()],policy),order);
    row[policy]=[order.indexOf(request)+1,order.indexOf(challenge)+1];
  }
  rows.push(row);
  return row;
}

const swarm = (people,posts) => Array.from({length:count},(_,i)=>
  report(i%people,i%posts,i));
const pile = trial('3000 accounts, one post',swarm(count,1));
assert.deepEqual(pile.arrival,[3001,3002]);
assert.deepEqual(pile.cases,[3,1]);
const witness = report('member',0,'help');
const repeats = trial('one account, same post as member',swarm(1,1),witness);
assert.deepEqual(repeats.cases,[3,1]);
const one = trial('one account, 3000 posts',swarm(1,count));
assert.deepEqual(one.cases,[3002,1]);
assert.deepEqual(one.openers,[3,1]);
const thirty = trial('30 accounts, 3000 posts',swarm(30,count));
assert.deepEqual(thirty.openers,[32,1]);
const many = trial('3000 accounts, 3000 posts',swarm(count,count));
assert.deepEqual(many.openers,[3002,1]);
// A case can be opened early while a later witness on it remains unheard.
const same = trial('3000 accounts, same post as member',swarm(count,1),witness);
assert.deepEqual(same.openers,[3002,1]);
// Does the responder get penalized for someone else opening their case first?
// A single opener who also starts 2,999 other cases puts the same-post
// witness behind those cases in all schedules based on case opening.
const preempted = trial('one account opened every case, member corroborates the first',
  swarm(1,count),witness);
assert.deepEqual(preempted.openers,[3002,1]);
const manyAppeals = Array.from({length:count},(_,i)=>appeal(i,i,i));
const contested = trial('3000 distinct eligible appeals',manyAppeals);
assert.deepEqual(contested.openers,[2,3002]);
const mixed = trial('3000 distinct reports and 3000 eligible appeals',
  [...swarm(count,count),...manyAppeals]);
assert.deepEqual(mixed.openers,[4002,6002]);

assert.deepEqual(rows.map(row=>row.alternating),[
  [4,1],[3,1],[3,1],[33,1],[3002,1],[3002,1],[3,1],[2,3002],[4002,6002]
]);
// With one other appeal and a new reporter, at most two report slots per
// previously active account are needed through that reporter's first turn.
let variations=0;
for (const people of [1,2,8,30,100]) {
  for (const posts of [1,3,25,100]) {
    const set = swarm(people,posts).slice(0,100);
    for (let offset=0; offset<100; offset+=10) {
      const input = [...set.slice(offset),...set.slice(0,offset),witness,challenge];
      const order = schedule(input,'alternating');
      assert.equal(order[0],challenge);
      const turn = order.indexOf(witness)+1;
      assert.ok(turn>=2 && turn<=1+2*(people+1));
      variations++;
    }
  }
}
assert.equal(variations,200);
// Same post or statement IDs in two spaces or groups must stay separate.
const isolated = [help,report('other',help.post,'help'),{...help,room:'games'},{...help,group:'other'}];
for (const policy of policies) assert.equal(schedule(isolated,policy).length,4);
assert.deepEqual(schedule(isolated,'cases'),[isolated[0],isolated[2],isolated[3],isolated[1]]);
assert.deepEqual(schedule([],'openers'),[]);
console.log(JSON.stringify({variations,unit:'one statement per turn',columns:['member report','member appeal'],rows},null,2));
