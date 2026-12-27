// Research only. One host approves exactly two already-authenticated private
// connections. Each trusted adapter supplies {local, peer, authenticated,
// private, signal} and aborts signal on disconnect or loss of authorization.
// These handles are local capabilities. Never construct one from a request.
// The host sees both contacts, timing, sizes and opaque slots. It has no
// endpoint secrets, destination lookup, offline queue or way to dial anyone.
//
// The adapter must bound input before parsing. A full site-link row can be
// larger than a Forum application frame. No wire adapter is installed here.
const limits = Object.freeze({
  lifetimeMs: 300_000, waitMs: 20_000, maxWaiting: 4,
  maxRequests: 512, maxBytes: 4 * 1024 * 1024
});
const unavailable = () => Error('Volunteer connection unavailable.');

// As in meet-server.mjs, only canonical, unpadded base64url. Bound work
// before decoding and keep this module usable in a browser without Buffer.
function size(text, min, max = min) {
  if (typeof text !== 'string' || text.length < Math.ceil(min * 4 / 3) ||
      text.length > Math.ceil(max * 4 / 3) || text.length % 4 === 1 ||
      !/^[A-Za-z0-9_-]+$/.test(text)) return 0;
  const raw = text.replaceAll('-', '+').replaceAll('_', '/');
  const bytes = atob(raw);
  return btoa(bytes).replace(/=+$/, '') === raw ? bytes.length : 0;
}

function live(signal) {
  return signal instanceof AbortSignal && !signal.aborted;
}

export function openVolunteer({approved, links, ...options}) {
  if (approved !== true || !Array.isArray(links) || links.length !== 2)
    throw unavailable();
  for (const [key, n] of Object.entries(options)) {
    if (!Object.hasOwn(limits, key) || !Number.isSafeInteger(n) || n < 1 || n > limits[key])
      throw RangeError('Invalid volunteer limit.');
  }
  const cap = {...limits, ...options};
  const [a, b] = links;
  for (const link of [a, b]) {
    if (link?.authenticated !== true || link.private !== true || !live(link.signal) ||
        !size(link.local, 32) || !size(link.peer, 32) || link.local === link.peer)
      throw unavailable();
  }
  if (a.local !== b.local || a.peer === b.peer) throw unavailable();

  // Bind each direction to its authenticated channel, using the exact
  // ordering of createSiteLink. A copied handle or a claimed ID cannot match.
  const sides = new Map([[a, Number(a.peer > b.peer)], [b, Number(b.peer > a.peer)]]);
  const signals = [a.signal, b.signal];
  const waiting = new Map();
  let closed = false, requests = 0, bytes = 0;
  // Timer callbacks can be delayed by a suspended tab. Check on access too,
  // including wall time on platforms whose monotonic clock pauses in sleep.
  function deadline(ms) {
    const then = performance.now() + ms, wall = Date.now() + ms;
    return () => performance.now() >= then || Date.now() >= wall;
  }
  const expired = deadline(cap.lifetimeMs);
  const timer = setTimeout(close, cap.lifetimeMs);
  for (const signal of signals) signal.addEventListener('abort', close, {once:true});

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    for (const signal of signals) signal.removeEventListener('abort', close);
    sides.clear();
    for (const entry of waiting.values()) entry.cancel();
  }
  function refresh() {
    if (expired() || signals.some(s => s.aborted)) close();
    for (const entry of waiting.values()) {
      if (entry.expired()) entry.finish(null);
    }
  }
  async function exchange(link, row, signal) {
    refresh();
    if (closed || !sides.has(link) || !live(signal)) throw unavailable();
    // Count even invalid attempts by an approved link. Malformed requests
    // terminate this lease instead of buying unlimited unmetered parsing.
    if (requests >= cap.maxRequests) { close(); throw unavailable(); }
    requests++;
    let slot, side, data, cost;
    try {
      if (!row || Object.getPrototypeOf(row) !== Object.prototype ||
          Reflect.ownKeys(row).length !== 3) throw unavailable();
      const fields = Object.getOwnPropertyDescriptors(row);
      slot = fields.slot?.value;
      side = fields.side?.value;
      data = fields.data?.value;
      const length = size(data, 72, 65576);
      // 32-byte handshake or receipt, or a batch padded to 256 bytes,
      // plus the existing 40-byte site-link envelope.
      if (side !== sides.get(link) || !size(slot, 32) || !length ||
          (length !== 72 && (length - 40) % 256 !== 0)) throw unavailable();
      // All row characters are ASCII. Reserve the same allowance for the
      // return path even if an unmatched request expires without a reply.
      cost = 2 * JSON.stringify({slot, side, data}).length;
      if (bytes + cost > cap.maxBytes) throw unavailable();
    } catch {
      close();
      throw unavailable();
    }
    bytes += cost;
    refresh();
    if (closed || signal.aborted) throw unavailable();
    const other = waiting.get(slot);
    if (other) {
      if (other.side === side) throw unavailable();
      other.finish(data);
      return other.data;
    }
    if (waiting.size >= cap.maxWaiting) throw unavailable();
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        if (expired()) close();
        else finish(null); // same unmatched result as the site's HTTP 204
      }, cap.waitMs);
      function finish(value) {
        clearTimeout(timeout);
        signal.removeEventListener('abort', cancel);
        waiting.delete(slot);
        if (value === undefined) reject(unavailable());
        else resolve(value);
      }
      const cancel = () => finish();
      waiting.set(slot, {side, data, finish, cancel, expired:deadline(cap.waitMs)});
      signal.addEventListener('abort', cancel, {once:true});
    });
  }
  function info() {
    refresh();
    return {closed, waiting:waiting.size, requests, bytes};
  }
  return Object.freeze({exchange, close, info});
}
