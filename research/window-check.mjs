// Two helpers with distinct, locally selected contact lists. Exercise the
// real adapters over ordered queues. These rows stand in for opaque traffic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {setImmediate as turn} from 'node:timers/promises';
import {pairedHelper, pairedCaller} from './paired-helpers.mjs';

function id(n,size=32) {
  const bytes=Buffer.alloc(size);
  bytes.writeUInt32BE(n);
  return bytes.toString('base64url');
}
const data=(slot,side)=>id(slot*2+side,72);
function seek(path,slot,side) {
  const row={slot:id(slot),side,data:data(slot,side)};
  return path.exchange(row,new AbortController().signal).catch(()=>false);
}
function pool(t,count=2,base=1,siteContacts=[]) {
  const max=2+count*2, peers=[], edges=Array.from({length:max},()=>[]), signals=[];
  const wire=[], blocked=new Set(), delayed=[];
  function connect(x,y) {
    const drop=new AbortController();
    signals.push(drop);
    function handle(i,j) {
      const site=siteContacts.includes(Math.max(i,j));
      return Object.freeze({local:id(base+i),peer:id(base+j),direct:!site,site,private:true,
        authenticated:true,signal:drop.signal,send(frame) {
          const copy=structuredClone(frame);
          assert.ok(JSON.stringify(copy).length<=49152);
          wire.push({i,j,frame:copy});
          const deliver=()=>queueMicrotask(()=>{
            if (!drop.signal.aborted) peers[j].receive(edges[j][i],copy);
          });
          if (blocked.has(frame.type)) delayed.push(deliver);
          else deliver();
          return true;
        }});
    }
    edges[x][y]=handle(x,y);
    edges[y][x]=handle(y,x);
  }
  connect(0,1);
  const host=i=>i<2+count?0:1;
  for (let i=2;i<max;i++) connect(i,host(i));
  const options=(i,role)=>({role,bridge:edges[i][1-i],contacts:edges[i].slice(2).filter(Boolean)});
  const m=peers[0]=pairedHelper(options(0,'match'));
  const p=peers[1]=pairedHelper(options(1,'pass'));
  for (let i=2;i<max;i++) peers[i]=pairedCaller(edges[i][host(i)]);
  const close=()=>peers.forEach(peer=>peer.stop());
  t?.after(close);
  async function open() {
    m.offer();
    await turn();
    assert.equal(wire.length,1);
    assert.equal(wire[0].frame.type,'TWOFIND');
    assert.ok(Object.isFrozen(p.review().contacts));
    assert.equal(p.review().contacts.length,count);
    p.approve(p.review());
    await turn();
    assert.ok(peers.slice(2).every(peer=>peer.review().matching));
    assert.equal(wire.length,3+2*count);
  }
  function choose(i) {
    const path=peers[i].accept(peers[i].review());
    assert.match(path.origin,/^https:\/\/two-match-[a-f0-9]{32}\.invalid$/);
    return path;
  }
  const frames=type=>wire.filter(r=>r.frame.type===type);
  function release() {
    blocked.clear();
    for (const resume of delayed.splice(0)) resume();
  }
  async function drained() {
    await turn();
    for (const h of [m,p]) {
      assert.equal(h.info().phase,'closed');
      assert.equal(h.info().waiting,0);
    }
    for (const d of signals) assert.equal(getEventListeners(d.signal,'abort').length,0);
  }
  return {m,p,peers,edges,wire,signals,blocked,open,choose,frames,release,drained,close};
}

