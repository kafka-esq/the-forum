// A single persistent peer. Only the peer transport binds a LAN address.
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createPrivateKey, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { createPeer } from './core.mjs';
import { createTransport } from './transport.mjs';

import { linkedServer } from './link-server.mjs';
import { createSpaces } from './spaces.mjs';
import { createMailbox } from './mailbox.mjs';
import { archive, groupId } from './private.mjs';
import { createGovernance } from './governance.mjs';
import { createRecall } from './recall.mjs';
import { postRequestText, lastPostRequest } from './post-request.mjs';
import { createMemory } from './memory.mjs';

const html = 'text/html; charset=utf-8';
const assets = new Map([
  ['/',html], ['/index.html',html], ['/advanced.html',html], ['/Common-Room-Client.html',html], ['/Memory-Lab.html',html], ['/Governance-Lab.html',html],
  ['/app.webmanifest','application/manifest+json'], ['/sw.js','text/javascript; charset=utf-8'],
  ['/icon-192.png','image/png'], ['/icon-512.png','image/png'], ['/apple-touch-icon.png','image/png']
]);

export async function runPeer({ dir, identity, keys, roster, webPort, demo = false, independent = false, offline=false, linkConfig=null, quit, prepareBackup, now = Date.now, transport=createTransport }) {
  const token = randomBytes(32).toString('base64url');
  const me = identity.id;
  const members = roster.map(({ id, name }) => ({ id, name, box:true }));
  const spaces = createSpaces({dir,identity,roster,independent});
  const {rooms} = spaces;
  const journal = join(dir, 'events.jsonl');
  const via = Object.create(null);
  const connected = new Set(), neighbours = new Set();
  const log = [];
  const label = members.find(m => m.id === me).name;
  const warn = e => console.error('[' + label + ']', e.message);
  const origin = 'http://127.0.0.1:' + webPort;
  const host = '127.0.0.1:' + webPort;
  let network, online = false, transitioning = false, storageFailure, offlineReason='';

  function trace(dir, peer, frame) {
    const { type, room, ids, event } = frame;
    log.push({ time: Date.now(), dir, peer, type, room, ids: type === 'EVENT' ? [event.id] : ids });
    if (log.length > 50) log.shift();
  }

  // A complete final JSON value is usable even when an interrupted write
  // dropped its LF. Separate the next record without rewriting earlier data.
  const unterminated = new Set();
  function readJournal(path) {
    if (!existsSync(path)) return [];
    const text = readFileSync(path,'utf8');
    if (text && !text.endsWith('\n')) unterminated.add(path);
    return text.split('\n').filter(row=>row.trim());
  }
  function appendRecord(path,record) {
    const prefix = unterminated.has(path) ? '\n' : '';
    appendFileSync(path,prefix+JSON.stringify(record)+'\n',{mode:0o600,flush:true});
    unterminated.delete(path);
  }
  const govPath = join(dir,'governance.jsonl');
  const govLog = readJournal(govPath).map(row=>JSON.parse(row));
  const government = await createGovernance({identity,members:rooms[0].members,initial:govLog,
    onRecord(record) {
      try { appendRecord(govPath,record); }
      catch (error) {
        warn(error);
        storageFailure = new Error('Cannot save the decision log. Check the disk and restart.');
        throw storageFailure;
      }
    }
  });
  function home(record) {
    const room = Object.freeze({id:record.id,name:record.name,format:record.format,
      creator:record.author,members:rooms[0].members,community:true});
    rooms.push(room);
    return room;
  }
  for (const r of govLog) if (r.action==='create') home(r);
  govLog.length=0;

  const local = archive(dir,keys,roster,'memory');
  const memory = createMemory({me, now, initial:local.read()});
  const initial = [], receipts = new Map();
  for (const row of readJournal(journal)) {
    const { event, source, received } = JSON.parse(row);
    receipts.set(event.id,received);
    initial.push(event);
    via[event.id] = source;
  }
  const peer = await createPeer({
    identity, rooms, initial, now, wants:memory.wants, canReply:memory.canReply, neighbours: () => neighbours,
    send(id, frame) {
      if (storageFailure || !online || !neighbours.has(id) || !network.send(id, frame)) return false;
      trace('out', id, frame);
      return true;
    },
    onEvent(event, source) {
      try {
        const received = now();
        appendRecord(journal,{ event, source, received });
        via[event.id] = source;
        memory.track(event,received);
        if (event.parent) peer.request(event.room,memory.context(event.id));
      } catch (error) {
        storageFailure = new Error('Cannot save your history. Check disk space and permissions, then restart.');
        warn(error);
        throw storageFailure;
      }
    },
    onError: warn
  });

  // No legacy record is eligible for automatic deletion. New records use the
  // receiver's clock. Release the startup arrays so an eviction frees its body.
  for (const event of peer.events()) {
    const received = receipts.get(event.id);
    memory.track(event,received ?? now(),received == null);
  }
  initial.length = 0;
  receipts.clear();

  function persistMemory(ids = []) {
    try {
      // Write the private index before replacing the journal. If interrupted,
      // the still-present, verified bodies win at the next startup.
      local.write(memory.checkpoint());
      if (!ids.length) return;
      const discard = new Set(ids);
      const rows = [];
      for (const event of peer.events()) {
        if (discard.has(event.id)) continue;
        const meta = memory.get(event.id);
        rows.push(JSON.stringify({event, source:via[event.id], received:meta.legacy ? undefined : meta.received})+'\n');
      }
      writeFileSync(journal+'.new',rows.join(''),{mode:0o600,flush:true});
      renameSync(journal+'.new',journal);
      unterminated.delete(journal);
      peer.evict(ids);
      memory.drop(ids);
      for (const id of ids) delete via[id];
    } catch (error) {
      warn(error);
      storageFailure = new Error('Cannot save local memory. Check disk space and permissions, then restart.');
      throw storageFailure;
    }
  }
  function sweepMemory() {
    const expired = memory.expiring();
    if (expired.length) persistMemory(expired);
  }
  sweepMemory();

  const send = (id,frame) => online && connected.has(id) && network.send(id,frame);
  const group = 'common-room-v6/' + groupId(roster);
  const recall = createRecall({me, members:rooms[0].members, group, neighbours, send, now,
    lookup:memory.get, get:peer.get, deliver:peer.receive});
  const mail = createMailbox({dir,identity,keys,roster,demo,connected,send,now,
    request(id) { if (online) network.request(id); }
  });
  // Governance is not a feed item. Page the immutable log independently of
  // public post retention and mailbox routing. A charter also opens its room.
  function announce(record,source) {
    if (record.action==='create') peer.addRoom(home(record));
    for (const id of neighbours) {
      if (id!==source) send(id,{type:'GOV_HAVE',ids:[record.id]});
      if (record.action==='create') send(id,{type:'GOV_SYNC',room:record.id});
    }
  }
  function inventory(id) {
    const ids=government.records().map(r=>r.id);
    for (let i=0;i<ids.length;i+=128) send(id,{type:'GOV_HAVE',ids:ids.slice(i,i+128)});
  }
  async function govern(id,frame) {
    if (frame.type==='GOV_RECORD') {
      if (await government.accept(frame.record)) {
        announce(government.get(frame.record.id),id);
      }
      return;
    }
    if (frame.type==='GOV_SYNC') {
      if (government.get(frame.room)?.action==='create') await peer.sync(id,frame.room);
      return;
    }
    const {ids}=frame;
    if (!Array.isArray(ids) || ids.length>128 ||
        !ids.every(k=>typeof k==='string' && /^[\w-]{43}$/.test(k))) return;
    const unique=[...new Set(ids)];
    if (frame.type==='GOV_HAVE') {
      const missing=unique.filter(k=>!government.has(k));
      if (missing.length) send(id,{type:'GOV_WANT',ids:missing});
    } else if (frame.type==='GOV_WANT') {
      for (const k of unique) {
        const record=government.get(k);
        if (record) send(id,{type:'GOV_RECORD',record});
      }
    }
  }
  function publish(descriptor,source) {
    if (!descriptor) return;
    peer.addRoom(rooms.find(r=>r.id===descriptor.id));
    for (const id of neighbours) {
      if (id !== source) send(id,{type:'ROOM',descriptor});
      peer.sync(id,descriptor.id).catch(warn);
    }
  }
  network = transport({
    // A different set of pinned keys is a different conversation.
    id: me, group, peers: roster,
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
      inventory(id);
      for (const descriptor of spaces.descriptors()) send(id,{type:'ROOM',descriptor});
      peer.sync(id).catch(warn);
    },
    onMessage(id, frame) {
      if (!online || storageFailure || !connected.has(id)) return;
      if (frame?.type === 'MAIL' || (typeof frame?.type === 'string' && frame.type.startsWith('MAIL_')))
        return mail.receive(id,frame);
      if (!neighbours.has(id)) return;
      if (frame?.type==='RECALL' || frame?.type==='RECALL_REPLY') return recall.receive(id,frame);
      if (typeof frame?.type==='string' && frame.type.startsWith('GOV_')) return govern(id,frame).catch(warn);
      if (frame?.type === 'ROOM') return publish(spaces.accept(frame.descriptor),id);
      if (frame && rooms.some(r => r.id === frame.room)) {
        const validId = x => typeof x === 'string' && /^[\w-]{43}$/.test(x);
        if (frame.type === 'EVENT' && validId(frame.event?.id)) trace('in', id, frame);
        if (['HAVE', 'WANT'].includes(frame.type) && Array.isArray(frame.ids) &&
            frame.ids.length <= 128 && frame.ids.every(validId)) trace('in', id, frame);
      }
      // A neighbour might advertise home posts before its signed charter
      // finishes verification. The new home requests a fresh sync on install.
      if (frame?.type==='HAVE' && !rooms.some(r=>r.id===frame.room)) return;
      return peer.receive(id, frame).catch(warn);
    },
    onError: warn
  });

  async function switchNetwork(next) {
    if (transitioning) throw new Error('Network is changing. Try again.');
    if (online === next) return;
    transitioning = true;
    online = next;
    try {
      if (next) {
        await network.start();
        offlineReason='';
        mail.resume();
      }
      else {
        connected.clear(); neighbours.clear(); recall.clear();
        await network.stop();
      }
    } catch (e) {
      online = false;
      connected.clear(); neighbours.clear(); recall.clear();
      if (next) await network.stop();
      if(e.code==='EADDRNOTAVAIL'){
        offlineReason='Saved network address unavailable. Rejoin your network and use the switch beside your name.';
        throw Object.assign(Error(offlineReason),{code:e.code});
      }
      throw e;
    } finally { transitioning = false; }
  }

  let linked = offline ? null : linkedServer(linkConfig, serve), linkUnavailable='';
  async function serve(req, res, remote = null) {
    const { url, method, headers } = req;
    const expected=remote || {origin,host};
    const authorized = () => remote ? remote.sessions.authorized(headers.authorization) :
      headers.authorization === 'Bearer '+token;
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; manifest-src 'self'; worker-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'");
    function json(status, value) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(value));
    }
    const fail = (status, error) => json(status, { error });
    if (headers.host !== expected.host || (headers.origin !== undefined && headers.origin !== expected.origin)) {
      return fail(403, 'Use the address of this peer.');
    }
    try {
      if (method === 'GET' && assets.has(url)) {
        const page = readFileSync(new URL(url === '/' ? '../index.html' : '..'+url, import.meta.url));
        res.writeHead(200, { 'Content-Type': assets.get(url) });
        return res.end(page);
      }
      // A local process or an unattended shortcut should learn nothing about
      // this invite-only group without the current capability.
      if (method === 'GET' && url === '/api/state' && !authorized()) return json(200,{locked:true});
      if (storageFailure) return fail(507, storageFailure.message);
      if (method === 'GET' && url === '/api/state') {
        return json(200, {me,members,rooms,online,offlineReason,connected:[...connected],
          neighbours:[...neighbours],events:peer.events(),via,log,canQuit:!remote&&!!quit,
          ...(remote?{linked:true}:linked?{linking:true,deviceLimit:linked.limit}:linkUnavailable?{linkUnavailable}:{}),
          ...(headers['x-forum-missing']==='1'?{missingReplies:memory.missingReplies()}:{}),
          private:mail.view(),memory:memory.view(),governance:government.view().map(c=>({...c,
            proposals:c.proposals.map(({voters,...p})=>p)}))});
      }
      if (method !== 'POST' || !['/api/link','/api/unlink','/api/devices','/api/governance','/api/memory','/api/recover-post','/api/request-post','/api/dm','/api/seen','/api/pause','/api/mailbox','/api/rooms','/api/online','/api/post','/api/quit'].includes(url))
        return fail(404, 'Unknown endpoint.');
      const linking=remote && url==='/api/link';
      if (remote && (url==='/api/devices' || url==='/api/quit') ||
          !remote && (url==='/api/link' || url==='/api/unlink' || url==='/api/devices' && !linked))
        return fail(403,'Use the original device for this action.');
      if (!linking && !authorized()) return fail(403,'Open the app on your original device.');
      if (headers.origin !== expected.origin) return fail(403, 'Expected a same-origin request.');
      if (!/^application\/json(?:\s*;|$)/i.test(headers['content-type'] || '')) return fail(415, 'Expected JSON.');
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > (url === '/api/governance' ? 500000 : url === '/api/mailbox' ? 1024*1024-1024 : 16384)) return fail(413, 'Request too large.');
        chunks.push(chunk);
      }
      // Recheck revocation and expiry after awaiting a potentially slow upload.
      if (!linking && !authorized()) return fail(403,'This session has ended.');
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (linking) return json(200,remote.sessions.remote(body));
      if (url==='/api/devices') return json(200,linked.sessions.local(body));
      if (url==='/api/unlink') return json(200,remote.sessions.revokeSelf(headers.authorization));
      if (url === '/api/quit') {
        if (!quit) return fail(404,'Use the terminal to stop this peer.');
        if (body?.confirm!==true) return fail(400,'Confirm before quitting.');
        if(body.backup===true){
          if(!prepareBackup)return fail(403,'Use the desktop app for backups.');
          try{prepareBackup();}catch{return fail(507,'Couldn’t prepare a backup. Check free space and try again.');}
        }
        res.once('finish',quit);
        return json(200,{ok:true});
      }
      if (url === '/api/governance') {
        const record=await government.act(body);
        announce(record,null);
        return json(200,{id:record.id});
      }
      if (url === '/api/request-post') {
        if (body?.confirm!==true || Object.keys(body).length!==5 || typeof body.id!=='string')
          return fail(400,'Choose one member and review your request.');
        const {id,to,content,previous}=body;
        const row=memory.visibleEntry(id);
        const room=rooms.find(r=>r.id===row.room);
        if (to===me || !room?.members.includes(to) || peer.get(id))
          return fail(400,'Choose a different member or check whether the post is back.');
        const text=postRequestText(row,room.name,members.find(m=>m.id===row.author).name);
        if (text!==content) return fail(400,'Review the current request before sending.');
        const {messages,paused}=mail.view();
        if (paused.includes(to)) return fail(409,'Incoming mail from this person is paused.');
        const last=lastPostRequest(messages,me,to,id);
        if ((last?.id??null)!==previous || last?.status==='queued' || last?.status==='stored')
          return fail(409,'Check your private conversation. A request was already sent.');
        return json(200,{id:mail.post(to,text)});
      }
      if (url === '/api/recover-post') {
        if (body?.confirm!==true || Object.keys(body).length!==3 ||
            typeof body.id!=='string' || body.event?.id!==body.id)
          return fail(400,'Select the missing post and confirm sharing it with the group.');
        memory.visibleEntry(body.id);
        const recovered=await peer.recover(body.event, id=>{
          // An approved screen can lose access while verification is pending.
          if (!authorized() || storageFailure) throw Error('Reopen your group before restoring the post.');
          return memory.visibleEntry(id);
        });
        if (storageFailure) return fail(507,storageFailure.message);
        return json(200,{ok:true,recovered});
      }
      if (url === '/api/memory') {
        const ids = memory.act(body);
        if (body.action !== 'recall') persistMemory();
        let lookups=0;
        if (ids.length) {
          const room=memory.get(body.id).room;
          peer.request(room,ids);
          if (body.action==='recall' && online)
            lookups=recall.request(room,[body.id,...ids]);
        }
        return json(200,{ok:true,requested:ids.length,lookups,neighbours:neighbours.size});
      }
      if (url === '/api/rooms') {
        const descriptor = spaces.create(body?.name,body?.format);
        if (!descriptor) return fail(409,'You already created this space.');
        publish(descriptor);
        return json(200,{id:descriptor.id});
      }
      if (url === '/api/dm') return json(200,{id:mail.post(body?.to,body?.content)});
      if (url === '/api/seen') mail.seen(body?.sender,body?.through);
      else if (url === '/api/pause') mail.pause(body?.sender,body?.paused);
      else if (url === '/api/mailbox') mail.configure(body);
      else if (url === '/api/online') {
        if (typeof body?.online !== 'boolean') return fail(400, 'Expected an online flag.');
        await switchNetwork(body.online);
      } else {
        if (typeof body?.content !== 'string' || !rooms.some(r => r.id === body.room)) return fail(400, 'Invalid post.');
        await peer.post(body.room, body.content, body.parent ?? null);
      }
      if (storageFailure) return fail(507, storageFailure.message);
      return json(200, { ok: true });
    } catch (error) { return fail(400, error.message); }
  }
  const web = createServer((req,res)=>serve(req,res));
  await new Promise((ok, fail) => {
    web.once('error', fail);
    web.listen(webPort, '127.0.0.1', ok);
  });
  try { await linked?.start(); }
  catch(e) {
    if (e.code!=='EADDRNOTAVAIL') {web.close();web.closeAllConnections();throw e;}
    // Changing networks can remove the optional listener's address. Keep
    // owner access and the peer transport independent. Never rebind it.
    linked=null;
    linkUnavailable='Linked devices are off because the saved address is unavailable. Rejoin your private network and restart The Forum.';
    warn(Error(linkUnavailable));
  }
  // Keep the local signing and storage process usable away from a saved LAN.
  // Never fall back to a wildcard bind or silently change an advertised card.
  if (!offline) {
    try { await switchNetwork(true); }
    catch (error) {
      if(error.code!=='EADDRNOTAVAIL'){web.close();await linked?.close();throw error;}
      warn(error);
    }
  }

  let maintenance = 0;
  const cleanup = setInterval(() => {
    try {
      if (online) { mail.tick(); recall.tick(); }
      if (++maintenance % 10 === 0) online ? mail.retry() : mail.sweep();
      if (maintenance % 120 === 0 && !storageFailure) sweepMemory();
    } catch (error) { clearInterval(cleanup); warn(error); }
  }, 500);
  cleanup.unref();
  return {
    origin, url:origin+'/#key='+token,
    async close() {
      clearInterval(cleanup);
      await linked?.close();
      await new Promise(done => { web.close(done); web.closeAllConnections(); });
      await switchNetwork(false);
    }
  };
}
