// Local HTTP and disposable public shell fixtures. No private client keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { openMeeting } from '../src/meet-server.mjs';

const random = count => randomBytes(count).toString('base64url');
const row = (slot=random(32),side=0) => ({slot,side,data:random(72)});

function shell(t) {
  const root = mkdtempSync(join(tmpdir(),'forum-meeting-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const names=['index.html','Memory-Lab.html','Governance-Lab.html','app.webmanifest',
    'icon-192.png','icon-512.png','apple-touch-icon.png','Common-Room.html'];
  for (const name of names) writeFileSync(join(root,name),'<head></head>'+name);
  const paths = JSON.stringify(['./',...names.map(name=>'./'+name)]);
  writeFileSync(join(root,'sw.js'),"const release = 'browser-"+'0'.repeat(64)+"';\nconst files = "+paths+";");
  writeFileSync(join(root,'private.txt'),'Must never be served');
  return root;
}

async function setup(t,options={}) {
  const app=await openMeeting({root:shell(t),port:0,...options});
  t.after(()=>app.close());
  return app;
}

function send(app,body,headers={},signal) {
  return fetch(app.address+'/meet',{method:'POST',signal:signal??AbortSignal.timeout(5000),
    headers:{'content-type':'application/json',origin:app.address,...headers},
    body:typeof body==='string'?body:JSON.stringify(body)});
}

function raw(app,body,headers={},path='/meet') {
  return new Promise((ok,fail)=>{
    const req=request({host:'127.0.0.1',port:app.server.address().port,path,method:body?'POST':'GET',
      headers:{'content-type':'application/json',...headers}},res=>{
      res.resume();
      res.once('end',()=>ok(res.statusCode));
    });
    req.on('error',fail);
    if (body) req.write(body);
    req.end();
  });
}

async function waiting(app,n=1) {
  const end=performance.now()+3000;
  while (app.pending()!==n && performance.now()<end) await pause(5);
  assert.equal(app.pending(),n);
}

test('meeting host serves only the browser shell and gives the optional variant its own stable cache',async t=>{
  const root=shell(t);
  const app=await setup(t,{root});
  assert.equal(app.server.address().address,'127.0.0.1');
  const get=async (instance,name)=> {
    const res=await fetch(instance.address+'/'+name);
    assert.equal(res.status,200);
    assert.equal(res.headers.get('cache-control'),'no-store');
    return res.text();
  };
  const page=await get(app,'');
  assert.match(page,/<meta name="forum-meet" content="1">/);
  assert.equal(await get(app,'index.html'),page);
  assert.equal(await get(app,'Common-Room.html'),'<head></head>Common-Room.html');
  const worker=await get(app,'sw.js');
  assert(!worker.includes('0'.repeat(64)));
  assert.equal(await get(await setup(t,{root}),'sw.js'),worker);
  writeFileSync(join(root,'index.html'),'<head></head>Next build');
  assert.notEqual(await get(await setup(t,{root}),'sw.js'),worker);
  for (const path of ['/meet','/src/meet-server.mjs','/private.txt','/../private.txt','/index.html?other','//index.html'])
    assert.equal(await raw(app,null,{},path),404);
  assert.equal(await raw(app,null,{host:'wrong.example'},'/'),403);
  assert.equal((await fetch(app.address+'/meet',{method:'OPTIONS'})).status,404);
});

test('opposite sides exchange only the other message once, including the maximum packet',async t=>{
  const app=await setup(t);
  const a=row(),b={...row(a.slot,1),data:random(32808)};
  const first=send(app,JSON.stringify(b).padEnd(45000));
  await waiting(app);
  assert.equal((await send(app,b)).status,409);
  const [one,two]=await Promise.all([first,send(app,a)]);
  for(const [res,other] of [[one,a],[two,b]]) {
    assert.equal(res.status,200);
    assert.equal(res.headers.get('cache-control'),'no-store');
    assert(!res.headers.has('set-cookie')&&!res.headers.has('access-control-allow-origin'));
    assert.deepEqual(await res.json(),{data:other.data});
  }
  assert.equal(app.pending(),0);
});

test('parallel rendezvous remain isolated and release capacity',async t=>{
  const app=await setup(t,{maxWaiting:32,maxPerIp:32});
  const offers=Array.from({length:32},()=>row());
  const replies=offers.map(a=>row(a.slot,1));
  const requests=offers.map(a=>send(app,a));
  await waiting(app,32);
  const results=await Promise.all(replies.map(b=>send(app,b)).reverse());
  for(let i=0;i<offers.length;i++) {
    assert.deepEqual(await (await requests[i]).json(),{data:replies[i].data});
    assert.deepEqual(await results[31-i].json(),{data:offers[i].data});
  }
  assert.equal(app.pending(),0);
});

test('reject unexpected origins, credentials, unbounded input and malformed messages',async t=>{
  const app=await setup(t,{waitMs:200});
  const a=row();
  assert.equal(await raw(app,JSON.stringify(a)),403);
  for (const headers of [{origin:'null'},{origin:'https://wrong.example'},{cookie:'foo=bar'},
                         {authorization:'Bearer sample'},{'proxy-authorization':'Basic sample'}])
    assert.equal((await send(app,a,headers)).status,403);
  assert.equal((await send(app,a,{'content-type':'text/plain'})).status,415);
  assert.equal((await send(app,a,{'content-encoding':'gzip'})).status,415);
  assert.equal(await raw(app,JSON.stringify(a),{origin:app.address,'content-type':['application/json','text/plain']}),415);
  for (const body of ['{','[]',null,{...a,side:false},{...a,side:2},{...a,extra:0},{...a,slot:'wrong'},
    {...a,slot:a.slot.slice(0,-1)+'B'},{...a,data:random(71)},{...a,data:random(32809)},
    {...a,data:'!'+a.data},JSON.stringify(a).replace('"side":0','"side":1e-1000'),
    '{"side":1,'+JSON.stringify(a).slice(1)])
    assert.equal((await send(app,body)).status,400);
  const large='x'.repeat(45001);
  assert.equal((await send(app,large)).status,413);
  assert.equal(await raw(app,large,{origin:app.address}),413);
  assert.equal(await raw(app,JSON.stringify(a),{origin:app.address},'/meet?slot=other'),404);
  assert.equal(app.pending(),0);
});

test('configured reverse proxy origin must match both headers, ignoring forwarded headers',async t=>{
  const base='https://members.example:8443', host='members.example:8443';
  const app=await setup(t,{base,waitMs:30});
  const body=JSON.stringify(row());
  assert.equal(await raw(app,body,{origin:base,'x-forwarded-host':host}),403);
  assert.equal(await raw(app,body,{host,origin:'https://members.example'}),403);
  assert.equal(await raw(app,body,{host,origin:base}),204);
  for(const bad of ['http://members.example','https://members.example/','https://user@members.example'])
    await assert.rejects(openMeeting({base:bad,port:0}),/exact HTTPS/);
});

test('timeouts remove unmatched packets and cannot satisfy a later request',async t=>{
  const app=await setup(t,{waitMs:35});
  const a=row();
  for(const packet of [a,row(a.slot,1)]) {
    const res=await send(app,packet);
    assert.equal(res.status,204);
    assert.equal(await res.text(),'');
    assert.equal(app.pending(),0);
  }
});

test('cancellation, per-address and global limits, and shutdown release all waiters',async t=>{
  for(const limits of [{maxWaiting:1},{maxPerIp:1}]) {
    const app=await setup(t,limits),a=row();
    const abort=new AbortController();
    const dropped=send(app,a,{},abort.signal);
    await waiting(app);
    assert.equal((await send(app,row(),{'x-forwarded-for':'192.0.2.1'})).status,429);
    abort.abort();
    await assert.rejects(dropped,{name:'AbortError'});
    await waiting(app,0);
    const again=send(app,row(a.slot,1));
    await waiting(app);
    assert.equal((await send(app,a)).status,200);
    assert.equal((await again).status,200);
    const busy=send(app,row());
    await waiting(app);
    await app.close();
    assert.equal((await busy).status,503);
    assert.equal(app.pending(),0);
    assert.equal(app.server.listening,false);
  }
});
