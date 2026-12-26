import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { checkCard, createSetup, publicCard } from '../src/invitations.mjs';

const exe = process.env.COMMON_ROOM_TEST_EXECUTABLE;
const cmd = exe ? resolve(exe) : process.execPath;
const prefix = exe ? [] : [resolve(import.meta.dirname,'../peer.mjs')];
const local = '127.0.0.1';
const json = path => JSON.parse(readFileSync(path,'utf8'));
function fixture(t) {
  const base = mkdtempSync(join(tmpdir(),'Common Room onboarding '));
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  const member = name => {
    const cwd = join(base,name);
    mkdirSync(cwd);
    const home = join(cwd,'private');
    function cli(...args) {
      const r = spawnSync(cmd,[...prefix,...args],{
        cwd,env:{...process.env,RELAY_HOME:home,RELAY_PEER_PORT:'4201'},encoding:'utf8',timeout:15000
      });
      if (r.error) throw r.error;
      if (r.status!==0) throw Error(r.stderr.trim() || 'CLI stopped unexpectedly.');
      return r.stdout;
    }
    return {home,cli,api:createSetup(home),card:join(cwd,name+'.address.json'),contacts:join(home,'device','contacts.json')};
  };
  return {base,members:['Nia','Sasha','Jo','Pat'].map(member)};
}

test('an invitation can travel offline, verifies with a separate key and leaves no dependency on the organizer',t=>{
  const {base,members:[a,b,c]} = fixture(t);
  const invite = join(base,'Saturday walks.invite.json');
  a.cli('init','Nia','10.1.0.1');
  b.cli('init','Sasha','10.1.0.2');
  c.cli('init','Jo','10.1.0.3');
  const key = json(a.card).id;
  const output = a.cli('invite',invite,b.card,c.card);
  assert(output.includes(key));
  assert(!existsSync(a.contacts));
  assert.throws(()=>a.cli('invite',invite,b.card,c.card),/EEXIST/);
  const view = b.cli('inspect',invite);
  for (const p of [a,b,c]) {
    const card = json(p.card);
    assert(view.includes(card.host+':4201') && view.includes(card.name) && view.includes(card.id));
    const identity = json(join(p.home,'device','identity.json'));
    assert(!readFileSync(invite,'utf8').includes(identity.secret));
  }
  assert.throws(()=>b.cli('join',invite,json(c.card).id),/organizer public key/);
  assert.throws(()=>b.cli('join',invite,key.slice(0,12)),/organizer public key/);
  assert(!existsSync(b.contacts));
  for (const p of [a,b,c]) {
    p.cli('join',invite,key);
    assert.deepEqual(json(p.contacts),[a,b,c].filter(q=>q!==p).map(q=>json(q.card)));
  }
  rmSync(invite);
  b.cli('init','Sasha','10.1.0.4');
  assert.equal(json(b.card).revision,2);
  c.cli('address',b.card);
  assert.equal(json(c.contacts).find(p=>p.name==='Sasha').host,'10.1.0.4');
  assert.throws(()=>c.cli('address',b.card),/stale/);
});

test('a signed invitation binds all names, addresses, keys and participants before any local change',async t=>{
  const {members:[a,b,c,d]} = fixture(t);
  const [ca,cb,cc] = await Promise.all([a.api.init('Nia',local,4201),b.api.init('Sasha',local,4202),c.api.init('Jo',local,4203)]);
  const invite = await a.api.invite([cb,cc]);
  const standalone = d.api.inspect(invite);
  assert.deepEqual(standalone,invite);
  assert(!existsSync(d.home));
  await assert.rejects(d.api.join(invite,ca.id),/Initialize/);
  await d.api.init('Pat',local,4204);
  assert.throws(()=>d.api.inspect(invite),/local card/);
  await assert.rejects(d.api.join(invite,ca.id),/local card/);
  assert(!existsSync(d.contacts));
  const rejected = [
    i=>i.cards.reverse(), i=>i.cards.pop(), i=>i.cards.push(cb), i=>i.organizer=cb.id,
    i=>i.cards[2].name='Joey', i=>i.cards[2].port++, i=>i.cards[2].host='10.2.1.5',
    i=>i.cards[2].revision++, i=>i.cards[2].proof=ca.proof, i=>i.type='unknown',
    i=>i.signature=cc.signature, i=>i.extra=true, i=>i.cards[1].extra=true
  ];
  for (const change of rejected) {
    const copy = structuredClone(invite);
    change(copy);
    assert.throws(()=>b.api.inspect(copy));
    await assert.rejects(b.api.join(copy,ca.id));
    assert(!existsSync(b.contacts));
  }
  await assert.rejects(a.api.invite([publicCard(cb)]),/signed/);
  await b.api.join(invite,ca.id);
  const before = readFileSync(b.contacts);
  await b.api.join(invite,ca.id);
  const replacement = await a.api.invite([cb]);
  await assert.rejects(b.api.join(replacement,ca.id),/different group/);
  await assert.rejects(b.api.start([ca]),/different group/);
  await assert.rejects(b.api.init('Alias',local,4202),/another participant/);
  assert.deepEqual(readFileSync(b.contacts),before);
  const restarted = await createSetup(b.home).start();
  assert.deepEqual(restarted.roster,[cb,ca,cc]);
});

