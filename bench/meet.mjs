// npm run build:web && node bench/meet.mjs [pairs]
// Synthetic choices and descriptions, real carrier encryption and loopback HTTP.
// No browser, media, WebRTC channel, outside target or saved contact material.
import assert from 'node:assert/strict';
import { Agent, request } from 'node:http';
import { setTimeout as pause } from 'node:timers/promises';
import nacl from 'tweetnacl';
import { exchangeMeeting } from '../src/meet.mjs';
import { openMeeting } from '../src/meet-server.mjs';

const pairs=Number(process.argv[2]??1000), width=20;
if(process.argv.length>3||!Number.isInteger(pairs)||pairs<width||pairs>5000||pairs%width)
  throw Error('Use node bench/meet.mjs with a multiple of 20 from 20 to 5000.');
const app=await openMeeting({port:0,maxWaiting:width,maxPerIp:width});
const host='127.0.0.1', port=app.server.address().port, origin=app.address;
const agent=new Agent({keepAlive:true,maxSockets:2*width+2});
const report={node:process.version,host,pairs,matched:0,aborted:0,refusedAtLimit:0,
  successfulPosts:0,waitingLimit:width,peakWaiting:0};
const random=size=>Buffer.from(nacl.randomBytes(size)).toString('base64url');

function post(row,signal) {
  return new Promise((resolve,reject)=>{
    const req=request({host,port,agent,method:'POST',path:'/meet',signal,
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
async function waiting(count) {
  const end=performance.now()+5000;
  while(app.pending()!==count&&performance.now()<end)await pause(2);
  assert.equal(app.pending(),count);
  report.peakWaiting=Math.max(report.peakWaiting,count);
}

function contacts(index) {
  const people=Array.from({length:2},()=>{
    const box=nacl.box.keyPair();
    return {me:{id:random(32),box:Buffer.from(box.publicKey).toString('base64url')},secret:box.secretKey};
  });
  const room=index%2?random(32):'', prefix=room?'CR2.g':'CR2.p';
  // Exercise the maximum padded offer on every fifth pair.
  const offer=prefix+random(index%5?3000:24000), reply=prefix+random(2700);
  // Each call represents one explicit choice to connect. Freeze the time
  // window so a slow run crossing a five-minute boundary is reproducible.
  return (side,signal)=>exchangeMeeting({...people[side],peer:people[1-side].me,
    signal,nacl,room,origin,exchange,now:()=>1800000000000,
    offer:()=>offer,
    answer(code){assert(code===offer,'Wrong offer');return reply;},
    accept(code){assert(code===reply,'Wrong answer');report.matched++;}
  });
}

const start=performance.now();
try {
  assert.equal(app.server.address().address,host);
  for(let offset=0;offset<pairs;offset+=width) {
    const wave=Array.from({length:width},(_,i)=>contacts(offset+i));
    const stop=new AbortController(), signal=AbortSignal.timeout(15000);
    // Only one person in each pair has opted in. Nothing can match yet.
    const first=wave[0](0,AbortSignal.any([signal,stop.signal]));
    const others=wave.slice(1).map(select=>select(0,signal));
    await waiting(width);
    assert.equal(report.matched,offset);
    const extra=await post({slot:random(32),side:0,data:random(72)},signal);
    assert.equal(extra.status,429);
    report.refusedAtLimit++;
    stop.abort();
    await assert.rejects(first,{name:'AbortError'});
    report.aborted++;
    await waiting(width-1);
    // A fresh choice by the cancelling participant must reclaim the slot.
    const retry=wave[0](0,signal);
    await waiting(width);
    await Promise.all([retry,...others,...wave.map(select=>select(1,signal))]);
    assert.equal(report.matched,offset+width);
    assert.equal(app.pending(),0);
  }
  assert.equal(report.successfulPosts,pairs*6);
  report.waiting=app.pending();
  report.ms=Math.round(performance.now()-start);
} finally {
  agent.destroy();
  await app.close();
}
console.log(JSON.stringify(report,null,2));
