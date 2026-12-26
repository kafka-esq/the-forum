import test from 'node:test';
import assert from 'node:assert/strict';
import { createPeer,newIdentity } from '../src/core.mjs';
import { createMemory,DAY } from '../src/memory.mjs';
import { createRecall,RECALL_LIMITS as limits } from '../src/recall.mjs';

const room='runs';
const token=i=>Buffer.alloc(16,i).toString('base64url');
async function line(count=4) {
  let time=8*DAY;
  const now=()=>time;
  const identities=await Promise.all(Array.from({length:count},newIdentity));
  const members=Object.freeze(identities.map(i=>i.id));
  const rooms=[{id:room,members}];
  const me=members[0];
  const sender=await createPeer({identity:identities.at(-1),rooms,send:()=>{},now:()=>0});
  const event=await sender.post(room,'A retained, signed post');
  const another=await sender.post(room,'Other post');
  const memory=createMemory({me,now});
  memory.track(event,0);
  memory.drop(memory.expiring());
  assert(!memory.has(event.id));
  const errors=[];
  const reader=await createPeer({identity:identities[0],rooms,now,wants:memory.wants,
    send:()=>{},onEvent:e=>memory.track(e),onError:e=>errors.push(e.message)});
  const queue=[], history=[];
  const nodes=members.map((id,i)=>{
    const neighbours=new Set([members[i-1],members[i+1]].filter(Boolean));
    const get=id=>i===0?reader.events().find(e=>e.id===id):
      i===count-1 && event.id===id?event:undefined;
    const recall=createRecall({me:id,members,neighbours,now,group:'test',get,
      lookup:id=>i===0?memory.get(id):undefined,
      deliver:(from,frame)=>{
        assert.equal(i,0,'relays never import events');
        return reader.receive(from,frame);
      },
      send(to,frame) {
        assert(neighbours.has(to));
        const item={from:id,to,frame};
        queue.push(item);
        history.push(item);
        return true;
      }
    });
    return {...recall,id,neighbours};
  });
  const advance=ms=>{time+=ms;for(const p of nodes)p.tick();};
  const step=async()=>{
    const {to,from,frame}=queue.shift();
    return nodes[members.indexOf(to)].receive(from,frame);
  };
  async function finish() {
    while(queue.length) {
      assert(history.length<=limits.hops*2);
      await step();
    }
  }
  return {nodes,history,queue,advance,step,finish,reader,memory,errors,event,another,
    request:()=>nodes[0].request(room,memory.act({action:'recall',id:event.id}))};
}

test('a deliberate request follows a single path back to the reader, preserving the original signature',async()=>{
  const {request,event,reader,queue,advance,finish,history,memory}=await line();
  assert.equal(request(),1);
  assert.equal(request(),0);
  advance(limits.grace-1);
  assert.equal(queue.length,0);
  advance(1);
  await finish();
  assert.equal(history.length,6);
  for (const [i,{from,to,frame}] of history.slice(0,3).entries()) {
    assert.deepEqual(Object.keys(frame).sort(),['id','left','token','type']);
    assert.equal(frame.id,event.id);
    assert.equal(frame.left,2-i);
    const reply=history[5-i];
    assert.equal(reply.from,to);
    assert.equal(reply.to,from);
    assert.equal(reply.frame.token,frame.token);
    assert.deepEqual(reply.frame.event,event);
  }
  assert.deepEqual(reader.events(),[event]);
  assert(memory.has(event.id));
});

test('direct repair cancels the pending walk and an isolated reader never queues one',async()=>{
  const {request,nodes,reader,event,history,advance}=await line();
  nodes[0].neighbours.clear();
  assert.equal(request(),0);
  nodes[0].neighbours.add(nodes[1].id);
  assert.equal(request(),1);
  await reader.receive(nodes[1].id,{type:'EVENT',room,event});
  advance(limits.grace);
  assert.deepEqual(reader.events(),[event]);
  assert.deepEqual(history,[]);
});

