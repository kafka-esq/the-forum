import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {collectFrames,splitForCarrier} from '../src/courier.mjs';
const example=(n=1024)=>'CRP2.'+randomBytes(n).toString('base64url');

test('reordered, repeated and damaged parts, suspension and later repair',async()=>{
  const packet=example();
  for(const width of [64,80,160,512,2048]){
    const lines=await splitForCarrier(packet,width);
    assert(lines.every(l=>l.length<=width));
    const txt=lines.slice(1).reverse();
    const bad=lines[0].slice(0,-1)+(lines[0].endsWith('x')?'y':'x');
    if(txt.length){
      const result=await collectFrames([...txt,...txt,bad].join('\r\n'));
      assert.equal(result.code,null);
      assert.deepEqual(result.missing,[1]);
      assert.equal(result.corrupt,1);
      assert.equal(result.duplicates,txt.length);
      assert.equal((await collectFrames(lines[0],result.frames)).code,packet);
    }else assert.equal((await collectFrames(lines[0])).code,packet);
  }
});
test('invalid, mixed and excessive transfers never release a partial payload',async()=>{
  const [a,b]=await Promise.all([example(),example()].map(c=>splitForCarrier(c)));
  await assert.rejects(collectFrames([a[0],...b].join('\n')),/different/);
  await assert.rejects(collectFrames('R2.bad'));
  await assert.rejects(splitForCarrier(example(),63));
  await assert.rejects(splitForCarrier('plain text'));
  await assert.rejects(splitForCarrier('CR2.gabc'));
  await assert.rejects(splitForCarrier(example(140000),64));
});
test('carrier pipe roundtrip, missing frame diagnostic and retry',()=>{
  const exec=(args,input)=>spawnSync(process.execPath,['carrier.mjs',...args],{input,encoding:'utf8'});
  const packet=example(2048),p=exec(['split','100'],packet);
  assert.equal(p.status,0);
  const lines=p.stdout.trim().split('\n');
  const missing=lines.splice(3,1).pop(),first=lines.reverse().join('\n');
  const incomplete=exec(['join'],first);
  assert.equal(incomplete.status,2);assert.equal(incomplete.stdout,'');
  assert.match(incomplete.stderr,/Missing parts 4/);
  const done=exec(['join'],first+'\n'+missing+'\n'+missing);
  assert.equal(done.status,0);
  assert.equal(done.stdout.trim(),packet);
});
