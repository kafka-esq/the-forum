// Reproducible sorting experiment. Each of 1,500 independent pairs sees
// three open offers in opposite order, then one extra offer on each side.
// We model receipt of already approved offers, not live radio coverage.
import assert from 'node:assert/strict';
import nacl from 'tweetnacl';
import {helperLinks, offerLookup} from './helper-links.mjs';

function key(n) {
  const bytes = Buffer.alloc(32);
  bytes.writeUInt32BE(n);
  return bytes.toString('base64url');
}
const pairs = 1500;
let aligned = 0, overlap = 0, old = 0, packets = 0;
const first = [0,0,0];
const compared = [0,0,0];
let sameNumberDifferentHelper = 0;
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

    // One friend reads a number. The other filters the screen they already
    // have. Model a human checking the helper identity on both sides.
    const spoken = a.client.offers(key(2*i+1)), shown = b.client.offers(key(2*i));
    const live = new Set(shown);
    let found = false;
    for (const [j,offer] of spoken.entries()) {
      const query = offer.number.slice(0,3)+' '+offer.number.slice(3);
      const result = offerLookup(query,shown,live);
      const matches = shown.filter((_,index) => result.visible[index]);
      sameNumberDifferentHelper += matches.filter(o=>o.link.peer !== offer.link.peer).length;
      if (matches.some(o=>o.link.peer === offer.link.peer)) {
        compared[j]++;
        found = true;
        break;
      }
    }
    assert.ok(found);
    // The two private extras have no common helper. A short number alone
    // could accidentally match and must never serve as the identity check.
    const extra = shown.filter(o=>!common.includes(o.link.peer));
    const other = spoken.find(o=>!common.includes(o.link.peer));
    const result = offerLookup(other.number,extra,new Set(extra));
    assert.equal(extra.some((o,j)=>result.visible[j] && o.link.peer===other.link.peer),false);
  } finally {
    a.client.close();
    b.client.close();
  }
}
assert.equal(old,0);
assert.equal(aligned,pairs);
assert.equal(packets,0);
assert.equal(compared[0]+compared[1],pairs);
assert.equal(compared[2],0);
console.log('PASS local number and full helper comparison, one or two numbers read',
  compared.slice(0,2).join('/'), 'unrelated visible matches', sameNumberDifferentHelper,
  'and zero shared helpers for the disjoint lists.');
assert.ok(first.every(count=>count>0) && overlap>0 && overlap<pairs);
console.log('PASS 3,000 simulated callers, reversed arrivals, same first choice', aligned, 'of', pairs,
  'vs', old, 'in arrival order. Distribution by input position', first.join('/'));
console.log('PASS three shared offers plus one different offer each, same first choice', overlap, 'of', pairs,
  'and unchanged shared order in all pairs. No search or connection requests.');
