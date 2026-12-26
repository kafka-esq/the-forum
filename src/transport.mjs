// Peer-to-peer TLS. Trust the exact keys in the roster, not DNS, certificate
// names or system CAs. Room posts are shared with the group. Private messages
// still use their own end-to-end encryption inside these hop-by-hop links.
import net from 'node:net';
import tls from 'node:tls';
import { constants, createHash, createPublicKey, randomBytes, sign, X509Certificate } from 'node:crypto';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import { createPlan, createRoutes, DIRECT, STEP } from './routing.mjs';

const ALPN = 'common-room/1';
const MAX_LINE = 1024 * 1024;
const MAX_QUEUE = 8 * MAX_LINE;
const HELLO_MS = 5000;
const PING_MS = 15000;
const MAX_INBOUND = 64, MAX_OUTBOUND = 64, MAX_DIALING = 8;

function canonical(value, length) {
  if (typeof value !== 'string' || value.length !== Math.ceil(length * 4 / 3)) return false;
  const bytes = Buffer.from(value, 'base64url');
  return bytes.length === length && bytes.toString('base64url') === value;
}

// Minimal X.509 v1 wrapper for a pre-existing Ed25519 key. No x509 tooling,
// filesystem access, external CA or extra persistent key is required. Only
// fixed fields and native public-key/signature bytes enter this DER encoding.
export function peerCertificate(privateKey) {
  function der(tag, ...parts) {
    const body = Buffer.concat(parts);
    const n = body.length;
    if (n > 255) throw Error('Unexpected peer certificate size.');
    return Buffer.concat([Buffer.from(n < 128 ? [tag,n] : [tag,0x81,n]),body]);
  }
  const seq = (...parts) => der(0x30,...parts);
  const oid = (...bytes) => der(0x06,Buffer.from(bytes));
  const algorithm = seq(oid(43,101,112)); // id-Ed25519 (RFC 8410)
  const name = seq(der(0x31,seq(oid(85,4,3),der(0x0c,Buffer.from('Common Room peer')))));
  const validity = seq(der(0x17,Buffer.from('700101000000Z')),der(0x18,Buffer.from('99991231235959Z')));
  const serial = randomBytes(16);
  serial[0] = (serial[0] & 127) | 64;
  const spki = createPublicKey(privateKey).export({format:'der',type:'spki'});
  const tbs = seq(der(2,serial),algorithm,name,validity,name,spki);
  const signature = der(3,Buffer.of(0),sign(null,tbs,privateKey));
  return new X509Certificate(seq(tbs,algorithm,signature)).toString();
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
    roster.set(who, { host, port });
  }
  const local = roster.get(id);
  if (!local) throw Error('Local member missing');
  const scope = createHash('sha256').update(JSON.stringify(['common-room.link.v1',group])).digest('base64url');
  const secureContext = tls.createSecureContext({
    cert:peerCertificate(privateKey), key:privateKey.export({format:'pem',type:'pkcs8'}),
    minVersion:'TLSv1.3', maxVersion:'TLSv1.3', sigalgs:'ed25519',
    ca:[], secureOptions:constants.SSL_OP_NO_TICKET
  });
  // OpenSSL verifies TLS CertificateVerify signatures. authenticate() below
  // replaces Web PKI chain/hostname validation with an exact roster-key pin.
  const tlsOptions = { secureContext, ALPNProtocols:[ALPN], requestCert:true, rejectUnauthorized:false };
  const sockets = new Set(), dialing = new Set(), links = new Map();
  const routes = createRoutes(createPlan(roster.keys(),group),id);
  const requested = new Map();
  let targets = new Set();
  let server, timer, lifecycle = Promise.resolve(), outbound = 0;

  function report(error) {
    try { onError?.(error); } catch { /* Shutdown must still be possible. */ }
  }
  function notify(fn, ...args) {
    try { return Promise.resolve(fn?.(...args)).catch(report); } catch (e) { report(e); }
  }

  function attach(socket, expected = null) {
    sockets.add(socket);
    socket.setNoDelay();
    const deadline = setTimeout(() => socket.destroy(), HELLO_MS);
    let remote, link, sent = 0, received = 0;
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
    function write(line) {
      const bytes = Buffer.byteLength(line);
      if (socket.destroyed || !socket.writable || bytes > MAX_LINE) return false;
      if (socket.writableLength + bytes > MAX_QUEUE) {
        socket.destroy(); // Reconnection lets peers request missing events.
        return false;
      }
      socket.write(line);
      lastTx = Date.now();
      return true;
    }
    function send(kind, body) {
      try {
        const payload = JSON.stringify(body);
        if (payload === undefined || !Number.isSafeInteger(sent + 1)) return false;
        if (!write('["'+kind+'",'+(sent+1)+','+payload+']\n')) return false;
        sent++;
        return true;
      } catch { return false; }
    }
    const hello = () => write(JSON.stringify(['hello',id,remote,scope])+'\n');

    async function handle(msg) {
      if (!Array.isArray(msg)) return false;
      if (!link) {
        if (msg.length !== 4 || msg[0] !== 'hello' || msg[1] !== remote || msg[2] !== id ||
            msg[3] !== scope || links.has(remote) || (!expected && !hello())) return false;
        clearTimeout(deadline);
        link = {
          send: frame => send('data', frame),
          tick(now) {
            update(now);
            if (now - lastRx > 3 * PING_MS) socket.destroy();
            else if (now - lastTx >= PING_MS) send('ping', null);
          }
        };
        links.set(remote, link);
        routes.up(remote);
        notify(onStatus,remote,true);
        update(Date.now());
        return true;
      }
      const [kind,seq,body] = msg;
      if (msg.length !== 3 || !Number.isSafeInteger(seq) || seq !== received+1) return false;
      received = seq;
      lastRx = Date.now();
      if (kind === 'route') {
        if (![0,1,2].includes(body)) return false;
        remoteMode = body;
        refreshRole();
        if (!localMode && !remoteMode) socket.end();
      } else if (kind === 'data') await notify(onMessage,remote,body);
      else if (kind !== 'ping' || body !== null) return false;
      return true;
    }

    async function readFrames() {
      const decoder = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
      let buffer = Buffer.allocUnsafe(1024), used = 0;
      // Read in order at the receiver's pace. Limit bytes before decoding and
      // wait for the application to finish one frame before handing it another.
      for await (const chunk of socket) {
        let start = 0;
        while (start < chunk.length) {
          if (socket.destroyed || !server) return;
          const lf = chunk.indexOf(10,start);
          const end = lf < 0 ? chunk.length : lf;
          const total = used + end - start;
          if (total >= (link ? MAX_LINE : 1024)) return socket.destroy();
          if (buffer.length < total) {
            const larger = Buffer.allocUnsafe(Math.min(MAX_LINE,Math.max(total,2*buffer.length)));
            buffer.copy(larger,0,0,used);
            buffer = larger;
          }
          chunk.copy(buffer,used,start,end);
          used = total;
          if (lf < 0) break;
          const msg = JSON.parse(decoder.decode(buffer.subarray(0,used)));
          used = 0;
          start = lf + 1;
          if (!await handle(msg)) return socket.destroy();
          if (received && received % 64 === 0) await yieldTurn();
        }
      }
    }
    function authenticate() {
      try {
        if (socket.getProtocol() !== 'TLSv1.3' || socket.alpnProtocol !== ALPN ||
            socket.isSessionReused()) return socket.destroy();
        const key = socket.getPeerX509Certificate()?.publicKey;
        if (key?.asymmetricKeyType !== 'ed25519') return socket.destroy();
        const who = key.export({format:'jwk'}).x;
        if (who === id || !roster.has(who) || links.has(who) ||
            (expected ? who !== expected : dialing.has(who) && who > id)) return socket.destroy();
        remote = who;
        if (expected && !hello()) return socket.destroy();
        readFrames().catch(() => socket.destroy());
      } catch { socket.destroy(); }
    }
    socket.once(expected ? 'secureConnect' : 'secure',authenticate);
    socket.on('error', () => socket.destroy());
    socket.once('close', () => {
      clearTimeout(deadline);
      sockets.delete(socket);
      if (expected) {
        outbound--;
        dialing.delete(expected);
        if (!link && !links.has(expected) && server) routes.failed(expected,Date.now());
      }
      if (link && links.get(remote) === link) {
        if (neighbour) notify(onNeighbour,remote,false);
        links.delete(remote);
        notify(onStatus,remote,false);
      }
    });
  }

  function dial(who, now, firstDirectCall = false) {
    if (!server || dialing.has(who) || links.has(who) || (!firstDirectCall && !routes.ready(who,now))) return;
    if (outbound >= MAX_OUTBOUND || dialing.size >= MAX_DIALING) return;
    const {host,port} = roster.get(who);
    const socket = tls.connect({...tlsOptions,host,port});
    routes.begin(who,now);
    dialing.add(who);
    outbound++;
    attach(socket,who);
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
    const listener = net.createServer(raw => {
      if (server !== listener) return raw.destroy();
      attach(new tls.TLSSocket(raw,{...tlsOptions,isServer:true}));
    });
    listener.maxConnections = Math.min(MAX_INBOUND,Math.max(8, 2 * roster.size));
    await new Promise((resolve,reject) => {
      listener.once('error', reject);
      listener.listen(local.port, local.host, () => {
        listener.off('error', reject);
        listener.on('error', report);
        resolve();
      });
    });
    server = listener;
    timer = setInterval(tick,STEP);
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
        socket.once('close',resolve);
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
