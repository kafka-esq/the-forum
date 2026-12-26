// A single persistent peer. Only the peer transport binds a LAN address.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { createPrivateKey, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { createPeer } from './core.mjs';
import { createTransport } from './transport.mjs';

import { createSpaces } from './spaces.mjs';
import { createMailbox } from './mailbox.mjs';
import { groupId } from './private.mjs';

export async function runPeer({ dir, identity, keys, roster, webPort, demo = false }) {
  const token = randomBytes(32).toString('base64url');
  const me = identity.id;
  const members = roster.map(({ id, name }) => ({ id, name, box:true }));
  const spaces = createSpaces({dir,identity,roster});
  const {rooms} = spaces;
  const journal = join(dir, 'events.jsonl');
  const via = Object.create(null);
  const connected = new Set(), neighbours = new Set();
  const log = [];
  const label = members.find(m => m.id === me).name;
  const warn = e => console.error('[' + label + ']', e.message);
  const origin = 'http://127.0.0.1:' + webPort;
  const host = '127.0.0.1:' + webPort;
  let network, online = false, transitioning = false, storageFailure;

  function trace(dir, peer, frame) {
    const { type, room, ids, event } = frame;
    log.push({ time: Date.now(), dir, peer, type, room, ids: type === 'EVENT' ? [event.id] : ids });
    if (log.length > 50) log.shift();
  }

  const initial = [];
  if (existsSync(journal)) {
    for (const row of readFileSync(journal, 'utf8').split('\n')) {
      if (!row.trim()) continue;
      const { event, source } = JSON.parse(row);
      initial.push(event);
      via[event.id] = source;
    }
  }
  const peer = await createPeer({
    identity, rooms, initial, neighbours: () => neighbours,
    send(id, frame) {
      if (storageFailure || !online || !neighbours.has(id) || !network.send(id, frame)) return false;
      trace('out', id, frame);
      return true;
    },
    onEvent(event, source) {
      try {
        appendFileSync(journal, JSON.stringify({ event, source }) + '\n', { mode: 0o600, flush: true });
        via[event.id] = source;
      } catch (error) {
        storageFailure = new Error('Cannot save your history. Check disk space and permissions, then restart.');
        warn(error);
        throw storageFailure;
      }
    },
    onError: warn
  });

  const send = (id,frame) => online && connected.has(id) && network.send(id,frame);
  const mail = createMailbox({dir,identity,keys,roster,demo,connected,send,
    request(id) { if (online) network.request(id); }
  });
  function publish(descriptor,source) {
    if (!descriptor) return;
    peer.addRoom(rooms.find(r=>r.id===descriptor.id));
    for (const id of neighbours) {
      if (id !== source) send(id,{type:'ROOM',descriptor});
      peer.sync(id,descriptor.id).catch(warn);
    }
  }
  network = createTransport({
    // A different set of pinned keys is a different conversation.
    id: me, group: 'common-room-v3/' + groupId(roster), peers: roster,
    privateKey: createPrivateKey({
      key: Buffer.from(identity.secret, 'base64url'), format: 'der', type: 'pkcs8'
    }),
    onStatus(id, up) {
      if (up && online) {
        connected.add(id);
        mail.sync(id);
      } else {
        connected.delete(id);
        if (online) mail.route();
      }
    },
    onNeighbour(id, active) {
      if (!active || !online) return neighbours.delete(id);
      neighbours.add(id);
      for (const descriptor of spaces.descriptors()) send(id,{type:'ROOM',descriptor});
      peer.sync(id).catch(warn);
    },
    onMessage(id, frame) {
      if (!online || storageFailure || !connected.has(id)) return;
      if (frame?.type === 'MAIL' || (typeof frame?.type === 'string' && frame.type.startsWith('MAIL_')))
        return mail.receive(id,frame);
      if (!neighbours.has(id)) return;
      if (frame?.type === 'ROOM') return publish(spaces.accept(frame.descriptor),id);
      if (frame && rooms.some(r => r.id === frame.room)) {
        const validId = x => typeof x === 'string' && /^[\w-]{43}$/.test(x);
        if (frame.type === 'EVENT' && validId(frame.event?.id)) trace('in', id, frame);
        if (['HAVE', 'WANT'].includes(frame.type) && Array.isArray(frame.ids) &&
            frame.ids.length <= 128 && frame.ids.every(validId)) trace('in', id, frame);
      }
      peer.receive(id, frame).catch(warn);
    },
    onError: warn
  });

  async function switchNetwork(next) {
    if (transitioning) throw new Error('Network is changing. Try again.');
    if (online === next) return;
    transitioning = true;
    online = next;
    try {
      if (next) { await network.start(); mail.resume(); }
      else {
        connected.clear(); neighbours.clear();
        await network.stop();
      }
    } catch (e) {
      online = false;
      throw e;
    } finally { transitioning = false; }
  }

  const web = createServer(async (req, res) => {
    const { url, method, headers } = req;
    const authorized = headers.authorization === 'Bearer '+token;
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'");
    function json(status, value) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(value));
    }
    const fail = (status, error) => json(status, { error });
    if (headers.host !== host || (headers.origin !== undefined && headers.origin !== origin)) {
      return fail(403, 'Use ' + origin + ' to access this device.');
    }
    try {
      if (method === 'GET' && (url === '/' || url === '/index.html')) {
        const page = readFileSync(new URL('../index.html', import.meta.url));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(page);
      }
      if (storageFailure) return fail(507, storageFailure.message);
      if (method === 'GET' && url === '/api/state') {
        return json(200, { me, members, rooms, online, connected: [...connected], neighbours: [...neighbours], events: peer.events(), via, log,
          ...(authorized ? {private:mail.view()} : {}) });
      }
      if (method !== 'POST' || !['/api/dm','/api/mailbox','/api/rooms','/api/online','/api/post'].includes(url))
        return fail(404, 'Unknown endpoint.');
      if (!authorized) return fail(403, 'Open the full private link from the terminal.');
      if (headers.origin !== origin) return fail(403, 'Expected a same-origin request.');
      if (!/^application\/json(?:\s*;|$)/i.test(headers['content-type'] || '')) return fail(415, 'Expected JSON.');
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > (url === '/api/mailbox' ? 1024*1024-1024 : 16384)) return fail(413, 'Request too large.');
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (url === '/api/rooms') {
        const descriptor = spaces.create(body?.name,body?.format);
        if (!descriptor) return fail(409,'You already created this space.');
        publish(descriptor);
        return json(200,{id:descriptor.id});
      }
      if (url === '/api/dm') return json(200,{id:mail.post(body?.to,body?.content)});
      if (url === '/api/mailbox') mail.configure(body);
      else if (url === '/api/online') {
        if (typeof body?.online !== 'boolean') return fail(400, 'Expected an online flag.');
        await switchNetwork(body.online);
      } else {
        if (typeof body?.content !== 'string' || !rooms.some(r => r.id === body.room)) return fail(400, 'Invalid post.');
        if (body.parent != null && !peer.events(body.room).some(e => e.id === body.parent)) return fail(400, 'Reply target not in this room.');
        await peer.post(body.room, body.content, body.parent ?? null);
      }
      if (storageFailure) return fail(507, storageFailure.message);
      return json(200, { ok: true });
    } catch (error) { return fail(400, error.message); }
  });
  await new Promise((ok, fail) => {
    web.once('error', fail);
    web.listen(webPort, '127.0.0.1', ok);
  });
  try { await switchNetwork(true); }
  catch (error) { web.close(); throw error; }

  let maintenance = 0;
  const cleanup = setInterval(() => {
    try {
      if (online) mail.tick();
      if (++maintenance % 10 === 0) online ? mail.retry() : mail.sweep();
    } catch (error) { clearInterval(cleanup); warn(error); }
  }, 500);
  cleanup.unref();
  return {
    origin, url:origin+'/#key='+token,
    async close() {
      clearInterval(cleanup);
      await new Promise(done => { web.close(done); web.closeAllConnections(); });
      await switchNetwork(false);
    }
  };
}
