// The same planner runs on a live peer and in the virtual-clock stress test.
// Each successor gives the next device an incoming link. Only dial forward.
import { createHash } from 'node:crypto';

export const STEP = 500;
export const ROTATE = 120_000;
export const DIRECT = 15_000;

function ring(order) {
  const next = new Map();
  for (let i=0; i<order.length; i++) next.set(order[i],order[(i+1)%order.length]);
  return next;
}

export function createPlan(ids, group) {
  const order = Array.from(ids).sort();
  const stable = ring(order);
  if (stable.size !== order.length || !stable.size) throw Error('Invalid routing roster.');
  let epoch, shortcuts;
  // A shared, reproducible permutation. It gives one incoming and one
  // outgoing shortcut per member in a healthy group, without a coordinator.
  function rings(now) {
    const n = Math.floor(now / ROTATE);
    if (epoch !== n) {
      const shuffled = order.slice();
      let block;
      for (let i=shuffled.length-1; i>0; i--) {
        const k = shuffled.length-1-i;
        if (!(k%8)) block = createHash('sha256').update(JSON.stringify(['shortcut.v1',group,n,k])).digest();
        const j = block.readUInt32BE((k%8)*4)%(i+1);
        [shuffled[i],shuffled[j]] = [shuffled[j],shuffled[i]];
      }
      shortcuts = ring(shuffled);
      epoch = n;
    }
    return [stable,shortcuts];
  }
  return {order,stable,rings};
}

export function createRoutes(plan, me) {
  if (!plan.stable.has(me)) throw Error('Missing local member.');
  const failures = new Map(), pending = new Map(), previous = [];
  function failed(id, now) {
    pending.delete(id);
    const delay = Math.min(30000,(failures.get(id)?.delay ?? 750)*2);
    failures.set(id,{delay,until:now+delay});
  }
  function ready(id, now) { return (failures.get(id)?.until ?? 0) <= now; }
  function targets(now, connected) {
    const result = new Set();
    if (plan.order.length <= 5) {
      for (const id of plan.order) if (me < id && ready(id,now)) result.add(id);
      return result;
    }
    let slot = 0;
    for (const next of plan.rings(now)) {
      let id = next.get(me), backups = 0;
      // One slow dial must not stall the whole ring for five seconds. Keep
      // it alive, but try one more candidate per tick, at most two backups.
      while (id !== me) {
        if (ready(id,now)) {
          if (backups===2 || !pending.has(id) || now-pending.get(id)<STEP) break;
          result.add(id);
          backups++;
        }
        id = next.get(id);
      }
      if (id !== me) {
        result.add(id);
        // Keep a working detour while probing a recovered neighbour, or
        // swapping shortcuts. Drop it only after a replacement authenticates.
        if (connected.has(id)) previous[slot] = id;
        else if (connected.has(previous[slot])) result.add(previous[slot]);
      }
      slot++;
    }
    return result;
  }
  return {
    targets,failed,ready,
    begin(id,now) { pending.set(id,now); },
    up(id) { pending.delete(id); failures.delete(id); },
    reset() { failures.clear(); pending.clear(); previous.length=0; }
  };
}
