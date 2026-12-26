import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createSetup} from '../src/invitations.mjs';
import {runSetup} from '../src/setup.mjs';
import {createRecovery} from '../src/recovery.mjs';

function temporary(t){
  const home=mkdtempSync(join(tmpdir(),'Forum recovery '));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  return home;
}
function payload(file,fields){
  return Buffer.concat([Buffer.from(JSON.stringify(fields)+'\n'),file]);
}
async function source(t){
  const home=temporary(t), setup=createSetup(home), second=temporary(t), friend=createSetup(second);
  const me=await setup.init('Pine','127.0.0.1',4201);
  const other=await friend.init('Wren','127.0.0.1',4202);
  const invitation=await setup.invite([other]);
  for(const member of [setup,friend])await member.join(invitation,me.id);
  return {me,setup,recovery:createRecovery(home,setup),friend:createRecovery(second,friend),
    passphrase:randomBytes(20).toString('hex')};
}

test('a review is single-use, expires and binds the exact file on an unused device',async t=>{
  const {me,recovery,friend,passphrase}=await source(t);
  const create=()=>recovery.run('/setup/backup',Buffer.from(JSON.stringify({passphrase,confirm:true})));
  const file=await create(), different=await create();
  assert(!file.equals(different));
  const check=payload(file,{passphrase});
  assert.equal((await recovery.run('/setup/check',check)).sameProfile,true);
  assert.equal((await friend.run('/setup/check',check)).sameProfile,false);
  await assert.rejects(friend.run('/setup/preview',check),/unused/);
  const home=temporary(t), setup=createSetup(home);
  let time=5000;
  const fresh=createRecovery(home,setup,()=>time);
  const review=()=>fresh.run('/setup/preview',check);
  const install=({ticket},bytes=file,confirm=true)=>fresh.run('/setup/restore',payload(bytes,{passphrase,ticket,confirm}));
  const refused=async op=>{
    await assert.rejects(op,/Review this backup again/);
    assert(!existsSync(join(home,'device')));
  };
  const cancelled=await review();
  assert.deepEqual(cancelled.profile,{name:me.name,id:me.id,members:2});
  fresh.clear();
  await refused(install(cancelled));
  const expired=await review();
  time=expired.expires;
  await refused(install(expired));
  const swapped=await review();
  await refused(install(swapped,different));
  await refused(install(swapped));
  await refused(install(await review(),file,false));
  const approved=await review();
  assert.deepEqual(await install(approved),{installed:true});
  assert.equal(setup.current().self.id,me.id);
  await assert.rejects(install(approved),/unused/);
  const restart=createRecovery(home,setup);
  assert(restart.pending());
  assert(restart.options(setup.current()).reviewRestore);
  restart.opened();
  assert(!restart.pending());
});

async function local(t,setup,recovery){
  const link=Promise.withResolvers();
  const server=runSetup({setup,recovery,tcp:4201,webPort:4101,onReady:link.resolve});
  const {origin,hash}=new URL(await Promise.race([link.promise,server]));
  const post=async(path,body,status=200,headers={})=>{
    const response=await fetch(origin+path,{method:'POST',body,redirect:'error',signal:AbortSignal.timeout(12000),
      headers:{origin,'content-type':'application/json',authorization:'Bearer '+hash.slice(7),...headers}});
    assert.equal(response.status,status,path);
    assert.equal(response.headers.get('cache-control'),'no-store');
    return response;
  };
  t.after(async()=>{
    await (await post('/setup',JSON.stringify({action:'quit',confirm:true}))).json();
    await server;
  });
  return post;
}

test('only an authenticated local setup accepts a bounded backup and cancellation retires the review',async t=>{
  const {setup,recovery,passphrase}=await source(t);
  const save=await local(t,setup,recovery);
  const path='/setup/backup', body=JSON.stringify({passphrase,confirm:true});
  for(const headers of [{authorization:''},{origin:'http://localhost:4101'}])
    await save(path,body,403,headers);
  await save(path,body,415,{'content-type':'text/plain'});
  await save(path,Buffer.alloc(8193),413);
  const unexpected=await save(path,JSON.stringify({passphrase,confirm:true,file:'unused'}),400);
  assert(!(await unexpected.text()).includes(passphrase));
  const response=await save(path,body);
  assert.equal(response.headers.get('content-type'),'application/octet-stream');
  assert.equal(response.headers.get('content-disposition'),'attachment; filename="The-Forum.crbackup"');
  const bytes=Buffer.from(await response.arrayBuffer());
  assert(!bytes.includes(passphrase));
  const home=temporary(t), blank=createSetup(home);
  const load=await local(t,blank,createRecovery(home,blank));
  const media={'content-type':'application/octet-stream'};
  await load('/setup/preview',body,415);
  const preview=await load('/setup/preview',payload(bytes,{passphrase}),200,media);
  const {ticket}=await preview.json();
  assert.equal(typeof ticket,'string');
  await load('/setup',JSON.stringify({action:'cancelPreview'}));
  await load('/setup/restore',payload(bytes,{passphrase,ticket,confirm:true}),400,media);
  assert(!existsSync(join(home,'device')));
});
