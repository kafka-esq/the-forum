// Run node research/match-client.mjs with Python 3 and the terminal dependencies.
// Offline cross-language trial. The private parent links are simulated.
// Only the endpoints know their secret keys and see application frames.
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {setImmediate as turn} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import nacl from 'tweetnacl';
import {helperLinks} from './helper-links.mjs';
import {createSiteLink} from '../src/site-link.mjs';

const named = process.argv[2] === '--named';
if (process.argv.length !== (named ? 3 : 2)) throw Error('Use node research/match-client.mjs [--named]');
const encode = bytes => Buffer.from(bytes).toString('base64url');
const id = () => encode(nacl.randomBytes(32));
const check = ok => { if (!ok) throw Error('Unexpected trial state'); };
const child = spawn('python3', ['-B','browser-tests/match-peer.py',...(named ? ['--named'] : [])], {
  cwd:fileURLToPath(new URL('../',import.meta.url)), stdio:['pipe','pipe','ignore']
});
const lines = createInterface({input:child.stdout, crlfDelay:Infinity});
const failed = Promise.withResolvers(), exited = Promise.withResolvers();
const fail = () => failed.reject(Error('Trial interrupted'));
const timer = setTimeout(fail, 20000);
const helper = helperLinks(), clients = [helperLinks(), null, helperLinks()];
const links = [], arms = [], searches = new Map(), fragments = new Set();
const contact = Promise.withResolvers(), stray = Promise.withResolvers();
const gotBoth = Promise.withResolvers(), acknowledged = Promise.withResolvers();
let pinned = false, stopping = false, trial = false, received = false, ready = false;
child.once('error', fail);
child.stdin.on('error', fail);
child.stdout.on('error', fail);
child.once('close', code => stopping && code === 0 ? exited.resolve() : fail());

function write(value) {
  check(!child.stdin.destroyed);
  child.stdin.write(JSON.stringify(value) + '\n');
}

function inspect(i, parent, frame) {
  check(typeof frame?.type === 'string' && frame.type.startsWith('HELP'));
  const text = JSON.stringify(frame);
  check(Buffer.byteLength(text) <= 49152 && !text.includes('x'.repeat(80)) &&
    !text.includes('y'.repeat(80)) && !text.includes('eHh4'.repeat(20)) && !text.includes('eXl5'.repeat(20)));
  if (frame.type === 'HELPSEEK') {
    check(!named && !parent && !searches.has(i) && Object.keys(frame).sort().join() === 'lease,slot,type');
    searches.set(i, frame.slot);
    if (i === 2) stray.resolve();
  }
  if (frame.type === 'HELP1') {
    check(i !== 2);
    if (!named) check(searches.get(0) && searches.get(0) === searches.get(1));
    if (!parent && frame.i === 1) fragments.add(i);
  }
  if (parent && i === 1 && frame.type === 'HELPSTOP') check(stopping);
}

lines.on('line', line => {
  try {
    check(line.length <= 49152);
    const value = JSON.parse(line);
    if (!pinned) {
      check(Object.keys(value).join() === 'contact' && Object.keys(value.contact).sort().join() === 'box,id');
      for (const field of Object.values(value.contact))
        check(typeof field === 'string' && /^[\w-]{43}$/.test(field) &&
          encode(Buffer.from(field, 'base64url')) === field);
      pinned = true;
      contact.resolve(value.contact);
    } else {
      inspect(1, false, value);
      check(helper.receive(arms[1], value));
    }
  } catch { fail(); }
});

async function run() {
  const local = id(), keys = clients.map(() => nacl.box.keyPair());
  const cards = keys.map(key => ({id:id(), box:encode(key.publicKey)}));
  cards[1] = await contact.promise;
  write({contact:cards[0]});
  for (const [i, client] of clients.entries()) {
    const common = {private:true, authenticated:true, matching:true, timed:true, signal:new AbortController().signal};
    const deliver = (parent, frame) => {
      try {
        inspect(i, parent, frame);
        if (!client) write(frame);
        else queueMicrotask(() => {
          try {
            check(parent ? client.receive(back, structuredClone(frame)) :
              helper.receive(out, structuredClone(frame)));
          } catch { fail(); }
        });
        return true;
      } catch { fail(); return false; }
    };
    const out = {...common, local, peer:cards[i].id, send:f => deliver(true, f)};
    const back = {...common, local:cards[i].id, peer:local, send:f => deliver(false, f)};
    arms.push(out);
    helper.attach(out);
    client?.attach(back);
  }
  const offer = named ? helper.offer(arms.slice(0,2), 'carry') : helper.available(arms);
  await turn();
  function endpoint(i, target, onFrame) {
    const path = clients[i].use(clients[i].offers()[0]);
    const link = createSiteLink({me:cards[i], peer:cards[target], secret:keys[i].secretKey,
      nacl, origin:path.origin, signal:path.signal, now:() => path.period * 300000,
      async exchange(row, signal) {
        // Wait for the JS RECEIVED batch to reach its matching reader
        // before withdrawing. Queueing alone is not a delivery guarantee.
        const final = i === 0 && trial && row.data.length > 96;
        const value = await path.exchange(row, signal);
        if (final && value) acknowledged.resolve();
        return value;
      },
      onStatus(status) {
        if (i !== 0) return;
        if (status === 'connected')
          check(link.send({type:'READY', binding:link.info().binding}));
        else if (!stopping) fail();
      }, onFrame});
    links.push(link);
    return link;
  }
  let other;
  if (named) {
    check(!clients[2].offers().length);
  } else {
    other = endpoint(2, 0, fail).start().then(fail, () => true);
    await stray.promise;
    check(offer.pair === null);
  }
  const js = endpoint(0, 1, frame => {
    const fields = Object.keys(frame).sort().join();
    if (!ready) {
      check(fields === 'binding,type' && frame.type === 'READY' && frame.binding === js.info().binding);
      ready = true;
      check(js.send({type:'TRIAL', from:'js', payload:'x'.repeat(39000)}));
    } else if (frame.type === 'TRIAL') {
      check(!trial && fields === 'from,payload,type' && frame.from === 'python' && frame.payload === 'y'.repeat(39000));
      trial = true;
      check(js.send({type:'RECEIVED'}));
    } else {
      check(!received && fields === 'type' && frame.type === 'RECEIVED');
      received = true;
    }
    if (trial && received) gotBoth.resolve();
  });
  await js.start();
  await Promise.all([other, gotBoth.promise, acknowledged.promise]);
  await turn();
  const pair = named ? offer.links : offer.pair;
  check(pair?.length === 2 && pair.includes(arms[0]) && pair.includes(arms[1]) && fragments.size === 2);
  if (named) check(searches.size === 0);
  else check(searches.get(2) !== searches.get(0));
  stopping = true;
  offer.stop();
  check(helper.hosting() === null);
  await exited.promise;
}

try {
  await Promise.race([run(), failed.promise]);
  console.log('PASS JavaScript and Python', named ? 'used a named pair' : 'matched and excluded a third search',
    'with identical bindings, two 39,000-byte payloads and a verified stop');
} catch {
  process.exitCode = 1;
  console.error('Cross-language helper trial failed. Frames and key material omitted.');
} finally {
  clearTimeout(timer);
  if (child.exitCode === null) child.kill('SIGKILL');
  lines.close();
  for (const link of links) link.close();
  for (const client of clients) client?.close();
  helper.close();
}
