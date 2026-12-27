// Experimental multiplexing over already approved, ordered private links.
// Handles come from the local client only. No identity, route or address
// can be chosen by a wire packet. Ordinary traffic never enters the codec.
import {openVolunteer} from './volunteer.mjs';
import {volunteerFrames} from './volunteer-frames.mjs';

// Local presentation only. Results describe rows in the original order.
// They contain no link handles and confer no authority to connect.
export function offerLookup(text, shown, live) {
  const code = typeof text === 'string' ? text.trim() : null;
  if (code === '') return {state:'all', visible:shown.map(() => true)};
  if (code === null || !/^[0-9]{3} ?[0-9]{3}$/.test(code)) {
    const partial = code !== null && /^(?:[0-9]{1,3}|[0-9]{3} ?[0-9]{1,2})$/.test(code);
    return {state:partial ? 'partial' : 'invalid', visible:shown.map(() => false)};
  }
  const digits = code.replace(' ', '');
  const visible = shown.map(offer => offer.number === digits);
  const hits = shown.filter((_,i) => visible[i]);
  // An expired duplicate must not turn another offer into a trusted match.
  const state = !hits.length ? 'missing' : !hits.some(offer => live.has(offer)) ? 'ended' :
    hits.length > 1 ? 'multiple' : 'one';
  return {state, visible};
}

