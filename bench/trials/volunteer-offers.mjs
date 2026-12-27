// Run against a trusted checkout of the volunteer trial after npm ci.
// 1,500 pairs compare offers without contacting anybody. An offer is a
// particular live object, even if the same volunteer comes straight back.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

if (process.argv.length !== 3) throw Error('Give the path to the volunteer trial checkout.');
const root = resolve(process.argv[2]);
const nacl = createRequire(resolve(root, 'package.json'))('tweetnacl');
const {helperLinks, offerLookup} = await import(pathToFileURL(resolve(root, 'research/helper-links.mjs')));
const id = n => Buffer.from(String(n).padStart(32,'0')).toString('base64url');
const cases = ['withdrawn','replaced','disconnected','unchanged'];
const population = new Set();
let requests = 0, stale = 0, fresh = 0, withdrawals = 0;

function exercise(pair, side) {
  const client = helperLinks({digest:nacl.hash});
  const base = 100000 + pair*12;
  const kind = cases[pair % cases.length];
  const local = id(2*pair+side), target = id(2*pair+1-side);
  const options = side ? [6,5,4,3,2,0] : [0,1];
  const send = frame => {
    if (frame.type === 'HELPSTOP') withdrawals++;
    else requests++;
    return true;
  };
  function invite(k, sequence) {
    const controller = new AbortController();
    const link = Object.freeze({local, peer:id(base+k), authenticated:true, private:true,
      matching:true, signal:controller.signal, send});
    client.attach(link);
    const lease = (base+k+(sequence-1)*500000).toString(16).padStart(32,'0');
    client.receive(link, {type:'HELPWINDOW', mode:'carry', sequence, lease,
      period:Math.floor(Date.now()/300000)});
    return {link, controller, lease};
  }
  try {
    population.add(local);
    // Each person's other choices are different. Only item 0 is shared.
    const {link, controller, lease} = options.map(k => invite(k,1))[options.indexOf(0)];
    const shown = client.offers(target);
    assert.equal(shown.length, options.length);
    const common = shown.find(row => row.link === link);
    assert.ok(common);
    if (kind === 'disconnected' || kind === 'replaced') {
      controller.abort();
      if (kind === 'replaced') invite(0,2);
    } else if (kind === 'withdrawn') {
      client.receive(link, {type:'HELPSTOP', lease});
    }
    const latest = client.offers(target);
    const result = offerLookup(common.number, shown, new Set(latest));
    if (kind === 'unchanged') {
      assert.equal(result.state, 'one');
      assert.ok(latest.includes(common));
    } else {
      assert.ok(!latest.includes(common));
      assert.throws(() => client.use(common,target));
      stale++;
      assert.equal(result.state, 'ended');
      if (kind === 'replaced') {
        const replacement = latest.find(row => row.link.peer === link.peer);
        assert.ok(replacement && replacement !== common);
        fresh++;
      }
    }
    assert.throws(() => client.use({...common},target));
  } finally {
    client.close();
  }
}

for (let i=0; i<1500; i++) {
  exercise(i,0);
  exercise(i,1);
}
assert.deepEqual([population.size,stale,fresh,requests], [3000,2250,750,0]);
console.log('PASS', population.size, 'callers,', stale, 'stale choices refused,', fresh, 'fresh offers');
console.log('PASS', requests, 'requests,', withdrawals, 'withdrawals on cleanup');
