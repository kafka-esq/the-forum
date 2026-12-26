import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { createPeer, newIdentity } from '../src/core.mjs';

async function setup() {
  const ids = await Promise.all([newIdentity(), newIdentity(), newIdentity()]);
  const all = ids.map(x => x.id);
  const rooms = [
    { id: 'runs', name: 'Runs', members: all },
    { id: 'pair', name: 'Pair', members: all.slice(0, 2) }
  ];
  const frames = [], saved = [], errors = [];
  const connected = new Set();
  const peers = await Promise.all(ids.map((identity, from) => createPeer({
    identity, rooms,
    send(to, frame) {
      const dest = all.indexOf(to);
      if (!connected.has(from) || !connected.has(dest)) return false;
      frames.push([from, dest, structuredClone(frame)]);
      return true;
    },
    onEvent: (event, via) => saved.push({ to: from, event, via }),
    onError: err => errors.push(err)
  })));
  async function drain() {
    const seen = [];
    while (frames.length) {
      assert.ok(seen.length < 2000, 'synchronization must settle');
      const [from, to, frame] = frames.shift();
      seen.push(frame.type);
      assert.equal(await peers[to].receive(all[from], frame), true);
    }
    return seen;
  }
  async function connect(...indices) {
    connected.clear();
    for (const i of indices) connected.add(i);
    for (const i of indices) for (const j of indices)
      if (i !== j) await peers[i].sync(all[j]);
  }
  return { ids, all, rooms, peers, frames, saved, errors, connect, drain };
}

const packet = event => ({ type: 'EVENT', room: event.room, event });

test('Sam recovers Alice’s exact signed reply through Bob while she is offline', async () => {
  const { all, peers: [sam, alice, bob], saved, errors, connect, drain } = await setup();
  await connect(0, 1, 2);
  await drain();
  const root = await sam.post('runs', 'Saturday run?');
  await drain();
  await connect(1, 2);
  await drain();
  const reply = await alice.post('runs', 'Nine works 🌤️', root.id);
  assert.deepEqual(await drain(), ['HAVE', 'WANT', 'EVENT']);
  assert.equal(sam.events().length, 1);
  assert.equal(bob.events().length, 2);
  const local = await sam.post('runs', 'Offline draft', root.id);
  await connect(0, 2);
  await drain();
  const received = saved.find(d => d.to === 0 && d.event.id === reply.id);
  assert.equal(received.via, all[2]);
  assert.deepEqual(received.event, reply);
  assert.equal(reply.author, all[1]);
  assert.deepEqual(bob.events(), sam.events());
  assert.ok(!alice.events().find(e => e.id === local.id));
  await connect(0, 1, 2);
  await drain();
  assert.deepEqual(alice.events(), sam.events());
  assert.equal(saved.length, 9);
  assert.deepEqual(errors, []);
});

test('native Node crypto independently verifies the browser-compatible signed bytes', async () => {
  const { peers: [sam] } = await setup();
  const e = await sam.post('runs', 'Winnipeg · 徒步 🏃');
  const bytes = Buffer.from(JSON.stringify(['relay.post.v1', e.room, e.author, e.time, null, e.content]));
  assert.equal(e.id, createHash('sha256').update(bytes).digest('base64url'));
  const pub = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: e.author } });
  assert.ok(verify(null, bytes, pub, Buffer.from(e.signature, 'base64url')));
  assert.ok(Object.isFrozen(e));
});

test('concurrent delivery and out-of-order replies converge without duplicate callbacks', async () => {
  const { peers: [sam, alice], all, saved } = await setup();
  const root = await alice.post('runs', 'Hello');
  const reply = await alice.post('runs', 'Hello again', root.id);
  await Promise.all([1, 2, 2, 1].map(i => sam.receive(all[i], packet(reply))));
  await sam.receive(all[2], packet(root));
  assert.deepEqual(sam.events('runs'), [root, reply]);
  assert.equal(saved.filter(d => d.to === 0).length, 2);
});

