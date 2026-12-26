// Mixed system scenario. Production peer modules on virtual links and a clock.
// node bench/system.mjs [number of 30-person communities] [seed] > report.json
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGovernance } from '../src/governance.mjs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { newIdentity, createPeer } from '../src/core.mjs';
import { loadKeys } from '../src/private.mjs';
import { createMailbox } from '../src/mailbox.mjs';
import { createMemory, DAY } from '../src/memory.mjs';
import { createSpaces } from '../src/spaces.mjs';
import { createPlan, createRoutes } from '../src/routing.mjs';

const groups = Number(process.argv[2] ?? 100), seed = Number(process.argv[3] ?? 42);
assert(Number.isSafeInteger(groups) && groups > 0);
assert(Number.isSafeInteger(seed) && seed > 0 && seed <= 0xffffffff);
const width = 30, half = width / 2;
const report = {
  seed, groups, people:groups*width, days:16,
  network:{splits:0,leaves:0,returns:0,failedProbes:0,temporaryLinks:0,maxNeighbours:0,
    maxQueue:0,frames:{}},
  posts:{new:0,offline:0,duplicateChecks:0,roomsCreated:0,roomsVerified:0,
    alteredRoomsRejected:0,convergedBeforeExpiry:0,uniqueBeforeExpiry:0,
    signedCopiesBeforeExpiry:0,finalCopies:0},
  memory:{trusts:0,revocations:0,opens:0,returns:0,saves:0,hidden:0,evictions:0,
    firstRecallMiss:0,firstRecallHit:0,recoveredAfterReply:0,feedAfterReply:0,savedAtEnd:0},
  mail:{direct:0,offlineDelivered:0,mailboxDeposits:0,heldAfterReceipt:0,expired:0,
    quotaRefusals:0,unapprovedDeposits:0,restarts:0,receiptsReturned:0},
  government:{models:{representative:0,direct:0,council:0,founder:0},
    observerVotesRejected:0,admissions:0,alteredChartersRejected:0,halfVotesBlocked:0,duplicateVotesIgnored:0,
    changesRatified:0,staleVotesRejected:0,replicasAgreed:0}
};
const {network,posts,memory,mail,government} = report;
let state = seed;
function rand(n) {
  state = (Math.imul(1664525,state) + 1013904223) >>> 0;
  return Math.floor(n * state / 2**32);
}
const choose = list => list[rand(list.length)];

