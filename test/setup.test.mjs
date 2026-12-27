import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomInt } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';

const loopback='127.0.0.1';
const exe=process.env.COMMON_ROOM_TEST_EXECUTABLE;
const cmd=exe?resolve(exe):process.execPath;
const prefix=exe?[]:[resolve(import.meta.dirname,'../peer.mjs')];

async function wait(label,check) {
  const deadline=Date.now()+12000;
  do {
    const result=await check();
    if (result) return result;
    await pause(80);
  } while(Date.now()<deadline);
  throw Error('Timed out waiting for '+label+'.');
}

// Three-port blocks outside the usual ephemeral range and the other
// integration fixtures. As in link-runtime.test.mjs, keep the first port
// bound so another copy cannot take the block during a simulated outage.
const close=server=>new Promise(resolve=>server.close(resolve));
async function reserve(t) {
  for(let attempt=0;attempt<30;attempt++){
    const base=20100+3*randomInt(300);
    const held=[];
    try{
      for(let i=0;i<3;i++){
        const server=createServer(socket=>socket.destroy());
        server.listen(base+i,loopback);
        await once(server,'listening');
        held.push(server);
      }
      t.after(()=>Promise.all(held.filter(s=>s.listening).map(close)));
      return held.slice(1).map(s=>({port:s.address().port,release:()=>s.listening?close(s):undefined}));
    }catch(e){
      await Promise.all(held.map(close));
      if(e.code!=='EADDRINUSE')throw e;
    }
  }
  throw Error('No free setup test ports.');
}

const portBusy='Port already in use. Close another running peer and try again.';

async function request(origin,path,key,body,status=200,overrides={}) {
  const res=await fetch(origin+path,{
    method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(5000),
    headers:{origin,'content-type':'application/json',authorization:'Bearer '+key,...overrides},
    body:body?JSON.stringify(body):undefined
  });
  // Never include CLI output, server response bodies or capabilities in errors.
  if(res.status!==status&&res.status===400&&body?.action==='open'){
    const failure=await res.json().catch(()=>null);
    const reason=failure?.error===portBusy?'port in use':
      failure?.error==='Cannot verify saved mail.'?'mail restore':
      failure?.error==='The device identity does not match its public card.'?'identity mismatch':'other startup error';
    assert.fail('Opening the group failed ('+reason+').');
  }
  assert.equal(res.status,status,path+' '+(body?.action??''));
  assert.equal(res.headers.get('cache-control'),'no-store');
  return res.json();
}

