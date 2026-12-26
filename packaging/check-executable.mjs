// Usage: node packaging/check-executable.mjs /path/to/common-room
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createPublicKey, randomInt, verify } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

assert.equal(process.argv.length, 3, 'Pass the path to the packaged executable as the sole argument.');
const executable = resolve(process.argv[2]);
const loopback = '127.0.0.1';

async function pickPorts() {
  for (let tries = 0; tries < 20; tries++) {
    const base = randomInt(21000, 29000), held = [];
    try {
      for (let i = 0; i < 6; i++) {
        const s = createServer();
        await new Promise((ok, fail) => s.once('error', fail).listen(base + i, loopback, ok));
        held.push(s);
      }
      return base;
    } catch (e) { if (e.code !== 'EADDRINUSE') throw e; }
    finally { await Promise.all(held.map(s => new Promise(ok => s.close(ok)))); }
  }
  throw Error('No available test ports');
}

const base = await pickPorts();
const cwd = mkdtempSync(join(tmpdir(), 'common room smoke-'));
const env = { ...process.env, RELAY_HOME: join(cwd, 'data'), RELAY_WEB_PORT: String(base), RELAY_PEER_PORT: String(base + 3) };
let child, done, logs, ended;
async function stop() {
  if (!child || ended) return;
  const watchdog = setTimeout(() => child.kill('SIGKILL'), 5000);
  try { child.kill('SIGTERM'); await done; }
  finally { clearTimeout(watchdog); }
}
function start() {
  logs = ''; ended = false;
  child = spawn(executable, ['demo'], { env, cwd, stdio: ['ignore','pipe','pipe'] });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { logs += chunk; });
  child.once('error', e => { logs += e.message; });
  done = new Promise(ok => child.once('close', () => { ended = true; ok(); }));
}
function peer(index) {
  const origin = 'http://' + loopback + ':' + (base+index);
  async function request(path, body) {
    const token = logs.split(origin+'/#key=')[1]?.split(/\s/)[0];
    const res = await fetch(origin+path, {
      headers: { origin, authorization:'Bearer '+token, 'content-type': 'application/json', connection: 'close' },
      signal: AbortSignal.timeout(3000),
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {})
    });
    assert.equal(res.status, 200, path+' returned '+res.status);
    return path.startsWith('/api/') ? res.json() : res.text();
  }
  async function until(check = () => true) {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      if (ended) throw Error('Executable stopped before the check finished');
      let state;
      try { state = await request('/api/state'); }
      catch (e) { if (!['ECONNREFUSED','ECONNRESET'].includes(e.cause?.code)) throw e; }
      if (state && !state.locked && check(state)) return state;
      await delay(75);
    }
    throw Error('Timed out waiting for peer '+index+' '+check);
  }
  return { until, html: (path='/') => request(path), online: online => request('/api/online', { online }),
    post: (content, parent = null) => request('/api/post', { room:'runs', content, parent }) };
}

const peers = [0,1,2].map(peer);
const [sam, alice, bob] = peers;
try {
  start();
  const first = await Promise.all(peers.map(p => p.until(s => s.connected.length === 2)));
  assert.equal(new Set(first.map(s => s.me)).size, 3);
  for (const p of peers) {
    const html = await p.html();
    assert(html.includes('Common Room') && html.includes('id="composer"'), 'Missing desktop client.');
    assert(/const DESKTOP\s*=\s*true/.test(html), 'Desktop did not start in local peer mode.');
  }
  const advanced = await sam.html('/advanced.html');
  const browser = await sam.html('/Common-Room-Client.html');
  assert(advanced.includes('id="composer"') && advanced.includes('id="governance"'), 'Missing advanced view.');
  assert(/const DESKTOP\s*=\s*false/.test(browser), 'Missing independent browser client.');
  console.log('PASS  Three live peers on loopback, desktop, advanced view and browser client.');
  await sam.post('Saturday run?');
  const [root] = (await alice.until(s => s.events.length === 1)).events;
  await bob.until(s => s.events.length === 1);
  await sam.online(false);
  await alice.until(s => s.connected.length === 1);
  await alice.post('Meet at the bridge at nine.', root.id);
  const original = (await alice.until()).events.find(e => e.parent === root.id);
  assert.equal(original.author, first[1].me);
  await bob.until(s => s.events.some(e => e.id === original.id));
  await alice.online(false);
  await bob.until(s => s.connected.length === 0);
  assert.equal((await sam.until()).events.length, 1);
  await sam.online(true);
  const received = await sam.until(s => s.events.length === 2);
  assert.deepEqual(received.connected, [first[2].me]);
  assert.deepEqual(received.events.find(e => e.id === original.id), original);
  assert.equal(received.via[original.id], first[2].me);
  const key = createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:original.author},format:'jwk'});
  const bytes = JSON.stringify(['relay.post.v1', original.room, original.author, original.time, original.parent, original.content]);
  assert(verify(null, Buffer.from(bytes), key, Buffer.from(original.signature, 'base64url')));
  console.log('PASS  Alice signed the reply. Sam received the identical post through Bob while Alice was offline.');
  await stop();
  start();
  for (const [i,p] of peers.entries()) {
    const restored = await p.until(s => s.connected.length === 2);
    assert.equal(restored.me, first[i].me);
    assert.deepEqual(restored.events, received.events);
    if (i === 0) assert.deepEqual(restored.via, received.via);
  }
  console.log('PASS  All keys, post history and Sam’s recorded delivery route survived a full restart.');
} catch(e) { console.error(logs.replace(/#key=[\w-]+/g,'#key=REDACTED')); throw e; }
finally { await stop(); rmSync(cwd,{recursive:true,force:true}); }
