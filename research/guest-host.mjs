// Run node research/guest-host.mjs ORIGIN_A ORIGIN_B with Node 24.
// Only the operator supplies addresses. Neither tickets nor replies are URLs.
import {isIP} from 'node:net';
import nacl from 'tweetnacl';
import {guestCode, guestHost} from './guest-link.mjs';

const invalid = () => Error('Use a trusted HTTPS site address without a path, query or sign-in.');
export function relayOrigin(value) {
  if (typeof value !== 'string' || value.length > 300 || !URL.canParse(value)) throw invalid();
  const {origin, hostname, protocol, port} = new URL(value);
  if (value !== origin || port === '0') throw invalid();
  if (protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname)) return origin;
  if (protocol !== 'https:') throw invalid();
  if (!isIP(hostname.replace(/^\[|\]$/g, '')) && (hostname.length > 253 ||
      !hostname.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))))
    throw invalid();
  return origin;
}

const packet = value => typeof value === 'string' && value.length >= 96 && value.length <= 87435 &&
  Buffer.from(value, 'base64url').toString('base64url') === value;
const unavailable = () => Error('The site could not pass the message.');

export function relayExchange(value) {
  const origin = relayOrigin(value);
  return async (row, signal) => {
    const {slot, side, data} = row;
    if (typeof slot !== 'string' || slot.length !== 43 || Buffer.from(slot, 'base64url').toString('base64url') !== slot ||
        (side !== 0 && side !== 1) || !packet(data) || Object.keys(row).length !== 3) throw unavailable();
    const response = await fetch(origin + '/relay', {
      method:'POST', redirect:'error', credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer',
      headers:{Origin:origin, 'Content-Type':'application/json', 'Accept-Encoding':'identity'},
      body:JSON.stringify({slot, side, data}), signal:AbortSignal.any([signal, AbortSignal.timeout(26000)])
    });
    if (response.status === 204) return null;
    const reader = response.body?.getReader();
    if (!reader) throw unavailable();
    try {
      const headers = response.headers;
      if (response.status !== 200 || headers.has('content-encoding') ||
          headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json' ||
          Number(headers.get('content-length')) > 90000) throw unavailable();
      const bytes = Buffer.alloc(90000);
      let n = 0;
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        if (n + part.value.length > bytes.length) throw unavailable();
        bytes.set(part.value, n);
        n += part.value.length;
      }
      const match = /^[\r\n\t ]*\{[\r\n\t ]*"data"[\r\n\t ]*:[\r\n\t ]*"([\w-]+)"[\r\n\t ]*\}[\r\n\t ]*$/.exec(bytes.toString('latin1', 0, n));
      if (!packet(match?.[1])) throw unavailable();
      return match[1];
    } finally {
      await reader.cancel().catch(() => {});
    }
  };
}

function main(args) {
  if (args.length !== 2) throw invalid();
  const origins = args.map(relayOrigin);
  const bindings = [null, null], started = [false, false];
  let host, closed = false, approved = false, active = false;
  function finish(code, message) {
    if (closed) return;
    closed = true;
    process.exitCode = code;
    process.stdin.destroy();
    setTimeout(() => process.exit(process.exitCode), 1100);
    host?.stop();
    console.error(message);
  }
  const fail = () => finish(1, 'Could not continue. Check the two replies and sites, then start again.');
  const stop = () => finish(0, 'Stopped helping.');
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  process.stdin.once('error', fail);
  process.stdin.once('end', stop);
  process.stdout.once('error', fail);
  host = guestHost({nacl,
    onClose:() => finish(active ? 0 : 1, 'The temporary connection ended.'),
    onCompare(index, binding) {
      if (closed) return;
      bindings[index] = binding;
      console.log('Compare', index + 1, guestCode(binding));
      if (bindings.every(Boolean))
        console.error('Check each code privately with that person. If both match, type carry. Otherwise type stop.');
    },
    onActive(number) {
      if (closed) return;
      active = true;
      console.log('Carrying', number);
      console.error('Ask both people to compare their own new connection code before sharing messages.');
    }
  });
  console.error('Help one pair. Allow five minutes for setup, then up to five minutes and 4 MiB plus overhead.');
  console.error('Both sites see your address, timing and traffic volume.');
  console.error('Send each invitation privately to the right person. Keep this window open. Type stop at any time.');
  for (const i of [0, 1]) {
    console.error('Person', i + 1, 'uses', origins[i]);
    console.log('Invite', i + 1, host.tickets[i]);
  }
  console.error('Enter each reply on its own line, starting with 1 or 2 and a space. Either order works.');

  function command(text) {
    if (text === 'stop') return stop();
    if (text === 'carry' && !approved && bindings.every(Boolean)) {
      approved = true;
      host.approve([...bindings]);
      return;
    }
    const reply = /^([12]) ([!-~]{1,4096})$/.exec(text);
    if (!reply) return fail();
    const index = Number(reply[1]) - 1;
    if (started[index]) return fail();
    started[index] = true;
    const origin = origins[index];
    host.connect(index, reply[2], {origin, exchange:relayExchange(origin)}).catch(fail);
  }
  let line = '';
  process.stdin.on('data', chunk => {
    try {
      for (const byte of chunk) {
        if (closed) return;
        if (byte === 10) {
          command(line.replace(/\r$/, ''));
          line = '';
        } else {
          if (byte > 127 || line.length >= 4099) return fail();
          line += String.fromCharCode(byte);
        }
      }
    } catch { fail(); }
  });
}

if (import.meta.main) {
  try { main(process.argv.slice(2)); }
  catch {
    console.error('Run node research/guest-host.mjs ORIGIN_A ORIGIN_B');
    console.error('Use two trusted HTTPS site addresses without paths or trailing slashes. HTTP works only on this computer.');
    process.exitCode = 1;
  }
}
