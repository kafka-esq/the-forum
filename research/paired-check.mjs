import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {setImmediate as turn} from 'node:timers/promises';
import {pairedHelper, pairedCaller} from './paired-helpers.mjs';

const token = (n,size=32) => Buffer.alloc(size,n).toString('base64url');
function identity(n) {
  if (n<256) return token(n);
  const bytes=Buffer.alloc(32);
  bytes.writeUInt32BE(n);
  return bytes.toString('base64url');
}
const row = (side,n,size=72) => ({slot:token(n),side,data:token(n+side,size)});
const send = (path,side,n,size) => path.exchange(row(side,n,size),new AbortController().signal)
  .catch(()=>false);
function handle(a,b,signal,send) {
  return Object.freeze({local:identity(a),peer:identity(b),signal,send,authenticated:true,private:true,direct:true});
}
function line(ids=[1,2,3,4]) {
  const nodes=[], legs=[], wire=[], breaks=[], paused=new Set();
  function connect(i,j) {
    const control = new AbortController();
    breaks.push(control);
    function make(x,y) {
      return handle(ids[x],ids[y],control.signal,frame=>{
        const copy=structuredClone(frame);
        assert.ok(JSON.stringify(copy).length<=49152);
        wire.push({x,y,frame:copy});
        if (!paused.has(x+'-'+y)) queueMicrotask(()=>{
          if (!control.signal.aborted) nodes[y].receive(legs[y][x],copy);
        });
        return true;
      });
    }
    (legs[i]??={})[j]=make(i,j);
    (legs[j]??={})[i]=make(j,i);
  }
  connect(0,1); connect(1,2); connect(2,3);
  const a=pairedCaller(legs[0][1]), b=pairedCaller(legs[3][2]);
  const m=pairedHelper({role:'match',contact:legs[1][0],bridge:legs[1][2]});
  const p=pairedHelper({role:'pass',contact:legs[2][3],bridge:legs[2][1]});
  nodes.push(a,m,p,b);
  async function open() {
    m.offer();
    await turn();
    p.approve(p.review());
    await turn();
    const x=a.accept(a.review()), y=b.accept(b.review());
    assert.equal(x.origin,y.origin);
    assert.match(x.origin,/^https:\/\/two-[a-f0-9]{32}\.invalid$/);
    assert.equal(x.period,y.period);
    return [x,y];
  }
  async function clean() {
    await turn();
    for (const h of [m,p]) {
      assert.equal(h.info().phase,'closed');
      assert.equal(h.info().waiting,0);
      assert.ok(h.info().bytes<=4194304);
    }
    for (const c of breaks) assert.equal(getEventListeners(c.signal,'abort').length,0);
  }
  return {nodes,a,b,m,p,wire,breaks,legs,open,paused,clean,close:()=>nodes.forEach(n=>n.stop())};
}
function fixture(t,ids) {
  const f=line(ids);
  t.after(f.close);
  return f;
}

test('no outgoing offers before both decisions, refusal and copied decisions grant nothing',async t=>{
  const {m,p,a,b,legs,wire}=fixture(t);
  assert.equal(wire.length,0);
  assert.throws(()=>pairedCaller(legs[0][1]));
  assert.throws(()=>p.offer());
  m.offer();
  await turn();
  assert.deepEqual(wire.map(w=>w.frame.type),['TWOASK']);
  assert.ok(p.review());
  assert.throws(()=>p.approve({...p.review()}));
  assert.equal(a.review(),undefined);
  assert.equal(b.review(),undefined);
  p.stop();
  await turn();
  assert.deepEqual(wire.map(w=>w.frame.type),['TWOASK','TWOSTOP']);
  assert.equal(m.info().phase,'closed');
  assert.throws(()=>m.offer());
});

test('the fixed pair needs private direct legs, no nested or borrowed channels',t=>{
  const s=new AbortController();
  const a=handle(1,2,s.signal,()=>true),b=handle(1,3,s.signal,()=>true);
  for (const patch of [{direct:false},{private:false},{via:'route'},{scope:'room'},
    {authenticated:false},{local:token(4)},{peer:token(2)}]) {
    assert.throws(()=>pairedHelper({role:'match',contact:a,bridge:Object.freeze({...b,...patch})}));
  }
  assert.throws(()=>pairedHelper({role:'match',contact:a,bridge:a}));
  assert.throws(()=>pairedHelper({role:'match',contact:a,bridge:{...b}}));
  s.abort();
  assert.throws(()=>pairedCaller(a));
});