test('replies need an unexpired reverse path, matching ID and the expected next hop',async()=>{
  const {request,nodes,history,advance,event,another,reader,step,finish}=await line();
  const [a,b,c]=nodes;
  const unsolicited={type:'RECALL_REPLY',token:token(99),event};
  assert.equal(await a.receive(b.id,unsolicited),false);
  request();
  advance(limits.grace);
  const lookup=history[0].frame;
  await step();
  assert.equal(await b.receive(a.id,lookup),false);
  const reply={...unsolicited,token:lookup.token};
  assert.equal(await b.receive(a.id,reply),false);
  assert.equal(await b.receive(c.id,{...reply,event:another}),false);
  assert.equal(await b.receive(c.id,{...reply,event:{...event,extra:true}}),false);
  assert.equal(await a.receive(b.id,{...reply,event:{...event,room:'gear'}}),false);
  await finish();
  assert.deepEqual(reader.events(),[event]);
  assert.equal(await b.receive(c.id,reply),false);

  for (const disconnect of [true,false]) {
    const net=await line();
    net.request();
    net.advance(limits.grace);
    while(net.queue[0].frame.type==='RECALL') await net.step();
    if (disconnect) net.nodes[2].clear();
    else net.advance(limits.lifetime);
    assert.equal(await net.step(),false);
    assert.equal(net.queue.length,0);
    assert.deepEqual(net.reader.events(),[]);
  }
});

test('the normal post verifier rejects an invalid signature even on a valid path',async()=>{
  const {request,queue,step,advance,another,reader,errors}=await line();
  request();
  advance(limits.grace);
  while(queue[0].frame.type==='RECALL') await step();
  queue[0].frame.event={...queue[0].frame.event,signature:another.signature};
  while(queue.length) await step();
  assert.deepEqual(reader.events(),[]);
  assert.match(errors[0],/signature/);
});

test('lookups stop at their hop budget, bound incoming work and release capacity',async()=>{
  const {request,nodes,advance,history,reader,finish,event}=await line(limits.hops+2);
  request();
  advance(limits.grace);
  await finish();
  assert.equal(history.length,limits.hops);
  assert.deepEqual(reader.events(),[]);
  const relay=nodes[1], from=nodes[0].id;
  relay.clear();
  const q={type:'RECALL',id:event.id,left:2,token:token(0)};
  for(const left of [-1,1.5,limits.hops]) assert.equal(await relay.receive(from,{...q,left}),false);
  assert.equal(await relay.receive(nodes[3].id,q),false);
  assert.equal(await relay.receive(from,{...q,owner:from}),false);
  assert.equal(await relay.receive(from,{...q,token:'bad'}),false);
  for(let i=0;i<limits.inbound;i++) assert.equal(await relay.receive(from,{...q,token:token(i)}),true);
  assert.equal(await relay.receive(from,{...q,token:token(100)}),false);
  advance(limits.lifetime);
  assert.equal(await relay.receive(from,{...q,token:token(100)}),true);
});

test('a complete neighbourhood needs only direct repair, and a larger one bounds concurrent local IDs',()=>{
  const members=Object.freeze(Array.from({length:8},(_,i)=>Buffer.alloc(32,i).toString('base64url')));
  const [me,...others]=members;
  const neighbours=new Set(others),sent=[];
  const recall=createRecall({me,members,neighbours,lookup:()=>({room,author:others[1]}),
    get:()=>null,send:(id,frame)=>sent.push(frame),now:()=>0});
  const ids=Array.from({length:10},(_,i)=>Buffer.alloc(32,i+8).toString('base64url'));
  assert.equal(recall.request(room,ids),0);
  neighbours.delete(others[0]);
  assert.equal(recall.request('gear',ids),0);
  assert.equal(recall.request(room,ids),limits.local);
  assert.equal(recall.request(room,[ids.at(-1)]),0);
  assert.equal(sent.length,0);
});
