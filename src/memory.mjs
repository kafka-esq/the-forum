// A private index for one reader. Only verified public events enter this module.
// The journal owns the signed bodies. Checkpoints exclude both text and signatures.
export const DAY = 86_400_000;

export function createMemory({ me, now = Date.now, initial = null }) {
  if (initial && (initial.version !== 1 || initial.me !== me)) throw Error('Wrong local memory archive.');
  const index = new Map((initial?.index ?? []).map(row => [row.id, row]));
  const bodies = new Map();
  const choices = new Map(initial?.choices ?? []);
  const relations = new Map((initial?.trusted ?? []).map(edge => [edge.room + '/' + edge.author, edge]));
  const muted = new Map((initial?.muted ?? []).map(edge=>[edge.room+'/'+edge.author,edge]));
  const requests = new Map();
  let groups, needed;

  function checkpoint() {
    return {version:1, me, index:[...index.values()], choices:[...choices], trusted:[...relations.values()],muted:[...muted.values()]};
  }
  function parentOf(e) {
    const p = index.get(e.parent);
    return p && p.room === e.room ? p : null;
  }
  function rootOf(e) {
    while (parentOf(e)) e = parentOf(e);
    return e;
  }

  function track(event, received = now(), legacy = false) {
    const { id, author, room, time, parent } = event;
    if (bodies.has(id)) return;
    // Never let the author's clock set cache lifetime.
    if (!Number.isSafeInteger(received) || received < 0) throw Error('Invalid receipt time.');
    index.set(id, {id, room, author, time, parent, received, ...(legacy ? {legacy} : {})});
    requests.delete(id);
    bodies.set(id, event);
    groups = needed = undefined;
  }

  // Replies can arrive out of order. Resolve chains once per change. Choices on
  // provisional roots follow them when the rest of their ancestry arrives.
  function threads() {
    if (groups) return groups;
    groups = new Map();
    const roots = new Map();
    for (const row of index.values()) {
      let e = row;
      const path = [];
      while (!roots.has(e.id) && parentOf(e)) { path.push(e.id); e = parentOf(e); }
      const root = roots.get(e.id) ?? e;
      roots.set(root.id,root);
      for (const id of path) roots.set(id,root);
      let t = groups.get(root.id);
      if (!t) {
        t = { root, rows:[], authors:new Map(), last:0, replies:0, own:false, saved:false, hidden:false, returns:0 };
        groups.set(root.id,t);
      }
      t.rows.push(row);
      t.own ||= row.author === me;
      // Keep all rows for retention and repair. Only visible activity can
      // promote this thread or add to the reader's reply count.
      if (!muted.has(row.room+'/'+row.author)) {
        const when = Math.min(row.received, row.time);
        t.last = Math.max(t.last,when);
        if (row.id!==root.id) {
          t.replies++;
          if (row.author!==root.author)
            t.authors.set(row.author, Math.max(t.authors.get(row.author) ?? 0, when));
        }
      }
      const pref = choices.get(row.id);
      if (pref) {
        t.saved ||= !!pref.saved;
        t.hidden ||= !!pref.hidden;
        t.returns = Math.max(t.returns, pref.returns ?? 0);
        if (pref.opened != null) t.opened = Math.max(t.opened ?? 0,pref.opened);
      }
    }
    return groups;
  }

  function until(t, row) {
    if (row.author === me || row.legacy || t.saved) return Infinity;
    const interest = t.opened == null ? 0 : t.opened + (14 + 7 * t.returns) * DAY;
    return Math.max(row.received + 7 * DAY, interest);
  }

  function expiring() {
    const keep = new Set(), current = now();
    for (const t of threads().values()) {
      for (const row of t.rows) {
        if (!bodies.has(row.id) || until(t,row) <= current) continue;
        // Preserve the path of a surviving reply, even a deeply nested one.
        for (let e = row; e && !keep.has(e.id); e = parentOf(e)) keep.add(e.id);
      }
    }
    return [...bodies.keys()].filter(id => !keep.has(id));
  }

  // Call after the inventory and reduced journal have safely reached disk.
  function drop(ids) {
    for (const id of ids) bodies.delete(id);
    needed = undefined;
  }
  function wants(id) {
    if (!index.has(id)) return true;
    if (bodies.has(id)) return false;
    if ((requests.get(id) ?? 0) > now()) return true;
    requests.delete(id);
    // Reconnect may happen long after the short-lived request, or after
    // restarting. A surviving reply and a save both give us a reason to ask.
    if (!needed) {
      needed = new Set();
      for (const t of threads().values()) {
        for (const row of t.rows) {
          if (t.saved) needed.add(row.id);
          else if (bodies.has(row.id)) {
            for (let p = parentOf(row); p && !needed.has(p.id); p = parentOf(p)) needed.add(p.id);
          }
        }
      }
    }
    return needed.has(id);
  }
  function request(rows) {
    const ids = [];
    for (const row of rows) {
      if (!bodies.has(row.id)) {
        requests.set(row.id,now() + 120_000);
        ids.push(row.id);
      }
    }
    return ids;
  }
  function context(id) {
    const rows = [];
    for (let e = parentOf(index.get(id)); e; e = parentOf(e))
      if (!bodies.has(e.id) && (requests.get(e.id) ?? 0) <= now()) rows.push(e);
    return request(rows);
  }

  function mutedRow(row) {
    return muted.has(row.room+'/'+row.author);
  }
  // A parent can arrive after its reply. A second screen can also hide the
  // thread or mute either author. Recheck the current tree at commit time.
  function visibleEntry(id) {
    const row=index.get(id);
    const thread=row && threads().get(rootOf(row).id);
    if (!thread || thread.hidden || mutedRow(thread.root) || mutedRow(row))
      throw Error('This thread is no longer available. Check your list again.');
    return row;
  }
  // Only the authenticated post finder needs metadata about old replies.
  // Nothing here is part of a peer advertisement or the browser cache.
  function missingReplies() {
    const replies=[];
    for (const t of threads().values()) {
      if (t.hidden || mutedRow(t.root)) continue;
      for (const row of t.rows) {
        if (row===t.root || bodies.has(row.id) || mutedRow(row)) continue;
        const {id,room,author,time}=row;
        replies.push({id,room,author,time,reply:true});
      }
    }
    return replies;
  }
  function act({action,id,room,author} = {}) {
    const row = index.get(id);
    if (action === 'mute' && row && row.author!==me) {
      const {room,author}=row;
      muted.set(room+'/'+author,{room,author});
      groups=undefined;
      return [];
    }
    if (action === 'unmute' && typeof room==='string' && typeof author==='string') {
      if (!muted.delete(room+'/'+author)) throw Error('Unknown mute preference.');
      groups=undefined;
      return [];
    }
    if (action === 'untrust' && !row && typeof room === 'string' && typeof author === 'string') {
      if (!relations.delete(room + '/' + author)) throw Error('Unknown trust relationship.');
      return [];
    }
    if (!row) throw Error('Unknown public post.');
    const key = row.room + '/' + row.author;
    if (action === 'trust' || action === 'untrust') {
      if (row.author === me) throw Error('Choose another participant.');
      if (action === 'trust') relations.set(key,{room:row.room,author:row.author});
      else relations.delete(key);
      return [];
    }
    const root = rootOf(row);
    const t = threads().get(root.id);
    if (action === 'recall') {
      visibleEntry(id);
      return request(t.rows.filter(e=>!mutedRow(e)));
    }
    if (!['open','save','unsave','hide','restore'].includes(action)) throw Error('Unknown memory action.');
    const pref = {saved:t.saved, hidden:t.hidden, opened:t.opened, returns:t.returns};
    if (action === 'open') {
      if (!bodies.has(id)) throw Error('Request a copy first.');
      const when = now();
      if (pref.opened == null) pref.opened = when;
      else if (when - pref.opened >= DAY) {
        pref.returns = Math.min(4,pref.returns + 1);
        pref.opened = when;
      }
    }
    if (action === 'save' || action === 'unsave') pref.saved = action === 'save';
    if (action === 'hide' || action === 'restore') pref.hidden = action === 'hide';
    for (const e of t.rows) choices.delete(e.id);
    choices.set(root.id,pref);
    groups = needed = undefined;
    return action === 'save' || action === 'open' ? request(t.rows) : [];
  }

  function view() {
    const current = now();
    const feed = [], saved = [], hidden = [], expired = [];
    let discovery;
    for (const t of threads().values()) {
      const {id,room,author,time} = t.root;
      // Muting changes presentation only. Keep relaying the signed originals
      // and honour pre-existing saves until the reader chooses to remove them.
      if (muted.has(room+'/'+author)) continue;
      const trusted = relations.has(room + '/' + author);
      const available = bodies.has(id);
      const age = Math.max(0,current - t.last) / DAY;
      const interest = t.opened == null ? 0 : Math.max(0,1 - (current - t.opened)/(14 * DAY));
      const active = [...t.authors.values()].filter(at => current - at < 3 * DAY).length;
      const score = 6 / (1 + age) + Math.min(3,active) * 0.6 +
        interest * (1.5 + t.returns * 0.4) + (trusted ? 1.5 : 0) + (t.own ? 0.5 : 0);
      const reason = interest && t.returns ? 'You returned to this thread' :
        trusted ? 'You trust this author here' : active ? 'Recent replies' :
        interest ? 'You opened this thread' : t.own ? 'You contributed' : 'Recent activity';
      const remaining = Math.ceil((until(t,t.root) - current)/DAY);
      const retention = !available ? 'Local copy expired' : t.saved ? 'Saved on this device' :
        t.own ? 'Your post or reply context' : t.root.legacy ? 'Kept from earlier version' :
        remaining <= 0 ? 'Kept with a reply' : remaining + (remaining === 1 ? ' day' : ' days') + ' in cache';
      const card = {id,room,author,time,content:bodies.get(id)?.content ?? '',reason,
        saved:t.saved, trusted, hidden:t.hidden, available, replies:t.replies,
        retention,last:t.last};
      if (t.saved) saved.push(card);
      if (t.hidden) hidden.push(card);
      if (!available) expired.push(t.root.parent ? {...card,reply:true} : card);
      if (t.hidden || !available) continue;
      const item = {card,score};
      feed.push(item);
      if (!trusted && !t.own && !t.saved && t.opened == null && age < 3 &&
          (!discovery || card.last > discovery.card.last)) discovery = item;
    }
    feed.sort((a,b) => b.score - a.score || b.card.last - a.card.last || (a.card.id < b.card.id ? -1 : 1));
    // Give an unfamiliar thread one slot near the top without requiring endorsements.
    if (discovery && feed.indexOf(discovery) >= 5) {
      feed.splice(feed.indexOf(discovery),1);
      discovery.card.reason = 'Explore a new conversation';
      feed.splice(4,0,discovery);
    }
    return {feed:feed.map(i => i.card),saved,hidden,expired,trusted:[...relations.values()],muted:[...muted.values()]};
  }

  return {track, view, act, checkpoint, wants, expiring, drop, context, visibleEntry, missingReplies,
    canReply:({room,author})=>!muted.has(room+'/'+author),
    get:id => index.get(id), has:id => bodies.has(id)};
}
