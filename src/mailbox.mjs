// Synchronous transitions. Commit each change before sending a storage or
// delivery acknowledgement. Private packets never enter the room event store.
import { archive, privateCodec, WEEK } from './private.mjs';

const size = e => Buffer.byteLength(JSON.stringify(e));
export function createMailbox({dir, identity, keys, roster, demo = false, connected, send, now = Date.now}) {
  const me = identity.id, members = new Set(roster.map(p => p.id));
  const codec = privateCodec({identity,keys,roster}), disk = archive(dir,keys,roster);
  const defaults = demo ? [...members].filter(id => id !== me) : [];
  const state = disk.read() ?? {
    limit: 1024, policies: {[me]:codec.policy(1,demo,defaults)}, history:[], held:[], receipts:[]
  };
  const {policies,history,held,receipts} = state;
  const mine = () => policies[me];
  let failure;
  function healthy() { if (failure) throw failure; }
  function commit() {
    healthy();
    try { disk.write(state); }
    catch {
      failure = Error('Private storage failed. Check free space and restart the peer.');
      throw failure;
    }
  }
  const live = e => now() < e.time + WEEK;
  const used = () => held.reduce((n,e) => n + size(e),0);
  const permits = e => mine().enabled && policies[e.to]?.approved.includes(me);
  const attempts = new Map();
  const sendAck = (id,receipt) => send(id,{type:'MAIL_ACK',receipt});
  const confirm = (id,stored) => send(id,{type:'MAIL_STORED',id:stored.id});
  function sweep() {
    healthy();
    let changed = false;
    for (const list of [held,receipts]) for (let i=list.length-1; i>=0; i--) {
      if (!live(list[i])) { list.splice(i,1); changed = true; }
    }
    for (const m of history) if (m.envelope && !live(m)) {
      delete m.envelope;
      m.holders = []; m.offered = [];
      attempts.delete(m.id);
      changed = true;
    }
    if (changed) commit();
  }
  function allowed(m,id) {
    return id !== me && id !== m.to && policies[m.to]?.approved.includes(id) && policies[id]?.enabled;
  }
  function dispatch(m) {
    if (!m.envelope) return;
    const frame = {type:'MAIL',envelope:m.envelope};
    if (connected.has(m.to) && send(m.to,frame)) return;
    const target = policies[m.to];
    if (!target) return; // No grant has reached this sender yet.
    // Count offline custodians too. Don't spread a new copy on every reconnect.
    const tried = attempts.get(m.id) ?? new Set();
    attempts.set(m.id,tried);
    for (const id of target.approved) {
      if (m.offered.length >= target.copies) break;
      if (m.offered.includes(id) || tried.has(id) || !allowed(m,id) || !connected.has(id)) continue;
      if (send(id,frame)) { m.offered.push(id); commit(); }
    }
  }
  function route() {
    sweep();
    for (const m of history) if (m.envelope) dispatch(m);
  }
  function retry() {
    // A full relay may have freed space since refusing a deposit. Limit
    // retries to the maintenance interval, never a tight request loop.
    attempts.clear();
    route();
  }
  function apply(p,limit = state.limit) {
    codec.verifyPolicy(p);
    if (p.version <= (policies[p.owner]?.version ?? 0)) return;
    state.limit = limit;
    policies[p.owner] = p;
    // Withdraw consent immediately on learning a newer policy. A smaller quota
    // evicts newest deposits first. Ask reachable authors to try another host.
    const evicted = [];
    let n = 0;
    for (let i=0;i<held.length;) {
      const e = held[i];
      if (!permits(e) || n + size(e) > limit * 1024) evicted.push(...held.splice(i,1));
      else { n += size(e); i++; }
    }
    for (const m of history) if (m.envelope) {
      m.offered = m.offered.filter(id=>allowed(m,id));
      m.holders = m.holders.filter(id=>allowed(m,id));
      attempts.get(m.id)?.delete(p.owner);
    }
    commit();
    for (const e of evicted) send(e.from,{type:'MAIL_REFUSED',id:e.id});
    route();
  }
  function configure({enabled,limit,approved,copies = 3}) {
    sweep();
    if (!Number.isSafeInteger(limit) || limit < 0 || limit > 10240 ||
        typeof enabled !== 'boolean' || !Array.isArray(approved) || !Number.isSafeInteger(copies) || copies < 1)
      throw Error('Check the mailbox limit, copy count and approved peers.');
    apply(codec.policy(mine().version+1,enabled,approved,copies),limit);
    for (const id of connected) send(id,{type:'MAIL_POLICY',policy:mine()});
  }
  function post(to,content) {
    sweep();
    const time = now(), envelope = codec.seal(to,content,time);
    const m = {id:envelope.id,from:me,to,time,content,via:null,holders:[],offered:[],envelope};
    history.push(m);
    commit();
    dispatch(m);
    return m.id;
  }
  function accept(source,e) {
    codec.verifyEnvelope(e);
    if (e.time > now()+120000 || !live(e) || e.from === me) return;
    if (e.to === me) {
      if (source !== e.from && !mine().approved.includes(source)) return;
      let m = history.find(m=>m.id===e.id);
      if (!m) {
        const {id,from,to,time} = e;
        m = {id,from,to,time,content:codec.open(e),via:source,receipt:codec.receipt(e)};
        history.push(m);
        commit();
      }
      sendAck(source,m.receipt);
      if (source !== e.from) sendAck(e.from,m.receipt);
      return;
    }
    // Relay deposits only come from the actual author. No forwarding chains.
    if (source !== e.from) return;
    const ack = receipts.find(r=>r.id===e.id);
    if (ack) return sendAck(source,ack);
    if (held.some(h=>h.id===e.id)) return confirm(source,e);
    if (!permits(e) || used()+size(e)>state.limit*1024)
      return send(source,{type:'MAIL_REFUSED',id:e.id});
    held.push(e);
    commit();
    confirm(source,e);
    send(e.to,{type:'MAIL',envelope:e});
  }
  function acknowledge(source,r) {
    codec.verifyReceipt(r);
    const matches = e => e.id===r.id && e.to===r.to && e.from===r.from && e.time===r.time;
    if (r.from === me) {
      const m = history.find(matches);
      if (!m || m.receipt || (source !== r.to && !m.offered.includes(source))) return;
      m.receipt = r;
      delete m.envelope;
      m.holders = [];
      attempts.delete(m.id);
      commit();
      for (const id of m.offered) sendAck(id,r);
    } else if (source === r.to || source === r.from) {
      const i = held.findIndex(matches);
      if (i < 0) return;
      held.splice(i,1);
      // Bounded receipt cache lets a relay confirm delivery while the sender
      // and recipient are never online together. No message body is retained.
      if (source === r.to && live(r)) {
        receipts.push(r);
        if (receipts.length > 256) receipts.shift();
      }
      commit();
      if (source === r.to) sendAck(r.from,r);
    }
  }
  function receive(id,f) {
    if (!members.has(id) || id===me || !connected.has(id)) return;
    sweep();
    if (f.type==='MAIL_POLICY') {
      if (f.policy.owner !== me) apply(f.policy);
    } else if (f.type==='MAIL') accept(id,f.envelope);
    else if (f.type==='MAIL_ACK') acknowledge(id,f.receipt);
    else if (f.type==='MAIL_STORED' || f.type==='MAIL_REFUSED') {
      const m = history.find(m=>m.id===f.id && m.envelope && m.offered.includes(id));
      if (!m) return;
      if (f.type==='MAIL_STORED') {
        if (m.holders.includes(id)) return;
        m.holders.push(id);
      } else {
        m.offered = m.offered.filter(p=>p!==id);
        m.holders = m.holders.filter(p=>p!==id);
        const tried = attempts.get(m.id) ?? new Set();
        tried.add(id); attempts.set(m.id,tried);
      }
      commit();
      dispatch(m);
    }
  }
  function sync(id) {
    sweep();
    // Signed grants can be carried by an approved relay for an offline user.
    for (const policy of Object.values(policies)) if (policy.owner===me || policy.approved.includes(me))
      send(id,{type:'MAIL_POLICY',policy});
    for (const r of receipts) if (r.from===id) sendAck(id,r);
    for (const m of history) {
      if (m.receipt && live(m) && (m.from===id || m.offered?.includes(id))) sendAck(id,m.receipt);
      if (m.envelope) {
        attempts.get(m.id)?.delete(id);
        if (m.offered.includes(id) && !connected.has(m.to)) send(id,{type:'MAIL',envelope:m.envelope});
        dispatch(m);
      }
    }
    for (const e of held) if (e.to===id) send(id,{type:'MAIL',envelope:e});
  }
  function view() {
    sweep();
    const {enabled,approved,copies} = mine();
    return {
      mailbox:{enabled,limit:state.limit,used:used(),count:held.length,approved,copies},
      messages:history.map(({id,from,to,time,content,via,holders,receipt,envelope})=>({
        id,from,to,time,content,via,copies:holders?.length??0,
        status:to===me?'received':receipt?'delivered':!envelope?'expired':holders.length?'stored':'queued'
      }))
    };
  }
  sweep();
  commit();
  return {post,configure,receive,sync,view,sweep,route,retry};
}
