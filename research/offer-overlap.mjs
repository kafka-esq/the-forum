// Model two friends comparing numbers over a call they already have.
// Disposable cards and local offer views only. No actual contacts or sockets.
import assert from 'node:assert/strict';
import nacl from 'tweetnacl';
import {helperLinks,offerLookup} from './helper-links.mjs';

const pairs=1500;
const key=n=>Buffer.from(String(n).padStart(32,'0')).toString('base64url');
let outbound=0;

function screen(i,side,helpers) {
  const client=helperLinks({digest:nacl.hash}),local=key(2*i+side),peer=key(2*i+1-side);
  for(const k of helpers) {
    const ticket=100000+10*i+k;
    const link={local,peer:key(ticket),authenticated:true,private:true,matching:true,
      signal:new AbortController().signal,send(frame){
        if(frame.type!=='HELPSTOP')outbound++;
        return true;
      }};
    client.attach(link);
    client.receive(link,{type:'HELPWINDOW',mode:'carry',sequence:1,
      lease:ticket.toString(16).padStart(32,'0'),period:Math.floor(Date.now()/300000)});
  }
  const rows=client.offers(peer);
  assert.equal(rows.length,helpers.length);
  return {rows,active:new Set(rows),close:client.close};
}

// A number is only a local filter. Model a correct check of the helper's
// identity and offer mode. Never call use(), even after a successful check.
function attempts(reader,listener) {
  let count=0;
  for(const offer of reader.rows) {
    if(!reader.active.has(offer))continue;
    count++;
    const found=offerLookup(offer.number,listener.rows,listener.active);
    if(listener.rows.some((row,j)=>found.visible[j] && listener.active.has(row) &&
      row.link.peer===offer.link.peer && row.mode===offer.mode && !!row.matching===!!offer.matching))
      return count;
  }
  return 0;
}

function run(left,right,shared) {
  const tallies=[Array(left+1).fill(0),Array(right+1).fill(0)];
  const ids=Array.from({length:left+right-shared},(_,i)=>i);
  for(let i=0;i<pairs;i++) {
    // Left and right see the common helpers in opposite arrival order.
    const a=screen(i,0,ids.slice(0,left)),b=screen(i,1,ids.slice(left-shared).reverse());
    try {
      for(const [side,n] of [attempts(a,b),attempts(b,a)].entries()) {
        assert.equal(n!==0,shared>0);
        tallies[side][n]++;
      }
      // The shared helper leaves after the screens open. The listener
      // already knows it withdrew, even if the reader still sees it.
      if(shared===1) {
        const common=b.rows.find(y=>a.rows.some(x=>x.link.peer===y.link.peer));
        assert.ok(b.active.delete(common));
        assert.equal(attempts(a,b),0);
      }
    } finally {a.close();b.close();}
  }
  for(const counts of tallies)assert.equal(counts.reduce((n,k)=>n+k),pairs);
  console.log(JSON.stringify({left,right,shared,byAttempts:tallies}));
  return tallies;
}

const complete=run(2,6,2);
assert.equal(complete[0][1],pairs);
const partial=run(2,6,1);
assert.ok(partial[0][1]>partial[1][1]);
assert.equal(partial[0][1]+partial[0][2],pairs);
run(4,4,1);
run(2,6,0);
assert.equal(outbound,0);
console.log('PASS four scenarios of 1,500 pairs each, no requests, no stale match after withdrawal');
