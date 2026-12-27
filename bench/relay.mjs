// npm run build:web && node bench/relay.mjs [pairs]
// Synthetic users, fixed hello clock and automated approvals. Real peer engines,
// local HTTP, signatures and encrypted relay. No external target or real users.
import assert from 'node:assert/strict';
import { Agent, request } from 'node:http';
import { setTimeout as pause } from 'node:timers/promises';
import nacl from 'tweetnacl';
import { createSiteLink, relayInventory } from '../src/site-link.mjs';
import { createPeer, newIdentity, relayEncode } from '../src/core.mjs';
import { openMeeting } from '../src/meet-server.mjs';

const pairs=Number(process.argv[2]??1000), width=10;
if(process.argv.length>3||!Number.isInteger(pairs)||pairs<width||pairs>5000||pairs%width)
  throw Error('Use a multiple of 10 between 10 and 5000.');
const app=await openMeeting({port:0,relay:true});
const host='127.0.0.1', port=app.server.address().port, origin=app.address;
const agent=new Agent({keepAlive:true,maxSockets:6*width});
const report={node:process.version,host,pairs,width,sessions:0,reconnected:0,
  signedPosts:0,converged:0,successfulPosts:0};
const startTime=Date.now();
function post(row,signal) {
  return new Promise((resolve,reject)=>{
    const req=request({host,port,agent,method:'POST',path:'/relay',signal,
      headers:{origin,'content-type':'application/json'}},async res=>{
      try {
        let text='';
        for await(const chunk of res)text+=chunk;
        resolve({status:res.statusCode,data:text?JSON.parse(text).data:null});
      } catch(error) { reject(error); }
    });
    req.on('error',reject);
    req.end(JSON.stringify(row));
  });
}
async function exchange(row,signal) {
  const {status,data}=await post(row,signal);
  assert.equal(status,200);
  report.successfulPosts++;
  return data;
}

async function waitFor(test) {
  const deadline=performance.now()+10000;
  while(!test()){
    if(performance.now()>deadline)throw Error('Timed out waiting for the two journals to match or relay slots to drain.');
    await pause(5);
  }
}
async function run(index){
  const ids=await Promise.all([newIdentity(),newIdentity()]);
  const boxes=ids.map(()=>nacl.box.keyPair());
  const people=ids.map(({id},i)=>({id,box:relayEncode(boxes[i].publicKey)}));
  const room=relayEncode(nacl.randomBytes(32)),rooms=[{id:room,members:ids.map(x=>x.id)}];
  let links=[],binding,ready,errors=[];
  const engines=await Promise.all(ids.map((identity,i)=>createPeer({
    identity,rooms,send:(_,frame)=>links[i]?.send(frame),onError:e=>errors.push(e)
  })));
  const expected=[];
  async function write(side,label,parent=null){
    const post=await engines[side].post(room,'Trial '+index+' '+label,parent);
    expected.push(post.id);report.signedPosts++;
    return post;
  }
  function disconnect(){
    for(const link of links)link.close();
    links=[];
  }
  async function settled(){
    await waitFor(()=>{
      if(errors.length)throw errors[0];
      for(const link of links)assert.equal(link.info().status,'connected');
      return ready.every(Boolean)&&engines.every(e=>e.events(room).length>=expected.length);
    });
    for(const e of engines)assert.deepEqual(e.events(room).map(x=>x.id).sort(),[...expected].sort());
  }
  async function connect(){
    ready=[false,false];
    const pages=people.map((_,i)=>relayInventory(frame=>links[i].send(frame)));
    const receiving=[null,null];
    links=people.map((me,i)=>createSiteLink({
      me,peer:people[1-i],room,secret:boxes[i].secretKey,nacl,origin,exchange,
      signal:new AbortController().signal,now:()=>startTime,
      onFrame:async frame=>{
        if(!ready[i]){
          assert.deepEqual(frame,{type:'READY',binding,room,resume:1});
          ready[i]=true;
          pages[i].start(engines[i],[room]);
          return;
        }
        if(frame.type==='NEXT')return assert.ok(pages[i].next(frame));
        assert.ok(await engines[i].receive(people[1-i].id,frame));
        if(frame.type==='HAVE'&&frame.page!==undefined)receiving[i]=frame;
        if(receiving[i]?.ids.every(id=>engines[i].get(id))){
          assert.ok(links[i].send({type:'NEXT',room,page:receiving[i].page}));
          receiving[i]=null;
        }
      }
    }));
    await Promise.all(links.map(l=>l.start()));
    const current=links[0].info().binding;
    assert.ok(current);assert.notEqual(current,binding);
    assert.equal(current,links[1].info().binding);
    binding=current;
    for(const link of links)assert.ok(link.send({type:'READY',binding,room,resume:1}));
    await settled();report.sessions++;
  }
  try{
    await write(0,'first');
    const root=await write(1,'second');
    await connect();
    await write(0,'reply',root.id);
    await settled();
    if(index%5===0){
      disconnect();
      await write(1,'offline');
      await connect();report.reconnected++;
    }
    report.converged++;
  }finally{disconnect();}
}
try{
  for(let n=0;n<pairs;n+=width){
    await Promise.all(Array.from({length:width},(_,i)=>run(n+i)));
    await waitFor(()=>app.pending()===0);
  }
  assert.equal(report.converged,pairs);
  assert.equal(report.reconnected,pairs/5);
  console.log(JSON.stringify({...report,waiting:app.pending(),elapsedMs:Date.now()-startTime}));
}finally{
  agent.destroy();
  await app.close();
}