test('one caller on each side, no request while reviewing and no identity or payload in search',async t=>{
  const f=pool(t);
  await f.open();
  const [left,wrong,right]=[3,4,5].map(f.choose);
  assert.equal(left.origin,right.origin);
  assert.equal(f.frames('TWOSEEK').length,0);
  const extra=seek(wrong,9,1);
  const first=seek(left,7,0);
  await turn();
  assert.equal(f.frames('TWOSEEK').length,3);
  assert.equal(f.frames('TWO1').length,0);
  assert.equal(f.frames('TWOMATCH').length,0);
  const results=await Promise.all([extra,first,seek(right,7,1)]);
  assert.deepEqual(results,[false,data(7,1),data(7,0)]);
  const types=f.wire.map(w=>w.frame.type);
  assert.ok(types.indexOf('TWOPICK')<types.indexOf('TWOPICKED'));
  assert.ok(types.indexOf('TWOPICKED')<types.indexOf('TWOCOMMIT'));
  assert.ok(types.indexOf('TWOCOMMIT')<types.indexOf('TWO1'));
  assert.deepEqual(f.frames('TWOMATCH').map(r=>r.j).sort(),[3,5]);
  for (const {frame} of f.wire) if (frame.type!=='TWO1') {
    assert.ok(Object.keys(frame).every(k=>['type','lease','period','slot'].includes(k)));
    if (frame.type==='TWOSEEK') assert.deepEqual(Object.keys(frame).sort(),['lease','slot','type']);
  }
  assert.ok(wrong.signal.aborted && !f.peers[2].review());
  assert.ok(!f.frames('TWO1').some(r=>[2,4].includes(r.i)||[2,4].includes(r.j)));
  // A former candidate cannot close the selected connection.
  f.m.receive(f.edges[0][2],{type:'TWOSTOP',lease:f.wire[0].frame.lease});
  f.m.interrupt(f.edges[0][2]);
  f.p.interrupt(f.edges[1][4]);
  assert.deepEqual(await Promise.all([seek(left,8,0),seek(right,8,1)]),[data(8,1),data(8,0)]);
  f.p.interrupt(f.edges[1][0]);
  f.m.interrupt(f.edges[0][1]);
  await f.drained();
});

test('interrupted candidates receive withdrawals, while unused and retired legs stay separate',async t=>{
  const f=pool(t);
  await f.open();
  f.m.interrupt(f.edges[0][2]);
  f.p.interrupt(f.edges[1][4]);
  await turn();
  assert.equal(f.peers[2].review(),undefined);
  assert.equal(f.peers[4].review(),undefined);
  const a=f.choose(3),b=f.choose(5);
  assert.deepEqual(await Promise.all([seek(a,7,0),seek(b,7,1)]),[data(7,1),data(7,0)]);
  f.m.interrupt(f.edges[0][1]);
  await f.drained();
});

test('a duplicate on one side cannot match, and a withdrawal consumes only that choice',async t=>{
  const f=pool(t,3);
  await f.open();
  const [a,b,c,d,e,g]=[2,3,4,5,6,7].map(f.choose);
  const held=seek(a,9,0);
  assert.equal(await seek(b,9,1),false);
  const other=seek(d,10,1);
  await turn();
  d.stop();
  assert.equal(await other,false);
  await turn();
  assert.equal(f.frames('TWODROP').length,1);
  assert.equal(await seek(e,10,1),false);
  assert.equal(f.frames('TWOPICK').length,0);
  assert.equal(f.frames('TWO1').length,0);
  assert.deepEqual(await Promise.all([held,seek(c,11,0),seek(g,11,1)]),[false,data(11,1),data(11,0)]);
  f.m.stop();
  await f.drained();
});

test('two simultaneous reciprocal pairs can claim only one path',async t=>{
  const f=pool(t);
  await f.open();
  const [a,b,c,d]=[2,3,4,5].map(f.choose);
  const results=await Promise.all([seek(a,11,0),seek(b,12,0),seek(d,12,1),seek(c,11,1)]);
  assert.deepEqual(results,[false,data(12,1),data(12,0),false]);
  for (const type of ['TWOPICK','TWOPICKED','TWOCOMMIT']) assert.equal(f.frames(type).length,1);
  assert.equal(f.frames('TWOMATCH').length,2);
  assert.ok(a.signal.aborted && c.signal.aborted);
  f.m.stop();
  await f.drained();
});