async function community(number,root) {
  state = (seed + Math.imul(0x9e3779b1,number)) >>> 0;
  let time = 1_800_000_000_000, divided = false;
  const now = () => time;
  const identities = await Promise.all(Array.from({length:width},newIdentity));
  identities.sort((a,b)=>a.id<b.id?-1:1);
  // Assign roles independently of position in the permanent ring.
  for (let i=width-1;i>0;i--) {
    const j = rand(i+1);
    [identities[i],identities[j]] = [identities[j],identities[i]];
  }
  const members = Object.freeze(identities.map(k=>k.id));
  const plan = createPlan(members,'system/'+seed+'/'+number);
  const people = identities.map((identity,i)=>{
    const dir = join(root,String(i));
    mkdirSync(dir,{mode:0o700});
    return {identity,dir,i,id:identity.id,keys:loadKeys(dir,identity),online:true,
      routes:createRoutes(plan,identity.id),connected:new Set(),near:new Set()};
  });
  const roster = people.map(({id,keys})=>({id,box:keys.box,proof:keys.proof}));
  const nodes = new Map(people.map(p=>[p.id,p]));
  const [founder,reader,host,backup,volunteer,challenger] = people;
  const queue = [];
  const reachable = (a,b) => a.online && b.online && (!divided || (a.i<half)===(b.i<half));
  const packet = (p,id,f) => {
    const other = nodes.get(id);
    if (!p.connected.has(id) || !reachable(p,other)) return false;
    if (!f.type.startsWith('MAIL')) assert(p.near.has(id));
    network.frames[f.type] = (network.frames[f.type]??0)+1;
    const bytes = JSON.stringify(f);
    assert(!bytes.includes('PRIVATE-PROBE-'));
    if (f.type==='MAIL_REFUSED') mail.quotaRefusals++;
    if (f.type==='MAIL' && other===volunteer && f.envelope.to!==volunteer.id)
      mail.unapprovedDeposits++;
    queue.push([p,other,JSON.parse(bytes)]);
    return true;
  };
  function link(a,b,temporary) {
    if (a.connected.has(b.id)||!reachable(a,b)) return;
    if (temporary) network.temporaryLinks++;
    a.connected.add(b.id); b.connected.add(a.id);
    a.box.sync(b.id); b.box.sync(a.id);
  }
  function declare(p,d,source=null) {
    if (!d) return;
    posts.roomsVerified++;
    p.peer.addRoom(p.spaces.rooms.find(room=>room.id===d.id));
    for (const id of p.near) {
      if (id!==source) packet(p,id,{type:'ROOM',descriptor:d});
      p.peer.sync(id,d.id);
    }
  }
  async function drain() {
    // Iterating an expanding queue preserves each link's order.
    for (let k=0;k<queue.length;k++) {
      assert(k < 150000,'traffic did not settle');
      network.maxQueue = Math.max(network.maxQueue,queue.length-k);
      const [a,b,f] = queue[k];
      if (!f) { link(a,b,true); continue; }
      if (!reachable(a,b)||!a.connected.has(b.id)) continue;
      if (f.type.startsWith('MAIL')) b.box.receive(a.id,f);
      else if (f.type==='ROOM') declare(b,b.spaces.accept(f.descriptor),a.id);
      else if (f.type==='GOV_HAVE') {
        const missing=f.ids.filter(id=>!b.gov.has(id));
        if (missing.length) packet(b,a.id,{type:'GOV_WANT',ids:missing});
      } else if (f.type==='GOV_WANT') {
        for (const id of f.ids) packet(b,a.id,{type:'GOV_RECORD',record:b.gov.get(id)});
      } else if (f.type==='GOV_RECORD') {
        if (await b.gov.accept(f.record)) announce(b,f.record,a.id);
      } else if (f.type==='GOV_SYNC') {
        if (b.gov.get(f.room)?.action==='create') await b.peer.sync(a.id,f.room);
      } else assert(await b.peer.receive(a.id,f));
    }
    queue.length = 0;
  }

  async function boot(p,restart=false) {
    const signed = restart ? p.peer.events() : [];
    const checkpoint = restart ? JSON.parse(JSON.stringify(p.mem.checkpoint())) : null;
    p.spaces = createSpaces({...p,roster});
    await startGovernment(p,restart);
    for (const charter of p.gov.view()) p.spaces.rooms.push({id:charter.id,members});
    p.mem = createMemory({me:p.id,now,initial:checkpoint});
    p.peer = await createPeer({
      identity:p.identity,rooms:p.spaces.rooms,now,initial:signed,wants:p.mem.wants,
      neighbours:()=>p.near,send:(id,f)=>packet(p,id,f),onError:err=>{throw err;},
      onEvent(e) {
        p.mem.track(e);
        if (e.parent) p.peer.request(e.room,p.mem.context(e.id));
      }
    });
    for (const event of p.peer.events()) p.mem.track(event,p.mem.get(event.id).received);
    p.box = createMailbox({
      ...p,roster,now,request:id=>queue.push([p,nodes.get(id),null]),
      send:(id,f)=>packet(p,id,f)
    });
  }

  function unplug(p,on) {
    if (p.online===on) return;
    if (on) network.returns++;
    else network.leaves++;
    p.online=on;
  }
  async function rewire() {
    assert.equal(queue.length,0);
    for (const p of people) {
      p.connected.clear(); p.near.clear(); p.routes.reset();
    }
    // Virtual dial attempts get an immediate answer. Bypass unreachable members
    // by exercising the public routing planner's normal failure handling.
    for (const p of people) if (p.online) {
      let retry = true;
      while (retry) {
        retry = false;
        for (const id of p.routes.targets(time,p.near)) {
          const other = nodes.get(id);
          if (reachable(p,other)) {
            p.near.add(id); other.near.add(p.id);
          } else {
            p.routes.failed(id,time);
            network.failedProbes++;
            retry=true;
          }
        }
      }
      assert(p.near.size>0);
    }
    for (const p of people) if (p.online) {
      network.maxNeighbours=Math.max(network.maxNeighbours,p.near.size);
      for (const id of p.near) {
        link(p,nodes.get(id),false);
        for (const descriptor of p.spaces.descriptors()) packet(p,id,{type:'ROOM',descriptor});
        const inventory = p.gov.records().map(r=>r.id);
        for (let k=0;k<inventory.length;k+=128)
          packet(p,id,{type:'GOV_HAVE',ids:inventory.slice(k,k+128)});
        await p.peer.sync(id);
      }
    }
    await drain();
  }
  async function advance(ms) {
    time+=ms;
    for (const p of people) {
      if (p.online) {
        p.box.tick();
        if (ms>=5000) p.box.retry();
      } else p.box.sweep();
      if (ms>=DAY) {
        const ids = p.mem.expiring();
        p.mem.drop(ids); p.peer.evict(ids);
        memory.evictions+=ids.length;
      }
    }
    await drain();
  }

  const body = (p,id) => p.box.view().messages.find(m=>m.id===id);
  const held = p => p.box.view().mailbox.count;
  const isHeld = (p,n) => assert.equal(held(p),n);
  const originals = [];
  async function write(p,room,text,parent=null) {
    const event=await p.peer.post(room,text,parent);
    originals.push(event);
    posts.new++;
    if (!p.online) posts.offline++;
    return event.id;
  }
  function remember(p,action,id) {
    const ids = p.mem.act({action,id});
    if (ids.length) p.peer.request(p.mem.get(id).room,ids);
    if (action!=='recall') memory[({trust:'trusts',untrust:'revocations',open:'opens',save:'saves',hide:'hidden'})[action]]++;
  }

  async function startGovernment(p,restart) {
    const initial = restart ? JSON.parse(JSON.stringify(p.gov.records())) : [];
    p.gov = await createGovernance({identity:p.identity,members,initial});
  }
  // Mirror the live runtime's record inventories over the virtual links.
  function announce(p,record,source=null) {
    if (record.action==='create') p.peer.addRoom({id:record.id,members});
    for (const id of p.near) {
      if (id!==source) packet(p,id,{type:'GOV_HAVE',ids:[record.id]});
      if (record.action==='create') packet(p,id,{type:'GOV_SYNC',room:record.id});
    }
  }
  async function act(p,body) {
    const record=await p.gov.act(body);
    announce(p,record);
    return record;
  }
  const local = p=>p.gov.view()[0];
  const vote = (p,proposal,yes=true)=>act(p,{action:'vote',proposal,yes});
  const propose = (p,type,value,leaders)=>act(p,{action:'propose',type,value,leaders,community:charter.id});

  for (const p of people) await boot(p);
  await rewire();
  const board = founder.spaces.create('Local events '+number,'board');
  const chat = reader.spaces.create('Check-ins '+number,'chat');
  posts.roomsCreated+=2;
  declare(founder,board);
  declare(reader,chat);
  await drain();
  for (const p of people) {
    assert.equal(p.spaces.rooms.find(r=>r.id===board.id).format,'board');
    assert.equal(p.spaces.rooms.find(r=>r.id===chat.id).format,'chat');
  }
  assert.throws(()=>volunteer.spaces.accept({...board,format:'chat'}));
  posts.alteredRoomsRejected++;
  const model = ['representative','direct','council','founder'][number%4];
  government.models[model]++;
  const observer = people.at(-1);
  const charter = await act(founder,{action:'create',name:'Shared club '+number,
    format:'board',model,voters:members.slice(0,-1),
    leaders:model==='council'?[founder.id,reader.id]:undefined});
  assert.equal(await volunteer.gov.accept({...charter,name:'Altered'}),false);
  government.alteredChartersRejected++;
  await drain();
  for (const p of people) assert.equal(local(p).id, charter.id);
  // Observers may apply but cannot vote themselves into the electorate.
  await act(observer,{action:'apply',community:charter.id});
  await drain();
  const admission = await propose(founder,'admit',observer.id);
  await drain();
  await assert.rejects(vote(observer,admission.id),/electorate/);
  government.observerVotesRejected++;
  for (const p of people.slice(1,half)) await vote(p,admission.id);
  await drain();
  for (const p of people) assert.equal(local(p).voters.length,width);
  government.admissions++;

  const guide = await write(founder,charter.id,'Emergency contacts');
  const quiet = await write(challenger,board.id,'Lost keys');
  const news = await write(founder,chat.id,'Anyone online?');
  const story = await write(reader,board.id,'Saturday plans');
  const answer = await write(reader,chat.id,'Hello');
  await drain();
  for (const p of people) {
    if (p!==founder) {
      remember(p,'trust',guide);
      const feed=p.mem.view().feed;
      assert(feed.find(c=>c.id===guide).trusted);
      assert(!feed.find(c=>c.id===news).trusted);
    }
    if (p.i%5===0) remember(p,'save',guide);
    if (p.i%5===1) remember(p,'open',story);
    if (p.i%5===2) remember(p,'hide',news);
  }
  await drain();

  for (const q of [host,backup,volunteer])
    q.box.configure({enabled:true,limit:32,approved:[]});
  reader.box.configure({enabled:false,limit:32,approved:[host.id,backup.id],copies:2});
  await drain();
  // Every device sends one private message around a permutation. Direct links
  // opened by the mailbox are distinct from the sparse public overlay.
  const direct = people.map(p=>{
    const to = people[(p.i+half)%width];
    const text = 'PRIVATE-PROBE-direct-'+p.i;
    return {p,to,text,id:p.box.post(to.id,text)};
  });
  await drain();
  for (const {p,to,text,id} of direct) {
    assert.equal(body(p,id).status,'delivered');
    assert.equal(body(to,id).via,p.id);
    assert.equal(body(to,id).content,text);
    mail.direct++;
  }

  // Several people disconnect and write posts locally. One relay restarts
  // from its encrypted archive.
  const away = [reader,...people.slice(6).filter(()=>rand(4)===0)];
  for (const p of away) unplug(p,false);
  await rewire();
  for (const p of away) await write(p,chat.id,'Checking in while offline',answer);
  const secret = 'PRIVATE-PROBE-offline-'+number;
  const deposit = founder.box.post(reader.id,secret);
  await write(challenger,board.id,'Saturday at ten',story);
  await drain();
  await advance(1000);
  for (const q of [host,backup]) {
    isHeld(q,1);
    assert(!readFileSync(join(q.dir,'mail.enc')).includes(secret));
    assert(!body(q,deposit));
    mail.mailboxDeposits++;
  }
  assert.equal(body(founder,deposit).copies,2);
  isHeld(volunteer,0);
  unplug(host,false);
  await boot(host,true);
  isHeld(host,1);
  mail.restarts++;
  unplug(host,true);
  unplug(founder,false);
  for (const p of away) unplug(p,true);
  await rewire();
  await advance(6000);
  assert.equal(body(reader,deposit).content,secret);
  assert([host,backup].some(q=>q.id===body(reader,deposit).via));
  assert.equal(reader.box.view().messages.filter(m=>m.id===deposit).length,1);
  for (const q of [host,backup]) {
    mail.heldAfterReceipt+=held(q);
    isHeld(q,0);
  }
  unplug(reader,false);
  unplug(founder,true);
  await rewire();
  await advance(6000);
  assert.equal(body(founder,deposit).status,'delivered');
  mail.offlineDelivered++;
  mail.receiptsReturned++;
  unplug(reader,true);
  await rewire();
  await advance(DAY);

  // A 50:50 split carries genuine posts and ballots. Each half still has
  // independent chat while a common roster prevents a half from ruling.
  divided=true; network.splits++;
  await rewire();
  const left = await write(founder,chat.id,'West path',news);
  const right = await write(people[half],board.id,'East path',story);
  await drain();
  for (const p of people) {
    assert.equal(p.mem.has(left),p.i<half);
    assert.equal(p.mem.has(right),p.i>=half);
    if (p.i%5===1) { remember(p,'open',story); memory.returns++; }
  }
  // Each half endorses a different leader. The founder backs an ally.
  const east = people[half], west = founder;
  function nominate(proposer,person,partner) {
    const leaders = model==='council' ? [person.id,partner.id] : [person.id];
    return model==='direct'
      ? propose(proposer,'model','representative',leaders)
      : propose(proposer,'leadership',leaders);
  }
  const minority = await nominate(west,volunteer,backup);
  const replacement = await nominate(east,east,people[half+1]);
  await drain();
  const ballots = await Promise.all(people.filter(p=>p!==east && p!==west)
    .map(p=>vote(p,p.i<half?minority.id:replacement.id)));
  await drain();
  for (const p of people) {
    const c=local(p);
    assert.equal(c.revision,admission.id);
    const open=c.proposals.filter(m=>m.status==='open');
    assert.equal(open.length,1);
    assert.equal(open[0].yes,half);
  }
  government.halfVotesBlocked+=2;
  for (const b of ballots) {
    const replica = nodes.get(b.author);
    assert.equal(await replica.gov.accept(b),false);
    government.duplicateVotesIgnored++;
  }
  divided=false;
  await rewire();
  for (const p of people) {
    const c=local(p);
    assert.equal(c.revision,admission.id);
    assert.equal(c.proposals.filter(m=>m.status==='open').length,2);
  }
  await vote(east,minority.id,false);
  await vote(reader,replacement.id);
  await drain();
  for (const p of people) {
    const c=local(p);
    assert.equal(c.revision,replacement.id);
    assert.deepEqual(c.leaders,model==='council'?[east.id,people[half+1].id].sort():[east.id]);
    government.replicasAgreed++;
  }
  government.changesRatified++;
  await assert.rejects(vote(people[half+1],minority.id));
  government.staleVotesRejected++;
  // Publish a notice from the new steward alongside the original founder's post.
  const notice=await propose(east,'notice','East path open');
  await drain();
  if (model==='council') {
    for (const p of people) assert.equal(local(p).notice,'');
    await vote(people[half+1],notice.id);
    await drain();
  }
  for (const p of people) assert.equal(local(p).notice,'East path open');
  for (const p of people) {
    assert(p.mem.has(left)&&p.mem.has(right));
    const history=p.peer.events();
    assert.equal(history.length,originals.length);
    assert(originals.every(e=>history.some(copy=>copy.id===e.id && copy.signature===e.signature)));
    posts.signedCopiesBeforeExpiry+=history.length;
    assert(!JSON.stringify(p.mem.view()).includes('PRIVATE-PROBE-'));
    if (p.i%5===2) assert(!p.mem.view().feed.some(c=>c.id===news));
    if (p!==founder) remember(p,'untrust',guide);
    assert.equal(p.mem.view().trusted.length,0);
    const via = [...p.near][0];
    assert(await p.peer.receive(via,{type:'EVENT',room:charter.id,event:originals[0]}));
    assert.equal(p.peer.events().length,history.length);
    posts.duplicateChecks++;
  }
  posts.convergedBeforeExpiry++;
  posts.uniqueBeforeExpiry+=originals.length;

  // An unreachable recipient with one full mailbox. The other host may hold
  // an envelope only until expiry. No unauthorized host may absorb the excess.
  backup.box.configure({enabled:true,limit:0,approved:[]});
  await drain();
  unplug(reader,false);
  await rewire();
  const expires = founder.box.post(reader.id,'PRIVATE-PROBE-expiry');
  await drain();
  await advance(1000);
  assert.equal(body(founder,expires).copies,1);
  isHeld(host,1); isHeld(backup,0); isHeld(volunteer,0);
  mail.mailboxDeposits++;
  await advance(7*DAY);
  isHeld(host,0);
  assert.equal(body(founder,expires).status,'expired');
  mail.expired++;
  unplug(reader,true);
  await rewire();
  assert(!body(reader,expires));

  // One cold reader tries an isolated topic with no adjacent copy, another
  // has the author as a neighbour. Only a later reply triggers bulk repair.
  for (const p of people) assert.equal(p.mem.has(quiet),p===challenger);
  const cold = choose(people.filter(p=>p!==challenger&&!p.near.has(challenger.id)));
  const warm = nodes.get(choose([...challenger.near]));
  remember(cold,'recall',quiet);
  await drain();
  assert(!cold.mem.has(quiet));
  memory.firstRecallMiss++;
  remember(warm,'recall',quiet);
  await drain();
  assert(warm.mem.has(quiet));
  memory.firstRecallHit++;
  await advance(180000);
  await write(warm,board.id,'Found the keys',quiet);
  await drain();
  for (const p of people) {
    if (p.mem.has(quiet) && p!==warm && p!==challenger) memory.recoveredAfterReply++;
    if (p.mem.view().feed.slice(0,5).some(c=>c.id===quiet)) memory.feedAfterReply++;
  }
  await advance(8*DAY);
  for (const p of people) {
    assert.equal(local(p).revision,replacement.id);
    if (p.i%5===0) {
      assert(p.mem.has(guide));
      memory.savedAtEnd++;
    }
    if (p.i%5===1) assert(p.mem.has(story));
    for (const e of originals.filter(e=>e.author===p.id)) assert(p.mem.has(e.id));
    assert(!body(p,expires)||p===founder);
    assert(!readFileSync(join(p.dir,'mail.enc')).includes('PRIVATE-PROBE-'));
    posts.finalCopies+=p.peer.events().length;
  }
}
// Each group is independent. Limit parallel workers so the test also runs on
// modest hardware. Work allocation never changes the group's random choices.
if (isMainThread) {
  const count = Math.min(groups,4,availableParallelism());
  function merge(total,row) {
    for (const [key,value] of Object.entries(row)) {
      if (typeof value==='object') merge(total[key]??={},value);
      else if (key.startsWith('max')) total[key]=Math.max(total[key],value);
      else total[key]=(total[key]??0)+value;
    }
  }
  const results = await Promise.all(Array.from({length:count},(_,index)=>new Promise((ok,fail)=>{
    const worker = new Worker(new URL(import.meta.url),{workerData:{index,count},argv:[String(groups),String(seed)]});
    worker.once('error',fail);
    worker.once('message',ok);
    worker.once('exit',code=>{ if (code) fail(Error('Worker exit '+code)); });
  })));
  for (const row of results) merge(report,row);
  assert.equal(government.replicasAgreed,report.people);
  assert.equal(posts.convergedBeforeExpiry,groups);
  assert.equal(mail.unapprovedDeposits,0);
  network.frames=Object.fromEntries(Object.entries(network.frames).sort(([a],[b])=>a.localeCompare(b)));
  console.log(JSON.stringify(report,null,2));
} else {
  const {index,count} = workerData;
  const dir=mkdtempSync(join(tmpdir(),'common-room-system-'));
  try {
    for (let i=index;i<groups;i+=count) {
      const root=join(dir,String(i));
      mkdirSync(root,{mode:0o700});
      await community(i,root);
      rmSync(root,{recursive:true,force:true});
      if ((i+1)%10===0) console.error('Completed group',i+1,'of',groups);
    }
  } finally { rmSync(dir,{recursive:true,force:true}); }
  parentPort.postMessage({network,posts,memory,mail,government});
}
