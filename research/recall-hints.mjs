// A counterfactual in a disposable copy of the benchmark. No data from a
// real peer, writes to the checkout, or change to event verification.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const run=promisify(execFile);
const source=fileURLToPath(new URL('../',import.meta.url));
const scratch=mkdtempSync(join(tmpdir(),'forum-recall-'));
function adapt(file,before,after){
  const text=readFileSync(join(source,file),'utf8');
  assert.equal(text.split(before).length,2,'Recheck the experiment against '+file);
  writeFileSync(join(scratch,file),text.replace(before,()=>after));
}
async function trial(seed,mode){
  const path=join(mode==='author'?source:scratch,'bench/recall.mjs');
  const {stdout}=await run(process.execPath,[path,'3000',String(seed),'500'],{
    env:{...process.env,FORUM_EXPERIMENT:mode},timeout:180000
  });
  const report=JSON.parse(stdout);
  const selected=report.results.filter(r=>r.scenario==='absent author'&&r.copies===1);
  assert.equal(selected.length,1);
  const [row]=selected;
  assert.equal(row.online,2400);
  assert.equal(report.attemptsPerRow,500);
  const controls=report.results.filter(r=>r!==row);
  return {controls,direct:row.directHits,hits:row.recovered};
}
try{
  for(const dir of ['src','bench'])mkdirSync(join(scratch,dir));
  for(const file of ['src/core.mjs','src/routing.mjs'])
    copyFileSync(join(source,file),join(scratch,file));
  // Only the next-hop predictor sees this synthetic hint. In particular,
  // known.author is still the actual signer when verifying a reply.
  adapt('src/recall.mjs','const hint=lookup(r.id)?.author;','const hint=lookup(r.id)?.routeTarget;');
  adapt('bench/recall.mjs','      do reader=readers',`      index.routeTarget=author;
      if(scenario==='absent author'&&copies===1){
        if(process.env.FORUM_EXPERIMENT==='keeper')index.routeTarget=[...holders][0];
        if(process.env.FORUM_EXPERIMENT==='none')index.routeTarget=undefined;
      }
      do reader=readers`);
  for(const seed of [121,17,42]){
    const [author,none,keeper]=await Promise.all(['author','none','keeper'].map(mode=>trial(seed,mode)));
    for(const control of [none,keeper]){
      assert.deepEqual(control.controls,author.controls);
      assert.equal(control.direct,author.direct);
    }
    console.log(JSON.stringify({seed,attempts:500,direct:author.direct,
      author:author.hits,noHint:none.hits,perfectHint:keeper.hits}));
  }
}finally{
  rmSync(scratch,{recursive:true,force:true});
}