test('loss during reservation aborts the path and delayed confirmation cannot revive it',async t=>{
  for (const control of ['TWOPICK','TWOPICKED']) {
    const f=pool(t);
    await f.open();
    f.blocked.add(control);
    const pending=[seek(f.choose(2),7,0),seek(f.choose(4),7,1)];
    await turn();
    assert.equal(f.frames(control).length,1);
    assert.equal(f.frames('TWO1').length,0);
    f.peers[4].stop();
    await turn();
    f.release();
    await f.drained();
    assert.deepEqual(await Promise.all(pending),[false,false]);
    assert.equal(f.frames('TWOMATCH').length,0);
    assert.equal(f.frames('TWO1').length,0);
  }
});

test('a stalled reservation expires even when timer callbacks have not run',async t=>{
  const clock=t.mock.method(Date,'now',()=>599999);
  const f=pool(t);
  await f.open();
  f.blocked.add('TWOPICKED');
  const pending=[seek(f.choose(3),7,0),seek(f.choose(5),7,1)];
  await turn();
  assert.equal(f.frames('TWOPICKED').length,1);
  clock.mock.mockImplementation(()=>619999);
  f.release();
  await f.drained();
  assert.deepEqual(await Promise.all(pending),[false,false]);
  assert.equal(f.frames('TWO1').length,0);
});

test('a delayed withdrawal does not reserve an expired remote slot or displace a live pair',async t=>{
  const clock=t.mock.method(Date,'now',()=>600000);
  const f=pool(t);
  await f.open();
  f.blocked.add('TWODROP');
  const expired=seek(f.choose(4),7,1);
  await turn();
  clock.mock.mockImplementation(()=>620000);
  assert.equal(f.p.info().phase,'search');
  assert.equal(await expired,false);
  assert.equal(f.frames('TWODROP').length,1);
  const stale=seek(f.choose(2),7,0);
  await turn();
  assert.equal(f.frames('TWOPICK').length,0);
  f.release();
  await turn();
  assert.deepEqual(await Promise.all([stale,seek(f.choose(3),8,0),seek(f.choose(5),8,1)]),
    [false,data(8,1),data(8,0)]);
  f.m.stop();
  await f.drained();
});

test('a confirmation cannot extend the earlier remote deadline even if the local request is fresh',async t=>{
  const clock=t.mock.method(Date,'now',()=>600000);
  const f=pool(t);
  await f.open();
  const first=seek(f.choose(4),7,1);
  await turn();
  f.blocked.add('TWOPICKED');
  clock.mock.mockImplementation(()=>619000);
  const last=seek(f.choose(2),7,0);
  await turn();
  assert.equal(f.frames('TWOPICKED').length,1);
  clock.mock.mockImplementation(()=>620001);
  f.release();
  await f.drained();
  assert.deepEqual(await Promise.all([first,last]),[false,false]);
  assert.equal(f.frames('TWOCOMMIT').length,0);
  assert.equal(f.frames('TWO1').length,0);
});

test('one malformed search, one dropped candidate and one stale offer leave the rest usable',async t=>{
  const f=pool(t);
  await f.open();
  const lease=f.wire[0].frame.lease;
  f.m.receive(f.edges[0][2],{type:'TWOSEEK',lease,slot:id(9),name:'other'});
  f.signals[3].abort();
  const old=(lease[0]==='a'?'b':'a')+lease.slice(1);
  f.p.receive(f.edges[1][5],{type:'TWOSEEK',lease:old,slot:id(8)});
  await turn();
  assert.equal(f.frames('TWOSEEK').length,0);
  assert.deepEqual(await Promise.all([seek(f.choose(3),9,0),seek(f.choose(5),9,1)]),[data(9,1),data(9,0)]);
  f.m.stop();
  await f.drained();
});

