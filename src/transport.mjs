// Node-only link for a small fixed roster on loopback or an explicitly trusted LAN.
// Frames provide authentication and integrity. Only the DM payload inside a
// MAIL envelope is end-to-end encrypted. Keep this listener off the internet.
import net from 'node:net';
import { createPlan, createRoutes, DIRECT, STEP } from './routing.mjs';
import { createPublicKey, randomBytes, sign, verify } from 'node:crypto';

const MAX_LINE = 1024 * 1024;
const MAX_QUEUE = 8 * MAX_LINE;
const HELLO_MS = 5000;
const PING_MS = 15000;
const encode = value => Buffer.from(JSON.stringify(value), 'utf8');

function canonical(value, length) {
  if (typeof value !== 'string' || value.length !== Math.ceil(length * 4 / 3)) return false;
  const bytes = Buffer.from(value, 'base64url');
  return bytes.length === length && bytes.toString('base64url') === value;
}

export function createTransport({ id, group, privateKey, peers, onMessage, onStatus, onNeighbour, onError }) {
  if (typeof group !== 'string' || !group || group.length > 4096) throw Error('Invalid group');
  if (privateKey?.asymmetricKeyType !== 'ed25519' || privateKey.type !== 'private' ||
      createPublicKey(privateKey).export({ format: 'jwk' }).x !== id) throw Error('Key mismatch');
  const roster = new Map();
  for (const { id: who, host = '127.0.0.1', port } of peers) {
    if (!canonical(who, 32) || roster.has(who)) throw Error('Invalid or duplicate member');
    if (!net.isIPv4(host) || host === '0.0.0.0' ||
        !Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid endpoint');
    const key = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: who } });
    roster.set(who, { host, port, key });
  }
  const local = roster.get(id);
  if (!local) throw Error('Local member missing');
  const sockets = new Set(), dialing = new Set(), links = new Map();
  const routes = createRoutes(createPlan(roster.keys(),group),id);
  const requested = new Map();
  let targets = new Set();
  let server, timer, lifecycle = Promise.resolve();

  function report(error) {
    try { onError?.(error); } catch { /* Shutdown must still be possible. */ }
  }
  function notify(fn, ...args) {
    try { Promise.resolve(fn?.(...args)).catch(report); } catch (e) { report(e); }
  }

  function attach(socket, expected = null) {
    sockets.add(socket);
    socket.setNoDelay().setEncoding('utf8');
    const nonce = randomBytes(32).toString('base64url');
    const deadline = setTimeout(() => socket.destroy(), HELLO_MS);
    let remote, tx, rx, link, partial = '', sent = 0, received = 0;
    let lastRx = Date.now(), lastTx = lastRx;
    let localMode = -1, remoteMode = -1, neighbour = false;
    function refreshRole() {
      const active = localMode === 2 || remoteMode === 2;
      if (neighbour !== active) {
        neighbour = active;
        notify(onNeighbour,remote,active);
      }
    }
    function update(now) {
      const mode = targets.has(remote) ? 2 : (requested.get(remote) ?? 0) > now ? 1 : 0;
      if (mode !== localMode) {
        if (!send('route',mode)) return socket.destroy();
        localMode = mode;
        refreshRole();
      }
      if (mode === 0 && remoteMode === 0) socket.end();
    }

    function write(msg) {
      const line = JSON.stringify(msg) + '\n';
      const bytes = Buffer.byteLength(line);
      if (socket.destroyed || !socket.writable || bytes > MAX_LINE) return false;
      if (socket.writableLength + bytes > MAX_QUEUE) {
        socket.destroy(); // Reconnection lets the application request missing events.
        return false;
      }
      socket.write(line); // false from write() still means the bytes were queued.
      lastTx = Date.now();
      return true;
    }
    function send(kind, body) {
      try {
        // Freeze caller-provided JSON once, including any toJSON transformation.
        const payload = JSON.stringify(body);
        if (payload === undefined || Buffer.byteLength(payload) > MAX_LINE) return false;
        const message = JSON.parse(payload);
        const data = [kind, sent + 1, message];
        const signature = sign(null, encode([...tx, ...data]), privateKey).toString('base64url');
        if (!write([...data, signature])) return false;
        sent++;
        return true;
      } catch { return false; }
    }
    function handle(msg) {
      if (!Array.isArray(msg)) return false;
      if (!remote) {
        const [kind, who, challenge] = msg;
        if (kind !== 'hello' || msg.length !== 3 || !roster.has(who) || links.has(who) ||
            who === id || (expected ? who !== expected : dialing.has(who) && who > id) || !canonical(challenge, 32)) return false;
        remote = who;
        // Both nonces, direction, roster scope and protocol version are signed.
        tx = ['relay/tcp/2', group, id, nonce, remote, challenge];
        rx = ['relay/tcp/2', group, remote, challenge, id, nonce];
        if (!expected && !write(['hello', id, nonce])) return false;
        return write(['proof', sign(null, encode(tx), privateKey).toString('base64url')]);
      }
      const { key } = roster.get(remote);
      if (!link) {
        if (msg.length !== 2 || msg[0] !== 'proof' || !canonical(msg[1], 64) || links.has(remote) ||
            !verify(null, encode(rx), key, Buffer.from(msg[1], 'base64url'))) return false;
        clearTimeout(deadline);
        link = {
          send: frame => send('data', frame),
          tick(now) {
            update(now);
            if (now - lastRx > 3 * PING_MS) socket.destroy();
            else if (now - lastTx >= PING_MS) send('ping', null);
          },
        };
        links.set(remote, link);
        routes.up(remote);
        notify(onStatus, remote, true);
        update(Date.now());
        return true;
      }
      const [kind, seq, body, signature] = msg;
      if (msg.length !== 4 || !['data','ping','route'].includes(kind) || seq !== received + 1 ||
          !canonical(signature, 64) ||
          !verify(null, encode([...rx, kind, seq, body]), key, Buffer.from(signature, 'base64url'))) {
        return false;
      }
      received = seq;
      lastRx = Date.now();
      if (kind === 'route') {
        if (![0,1,2].includes(body)) return false;
        remoteMode = body;
        refreshRole();
        if (!localMode && !remoteMode) socket.end();
      } else if (kind === 'data') notify(onMessage, remote, body);
      return true;
    }

    if (expected) socket.once('connect', () => write(['hello', id, nonce]));
    socket.on('data', chunk => {
      try {
        const parts = chunk.split('\n');
        const tail = parts.pop();
        for (const line of parts) {
          const full = partial + line;
          partial = '';
          if (Buffer.byteLength(full) >= (link ? MAX_LINE : 1024) ||
              !handle(JSON.parse(full))) return socket.destroy();
        }
        partial += tail;
        if (partial.length >= (link ? MAX_LINE : 1024)) socket.destroy();
      } catch {
        socket.destroy(); // Unparseable or invalid input ends just this connection.
      }
    });
    socket.on('error', () => socket.destroy()); // Offline peers are expected.
    socket.once('close', () => {
      clearTimeout(deadline);
      sockets.delete(socket);
      if (expected) dialing.delete(expected);
      if (expected && !link && !links.has(expected) && server) routes.failed(expected,Date.now());
      if (link && links.get(remote) === link) {
        if (neighbour) notify(onNeighbour,remote,false);
        links.delete(remote);
        notify(onStatus, remote, false);
      }
    });
  }

  function dial(who, now, firstDirectCall = false) {
    if (!server || dialing.has(who) || links.has(who) || (!firstDirectCall && !routes.ready(who,now))) return;
    const {host,port} = roster.get(who);
    const socket = new net.Socket();
    routes.begin(who,now);
    dialing.add(who);
    attach(socket, who);
    socket.connect({host,port});
  }
  function request(who) {
    if (!server || who===id || !roster.has(who)) return;
    const now = Date.now();
    // A public probe may have failed just before this peer came online.
    // Let one new direct session try immediately within the mailbox grace
    // period. Repeated requests and periodic retries still obey backoff.
    const firstDirectCall = (requested.get(who) ?? 0) <= now;
    requested.set(who,now+DIRECT);
    if (links.has(who)) links.get(who).tick(now);
    else dial(who,now,firstDirectCall);
  }
  function tick() {
    if (!server) return;
    const now = Date.now();
    targets = routes.targets(now,links);
    for (const link of links.values()) link.tick(now);
    for (const who of targets) dial(who,now);
    for (const [who,until] of requested) {
      if (until<=now) requested.delete(who);
      else dial(who,now);
    }
  }

  async function start() {
    if (server) return;
    const listener = net.createServer(socket => attach(socket));
    listener.maxConnections = Math.max(8, 2 * roster.size);
    await new Promise((resolve, reject) => {
      listener.once('error', reject);
      listener.listen(local.port, local.host, () => {
        listener.off('error', reject);
        listener.on('error', report);
        resolve();
      });
    });
    server = listener;
    timer = setInterval(tick, STEP);
    tick();
  }

  async function stop() {
    if (!server) return;
    clearInterval(timer);
    const listener = server;
    server = null;
    routes.reset(); requested.clear(); targets.clear();
    await Promise.all([
      new Promise(resolve => listener.close(resolve)),
      ...Array.from(sockets, socket => new Promise(resolve => {
        socket.once('close', resolve);
        socket.destroy();
      })),
    ]);
  }

  function enqueue(change) {
    const task = lifecycle.then(change);
    lifecycle = task.catch(() => {});
    return task;
  }
  return {
    request,
    start: () => enqueue(start),
    stop: () => enqueue(stop),
    send: (peerId, frame) => links.get(peerId)?.send(frame) ?? false,
  };
}
