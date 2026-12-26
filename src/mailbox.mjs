// Synchronous transitions. Commit each change before sending a storage or
// delivery acknowledgement. Private packets never enter the room event store.
import { archive, privateCodec, WEEK } from './private.mjs';

const size = e => Buffer.byteLength(JSON.stringify(e));
// Check a saved queue before accepting a backup. A live mailbox sweeps,
// writes and schedules work at startup, so keep this path read-only.
export function checkMailbox({dir,identity,keys,roster}) {
  const state=archive(dir,keys,roster).read();
  const codec=privateCodec({identity,keys,roster});
  const members=new Set(roster.map(person=>person.id)), me=identity.id;
  const invalid=()=>{throw Error('Cannot verify saved mail.');};
  if(!state?.policies?.[me]||!Number.isSafeInteger(state.limit)||state.limit<0||
    ![state.history,state.held,state.receipts].every(Array.isArray)||
    (state.paused!=null&&!Array.isArray(state.paused)))invalid();
  for(const [owner,policy] of Object.entries(state.policies)){
    if(owner!==policy.owner)invalid();
    codec.verifyPolicy(policy);
  }
  for(const envelope of state.held)codec.verifyEnvelope(envelope);
  for(const receipt of state.receipts)codec.verifyReceipt(receipt);
  for(const message of state.history){
    const {id,from,to,time,content,envelope,receipt}=message;
    if(!members.has(from)||!members.has(to)||from===to||(from!==me&&to!==me)||
      typeof id!=='string'||typeof content!=='string'||!Number.isSafeInteger(time))invalid();
    const matches=record=>record.id===id&&record.from===from&&record.to===to&&record.time===time;
    if(envelope){
      if(from!==me||receipt||!matches(envelope)||!Array.isArray(message.offered)||!Array.isArray(message.holders))invalid();
      codec.verifyEnvelope(envelope);
    }
    if(receipt){
      if(!matches(receipt))invalid();
      codec.verifyReceipt(receipt);
    }
  }
}