test('a site link can join a contact list but cannot bridge, nest or accept a fixed offer',t=>{
  const s=new AbortController();
  t.after(()=>s.abort());
  const site=Object.freeze({...handle(1,2,s.signal,()=>true),direct:false,site:true});
  const direct=handle(1,3,s.signal,()=>true);
  for(const role of ['match','pass']){
    assert.throws(()=>pairedHelper({role,contacts:[direct],bridge:site}));
    assert.throws(()=>pairedHelper({role,contact:site,bridge:direct}));
    for(const patch of [{site:false},{direct:true},{direct:undefined},{site:1},{via:'helper'},
        {scope:'group'},{authenticated:false},{private:false}]){
      const invalid=Object.freeze({...site,...patch});
      assert.throws(()=>pairedHelper({role,contacts:[invalid],bridge:direct}));
      assert.throws(()=>pairedCaller(invalid));
    }
  }
  const caller=pairedCaller(site);
  const offer={type:'TWOFFER',lease:'a'.repeat(32),period:Math.floor(Date.now()/300000)};
  caller.receive(site,offer);
  assert.equal(caller.review(),undefined);
  caller.receive(site,{...offer,type:'TWOWINDOW'});
  assert.equal(caller.review().matching,true);
  caller.stop();
  assert.throws(()=>pairedCaller(site));
});

function* permutations(xs) {
  if (!xs.length) return yield [];
  for (const x of xs) for (const rest of permutations(xs.filter(v=>v!==x))) yield [x,...rest];
}
test('all 24 identity orders pass the same opaque rows in both directions, including split packets',async()=>{
  let count=0;
  for (const ids of permutations([1,2,3,4])) {
    const f=line(ids);
    try {
      const [x,y]=await f.open();
      const side=Number(token(ids[0])>token(ids[3]));
      for (const [i,size] of [[1,72],[2,296],[3,65576]]) {
        const got=await Promise.all([send(x,side,i,size),send(y,1-side,i,size)]);
        assert.deepEqual(got.map(z=>z===false?0:z.length),[token(i,size).length,token(i,size).length]);
        assert.ok(got[0]===row(1-side,i,size).data && got[1]===row(side,i,size).data);
      }
      assert.equal(f.m.info().requests,6);
      assert.equal(f.p.info().requests,3);
      assert.ok(f.wire.some(w=>w.x===2 && w.y===1 && w.frame.i===1));
      assert.ok(f.wire.some(w=>w.x===1 && w.y===2 && w.frame.i===1));
      f.p.stop();
      await f.clean();
      count++;
    } finally { f.close(); }
  }
  assert.equal(count,24);
});

test('foreign links and stale traffic cannot enter a fresh trial',async t=>{
  const f=fixture(t);
  const [x,y]=await f.open();
  const old={type:'TWOSTOP',lease:'0'.repeat(32)};
  assert.equal(f.m.receive({...f.legs[1][0]},f.wire[0].frame),false);
  assert.equal(f.m.receive(f.legs[1][0],{type:'EVENT'}),false);
  f.m.receive(f.legs[1][0],old);
  f.b.receive(f.legs[3][2],old);
  assert.deepEqual(await Promise.all([send(x,0,3),send(y,1,3)]),[token(4,72),token(3,72)]);
  f.m.receive(f.legs[1][2],{type:'TWO1',lease:f.wire[0].frame.lease,destination:token(9)});
  await f.clean();
});

test('a pause withdraws both live sides of either volunteer without closing parent chats',async t=>{
  for (const [i,j] of [[1,0],[1,2],[2,1],[2,3]]) {
    const f=fixture(t);
    const [x,y]=await f.open();
    f.nodes[i].interrupt(f.legs[i][j]);
    await f.clean();
    assert.ok(x.signal.aborted && y.signal.aborted);
    assert.ok(f.breaks.every(c=>!c.signal.aborted));
    assert.equal(f.wire.filter(w=>w.x===i&&w.y===j&&w.frame.type==='TWOSTOP').length,1);
  }
});

