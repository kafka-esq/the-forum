import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import { setTimeout as pause } from 'node:timers/promises';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { createTransport } from '../src/transport.mjs';

async function portForTest() {
  const server = net.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}
async function waitFor(predicate) {
  const deadline = Date.now() + 5000;
  while (!predicate()) {
    assert.ok(Date.now() < deadline, 'Timed out waiting for link state');
    await pause(15);
  }
}
function key() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { id: publicKey.export({ format: 'jwk' }).x, privateKey };
}
async function pair(t, differentGroups = false) {
  const keys = [key(), key()].sort((a, b) => a.id < b.id ? -1 : 1);
  const reserved = await Promise.all(keys.map(portForTest));
  const peers = reserved.map((s, i) => ({ id: keys[i].id, port: s.address().port }));
  await Promise.all(reserved.map(s => new Promise(resolve => s.close(resolve))));
  const nodes = keys.map((identity, i) => {
    const errors = [], log = [], events = [], statusSend = [];
    const transport = createTransport({
      ...identity, peers, group: i && differentGroups ? 'another' : 'group',
      onError(e) { errors.push(e); },
      onMessage(who, frame) { events.push([who, frame]); },
      onStatus(who, up) {
        log.push([who, up]);
        if (up) statusSend.push(transport.send(who, { type: 'HAVE', ids: [] }));
      },
    });
    return { ...transport, ...identity, ...peers[i], errors, log, events, statusSend };
  });
  t.after(async () => {
    await Promise.all(nodes.map(n => n.stop()));
    for (const n of nodes) assert.deepEqual(n.errors, []);
  });
  return nodes;
}

test('links authenticate both ways and can send from status, restart and resync', async t => {
  const [a, b] = await pair(t);
  assert.equal(a.send(b.id, {}), false);
  await Promise.all([b.start(), a.start(), a.start()]);
  await waitFor(() => a.events.length && b.events.length);
  assert.deepEqual(a.events, [[b.id, { type: 'HAVE', ids: [] }]]);
  assert.deepEqual(b.events, [[a.id, { type: 'HAVE', ids: [] }]]);
  assert.deepEqual(a.statusSend, [true]);
  assert.deepEqual(b.statusSend, [true]);
  assert.equal(a.send(b.id, 'x'.repeat(1024 * 1024)), false);
  assert.equal(a.send(b.id, undefined), false);
  const large = { type: 'EVENT', text: 'multiple lines\n🐈'.repeat(12000) };
  const small = { type: 'WANT', ids: ['a', 'b'] };
  assert.equal(a.send(b.id, large), true);
  assert.equal(a.send(b.id, small), true);
  await waitFor(() => b.events.length >= 3);
  assert.deepEqual(b.events.slice(1), [[a.id, large], [a.id, small]]);
  await b.stop();
  await waitFor(() => a.log.length === 2);
  assert.equal(a.send(b.id, small), false);
  await b.start();
  await waitFor(() => a.events.length >= 2 && b.events.length >= 4);
  await Promise.all([a.stop(), a.stop(), a.start()]);
  await waitFor(() => a.events.length >= 3 && b.events.length >= 5);
  for (const n of [a, b]) {
    assert.deepEqual(n.log.map(([,up]) => up), [true, false, true, false, true]);
  }
});

test('different group strings prevent exchange even for the same key pair', async t => {
  const [a, b] = await pair(t, true);
  await b.start();
  await a.start();
  await pause(1000);
  assert.deepEqual(a.log, []);
  assert.deepEqual(b.log, []);
  assert.equal(b.send(a.id, { type: 'EVENT' }), false);
});

test('invalid or incomplete handshakes deliver no data and leave the listener usable', async t => {
  const [a, b] = await pair(t);
  await b.start();
  for (const malformed of ['hello', 'x'.repeat(2048), '["data",1,{}]', JSON.stringify(['hello', key().id, randomBytes(32).toString('base64url')])]) {
    const socket = net.connect(b.port, '127.0.0.1');
    socket.setTimeout(2000, () => socket.destroy());
    let sent = '';
    socket.on('data', chunk => { sent += chunk; });
    socket.write(malformed + '\n');
    await once(socket, 'close');
    assert.equal(sent, '');
  }
  const socket = net.connect(b.port, '127.0.0.1');
  socket.setTimeout(2000, () => socket.destroy());
  socket.write(JSON.stringify(['hello', a.id, randomBytes(32).toString('base64url')]) + '\n');
  await once(socket, 'data');
  const wrongProof = sign(null, Buffer.from('unrelated transcript'), a.privateKey);
  socket.write(JSON.stringify(['proof', wrongProof.toString('base64url')]) + '\n');
  await once(socket, 'close');
  assert.deepEqual(b.log, []);
  assert.deepEqual(b.events, []);
  await a.start();
  await waitFor(() => b.events.length === 1);
});

test('invalid configuration and duplicate listener fail explicitly', async t => {
  const [a,b] = await pair(t);
  const config = { ...a, group: 'group', peers: [a, b] };
  assert.throws(() => createTransport({ ...config, id: b.id }), /Key mismatch/);
  assert.throws(() => createTransport({ ...config, peers: [a, a] }), /duplicate/);
  assert.throws(() => createTransport({ ...config, peers: [b] }), /missing/);
  assert.throws(() => createTransport({ ...config, peers: [{...a, host: '0.0.0.0'}] }), /endpoint/);
  await a.start();
  const backup = createTransport(config);
  t.after(() => backup.stop());
  await assert.rejects(backup.start(), { code: 'EADDRINUSE' });
  await a.stop();
  await backup.start();
});
