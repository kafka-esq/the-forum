// Test endpoint for mail.py. Only public cards, envelopes and receipts cross the pipe.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { newIdentity } from '../src/core.mjs';
import { loadKeys, privateCodec } from '../src/private.mjs';

async function device() {
  const identity = await newIdentity();
  const dir = mkdtempSync(join(tmpdir(), 'mail-interop-'));
  try {
    const keys = loadKeys(dir, identity);
    const card = {id: identity.id, box: keys.box, proof: keys.proof};
    return {identity, keys, card};
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

const input = createInterface({input: process.stdin, crlfDelay: Infinity})[Symbol.asyncIterator]();
const read = async () => JSON.parse((await input.next()).value);
const remote = await read();
const local = await device(), relay = await device();
const roster = [relay.card, remote, local.card];
const sender = privateCodec({...local, roster});
const mailbox = privateCodec({...relay, roster});
const text = ['a', 'Café 🌿\nНіч\u0000end', '界'.repeat(2000)];
const messages = text.map((s, i) => sender.seal(remote.id, s, 1700000000000 + i));
for (const envelope of messages) {
  mailbox.verifyEnvelope(envelope);
  assert.throws(() => mailbox.open(envelope), /Wrong recipient/);
}
console.log(JSON.stringify({peer: local.card, relay: relay.card, messages}));

const replies = await read();
assert.equal(replies.length, text.length);
const receipts = replies.map(({receipt, envelope}, i) => {
  for (const field of ['from', 'to', 'time', 'id']) assert.equal(receipt[field], messages[i][field]);
  sender.verifyReceipt(receipt);
  mailbox.verifyReceipt(receipt);
  mailbox.verifyEnvelope(envelope);
  assert.throws(() => mailbox.open(envelope), /Wrong recipient/);
  assert.equal(envelope.from, remote.id);
  assert.equal(sender.open(envelope), text[i]);
  return sender.receipt(envelope);
});
console.log(JSON.stringify(receipts));
