import test from 'node:test';
import {privateAddress,linkedServer} from '../src/link-server.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { request as http } from 'node:http';
import { request as https } from 'node:https';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const executable = process.env.COMMON_ROOM_TEST_EXECUTABLE;
const command = executable ? resolve(executable) : process.execPath;
const prefix = executable ? [] : [resolve(import.meta.dirname, '..', 'peer.mjs')];
const host = '127.0.0.1';
const openssl = spawnSync('openssl', ['version'], {stdio:'ignore'});

const close = server => new Promise(ok => server.close(ok));

// Five-port blocks in 5000–11999 avoid the runtime and mesh suites and the
// usual Linux ephemeral range. Keep the first port bound across child starts
// and restarts so parallel copies of this test cannot take the same block.
async function reservePorts(t) {
  for (let trial = 0; trial < 30; trial++) {
    const base = 5000 + 5 * randomInt(1400);
    const reserved = [];
    try {
      for (let i = 0; i < 5; i++) {
        const server = createServer(socket => socket.destroy());
        server.listen(base + i, host);
        await once(server, 'listening');
        reserved.push(server);
      }
      t.after(() => Promise.all(reserved.filter(server => server.listening).map(close)));
      return reserved.slice(1);
    } catch (error) {
      await Promise.all(reserved.map(close));
      if (error.code !== 'EADDRINUSE') throw error;
    }
  }
  throw Error('Could not reserve loopback ports for the link test.');
}

function client(origin, ca) {
  return (route, body, token, expected = 200, extra = {}) => new Promise((resolve, reject) => {
    const headers = {origin, 'content-type':'application/json', ...extra};
    if (token) headers.authorization = 'Bearer ' + token;
    const send = ca ? https : http;
    const req = send(origin + '/api/' + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers, ca, rejectUnauthorized:true, agent:false
    }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; });
      res.on('error', reject);
      res.on('end', () => {
        try {
          const label = origin + '/api/' + route + ' returned ' + res.statusCode;
          assert.equal(res.headers['cache-control'], 'no-store', label);
          if (expected === 'denied') assert(res.statusCode >= 400 && res.statusCode < 500, label);
          else assert.equal(res.statusCode, expected, label);
          const value = JSON.parse(text);
          if (res.statusCode >= 400) assert.deepEqual(Object.keys(value), ['error'], label);
          resolve(value);
        } catch (error) { reject(error); }
      });
    });
    req.on('error', reject);
    req.setTimeout(5000, () => req.destroy(Error('Timed out on ' + route)));
    req.end(JSON.stringify(body));
  });
}

function checkDirectory(dir, secrets) {
  for (const entry of readdirSync(dir, {withFileTypes:true})) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) checkDirectory(path, secrets);
    else {
      const file = readFileSync(path);
      assert(!secrets.some(value => file.includes(value)), 'Unexpected link credential in ' + entry.name);
    }
  }
}

test('linking is opt-in and only binds an explicit private address',()=>{
  assert.equal(linkedServer({}),null);
  for (const address of ['127.0.0.1:443','100.64.0.1:1','192.168.1.9:65535','10.2.3.4:9443','172.31.2.4:443'])
    assert.equal(privateAddress(address),true);
  for (const address of ['0.0.0.0:443','224.0.0.1:5','172.32.0.1:443','127.0.0.1:0','127.1:443',
      '127.0.0.1:65536','192.168.1.9:443:0','localhost:9443','100.128.0.1:443','8.8.8.8:443','[::]:443',''])
    assert.equal(privateAddress(address),false);
  assert.throws(()=>linkedServer({address:'127.0.0.1:4443'}),/certificate/);
  for (const deviceLimit of ['0','-1','1.5','Infinity','2.0',''])
    assert.throws(()=>linkedServer({address:'127.0.0.1:443',keyFile:'x',certFile:'y',deviceLimit}),/LIMIT/);
});