test('either volunteer or caller can stop, and any broken leg drains both ends',async t=>{
  for (let i=0;i<7;i++) {
    const f=fixture(t);
    const [x,y]=await f.open();
    const waiting=[send(x,0,3),send(y,1,4)];
    await turn();
    assert.equal(f.m.info().waiting,2);
    if (i<4) f.nodes[i].stop();
    else f.breaks[i-4].abort();
    await f.clean();
    assert.deepEqual(await Promise.all(waiting),[false,false]);
    assert.ok(x.signal.aborted && y.signal.aborted);
  }
});

test('side flips, same-side arrivals and navigation frames stop the entire trial',async t=>{
  for (const action of ['flip','duplicate','nested']) {
    const f=fixture(t);
    const [x,y]=await f.open();
    if (action==='flip') {
      await Promise.all([send(x,0,1),send(y,1,1)]);
      assert.equal(await send(y,0,2),false);
    } else if (action==='duplicate') {
      assert.deepEqual(await Promise.all([send(x,1,1),send(y,1,1)]),[false,false]);
    } else f.p.receive(f.legs[2][3],f.wire[0].frame);
    await f.clean();
  }
});

test('a slow approval does not renew the original five-minute limit',async t=>{
  const clock=t.mock.method(Date,'now',()=>599999);
  const f=fixture(t);
  f.m.offer();
  await turn();
  clock.mock.mockImplementation(()=>600001);
  f.p.approve(f.p.review());
  await turn();
  const x=f.a.accept(f.a.review()), y=f.b.accept(f.b.review());
  assert.equal(x.period,1);
  clock.mock.mockImplementation(()=>899999);
  assert.equal(f.m.info().phase,'closed');
  await f.clean();
  assert.ok(x.signal.aborted && y.signal.aborted);
});

test('the second helper limits a silent middle link and drops a partial frame on stop',async t=>{
  const clock=t.mock.method(Date,'now',()=>600000);
  const f=fixture(t);
  const [x,y]=await f.open();
  await Promise.all([send(x,0,1),send(y,1,1)]);
  f.paused.add('2-1');
  const pending=send(y,1,2,65576);
  await turn();
  const first=f.wire.find(w=>w.x===2 && w.y===1 && w.frame.last===1);
  assert.equal(first.frame.i,0);
  f.m.receive(f.legs[1][2],first.frame);
  f.paused.clear();
  clock.mock.mockImplementation(()=>625001);
  assert.equal(f.p.info().phase,'closed');
  assert.equal(await pending,false);
  await f.clean();
});

test('request and traffic limits stop both callers without affecting the parent handles',async t=>{
  for (const size of [72,65576]) {
    const f=fixture(t);
    const [x,y]=await f.open();
    let completed=0;
    for (let n=0;n<257;n++) {
      const result=await Promise.all([send(x,0,n,n?size:72),send(y,1,n,n?size:72)]);
      if (result.some(v=>v===false)) break;
      completed++;
    }
    if (size===72) assert.equal(completed,256);
    else assert.ok(completed>1 && completed<15);
    await f.clean();
    assert.ok(f.breaks.every(c=>!c.signal.aborted));
  }
});

test('3,000 simulated participants, 750 independent four-person paths with interruptions',async()=>{
  const counts=[0,0,0,0,0];
  // Thirty independent paths at a time. Each uses disposable identities,
  // separate adapter state and exactly three private channels.
  for (let base=0;base<750;base+=30) {
    await Promise.all(Array.from({length:30},async(_,i)=>{
      const n=base+i, mode=n%5;
      const ids=[256,257,258,259].map(x=>x+4*n);
      const side=Number(identity(ids[0])>identity(ids[3]));
      const f=line(ids);
      try {
        const [x,y]=await f.open();
        const payload=await Promise.all([send(x,side,1),send(y,1-side,1)]);
        assert.deepEqual(payload,[token(2-side,72),token(1+side,72)]);
        const pending=send(x,side,2);
        await turn();
        if (mode<3) f.breaks[mode].abort();
        else f.nodes[mode-2].stop();
        assert.equal(await pending,false);
        await f.clean();
        assert.ok(x.signal.aborted && y.signal.aborted);
        counts[mode]++;
      } finally { f.close(); }
    }));
  }
  assert.deepEqual(counts,[150,150,150,150,150]);
});
