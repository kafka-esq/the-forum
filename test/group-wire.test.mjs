import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import nacl from 'tweetnacl';
import { newIdentity, relayDecode, relayEncode } from '../src/core.mjs';

// Use the same source order and lexical scope as the browser build, without
// requiring a generated client, IndexedDB or an available network adapter.
const read = name => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');
const createGroupWire = Function('nacl', [
  "'use strict';",
  read('core.mjs').replace(/^export\s+/gm, ''),
  read('direct.js'),
  read('group-wire.js'),
  'return createGroupWire;'
].join('\n'))(nacl);

const bytes = data => Buffer.from(JSON.stringify(data));
const byId = (a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
const byProfile = (a, b) => byId(a.profile, b.profile);

async function person(name, boxKey = nacl.box.keyPair().publicKey) {
  const { id, secret } = await newIdentity();
  const key = await crypto.subtle.importKey('pkcs8', relayDecode(secret), 'Ed25519', false, ['sign']);
  const sign = async data => relayEncode(await crypto.subtle.sign('Ed25519', key, data));
  const box = relayEncode(boxKey);
  const proof = await sign(bytes(['common-room.box.v1', id, box]));
  return { profile: { id, name, box, proof }, wire: createGroupWire({ sign }) };
}

async function people() {
  return Promise.all(['Élise', 'Luis', 'Luis'].map(name => person(name)));
}

async function setup([a, b, c]) {
  const { state, targets } = await a.wire.create(a.profile, [c.profile, b.profile], '  Cafe\u0301  ', 'board');
  const offer = { ...state, nonce: '' };
  const second = await b.wire.introduce(offer, b.profile);
  const third = await c.wire.introduce(offer, c.profile);
  const reply = { ...offer, introductions: [...offer.introductions, second].sort(byProfile) };
  const roster = { ...state, introductions: [...reply.introductions, third].sort(byProfile) };
  const joins = [...state.joins, await b.wire.join(roster, b.profile), await c.wire.join(roster, c.profile)];
  const complete = { ...roster, joins: joins.sort(byId) };
  return { state, targets, offer, reply, roster, complete };
}

test('all three founder positions work with repeated display names and separate consent steps', async () => {
  const group = (await people()).sort(byProfile);
  for (const a of group) {
    const [b, c] = group.filter(p => p !== a);
    const { state, targets, offer, reply, roster, complete } = await setup([a, b, c]);
    assert.equal(state.name, 'Café');
    assert.deepEqual(targets, group.map(p => p.profile));
    assert.deepEqual(await a.wire.inspect(state, targets), state);
    assert.deepEqual(await b.wire.inspect(offer), offer);
    assert.deepEqual(await a.wire.inspect(reply), reply);
    const pending = { ...reply, nonce: state.nonce };
    assert.deepEqual(await a.wire.inspect(pending, targets), pending);
    assert.deepEqual(await c.wire.inspect(roster), roster);
    assert.deepEqual(await b.wire.inspect(complete), complete);
    assert.deepEqual(complete.joins.map(j => j.id), targets.map(p => p.id));
  }
});

test('independent digest and signature verification binds the exact roster, title, format and decision', async () => {
  const { complete: s, targets } = await setup(await people());
  const fields = p => [p.id, p.name, p.box, p.proof];
  const body = ['common-room.pocket.group.v1', s.nonce, s.creator, 'Café', 'board', targets.map(fields)];
  assert.equal(Buffer.from(s.nonce, 'base64url').length, 32);
  assert.equal(createHash('sha256').update(bytes(body)).digest('base64url'), s.id);
  for (const [i, p] of targets.entries()) {
    const key = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: p.id } });
    const intro = ['common-room.pocket.introduce.v1', s.id, s.creator, s.name, s.format, fields(p)];
    const join = ['common-room.pocket.join.v1', s.id, p.id];
    assert.ok(verify(null, bytes(intro), key, Buffer.from(s.introductions[i].signature, 'base64url')));
    assert.ok(verify(null, bytes(join), key, Buffer.from(s.joins[i].signature, 'base64url')));
  }
});

