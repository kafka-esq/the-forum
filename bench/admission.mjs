// Local policy check only. No sockets, saved keys, real profiles or message text.
import assert from 'node:assert/strict';
import {createPeer, newIdentity, signPost} from '../src/core.mjs';

const [reader, forwarder, regular, automated] = await Promise.all(
  Array.from({length:4}, () => newIdentity()));
const members = Object.freeze([reader, forwarder, regular, automated].map(p => p.id));
const room = 'club';
const errors = new Map();
let notifications = 0;
const local = await createPeer({
  identity:reader, rooms:[{id:room, members}], send:() => {},
  onError(e) { errors.set(e.message, (errors.get(e.message) ?? 0) + 1); },
  onEvent() { notifications++; }
});
const receive = (from,event) => local.receive(from, {type:'EVENT',room,event});
const sample = (identity, i) => signPost(identity, room, 'Sample '+i, null, 1700000000000+i);
const outside = new Set();
let direct = 0, forwarded = 0;
for (let batch=0;batch<200;batch++) {
  const records = await Promise.all(Array.from({length:50}, async (_,i) =>
    sample(await newIdentity(), batch*50+i)));
  for (const event of records) {
    outside.add(event.author);
    if (await receive(event.author,event)) direct++;
    if (await receive(forwarder.id,event)) forwarded++;
  }
}
assert.equal(outside.size,10000);
assert.equal(direct,0);
assert.equal(forwarded,0);
assert.equal(notifications,0);
assert.equal(local.events().length,0);
assert.deepEqual([...errors],[['Not a member of this room.',20000]]);

// A software-controlled member can issue valid posts exactly as any
// other member can. Replaying an identical event should not show it twice.
for (let i=0;i<100;i++) {
  const e=await sample(automated,i);
  assert.ok(await receive(automated.id,e));
  assert.ok(await receive(forwarder.id,e));
}
const fromMember=await sample(regular,100);
assert.ok(await receive(forwarder.id,fromMember));
assert.equal(notifications,101);
const events=local.events();
assert.equal(events.length,101);
assert.equal(events.filter(e=>e.author===automated.id).length,100);
assert.equal(events.filter(e=>e.id===fromMember.id).length,1);
console.log(JSON.stringify({
  node:process.version, members:members.length, outsideAuthors:outside.size,
  directAccepted:direct, forwardedAccepted:forwarded, automatedMemberStored:100,
  additionalCopiesOnReplay:0, ordinaryForwardedControlStored:1
},null,2));
