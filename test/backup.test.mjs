import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  rmSync, statSync, symlinkSync, truncateSync, writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { backupDevice, restoreDevice } from '../src/backup.mjs';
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
