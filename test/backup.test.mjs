import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs, {
  appendFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  rmSync, statSync, symlinkSync, truncateSync, writeFileSync
} from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { backupDevice, restoreDevice, backupBytes, restoreBytes, MAX_BACKUP_BYTES } from '../src/backup.mjs';
import { createSetup } from '../src/invitations.mjs';
import { createSpaces } from '../src/spaces.mjs';
import { createGovernance } from '../src/governance.mjs';
import { createPeer } from '../src/core.mjs';
import { createMemory } from '../src/memory.mjs';
import { createMailbox } from '../src/mailbox.mjs';
import { archive, privateCodec } from '../src/private.mjs';

async function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'Common Room backup '));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const home=join(root,'existing'),fresh=join(root,'replacement');
  const a=createSetup(home),b=createSetup(join(root,'recipient'));
  await a.init('Pine','127.0.0.1',4201);
  const card=await b.init('Maple','127.0.0.1',4202);
  const invitation=await a.invite([card]);
  for(const peer of [a,b])await peer.join(invitation,invitation.organizer);
  const file=join(root,'portable copy.crbackup');
  const passphrase='étoile '+randomBytes(20).toString('base64url');
  const save=(extra={})=>backupDevice({home,file,passphrase,...extra});
  const restore=(extra={})=>restoreDevice({home:fresh,file,passphrase,...extra});
  return {root,home,dir:join(home,'device'),fresh,file,passphrase,save,restore,a,b};
}

test('a portable encrypted snapshot restores keys, contacts, votes, posts, memory and pending mail',async t=>{
  const {home,dir,fresh,file,passphrase,save,restore,a,b}=await fixture(t);
  const {device,roster}=await a.start();
  const {identity,keys}=device;
  const spaces=createSpaces({...device,roster});
  spaces.create('Trail','chat');
  const {rooms}=spaces;
  const members=rooms[0].members;
  const gov=await createGovernance({identity,members});
  const charter=await gov.act({action:'create',name:'Trail volunteers'});
  await gov.act({action:'propose',community:charter.id,type:'notice',value:'Saturday'});
  writeFileSync(join(dir,'governance.jsonl'),gov.records().map(r=>JSON.stringify(r)+'\n').join(''));
  rooms.push({id:charter.id,members});
  const peer=await createPeer({identity,rooms,send(){}});
  const note=await peer.post(charter.id,'A public note on a private network');
  writeFileSync(join(dir,'events.jsonl'),JSON.stringify({event:note,source:null,received:note.time})+'\n');
  const memory=createMemory({me:identity.id});
  memory.track(note);
  memory.act({action:'save',id:note.id});
  archive(dir,keys,roster,'memory').write(memory.checkpoint());
  const mail=createMailbox({...device,roster,connected:new Set(),send:()=>false});
  const recipient=await b.start();
  const content='A private note waiting for delivery';
  mail.post(recipient.device.identity.id,content);
  const known=readdirSync(dir).sort();
  assert.equal(known.length,9);
  writeFileSync(join(dir,'unrelated'),'Unrelated files must stay here');
  writeFileSync(join(dir,'mail.enc.new'),'Unfinished writes stay here too');
  mkdirSync(join(home,'demo'));
  const saved=await save();
  assert.equal(saved.files,9);
  const original=readFileSync(file);
  for(const value of [passphrase,identity.id,identity.secret,keys.secret,keys.archive,content,note.content,charter.name])
    assert(!original.includes(value),'A profile value was visible in the backup.');
  const second=file+'.other';
  await save({file:second});
  const copy=readFileSync(second);
  const offset=Buffer.byteLength('Common Room backup v1\n');
  assert(!original.subarray(offset,offset+16).equals(copy.subarray(offset,offset+16)));
  assert(!original.subarray(offset+16,offset+28).equals(copy.subarray(offset+16,offset+28)));
  await assert.rejects(save(),/already exists/);
  assert(original.equals(readFileSync(file)));
  assert.deepEqual(await restore(),saved);
  const target=join(fresh,'device');
  assert.deepEqual(readdirSync(fresh),['device']);
  assert.deepEqual(readdirSync(target).sort(),known);
  for(const name of known)assert(readFileSync(join(dir,name)).equals(readFileSync(join(target,name))));
  if(process.platform!=='win32'){
    assert.equal(statSync(target).mode&0o077,0);
    for(const f of [file,...known.map(name=>join(target,name))])assert.equal(statSync(f).mode&0o077,0);
  }
  const recovered=await createSetup(fresh).start();
  assert(isDeepStrictEqual(recovered.roster,roster));
  assert(isDeepStrictEqual(archive(dir,keys,roster,'memory').read(),archive(target,recovered.device.keys,roster,'memory').read()));
  const outgoing=[];
  const sent=createMailbox({...recovered.device,roster,connected:new Set([recipient.device.identity.id]),
    send(id,frame){if(frame.type==='MAIL')outgoing.push(frame.envelope);return true;}});
  sent.sync(recipient.device.identity.id);
  assert.equal(outgoing.length,1);
  assert(privateCodec({...recipient.device,roster}).open(outgoing[0])===content);
});

