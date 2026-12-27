// Optional, explicitly selected relay for already verified contacts. No
// presence service, persistent mailbox, remote URL or background reconnect.
import { relayCrypto, relayDecode, relayEncode } from './core.mjs';

export function createSiteLink({me,peer,room='',secret,nacl,origin,exchange,signal,
    onFrame,onStatus,now=Date.now}){
  const api=relayCrypto(),utf8=new TextEncoder(),control=new AbortController();
  const domain='common-room.site-link.v1', salt=utf8.encode(domain);
  const own=me.id,other=peer.id,side=own<other?0:1;
  const context=[origin,room,...[own,other].sort()];
  const maxFrame=49152,maxBatch=65536,maxQueued=1048576;
  let status='idle',binding=null,session=null,queued=0,wake=null;
  const queue=[],reader=new AbortController();
  let ending=false,sentReady=false,endTimer,endAt;
  const invalid=()=>Error('The site connection ended. Reconnect or use an encrypted file.');
  function check(ok=true){
    if(!ok||control.signal.aborted)throw invalid();
  }
  const info=()=>({status:ending?'closed':status,local:me,remote:peer,binding,interrupted:false});
  function finish(value){
    if(control.signal.aborted)return;
    if(ending)value='closed';
    status=value;
    clearTimeout(endTimer);
    reader.abort();
    signal.removeEventListener('abort',close);
    control.abort();
    wake?.();
    queue.length=queued=0;
    session=null;
    onStatus?.(value);
  }
  const close=()=>finish('closed');
  const fail=()=>finish('failed');

  // Only the application can authorize this optional final message, after
  // mutual approval. Local teardown is immediate. The one writer owns its next
  // counter even when a batch was in flight. A cancelled session stays silent.
  function end(){
    if(ending)return;
    if(status!=='connected')return close();
    ending=true;
    endAt=Date.now()+1000;
    endTimer=setTimeout(close,1000);
    queue.length=queued=0;
    reader.abort();
    wake?.();
  }

  // NaCl supplies the two key agreements. Authenticate ephemeral public keys
  // with existing pins. Use the ephemeral result only for this connection.
  async function agree(privateKey,publicKey){
    const bytes=nacl.scalarMult(privateKey,publicKey);
    try{
      check(bytes.some(x=>x));
      return await api.importKey('raw',bytes,'HKDF',false,['deriveBits']);
    }finally{bytes.fill(0);}
  }
  function encode(bytes){
    let value='';
    for(let i=0;i<bytes.length;i+=8192)value+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(value).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  }
  // One slot per direction and batch number. The two participants always
  // use distinct keys, including for the request waiting on that slot.
  async function round(key,parameters,plain,allowTimeout=false,request=control.signal){
    check();
    const info=utf8.encode(JSON.stringify([...context,...parameters]));
    const bytes=new Uint8Array(await api.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},key,768));
    let timer;
    try{
      check(!request.aborted);
      // Choose a pending batch only once its slot is ready. If Disconnect
      // arrived during the await, no stale application data can go out.
      if(typeof plain==='function')plain=plain();
      const slot=relayEncode(bytes.subarray(0,32));
      const outgoing=bytes.subarray(32+side*32,64+side*32);
      const incoming=bytes.subarray(64-side*32,96-side*32);
      const nonce=nacl.randomBytes(24), packet=new Uint8Array(plain.length+40);
      packet.set(nonce);packet.set(nacl.secretbox(plain,nonce,outgoing),24);
      // Abort an unresponsive HTTP connection as well as an unmatched slot.
      timer=setTimeout(fail,26000);
      const data=await exchange({slot,side,data:encode(packet)},request);
      check();
      if(allowTimeout&&data===null)return null;
      check(typeof data==='string'&&data.length>=96&&data.length<=87435&&/^[\w-]+$/.test(data));
      const raw=Uint8Array.from(atob(data.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
      check(raw.length<=maxBatch+40&&encode(raw)===data);
      const opened=nacl.secretbox.open(raw.subarray(24),raw.subarray(0,24),incoming);
      check(opened);
      return opened;
    }finally{clearTimeout(timer);bytes.fill(0);}
  }
  async function handshake(){
    const site=new URL(origin);
    check(site.origin===origin&&(site.protocol==='https:'||
      site.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(site.hostname)));
    relayDecode(own,32);relayDecode(other,32);
    if(room!=='')relayDecode(room,32);
    check(own!==other&&me.box!==peer.box);
    const pinned=await agree(secret,relayDecode(peer.box,32));
    for(let i=0;i<3;i++){
      const ephemeral=nacl.box.keyPair();
      try{
        const windowId=Math.floor(now()/300000);
        const remote=await round(pinned,['hello',windowId],ephemeral.publicKey,true);
        if(!remote)continue;
        check(remote.length===32&&!nacl.verify(remote,ephemeral.publicKey));
        const keys=(side?[remote,ephemeral.publicKey]:[ephemeral.publicKey,remote]).map(relayEncode);
        const transcript=utf8.encode(JSON.stringify([domain,...context,windowId,...keys]));
        const hash=new Uint8Array(await api.digest('SHA-256',transcript));
        check();
        binding=relayEncode(hash);
        const key=await agree(ephemeral.secretKey,remote);
        const confirmation=await round(key,['open',binding],hash);
        check(nacl.verify(hash,confirmation));
        session=key;
        return;
      }finally{ephemeral.secretKey.fill(0);}
    }
    throw invalid();
  }
  function send(frame){
    if(ending||status!=='connected'||!frame||typeof frame!=='object'||Array.isArray(frame))return false;
    // A file import or another tab can commit a burst of live announcements.
    // Combine only adjacent single-ID announcements for that exact room.
    const live=frame.type==='HAVE'&&typeof frame.room==='string'&&Array.isArray(frame.ids)&&
      frame.ids.length===1&&typeof frame.ids[0]==='string'&&Object.keys(frame).length===3;
    const last=queue.at(-1);
    const merge=live&&last?.live?.room===frame.room&&last.live.ids.length<128;
    const item=live?{type:'HAVE',room:frame.room,ids:merge?[...last.live.ids,...frame.ids]:[...frame.ids]}:frame;
    let text;
    try{text=JSON.stringify(item);}catch{return false;}
    if(!text||text.length>maxFrame)return false;
    const size=utf8.encode(text).length;
    if(size>maxFrame)return false;
    if(merge){queue.pop();queued-=last.size;}
    if(queue.length>=256||queued+size>maxQueued){fail();return false;}
    queue.push({text,size,live:live?item:null,ready:(item.type==='READY'||
      (item.type==='GUEST1'&&!!room))&&item.binding===binding&&
      item.end===1&&item.room===(room||undefined)});queued+=size;
    wake?.();
    return true;
  }
  async function transmit(){
    for(let n=0;;n++){
      if(!ending&&!queue.length)await new Promise(resolve=>{
        const timer=setTimeout(()=>wake?.(),10000);
        wake=()=>{clearTimeout(timer);wake=null;resolve();};
      });
      check(Number.isSafeInteger(n));
      let final=false,ready=false;
      const batch=()=>{
        const parts=[];
        let length=2;
        if(ending){
          check(sentReady&&Date.now()<endAt);
          final=true;
          const text=JSON.stringify({type:'END',binding,...(room?{room}:{})});
          parts.push(text);length+=text.length;
        }else while(queue.length&&parts.length<32){
          const next=queue[0],extra=next.size+(parts.length?1:0);
          if(length+extra>maxBatch)break;
          length+=extra;parts.push(next.text);queue.shift();queued-=next.size;
          if(next.ready)ready=true;
        }
        // An empty array is an idle heartbeat.
        const padded=new Uint8Array(256*Math.ceil(length/256));
        padded.set(utf8.encode('['+parts.join(',')+']'));
        return padded;
      };
      const receipt=await round(session,['data',binding,side,n],batch);
      check(receipt.length===32&&receipt.every(x=>x===0));
      if(final)return close();
      if(ready)sentReady=true;
    }
  }
  async function receive(){
    const empty=new Uint8Array(32);
    for(let n=0;;n++){
      check(Number.isSafeInteger(n));
      if(ending)return;
      const padded=await round(session,['data',binding,1-side,n],empty,false,reader.signal);
      check(padded.length>0&&padded.length%256===0);
      let end=padded.length;
      while(end>0&&padded[end-1]===0)end--;
      check(padded.length-end<256);
      const text=new TextDecoder('utf-8',{fatal:true}).decode(padded.subarray(0,end));
      const frames=JSON.parse(text);
      check(Array.isArray(frames)&&frames.length<=32&&JSON.stringify(frames)===text);
      for(const frame of frames){
        if(ending||control.signal.aborted)return;
        check(frame&&typeof frame==='object'&&!Array.isArray(frame)&&
          utf8.encode(JSON.stringify(frame)).length<=maxFrame);
        await onFrame(frame);
      }
    }
  }
  async function start(){
    check(status==='idle'&&!signal.aborted);
    status='connecting';
    signal.addEventListener('abort',close,{once:true});
    try{
      await handshake();
      check();
      status='connected';
      onStatus?.(status);
      if(status==='connected'){
        receive().catch(()=>{if(!ending)fail();});
        transmit().catch(fail);
      }
    }catch{
      fail();
      throw invalid();
    }
  }
  return {start,close,end,send,info};
}