test('partial offers stay redacted and cannot authorize a join or substitute a recipient', async () => {
  const [a, b, c] = await people();
  const stranger = await person('Luis');
  const { state, targets, offer, reply, roster, complete } = await setup([a, b, c]);
  await assert.rejects(b.wire.inspect(state));
  await assert.rejects(a.wire.inspect(offer, targets));
  await assert.rejects(a.wire.inspect(state, [...targets].reverse()));
  await assert.rejects(a.wire.inspect(state, [a.profile, b.profile, stranger.profile].sort(byId)));
  await assert.rejects(a.wire.inspect({ ...reply, nonce: state.nonce }));
  await assert.rejects(a.wire.inspect({ ...roster, nonce: '' }));
  await assert.rejects(b.wire.join(reply, b.profile));
  await assert.rejects(c.wire.introduce(reply, c.profile));
  await assert.rejects(a.wire.introduce(offer, a.profile));
  await assert.rejects(b.wire.join(roster, c.profile));
  await assert.rejects(stranger.wire.join(roster, stranger.profile));
  await assert.rejects(c.wire.join(roster, { ...c.profile, name: 'Changed' }));
  await assert.rejects(c.wire.join(complete, c.profile));
  const secondJoin = complete.joins.find(j => j.id === b.profile.id);
  await assert.rejects(a.wire.inspect({ ...reply, joins: [...reply.joins, secondJoin].sort(byId) }));
  // The stranger can sign an introduction, but the creator is committed
  // to the exact target list selected before any invitation was sent.
  const unexpected = await stranger.wire.introduce(offer, stranger.profile);
  const swapped = { ...state, introductions: [...state.introductions, unexpected].sort(byProfile) };
  await assert.rejects(a.wire.inspect(swapped, targets));
});

test('identical group names have distinct commitments and cannot reuse introductions or approvals', async () => {
  const members = await people();
  const a = members[0];
  const old = await setup(members);
  const fresh = await setup(members);
  assert.notEqual(old.state.nonce, fresh.state.nonce);
  assert.notEqual(old.state.id, fresh.state.id);
  await assert.rejects(a.wire.inspect({ ...fresh.roster, introductions: old.roster.introductions }));
  await assert.rejects(a.wire.inspect({ ...fresh.roster, joins: old.complete.joins }));
  const cross = fresh.complete.joins.map((j, i) => ({
    id: j.id, signature: fresh.complete.introductions[i].signature
  }));
  await assert.rejects(a.wire.inspect({ ...fresh.complete, joins: cross }));
});

test('malformed states fail closed and async verification snapshots every input', async () => {
  const [a, b, c] = await people();
  const { complete, offer } = await setup([a, b, c]);
  const { introductions, joins } = complete;
  for (const patch of [
    { extra: true }, { creator: b.profile.id }, { name: 'Other' }, { format: 'chat' },
    { nonce: complete.nonce + '=' }, { id: 'invalid' }, { introductions: [] }, { joins: [] },
    { introductions: [...introductions].reverse() }, { joins: [...joins].reverse() },
    { joins: [...joins, joins[0]] }, { joins: joins.filter(j => j.id !== complete.creator) },
    { joins: [...joins.slice(0, 2), joins[1]] },
    { introductions: [introductions[0], introductions[0], introductions[2]] },
    { joins: [{ ...joins[0], extra: true }, ...joins.slice(1)] },
    { introductions: [{ ...introductions[0], extra: true }, ...introductions.slice(1)] }
  ]) await assert.rejects(a.wire.inspect({ ...complete, ...patch }));
  const renamed = structuredClone(offer);
  renamed.introductions[0].profile.name = 'Someone else';
  await assert.rejects(b.wire.inspect(renamed));
  const mutable = structuredClone(complete);
  const pending = c.wire.inspect(mutable);
  mutable.introductions[0].profile.name = 'Changed';
  mutable.joins[0].id = 'Changed';
  assert.deepEqual(await pending, complete);
});

test('creation rejects ambiguous or unusable keys and invalid titles and formats', async () => {
  const [a, b, c] = await people();
  const create = (peer, name = 'Repair night', format = 'chat') =>
    a.wire.create(a.profile, [b.profile, peer], name, format);
  for (const key of [new Uint8Array(32), new Uint8Array(32).fill(255), relayDecode(b.profile.box, 32)]) {
    const other = await person('Other', key);
    await assert.rejects(create(other.profile));
  }
  for (const p of [b.profile, a.profile, { ...c.profile, extra: true },
    { ...c.profile, proof: b.profile.proof }, { ...c.profile, name: ' Untrimmed' }])
    await assert.rejects(create(p));
  for (const name of [' ', 'a\nb', 'x'.repeat(41), 'Bidi\u202e', '\ud800'])
    await assert.rejects(create(c.profile, name));
  await assert.rejects(create(c.profile, 'Name', 'unknown'));
  await assert.rejects(a.wire.create(a.profile, [c.profile], 'Name', 'chat'));
  assert.equal((await create(c.profile, '🌿'.repeat(40))).state.format, 'chat');
});
