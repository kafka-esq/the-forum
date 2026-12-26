// In-process experiment with the real group protocol. The harness supplies
// authenticated identities, the post ID and exactly one route per request.
// No simulation of discovery, persistence, independent ownership or consent.
import assert from 'node:assert/strict';
import {createPeer,newIdentity} from '../src/core.mjs';
import {readRecord,writeRecord} from '../src/record.mjs';

const room = 'workshop';
const ids = await Promise.all(Array.from({length:5},()=>newIdentity()));
const members = ids.map(identity=>identity.id);
const frames = [];
let route = [];
const [author,keeper,volunteer,replacement,reader] = await Promise.all(
  ids.map(identity=>createPeer({
    identity, rooms:[{id:room,members}], now:()=>1,
    neighbours:()=>route,
    send(to,frame) { frames.push([identity.id,to,structuredClone(frame)]); }
  }))
);
const peers = [author,keeper,volunteer,replacement,reader];
const id = peer=>members[peers.indexOf(peer)];
const post = await author.post(room,'The ramp repair was approved.');
const want = {type:'WANT',room,ids:[post.id]};

async function copy(from,to,withhold=false) {
  assert.equal(to.get(post.id),undefined);
  assert.deepEqual(from.get(post.id),post);
  route = [id(from)];
  to.request(room,[post.id]);
  route = [];
  assert.deepEqual(frames,[[id(to),id(from),want]]);
  frames.shift();
  // The keeper can decline the request. Silence could also mean an outage.
  if (withhold) return;
  assert.equal(await from.receive(id(to),want),true);
  assert.deepEqual(frames,[[id(from),id(to),{type:'EVENT',room,event:post}]]);
  const [sender,,answer] = frames.shift();
  assert.equal(await to.receive(sender,answer),true);
  assert.deepEqual(to.get(post.id),post);
}

await copy(author,keeper);
await copy(author,volunteer);
// From now on the author is offline. Only the keeper is reachable at first.
await copy(keeper,replacement,true);
assert.equal(replacement.get(post.id),undefined);
console.log('A silent sole route left the replacement without a copy.');

await copy(volunteer,replacement);
volunteer.evict([post.id]);
assert.equal(volunteer.get(post.id),undefined);
await copy(replacement,reader);
assert.deepEqual(frames,[]);
console.log('The volunteer supplied the replacement, which supplied the reader after the volunteer withdrew.');

// Unlike the room protocol, the exported file is readable by anyone who
// obtains it. Its signature proves neither group membership nor permission.
assert.equal(await replacement.receive((await newIdentity()).id,want),false);
assert.deepEqual(frames,[]);
const file = await writeRecord(reader.get(post.id));
assert.equal(file,await writeRecord(post));
assert.deepEqual(await readRecord(new TextEncoder().encode(file)),post);
console.log('The peer rejected a nonmember. The reader exported the same signed bytes, verifiable without a roster.');