// Only the live relay uses this extension. Walk a snapshot one page at a
// time so neither the transport nor the remote journal needs an unbounded
// queue. Keep newly written posts on the ordinary live HAVE path.
export function relayInventory(send){
  let current=null,again=null,stopped=false,page=0;
  function advance(){
    const {room,ids,offset}=current;
    if(!Number.isSafeInteger(++page))throw Error('Reconnect to resume this inventory.');
    const batch=ids.slice(offset,offset+128);
    current.offset+=batch.length;
    send({type:'HAVE',room,ids:batch,page});
  }
  function start(engine,rooms){
    if(stopped||!rooms.length)return;
    if(current){again={engine,rooms};return;}
    const [room,...rest]=rooms;
    current={engine,room,rest,ids:engine.events(room).map(e=>e.id),offset:0};
    advance();
  }
  function next(frame){
    if(!current||frame.type!=='NEXT'||frame.room!==current.room||frame.page!==page)return false;
    const {engine,rest,ids,offset}=current;
    if(offset<ids.length)advance();
    else{
      current=null;
      if(rest.length)start(engine,rest);
      else if(again){
        const later=again;
        again=null;
        start(later.engine,later.rooms);
      }
    }
    return true;
  }
  function stop(){current=again=null;stopped=true;}
  return {start,next,stop};
}
