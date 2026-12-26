#!/usr/bin/env node
// Pipe adapter. Standard output is exclusively payload, diagnostics go to stderr.
import {splitForCarrier,collectFrames} from './src/courier.mjs';
try{
  const [action,width,...extra]=process.argv.slice(2);
  if(!['split','join'].includes(action)||extra.length||(action==='join'&&width!==undefined))
    throw Error('Use node carrier.mjs split [width] or node carrier.mjs join with file input.');
  let content='';
  for await(const chunk of process.stdin){
    if(content.length+chunk.length>4194304)throw Error('Input too large.');
    content+=chunk.toString('utf8');
  }
  if(action==='split'){
    const frames=await splitForCarrier(content.trim(),width===undefined?160:Number(width));
    process.stdout.write(frames.join('\n')+'\n');
  }else{
    const result=await collectFrames(content);
    if(result.missing.length){
      console.error('Missing parts '+result.missing.join(','));
      process.exitCode=2;
    }else process.stdout.write(result.code+'\n');
  }
}catch(e){console.error(e.message);process.exitCode=1;}
