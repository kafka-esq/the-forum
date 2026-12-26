import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lockDevice } from '../src/device-lock.mjs';

const busy = {code:'ERR_DEVICE_BUSY'};
const target = '.common-room-device.lock';
const moduleURL = new URL('../src/device-lock.mjs',import.meta.url).href;
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(),'Common Room writer '));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  return dir;
}
function owner(t,home,hold) {
  const script = `
    import {lockDevice} from ${JSON.stringify(moduleURL)};
    await lockDevice(process.argv[1]);
    ${hold?'setInterval(()=>{},60000);':''}
    console.log("ready");
  `;
  const child = spawn(process.execPath,['--input-type=module','-e',script,home],
    {stdio:['ignore','pipe','inherit']});
  const exited = once(child,'exit');
  t.after(async()=>{
    if (child.exitCode===null && child.signalCode===null) child.kill('SIGKILL');
    await exited;
  });
  const ready = new Promise((resolve,reject)=>{
    child.stdout.once('data',data=>String(data).trim()==='ready' ? resolve() : reject(Error('Unexpected child response')));
    child.once('close',()=>reject(Error('Child exited before acquiring lock')));
  });
  return {child,ready,exited};
}

test('a new private home can be locked before creating keys, then released repeatedly',async t=>{
  const home = join(temp(t),'new data');
  const release = await lockDevice(home);
  t.after(release);
  if (process.platform!=='win32') assert.equal(statSync(home).mode & 0o077,0);
  assert.deepEqual(readdirSync(home),[target]);
  assert.equal(statSync(join(home,target)).size,0);
  await assert.rejects(lockDevice(home,'device'),busy);
  await Promise.all([release(),release()]);
  const next = await lockDevice(home);
  t.after(next);
  await release();
  await assert.rejects(lockDevice(home),busy);
  await next();
  assert.deepEqual(readdirSync(home),[target]);
  assert.equal(statSync(join(home,target)).size,0);
});

test('different homes and demo stores run independently while aliases contend for the same storage',async t=>{
  const base = temp(t);
  const home = join(base,'actual'), alias = join(base,'alias');
  const unlock = await lockDevice(home);
  t.after(unlock);
  symlinkSync(home,alias,process.platform==='win32'?'junction':'dir');
  await assert.rejects(lockDevice(alias),busy);
  await assert.rejects(lockDevice(home,'other'),/Unknown storage/);
  const demo = await lockDevice(alias,'demo');
  t.after(demo);
  const mesh = await lockDevice(home,'mesh');
  t.after(mesh);
  const separate = await lockDevice(join(base,'another'));
  t.after(separate);
  await assert.rejects(lockDevice(home,'demo'),busy);
  await assert.rejects(lockDevice(alias,'mesh'),busy);
  await Promise.all([unlock(),demo(),mesh(),separate()]);
});

test('a single writer wins and subsequent attempts leave its OS lock intact',async t=>{
  const home = temp(t);
  const results = await Promise.allSettled(Array.from({length:12},()=>lockDevice(home)));
  const winners = results.filter(result=>result.status==='fulfilled');
  for (const result of winners) t.after(result.value);
  assert.equal(winners.length,1);
  assert.equal(results.filter(r=>r.reason?.code===busy.code).length,11);
  await assert.rejects(lockDevice(home),busy);
  const probe = spawnSync(process.execPath,['--input-type=module','-e',`
    import {lockDevice} from ${JSON.stringify(moduleURL)};
    try { await lockDevice(process.argv[1]); process.exitCode=1; }
    catch(e) { if (e.code!=='ERR_DEVICE_BUSY') throw e; }
  `,home],{encoding:'utf8',timeout:10000});
  assert.equal(probe.status,0,probe.stderr);
  await winners[0].value();
});

test('an unexpected file is preserved and blocks startup',async t=>{
  const home = temp(t);
  writeFileSync(join(home,target),'keep');
  await assert.rejects(lockDevice(home),/Unexpected lock/);
  assert.equal(statSync(join(home,target)).size,4);
});

test('a killed owner releases its store without stale file recovery or removing application data',{timeout:12000},async t=>{
  const home = temp(t);
  writeFileSync(join(home,'keep.me'),'data');
  const {child,ready,exited} = owner(t,home,true);
  await ready;
  await assert.rejects(lockDevice(home),busy);
  child.kill('SIGKILL');
  await exited;
  const release = await lockDevice(home);
  t.after(release);
  assert.deepEqual(readdirSync(home).sort(),[target,'keep.me']);
  await release();
});

test('an otherwise finished CLI exits with its lock held and the next command can acquire it',{timeout:12000},async t=>{
  const home = temp(t);
  const {ready,exited} = owner(t,home,false);
  await ready;
  assert.equal((await exited)[0],0);
  const release = await lockDevice(home);
  await release();
});