test('a selected caller must use the same first slot, even after confirmation',async t=>{
  const f=pool(t);
  await f.open();
  f.blocked.add('TWO1');
  const pending=[seek(f.choose(2),7,0),seek(f.choose(4),7,1)];
  await turn();
  const frame=f.frames('TWO1').find(r=>r.i===4).frame;
  const message=JSON.parse(frame.data);
  message.row.slot=id(8);
  f.p.receive(f.edges[1][4],{...frame,data:JSON.stringify(message)});
  await f.drained();
  assert.deepEqual(await Promise.all(pending),[false,false]);
  assert.equal(f.frames('TWO1').length,2);
});

test('review is one-use, four contacts per side at most, no list on the bridge',async t=>{
  assert.throws(()=>pool(null,5));
  const f=pool(t,4);
  f.m.offer();
  await turn();
  assert.deepEqual(Object.keys(f.wire[0].frame).sort(),['lease','period','type']);
  const review=f.p.review();
  assert.throws(()=>f.p.approve({...review}));
  f.p.stop();
  await turn();
  assert.throws(()=>f.p.approve(review));
  assert.equal(f.frames('TWOWINDOW').length,0);
  assert.ok(f.peers.slice(2).every(c=>!c.review()));
});

test('either site contact can lose its link after selection without spending a second route',async t=>{
  for(const edge of [1,3]){
    const f=pool(t,2,1,[2,4]);
    await f.open();
    const x=f.choose(2), y=f.choose(4);
    assert.deepEqual(await Promise.all([seek(x,8,0),seek(y,8,1)]),[data(8,1),data(8,0)]);
    const waiting=seek(edge===1?y:x,9,Number(edge===1));
    await turn();
    f.signals[edge].abort();
    await f.drained();
    assert.equal(await waiting,false);
    assert.ok(x.signal.aborted&&y.signal.aborted);
    assert.ok(!f.signals[0].signal.aborted);
    assert.equal(f.frames('TWOMATCH').length,2);
  }
});

test('3,000 simulated participants across 300 windows with competing requests, cancellations and loss',async()=>{
  const totals=[0,0,0], placements=new Set();
  for (let group=0;group<300;group+=15) await Promise.all(Array.from({length:15},async(_,index)=>{
    const n=group+index, mode=n%3;
    // Ordered test handles. Alternate direct, site and mixed outer links.
    const sites=[[],[2,3,4,5,6,7,8,9],[2,5,7,8]][Math.floor(n/3)%3];
    const f=pool(null,4,1+10*n,sites);
    const a=2+n%4, b=6+Math.floor(n/4)%4;
    try {
      await f.open();
      if (mode===2) f.blocked.add('TWOPICKED');
      // Vary arrival order independently of which slots will agree.
      const order=Array.from({length:8},(_,i)=>2+((n+5*i)%8));
      const pending=order.map(i=>seek(f.choose(i),mode!==1 && (i===a || i===b)?99:i,Number(i>=6)));
      await turn();
      if (mode===1) {
        assert.equal(f.frames('TWOPICK').length,0);
        for (const c of f.peers.slice(2)) c.stop();
      } else if (mode===2) {
        assert.equal(f.frames('TWOPICKED').length,1);
        f.signals[0].abort();
        f.release();
      }
      const results=await Promise.all(pending);
      for (const [i,result] of results.entries()) {
        const peer=order[i];
        const expected=mode===0 && (peer===a || peer===b);
        assert.equal(result,expected?data(99,Number(peer===a)):false);
      }
      if (mode===0) {
        placements.add(a+'-'+b);
        assert.deepEqual(f.frames('TWOMATCH').map(r=>r.j).sort(),[a,b]);
        f.p.stop();
      } else assert.equal(f.frames('TWO1').length,0);
      await f.drained();
      totals[mode]++;
    } finally { f.close(); }
  }));
  assert.equal(placements.size,16);
  assert.deepEqual(totals,[100,100,100]);
});
