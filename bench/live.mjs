// A single host, separate on-disk devices, real timers and TLS sockets.
// All identities and capability links are temporary and stay out of the report.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { createSetup } from '../src/invitations.mjs';
import { archive } from '../src/private.mjs';
import { runPeer } from '../src/runtime.mjs';

const count=Number(process.argv[2]??36);
if(process.argv.length>3||!Number.isInteger(count)||count<30||count>60||count%2)
  throw Error('Use node bench/live.mjs with an even peer count from 30 to 60.');
const local='127.0.0.1', root=mkdtempSync(join(tmpdir(),'common-room-live-'));
const reserved=[], peers=[];
const start=performance.now();
const report={peers:count,node:process.version,platform:process.platform,ms:{}};
let last=start;
function mark(phase){
  const at=performance.now();
  report.ms[phase]=Math.round(at-last);
  last=at;
}

async function reserve(){
  const server=createServer(s=>s.destroy());
  reserved.push(server);
  server.listen(0,local);
  await once(server,'listening');
  return server.address().port;
}
const release=()=>Promise.all(reserved.map(s=>s.listening?new Promise(done=>s.close(done)):undefined));
async function until(label,check){
  const end=performance.now()+45000;
  do{
    const value=await check();
    if(value)return value;
    await pause(120);
  }while(performance.now()<end);
  throw Error('Timed out waiting for '+label+'.');
}
async function device(index){
  const home=join(root,'device-'+index), setup=createSetup(home);
  const webPort=await reserve();
  const card=await setup.init('Walker '+index,local,await reserve());
  let active,mail;
  async function open(){
    const {device,roster}=await setup.start();
    active=await runPeer({...device,roster,webPort});
    mail=archive(device.dir,device.keys,roster);
  }
  async function close(){
    if(active)await active.close();
    active=undefined;
  }
  async function api(route='state',body){
    const {origin,url}=active;
    const response=await fetch(origin+'/api/'+route,{
      method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
      headers:{origin,authorization:'Bearer '+url.split('#key=')[1],'content-type':'application/json',
        connection:'close'},signal:AbortSignal.timeout(15000),redirect:'error'
    });
    assert.equal(response.status,200,'Device '+index+' failed '+route);
    return response.json();
  }
  function journal(){
    const path=join(home,'device','events.jsonl');
    if(!existsSync(path))return [];
    return readFileSync(path,'utf8').trim().split('\n')
      .filter(Boolean).map(line=>JSON.parse(line).event);
  }
  return {card,id:card.id,setup,open,close,api,journal,policies:()=>mail.read().policies,online:online=>api('online',{online})};
}
const states=group=>Promise.all(group.map(p=>p.api()));
const allHave=(label,group,check)=>until(label,async()=>(await states(group)).every(check));
async function graph(group){
  // Require reciprocal public neighbours. A temporary private call cannot
  // masquerade as a public path. Polling can span a live route rotation.
  return until('a connected public graph',async()=>{
    const current=await states(group);
    const edges=new Map(current.map(s=>[s.me,new Set(s.neighbours)]));
    if(!current.every(s=>s.online&&s.neighbours.length>=2&&
        s.neighbours.every(id=>edges.get(id)?.has(s.me))))return;
    const seen=new Set([current[0].me]);
    for(const id of seen)for(const next of edges.get(id))seen.add(next);
    if(seen.size!==group.length)return;
    const degrees=current.map(s=>s.neighbours.length);
    return {members:seen.size,links:degrees.reduce((a,b)=>a+b,0)/2,maximumNeighbours:Math.max(...degrees)};
  });
}
const dm=(s,id)=>s.private.messages.find(m=>m.id===id);
const charter=s=>s.governance[0];
async function run(){
  for(let i=0;i<count;i++)peers.push(await device(i));
  const outage=peers.slice(0,Math.floor(count/4)), active=peers.slice(outage.length);
  const founder=peers[0], [candidate,relay]=active, sender=active.at(-1);
  const invite=await founder.setup.invite(peers.slice(1).map(p=>p.card));
  for(const p of peers)await p.setup.join(invite,founder.id);
  mark('prepareProfiles');
  await release();
  const started=await Promise.allSettled(peers.map(p=>p.open()));
  for(const result of started)if(result.status==='rejected')throw result.reason;
  report.initial=await graph(peers);
  mark('startAndConnect');

  const {id:board}=await founder.api('governance',{action:'create',name:'Walks',format:'board'});
  await allHave('the charter',peers,s=>charter(s)?.id===board&&charter(s).voters.length===count);
  const planned=[];
  async function post(p,room,parent=null){
    const content='Route note '+(planned.length+1);
    const expected={room,author:p.id,content,parent};
    planned.push(expected);
    await p.api('post',{room,content,parent});
    const event=p.journal().find(e=>e.content===content&&e.author===p.id);
    assert(event,'Missing local post after submission.');
    expected.id=event.id;
    return event.id;
  }
  // Check actual append-only journal entries, including duplicates, not just
  // the count rendered by a client. Only new, unexpired posts are used.
  async function converge(group,expected){
    return until('matching post journals',()=>group.every(p=>{
      const log=p.journal();
      assert(log.length<=expected.length,'Extra durable post detected.');
      if(log.length!==expected.length)return false;
      const rows=new Map(log.map(e=>[e.id,e]));
      return rows.size===log.length&&expected.every(e=>{
        const got=rows.get(e.id);
        return got&&got.author===e.author&&got.content===e.content&&got.room===e.room&&got.parent===e.parent;
      });
    }));
  }
  const topic=await post(founder,board);
  const firstNote=await post(candidate,'runs');
  await converge(peers,planned);
  mark('charterAndFirstPosts');

  // A coordinated majority controls its OWN attention only. Include the
  // volunteer who will restart. No vote or group event is derived from mutes.
  const quiet=active.slice(1,count/2+2);
  assert.equal(quiet.length,count/2+1);
  const mutedBy=new Set(quiet.map(p=>p.id));
  await Promise.all(quiet.map(p=>p.api('memory',{action:'mute',id:firstNote})));
  const checkMute=s=>{
    const muted=mutedBy.has(s.me);
    assert.deepEqual(s.memory.muted,muted?[{author:candidate.id,room:'runs'}]:[]);
    assert.equal(s.memory.feed.some(e=>e.id===firstNote),!muted);
    assert.equal(charter(s).voters.length,count);
  };
  const controlled=await states(peers);
  for(const s of controlled){
    checkMute(s);
    assert.equal(charter(s).leaders[0],founder.id);
    assert.equal(charter(s).proposals.length,0);
  }
  mark('coordinatedMute');

  const source=await candidate.api();
  const target=active.find(p=>p!==candidate&&!source.connected.includes(p.id));
  assert(target,'Expected a member outside the neighbour set.');
  const directText='Direct field note';
  const {id:direct}=await candidate.api('dm',{to:target.id,content:directText});
  await until('direct receipt',async()=>dm(await candidate.api(),direct)?.status==='delivered');
  const received=dm(await target.api(),direct);
  assert(received?.via===candidate.id&&received.content===directText,'Direct delivery mismatch.');
  mark('directWithReceipt');

  await relay.api('mailbox',{enabled:true,limit:64,approved:[],copies:1});
  await founder.api('mailbox',{enabled:false,limit:64,approved:[relay.id],copies:1});
  // Observe propagation via the sender's own authenticated snapshot. Do not
  // give the broker a policy or connection through a benchmark-only path.
  await until('volunteer and recipient consent',()=>{
    const policies=sender.policies();
    return policies[relay.id]?.enabled&&policies[founder.id]?.approved.includes(relay.id);
  });
  await Promise.all(outage.map(p=>p.online(false)));
  report.outage=await graph(active);
  assert((await states(outage)).every(s=>!s.online&&s.connected.length===0));
  mark('consentAndDisconnection');

  await Promise.all(active.slice(0,10).map((p,i)=>i%2?post(p,board,topic):post(p,'runs')));
  const during=planned.slice();
  await Promise.all(outage.map((p,i)=>i%2?post(p,board,topic):post(p,'runs')));
  await converge(active,during);
  for(const p of outage)assert.equal(p.journal().length,3);
  mark('writeAndPropagateWhileSplit');

  const {id:proposal}=await candidate.api('governance',{action:'propose',type:'leadership',
    community:board,value:[candidate.id]});
  await allHave('the leadership proposal',active,s=>charter(s).proposals[0]?.id===proposal);
  const half=count/2;
  const yes=p=>p.api('governance',{action:'vote',proposal,yes:true});
  await Promise.all(active.slice(1,half).map(yes));
  await allHave('half the votes without a handover',active,s=>{
    const c=charter(s),motion=c.proposals[0];
    return motion.yes===half&&motion.needed===half+1&&motion.status==='open'&&c.leaders[0]===founder.id;
  });
  await yes(active[half]);
  const elected=s=>charter(s).revision===proposal&&charter(s).leaders[0]===candidate.id;
  await allHave('the handover without the founder',active,elected);
  mark('offlineFounderElection');

  const viaText='Offline field note';
  const {id:via}=await sender.api('dm',{to:founder.id,content:viaText});
  await until('authorized deposit',async()=>dm(await sender.api(),via)?.status==='stored');
  assert.equal((await relay.api()).private.mailbox.count,1);
  await sender.online(false);
  await relay.close();
  await relay.open();
  assert.equal((await relay.api()).private.mailbox.count,1);
  await founder.online(true);
  await until('pickup while sender offline',async()=>dm(await founder.api(),via)?.via===relay.id);
  await until('mailbox cleanup',async()=>(await relay.api()).private.mailbox.count===0);
  assert.equal((await sender.api()).online,false);
  mark('depositRestartAndPickup');
  await sender.online(true);
  await until('returned receipt',async()=>dm(await sender.api(),via)?.status==='delivered');
  mark('returnReceipt');

  await Promise.all(outage.slice(1).map(p=>p.online(true)));
  report.recovered=await graph(peers);
  await converge(peers,planned);
  await allHave('unanimous leadership state',peers,elected);
  mark('remainingRejoinsAndConvergence');
  const final=await states(peers);
  for(const s of final){
    assert.equal(s.private.mailbox.count,0);
    assert.equal(s.events.length,planned.length);
    for(const [id,to,from,content] of [[via,founder,sender,viaText],[direct,target,candidate,directText]]){
      const messages=s.private.messages.filter(m=>m.id===id);
      if(s.me===to.id||s.me===from.id){
        assert.equal(messages.length,1);
        assert(messages[0].content===content&&messages[0].status===(s.me===to.id?'received':'delivered'));
      }else assert(!messages.length&&!JSON.stringify(s).includes(content),'Unexpected private text in a bystander view.');
    }
  }
  for(const s of final)checkMute(s);
  assert(final.every(s=>s.events.some(e=>e.author===candidate.id&&e.id!==firstNote)));
  report.personal={mutedBy:quiet.length,eligibleAfterMute:charter(final[0]).voters.length,
    visibleTo:final.filter(s=>s.memory.feed.some(e=>e.id===firstNote)).length,
    journalsWithOriginal:peers.filter(p=>p.journal().some(e=>e.id===firstNote)).length};
  const logs=peers.map(p=>p.journal());
  const remoteCopies=logs.reduce((n,log,i)=>n+log.filter(e=>e.author!==peers[i].id).length,0);
  const duplicates=logs.reduce((n,log)=>n+log.length-new Set(log.map(e=>e.id)).size,0);
  const messages=final.flatMap(s=>s.private.messages);
  report.posts={chat:planned.filter(p=>p.room==='runs').length,board:planned.filter(p=>p.room===board).length,
    writtenOffline:outage.length,total:planned.length,remoteCopies,
    expectedRemoteCopies:planned.length*(count-1),duplicateStores:duplicates};
  report.governance={halfBlocked:half,threshold:half+1,agreed:final.filter(elected).length};
  report.mail={directDelivered:messages.filter(m=>m.id===direct&&m.status==='received').length,
    relayedDelivered:messages.filter(m=>m.id===via&&m.status==='received').length,
    receipts:messages.filter(m=>m.status==='delivered').length,relayRestarts:1,
    remainingCopies:final.reduce((n,s)=>n+s.private.mailbox.count,0)};
  report.ms.totalBeforeCleanup=Math.round(performance.now()-start);
}
try{
  await run();
}finally{
  await release();
  const results=await Promise.allSettled(peers.map(p=>p.close()));
  rmSync(root,{recursive:true,force:true});
  assert(results.every(r=>r.status==='fulfilled'),'One or more live peers failed to close.');
}
console.log(JSON.stringify(report,null,2));
