import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newIdentity } from '../src/core.mjs';
import { archive, groupId, loadKeys, privateCodec, verifyCard } from '../src/private.mjs';

async function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'common-room-private-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const devices = await Promise.all(['Sam', 'Alice', 'Bob'].map(async name => {
    const dir = join(root, name);
    mkdirSync(dir);
    const identity = await newIdentity();
    const keys = loadKeys(dir, identity);
    return { dir, identity, keys, id: identity.id };
  }));
  const roster = devices.map(({ id, keys }) => ({ id, box: keys.box, proof: keys.proof }));
  const [sam, alice, bob] = devices.map(d => ({ ...d, codec: privateCodec({ ...d, roster }) }));
  return { sam, alice, bob, roster };
}

function verifyBytes(id, fields, signature) {
  const key = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: id } });
  assert.equal(verify(null, Buffer.from(JSON.stringify(fields)), key, Buffer.from(signature, 'base64url')), true);
}

test('a relay verifies the envelope and receipt while only Alice opens the text', async t => {
  const { sam, alice, bob, roster } = await setup(t);
  const content = 'Private note · Meet by the footbridge? 🌳';
  const e = JSON.parse(JSON.stringify(sam.codec.seal(alice.id, content, 1234)));
  assert.equal(JSON.stringify(e).includes(content), false);
  const group = groupId(roster);
  assert.equal(groupId([...roster].reverse()), group);
  verifyBytes(sam.id, ['common-room.dm.v1', group, sam.id, alice.id, 1234, e.ephemeral, e.nonce, e.cipher], e.signature);
  bob.codec.verifyEnvelope(e);
  assert.throws(() => bob.codec.open(e), /recipient/i);
  assert.throws(() => sam.codec.open(e), /recipient/i);
  assert.equal(alice.codec.open(e), content);
  assert.throws(() => bob.codec.receipt(e), /recipient/i);
  const receipt = alice.codec.receipt(e);
  verifyBytes(alice.id, ['common-room.received.v1', group, sam.id, alice.id, 1234, e.id], receipt.signature);
  sam.codec.verifyReceipt(receipt);
  bob.codec.verifyReceipt(receipt);
  const other = sam.codec.seal(alice.id, content, e.time);
  assert.notEqual(other.id, e.id);
  assert.throws(() => sam.codec.verifyReceipt({ ...receipt, id: other.id }));
  assert.throws(() => bob.codec.verifyReceipt({ ...receipt, to: bob.id }));
});

test('changed signed fields, mismatched public cards and unrelated groups fail validation', async t => {
  const { sam, alice, bob, roster } = await setup(t);
  for (const card of roster) verifyCard(card);
  const [first, second] = roster;
  assert.throws(() => verifyCard({ ...first, box: second.box }));
  assert.throws(() => verifyCard({ ...first, proof: second.proof }));
  assert.throws(() => verifyCard({ id: first.id }));
  assert.throws(() => privateCodec({ ...sam, keys: alice.keys, roster }));
  const e = sam.codec.seal(alice.id, 'First note', 24);
  const other = sam.codec.seal(alice.id, 'Other note', 25);
  for (const patch of [
    { from: bob.id }, { to: bob.id }, { time: 26 }, { extra: true }, { signature: other.signature },
    { cipher: other.cipher }, { nonce: other.nonce }, { ephemeral: other.ephemeral }
  ]) assert.throws(() => alice.codec.open({ ...e, ...patch }));
  const pair = privateCodec({ ...alice, roster: roster.slice(0, 2) });
  assert.throws(() => pair.open(e));
  const policy = alice.codec.policy(1, true, [bob.id]);
  sam.codec.verifyPolicy(policy);
  assert.throws(() => sam.codec.verifyPolicy({ ...policy, approved: [sam.id] }));
  assert.throws(() => sam.codec.verifyPolicy({ ...policy, enabled: false }));
  assert.throws(() => bob.codec.verifyPolicy({ ...policy, version: 2 }));
});

test('encrypted archives survive restart and refuse another key, roster or altered snapshot', async t => {
  const { sam, alice, roster } = await setup(t);
  const store = archive(sam.dir, sam.keys, roster);
  assert.equal(store.read(), null);
  const state = { messages: [{ content: 'Only on Sam’s device' }] };
  store.write(state);
  const path = join(sam.dir, 'mail.enc');
  const data = readFileSync(path);
  assert.equal(data.includes(state.messages[0].content), false);
  const keys = loadKeys(sam.dir, sam.identity);
  assert.deepEqual(archive(sam.dir, keys, [...roster].reverse()).read(), state);
  assert.throws(() => archive(sam.dir, alice.keys, roster).read());
  assert.throws(() => archive(sam.dir, keys, roster.slice(0, 2)).read());
  writeFileSync(path, data.subarray(0, data.length - 1));
  assert.throws(() => store.read());
});

test('missing keys for existing mail or a pinned card require recovery instead of regeneration', async t => {
  const { sam, alice, roster } = await setup(t);
  archive(sam.dir, sam.keys, roster).write({ messages: [] });
  writeFileSync(join(alice.dir, 'card.json'), JSON.stringify(roster[1]));
  for (const device of [sam, alice]) {
    const path = join(device.dir, 'private-keys.json');
    rmSync(path);
    assert.throws(() => loadKeys(device.dir, device.identity), /Missing private keys/);
    assert.equal(existsSync(path), false);
  }
});
