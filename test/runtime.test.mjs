import test from 'node:test';
import {postRequestText} from '../src/post-request.mjs';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';
import { get } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

// The release build runs these same scenarios against the unpacked binary.
const executable = process.env.COMMON_ROOM_TEST_EXECUTABLE;
const command = executable ? resolve(executable) : process.execPath;
const prefix = executable ? [] : [resolve(import.meta.dirname, '..', 'peer.mjs')];
const loop = '127.0.0.1';

// Probe distinct ranges so a developer's running demo can stay open.
async function ports() {
  for (let trial = 0; trial < 20; trial++) {
    const base = randomInt(12000, 20000);
    const sites = [];
    try {
      for (let i = 0; i < 6; i++) {
        const server = createServer();
        await new Promise((ok, fail) => {
          server.once('error', fail);
          server.listen(base + i, loop, ok);
        });
        sites.push(server);
      }
      return base;
    } catch (e) { if (e.code !== 'EADDRINUSE') throw e; }
    finally { await Promise.all(sites.map(s => new Promise(ok => s.close(ok)))); }
  }
  throw Error('No free test ports.');
}

async function setup(t) {
  const base = await ports();
  const root = mkdtempSync(join(tmpdir(), 'relay-runtime-'));
  const children = new Set(), tokens = new Map();
  t.after(async () => {
    await Promise.all([...children].map(child => child.stop()));
    rmSync(root, { recursive: true, force: true });
  });

  function device(i) {
    const cwd = join(root, String(i));
    mkdirSync(cwd, { recursive: true });
    const origin = 'http://' + loop + ':' + (base + i);
    const options = { cwd, env: {
      ...process.env, RELAY_WEB_PORT: String(base + i), RELAY_PEER_PORT: String(base + 3 + i), RELAY_HOME: join(cwd, 'private')
    }};
    const state = async (unlocked = true) => {
      const headers=unlocked ? {authorization:'Bearer '+tokens.get(origin)} : {};
      const response = await fetch(origin + '/api/state',{headers});
      assert.equal(response.status, 200);
      return response.json();
    };
    const post = async (body, path = '/api/post', headers = {}) => {
      const res = await fetch(origin + path, {
        method: 'POST', headers: { 'content-type': 'application/json', origin, authorization:'Bearer '+tokens.get(origin), ...headers }, body: JSON.stringify(body)
      });
      return res.status;
    };
    const until = async (check,unlocked = true) => {
      for (let n = 0; n < 160; n++) {
        const value = await state(unlocked);
        if (check(value)) return value;
        await delay(50);
      }
      throw Error('Timed out waiting for peer ' + i);
    };
    async function launch(...args) {
      const p = spawn(command, [...prefix, ...args], options);
      const done = new Promise(resolve => p.once('exit', resolve));
      const instance = {
        async stop() {
          p.kill('SIGTERM');
          await done;
          children.delete(instance);
        }
      };
      children.add(instance);
      await new Promise((ok, fail) => {
        let text = '';
        p.stdout.on('data', data => { text += data; if (text.includes('Press Ctrl+C')) {
          for (const [,address,key] of text.matchAll(/(http:\/\/127\.0\.0\.1:\d+)\/#key=([\w-]+)/g)) tokens.set(address,key);
          ok();
        } });
        p.stderr.on('data', data => { text += data; });
        p.once('error', fail);
        p.once('exit', () => fail(Error('Peer quit during startup. ' + text.replace(/#key=[a-zA-Z0-9_-]+/g,'#key=REDACTED'))));
      });
      return instance;
    }
    return { cwd, origin, options, launch, state, post, until };
  }
  return [0, 1, 2].map(device);
}

test('demo uses three stores, same-origin writes, offline toggle and journal recovery', { timeout: 25000 }, async t => {
  const [sam, alice, bob] = await setup(t);
  const demo = await sam.launch('demo');
  const first = await sam.until(s => s.connected.length === 2);
  assert.equal(first.events.length, 0);
  assert(!JSON.stringify(first).includes('secret'));
  const wrongHost = await new Promise((ok, fail) => {
    get(sam.origin + '/api/state', { headers: { host: 'untrusted.invalid' } }, response => {
      response.resume();
      ok(response.statusCode);
    }).on('error', fail);
  });
  assert.equal(wrongHost, 403);
  assert.equal((await fetch(sam.origin + '/api/online', { method: 'POST' })).status, 403);
  assert.equal((await fetch(sam.origin + '/.relay/demo/Sam/identity.json')).status, 404);
  assert.equal(await alice.post({ room: 'runs', content: 'No' }, '/api/post', { origin: 'http://example.invalid' }), 403);
  assert.equal(await sam.post({}, '/api/post', { 'content-type': 'text/plain' }), 415);
  assert.equal(await sam.post({ online: false }, '/api/online'), 200);
  await alice.until(s => s.connected.length === 1);
  assert.equal(await sam.post({ room: 'gear', content: 'Offline post' }), 200);
  assert.equal(await alice.post({ room: 'runs', content: 'Run Saturday?' }), 200);
  const [op] = (await bob.until(s => s.events.length === 1)).events;
  assert.equal(await bob.post({ room: 'gear', parent: op.id, content: 'Wrong room' }), 400);
  assert.equal(await bob.post({ room: 'runs', parent: op.id, content: 'Meet at nine' }), 200);
  await alice.until(s => s.events.length === 2);
  assert.equal(await alice.post({ online: false }, '/api/online'), 200);
  assert.equal((await sam.state()).events.length, 1);
  assert.equal(await sam.post({ online: true }, '/api/online'), 200);
  const after = await sam.until(s => s.events.length === 3);
  const bobId = (await bob.state()).me;
  assert.equal(after.via[op.id], bobId);
  assert.equal(after.events.find(e => e.id === op.id).signature, op.signature);
  assert.equal((await alice.state()).events.length, 2);
  await bob.until(s => s.events.length === 3);
  assert.deepEqual(new Set(after.log.map(item => item.type)), new Set(['EVENT','HAVE','WANT']));
  await demo.stop();
  await sam.launch('demo');
  const restored = await sam.state();
  assert.equal(restored.me, first.me);
  assert.deepEqual(restored.via, after.via);
  assert.deepEqual(restored.events, after.events);
  await alice.until(s => s.events.length === 3);
});

test('valid final posts and community records without a line break survive the next append and restart', {timeout:30000},async t=>{
  const [owner,friend]=await setup(t);
  const cards=[owner,friend].map((user,i)=>{
    const name=i?'Wren':'Ash';
    execFileSync(command,[...prefix,'init',name,loop],user.options);
    return join(user.cwd,name+'.peer.json');
  });
  const first=await owner.launch('start','--offline',cards[1]);
  const create={action:'create',name:'Workshop',model:'founder',format:'chat'};
  assert.equal(await owner.post(create,'/api/governance'),200);
  assert.equal(await owner.post({room:'runs',content:'First'}),200);
  await first.stop();
  for(const file of ['events.jsonl','governance.jsonl']){
    const path=join(owner.options.env.RELAY_HOME,'device',file);
    const bytes=readFileSync(path);
    assert.equal(bytes.at(-1),10);
    truncateSync(path,bytes.length-1);
  }
  const second=await owner.launch('start','--offline');
  assert.equal(await owner.post({...create,name:'Workshop two'},'/api/governance'),200);
  assert.equal(await owner.post({room:'runs',content:'Second'}),200);
  await second.stop();
  await owner.launch('start','--offline');
  const state=await owner.state();
  assert.equal(state.governance.length,2);
  assert.deepEqual(state.events.map(e=>e.content).sort(),['First','Second']);
});

test('three independent processes exchange only public cards and relay while founders are down', { timeout: 25000 }, async t => {
  const users = await setup(t);
  const names = ['Sam','Alice','Bob'];
  const cards = users.map((user,i) => {
    execFileSync(command, [...prefix, 'init', names[i], loop], user.options);
    const path = join(user.cwd, names[i] + '.peer.json');
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(path, 'utf8'))).sort(), ['box','host','id','name','port','proof']);
    return path;
  });
  const [sam,alice,bob] = users;
  const [s,a] = await Promise.all(users.map((u,i) => u.launch('start', ...cards.filter((_, j) => j !== i))));
  await Promise.all(users.map(u => u.until(v => v.connected.length === 2)));
  await s.stop();
  assert.equal(await alice.post({ room: 'runs', content: 'Via Bob' }), 200);
  const source = await alice.state();
  const copy = await bob.until(v => v.events.length === 1);
  await a.stop();
  await sam.launch('start','--offline');
  const local=await sam.state();
  assert.equal(local.online,false);
  assert.deepEqual(local.connected,[]);
  assert.deepEqual(local.events,[]);
  assert.equal(await sam.post({online:true},'/api/online'),200);
  const result = await sam.until(v => v.events.length === 1);
  assert.deepEqual(result.events, source.events);
  assert.equal(result.events[0].author, source.me);
  assert.equal(result.via[result.events[0].id], copy.me);
});

test('a live community replaces its offline founder, persists the result and repairs a missed home space', {timeout:30000}, async t=>{
  const [sam,alice,bob]=await setup(t);
  const run=await sam.launch('demo');
  const url='/api/governance';
  const create={action:'create',name:'Food co-op',model:'founder',format:'chat'};
  const group=s=>s.governance[0];
  const test=(p,predicate)=>p.until(s=>group(s)&&predicate(group(s)),true);
  await sam.until(s=>s.connected.length===2);
  assert.deepEqual(await alice.state(false),{locked:true});
  assert.equal(await sam.post({...create,voters:[(await sam.state()).me]},url),400);
  assert.equal(await sam.post(create,url,{authorization:''}),403);
  assert.equal(await sam.post(create,url,{origin:'https://example.invalid'}),403);
  assert.equal(await bob.post({online:false},'/api/online'),200);
  await sam.until(s=>s.connected.length===1);
  assert.equal(await sam.post(create,url),200);
  const community=group(await test(alice,c=>c.model==='founder')).id;
  const payload={room:community,content:'Deliveries on Wednesday'};
  assert.equal(await sam.post(payload),200);
  await alice.until(s=>s.events.some(e=>e.room===community));
  assert.equal(await sam.post({online:false},'/api/online'),200);
  await alice.until(s=>!s.connected.length);
  assert.equal(await bob.post({online:true},'/api/online'),200);
  const returning=await test(bob,c=>c.id===community);
  await bob.until(s=>s.events.some(e=>e.room===community && e.content===payload.content));
  const question={action:'propose',type:'leadership',value:[returning.me],community};
  assert.equal(await alice.post(question,url),200);
  const motion=group(await test(bob,c=>c.proposals.length===1)).proposals[0];
  assert.equal(motion.needed,2);
  assert.equal(await bob.post({action:'vote',proposal:motion.id,yes:true},url),200);
  await test(alice,c=>c.leaders[0]===returning.me);
  assert.notEqual(group(await sam.state(true)).leaders[0],returning.me);
  await sam.post({online:true},'/api/online');
  await test(sam,c=>c.leaders[0]===returning.me);
  await run.stop();
  await sam.launch('demo');
  for(const member of [sam,alice,bob]){
    const after=await member.state(true);
    assert.equal(group(after).revision,motion.id);
    assert.deepEqual(group(after).leaders,[returning.me]);
    assert.equal(after.events[0].content,payload.content);
    assert.equal(after.rooms.filter(r=>r.id===community).length,1);
  }
  assert.equal(await sam.post({action:'propose',community,type:'notice',value:'Former founder'},url),200);
  assert.equal(group(await sam.state(true)).notice,'');
});

test('one person’s mute protects stale screens without changing a third member’s replies', {timeout:30000}, async t=>{
  const [sam,alice,bob]=await setup(t);
  const process=await sam.launch('demo');
  await alice.until(s=>s.connected.length===2);
  assert.equal(await alice.post({room:'runs',content:'Shared post'}),200);
  const [post]=(await sam.until(s=>s.events.length===1)).events;
  await bob.until(s=>s.events.length===1);
  assert.equal(await sam.post({action:'mute',id:post.id},'/api/memory'),200);
  const reply={room:post.room,content:'Draft',parent:post.id};
  assert.equal(await sam.post(reply),400);
  assert.equal(await bob.post(reply),200);
  await sam.until(s=>s.events.length===2);
  assert.deepEqual((await bob.state()).memory.muted,[]);
  await process.stop();
  await sam.launch('demo');
  const rule={room:post.room,author:post.author};
  assert.deepEqual((await sam.state()).memory.muted,[rule]);
  assert.equal(await sam.post(reply),400);
  assert.equal(await sam.post({...rule,action:'unmute'},'/api/memory'),200);
  assert.equal(await sam.post(reply),200);
});

test('a signed file restores a previously seen post once, with consent and the same authority as the open group', {timeout:30000}, async t=>{
  const [sam,alice]=await setup(t);
  let demo=await sam.launch('demo');
  await sam.until(s=>s.connected.length===2);
  assert.equal(await alice.post({room:'runs',content:'Already seen here'}),200);
  const [event]=(await sam.until(s=>s.events.length===1)).events;
  const id=event.id;
  await demo.stop();
  const file=join(sam.options.env.RELAY_HOME,'demo','Sam','events.jsonl');
  const original=JSON.parse(readFileSync(file,'utf8'));
  writeFileSync(file,JSON.stringify({...original,received:1})+'\n');
  demo=await sam.launch('demo');
  assert.equal(await sam.post({online:false},'/api/online'),200);
  assert.equal((await sam.state()).memory.expired[0].id,id);
  assert.equal(await alice.post({room:'runs',content:'Not delivered to Sam'}),200);
  const unseen=(await alice.state()).events.find(e=>e.id!==id);
  const path='/api/recover-post', choice={event,id,confirm:true};
  assert.equal(await sam.post(choice,path,{authorization:''}),403);
  assert.equal(await sam.post(choice,path,{origin:'http://other.invalid'}),403);
  for (const invalid of [{id,event},{...choice,confirm:false},{...choice,extra:1},
      {...choice,event:unseen},{event:unseen,id:unseen.id,confirm:true},
      {...choice,event:{...event,signature:unseen.signature}}])
    assert.equal(await sam.post(invalid,path),400);
  for(const [start,end] of [['hide','restore'],['mute','unmute']]){
    assert.equal(await sam.post({action:start,id},'/api/memory'),200);
    assert.equal(await sam.post(choice,path),400);
    assert.equal(await sam.post({id,action:'recall'},'/api/memory'),400);
    assert.equal(await sam.post({action:end,id,room:event.room,author:event.author},'/api/memory'),200);
  }
  assert.equal(readFileSync(file,'utf8'),'');
  assert.deepEqual((await sam.state()).events,[]);
  assert.deepEqual(await Promise.all([sam.post(choice,path),sam.post(choice,path)]),[200,200]);
  const restored=await sam.state();
  assert.equal(restored.via[id],'file');
  assert.deepEqual(restored.events,[event]);
  assert.deepEqual(restored.memory.saved,[]);
  const persisted=JSON.parse(readFileSync(file,'utf8'));
  assert.deepEqual(persisted.event,event);
  assert.equal(persisted.source,'file');
  assert(persisted.received>1);
  await demo.stop();
  await sam.launch('demo');
  const again=await sam.until(s=>s.events.length===2);
  assert.deepEqual(again.events.filter(e=>e.id===id),[event]);
  assert.equal(again.via[id],'file');
});

test('an expired post can prompt one confirmed private question, including with two screens and delayed delivery', {timeout:30000}, async t=>{
  const [sam,alice,bob]=await setup(t);
  const demo=await sam.launch('demo');
  await sam.until(s=>s.connected.length===2);
  assert.equal(await alice.post({room:'runs',content:'A group post without instructions'}),200);
  const [event]=(await sam.until(s=>s.events.length===1)).events;
  const {id}=event,to=(await bob.state()).me;
  const content=postRequestText(event,'runs','Alice');
  const path='/api/request-post', request={id,to,content,previous:null,confirm:true};
  assert.equal(await sam.post(request,path),400);
  await demo.stop();
  const file=join(sam.options.env.RELAY_HOME,'demo','Sam','events.jsonl');
  writeFileSync(file,JSON.stringify({...JSON.parse(readFileSync(file,'utf8')),received:1})+'\n');
  await sam.launch('demo');
  assert.equal(await sam.post({online:false},'/api/online'),200);
  const s=await sam.state();
  assert.equal(s.memory.expired[0].id,id);
  assert.equal(await sam.post(request,path,{authorization:''}),403);
  assert.equal(await sam.post(request,path,{origin:'http://example.invalid'}),403);
  for(const other of [{to:s.me},{to:'stranger'},{id:'unknown'},{content:'Unreviewed text'},
      {confirm:false},{previous:undefined},{extra:true}])
    assert.equal(await sam.post({...request,...other},path),400);
  for(const [start,end] of [['hide','restore'],['mute','unmute']]){
    assert.equal(await sam.post({action:start,id},'/api/memory'),200);
    assert.equal(await sam.post(request,path),400);
    assert.equal(await sam.post({id,action:end,room:event.room,author:event.author},'/api/memory'),200);
  }
  assert.equal(await sam.post({sender:to,paused:true},'/api/pause'),200);
  assert.equal(await sam.post(request,path),409);
  assert.equal(await sam.post({sender:to,paused:false},'/api/pause'),200);
  assert.deepEqual((await sam.state()).private.messages,[]);
  const both=await Promise.all([sam.post(request,path),sam.post(request,path)]);
  assert.deepEqual(both.sort(),[200,409]);
  const queued=(await sam.state()).private.messages;
  assert.equal(queued.length,1);
  assert.equal(queued[0].content,content);
  assert.equal(queued[0].status,'queued');
  assert.equal(await sam.post({...request,previous:queued[0].id},path),409);
  assert.equal(await sam.post({online:true},'/api/online'),200);
  const delivery=await bob.until(s=>s.private.messages.length===1);
  assert.equal(delivery.private.messages[0].id,queued[0].id);
  await sam.until(s=>s.private.messages[0].status==='delivered');
  assert.equal(await sam.post(request,path),409);
  assert.equal(await sam.post({...request,previous:queued[0].id},path),200);
  await bob.until(s=>s.private.messages.length===2);
  assert.deepEqual((await sam.state()).events,[]);
  assert.deepEqual((await alice.state()).private.messages,[]);
  assert.equal(await sam.post({event,id,confirm:true},'/api/recover-post'),200);
  assert.equal(await sam.post(request,path),400);
});