test('updating one address preserves identities, blocks stale revisions and avoids silent re-pinning',async t=>{
  const {members:[a,b,c,d]} = fixture(t);
  const ca = await a.api.init('Nia',local,4201);
  const cb = await b.api.init('Sasha',local,4202);
  const cc = await c.api.init('Jo',local,4203);
  const cd = await d.api.init('Pat',local,4204);
  const invite = await a.api.invite([cb,cc]);
  await b.api.join(invite,ca.id);
  const revision2 = await a.api.init('Nia',local,4204);
  const updated = await a.api.init('Nia',local,4205);
  await assert.rejects(b.api.address(publicCard(updated)),/signed/);
  await assert.rejects(b.api.address(cd),/pinned contact/);
  await assert.rejects(b.api.address({...updated,port:4288}),/verify/);
  await assert.rejects(b.api.start([updated,cc]),/address changed/);
  await assert.rejects(b.api.invite([updated,cc]),/address changed/);
  const collision = await a.api.init('Nia',local,4203);
  await assert.rejects(b.api.address(collision),/distinct/);
  await b.api.address(updated);
  const after = createSetup(b.home);
  await assert.rejects(after.address(revision2),/stale/);
  await assert.rejects(after.join(invite,ca.id),/address changed/);
  assert.deepEqual((await after.start()).roster,[cb,updated,cc]);
});

test('only private local endpoints and distinct unambiguous cards are accepted',async t=>{
  const {members:[a,b,c]} = fixture(t);
  const ca = await a.api.init('Nia','10.1.1.1',4201);
  const cb = await b.api.init('Sasha','10.1.1.1',4201);
  const cc = await c.api.init('nia','192.168.1.1',4201);
  await assert.rejects(a.api.invite([cb]),/distinct/);
  await assert.rejects(a.api.invite([cc]),/distinct/);
  for (const host of ['0.0.0.0','224.0.0.1','192.0.2.1','172.32.0.1','100.63.0.1','100.128.0.1','::1','localhost'])
    assert.throws(()=>checkCard({...publicCard(ca),host}),/IPv4/);
  for (const host of ['127.0.0.1','192.168.0.3','172.31.255.1','172.16.0.1','169.254.0.1','100.64.0.1','100.127.255.1'])
    assert.equal(checkCard({...publicCard(ca),host}).host,host);
  await a.api.start([await b.api.init('Sasha',local,4202)]);
  writeFileSync(a.contacts,'[]');
  await assert.rejects(a.api.start([cb]),/at least one/);
  rmSync(a.contacts);
  writeFileSync(join(a.home,'device','events.jsonl'),'');
  await assert.rejects(a.api.start([cb]),/Contact list missing/);
});

test('legacy profiles preserve their identities and cannot replace accepted contact keys during upgrade',async t=>{
  const {members:[a,b,c]} = fixture(t);
  const self = await a.api.init('Nia',local,4201);
  const friend = await b.api.init('Jo',local,4202);
  const other = await c.api.init('Jo',local,4202);
  const path = join(a.home,'device','card.json');
  // A v0.2–0.5 card already pins the private messaging key.
  writeFileSync(path, JSON.stringify(publicCard(self)));
  const migrated = await a.api.init(self.name,self.host,self.port);
  assert.deepEqual(publicCard(migrated),publicCard(self));
  assert.equal(migrated.revision,1);
  // A v0.1 profile has signing keys but no private messaging keys.
  const legacy = ({id,name,host,port})=>({id,name,host,port});
  writeFileSync(path,JSON.stringify(legacy(self)));
  writeFileSync(a.contacts,JSON.stringify([legacy(friend)]));
  rmSync(join(a.home,'device','private-keys.json'));
  const upgraded = await a.api.init(self.name,self.host,self.port);
  assert.equal(upgraded.id,self.id);
  await assert.rejects(a.api.start(),/v0.1/);
  await assert.rejects(a.api.start([other]),/different group/);
  assert.deepEqual((await a.api.start([friend])).roster,[upgraded,friend]);
  assert.deepEqual((await createSetup(a.home).start()).roster,[upgraded,friend]);
});

test('new rosters reject names that collapse to the same browser label, without stranding existing groups',async t=>{
  const {members:[a,b,c]}=fixture(t);
  const ca=await a.api.init('Ann Lee',local,4201);
  const cb=await b.api.init('Ann   Lee ',local,4202);
  const cc=await c.api.init('Ａｎｎ Ｌｅｅ',local,4203);
  for(const card of [cb,cc]){
    await assert.rejects(a.api.invite([card]),/distinct/);
    await assert.rejects(a.api.start([card]),/distinct/);
    assert(!existsSync(a.contacts));
  }
  // Previously pinned pairs can still reopen their own journals and update addresses.
  writeFileSync(a.contacts,JSON.stringify([cb]));
  assert.deepEqual((await a.api.start()).roster,[ca,cb]);
  const moved=await b.api.init(cb.name,local,4204);
  await a.api.address(moved);
  assert.deepEqual((await a.api.start()).roster,[ca,moved]);
});
