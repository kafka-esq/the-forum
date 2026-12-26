import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';
import { get } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

// The release build runs these same scenarios against the unpacked binary.
const executable = process.env.COMMON_ROOM_TEST_EXECUTABLE;
const command = executable ? resolve(executable) : process.execPath;
const prefix = executable ? [] : [resolve(import.meta.dirname, '..', 'peer.mjs')];
const loop = '127.0.0.1';

// Probe distinct ranges so a developer's running demo can stay open.
async function ports() {
  for (let trial = 0; trial < 20; trial++) {
    const base = randomInt(12000, 45000);
    const sites = [];
    try {
      for (let i = 0; i < 6; i++) {
        const server = createServer();
        await new Promise((ok, fail) => {
          server.once('error', fail);
          server.listen(base + i, loop, ok);
        });
        sites.push(server);
      }
      return base;
    } catch (e) { if (e.code !== 'EADDRINUSE') throw e; }
    finally { await Promise.all(sites.map(s => new Promise(ok => s.close(ok)))); }
  }
  throw Error('No free test ports.');
}

async function setup(t) {
  const base = await ports();
  const root = mkdtempSync(join(tmpdir(), 'relay-runtime-'));
  const children = new Set(), tokens = new Map();
  t.after(async () => {
    await Promise.all([...children].map(child => child.stop()));
    rmSync(root, { recursive: true, force: true });
  });

  function device(i) {
    const cwd = join(root, String(i));
    mkdirSync(cwd, { recursive: true });
    const origin = 'http://' + loop + ':' + (base + i);
    const options = { cwd, env: {
      ...process.env, RELAY_WEB_PORT: String(base + i), RELAY_PEER_PORT: String(base + 3 + i), RELAY_HOME: join(cwd, 'private')
    }};
    const state = async () => {
      const response = await fetch(origin + '/api/state');
      assert.equal(response.status, 200);
      return response.json();
    };
    const post = async (body, path = '/api/post', headers = {}) => {
      const res = await fetch(origin + path, {
        method: 'POST', headers: { 'content-type': 'application/json', origin, authorization:'Bearer '+tokens.get(origin), ...headers }, body: JSON.stringify(body)
      });
      return res.status;
    };
    const until = async check => {
      for (let n = 0; n < 160; n++) {
        const value = await state();
        if (check(value)) return value;
        await delay(50);
      }
      throw Error('Timed out waiting for peer ' + i);
    };
    async function launch(...args) {
      const p = spawn(command, [...prefix, ...args], options);
      const done = new Promise(resolve => p.once('exit', resolve));
      const instance = {
        async stop() {
          p.kill('SIGTERM');
          await done;
          children.delete(instance);
        }
      };
      children.add(instance);
      await new Promise((ok, fail) => {
        let text = '';
        p.stdout.on('data', data => { text += data; if (text.includes('Press Ctrl+C')) {
          for (const [,address,key] of text.matchAll(/(http:\/\/127\.0\.0\.1:\d+)\/#key=([\w-]+)/g)) tokens.set(address,key);
          ok();
        } });
        p.stderr.on('data', data => { text += data; });
        p.once('error', fail);
        p.once('exit', () => fail(Error('Peer quit during startup. ' + text)));
      });
      return instance;
    }
    return { cwd, origin, options, launch, state, post, until };
  }
  return [0, 1, 2].map(device);
}

test('demo uses three stores, same-origin writes, offline toggle and journal recovery', { timeout: 25000 }, async t => {
  const [sam, alice, bob] = await setup(t);
  const demo = await sam.launch('demo');
  const first = await sam.until(s => s.connected.length === 2);
  assert.equal(first.events.length, 0);
  assert(!JSON.stringify(first).includes('secret'));
  const wrongHost = await new Promise((ok, fail) => {
    get(sam.origin + '/api/state', { headers: { host: 'untrusted.invalid' } }, response => {
      response.resume();
      ok(response.statusCode);
    }).on('error', fail);
  });
  assert.equal(wrongHost, 403);
  assert.equal((await fetch(sam.origin + '/api/online', { method: 'POST' })).status, 403);
  assert.equal((await fetch(sam.origin + '/.relay/demo/Sam/identity.json')).status, 404);
  assert.equal(await alice.post({ room: 'runs', content: 'No' }, '/api/post', { origin: 'http://example.invalid' }), 403);
  assert.equal(await sam.post({}, '/api/post', { 'content-type': 'text/plain' }), 415);
  assert.equal(await sam.post({ online: false }, '/api/online'), 200);
  await alice.until(s => s.connected.length === 1);
  assert.equal(await sam.post({ room: 'gear', content: 'Offline post' }), 200);
  assert.equal(await alice.post({ room: 'runs', content: 'Run Saturday?' }), 200);
  const [op] = (await bob.until(s => s.events.length === 1)).events;
  assert.equal(await bob.post({ room: 'gear', parent: op.id, content: 'Wrong room' }), 400);
  assert.equal(await bob.post({ room: 'runs', parent: op.id, content: 'Meet at nine' }), 200);
  await alice.until(s => s.events.length === 2);
  assert.equal(await alice.post({ online: false }, '/api/online'), 200);
  assert.equal((await sam.state()).events.length, 1);
  assert.equal(await sam.post({ online: true }, '/api/online'), 200);
  const after = await sam.until(s => s.events.length === 3);
  const bobId = (await bob.state()).me;
  assert.equal(after.via[op.id], bobId);
  assert.equal(after.events.find(e => e.id === op.id).signature, op.signature);
  assert.equal((await alice.state()).events.length, 2);
  await bob.until(s => s.events.length === 3);
  assert.deepEqual(new Set(after.log.map(item => item.type)), new Set(['EVENT','HAVE','WANT']));
  await demo.stop();
  await sam.launch('demo');
  const restored = await sam.state();
  assert.equal(restored.me, first.me);
  assert.deepEqual(restored.via, after.via);
  assert.deepEqual(restored.events, after.events);
  await alice.until(s => s.events.length === 3);
});

test('three independent processes exchange only public cards and relay while founders are down', { timeout: 25000 }, async t => {
  const users = await setup(t);
  const names = ['Sam','Alice','Bob'];
  const cards = users.map((user,i) => {
    execFileSync(command, [...prefix, 'init', names[i], loop], user.options);
    const path = join(user.cwd, names[i] + '.peer.json');
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(path, 'utf8'))).sort(), ['box','host','id','name','port','proof']);
    return path;
  });
  const [sam,alice,bob] = users;
  const [s,a] = await Promise.all(users.map((u,i) => u.launch('start', ...cards.filter((_, j) => j !== i))));
  await Promise.all(users.map(u => u.until(v => v.connected.length === 2)));
  await s.stop();
  assert.equal(await alice.post({ room: 'runs', content: 'Via Bob' }), 200);
  const source = await alice.state();
  const copy = await bob.until(v => v.events.length === 1);
  await a.stop();
  await sam.launch('start');
  const result = await sam.until(v => v.events.length === 1);
  assert.deepEqual(result.events, source.events);
  assert.equal(result.events[0].author, source.me);
  assert.equal(result.via[result.events[0].id], copy.me);
});