test('a desktop owner approves and revokes an independent HTTPS session on a private peer', {
  skip: openssl.error?.code === 'ENOENT' && 'OpenSSL is required for the disposable TLS certificate',
  timeout: 45000
}, async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'forum-link-'));
  let stop, owner;
  t.after(async () => {
    await stop?.();
    rmSync(cwd, {recursive:true, force:true});
  });
  const cert = join(cwd, 'cert.pem'), key = join(cwd, 'key.pem');
  execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
    '-subj','/CN=localhost','-addext','subjectAltName=IP:' + host,
    '-keyout',key,'-out',cert], {cwd, stdio:'pipe'});
  const reserved = await reservePorts(t);
  const [web, tcp, second, tls] = reserved.map(server => String(server.address().port));
  const env = {...process.env, RELAY_HOME:join(cwd,'host'), RELAY_WEB_PORT:web, RELAY_PEER_PORT:tcp,
    FORUM_LINK_ADDRESS:host + ':' + tls, FORUM_LINK_CERT:cert, FORUM_LINK_KEY:key, FORUM_DEVICE_LIMIT:'2'};
  const localOrigin = 'http://' + host + ':' + web, remoteOrigin = 'https://' + host + ':' + tls;
  const local = client(localOrigin), remote = client(remoteOrigin, readFileSync(cert));
  execFileSync(command, [...prefix, 'init','River',host], {cwd, env});
  execFileSync(command, [...prefix, 'init','Ash',host], {cwd,
    env:{...env, RELAY_HOME:join(cwd,'other'), RELAY_PEER_PORT:second}});

  async function start(...args) {
    await stop?.();
    const proc = spawn(command, [...prefix, 'start', ...args], {cwd, env});
    const done = new Promise(ok => proc.once('close', ok));
    stop = async () => { proc.kill('SIGTERM'); await done; };
    owner = await new Promise((ok, fail) => {
      let output = '', error = '';
      proc.stdout.on('data', chunk => {
        output += chunk;
        if (output.includes('Press Ctrl+C')) ok(output.match(/#key=([\w-]{43})/)?.[1]);
      });
      proc.stderr.on('data', chunk => { error += chunk; });
      proc.once('error', fail);
      proc.once('close', () => fail(Error('The private peer exited during startup. ' + error)));
    });
    assert(owner, 'Expected a private host credential');
  }
  const devices = (action, id) => local('devices', {action, id}, owner);
  const list = () => devices('list');
  const locked = async (api, token) => assert.deepEqual(await api('state', undefined, token), {locked:true});
  const claim = (proof, expected) => remote('link', {action:'claim',proof}, null, expected);
  async function invite() {
    const link = new URL((await devices('invite')).url);
    assert.equal(link.origin, remoteOrigin);
    assert.equal(link.pathname + link.search, '/');
    assert(/^#link=[\w-]{43}$/.test(link.hash));
    return link.hash.slice(6);
  }
  async function request(ticket) {
    const {proof, code, expires} = await remote('link', {action:'request',ticket});
    assert(proof && proof !== ticket && expires > Date.now());
    assert.match(code, /^\d{6}$/);
    const {pending} = await list();
    assert(pending.id && pending.code === code && pending.expires === expires);
    assert.deepEqual(await claim(proof), {waiting:true});
    return {proof, id:pending.id, code};
  }
  async function pair() {
    const ticket = await invite();
    const {proof, id, code} = await request(ticket);
    assert.deepEqual(await devices('approve', id), {ok:true});
    const {token, expires} = await claim(proof);
    assert(token && expires > Date.now());
    assert.equal(new Set([ticket,proof,token,owner]).size, 4);
    await claim(proof, 'denied');
    const {pending, sessions} = await list();
    assert.equal(pending, null);
    assert.deepEqual(sessions, [{id,code,expires}]);
    return {ticket,proof,token,id};
  }

  await Promise.all(reserved.map(close));
  await start('Ash.peer.json');
  const state = await local('state', undefined, owner);
  assert.equal(state.linking, true);
  assert.equal(state.deviceLimit, 2);
  const post = {room:state.rooms[0].id, content:'From a linked browser'};
  await locked(remote);
  await locked(remote, owner);
  await remote('post', post, owner, 403);
  await local('devices', {action:'invite'}, null, 403);
  await local('devices', {action:'invite'}, owner, 403, {origin:remoteOrigin});
  const ticket = await invite();
  const body = {action:'request',ticket};
  await local('link', body, owner, 403);
  await remote('link', body, null, 403, {host:new URL(localOrigin).host});
  await remote('link', body, null, 403, {origin:localOrigin});
  await remote('link', body, null, 415, {'content-type':'text/plain'});
  assert.equal((await list()).pending, null);
  const rejected = await request(ticket);
  await locked(remote, ticket);
  await locked(remote, rejected.proof);
  await remote('link', body, null, 'denied');
  await devices('deny', rejected.id);
  await claim(rejected.proof, 'denied');
  assert.equal((await list()).sessions.length, 0);

  const first = await pair();
  await locked(local, first.token);
  await local('devices', {action:'invite'}, first.token, 403);
  await remote('devices', {action:'list'}, first.token, 403);
  await remote('quit', {confirm:true}, first.token, 403);
  await remote('quit', {confirm:true,backup:true}, first.token, 403);
  await remote('post', post, first.token, 403, {origin:localOrigin});
  await local('devices', {action:'invite'}, owner, 'denied'); // host plus one session
  const linked = await remote('state', undefined, first.token);
  assert.equal(linked.me, state.me);
  assert.equal(linked.linked, true);
  assert.equal(linked.canQuit, false);
  assert(!linked.linking && !linked.deviceLimit);
  assert(![owner,first.token,first.proof,first.ticket].some(value => JSON.stringify(linked).includes(value)));
  assert.deepEqual(linked.events, []);
  await remote('post', post, first.token);
  const {events} = await local('state', undefined, owner);
  assert.equal(events.length, 1);
  assert.equal(events[0].author, state.me);
  assert.equal(events[0].content, post.content);
  assert.deepEqual((await remote('state', undefined, first.token)).events, events);
  // One identity on two screens cannot supply the second vote.
  const charter=await local('governance',{action:'create',name:'Reading group'},owner);
  const motion=await remote('governance',{action:'propose',community:charter.id,type:'notice',value:'Thursday'},first.token);
  const duplicate={action:'vote',proposal:motion.id,yes:true};
  await local('governance',duplicate,owner,'denied');
  await remote('governance',duplicate,first.token,'denied');
  const [community]=(await local('state',undefined,owner)).governance;
  assert.equal(community.voters.length,2);
  assert.equal(community.proposals[0].yes,1);
  assert.equal(community.proposals[0].status,'open');
  await devices('revoke', first.id);
  await locked(remote, first.token);
  await remote('post', post, first.token, 403);

  const secondSession = await pair();
  await remote('unlink', {}, secondSession.token);
  await locked(remote, secondSession.token);
  assert.equal((await list()).sessions.length, 0);
  const active = await pair();
  const previous = owner;
  await start('--offline');
  await assert.rejects(remote('state', undefined, active.token), {code:'ECONNREFUSED'});
  assert.equal((await local('state', undefined, owner)).online, false);
  await local('devices', {action:'invite'}, owner, 403);
  checkDirectory(env.RELAY_HOME, [previous, active.token, active.proof, active.ticket, first.token]);
  await start();
  await locked(local, previous);
  await locked(remote, active.token);
  await claim(active.proof, 'denied');
  assert.equal((await list()).sessions.length, 0);
  assert.deepEqual((await local('state', undefined, owner)).events, events);
});
