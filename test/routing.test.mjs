import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlan, createRoutes, ROTATE, STEP } from '../src/routing.mjs';

const ids = Array.from({length:96},(_,i)=>String(i).padStart(3,'0'));
const plan = createPlan(ids,'test-group');
test('two complete rings agree regardless of card order and rotate only shortcuts',()=>{
  const other = createPlan([...ids].reverse(),'test-group');
  const [ring,before] = plan.rings(0);
  assert.deepEqual(plan.rings(ROTATE-1),other.rings(0));
  const [stable,after] = plan.rings(ROTATE);
  assert.deepEqual(stable,ring);
  assert.notDeepEqual(before,after);
  for (const map of [ring,before,after]) {
    const seen = new Set();
    let current = ids[0];
    while (!seen.has(current)) { seen.add(current); current=map.get(current); }
    assert.equal(current,ids[0]);
    assert.equal(seen.size,ids.length);
  }
  for (const id of ids) {
    const targets = createRoutes(plan,id).targets(0,new Set());
    assert(!targets.has(id));
    assert(targets.size>0 && targets.size<=2);
  }
});
test('a slow successor triggers bounded backup calls while a good link remains available',()=>{
  const r = createRoutes(plan,'000'), links = new Set();
  const start = r.targets(0,links);
  assert(start.has('001'));
  for (const id of start) r.begin(id,0);
  assert.deepEqual(r.targets(STEP-1,links),start);
  const withBackup=r.targets(STEP,links);
  assert(withBackup.has('001') && withBackup.has('002'));
  for (const id of withBackup) if (!start.has(id)) r.begin(id,STEP);
  const two=r.targets(2*STEP,links);
  assert(two.has('003'));
  for (const id of two) if (!withBackup.has(id)) r.begin(id,2*STEP);
  assert.deepEqual(r.targets(3*STEP,links),two);
  assert(two.size<=6);
  links.add('003'); r.up('003'); r.targets(3*STEP,links);
  r.failed('001',4*STEP); r.failed('002',4*STEP);
  assert(!r.targets(4*STEP,links).has('001'));
  assert(r.targets(7*STEP,links).has('003'));
  for (const id of start) { links.add(id); r.up(id); }
  assert.deepEqual(r.targets(7*STEP,links),start);
  r.reset();
  assert.deepEqual(r.targets(0,new Set()),start);
});
test('small rosters connect each pair once and a complete outage terminates scanning',()=>{
  const small = createPlan(ids.slice(0,4),'small');
  const pairs = [];
  for (const id of small.order) for (const to of createRoutes(small,id).targets(0,new Set())) {
    assert(id<to);
    pairs.push(id+to);
  }
  assert.equal(new Set(pairs).size,6);
  const r=createRoutes(plan,ids[0]);
  for (const id of ids.slice(1)) r.failed(id,0);
  assert.equal(r.targets(STEP,new Set()).size,0);
  assert(r.targets(1500,new Set()).size>0);
});
