// Trial only. Two separate one-use private channels with no author identity,
// contact book, post receiver or arbitrary destination in the invitation.
// The volunteer and each guest compare their binding independently. The
// friends still authenticate their ordinary inner session before sharing.
import {relayEncode, relayDecode} from '../src/core.mjs';
import {createSiteLink} from '../src/site-link.mjs';
import {helperLinks} from './helper-links.mjs';

const invalid = () => Error('This guest invitation is unavailable. Ask for a new one.');
const check = ok => { if (!ok) throw invalid(); };
const LIMIT = 300000;
function parse(code, prefix, count) {
  check(typeof code === 'string' && code.length < 256);
  const [tag, ...fields] = code.split('.');
  check(tag === prefix && fields.length === count);
  return fields;
}
function publicKey(value) {
  relayDecode(value, 32);
  return value;
}
export function guestCode(binding) {
  return Array.from(relayDecode(binding, 32).subarray(0,10),
    x => x.toString(16).padStart(2,'0')).join('').toUpperCase().match(/.{4}/g).join(' ');
}

// The two arms use separate, fresh keys. The random room is a public
// per-offer label shared by the two tickets, never a personal identifier.
function session({nacl, room, expires, host, onClose, onCompare, onActive}) {
  const count = host ? 2 : 1;
  const links = helperLinks({digest:nacl.hash, onChange:changed});
  const life = new AbortController();
  let closing = false, ready = false, using = false, approved = false;
  let wall, mono, timer, offer, path;
  const arms = Array.from({length:count}, () => {
    const keys = nacl.box.keyPair();
    return {box:relayEncode(keys.publicKey), secret:keys.secretKey, controller:new AbortController()};
  });
  function deadline(ms) {
    clearTimeout(timer);
    wall = Date.now() + ms;
    mono = performance.now() + ms;
    timer = setTimeout(stop, ms);
  }
  deadline(Math.min(LIMIT, expires - Date.now()));
  function live() {
    if (!closing && (Date.now() >= wall || performance.now() >= mono)) stop();
    return !closing;
  }
  function stop() {
    if (closing) return;
    closing = true;
    clearTimeout(timer);
    for (const a of arms) {
      a.secret.fill(0);
      // Drop queued traffic. Only a mutually approved channel can send END.
      if (a.allowed && approved) a.transport.end();
      else a.controller.abort();
    }
    life.abort();
    links.close();
    onClose?.();
  }
  function changed() {
    if (!live() || !ready || using) return;
    if (host) {
      if (!links.hosting()) stop();
    } else {
      const [view] = links.offers();
      if (offer && view !== offer) return stop();
      if (view && !offer) {
        offer = view;
        onActive(view.number);
      }
    }
  }
  function activate() {
    if (!approved || ready || !arms.every(a => a.allowed)) return;
    for (const a of arms) {
      const caller = host ? a.peer : a.box;
      a.link = Object.freeze({private:true, authenticated:true, timed:true,
        local:host ? room : caller, peer:host ? caller : room,
        signal:life.signal, send(frame) {
          if (!live()) return false;
          if (host && frame.type === 'HELPOFFER') a.lease = frame.lease;
          return a.transport.send(frame);
        }});
      links.attach(a.link);
    }
    ready = true;
    deadline(LIMIT);
    if (host) {
      const view = links.offer(arms.map(a => a.link), 'carry');
      if (live()) onActive(view.number);
    }
  }
  function approve(bindings) {
    try {
      check(live() && !approved && Array.isArray(bindings) && bindings.length === count &&
        arms.every((a,i) => a.binding && a.binding === bindings[i]));
      approved = true;
      for (const a of arms) {
        const frame = {type:'GUEST1', binding:a.binding, room, end:1, role:host ? 'helper' : 'guest'};
        // Each guest's outer slot direction is unrelated to the two friends'
        // signing IDs. Preserve openVolunteer's exact per-link side checks.
        if (host) frame.side = Number(a.peer > arms.find(b => b !== a).peer);
        check(a.transport.send(frame));
      }
      activate();
    } catch { stop(); throw invalid(); }
  }
  function incoming(a, frame) {
    check(live() && a.binding && ++a.frames <= 2400);
    if (frame.type === 'GUEST1') {
      check(!a.allowed && frame.binding === a.binding && frame.room === room && frame.end === 1 &&
        frame.role === (host ? 'guest' : 'helper') && Object.keys(frame).length === (host ? 5 : 6));
      if (!host) {
        check(frame.side === 0 || frame.side === 1);
        a.side = frame.side;
      }
      a.allowed = true;
      activate();
      return;
    }
    if (frame.type === 'END') {
      check(a.allowed && frame.binding === a.binding && frame.room === room && Object.keys(frame).length === 3);
      return stop();
    }
    check(ready);
    if (!host && frame.type === 'HELPOFFER') {
      a.lease = frame.lease;
      check(!offer && frame.mode === 'carry' && frame.sequence === 1 && Number.isSafeInteger(frame.period));
    } else {
      check((frame.type === 'HELPSTOP' || frame.type === 'HELP1' || (host && frame.type === 'HELPCANCEL')) &&
        a.lease && frame.lease === a.lease && (host || offer));
    }
    check(links.receive(a.link, frame));
    if (frame.type === 'HELPOFFER') check(offer);
  }
  async function connect(index, peer, {origin, exchange}) {
    try {
      const a = arms[index];
      check(live() && Number.isInteger(index) && a && !a.transport && peer !== room &&
        arms.every(b => b.box !== peer && b.peer !== peer));
      a.peer = publicKey(peer);
      a.frames = 0;
      const card = box => ({id:box, box});
      // The offer fixes one hello window across clock boundaries. All
      // authorization deadlines still use both real clocks. Independently
      // bound outer traffic including padding, receipts and empty batches.
      let rows = 0, bytes = 0;
      const charge = data => {
        bytes += data?.length ?? 0;
        check(bytes <= (ready ? 6*1024*1024 : 192*1024));
      };
      a.transport = createSiteLink({me:card(a.box), peer:card(peer), room,
        secret:a.secret, nacl, origin, signal:a.controller.signal, now:() => expires - LIMIT,
        async exchange(row, signal) {
          if (!closing) check(live());
          check(++rows <= (ready ? 4096 : 128));
          charge(row.data);
          const data = await exchange(row, signal);
          charge(data);
          return data;
        },
        onStatus(status) {
          if (status === 'connected') {
            if (!live()) return;
            a.binding = a.transport.info().binding;
            a.secret.fill(0);
            onCompare(index, a.binding);
          } else if (status === 'failed' || status === 'closed') stop();
        },
        onFrame:frame => incoming(a, frame)
      });
      await a.transport.start();
      check(live());
    } catch { stop(); throw invalid(); }
  }
  function use(number) {
    check(live() && !host && ready && offer && offer.number === number && !using);
    using = true;
    try {
      path = links.use(offer);
      path.signal.addEventListener('abort', stop, {once:true});
      const side = arms[0].side;
      return Object.freeze({origin:path.origin, period:path.period, signal:path.signal, stop,
        exchange(row, signal) {
          check(live());
          return path.exchange({...row, side}, signal);
        }});
    } catch { stop(); throw invalid(); }
  }
  return {arms, connect, approve, use, stop, refresh() { if (live()) links.refresh(); }};
}