test('a complete last record without LF survives recovery and a second append in both journals',async t=>{
  const {dir,fresh,a,save,restore}=await fixture(t);
  const {device,roster}=await a.start();
  const {identity}=device;
  const {rooms}=createSpaces({...device,roster});
  const peer=await createPeer({identity,rooms});
  const gov=await createGovernance({identity,members:rooms[0].members});
  const charter=await gov.act({action:'create',name:'Trail volunteers'});
  const post=await peer.post('runs','An older post without a receipt');
  const originals=new Map([
    ['governance.jsonl',JSON.stringify(charter)],
    ['events.jsonl',JSON.stringify({event:post,source:null})]
  ]);
  for(const [name,text] of originals)writeFileSync(join(dir,name),text);
  const saved=await save();
  assert.deepEqual(await restore(),saved);
  const target=join(fresh,'device');
  for(const [name,text] of originals){
    assert.equal(readFileSync(join(dir,name),'utf8'),text);
    assert.equal(readFileSync(join(target,name),'utf8'),text+'\n');
  }
  const decision=await gov.act({action:'propose',community:charter.id,type:'notice',value:'Saturday'});
  const next=await peer.post('runs','Another post');
  appendFileSync(join(target,'governance.jsonl'),JSON.stringify(decision)+'\n');
  appendFileSync(join(target,'events.jsonl'),JSON.stringify({event:next,received:next.time})+'\n');
  await save({home:fresh,file:join(fresh,'second.crbackup')});
});

test('backup refuses broken final records, invalid receipts and incompatible memory before writing',async t=>{
  const {dir,file,save,a,b}=await fixture(t);
  const {device,roster}=await a.start();
  const {identity,keys}=device;
  const {rooms}=createSpaces({...device,roster});
  const peer=await createPeer({identity,rooms});
  const event=await peer.post('runs','Receipt check');
  const log=join(dir,'events.jsonl');
  for(const received of [-1,1.5,'invalid']){
    writeFileSync(log,JSON.stringify({event,received})+'\n');
    await assert.rejects(save(),/Cannot verify/);
  }
  const good=JSON.stringify({event,received:event.time})+'\n';
  writeFileSync(log,good+'{"event":');
  await assert.rejects(save(),/Cannot verify/);
  assert.equal(readFileSync(log,'utf8'),good+'{"event":');
  writeFileSync(log,good);
  const memory=archive(dir,keys,roster,'memory');
  for(const state of [{version:2,me:identity.id},{version:1,me:b.current().self.id}]){
    memory.write(state);
    const before=readFileSync(join(dir,'memory.enc'));
    await assert.rejects(save(),/Cannot verify/);
    assert.deepEqual(readFileSync(join(dir,'memory.enc')),before);
  }
  assert(!existsSync(file));
});

