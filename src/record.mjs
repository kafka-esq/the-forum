// A signed post is a statement by one key. It carries no byline, roster,
// admission proof or claim about delivery. Reading a file never imports it.
import { verifyPost } from './core.mjs';

export const recordLimit=16384;
const recordFormat='the-forum.record.v1';

function recordText({id,room,author,time,parent,content,signature},pretty){
  const event={id,room,author,time,parent,content,signature};
  return JSON.stringify({format:recordFormat,event},null,pretty?2:0);
}

export async function writeRecord(event){
  const verified=await verifyPost(event);
  const text=recordText(verified,true)+'\n';
  if(new TextEncoder().encode(text).length>recordLimit)throw Error('This post exceeds the file limit.');
  return text;
}

export async function readRecord(bytes){
  if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>recordLimit)
    throw Error('Choose a signed post file up to 16 KiB.');
  try{
    const input=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
      .decode(bytes).replaceAll('\r\n','\n').replace(/\n$/,'');
    const {format,event}=JSON.parse(input);
    // Require an unambiguous representation, including field order. Reject
    // repeated keys, unverified labels and trailing data before display.
    if(format!==recordFormat||
       (input!==recordText(event,true)&&input!==recordText(event,false)))throw Error();
    return await verifyPost(event);
  }catch(error){
    if(error.name==='NotSupportedError'||!globalThis.crypto?.subtle)
      throw Error('Use a current browser with support for Ed25519 to check this file.');
    throw Error('Couldn’t verify this file. Choose an original signed post from The Forum.');
  }
}