export function guestHost({nacl, onCompare, onActive, onClose}) {
  const room = relayEncode(nacl.randomBytes(32)), expires = Date.now() + LIMIT;
  const s = session({nacl, room, expires, host:true, onCompare, onActive, onClose});
  return Object.freeze({tickets:Object.freeze(s.arms.map(a => ['FG1', expires, room, a.box].join('.'))),
    async connect(index, reply, site) {
      try {
        const [to, peer] = parse(reply, 'FGR1', 2);
        check(s.arms[index]?.box === to);
        await s.connect(index, peer, site);
      } catch { s.stop(); throw invalid(); }
    },
    approve:s.approve, stop:s.stop, refresh:s.refresh});
}
// The invitation picker can check a ticket locally without starting a
// session. Check again at preparation since the person may have waited.
export function readGuestTicket(ticket) {
  const [until, room, peer] = parse(ticket, 'FG1', 3), expires = Number(until);
  check(/^[0-9]{13}$/.test(until) && expires > Date.now() && expires <= Date.now() + LIMIT + 60000 &&
    publicKey(room) !== publicKey(peer));
  return {room, peer, expires};
}
export function guestCaller({nacl, ticket, onCompare, onActive, onClose}) {
  const {room, peer, expires} = readGuestTicket(ticket);
  const s = session({nacl, room, expires, host:false, onCompare:(_,b) => onCompare(b), onActive, onClose});
  return Object.freeze({reply:['FGR1', peer, s.arms[0].box].join('.'),
    start:site => s.connect(0, peer, site), approve:b => s.approve([b]),
    use:s.use, stop:s.stop, refresh:s.refresh});
}