test('verification rejects an unreadable mailbox queue without expiring pending mail or rewriting it',async t=>{
  const {a,b,home,file,dir,passphrase}=await fixture(t);
  const {device,roster}=await a.start();
  const saved=archive(dir,device.keys,roster);
  const mail=createMailbox({...device,roster,connected:new Set(),send:()=>false,now:()=>1000});
  mail.post((await b.start()).device.identity.id,'Waiting for delivery');
  const untouched=readFileSync(join(dir,'mail.enc'));
  await backupBytes({home,passphrase});
  assert(untouched.equals(readFileSync(join(dir,'mail.enc'))));
  for(const damage of [state=>delete state.history,state=>delete state.policies[device.identity.id],
    state=>delete state.history[0].offered,state=>state.history[0].time++]){
    const state=saved.read();
    damage(state);
    saved.write(state);
    const prior=readFileSync(join(dir,'mail.enc'));
    await assert.rejects(backupDevice({home,passphrase,file}),/Cannot verify/);
    assert(!existsSync(file));
    assert(prior.equals(readFileSync(join(dir,'mail.enc'))));
    writeFileSync(join(dir,'mail.enc'),untouched);
  }
});

test('an empty staging folder cleanup error cannot turn a committed install into a failure',async t=>{
  const {fresh,a,save,restore}=await fixture(t);
  const saved=await save();
  const warn=t.mock.method(console,'warn',()=>{});
  const cleanup=t.mock.method(fs,'rmdirSync',()=>{throw Error('Folder temporarily busy.');});
  try{
    syncBuiltinESMExports();
    assert.deepEqual(await restore(),saved);
  }finally{
    cleanup.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(warn.mock.callCount(),1);
  assert.match(warn.mock.calls[0].arguments[0],/Profile restored/);
  assert.deepEqual(createSetup(fresh).current(),a.current());
  const remaining=readdirSync(fresh).filter(name=>name.startsWith('.restore-'));
  assert.equal(remaining.length,1);
  assert.deepEqual(readdirSync(join(fresh,remaining[0])),[]);
  await assert.rejects(restore(),/fresh home/);
});

test('authentication failures and failed installations never replace a device or leave staged files',async t=>{
  const {home,file,fresh,save,restore}=await fixture(t);
  await save();
  await assert.rejects(restore({home}),/fresh home/);
  await assert.rejects(restore({passphrase:'An unrelated value for this test'}),/Wrong passphrase or damaged/);
  const original=readFileSync(file);
  for(const at of [0,30,original.length-18,original.length-1]){
    const altered=Buffer.from(original);
    altered[at]^=1;
    writeFileSync(file,altered);
    await assert.rejects(restore(),/Invalid or unsupported|Wrong passphrase or damaged/);
    assert(!existsSync(join(fresh,'device')));
  }
  writeFileSync(file,original.subarray(0,20));
  await assert.rejects(restore(),/Invalid or unsupported/);
  writeFileSync(file,original);
  // Simulate another owner claiming the target during the asynchronous KDF.
  const installing=restore();
  const target=join(fresh,'device');
  mkdirSync(target,{recursive:true});
  writeFileSync(join(target,'keep'),'untouched');
  await assert.rejects(installing,/fresh home/);
  assert.deepEqual(readdirSync(fresh),['device']);
  assert.deepEqual(readdirSync(target),['keep']);
  assert.equal(readFileSync(join(target,'keep'),'utf8'),'untouched');
});

test('backup protects local files, refuses missing keys and enforces size and phrase limits',async t=>{
  const {file,save,restore,dir}=await fixture(t);
  for(const passphrase of ['', 'too short','  padded  spaces\n', 'é'.repeat(513)])
    await assert.rejects(save({passphrase}),/12 characters/);
  await assert.rejects(save({file:join(dir,'events.jsonl')}),/outside/);
  const log=join(dir,'events.jsonl');
  writeFileSync(log,'');
  truncateSync(log,64*1024*1024+1);
  await assert.rejects(save(),/size limit/);
  rmSync(log);
  writeFileSync(file,'');
  truncateSync(file,65*1024*1024);
  await assert.rejects(restore(),/size limit/);
  rmSync(file);
  writeFileSync(log,'unreadable journal');
  await assert.rejects(save(),/Cannot verify/);
  rmSync(log);
  const privateKey=join(dir,'private-keys.json');
  rmSync(privateKey);
  await assert.rejects(save(),/incomplete/);
  assert(!existsSync(privateKey)&&!existsSync(file));
});

test('symbolic links and multiply linked files cannot cross the backup boundary',
  {skip:process.platform==='win32'},async t=>{
    const {save,restore,dir,file,root,home}=await fixture(t);
    const raw=join(root,'private');
    writeFileSync(raw,'unrelated');
    const link=join(dir,'governance.jsonl');
    symlinkSync(raw,link);
    await assert.rejects(save(),/regular file/);
    rmSync(link);
    linkSync(raw,link);
    await assert.rejects(save(),/regular file/);
    rmSync(link);
    symlinkSync(raw,file);
    await assert.rejects(save(),/symbolic/);
    await assert.rejects(restore(),/symbolic/);
    assert.equal(readFileSync(raw,'utf8'),'unrelated');
    rmSync(file);
    const alias=join(root,'alias');
    symlinkSync(home,alias,'dir');
    await assert.rejects(save({home:alias}),/symbolic/);
    await assert.rejects(restore({home:join(alias,'replacement')}),/symbolic/);
  });

test('backup and restore CLI use stdin without disclosing credentials or requiring a live peer',async t=>{
  const {root,home,fresh,file,passphrase}=await fixture(t);
  const exe=process.env.COMMON_ROOM_TEST_EXECUTABLE;
  function cli(action,dir,input){
    const child=spawnSync(exe?resolve(exe):process.execPath,
      [...(exe?[]:[resolve(import.meta.dirname,'../peer.mjs')]),action,file],
      {cwd:root,env:{...process.env,RELAY_HOME:dir},input,encoding:'utf8',timeout:20000});
    if(child.error)throw child.error;
    assert(!(child.stdout+child.stderr).includes(passphrase),'A credential appeared in CLI output.');
    return child.status;
  }
  assert.notEqual(cli('backup',home,''),0);
  assert.equal(cli('backup',home,passphrase+'\n'),0);
  assert.notEqual(cli('restore',fresh,'another private phrase\n'),0);
  assert.equal(cli('restore',fresh,passphrase),0);
  assert.notEqual(cli('restore',fresh,passphrase),0);
  assert(isDeepStrictEqual((await createSetup(fresh).start()).roster,(await createSetup(home).start()).roster));
});

test('desktop setup previews a CLI archive without installing, then restores the reviewed profile offline',async t=>{
  const {root,fresh,file,a,passphrase,save}=await fixture(t);
  const {self,contacts}=a.current();
  const saved=await save();
  const bytes=readFileSync(file);
  assert.equal(MAX_BACKUP_BYTES,64*1024*1024+102);
  assert.equal(bytes.length,saved.bytes+102);
  const expected={
    files:saved.files,size:saved.bytes,
    profile:{name:self.name,id:self.id,members:contacts.length+1}
  };
  const inputs={home:fresh,passphrase,bytes,reviewOnLaunch:true};
  const before=readdirSync(root);
  const review=await restoreBytes({...inputs,preview:true,bytes:new Uint8Array(bytes)});
  assert.deepEqual(review,expected);
  assert.deepEqual(readdirSync(root),before);
  mkdirSync(fresh);
  assert.deepEqual(await restoreBytes({...inputs,preview:true}),expected);
  assert.deepEqual(readdirSync(fresh),[]);
  assert.deepEqual(await restoreBytes(inputs),expected);
  assert.deepEqual(readdirSync(fresh),['device']);
  const marker=statSync(join(fresh,'device','.review-restore'));
  assert.equal(marker.size,0);
  if(process.platform!=='win32')assert.equal(marker.mode&0o077,0);
  assert(isDeepStrictEqual(createSetup(fresh).current(),a.current()));
  await assert.rejects(restoreBytes(inputs),/fresh home/);
  assert.deepEqual(await restoreBytes({...inputs,preview:true}),expected);
  assert(isDeepStrictEqual(createSetup(fresh).current(),a.current()));
});

test('desktop backup bytes work in the CLI and never include local launch state',async t=>{
  const {home,file,dir,fresh,passphrase,restore,a}=await fixture(t);
  writeFileSync(join(dir,'.review-restore'),'');
  const before=readdirSync(dir);
  const backup=await backupBytes({home,passphrase});
  assert.deepEqual(readdirSync(dir),before);
  assert(!existsSync(file));
  assert(Buffer.isBuffer(backup.bytes));
  assert.equal(backup.bytes.length,backup.size+102);
  assert(!backup.bytes.includes(passphrase));
  assert(!backup.bytes.includes(a.current().self.id));
  writeFileSync(file,backup.bytes);
  assert.deepEqual(await restore(),{files:backup.files,bytes:backup.size});
  assert(!existsSync(join(fresh,'device','.review-restore')));
  assert(isDeepStrictEqual(createSetup(fresh).current(),a.current()));
});

test('preview and install reject malformed data and changed bytes without side effects',async t=>{
  const {home,dir,fresh,file,passphrase}=await fixture(t);
  const {bytes}=await backupBytes({home,passphrase});
  mkdirSync(fresh);
  const inputs={home:fresh,passphrase,bytes};
  await assert.rejects(restoreBytes({...inputs,preview:'true'}),/Choose preview/);
  await assert.rejects(restoreBytes({...inputs,reviewOnLaunch:'false'}),/Choose preview/);
  await assert.rejects(restoreBytes({...inputs,bytes:file,preview:true}),/Invalid or unsupported/);
  await assert.rejects(restoreBytes({...inputs,bytes:Buffer.alloc(MAX_BACKUP_BYTES+1)}),/size limit/);
  await assert.rejects(restoreBytes({...inputs,preview:true,passphrase:passphrase+'x'}),/Wrong passphrase/);
  await restoreBytes({...inputs,preview:true});
  bytes[bytes.length-1]^=1;
  await assert.rejects(restoreBytes({...inputs,reviewOnLaunch:true}),/Wrong passphrase or damaged/);
  assert.deepEqual(readdirSync(fresh),[]);
  mkdirSync(join(fresh,'device'));
  await assert.rejects(restoreBytes(inputs),/fresh home/);
  assert.deepEqual(readdirSync(join(fresh,'device')),[]);
  rmSync(join(dir,'private-keys.json'));
  await assert.rejects(backupBytes({home,passphrase}),/incomplete/);
  assert(!existsSync(join(dir,'private-keys.json')));
});

test('checking a different saved profile leaves every file in the current device untouched',async t=>{
  const {root,home,dir,passphrase,b}=await fixture(t);
  const {bytes}=await backupBytes({home:join(root,'recipient'),passphrase});
  const originals=new Map(readdirSync(dir).map(name=>[name,readFileSync(join(dir,name))]));
  const inputs={home,passphrase,bytes};
  const exits=process.listenerCount('exit');
  const result=await restoreBytes({...inputs,preview:true,reviewOnLaunch:true});
  assert.equal(process.listenerCount('exit'),exits);
  assert.deepEqual(result.profile,{name:'Maple',id:b.current().self.id,members:2});
  await assert.rejects(restoreBytes(inputs),/fresh home/);
  assert.deepEqual(readdirSync(home),['device']);
  assert.deepEqual(readdirSync(dir),[...originals.keys()]);
  for(const [name,data] of originals)assert(data.equals(readFileSync(join(dir,name))));
});
