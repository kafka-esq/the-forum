// Experimental multiplexing over already approved, ordered private links.
// Handles come from the local client only. No identity, route or address
// can be chosen by a wire packet. Ordinary traffic never enters the codec.
import {openVolunteer} from './volunteer.mjs';
import {volunteerFrames} from './volunteer-frames.mjs';

export function helperLinks({onChange = () => {}} = {}) {
  const attached = new Map(), offers = new Map();
  let host = null, use = null, closing = false;
  const invalid = () => Error('This helper connection is unavailable.');
  const require = ok => { if (!ok) throw invalid(); };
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
  function expires(mode, stop) {
    const ms = mode === 'meet' ? 60000 : 300000;
    const wall = Date.now() + ms, mono = performance.now() + ms;
    const timer = setTimeout(stop, ms);
    return {expired:() => Date.now() >= wall || performance.now() >= mono,
      clear:() => clearTimeout(timer)};
  }
  function refresh() {
    for (const [link, arm] of attached) if (!active(link)) arm.detach();
    if (host && (host.clock.expired() || host.gate.info().closed)) host.stop();
    if (use?.clock.expired()) use.stop();
    for (const item of offers.values()) if (item.clock.expired()) item.stop();
  }
  // A browser pause can end the temporary route while the parent chat
  // survives. Keep the replay and burst counters until the parent closes.
  function interrupt(link) {
    if (host?.arms.has(link)) host.stop();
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
      if (host?.arms.has(link)) host.stop();
      if (use?.link === link) use.stop(false);
      offers.get(link)?.stop(false);
    };
    const {local, peer, signal, send} = link;
    attached.set(link, {local, peer, signal, send, detach, sent:0, seen:0, arrivals:[]});
    signal.addEventListener('abort', detach, {once:true});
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

  function offer(pair, mode) {
    refresh();
    require(!closing && !host && modeOK(mode) && Array.isArray(pair) &&
      pair.length === 2 && pair.every(active));
    const links = Object.freeze([...pair]);
    const lease = Array.from(crypto.getRandomValues(new Uint8Array(16)),
      n => n.toString(16).padStart(2, '0')).join('');
    const gate = openVolunteer({links, approved:true, ...(mode === 'meet' ?
      {lifetimeMs:60000, maxRequests:6, maxWaiting:1, maxBytes:180000} : {})});
    const life = new AbortController(), arms = new Map();
    const view = Object.freeze({links, mode, stop:() => stop()});
    let advertised = false, replies = 0;
    const state = host = {lease, arms, view, gate, stop, clock:expires(mode, () => stop())};
    function stop(skip, complete = false) {
      if (host !== state) return;
      host = null;
      state.clock.clear();
      gate.close();
      life.abort();
      for (const [link, arm] of arms) {
        arm.calls.clear();
        if (!complete && link !== skip && arm.sent) send(link, stopFrame(lease));
      }
      if (advertised) onChange();
    }
    function prepare(link) {
      let key = 0;
      const calls = new Map();
      const codec = volunteerFrames({signal:life.signal, stop:() => stop(),
        send:frame => send(link, {...frame, lease}),
        deliver(message) {
          require(exact(message, 'key', 'row') && message.key === ++key &&
            rowOK(mode, message.row) && calls.size < (mode === 'meet' ? 1 : 4));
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
      arms.set(link, {codec, calls, sent:false});
    }
    for (const link of links) prepare(link);
    for (const [link, arm] of arms) {
      arm.sent = true;
      const sequence = ++attached.get(link).sent;
      if (!send(link, {type:'HELPOFFER', lease, mode, sequence}) || host !== state) {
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
    const arm = attached.get(link);
    if (!exact(frame, 'type', 'lease', 'mode', 'sequence') || !modeOK(mode) ||
        !Number.isSafeInteger(sequence) || sequence <= arm.seen ||
        lease === host?.lease || lease === use?.lease || offers.has(link) || use?.link === link) return;
    arm.seen = sequence;
    // A trusted contact can still try to repaint the invitation list in a
    // loop. Bound new offers per connection, never withdrawals or replies.
    const now = performance.now();
    arm.arrivals = arm.arrivals.filter(t => now - t < 60000);
    if (arm.arrivals.length >= 6 || arm.arrivals.filter(t => now - t < 5000).length >= 3) return;
    arm.arrivals.push(now);
    const view = Object.freeze({link, mode});
    const item = {view, link, mode, lease, stop, clock:expires(mode, () => item.stop())};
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

  function choose(view) {
    refresh();
    const item = offers.get(view?.link);
    require(!closing && !use && item && item.view === view && active(item.link));
    const {link, lease, mode} = item;
    const life = new AbortController(), calls = new Map();
    let key = 0;
    const state = use = {link, lease, stop, clock:item.clock};
    offers.delete(link);
    // Preserve the original offer deadline. Transfer its ownership from
    // the invitation list to the active use without renewing the lease.
    item.stop = stop;
    function stop(notify = true) {
      if (use !== state) return;
      use = null;
      state.clock.clear();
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
    async function exchange(row, signal) {
      refresh();
      require(use === state && active(link) && signal instanceof AbortSignal &&
        !signal.aborted && rowOK(mode, row));
      if (calls.size >= (mode === 'meet' ? 1 : 4) || key >= (mode === 'meet' ? 3 : 512)) {
        stop();
        throw invalid();
      }
      const n = ++key;
      return new Promise((resolve, reject) => {
        function finish(value) {
          if (!calls.delete(n)) return;
          clearTimeout(timer);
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
        const timer = setTimeout(() => stop(), 26000);
        calls.set(n, {finish});
        signal.addEventListener('abort', cancel, {once:true});
        if (!codec.write({key:n, row})) stop();
      });
    }
    const path = Object.freeze({origin:'https://help-' + lease + '.invalid',
      exchange, signal:life.signal, stop:() => stop()});
    onChange();
    return path;
  }

  function receive(link, frame) {
    if (typeof frame?.type !== 'string' || !frame.type.startsWith('HELP')) return false;
    refresh();
    if (closing || !active(link) || typeof frame.lease !== 'string' ||
        !/^[0-9a-f]{32}$/.test(frame.lease)) return true;
    const {type, lease, ...body} = frame;
    const serving = host?.lease === lease && host.arms.get(link);
    const receiving = use?.lease === lease && use.link === link;
    if (type === 'HELPOFFER') invited(link, frame);
    else if (type === 'HELPSTOP' && exact(frame, 'type', 'lease')) {
      if (serving) host.stop(link);
      else if (receiving) use.stop(false);
      else if (offers.get(link)?.lease === lease) offers.get(link).stop(false);
    } else if (type === 'HELPCANCEL' && serving && exact(frame, 'type', 'lease', 'key')) {
      const call = serving.calls.get(frame.key);
      if (call) { serving.calls.delete(frame.key); call.abort(); }
    } else if (type === 'HELP1') {
      const codec = serving ? serving.codec : receiving ? use.codec : null;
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
  return Object.freeze({attach, offer, use:choose, receive, interrupt, close,
    hosting() { refresh(); return host?.view ?? null; },
    offers() { refresh(); return Array.from(offers.values(), item => item.view); }
  });
}