test('membership checks guard inventory, requests, local writes and both incoming identities', async () => {
  const { peers: [sam, alice, bob], frames, all, connect, errors } = await setup();
  const privatePost = await sam.post('pair', 'Members only');
  const publicPost = await bob.post('runs', 'All members');
  await connect(0, 2);
  assert.ok(frames.every(([, , frame]) => frame.room === 'runs'));
  frames.length = 0;
  await assert.rejects(bob.post('pair', 'Not authorized'));
  await assert.rejects(sam.post('runs', 'Wrong room', privatePost.id));
  assert.equal(await sam.receive(all[2], { type: 'WANT', room: 'pair', ids: [privatePost.id] }), false);
  assert.equal(await sam.receive(all[2], { type: 'WANT', room: 'runs', ids: [privatePost.id] }), true);
  assert.equal(await alice.receive(all[2], packet(privatePost)), false);
  assert.equal(await alice.receive(all[0], packet({ ...publicPost, room: 'pair' })), false);
  assert.equal(await alice.receive(all[0], { ...packet(privatePost), room: 'runs' }), false);
  assert.equal(errors.length, 4);
  assert.deepEqual(frames, []);
  assert.deepEqual(alice.events(), []);
});

test('reject modified events, malformed frames and oversized inventory lists', async () => {
  const { peers: [sam, alice], all, errors } = await setup();
  const e = await alice.post('runs', 'Original');
  const other = await alice.post('runs', 'Another');
  for (const invalid of [
    packet({ ...e, content: 'Modified' }), packet({ ...e, author: all[0] }),
    packet({ ...e, signature: other.signature }), packet({ ...e, injected: true }),
    null, {}, { type: 'EVENT', room: 'runs' },
    { type: 'HAVE', room: 'runs', ids: Array(129).fill(e.id) }
  ]) assert.equal(await sam.receive(all[1], invalid), false);
  assert.equal(errors.length, 8);
  assert.deepEqual(sam.events(), []);
  assert.equal(await sam.receive(all[1], packet(e)), true);
  await assert.rejects(sam.post('runs', '   '));
  await assert.rejects(sam.post('runs', 'a'.repeat(2001)));
});

test('startup verifies local history without re-broadcasting or re-saving it', async () => {
  const { peers: [sam], ids, rooms } = await setup();
  const e = await sam.post('runs', 'First');
  const options = { identity: ids[0], rooms, send: assert.fail, onEvent: assert.fail };
  const restored = await createPeer({ ...options, initial: [e, e] });
  assert.deepEqual(restored.events(), [e]);
  await assert.rejects(createPeer({ ...options, initial: [{ ...e, content: 'Changed' }] }));
  await assert.rejects(createPeer({ ...options, identity: { id: ids[0].id, secret: ids[1].secret } }));
});

test('large rooms sync in bounded pages; rapid identical posts keep unique IDs', async () => {
  const { peers: [sam, , bob], frames, connect, drain } = await setup();
  await Promise.all(Array.from({ length: 259 }, () => sam.post('runs', 'Another lap')));
  await connect(0, 2);
  assert.deepEqual(frames.filter(([from]) => from === 0).map(([, , f]) => f.ids.length), [128, 128, 3]);
  await drain();
  assert.equal(bob.events().length, 259);
  assert.deepEqual(sam.events(), bob.events());
  await connect(0, 2);
  assert.ok((await drain()).every(type => type === 'HAVE'));
});

test('a local reply stops if its parent becomes unavailable while the client is signing',async()=>{
  const identity=await newIdentity(), other=await newIdentity();
  const rooms=[{id:'runs',members:[identity.id,other.id]}];
  let allowed=true;
  const sent=[];
  const peer=await createPeer({identity,rooms,canReply:()=>allowed,send:(_,f)=>sent.push(f)});
  const author=await createPeer({identity:other,rooms,send(){}});
  const root=await author.post('runs','Question');
  await peer.receive(other.id,{type:'EVENT',room:'runs',event:root});
  sent.length=0;
  const attempt=peer.post('runs','Pending reply',root.id);
  allowed=false;
  await assert.rejects(attempt,/unavailable/);
  await assert.rejects(peer.post('runs','Still muted',root.id),/unavailable/);
  allowed=true;
  const second=peer.post('runs','Pending reply',root.id);
  peer.evict([root.id]);
  await assert.rejects(second,/unavailable/);
  assert.deepEqual(peer.events(),[]);
  assert.deepEqual(sent,[]);
});
