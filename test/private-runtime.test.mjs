import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const executable = process.env.COMMON_ROOM_TEST_EXECUTABLE;
const command = executable ? resolve(executable) : process.execPath;
const prefix = executable ? [] : [resolve(import.meta.dirname, '..', 'peer.mjs')];
const host = '127.0.0.1';
// Each peer needs one path into the overlay. We check end-to-end readiness by
// waiting for Alice's board and Sam's post to arrive through those paths.
const linked = s => s.online && s.connected.length > 0;

async function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'common-room-private-'));
  const reserved = [], children = new Set();
  t.after(async () => {
    for (const server of reserved) if (server.listening) server.close();
    await Promise.all([...children].map(child => child.stop()));
    rmSync(root, { recursive: true, force: true });
  });
  async function port() {
    const server = createServer();
    reserved.push(server);
    await new Promise((ok, fail) => server.once('error', fail).listen(0, host, ok));
    return String(server.address().port);
  }

  async function device(name) {
    const cwd = join(root, name);
    mkdirSync(cwd);
    const web = await port(), tcp = await port();
    const origin = 'http://' + host + ':' + web;
    const options = { cwd, env: { ...process.env, RELAY_WEB_PORT: web, RELAY_PEER_PORT: tcp, RELAY_HOME: join(cwd, 'private') } };
    execFileSync(command, [...prefix, 'init', name, host], options);
    const card = join(cwd, name + '.peer.json');
    const { id } = JSON.parse(readFileSync(card, 'utf8'));
    let instance, token;
    async function start(...cards) {
      const proc = spawn(command, [...prefix, 'start', ...cards], options);
      const done = new Promise(ok => proc.once('close', ok));
      const child = {
        async stop() {
          proc.kill('SIGTERM');
          await done;
          children.delete(child);
        }
      };
      instance = child;
      children.add(child);
      const previous = token;
      token = await new Promise((ok, fail) => {
        let output = '', error = '';
        proc.stdout.on('data', data => {
          output += data;
          if (output.includes('Press Ctrl+C')) ok(output.match(/#key=([\w-]+)/)?.[1]);
        });
        proc.stderr.on('data', data => { error += data; });
        proc.once('error', fail);
        proc.once('close', () => fail(Error(name + ' failed to start. ' + error)));
      });
      assert(token && token !== previous, 'Expected a fresh private link for ' + name);
      if (previous) assert(!('private' in await state(previous)));
    }
    const auth = key => key ? { authorization: 'Bearer ' + key } : {};
    async function state(key = token) {
      const response = await fetch(origin + '/api/state', { headers: { connection: 'close', ...auth(key) } });
      if (key !== token && [401, 403].includes(response.status)) return {};
      assert.equal(response.status, 200);
      return response.json();
    }
    async function post(route, body, expected = 200, key = token, source = origin) {
      const response = await fetch(origin + '/api/' + route, {
        method: 'POST', body: JSON.stringify(body),
        headers: { 'content-type': 'application/json', origin: source, connection: 'close', ...auth(key) }
      });
      const result = await response.text();
      assert.equal(response.status, expected, name + ' /api/' + route + ' ' + result);
      if (expected === 200) return JSON.parse(result);
    }
    async function until(check) {
      // A newly returned peer can miss the first two mailbox retry ticks.
      const deadline = Date.now() + 18000;
      do {
        const snapshot = await state();
        if (check(snapshot)) return snapshot;
        await delay(50);
      } while (Date.now() < deadline);
      throw Error('Timed out waiting for ' + name + ' ' + check);
    }
    return { id, cwd, card, start, stop: () => instance.stop(), state, post, until };
  }

  const peers = await Promise.all(['Sam', 'Alice', 'Bob', 'Cara', 'Dan', 'Eli'].map(device));
  await Promise.all(reserved.map(server => new Promise(ok => server.close(ok))));
  await Promise.all(peers.map(p => p.start(...peers.filter(q => q !== p).map(q => q.card))));
  await Promise.all(peers.map(p => p.until(linked)));
  return peers;
}

function checkFiles(dir, texts) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) checkFiles(path, texts);
    else {
      const data = readFileSync(path);
      for (const text of texts) assert(!data.includes(text), 'Private text found in ' + path);
    }
  }
}

