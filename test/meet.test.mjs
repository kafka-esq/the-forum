import test from 'node:test';
import assert from 'node:assert/strict';
import nacl from 'tweetnacl';
import { exchangeMeeting } from '../src/meet.mjs';

// Let the real codec run in both directions. The transport only swaps
// opaque rows. Browser trials exercise the signed WebRTC descriptions.
const encode = bytes => Buffer.from(bytes).toString('base64url');
const randomId = () => encode(nacl.randomBytes(32));
const offer = 'CR2.goffer_text_only_for_the_other_profile';
const reply = 'CR2.ganswer_text_only_for_the_other_profile';
const now = 1800000000000;

function person(name) {
  const keys = nacl.sign.keyPair(), boxKeys = nacl.box.keyPair();
  const id = encode(keys.publicKey), box = encode(boxKeys.publicKey);
  const signed = Buffer.from(JSON.stringify(['common-room.box.v1', id, box]));
  const proof = encode(nacl.sign.detached(signed, keys.secretKey));
  return { profile: { id, name, box, proof }, secret: boxKeys.secretKey };
}

function contacts() {
  const people = [person('Rae West'), person('Mika North')];
  people.sort((a, b) => a.profile.id < b.profile.id ? -1 : 1);
  return people.map(({ profile: me, secret }, i) => ({
    me, peer: people[1-i].profile, secret, nacl, origin: 'https://friends.example',
    signal: new AbortController().signal, now: () => now
  }));
}

async function connect(pair, { room = '', retry = false } = {}) {
  const wire = [[], []], actions = [];
  let waiting;
  await Promise.all(pair.map((options, i) => exchangeMeeting({
    ...options, room,
    async exchange(request, signal) {
      assert.equal(signal.aborted, false);
      assert.deepEqual(Object.keys(request).sort(), ['data', 'side', 'slot']);
      assert.equal(request.side, i);
      assert.match(request.slot, /^[\w-]{43}$/);
      assert.match(request.data, /^[\w-]+$/);
      assert.ok(Buffer.byteLength(request.data, 'base64url') >= 72);
      assert.ok(JSON.stringify(request).length <= 45000);
      wire[i].push(request);
      if (retry && wire[i].length === 1) return null;
      if (!waiting) return new Promise(resolve => { waiting = { request, resolve }; });
      const other = waiting;
      waiting = undefined;
      assert.equal(other.request.slot, request.slot);
      assert.notEqual(other.request.side, request.side);
      assert.notEqual(other.request.data, request.data);
      other.resolve(request.data);
      return other.request.data;
    },
    offer() { actions.push([i, 'offer']); return offer; },
    answer(code) { actions.push([i, 'answer', code]); return reply; },
    accept(code) { actions.push([i, 'accept', code]); }
  })));
  assert.deepEqual(actions, [[0, 'offer'], [1, 'answer', offer], [0, 'accept', reply]]);
  for (const rows of wire) {
    assert.equal(rows.length, retry ? 4 : 3);
    assert.equal(new Set(rows.slice(-3).map(r => r.slot)).size, 3);
  }
  const sent = JSON.stringify(wire);
  for (const { me, secret } of pair) {
    for (const field of [offer, reply, room, ...Object.values(me), encode(secret)]) {
      if (field) assert.ok(!sent.includes(field));
    }
  }
  return wire;
}

test('only opaque signaling crosses the service and one idle wait can be retried', async () => {
  const pair = contacts();
  const first = await connect(pair), next = await connect(pair, { retry: true });
  assert.notEqual(first[0][1].slot, next[0][2].slot);
  assert.notEqual(first[0][2].slot, next[0][3].slot);
  await connect(pair, { room: randomId() });
});

test('the first meeting slot changes with the room, site, time and contact', async () => {
  const pair = contacts();
  const slot = async options => {
    const stop = Error('Stop after first request');
    let result;
    await assert.rejects(exchangeMeeting({
      ...pair[0], ...options, offer: () => offer,
      async exchange(request) { result = request.slot; throw stop; }
    }));
    assert.ok(result);
    return result;
  };
  const slots = await Promise.all([{}, { room: randomId() }, { room: randomId() },
    { origin: 'https://other.example' }, { now: () => now + 86400000 },
    { peer: person('Mika North').profile }].map(slot));
  assert.equal(new Set(slots).size, slots.length);
});

test('reflected, malformed and replayed responses cannot supply a fresh connection', async () => {
  const pair = contacts();
  const [low, high] = await connect(pair);
  const attempts = [
    { read: request => request.data },
    { read: () => 'incomplete' },
    { read: () => 'a'.repeat(45000) },
    { read: (_, n) => low[n].data },
    { read: (_, n) => high[n].data, side: 0 },
    { read: () => low[0].data, options: { room: randomId() } },
    { read: () => low[0].data, options: { secret: person('Mika North').secret } },
    { read: () => low[0].data, options: { peer: person('Rae West').profile } }
  ];
  for (const { read, options, side = 1 } of attempts) {
    let called = false, calls = 0;
    await assert.rejects(exchangeMeeting({
      ...pair[side], ...options,
      exchange(request) { return read(request, calls++); },
      offer: () => offer,
      answer() { called = true; return reply; },
      accept() { called = true; }
    }));
    assert.ok(calls > 0 && calls <= 2);
    assert.equal(called, false);
  }
});

test('idle waits end after three requests and signed descriptions never retry', async () => {
  const pair = contacts(), [, high] = await connect(pair);
  for (const matched of [false, true]) {
    let requests = 0, offers = 0;
    await assert.rejects(exchangeMeeting({
      ...pair[0],
      async exchange() { return ++requests === 1 && matched ? high[0].data : null; },
      offer() { offers++; return offer; }
    }));
    assert.equal(requests, matched ? 2 : 3);
    assert.equal(offers, matched ? 1 : 0);
  }
});

test('invalid origins, rooms and self meetings fail before sending anything', async () => {
  const [me] = contacts();
  let calls = 0;
  for (const options of [{ origin: 'http://friends.example' },
    { origin: 'https://friends.example/path' }, { room: 'not-an-id' }, { peer: me.me }]) {
    await assert.rejects(exchangeMeeting({
      ...me, ...options, async exchange() { calls++; return null; }
    }));
    assert.equal(calls, 0);
  }
});

test('cancel before a request or during the first exchange stops later rounds', async () => {
  const pair = contacts(), [low] = await connect(pair);
  for (const before of [true, false]) {
    const controller = new AbortController();
    if (before) controller.abort();
    let calls = 0;
    await assert.rejects(exchangeMeeting({
      ...pair[1], signal: controller.signal,
      async exchange() { calls++; controller.abort(); return low[0].data; }
    }));
    assert.equal(calls, before ? 0 : 1);
  }
});
