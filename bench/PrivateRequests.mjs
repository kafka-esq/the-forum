// Real loopback peers with temporary profiles. The optional second kit
// supplies twelve runtimes, including the holder and the mailbox host.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { postRequestText, requestedPostId } from '../src/post-request.mjs';

if (process.argv.length>3) throw Error('Use node bench/PrivateRequests.mjs [path to trusted 2.5 portable kit]');
async function kit(root) {
  const version=JSON.parse(readFileSync(new URL('package.json',root))).version;
  const source=name=>import(new URL('src/'+name+'.mjs',root));
  const [{createSetup},{runPeer},{archive},{readRecord,writeRecord}]=await Promise.all(
    ['invitations','runtime','private','record'].map(source));
  return {version,createSetup,runPeer,archive,readRecord,writeRecord};
}
const current=await kit(new URL('../',import.meta.url));
const alternate=process.argv[2]?await kit(pathToFileURL(resolve(process.argv[2])+'/')):current;
const local='127.0.0.1',root=mkdtempSync(join(tmpdir(),'forum-private-requests-'));
const peers=[],ports=[];
const report={node:process.version,peers:24,reader:current.version,holder:alternate.version};
let age=8*86400000;
async function reserve() {
  const listener=createServer(s=>s.destroy());
  ports.push(listener);
  listener.listen(0,local);
  await once(listener,'listening');
  return listener.address().port;
}
const release=()=>Promise.all(ports.filter(p=>p.listening).map(p=>new Promise(done=>p.close(done))));
async function until(label,check) {
  const end=performance.now()+30000;
  do {
    if(await check())return;
    await delay(100);
  }while(performance.now()<end);
  throw Error('Timed out waiting for '+label);
}
async function makePeer(i) {
  const client=i%2?alternate:current;
  const home=join(root,'device-'+i);
  const setup=client.createSetup(home);
  const card=await setup.init('Cyclist '+i,local,await reserve()), webPort=await reserve();
  let app,mail;
  async function open(offline=false) {
    const {device,roster}=await setup.start();
    app=await client.runPeer({...device,roster,webPort,offline,now:()=>Date.now()-age});
    mail=client.archive(device.dir,device.keys,roster);
  }
  async function close() {
    await app?.close();
    app=undefined;
  }
  async function api(route='state',body,expected=200) {
    const {origin,url}=app;
    const response=await fetch(origin+'/api/'+route,{
      method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
      headers:{origin,authorization:'Bearer '+url.split('#key=')[1],
        'content-type':'application/json',connection:'close'},
      signal:AbortSignal.timeout(10000),redirect:'error'
    });
    assert.equal(response.status,expected,'Unexpected response to '+route);
    return response.json();
  }
  const journal=()=>readFileSync(join(home,'device','events.jsonl'),'utf8').trim()
    .split('\n').filter(Boolean).map(line=>JSON.parse(line).event);
  return {id:card.id,card,setup,open,close,api,journal,mail:()=>mail.read(),online:online=>api('online',{online})};
}
async function openGroup(disconnected) {
  const results=await Promise.allSettled(peers.map(p=>p.open(p===disconnected)));
  for(const row of results)if(row.status==='rejected')throw row.reason;
}
const states=()=>Promise.all(peers.map(p=>p.api()));
const message=async(p,id)=>(await p.api()).private.messages.find(m=>m.id===id);
async function run() {
  for(let i=0;i<report.peers;i++)peers.push(await makePeer(i));
  const [author,holder,,relay]=peers;
  const invite=await author.setup.invite(peers.slice(1).map(p=>p.card));
  for(const p of peers)await p.setup.join(invite,author.id);
  await release();
  await openGroup();
  for(const content of ['Bike clinic at eleven','Bring a spare tube'])
    await author.api('post',{room:'runs',content});
  await until('two originals on every peer',async()=>(await states()).every(s=>s.events.length===2));
  const events=(await author.api()).events;
  for(const {id} of events)await holder.api('memory',{action:'save',id});
  await Promise.all(peers.map(p=>p.close()));
  // Only the application clocks jump. Use the actual startup expiry path.
  age=0;
  await openGroup(author);
  await until('active peers to reconnect',async()=>(await states()).slice(1).every(s=>s.neighbours.length));
  const start=await states();
  assert(!start[0].online);
  assert.deepEqual(start[1].events,events);
  assert(start.slice(2).every(s=>!s.events.length&&s.memory.expired.length===2));
  report.onlineHolders=1;
  // Choose a reader with no public or private link to the holder.
  const reader=peers.find((p,i)=>i>=2 && i%2===0 && !start[1].connected.includes(p.id)
    && !start[i].connected.includes(holder.id));
  assert(reader,'No suitable reader.');
  const requests=[];
  async function ask(event) {
    const state=await reader.api();
    const row=state.memory.expired.find(e=>e.id===event.id);
    const content=postRequestText(row,state.rooms.find(r=>r.id===row.room).name,
      state.members.find(m=>m.id===row.author).name);
    assert.equal(requestedPostId(content),event.id);
    const body={id:row.id,to:holder.id,content,confirm:true,previous:null};
    const {id}=await reader.api('request-post',body);
    await reader.api('request-post',body,409); // stale second confirmation
    requests.push({id,content});
    return id;
  }
  async function returnCopy(event) {
    // Model a person handing the selected readable file to the reader.
    // The file is never attached to a private message or mailed by the app.
    const original=(await holder.api()).events.find(e=>e.id===event.id);
    const file=await alternate.writeRecord(original);
    const selected=await current.readRecord(new TextEncoder().encode(file));
    assert.deepEqual(selected,event);
    assert(!(await reader.api()).events.some(e=>e.id===event.id));
    const restore=()=>reader.api('recover-post',{id:event.id,event:selected,confirm:true});
    assert.equal((await restore()).recovered,true);
    assert.equal((await restore()).recovered,false);
    const state=await reader.api();
    assert.equal(state.via[event.id],'file');
    assert.deepEqual(state.events.filter(e=>e.id===event.id),[event]);
  }

  const direct=await ask(events[0]);
  await until('direct delivery',async()=>(await message(reader,direct))?.status==='delivered');
  assert.equal((await message(holder,direct)).via,reader.id);
  report.direct=1;
  await returnCopy(events[0]);

  await relay.api('mailbox',{enabled:true,limit:64,approved:[],copies:1});
  await holder.api('mailbox',{enabled:false,limit:64,approved:[relay.id],copies:1});
  await until('both mailbox permissions',()=>{
    const policies=reader.mail().policies;
    return policies[relay.id]?.enabled&&policies[holder.id]?.approved.includes(relay.id);
  });
  await holder.online(false);
  await until('holder disconnected',async()=>!(await reader.api()).connected.includes(holder.id));
  const queued=await ask(events[1]);
  await until('mailbox deposit',async()=>(await message(reader,queued))?.status==='stored');
  await reader.online(false);
  await relay.close();
  await relay.open();
  const {held}=relay.mail();
  assert.equal(held.length,1);
  assert.equal(held[0].id,queued);
  assert(held[0].cipher&&!JSON.stringify(held[0]).includes(events[1].id));
  const hasText=(value,content)=>JSON.stringify(value).includes(JSON.stringify(content));
  assert(!hasText(held[0],requests[1].content));
  // Check the views and decoded local mailbox archives *while* the relay
  // holds the envelope. The post IDs are public, the request text is not.
  const pending=await states();
  for(const [i,s] of pending.entries()) {
    if(s.me===reader.id)continue;
    assert(!hasText(s,requests[1].content));
    assert(!hasText(peers[i].mail(),requests[1].content));
  }
  await holder.online(true);
  await until('mailbox pickup',async()=>(await message(holder,queued))?.via===relay.id);
  assert(!(await reader.api()).online);
  await until('mailbox cleanup',()=>!relay.mail().held.length);
  await reader.online(true);
  await until('relayed receipt',async()=>(await message(reader,queued))?.status==='delivered');
  report.afterRelayRestart=1;
  await returnCopy(events[1]);
  await reader.close();
  await reader.open(true);
  const final=await states();
  assert(!final[0].online);
  assert.deepEqual(final.find(s=>s.me===reader.id).events,events);
  for(const state of final) {
    assert.equal(state.private.mailbox.count,0);
    const involved=state.me===reader.id||state.me===holder.id;
    assert.equal(state.private.messages.length,involved?2:0);
    for(const {id,content} of requests) {
      assert.equal(hasText(state,content),involved);
      if(involved) {
        const m=state.private.messages.find(m=>m.id===id);
        assert(m&&m.content===content&&m.to===holder.id&&m.from===reader.id);
        assert.equal(m.status,state.me===holder.id?'received':'delivered');
      }
    }
  }
  report.viewsWithPrivateText=final.filter(s=>s.private.messages.length).length;
  report.restoredAfterRestart=events.length;
  const journal=reader.journal();
  assert.deepEqual(journal,events);
  report.duplicateStores=journal.length-new Set(journal.map(e=>e.id)).size;
}
try {
  await run();
}finally {
  await release();
  const closed=await Promise.allSettled(peers.map(p=>p.close()));
  rmSync(root,{recursive:true,force:true});
  assert(closed.every(r=>r.status==='fulfilled'),'Could not close all peers.');
}
console.log(JSON.stringify(report));