test('six CLI peers sync a board, exchange private messages and clear three persistent mailboxes', { timeout: 70000 }, async t => {
  const peers = await setup(t);
  const [sam, alice, bob, cara, dan, eli] = peers;
  const relays = [bob, cara, dan];
  const first = 'Direct delivery 21809', second = 'Relay after restart 31607', third = 'Two willing hosts 77219';
  const board = { name: 'Cycling', format: 'board' };
  const dm = content => ({ to: alice.id, content });
  const hostPolicy = { enabled: true, limit: 64, approved: [] };
  const copies = n => s => s.private.mailbox.count === n;
  const received = text => s => s.private.messages.some(m => m.content === text && m.status === 'received');
  const delivered = text => s => s.private.messages.some(m => m.content === text && m.status === 'delivered');

  // Eli volunteers to host but Alice never authorizes him, even if an approved host drops out.
  async function checkUnapproved() {
    const state = await eli.until(linked);
    assert(hasBoard(state));
    assert(state.private.mailbox.enabled);
    assert(copies(0)(state));
    assert.equal(state.private.mailbox.used, 0);
    assert.deepEqual(state.private.messages, []);
    assert(![first, second, third].some(text => JSON.stringify(state).includes(text)));
    checkFiles(eli.cwd, [first, second, third]);
  }

  for (const key of [null, 'unrelated']) {
    await alice.post('rooms', board, 403, key);
    await sam.post('dm', dm(first), 403, key);
    await bob.post('mailbox', hostPolicy, 403, key);
  }
  await sam.post('dm', dm(first), 403, undefined, 'http://example.invalid');
  await sam.post('mailbox', hostPolicy, 403, undefined, 'http://example.invalid');
  assert.equal((await bob.state()).private.mailbox.enabled, false);
  assert.deepEqual((await alice.state()).private.mailbox.approved, []);
  const { id: room } = await alice.post('rooms', board);
  assert(room);
  const hasBoard = s => s.rooms.some(r => r.id === room && r.creator === alice.id && r.name === board.name && r.format === board.format);
  await Promise.all(peers.map(p => p.until(hasBoard)));
  await Promise.all([...relays, eli].map(p => p.post('mailbox', hostPolicy)));
  await alice.post('mailbox', { enabled: false, limit: 64, approved: relays.map(p => p.id) });
  await sam.post('dm', dm(first));
  const direct = await alice.until(received(first));
  const route = direct.private.messages.find(m => m.content === first).via;
  assert(route == null || route === sam.id, 'Direct delivery should bypass relays');
  await sam.until(delivered(first));
  await checkUnapproved();
  for (const key of [null, 'unrelated']) {
    const snapshot = await alice.state(key);
    assert(!('private' in snapshot));
    assert(!JSON.stringify(snapshot).includes(first));
  }

  // Alice's board keeps working while she is away. Only Bob comes back for the handoff.
  await alice.stop();
  await sam.until(s => !s.connected.includes(alice.id));
  const publicPost = { room, content: 'Saturday group ride?' };
  const hasPost = s => s.events.some(e => e.room === room && e.content === publicPost.content);
  await sam.post('post', publicPost);
  await Promise.all([bob, eli].map(p => p.until(hasPost)));
  await sam.post('dm', dm(second));
  const stored = await sam.until(s => s.private.messages.some(m => m.status === 'stored' && m.copies === 3));
  const { id } = stored.private.messages.find(m => m.content === second);
  for (const relay of relays) {
    const snapshot = await relay.until(copies(1));
    assert(snapshot.private.mailbox.used > 0 && snapshot.private.mailbox.used <= hostPolicy.limit * 1024);
    assert.deepEqual(snapshot.private.messages, []);
    assert(!JSON.stringify(snapshot).includes(second));
    checkFiles(relay.cwd, [first, second]);
  }
  await checkUnapproved();
  await Promise.all([sam, ...relays, eli].map(p => p.stop()));
  await bob.start();
  const restored = await bob.state();
  assert(copies(1)(restored) && hasBoard(restored) && hasPost(restored));
  await alice.start();
  const inbox = await alice.until(s => hasPost(s) && received(second)(s));
  const message = inbox.private.messages.find(m => m.id === id);
  assert.equal(message.from, sam.id);
  assert.equal(message.via, bob.id);
  await bob.until(copies(0));

  // Bob must hand off the delivery receipt while Alice is unreachable.
  await alice.stop();
  await sam.start();
  await sam.until(delivered(second));
  await Promise.all([alice, cara, dan, eli].map(p => p.start()));
  await Promise.all(peers.map(p => p.until(s => linked(s) && hasBoard(s) && hasPost(s))));
  await Promise.all(relays.map(p => p.until(copies(0))));
  assert.equal((await alice.state()).private.messages.filter(m => m.id === id).length, 1);

  // Approval is insufficient if a host has opted out.
  await dan.post('mailbox', { ...hostPolicy, enabled: false });
  await alice.stop();
  await sam.until(s => !s.connected.includes(alice.id));
  await sam.post('dm', dm(third));
  await Promise.all([bob, cara].map(p => p.until(copies(1))));
  assert(copies(0)(await dan.state()));
  await checkUnapproved();
  await alice.start();
  await alice.until(received(third));
  await sam.until(delivered(third));
  await checkUnapproved();
  await Promise.all(relays.map(p => p.until(copies(0))));
  for (const p of peers) {
    assert.deepEqual(await p.state(null), {locked:true});
    const {private:inbox,...roomState} = await p.state();
    assert(inbox);
    assert(hasBoard(roomState) && hasPost(roomState));
    assert.equal(roomState.events.length, 1);
    checkFiles(p.cwd, [first, second, third]);
    assert(![first, second, third].some(text => JSON.stringify(roomState).includes(text)));
  }
});