export function helperLinks({onChange = () => {}, digest} = {}) {
  const attached = new Map(), offers = new Map();
  let host = null, use = null, closing = false;
  const invalid = () => Error('This helper connection is unavailable.');
  const require = ok => { if (!ok) throw invalid(); };
  const period = () => Math.floor(Date.now()/300000);
  const currentPeriod = value => Number.isSafeInteger(value) && value >= 0 && Math.abs(value-period()) <= 1;
  const modeOK = mode => mode === 'carry' || mode === 'meet';
  const idOK = id => typeof id === 'string' && /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(id);
  const exact = (obj, ...keys) => obj && Object.getPrototypeOf(obj) === Object.prototype &&
    Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k));
  const valid = link => link?.authenticated === true && link.private === true &&
    idOK(link.local) && idOK(link.peer) && link.local !== link.peer &&
    link.signal instanceof AbortSignal && !link.signal.aborted && typeof link.send === 'function';
  function active(link) {
    const arm = attached.get(link);
    return arm && valid(link) && arm.local === link.local && arm.peer === link.peer &&
      arm.signal === link.signal && arm.send === link.send;
  }
  function send(link, frame) {
    try { return active(link) && link.send(frame) === true; }
    catch { return false; }
  }
  function deadline(ms, stop) {
    const wall = Date.now() + ms, mono = performance.now() + ms;
    const timer = setTimeout(stop, ms);
    return {expired:() => Date.now() >= wall || performance.now() >= mono,
      left:() => Math.ceil(Math.min(wall - Date.now(), mono - performance.now())),
      clear:() => clearTimeout(timer)};
  }
  const expires = (mode, stop) => deadline(mode === 'meet' ? 60000 : 300000, stop);
  function refresh() {
    for (const [link, arm] of attached) if (!active(link)) arm.detach();
    host?.refresh();
    const current = use;
    if (current && (current.clock.expired() || current.retry?.expired() ||
        current.wait?.clock.expired() || [...current.calls.values()].some(call => call.clock.expired())))
      current.stop();
    else current?.codec?.refresh();
    for (const item of offers.values()) {
      if (item.clock.expired() || (item.period !== undefined && !currentPeriod(item.period))) item.stop();
    }
  }
  // A browser pause can end the temporary route while the parent chat
  // survives. Keep the replay and burst counters until the parent closes.
  function interrupt(link) {
    host?.remove(link);
    if (use?.link === link) use.stop();
    offers.get(link)?.stop();
  }
  function attach(link) {
    require(!closing && valid(link) && !attached.has(link));
    for (const arm of attached.values())
      require(arm.local === link.local && arm.peer !== link.peer);
    const detach = () => {
      const arm = attached.get(link);
      if (!arm) return;
      arm.signal.removeEventListener('abort', detach);
      attached.delete(link);
      host?.remove(link, false);
      if (use?.link === link) use.stop(false);
      offers.get(link)?.stop(false);
    };
    const {local, peer, signal, send} = link;
    attached.set(link, {local, peer, signal, send, detach, sent:0, seen:0, arrivals:[], sentAt:[]});
    signal.addEventListener('abort', detach, {once:true});
  }
  // Local presentation only. Never use these values to select a link,
  // authenticate anyone, or decide that another person has an offer.
  const utf8 = digest && new TextEncoder();
  function value(fields) {
    const bytes = digest(utf8.encode(JSON.stringify(fields)));
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  }
  function ticket(id, lease, mode, matching) {
    if (!digest) return {};
    const number = value(['forum.offer.v1', id, lease, mode, matching]) % 1000000;
    return {number:String(number).padStart(6, '0')};
  }
  // The friends see different local volunteers. Only the temporary lease
  // is common to both sides. This label has no authority over a selection.
  function routeNumber(lease) {
    require(digest && typeof lease === 'string' && /^[0-9a-f]{32}$/.test(lease));
    return String(value(['forum.two-offer.v1', lease]) % 1000000).padStart(6,'0');
  }
  // Show common routes in the same relative order despite different local
  // helper names and arrival times. Keep every original row, including ties.
  function routeOrder(local, target, rows) {
    if (!digest || !idOK(local) || !idOK(target) || rows.length < 2) return rows.slice();
    const pair = [local, target].sort();
    return rows.map(row => ({
      row, score:value(['forum.two-choice.v1', ...pair, row.number])
    })).sort((a,b) => b.score - a.score ||
      (a.row.number < b.row.number ? -1 : a.row.number > b.row.number ? 1 : 0)
    ).map(item => item.row);
  }
  function snapshot(target) {
    refresh();
    const all = Array.from(offers.values()).filter(item => !target || !item.target || target === item.target);
    if (!digest || !idOK(target) || all.length < 2) return all.map(item => item.view);
    // Rendezvous ordering. The same two contacts give a shared offer the
    // same position relative to other shared offers, even on different sites.
    const pair = [all[0].link.local, target].sort();
    const ranked = all.map(({view, lease, link, mode}) => ({
      view, score:value(['forum.choice.v1', ...pair, link.peer, lease, mode, !!view.matching])
    }));
    ranked.sort((a,b) => b.score - a.score ||
      (a.view.link.peer < b.view.link.peer ? -1 : a.view.link.peer > b.view.link.peer ? 1 : 0));
    return ranked.map(row => row.view);
  }
  const stopFrame = lease => ({type:'HELPSTOP', lease});
  // Only site-link batch padding or the meeting exchange's smaller code
  // packets. The switch also checks canonical encoding and channel role.
  function packet(mode, value) {
    if (typeof value !== 'string' || value.length < 96 ||
        value.length > (mode === 'meet' ? 43744 : 87435) ||
        !/^[A-Za-z0-9_-]+$/.test(value)) return false;
    if (value.length % 4 === 1 ||
        (value.length % 4 === 2 && !/[AQgw]$/.test(value)) ||
        (value.length % 4 === 3 && !/[AEIMQUYcgkosw048]$/.test(value))) return false;
    const n = Math.floor(value.length * 3 / 4);
    return n === 72 || (n - 40) % (mode === 'meet' ? 2048 : 256) === 0;
  }
  const rowOK = (mode, row) => exact(row, 'slot', 'side', 'data') && idOK(row.slot) &&
    (row.side === 0 || row.side === 1) && packet(mode, row.data);

  function offer(pair, mode) { return serve(pair, mode, false); }
  function available(candidates) { return serve(candidates, 'carry', true); }
  // A single, explicitly reviewed two-use permission. The second offer is
  // requested independently on each original connection. A timer, a STOP
  // or a failed connection can never issue an invitation.
  function repeat(pair) {
    return serve(pair, 'carry', false, {round:1});
  }
  function serve(candidates, mode, matching, plan) {
    refresh();
    require(!closing && !host && modeOK(mode) && Array.isArray(candidates));
    const links = Object.freeze([...candidates]);
    require((matching ? links.length >= 3 && links.length <= 8 : links.length === 2) &&
      links.every(link => active(link) && (!matching || link.matching === true)) &&
      new Set(links).size === links.length);
    if (plan) require(links.every(link => link.again === true && link.timed === true));
    const now = performance.now();
    for (const link of links) {
      const arm = attached.get(link);
      arm.sentAt = arm.sentAt.filter(t => now - t < 60000);
      const count = plan?.round === 1 ? 2 : 1;
      if (arm.sentAt.length + count > 6 || arm.sentAt.filter(t => now - t < 5000).length + count > 3)
        throw Error('Several offers were sent recently. Wait a minute before trying again.');
    }
    const lease = Array.from(crypto.getRandomValues(new Uint8Array(16)),
      n => n.toString(16).padStart(2, '0')).join('');
    // The first caller may choose the contact just before a five-minute
    // boundary. Fix the common hello period for this single, fresh offer.
    // Host and recipients still enforce independent real-time deadlines.
    // A named offer must use one format for both recipients. A peer
    // supporting the older matching extension may still need HELPOFFER
    // without any extra fields.
    const timed = matching || links.every(link => link.timed === true);
    const timing = timed ? {period:period()} : {};
    const limits = mode === 'meet' ?
      {lifetimeMs:60000, maxRequests:6, maxWaiting:1, maxBytes:180000} : {};
    if (plan?.round === 2) {
      const ms = plan.clock.left();
      require(ms > 0 && plan.bytes > 0 && plan.requests > 0 && lease !== plan.previous);
      Object.assign(limits,{lifetimeMs:ms,maxBytes:plan.bytes,maxRequests:plan.requests});
    }
    const life = new AbortController(), arms = new Map();
    let selected = null, selectedSlot = null, advertised = false, replies = 0;
    const offerView = {links, mode, stop:() => stop(), ...ticket(links[0].local, lease, mode, matching)};
    if (plan) {
      plan.number = offerView.number;
      // One stable Stop action for the entire permission, even while the
      // second ticket replaces the first under a finger or keyboard focus.
      plan.view ??= Object.freeze({links, mode, get number() { return plan.number; },
        get round() { return plan.round; },stop() { if (host?.view === plan.view) host.stop(); }});
    }
    const view = plan?.view ?? Object.freeze(matching ?
      {...offerView, matching:true, get pair() { return selected; }} : offerView);
    let gate = matching ? null : openVolunteer({links, approved:true, ...limits});
    const state = host = {lease, arms, view, stop, remove, seek, again, previous:plan?.previous, refresh:recheck,
      clock:plan?.clock ?? expires(mode, () => stop())};
    if (plan && !plan.clock) plan.clock = state.clock;
    if (plan?.round === 2) state.until = setTimeout(() => stop(), limits.lifetimeMs);
    let asked, pending;
    function again(link) {
      if (!plan || plan.round !== 1 || !advertised || host !== state || asked === link) return;
      if (!asked) {
        asked = link;
        pending = deadline(20000, () => stop());
        return;
      }
      const used = gate.info();
      // A fresh site link needs four hello/open packets, two receipts
      // and at least two padded READY batches. Refuse a ticket that
      // cannot cover even this minimum under the volunteer row tariff.
      const requests = 512-used.requests, bytes = 4194304-used.bytes;
      if (used.closed || pending.expired() || state.clock.expired() || !links.every(active) ||
          requests < 8 || bytes < 6*338 + 2*936) return stop();
      // Retire all old slots, codecs and pending traffic before issuing a
      // fresh ticket. Only the remaining request and byte budgets transfer.
      Object.assign(plan,{round:2, previous:lease, bytes, requests});
      stop(null,true);
      try { serve(links,mode,false,plan); }
      catch { for (const leg of links) send(leg,stopFrame(lease)); }
    }
    function recheck() {
      if (state.clock.expired() || pending?.expired() || gate?.info().closed) return stop();
      for (const arm of arms.values()) if (arm.codec && !arm.codec.refresh()) return;
      if (!gate) for (const [link, arm] of arms) {
        if (arm.wait?.expired()) remove(link);
      }
    }
    // Before a match each contact spends only their own place in the
    // offer. Cancelling, pausing or losing one cannot eject another pair.
    function remove(link, notify = true) {
      const arm = arms.get(link);
      if (host !== state || !arm) return;
      if (gate) return stop(notify ? undefined : link);
      arms.delete(link);
      arm.wait?.clear();
      if (notify && arm.sent) send(link, stopFrame(lease));
      if (arms.size < 2) stop();
    }
    function seek(link, frame) {
      const arm = arms.get(link);
      if (host !== state || !matching || gate || !arm || arm.wait) return;
      if (!exact(frame, 'type', 'lease', 'slot') || !idOK(frame.slot)) return remove(link);
      // One existing hello slot per candidate. No recipient ID, direction
      // or message until two different legs ask for the same slot.
      arm.slot = frame.slot;
      arm.wait = deadline(20000, () => remove(link));
      for (const [other, candidate] of arms) {
        if (link === other || candidate.slot !== arm.slot) continue;
        if (candidate.wait.expired()) { remove(other); return; }
        const chosen = Object.freeze([other, link]);
        if (state.clock.expired() || !chosen.every(active)) return stop();
        selected = chosen;
        selectedSlot = arm.slot;
        gate = openVolunteer({links:selected, approved:true});
        const unused = [];
        for (const [leg, pending] of arms) {
          pending.wait?.clear();
          if (!chosen.includes(leg)) unused.push(leg);
        }
        arms.clear();
        for (const leg of chosen) prepare(leg, true);
        for (const leg of unused) send(leg, stopFrame(lease));
        for (const leg of chosen) {
          if (host !== state || !send(leg, {type:'HELPMATCH', lease})) return stop();
        }
        if (host === state) onChange();
        return;
      }
    }
    function stop(skip, complete = false) {
      if (host !== state) return;
      host = null;
      state.clock.clear();
      clearTimeout(state.until);
      pending?.clear();
      gate?.close();
      life.abort();
      for (const [link, arm] of arms) {
        arm.calls?.clear();
        arm.wait?.clear();
        if (!complete && link !== skip && arm.sent) send(link, stopFrame(lease));
      }
      if (advertised) onChange();
    }
    function prepare(link, sent = false) {
      let key = 0;
      const calls = new Map();
      const codec = volunteerFrames({signal:life.signal, stop:() => stop(),
        send:frame => send(link, {...frame, lease}),
        deliver(message) {
          require(exact(message, 'key', 'row') && message.key === ++key &&
            rowOK(mode, message.row) && calls.size < (mode === 'meet' ? 1 : 4));
          if (matching && key === 1)
            require(message.row.slot === selectedSlot && message.row.data.length === 96);
          const call = new AbortController();
          calls.set(key, call);
          const n = key;
          // Never await a match on the parent's ordered read loop.
          gate.exchange(link, message.row, call.signal).then(value => {
            if (host !== state || !calls.delete(n)) return;
            if (state.clock.expired() || gate.info().closed || !codec.write({key:n, value})) {
              stop();
              return;
            }
            // The final two replies already cross the ordered channels.
            // An extra STOP here could abort the endpoint's accept callback.
            if (mode === 'meet' && ++replies === 6) stop(null, true);
          }, () => { if (calls.delete(n)) stop(); });
        }
      });
      arms.set(link, {codec, calls, sent});
    }
    for (const link of links) {
      if (matching) arms.set(link, {sent:false});
      else prepare(link);
    }
    for (const [link, arm] of arms) {
      arm.sent = true;
      const armState = attached.get(link);
      const sequence = ++armState.sent;
      armState.sentAt.push(performance.now());
      const extra = plan?.round === 1 ? {again:1} : plan ? {previous:plan.previous} : {};
      const type = plan?.round === 2 ? 'HELPNEXT' : matching ? 'HELPWINDOW' : 'HELPOFFER';
      if (!send(link, {type,lease,mode,sequence,...timing,...extra}) || host !== state) {
        stop();
        throw invalid();
      }
    }
    advertised = true;
    onChange();
    return view;
  }

  function invited(link, frame) {
    const {mode, lease, sequence} = frame;
    const matching = frame.type === 'HELPWINDOW';
    const next = frame.type === 'HELPNEXT', again = frame.again === 1;
    const prior = next ? use : null;
    if ((again || next) && (matching || mode !== 'carry' || link.again !== true ||
        !Object.hasOwn(frame,'period') || (again && next))) return;
    if (next && (!prior?.retry || prior.link !== link || prior.lease !== frame.previous ||
        prior.retry.expired() || prior.clock.expired())) return;
    const timed = Object.hasOwn(frame, 'period');
    if (matching ? (link.matching !== true || mode !== 'carry' || !timed) :
        (timed && link.timed !== true)) return;
    if (timed && !currentPeriod(frame.period)) return;
    const arm = attached.get(link);
    const extra = next ? ['previous'] : again ? ['again'] : [];
    if (!exact(frame, 'type', 'lease', 'mode', 'sequence', ...(timed ? ['period'] : []), ...extra) || !modeOK(mode) ||
        !Number.isSafeInteger(sequence) || sequence <= arm.seen ||
        lease === host?.lease || lease === use?.lease || offers.has(link) || (!next && use?.link === link)) return;
    arm.seen = sequence;
    // A trusted contact can still try to repaint the invitation list in a
    // loop. Bound new offers per connection, never withdrawals or replies.
    const now = performance.now();
    arm.arrivals = arm.arrivals.filter(t => now - t < 60000);
    // Suspension can compress several well-spaced sends. Reserve room
    // for both tickets locally. No other offer can consume that slot
    // while this link holds the original invitation or its active use.
    const count = again ? 2 : 1;
    if (arm.arrivals.length + count > 6 || arm.arrivals.filter(t => now - t < 5000).length + count > 3) {
      // Cancel an unusable two-turn offer on both sides without
      // reporting the reason or answering a flood packet for packet.
      if (again && (arm.busy === undefined || now - arm.busy >= 5000)) {
        arm.busy = now;
        send(link,stopFrame(lease));
      }
      return;
    }
    arm.arrivals.push(now);
    const left = prior?.clock.left();
    if (next) {
      if (left <= 0) return prior.stop();
      prior.stop(false);
      if (!active(link) || closing || offers.has(link) || use?.link === link) return;
    }
    const view = Object.freeze({link, mode, ...(again ? {again:true} : next ? {last:true} : {}),
      ...(matching ? {matching:true} : {}),
      ...ticket(link.peer, lease, mode, matching)});
    const item = {view, link, mode, lease, stop, target:prior?.target, period:timed ? frame.period : undefined,
      clock:next ? deadline(left, () => item.stop()) : expires(mode, () => item.stop())};
    function stop(notify = true) {
      if (offers.get(link) !== item) return;
      offers.delete(link);
      item.clock.clear();
      if (notify) send(link, stopFrame(lease));
      onChange();
    }
    offers.set(link, item);
    onChange();
  }

  function choose(view, target) {
    refresh();
    const item = offers.get(view?.link);
    require(!closing && !use && item && item.view === view && active(item.link));
    const {link, lease, mode} = item;
    if (view.again || item.target)
      require(idOK(target) && target !== link.local && target !== link.peer && (!item.target || target === item.target));
    const life = new AbortController(), calls = new Map();
    let key = 0;
    const state = use = {link, lease, stop, target, calls, clock:item.clock, matched:!view.matching};
    offers.delete(link);
    // Preserve the original offer deadline. Transfer its ownership from
    // the invitation list to the active use without renewing the lease.
    item.stop = stop;
    function stop(notify = true) {
      if (use !== state) return;
      use = null;
      state.clock.clear();
      state.retry?.clear();
      state.wait?.finish(false);
      for (const call of calls.values()) call.finish();
      if (notify && !state.complete) send(link, stopFrame(lease));
      life.abort();
    }
    const codec = state.codec = volunteerFrames({signal:life.signal, stop:() => stop(),
      send:frame => send(link, {...frame, lease}),
      deliver(message) {
        require(exact(message, 'key', 'value') && Number.isSafeInteger(message.key) &&
          message.key > 0 && message.key <= key &&
          (message.value === null || packet(mode, message.value)));
        // A response already in flight can race a withdrawn read.
        calls.get(message.key)?.finish(message.value);
      }
    });
    // The initial lookup carries only the existing, offer-specific hello
    // slot. The encrypted hello and side stay here until the helper replies.
    async function match(row, signal) {
      require(!state.wait && row.data.length === 96);
      await new Promise((resolve, reject) => {
        function cancel() { stop(); }
        function finish(ok) {
          if (!state.wait) return;
          const {clock} = state.wait;
          state.wait = null;
          clock.clear();
          signal.removeEventListener('abort', cancel);
          if (ok && !clock.expired() && !state.clock.expired() && active(link)) {
            state.matched = true;
            resolve();
          } else reject(invalid());
        }
        state.wait = {finish, clock:deadline(20000, cancel)};
        signal.addEventListener('abort', cancel, {once:true});
        if (!send(link, {type:'HELPSEEK', lease, slot:row.slot})) stop();
      });
    }
    async function exchange(row, signal) {
      refresh();
      require(use === state && active(link) && signal instanceof AbortSignal &&
        !signal.aborted && rowOK(mode, row));
      if (!state.matched) {
        row = {...row};
        // An abort after the match reply but before this continuation
        // must release the other endpoint and the volunteer as well.
        try {
          await match(row, signal);
          refresh();
          require(use === state && !signal.aborted && active(link));
        } catch (error) { stop(); throw error; }
      }
      if (calls.size >= (mode === 'meet' ? 1 : 4) || key >= (mode === 'meet' ? 3 : 512)) {
        stop();
        throw invalid();
      }
      const n = ++key;
      return new Promise((resolve, reject) => {
        function finish(value) {
          if (!calls.delete(n)) return;
          clock.clear();
          signal.removeEventListener('abort', cancel);
          // The other side may still be opening its answer. The helper
          // retires this offer after sending both final replies.
          if (mode === 'meet' && n === 3 && value) state.complete = true;
          if (value === undefined) reject(invalid());
          else resolve(value);
        }
        function cancel() {
          finish();
          // A graceful site disconnect can withdraw a read before sending
          // its last encrypted batch. Withdraw only that one row.
          if (mode === 'meet' || !send(link, {type:'HELPCANCEL', lease, key:n})) stop();
        }
        const clock = deadline(26000, () => stop());
        calls.set(n, {finish,clock});
        signal.addEventListener('abort', cancel, {once:true});
        if (!codec.write({key:n, row})) stop();
      });
    }
    function requestAgain() {
      refresh();
      require(view.again && use === state && !state.retry && key > 0 && active(link));
      state.retry = deadline(20000, () => stop());
      if (!send(link, {type:'HELPAGAIN',lease})) { stop(); throw invalid(); }
    }
    const path = {
      origin:'https://' + (view.matching ? 'match-' : 'help-') + lease + '.invalid',
      ...(item.period !== undefined ? {period:item.period} : {}),
      exchange, signal:life.signal, stop:() => stop()};
    onChange();
    // Keep the getter on the final object. Spreading a getter into a
    // new object would snapshot the value before either person asks.
    return Object.freeze(view.again ? {...path, requestAgain,
      get requested() { return use === state && !!state.retry; }} : path);
  }

  function receive(link, frame) {
    if (typeof frame?.type !== 'string' || !frame.type.startsWith('HELP')) return false;
    refresh();
    if (closing || !active(link) || typeof frame.lease !== 'string' ||
        !/^[0-9a-f]{32}$/.test(frame.lease)) return true;
    const {type, lease, ...body} = frame;
    const serving = host?.lease === lease && host.arms.get(link);
    const receiving = use?.lease === lease && use.link === link;
    if (type === 'HELPOFFER' || type === 'HELPWINDOW' || type === 'HELPNEXT') invited(link, frame);
    else if (type === 'HELPAGAIN' && serving && exact(frame,'type','lease')) host.again(link);
    else if (type === 'HELPSEEK' && serving) host.seek(link, frame);
    else if (type === 'HELPMATCH' && receiving && exact(frame, 'type', 'lease'))
      use.wait?.finish(true);
    else if (type === 'HELPSTOP' && exact(frame, 'type', 'lease')) {
      if (serving) host.remove(link, false);
      else if (host?.previous === lease && host.arms.has(link)) host.stop();
      else if (receiving) use.stop(false);
      else if (offers.get(link)?.lease === lease) offers.get(link).stop(false);
    } else if (type === 'HELPCANCEL' && serving?.calls && exact(frame, 'type', 'lease', 'key')) {
      const call = serving.calls.get(frame.key);
      if (call) { serving.calls.delete(frame.key); call.abort(); }
    } else if (type === 'HELP1') {
      const codec = serving ? serving.codec : receiving && use.matched ? use.codec : null;
      codec?.read({type, ...body});
    }
    return true;
  }

  function close() {
    if (closing) return;
    closing = true;
    try {
      host?.stop();
      use?.stop();
      for (const item of offers.values()) item.stop();
      for (const arm of attached.values()) arm.detach();
    } finally { closing = false; }
  }
  return Object.freeze({attach, offer, available, repeat, use:choose, receive, interrupt, close, refresh,
    hosting() { refresh(); return host?.view ?? null; },
    offers:snapshot, routeNumber, routeOrder
  });
}
