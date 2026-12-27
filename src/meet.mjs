// An optional carrier for the same signed WebRTC codes used by the scanner.
// Call only for an explicitly selected, pinned peer. No directory or polling
// on page load. The service sees a short-lived slot, role and opaque bytes.
import { relayCrypto, relayDecode, relayEncode } from './core.mjs';

export async function exchangeMeeting({me,peer,room='',secret,nacl,origin,signal,
    exchange,offer,answer,accept,now=Date.now}){
  const invalid=()=>Error('The exchange did not match. Try again or use QR or text.');
  const check=()=>{if(signal.aborted)throw Error('Connection cancelled.');};
  check();
  const site=new URL(origin);
  if(site.origin!==origin||!(site.protocol==='https:'||
    site.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(site.hostname)))throw invalid();
  const a=me.id,b=peer.id;
  relayDecode(a,32);relayDecode(b,32);
  if(a===b||me.box===peer.box)throw invalid();
  if(room!=='')relayDecode(room,32);
  const side=a<b?0:1;
  const context=[origin,room,...[a,b].sort()];
  const shared=nacl.scalarMult(secret,relayDecode(peer.box,32));
  const api=relayCrypto(),utf8=new TextEncoder();
  const salt=utf8.encode('common-room.meet.v1');
  let material;
  try{
    if(!shared.some(x=>x))throw invalid();
    material=await api.importKey('raw',shared,'HKDF',false,['deriveBits']);
  }finally{shared.fill(0);}
  // One 32-byte rendezvous tag and two directional secretbox keys. Separate
  // phases and both fresh challenges bind a reply to this attempt alone.
  async function round(phase,args,payload){
    check();
    const info=utf8.encode(JSON.stringify([...context,phase,...args]));
    const keys=new Uint8Array(await api.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},material,768));
    try{
      check();
      const slot=relayEncode(keys.subarray(0,32));
      const outgoing=keys.subarray(32+side*32,64+side*32);
      const incoming=keys.subarray(64-side*32,96-side*32);
      const nonce=nacl.randomBytes(24),packet=new Uint8Array(payload.length+40);
      packet.set(nonce);packet.set(nacl.secretbox(payload,nonce,outgoing),24);
      const data=await exchange({slot,side,data:relayEncode(packet)},signal);
      check();
      if(data===null&&phase===0)return null;
      if(typeof data!=='string'||data.length<96||data.length>43744||!/^[\w-]+$/.test(data))throw invalid();
      const bytes=Uint8Array.from(atob(data.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
      if(relayEncode(bytes)!==data)throw invalid();
      const plain=nacl.secretbox.open(bytes.subarray(24),bytes.subarray(0,24),incoming);
      if(!plain)throw invalid();
      return plain;
    }finally{keys.fill(0);}
  }
  const padding=new Uint8Array(32);
  function encodeCode(text){
    if(typeof text!=='string'||text.length>32768||!/^CR2\.[gp][\w-]+$/.test(text))throw invalid();
    const bytes=new Uint8Array(2048*Math.ceil(text.length/2048));
    bytes.set(utf8.encode(text));
    return bytes;
  }
  function code(bytes){
    if(bytes.length%2048!==0)throw invalid();
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/\0+$/,'');
    if(!nacl.verify(encodeCode(text),bytes))throw invalid();
    return text;
  }
  // Only an unmatched hello can retry. Neither signed description is
  // reusable in another attempt, including a retry after a lost response.
  let challenges;
  for(let attempt=0;attempt<3;attempt++){
    const mine=nacl.randomBytes(32);
    const other=await round(0,[Math.floor(now()/300000)],mine);
    if(!other)continue;
    if(other.length!==32||nacl.verify(mine,other))throw invalid();
    challenges=(side?[other,mine]:[mine,other]).map(relayEncode);
    break;
  }
  if(!challenges)throw Error('Both people need to start at the same time.');
  check();
  const sent=side===0?encodeCode(await offer()):padding;
  const first=await round(1,challenges,sent);
  if(side===0&&!nacl.verify(first,padding))throw invalid();
  check();
  const reply=side===1?encodeCode(await answer(code(first))):padding;
  const last=await round(2,challenges,reply);
  check();
  if(side===0)await accept(code(last));
  else if(!nacl.verify(last,padding))throw invalid();
}