async function device(t,root,name) {
  const cwd=join(root,name);
  mkdirSync(cwd);
  const [tcp,web]=await reserve(t);
  const home=join(cwd,'private');
  const env={...process.env,RELAY_HOME:home,RELAY_WEB_PORT:String(web.port),RELAY_PEER_PORT:String(tcp.port)};
  const pinned=()=>readFileSync(join(home,'device','contacts.json'),'utf8');
  const origin='http://'+loopback+':'+web.port;
  let child,closed,access,previous,setup;
  async function stop() {
    if(!child)return;
    child.kill('SIGTERM');
    const timer=setTimeout(()=>child.kill('SIGKILL'),3000);
    try { await closed; } finally { clearTimeout(timer); child=null; }
  }
  async function launch(action='setup',peerPort=tcp.port) {
    assert(!child);
    child=spawn(cmd,[...prefix,action],{cwd,env:{...env,RELAY_PEER_PORT:String(peerPort)},stdio:['ignore','pipe','ignore']});
    let output='',done=false;
    closed=new Promise(resolve=>child.once('close',()=>{done=true;resolve();}));
    child.on('error',()=>{done=true;});
    child.stdout.on('data',chunk=>{output+=chunk;});
    const link=await wait(action+' link',()=>{
      if(done)throw Error(name+' stopped before '+action+' was ready.');
      return output.match(/(http:\/\/127\.0\.0\.1:\d+)\/#(setup|key)=([\w-]{43})/);
    });
    if(action==='start'){
      assert(link[1]===origin&&link[2]==='key');
      previous=access;
      access=link[3];
      return;
    }
    assert(link[2]==='setup'&&link[1]!==origin);
    const old=setup;
    setup={origin:link[1],key:link[3]};
    const response=await fetch(setup.origin,{signal:AbortSignal.timeout(5000)});
    assert.equal(response.status,200);
    const page=await response.text();
    assert(page.includes('The Forum')&&!page.includes(setup.key));
    if(old)await wizard('status',{},403,{authorization:'Bearer '+old.key});
  }
  function wizard(action,fields={},status=200,headers={}) {
    return request(setup.origin,'/setup',setup.key,{action,...fields},status,headers);
  }
  async function open() {
    await Promise.all([tcp.release(),web.release()]);
    const {url}=await wizard('open');
    assert(typeof url==='string'&&url.startsWith(origin+'/#key='));
    previous=access;
    access=url.slice((origin+'/#key=').length);
    assert(/^[\w-]{43}$/.test(access)&&access!==setup.key);
  }
  const api=(path='state',data)=>request(origin,'/api/'+path,access,data);
  async function checkSession() {
    for(const key of [setup.key,previous].filter(Boolean)){
      const response=await request(origin,'/api/state',key);
      assert(response.locked===true&&Object.keys(response).length===1);
    }
  }
  return {name,tcp:tcp.port,web:web.port,launch,stop,wizard,pinned,api,open,checkSession};
}

test('three setup wizards verify, pin and reopen an independent group after founder loss',
  {timeout:65000},async t=>{
    const root=mkdtempSync(join(tmpdir(),'Common Room setup '));
    const devices=[];
    t.after(async()=>{
      await Promise.all(devices.map(d=>d.stop()));
      rmSync(root,{recursive:true,force:true});
    });
    for(const name of ['River','Sage','Willow'])devices.push(await device(t,root,name));
    const [host,a,b]=devices;
    await Promise.all(devices.map(d=>d.launch()));
    const cards=[];
    for(const d of devices){
      const create={name:d.name,host:loopback};
      await d.wizard('init',create,403,{authorization:''});
      await d.wizard('init',create,403,{origin:'http://localhost'});
      await d.wizard('init',create,415,{'content-type':'text/plain'});
      await d.wizard('init',{...create,host:'192.0.2.1'},400);
      const status=await d.wizard('status');
      assert(status.self===null&&!status.contacts.length&&status.addresses.includes(loopback));
      assert.equal(status.tcp,d.tcp);
      const {self}=await d.wizard('init',create);
      assert(self.name===d.name&&self.port===d.tcp&&self.host===loopback&&self.signature);
      assert.deepEqual(Object.keys(self).sort(),['box','host','id','name','port','proof','revision','signature']);
      await d.wizard('init',create,400);
      await d.wizard('open',{},400);
      cards.push(self);
    }
    const invitation=await host.wizard('invite',{cards:cards.slice(1)});
    const smaller=await host.wizard('invite',{cards:[cards[1]]});
    const organizer=cards[0].id;
    assert(invitation.organizer===organizer&&invitation.cards.length===3);
    await b.wizard('inspect',{invitation:smaller},400);
    const altered=structuredClone(invitation);
    altered.cards[0].name='Changed';
    await a.wizard('inspect',{invitation:altered},400);
    const pins=[];
    for(const [i,d] of devices.entries()){
      const inspected=await d.wizard('inspect',{invitation});
      assert(isDeepStrictEqual(inspected.cards,cards));
      await d.wizard('join',{invitation,organizer,confirm:false},400);
      await d.wizard('join',{invitation,organizer:cards[1].id,confirm:true},400);
      assert.equal((await d.wizard('status')).contacts.length,0);
      const joined=await d.wizard('join',{invitation,organizer,confirm:true});
      const expected=cards.filter((_,j)=>j!==i);
      assert(isDeepStrictEqual(joined.contacts,expected.map(({id,name})=>({id,name}))));
      pins.push(d.pinned());
      assert(isDeepStrictEqual(JSON.parse(pins[i]),expected));
    }
    await a.wizard('join',{invitation:smaller,organizer,confirm:true},400);
    assert(a.pinned()===pins[1]);
    await Promise.all(devices.map(d=>d.open()));
    await Promise.all(devices.map(d=>d.checkSession()));
    const connected=group=>wait('matching live neighbours',async()=>{
      const states=await Promise.all(group.map(d=>d.api()));
      return states.every((s,i)=>s.me===cards[devices.indexOf(group[i])].id&&s.members.length===3&&
        s.connected.length===group.length-1&&states.every(p=>p===s||s.connected.includes(p.me)));
    });
    await connected(devices);
    const {id:room}=await host.api('governance',{action:'create',name:'Walks',format:'board'});
    await wait('signed charter',async()=>(await Promise.all([a.api(),b.api()])).every(s=>
      s.governance.some(c=>c.id===room&&c.voters.length===3)));
    await host.stop();
    await connected([a,b]);
    await a.api('post',{room,content:'Meet at the bridge'});
    const note=await wait('post without founder',async()=>(await b.api()).events.find(e=>
      e.room===room&&e.author===cards[1].id&&e.content==='Meet at the bridge'));
    await a.stop();
    await connected([b]);
    await b.api('post',{room,parent:note.id,content:'See you there'});
    await a.launch('start');
    await a.checkSession();
    await connected([a,b]);
    const conversation=async d=>{
      const posts=(await d.api()).events.filter(e=>e.room===room);
      return posts.length===2&&posts.some(e=>e.id===note.id)&&posts.find(e=>
        e.parent===note.id&&e.author===cards[2].id&&e.content==='See you there')?.id;
    };
    const reply=await wait('reply after independent restart',()=>conversation(a));
    await host.launch();
    const saved=await host.wizard('status');
    assert(saved.self.id===organizer&&saved.contacts.length===2);
    // A genuine bind conflict must be reported. Once the competing local
    // service stops, a second explicit attempt in that wizard must work.
    const competing=createServer(s=>s.destroy());
    competing.listen(host.web,loopback);
    await once(competing,'listening');
    try{
      assert((await host.wizard('open',{},400)).error===portBusy);
      assert(host.pinned()===pins[0]);
    }finally{await close(competing);}
    await host.open();
    await host.checkSession();
    await connected(devices);
    await wait('identical conversation after founder rejoin',async()=>
      (await Promise.all(devices.map(conversation))).every(id=>id===reply));
    assert(devices.every((d,i)=>d.pinned()===pins[i]));
  });

test('a returning member can move, exchange a newer signed card and reconnect without rejoining',
  {timeout:45000},async t=>{
    const root=mkdtempSync(join(tmpdir(),'Common Room move '));
    const peers=[];
    t.after(async()=>{
      await Promise.all(peers.map(d=>d.stop()));
      rmSync(root,{recursive:true,force:true});
    });
    for(const name of ['River','Sage','Willow'])peers.push(await device(t,root,name));
    const [a,b]=peers;
    const [original,friend,outsider]=await Promise.all(peers.map(async d=>{
      await d.launch();
      return (await d.wizard('init',{name:d.name,host:loopback})).self;
    }));
    const invitation=await a.wizard('invite',{cards:[friend]});
    const joinGroup={invitation,organizer:original.id,confirm:true};
    for(const d of [a,b])await d.wizard('join',joinGroup);
    const pins=[a.pinned(),b.pinned()];
    await Promise.all([a.stop(),b.stop()]);
    const [next]=await reserve(t);
    await Promise.all([a.launch('setup',next.port),b.launch()]);
    const move={host:loopback,revision:original.revision,confirm:true};
    await a.wizard('move',move,403,{authorization:''});
    await a.wizard('move',{...move,confirm:false},400);
    await a.wizard('move',{...move,host:'192.0.2.1'},400);
    assert.deepEqual((await a.wizard('status')).self,original);
    const {self:card}=await a.wizard('move',move);
    assert.equal(card.port,next.port);
    assert.equal(card.revision,original.revision+1);
    for(const key of ['name','host','id','box','proof'])assert.equal(card[key],original[key]);
    await a.wizard('move',move,400);
    const {signature,revision,...unsigned}=card;
    for(const bad of [unsigned,outsider,{...card,port:original.port},original]){
      await b.wizard('inspectAddress',{card:bad},400);
      await b.wizard('address',{card:bad,confirm:true},400);
    }
    const review=await b.wizard('inspectAddress',{card});
    assert.deepEqual(review,{card,previous:{host:loopback,port:original.port}});
    await b.wizard('address',{card,confirm:false},400);
    assert.equal(b.pinned(),pins[1]);
    await b.wizard('address',{card,confirm:true});
    await b.wizard('address',{card,confirm:true},400);
    await b.wizard('join',joinGroup,400);
    assert.deepEqual(JSON.parse(b.pinned()),[card]);
    assert.equal(a.pinned(),pins[0]);
    await next.release();
    await Promise.all([a.open(),b.open()]);
    await wait('new address connection',async()=>
      (await a.api()).connected.includes(friend.id)&&(await b.api()).connected.includes(original.id));
  });
