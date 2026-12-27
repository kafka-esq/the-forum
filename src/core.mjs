// The transport supplies an authenticated peer ID. Each room has a
// fixed roster. No connection, shared clock, or server is needed to write.
export function relayCrypto() {
  if (!globalThis.crypto?.subtle) throw new Error('Web Crypto requires a secure context.');
  return globalThis.crypto.subtle;
}

export function relayEncode(buffer) {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function relayDecode(value, size) {
  if (typeof value !== 'string' || value.length > 256 || !/^[\w-]+$/.test(value))
    throw new Error('Invalid base64url field.');
  const bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
  if ((size && bytes.length !== size) || relayEncode(bytes) !== value)
    throw new Error('Invalid base64url field.');
  return bytes;
}

export async function newIdentity() {
  const api = relayCrypto();
  const keys = await api.generateKey('Ed25519', true, ['sign', 'verify']);
  return {
    id: relayEncode(await api.exportKey('raw', keys.publicKey)),
    secret: relayEncode(await api.exportKey('pkcs8', keys.privateKey))
  };
}

// An immutable roster can be shared by several rooms or simulated peers.
// Only import a public verification key once an author actually posts.
const relayRosters = new WeakMap();
function relayRoster(ids) {
  if (relayRosters.has(ids)) return relayRosters.get(ids);
  const roster = new Set(ids);
  for (const id of roster) relayDecode(id,32);
  if (Object.isFrozen(ids)) relayRosters.set(ids,roster);
  return roster;
}

// Use a fixed array to make the signed bytes independent of object key order.
function postBytes({ room, author, time, parent, content }) {
  if (typeof room !== 'string' || !room.trim() || room.length>256)
    throw Error('Invalid room ID.');
  relayDecode(author,32);
  if (!Number.isSafeInteger(time) || time < 0 || time > 8640000000000000)
    throw new Error('Invalid event time.');
  if (parent !== null) relayDecode(parent, 32);
  if (typeof content !== 'string' || content.length > 2000 || !content.trim())
    throw new Error('Provide 1 to 2000 characters of text.');
  return new TextEncoder().encode(JSON.stringify(['relay.post.v1', room, author, time, parent, content]));
}
async function postDigest(bytes) {
  return relayEncode(await relayCrypto().digest('SHA-256',bytes));
}

// Authentication and admission are separate. Callers apply their own room
// membership policy. Never let incoming records select a cached verification key.
export async function verifyPost(record) {
  return verifyWithAuthor(record);
}

async function verifyWithAuthor(record, cached) {
  const { id,room,author,time,parent,content,signature } = record;
  const event = {id,room,author,time,parent,content,signature};
  if (Object.keys(record).length !== 7 || !Object.keys(event).every(k=>Object.hasOwn(record,k)))
    throw Error('Invalid event fields.');
  const bytes = postBytes(event);
  if (id !== await postDigest(bytes)) throw Error('Event ID mismatch.');
  const api = relayCrypto();
  const key = cached ?? await api.importKey('raw',relayDecode(author,32),'Ed25519',false,['verify']);
  if (!await api.verify('Ed25519',key,relayDecode(signature,64),bytes))
    throw Error('Invalid event signature.');
  return Object.freeze(event);
}

export async function signPost(identity,room,content,parent=null,time=Date.now()) {
  const key = await relayCrypto().importKey('pkcs8',relayDecode(identity.secret),'Ed25519',false,['sign']);
  return verifyPost(await signedPost({room,author:identity.id,time,parent,content},key));
}

async function signedPost(fields,key) {
  const bytes=postBytes(fields);
  const id=await postDigest(bytes);
  const signature=relayEncode(await relayCrypto().sign('Ed25519',key,bytes));
  return Object.freeze({ id, ...fields, signature });
}

export async function createPeer({ identity, rooms, send, neighbours, onEvent = () => {}, wants = () => true, canReply = () => true, onError = () => {}, initial = [], now = Date.now }) {
  const api = relayCrypto();
  const me = identity.id;
  const key = await api.importKey('pkcs8', relayDecode(identity.secret), 'Ed25519', false, ['sign']);
  const publicKeys = new Map();
  const members = new Map();
  const log = new Map();
  const batch = 128;
  const utf8 = new TextEncoder();
  let lastTime = 0;

  async function addKey(id) {
    if (!publicKeys.has(id))
      publicKeys.set(id, await api.importKey('raw', relayDecode(id, 32), 'Ed25519', false, ['verify']));
  }
  await addKey(me);
  const check = utf8.encode('relay.identity.v1');
  if (!await api.verify('Ed25519', publicKeys.get(me), await api.sign('Ed25519', key, check), check))
    throw new Error('Identity keys do not match.');
  for (const room of rooms) {
    if (typeof room.id !== 'string' || !room.id.trim() || room.id.length > 256 ||
        members.has(room.id) || !Array.isArray(room.members)) throw new Error('Invalid room definition.');
    const roster = relayRoster(room.members);
    if (!roster.has(me)) continue;
    members.set(room.id, roster);
  }

  // Call only after verifying a new room declaration. New rooms can reuse
  // existing rosters, but cannot introduce keys or expand membership.
  function addRoom(room) {
    if (typeof room?.id !== 'string' || !room.id.trim() || room.id.length > 256 ||
        members.has(room.id) || !Array.isArray(room.members)) throw new Error('Invalid room definition.');
    const roster = relayRoster(room.members);
    if (roster.size !== room.members.length || ![...members.values()].some(existing =>
      existing.size === roster.size && room.members.every(id => existing.has(id))))
      throw new Error('Unknown room roster.');
    members.set(room.id, roster);
  }

  function requireMember(room, id) {
    if (!members.get(room)?.has(id)) throw new Error('Not a member of this room.');
  }

  async function verify(record) {
    requireMember(record?.room, record?.author);
    await addKey(record.author);
    return verifyWithAuthor(record, publicKeys.get(record.author));
  }

  // Fail closed on a damaged history instead of silently rewriting it.
  for (const record of initial) {
    const e = await verify(record);
    log.set(e.id, e);
    if (e.author === me) lastTime = Math.max(lastTime, e.time);
  }

  function events(room = null) {
    return [...log.values()].filter(e => room === null || e.room === room)
      .sort((a, b) => a.time - b.time || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  function emit(peer, frame) {
    // A disconnected transport can decline delivery. Next sync repairs the gap.
    try { send(peer, frame); } catch (err) { onError(err); }
  }

  function store(event, via) {
    // Check after all awaits so racing relays cannot insert the same event twice.
    if (log.has(event.id)) return;
    log.set(event.id, event);
    try { onEvent(event, via); } catch (err) { onError(err); }
    const roster = members.get(event.room);
    for (const id of neighbours ? neighbours() : roster) {
      if (id !== me && id !== via && roster.has(id))
        emit(id, { type: 'HAVE', room: event.room, ids: [event.id] });
    }
  }

  async function post(room, content, parent = null) {
    requireMember(room, me);
    function checkTarget(){
      if(parent===null)return;
      const target=log.get(parent);
      if(target?.room!==room||!canReply(target))
        throw new Error('The reply target is unavailable. Review your draft before sending.');
    }
    checkTarget();
    const fields = { room, author: me, time: Math.max(now(), lastTime + 1), parent, content };
    // Reserve a timestamp before yielding to other writers.
    postBytes(fields);
    lastTime = fields.time;
    const event = await signedPost(fields,key);
    // Another screen may have muted the author or pruned the parent while
    // signing. Never silently turn a local reply into an unrelated post.
    checkTarget();
    store(event, null);
    return event;
  }

  // Local repair is separate from incoming frames. The account must already
  // have a verified entry in its memory index. Never invent a delivery peer.
  async function recover(event, entry) {
    const verified = await verify(event);
    const row = entry(verified.id);
    if (['id','room','author','parent','time'].some(k=>row?.[k]!==verified[k]))
      throw Error('This file does not match the missing post.');
    if (log.has(verified.id)) return false;
    store(verified, 'file');
    return true;
  }

  async function sync(peer, onlyRoom = null) {
    if (peer === me) return;
    for (const [room, roster] of members) {
      if (onlyRoom !== null && room !== onlyRoom) continue;
      if (!roster.has(peer)) continue;
      const ids = events(room).map(e => e.id);
      for (let i = 0; i < Math.max(ids.length, 1); i += batch)
        emit(peer, { type: 'HAVE', room, ids: ids.slice(i, i + batch) });
    }
  }

  async function receive(peer, frame) {
    try {
      const { type, room, ids, event } = frame;
      requireMember(room, peer);
      if (peer === me) throw new Error('Unexpected loopback frame.');
      if (type === 'EVENT') {
        if (event.room !== room) throw new Error('Wrong room for event.');
        // Accept replies before their parents. Link only within the same room.
        const verified = await verify(event);
        if (wants(verified.id)) store(verified, peer);
      } else {
        if (!['HAVE', 'WANT'].includes(type) || !Array.isArray(ids) || ids.length > batch)
          throw new Error('Invalid synchronization frame.');
        const unique = [...new Set(ids)];
        for (const id of unique) relayDecode(id, 32);
        if (type === 'HAVE') {
          const missing = unique.filter(id => !log.has(id) && wants(id));
          if (missing.length) emit(peer, { type: 'WANT', room, ids: missing });
        } else {
          for (const id of unique) {
            const saved = log.get(id);
            if (saved?.room === room) emit(peer, { type: 'EVENT', room, event: saved });
          }
        }
      }
      return true;
    } catch (err) {
      onError(err);
      return false;
    }
  }
  function request(room, ids) {
    if (!ids.length) return;
    const roster = members.get(room);
    for (const id of neighbours ? neighbours() : roster) {
      if (id === me || !roster.has(id)) continue;
      for (let i = 0; i < ids.length; i += batch)
        emit(id,{type:'WANT',room,ids:ids.slice(i,i+batch)});
    }
  }

  function evict(ids) {
    for (const id of ids) if (log.get(id)?.author !== me) log.delete(id);
  }
  // Local storage adapters can tail a committed journal across tabs. Verify
  // with the same roster and author checks as initial load. No invented sender.
  async function loadCommitted(event) {
    const checked=await verify(event);
    if(checked.author===me)lastTime=Math.max(lastTime,checked.time);
    store(checked,null);
  }
  return { post, sync, receive, events, get:id=>log.get(id), addRoom, request, evict, recover, loadCommitted };
}

// A read-only view over posts already verified, admitted and visible to this
// reader. Never follow an ID into a different room or fetch hidden context.
// The signed parent wins over clocks and arrival order. Rebuild on late arrivals.
export function conversationThreads(room, events) {
  if (typeof room !== 'string' || !room) throw Error('Choose a room.');
  const index = new Map(), roots = [];
  for (const event of events) {
    if (event.room === room && !index.has(event.id))
      index.set(event.id, {event, children:[]});
  }
  for (const node of index.values()) {
    const parent = index.get(node.event.parent);
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const byId = (a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  // Push siblings in reverse order so the earliest child is visited first.
  const reverse = (a, b) => b.event.time - a.event.time || byId(b.event, a.event);
  const threads = [];
  let visited = 0;
  for (const head of roots) {
    const root = head.event, replies = [], stack = [{node:head, depth:0}];
    let last = root.time;
    while (stack.length) {
      const {node:{event, children}, depth} = stack.pop();
      visited++;
      if (depth) replies.push({event, depth});
      last = Math.max(last, event.time);
      for (const node of children.sort(reverse)) stack.push({node, depth:depth + 1});
    }
    threads.push({root, missingParent:root.parent, last, replies});
  }
  if (visited !== index.size) throw Error('Cyclic reply chain.');
  return threads.sort((a, b) => b.last - a.last || byId(a.root, b.root));
}

// An optional board convention over already verified posts. The literal
// first line lets older readers display the correction as an ordinary reply.
export const topicUpdatePrefix = 'Topic update:\n';
export function topicUpdate(root, replies) {
  if (root.parent !== null || root.private) return null;
  let latest = null;
  for (const {event} of replies) {
    if (event.room !== root.room || event.parent !== root.id || event.author !== root.author ||
        event.private || !event.content.startsWith(topicUpdatePrefix) ||
        !event.content.slice(topicUpdatePrefix.length).trim()) continue;
    if (!latest || event.time > latest.time || (event.time === latest.time && event.id > latest.id))
      latest = event;
  }
  return latest;
}
