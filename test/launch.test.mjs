import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { createSetup } from '../src/invitations.mjs';
import { browserCommand, desktop, requestWindow } from '../src/launch.mjs';

const loopback='127.0.0.1';
const executable=process.env.COMMON_ROOM_TEST_EXECUTABLE;
const command=executable?resolve(executable):process.execPath;
const prefix=executable?[]:[resolve(import.meta.dirname,'../peer.mjs')];
function temp(t) {
  const home=mkdtempSync(join(tmpdir(),'Common Room app '));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  return home;
}

test('a second launch reopens the same profile without passing credentials to other processes', async t=>{
  const home=temp(t),commands=[],output=[];
  function run(program,args,options) {
    assert.equal(options.shell,false);
    assert.equal(options.stdio,'ignore');
    assert.equal(args.length,process.platform==='win32'?2:1);
    commands.push(args.at(-1));
    return Object.assign(new EventEmitter(),{unref(){}});
  }
  const launcher=desktop(home,{run,print:s=>output.push(s)});
  t.after(launcher.close);
  const link='http://127.0.0.1:4200/#setup='+'a'.repeat(43);
  const live=link.replace('setup','key').replace(':4200',':4100');
  for(const candidate of ['file:///tmp/bad',link+'?foo',link.replace(loopback,'localhost'),link.replace(':4200',':80000')])
    assert.throws(()=>launcher.present(candidate));
  launcher.present(link);
  assert.equal(commands.length,1);
  const file=fileURLToPath(commands[0]);
  if(process.platform!=='win32')assert.equal(statSync(file).mode & 0o077,0);
  assert(readFileSync(file,'utf8').includes(link));
  launcher.present(live);
  assert(!existsSync(file));
  assert.equal(commands.length,1);
  assert(await requestWindow(home));
  assert.equal(commands.length,2);
  const latest=fileURLToPath(commands[1]);
  assert(readFileSync(latest,'utf8').includes(live));
  assert(![...commands,...output].some(s=>/#(key|setup)=/.test(s)));
  launcher.close();
  assert(!existsSync(latest));
  assert.deepEqual(browserCommand('file:///tmp/Open.html','darwin'),['/usr/bin/open',['file:///tmp/Open.html']]);
  assert.match(browserCommand('file:///tmp/Open.html','win32')[0],/rundll32.exe$/);
});

async function run(t,home,args,webPort) {
  const proc=spawn(command,[...prefix,'app',...args,'--no-browser'],{
    cwd:home,stdio:['ignore','pipe','pipe'],
    env:{...process.env,RELAY_HOME:home,RELAY_WEB_PORT:String(webPort)}
  });
  let log='';
  proc.stdout.on('data',b=>{log+=b;});
  const done=once(proc,'exit');
  t.after(async()=>{
    if(proc.exitCode===null && proc.signalCode===null)proc.kill('SIGKILL');
    await done;
  });
  const until=Date.now()+10000;
  let match;
  while(!(match=/http:\/\/127\.0\.0\.1:\d+\/#(key|setup)=([\w-]{43})/.exec(log))) {
    if(proc.exitCode!==null || Date.now()>until) throw Error('App did not provide a local link.');
    await sleep(40);
  }
  const [,kind,token]=match,origin=new URL(match[0]).origin;
  async function api(path,body,status=200,overrides={}){
    const r=await fetch(origin+path,{
      headers:{origin,authorization:'Bearer '+token,'content-type':'application/json',...overrides},
      method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(3000)
    });
    assert.equal(r.status,status);
    return r.json();
  }
  return {kind,api,done};
}

test('app chooses setup for fresh profiles, resumes a joined device and supports explicit setup and authenticated quit',
  {timeout:30000},async t=>{
    const home=temp(t);
    const listener=createServer();
    listener.listen(0,loopback);
    await once(listener,'listening');
    const port=listener.address().port;
    await new Promise(done=>listener.close(done));
    const fresh=await run(t,home,[],port);
    assert.equal(fresh.kind,'setup');
    assert.equal((await fresh.api('/setup',{action:'status'})).canQuit,true);
    await fresh.api('/setup',{action:'quit'},400);
    await fresh.api('/setup',{action:'quit',confirm:true},403,{authorization:''});
    await fresh.api('/setup',{action:'quit',confirm:true});
    assert.equal((await fresh.done)[0],0);

    const self=createSetup(home),other=createSetup(temp(t));
    const me=await self.init('Aria',loopback,4201);
    const friend=await other.init('River',loopback,4202);
    await self.join(await self.invite([friend]),me.id);
    const live=await run(t,home,['--offline'],port);
    assert.equal(live.kind,'key');
    const view=await live.api('/api/state');
    assert.equal(view.me,me.id);
    assert.equal(view.online,false);
    assert.equal(view.canQuit,true);
    await live.api('/api/quit',{confirm:true},403,{authorization:''});
    await live.api('/api/quit',{confirm:true},403,{origin:'http://localhost:4101'});
    await live.api('/api/quit',{confirm:false},400);
    await live.api('/setup/backup',{confirm:true},404);
    assert(!existsSync(join(home,'.backup-next')));
    await live.api('/api/quit',{confirm:true,backup:true});
    assert.equal((await live.done)[0],0);
    const backup=await run(t,home,['--offline'],port);
    assert.equal(backup.kind,'setup');
    const state=await backup.api('/setup',{action:'status'});
    assert(state.backupRequested&&state.canBackup&&!state.reviewRestore);
    const {url}=await backup.api('/setup',{action:'open'});
    const resumed=new URL(url);
    assert(!existsSync(join(home,'.backup-next')));
    const exit=await fetch(resumed.origin+'/api/quit',{method:'POST',headers:{origin:resumed.origin,
      'content-type':'application/json',authorization:'Bearer '+resumed.hash.slice(5)},body:'{"confirm":true}'});
    assert.equal(exit.status,200);
    assert.equal((await backup.done)[0],0);

    const settings=await run(t,home,['--setup'],port);
    assert.equal(settings.kind,'setup');
    assert.equal((await settings.api('/setup',{action:'status'})).self.id,me.id);
    await settings.api('/setup',{action:'quit',confirm:true});
    assert.equal((await settings.done)[0],0);
  });