export function createMailbox({dir, identity, keys, roster, demo = false, connected, send, request, now = Date.now}) {
  const me = identity.id, members = new Set(roster.map(p => p.id));
  const codec = privateCodec({identity,keys,roster}), disk = archive(dir,keys,roster);
  const defaults = demo ? [...members].filter(id => id !== me) : [];
  const state = disk.read() ?? {
    limit: 1024, policies: {[me]:codec.policy(1,demo,defaults)}, history:[], held:[], receipts:[]
  };
  const {policies,history,held,receipts} = state;
  // Only this device knows which inbound messages have been displayed.
  // An older archive has no read markers. Start its existing history at zero
  // unread instead of announcing every previous conversation as new.
  if (!state.seen) {
    state.seen=Object.create(null);
    for (const m of history) if(m.to===me)
      state.seen[m.from]=(state.seen[m.from]??0)+1;
  }
  function seen(sender,through) {
    healthy();
    if (!members.has(sender) || sender===me) throw Error('Unknown sender.');
    let count=0;
    for(const m of history) if(m.from===sender && m.to===me) {
      count++;
      if(m.id===through){
        // A second tab can mark an older message but cannot move us back.
        if(count>(state.seen[sender]??0)){state.seen[sender]=count;commit();}
        return;
      }
    }
    throw Error('Unknown incoming message.');
  }
  const mine = () => policies[me];
  // Private local preference. Never send it in a signed hosting policy.
  const paused = new Set(state.paused ?? []);
  const refreshAt = new Map();
  function pause(sender,value) {
    healthy();
    if (!members.has(sender) || sender===me || typeof value!=='boolean')
      throw Error('Select a different member and a private delivery preference.');
    if (value) paused.add(sender); else paused.delete(sender);
    state.paused=[...paused];
    commit();
    if (!value) {
      // A connected relay may already have tried to deliver while paused.
      // Request pending mail without disclosing which sender was paused.
      for (const id of mine().approved) {
        if (connected.has(id)) send(id,{type:'MAIL_FETCH'});
        else dial(id);
      }
      drain();
    }
  }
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
  // Temporary private links are independent of the public routing neighbours.
  // Coalesce requests for each destination. Reaching a busy or absent mailbox
  // must not initiate a full-roster scan or a connection on every room update.
  const nextDial = new Map(), queued = new Set(), polls = new Set();
  const grace = new Map(), probing = new Map();
  let refill = 0, budget = 4;
  function dial(id) {
    if (!request || connected.has(id) || now() < (nextDial.get(id)?.at ?? 0)) return false;
    queued.add(id);
    return true;
  }
  function drain() {
    if (!request) return;
    const time = now();
    if (time >= refill) { refill = time + 1000; budget = 4; }
    // First service actual messages and receipts, then one-shot startup polls.
    for (const queue of [queued,polls]) for (const id of queue) {
      if (!budget) return;
      queue.delete(id);
      const previous = nextDial.get(id);
      if (connected.has(id) || time < (previous?.at ?? 0)) continue;
      if (queue === polls && !mine().approved.includes(id)) continue;
      const delay = Math.min(60000, (previous?.delay ?? 2500) * 2);
      nextDial.set(id,{at:time+delay,delay});
      budget--;
      request(id);
    }
  }
  function forget(id) {
    attempts.delete(id);
    probing.delete(id);
    grace.delete(id);
  }
  const sendAck = (id,receipt) => send(id,{type:'MAIL_ACK',receipt});
  const confirm = (id,stored) => send(id,{type:'MAIL_STORED',id:stored.id});
  function sweep() {
    healthy();
    let changed = false;
    for (const list of [held,receipts]) for (let i=list.length-1; i>=0; i--) {
      if (!live(list[i])) { list.splice(i,1); changed = true; }
    }
    for (const m of history) if ((m.envelope || m.formerOffers || m.offered?.length) && !live(m)) {
      delete m.formerOffers;
      delete m.envelope;
      m.holders = []; m.offered = [];
      forget(m.id);
      changed = true;
    }
    if (changed) commit();
  }
  function allowed(m,id) {
    return id !== me && id !== m.to && policies[m.to]?.approved.includes(id) && policies[id]?.enabled;
  }
  function deposit(m,id) {
    // A new host may not yet have the recipient's signed grant.
    send(id,{type:'MAIL_POLICY',policy:policies[m.to]});
    return send(id,{type:'MAIL',envelope:m.envelope});
  }
  function dispatch(m) {
    if (!m.envelope) return;
    const frame = {type:'MAIL',envelope:m.envelope};
    if (connected.has(m.to) && send(m.to,frame)) return;
    if (request) {
      dial(m.to);
      // Let a non-neighbour respond directly before offering any relay a copy.
      if (!grace.has(m.id)) grace.set(m.id,{until:now()+750,message:m});
      if (grace.get(m.id).until > now()) return;
    }
    const target = policies[m.to];
    if (!target) return; // No grant has reached this sender yet.
    // Count offline custodians too. Don't spread a new copy on every reconnect.
    const tried = attempts.get(m.id) ?? new Set();
    attempts.set(m.id,tried);
    for (const id of target.approved) {
      if (m.offered.length >= target.copies) break;
      if (m.offered.includes(id) || tried.has(id) || !allowed(m,id) || !connected.has(id)) continue;
      if (deposit(m,id)) { m.offered.push(id); commit(); }
    }
    if (!request || m.offered.length >= target.copies) return;
    const waiting = probing.get(m.id) ?? new Set();
    probing.set(m.id,waiting);
    for (const id of target.approved) {
      if (m.offered.length + waiting.size >= target.copies) break;
      if (!m.offered.includes(id) && !tried.has(id) && allowed(m,id) && dial(id)) waiting.add(id);
    }
  }
  function tick() {
    for (const pending of grace.values()) {
      if (!pending.until || pending.until > now()) continue;
      pending.until = 0;
      if (live(pending.message)) dispatch(pending.message);
    }
    drain();
  }
  function route() {
    sweep();
    for (const m of history) if (m.envelope) dispatch(m);
    drain();
  }
  function resume() {
    if (!request) return;
    nextDial.clear(); queued.clear(); polls.clear(); grace.clear();
    for (const id of mine().approved) polls.add(id);
    // On return, a relay may have a receipt but be backing off after
    // several failed calls to us. Ask only the confirmed, still permitted
    // holders once through the usual paced queue. sync() exchanges receipts.
    for (const m of history) if (m.envelope && live(m))
      for (const id of m.holders) if (allowed(m,id)) dial(id);
    retry();
  }
  function retry() {
    // A full relay may have freed space since refusing a deposit. Limit
    // retries to the maintenance interval, never a tight request loop.
    attempts.clear();
    probing.clear();
    sweep();
    // A missing acknowledgement need not mean the link closed. Reuse the
    // same envelope or receipt on live links, otherwise reconnect for sync.
    for (const m of history) if (m.envelope && !connected.has(m.to)) {
      for (const id of m.offered) if (!m.holders.includes(id) && allowed(m,id)) {
        if (connected.has(id)) deposit(m,id);
        else dial(id);
      }
    }
    for (const e of held) {
      if (!connected.has(e.to)) dial(e.to);
      else if (!refreshAt.has(e.to) && permits(e)) send(e.to,{type:'MAIL',envelope:e});
    }
    for (const [id,due] of refreshAt) if (now()>=due) {
      refreshAt.delete(id);
      if (connected.has(id)) deliverHeld(id);
    }
    for (const r of receipts) {
      if (connected.has(r.from)) sendAck(r.from,r);
      else dial(r.from);
    }
    route();
  }
  // Only share signed settings that differ from the untouched LAN default.
  // A later empty list MUST propagate because it can revoke an earlier grant.
  const share = p => p.version > 1 || p.enabled || p.approved.length;
  function apply(p,limit = state.limit,source = null) {
    const previous = policies[p?.owner];
    const equal = previous && p.version===previous.version;
    if (previous && (p.version<previous.version ||
        (equal && (p.owner!==me || p.signature===previous.signature)))) return;
    codec.verifyPolicy(p);
    if (!share(p)) return;
    if (p.owner===me) {
      const restored = source!==null;
      if (restored) {
        // Another member retained my more recent signed settings. Accept
        // withdrawals immediately, never resurrect a grant on their word.
        const oldHosts = new Set(previous.approved);
        const approved = p.approved.filter(id=>oldHosts.has(id));
        const enabled = p.enabled && previous.enabled;
        const copies = Math.min(p.copies,previous.copies);
        if (equal || enabled!==p.enabled || copies!==p.copies || approved.length!==p.approved.length) {
          // Resolve equal-version forks deterministically. Send this stricter
          // revision back to the supplier too. Otherwise reuse the signed
          // incoming revision and avoid an endless sequence of increments.
          p = codec.policy(p.version+1,enabled,approved.sort(),copies);
          codec.verifyPolicy(p);
          source = null;
        }
      }
      state.reconciled = restored;
    }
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
    for (const m of history) if (m.envelope || m.offered?.length) {
      // A relay may have delivered just before losing consent, while the
      // author was offline. Keep its identity for matching signed receipts
      // until expiry, never for new deposits or unsolicited receipt sync.
      for (const id of m.offered) if (!allowed(m,id)) {
        m.formerOffers ??= [];
        if (!m.formerOffers.includes(id)) m.formerOffers.push(id);
      }
      m.offered = m.offered.filter(id=>allowed(m,id));
      // A volunteer may have reduced its local quota while we were away.
      // Reconfirm on the next retry without spending another copy slot.
      m.holders = m.holders.filter(id=>id!==p.owner && allowed(m,id));
      attempts.get(m.id)?.delete(p.owner);
      probing.get(m.id)?.delete(p.owner);
    }
    commit();
    for (const id of connected) if (id !== source)
      send(id,{type:'MAIL_POLICY',policy:p});
    for (const e of evicted) send(e.from,{type:'MAIL_REFUSED',id:e.id});
    route();
  }
  function configure({enabled,limit,approved,copies = 3,version}) {
    sweep();
    if (version!==undefined && version!==mine().version)
      throw Error('Mailbox permissions changed. Reopen the mailbox and review the current settings.');
    if (!Number.isSafeInteger(limit) || limit < 0 || limit > 10240 ||
        typeof enabled !== 'boolean' || !Array.isArray(approved) || !Number.isSafeInteger(copies) || copies < 1)
      throw Error('Check the mailbox limit, copy count and approved peers.');
    apply(codec.policy(mine().version+1,enabled,approved,copies),limit);
  }
  function post(to,content) {
    sweep();
    const time = now(), envelope = codec.seal(to,content,time);
    const m = {id:envelope.id,from:me,to,time,content,via:null,holders:[],offered:[],envelope};
    history.push(m);
    commit();
    dispatch(m);
    drain();
    return m.id;
  }
  function accept(source,e) {
    codec.verifyEnvelope(e);
    if (e.time > now()+120000 || !live(e) || e.from === me) return;
    if (e.to === me) {
      if (paused.has(e.from)) return;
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
    if (!send(e.to,{type:'MAIL',envelope:e})) dial(e.to);
  }
  function acknowledge(source,r) {
    codec.verifyReceipt(r);
    const matches = e => e.id===r.id && e.to===r.to && e.from===r.from && e.time===r.time;
    if (r.from === me) {
      const m = history.find(matches);
      if (!m || (source !== r.to && !m.offered.includes(source) && !m.formerOffers?.includes(source))) return;
      if (m.receipt) {
        if (source !== r.to) sendAck(source,r);
        return;
      }
      m.receipt = r;
      delete m.envelope;
      m.holders = [];
      forget(m.id);
      commit();
      if (source !== r.to && !m.offered.includes(source)) sendAck(source,r);
      for (const id of m.offered) if (!sendAck(id,r)) dial(id);
    } else if (source === r.to || source === r.from) {
      const i = held.findIndex(matches);
      if (i < 0) {
        // The author echoed the recipient's signed receipt. Stop polling the
        // author now that it has durably recorded the delivery.
        const j = receipts.findIndex(matches);
        if (source === r.from && j >= 0) { receipts.splice(j,1); commit(); }
        return;
      }
      held.splice(i,1);
      // Bounded receipt cache lets a relay confirm delivery while the sender
      // and recipient are never online together. No message body is retained.
      if (source === r.to && live(r)) {
        receipts.push(r);
        if (receipts.length > 256) receipts.shift();
      }
      commit();
      if (source === r.to && !sendAck(r.from,r)) dial(r.from);
    }
  }
  function deliverHeld(id) {
    for (const e of held) if (e.to===id && permits(e)) send(id,{type:'MAIL',envelope:e});
  }
  function receive(id,f) {
    if (!members.has(id) || id===me || !connected.has(id)) return;
    sweep();
    if (f.type==='MAIL_FETCH') {
      // Coalesce repeated polls from a given contact in one retry interval.
      if (Object.keys(f).length===1 && !refreshAt.has(id)) refreshAt.set(id,now());
    } else if (f.type==='MAIL_POLICY') {
      apply(f.policy,state.limit,id);
    } else if (f.type==='MAIL_HAVE') {
      if (!Array.isArray(f.versions) || f.versions.length > 128) return;
      const owners = new Set();
      for (const pair of f.versions) {
        if (!Array.isArray(pair) || pair.length !== 2) return;
        const [owner,version] = pair;
        if (!members.has(owner) || !Number.isSafeInteger(version)) continue;
        // Only the owner can reconcile divergent grants issued at the same
        // revision after an offline edit. The hint can trigger a request only.
        const conflict = owner===me && version===mine().version &&
          typeof f.ownerSignature==='string' && f.ownerSignature!==mine().signature;
        if (conflict || version>(policies[owner]?.version??0)) owners.add(owner);
      }
      if (owners.size) send(id,{type:'MAIL_WANT',owners:[...owners]});
    } else if (f.type==='MAIL_WANT') {
      if (!Array.isArray(f.owners) || f.owners.length > 128) return;
      for (const owner of new Set(f.owners)) if (members.has(owner) && policies[owner] && share(policies[owner]))
        send(id,{type:'MAIL_POLICY',policy:policies[owner]});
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
    drain();
  }
  function sync(id) {
    sweep();
    nextDial.delete(id); queued.delete(id); polls.delete(id);
    // New links exchange bounded revision inventories. A returning sender can
    // learn the recipient's latest signed settings from any reachable member.
    const versions = [];
    function inventory() {
      const frame = {type:'MAIL_HAVE',versions:versions.splice(0)};
      // Preserve v0.6 inventory pairs. Only include a signature hint for
      // the peer's own record and only on the page containing that record.
      if (frame.versions.some(([owner])=>owner===id)) frame.ownerSignature=policies[id].signature;
      send(id,frame);
    }
    for (const policy of Object.values(policies)) if (share(policy)) {
      versions.push([policy.owner,policy.version]);
      if (versions.length===128) inventory();
    }
    if (versions.length) inventory();
    for (const r of receipts) if (r.from===id) sendAck(id,r);
    for (const m of history) {
      if (m.receipt && live(m) && (m.from===id || m.offered?.includes(id))) sendAck(id,m.receipt);
      if (m.envelope) {
        attempts.get(m.id)?.delete(id);
        probing.get(m.id)?.delete(id);
        if (m.offered.includes(id) && !connected.has(m.to) && allowed(m,id)) deposit(m,id);
        dispatch(m);
      }
    }
    refreshAt.delete(id);
    deliverHeld(id);
    drain();
  }
  function view() {
    sweep();
    const {enabled,approved,copies,version} = mine();
    return {
      paused:[...paused],seen:{...state.seen},
      mailbox:{enabled,limit:state.limit,used:used(),count:held.length,approved:[...approved],copies,
        version,reconciled:!!state.reconciled},
      messages:history.map(({id,from,to,time,content,via,holders,receipt,envelope})=>({
        id,from,to,time,content,via,copies:holders?.length??0,
        status:to===me?'received':receipt?'delivered':!envelope?'expired':holders.length?'stored':'queued'
      }))
    };
  }
  sweep();
  commit();
  return {post,configure,seen,pause,receive,sync,view,sweep,route,retry,tick,resume};
}
