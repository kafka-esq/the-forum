// Reproducible sorting experiment. Each of 1,500 independent pairs sees
// three open offers in opposite order, then one extra offer on each side.
// We model receipt of already approved offers, not live radio coverage.
import assert from 'node:assert/strict';
import nacl from 'tweetnacl';
import {helperLinks} from './helper-links.mjs';

function key(n) {
  const bytes = Buffer.alloc(32);
  bytes.writeUInt32BE(n);
  return bytes.toString('base64url');
}
const pairs = 1500;
let aligned = 0, overlap = 0, old = 0, packets = 0;
const first = [0,0,0];
for (let i=0; i<pairs; i++) {
  const period = Math.floor(Date.now()/300000);
  function caller(n) {
    const local = key(2*i+n), client = helperLinks({digest:nacl.hash});
    function add(k) {
      const peer = key(10000+5*i+k);
      const parent = {local, peer, private:true, authenticated:true, matching:true,
        signal:new AbortController().signal, send:frame => { if (frame.type!=='HELPSTOP') packets++; return true; }};
      client.attach(parent);
      client.receive(parent,{type:'HELPWINDOW',mode:'carry',sequence:n+1,period,
        lease:(1+5*i+k).toString(16).padStart(32,'0')});
    }
    return {client, add, order:()=>client.offers(key(2*i+1-n)).map(o=>o.link.peer)};
  }
  const a = caller(0), b = caller(1);
  try {
    [0,1,2].forEach(a.add);
    [2,1,0].forEach(b.add);
    const prior = a.client.offers().map(o=>o.link.peer);
    assert.equal(prior.length,3);
    if (prior[0]===b.client.offers()[0].link.peer) old++;
    const common = a.order();
    assert.deepEqual(common,b.order());
    first[prior.indexOf(common[0])]++;
    aligned++;
    a.add(3);
    b.add(4);
    const left = a.order(), right = b.order();
    for (const list of [left,right]) {
      assert.equal(list.length,4);
      assert.deepEqual(list.filter(id=>common.includes(id)),common);
    }
    if (left[0] === right[0]) overlap++;
  } finally {
    a.client.close();
    b.client.close();
  }
}
assert.equal(old,0);
assert.equal(aligned,pairs);
assert.equal(packets,0);
assert.ok(first.every(count=>count>0) && overlap>0 && overlap<pairs);
console.log('PASS 3,000 simulated callers, reversed arrivals, same first choice', aligned, 'of', pairs,
  'vs', old, 'in arrival order. Distribution by input position', first.join('/'));
console.log('PASS three shared offers plus one different offer each, same first choice', overlap, 'of', pairs,
  'and unchanged shared order in all pairs. No search or connection requests.');
