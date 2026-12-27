// One browser pair. Signed, expiring descriptions are exchanged out of band.
// Private identity keys never leave the caller. This file has no imports so
// it can also run from a downloaded client on a supported browser.
const directWire = (() => {
  const utf8 = new TextEncoder(), text = new TextDecoder('utf-8',{fatal:true});
  const ttl = 15*60*1000, limit = 16384;
  const bytes = x => utf8.encode(JSON.stringify(x));
  const encode = b => btoa(String.fromCharCode(...new Uint8Array(b)))
    .replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  const invalid = () => Error('This is not a complete Forum invitation or reply.');
  function decode(s,length) {
    if(typeof s!=='string'||!s.length||s.length>limit*2||!/^[\w-]+$/.test(s))throw invalid();
    let b;
    try { b=Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0)); }
    catch { throw invalid(); }
    if(encode(b)!==s||(length&&b.length!==length))throw invalid();
    return b;
  }
  async function checkProfile(p) {
    const {id,name,box,proof}=p||{};
    if(typeof name!=='string'||!name.trim()||[...name].length>64||
      /[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(name))throw invalid();
    decode(box,32);
    const key=await crypto.subtle.importKey('raw',decode(id,32),'Ed25519',false,['verify']);
    if(!await crypto.subtle.verify('Ed25519',key,decode(proof,64),bytes(['common-room.box.v1',id,box])))
      throw Error('The contact’s keys do not match. Request a new invitation.');
    // Only these four public fields can appear in a shared code.
    return {profile:Object.freeze({id,name,box,proof}),key};
  }
  // WebRTC host candidates may contain a per-session mDNS name. Exclude
  // public, reflexive and relay addresses. Keep only the UDP data channel.
  function localAddress(s){
    if(/^[a-z0-9-]{1,63}\.local\.?$/i.test(s))return true;
    if(s.includes(':'))return s==='::1'||(/^(?:f[cd][a-f\d]{2}|fe[89ab][a-f\d]):/i.test(s)&&
      /^[\da-f:]{3,39}$/i.test(s));
    const fields=s.split('.');
    if(fields.length!==4||!fields.every(n=>/^(?:0|[1-9]\d{0,2})$/.test(n)&&Number(n)<=255))return false;
    const [a,b]=fields.map(Number);
    return a===10||a===127||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||
      (a===169&&b===254)||(a===100&&b>=64&&b<=127);
  }
  function cleanDescription(sdp) {
    if(typeof sdp!=='string'||sdp.length>limit||/[^\x20-\x7e\r\n]/.test(sdp))throw invalid();
    const out=[];
    let media=0,candidates=0;
    for(let line of sdp.trim().split(/\r?\n/)){
      if(!/^[a-z]=[^\r\n]{0,1024}$/.test(line))throw invalid();
      if(line.startsWith('m=')){
        if(!/^m=application \d+ UDP\/DTLS\/SCTP webrtc-datachannel$/i.test(line))throw invalid();
        media++;
      }
      if(line.startsWith('c='))line='c=IN IP4 0.0.0.0';
      if(/^a=candidate:/i.test(line)){
        const m=line.match(/^a=candidate:([\w+/.-]{1,64}) 1 udp (\d{1,10}) ([\w.:-]+) (\d{1,5}) typ host(?: .*)?$/i);
        if(!m||!localAddress(m[3])||+m[4]<1||+m[4]>65535||candidates>=16)continue;
        line='a=candidate:'+m[1]+' 1 udp '+m[2]+' '+m[3]+' '+m[4]+' typ host';
        candidates++;
      }
      if(/^a=remote-candidates:/i.test(line))continue;
      out.push(line);
    }
    if(media!==1||out[0]!=='v=0'||!out.some(s=>/^a=fingerprint:sha-256 (?:[0-9a-f]{2}:){31}[0-9a-f]{2}$/i.test(s)))throw invalid();
    if(!candidates)throw Error('No local connection found. Join a private Wi-Fi network, allow local network access and try again.');
    return out.join('\r\n')+'\r\n';
  }
  async function convert(input,stream){
    const reader=new Blob([input]).stream().pipeThrough(stream).getReader();
    const buffer=new Uint8Array(limit);
    let total=0;
    try{
      for(;;){
        const {value,done}=await reader.read();
        if(done)return buffer.slice(0,total);
        if(total+value.length>limit)throw invalid();
        buffer.set(value,total);total+=value.length;
      }
    }finally{await reader.cancel().catch(()=>{});}
  }
  async function pack(data){
    if(data.length>limit)throw invalid();
    if(typeof CompressionStream!=='undefined'&&typeof DecompressionStream!=='undefined'){
      try { return 'CR2.g'+encode(await convert(data,new CompressionStream('gzip'))); }
      catch {} // Browsers with partial compression support can emit plain codes.
    }
    return 'CR2.p'+encode(data);
  }
  function checkExpiry(t) {
    if(!Number.isSafeInteger(t)||t>Date.now()+ttl+5*60000)throw invalid();
    if(t<=Date.now())throw Error('This code expired. Ask for a fresh invitation and check both clocks.');
  }
  const hash=async data=>encode(await crypto.subtle.digest('SHA-256',data));
  const pairDomain='common-room.direct.v2',groupDomain='common-room.direct.group.v1';
  function domainFor(scope){
    if(scope==='')return pairDomain;
    decode(scope,32);
    return groupDomain;
  }
  // Both members already have the group ID. Sign it as local context
  // without putting it into the code. Pair signatures remain unchanged.
  const signedBytes=(payload,scope)=>bytes(scope===''?payload:[...payload,scope]);
  async function issue(type,p,sdp,sign,offer,scope=''){
    const expires=offer?.expires??Date.now()+ttl;
    checkExpiry(expires);
    const payload=[domainFor(scope),type,expires,offer?.digest??'',p.id,p.name,p.box,p.proof,cleanDescription(sdp)];
    const signature=await sign(signedBytes(payload,scope));
    decode(signature,64);
    const data=bytes([payload,signature]);
    return {code:await pack(data),digest:await hash(data),expires};
  }
  async function unpack(code,scope=''){
    const expected=domainFor(scope);
    if(typeof code!=='string'||code.length>limit*2)throw invalid();
    code=code.replace(/\s/g,'');
    if(!/^CR2\.[gp]/.test(code))throw invalid();
    const raw=decode(code.slice(5));
    if(code[4]==='g'&&typeof DecompressionStream==='undefined')
      throw Error('Open this code in a newer browser with gzip support.');
    let tuple;
    try{
      const data=code[4]==='g'?await convert(raw,new DecompressionStream('gzip')):raw;
      if(data.length>limit)throw invalid();
      tuple=JSON.parse(text.decode(data));
    }catch{throw invalid();}
    if(!Array.isArray(tuple)||tuple.length!==2||!Array.isArray(tuple[0])||tuple[0].length!==9)throw invalid();
    const [payload,signature]=tuple;
    const [domain,type,expires,previous,id,name,box,proof,sdp]=payload;
    if(domain!==expected){
      if(domain===groupDomain)throw Error('Open this code from the group you share.');
      if(domain===pairDomain)throw Error('Ask the other person to connect from the same group.');
      throw invalid();
    }
    if(!['offer','answer'].includes(type))throw invalid();
    if(type==='answer')decode(previous,32);else if(previous!=='')throw invalid();
    checkExpiry(expires);
    const {profile,key}=await checkProfile({id,name,box,proof});
    if(!await crypto.subtle.verify('Ed25519',key,decode(signature,64),signedBytes(payload,scope)))
      throw Error(scope?'Check that you both opened the same group and try a fresh code.':
        'This code changed in transit. Ask for a new copy.');
    if(cleanDescription(sdp)!==sdp)throw invalid();
    return {type,profile,expires,previous,sdp,digest:await hash(bytes(tuple))};
  }
  return {issue,unpack,checkProfile,checkExpiry,domainFor};
})();

async function readDirect(code,scope=''){
  const {type,profile,expires}=await directWire.unpack(code,scope);
  return {type,profile,expires};
}

function createDirect({onFrame,onStatus,onInterrupted,sign,scope=''}){
  directWire.domainFor(scope);
  const label='common-room.v2', maxFrame=48*1024, high=1024*1024, low=high/2;
  const utf8=new TextEncoder();
  let pc,channel,output,local=null,remote=null,pending=null,binding=null,status='idle';
  let timer,recovery,generation=0,accepting=false,interrupted=false;
  const info=()=>({local,remote,status,binding,interrupted});
  function change(value){
    if(value===status)return;
    status=value;
    onStatus?.(status);
  }
  function finish(result){
    generation++;
    clearTimeout(timer);clearTimeout(recovery);
    interrupted=false;recovery=null;
    const old=pc;
    output?.stop();
    pc=channel=pending=output=null;
    accepting=false;
    old?.close();
    change(result);
  }
  function reset(){
    if(pc)finish('closed');
    generation++;
    local=remote=pending=binding=null;
    return generation;
  }
  const current=id=>{if(generation!==id)throw Error('This connection was cancelled.');};
  // A single low-water event can release many frames. Keep an ordered
  // per-session queue, independent of the browser's own SCTP buffer. A hard
  // overflow ends the link so the next verified pairing can repair gaps.
  function sender(dc,id,fail){
    const queue=[];
    let queued=0,watchdog;
    dc.bufferedAmountLowThreshold=low;
    function drain(){
      if(id!==generation||interrupted||!queue.length||dc.bufferedAmount>low)return;
      if(dc.readyState!=='open')return fail();
      clearTimeout(watchdog);
      try{
        while(queue.length&&dc.bufferedAmount+queue[0].bytes<=high){
          const item=queue.shift();
          dc.send(item.text);
          queued-=item.bytes;
        }
      }catch{return fail();}
      if(queue.length)arm();
    }
    function arm(){
      // A stalled or suspended channel can miss the drain notification.
      watchdog=setTimeout(()=>{
        if(id!==generation||interrupted||!queue.length)return;
        if(dc.bufferedAmount<=low)drain();
        else fail();
      },15000);
    }
    dc.onbufferedamountlow=drain;
    return {
      write(text,bytes){
        if(!queue.length&&dc.bufferedAmount+bytes<=high){
          try{dc.send(text);return true;}catch{fail();return false;}
        }
        if(queue.length>=256||queued+bytes>high){fail();return false;}
        queue.push({text,bytes});queued+=bytes;
        if(queue.length===1)arm();
        return true;
      },
      pause(){clearTimeout(watchdog);},
      resume(){
        if(!queue.length)return;
        if(dc.bufferedAmount<=low)drain();
        else arm();
      },
      stop(){
        clearTimeout(watchdog);
        dc.onbufferedamountlow=null;
        queue.length=queued=0;
      }
    };
  }
  function start(id){
    if(typeof RTCPeerConnection==='undefined')throw Error('This browser cannot make a direct connection. Try a recent browser.');
    const conn=pc=new RTCPeerConnection({iceServers:[]});
    const fail=()=>{if(id===generation)finish('failed');};
    // A brief route loss can recover on the original ICE transport. Never
    // renegotiate or signal a second connection. The owner will repeat
    // inventory exchange when this exact ordered channel is usable again.
    let opened=false,beginFrames;
    function routeChanged(){
      if(id!==generation)return;
      const ice=conn.iceConnectionState,state=conn.connectionState;
      if(ice==='failed'||state==='failed')return fail();
      if(ice==='closed'||state==='closed')return finish('closed');
      if(!opened||channel?.readyState!=='open')return;
      const lost=ice==='disconnected'||state==='disconnected';
      const usable=(ice==='connected'||ice==='completed')&&(!state||state==='connected');
      if(status!=='connected'){
        // The original expiry and negotiation deadlines remain in force.
        if(!usable)return;
        if(!binding||!remote||!pending||Date.now()>=pending.expires)return fail();
        clearTimeout(timer);
        pending=null;
        beginFrames();
        return change('connected');
      }
      if(lost&&!interrupted){
        interrupted=true;
        output.pause();
        const token=recovery=setTimeout(()=>{
          if(interrupted&&token===recovery)fail();
        },45000);
        onInterrupted?.(true);
      }else if(interrupted&&usable){
        clearTimeout(recovery);recovery=null;
        interrupted=false;
        output.resume();
        if(id===generation)onInterrupted?.(false);
      }
    }
    conn.onconnectionstatechange=conn.oniceconnectionstatechange=routeChanged;
    function attach(dc){
      if(id!==generation||channel||dc.label!==label||!dc.ordered||
         dc.maxRetransmits!=null||dc.maxPacketLifeTime!=null){dc.close();return;}
      channel=dc;
      output=sender(dc,id,fail);
      dc.onclose=()=>{if(id===generation)finish('closed');};
      dc.onerror=fail;
      dc.onopen=()=>{opened=true;routeChanged();};
      // The other end may already have sent its approval before this
      // browser reports both routes ready. Hold it in the bounded sequence
      // until the initial binding and expiry checks have passed.
      let sequence=new Promise(resolve=>{beginFrames=resolve;}),waiting=0;
      dc.onmessage=e=>{
        if(id!==generation||!opened)return;
        if(typeof e.data!=='string'||e.data.length>maxFrame||utf8.encode(e.data).length>maxFrame||
           ++waiting>256)return fail();
        sequence=sequence.then(async()=>{
          if(id===generation)await onFrame(JSON.parse(e.data));
        }).catch(fail).finally(()=>waiting--);
      };
    }
    conn.ondatachannel=e=>attach(e.channel);
    if(!remote)attach(conn.createDataChannel(label,{ordered:true}));
    return conn;
  }
  async function gather(conn,id){
    const desc=remote?await conn.createAnswer():await conn.createOffer();
    await conn.setLocalDescription(desc);
    if(conn.iceGatheringState!=='complete'){
      await new Promise(resolve=>{
        const done=()=>{clearTimeout(timeout);conn.removeEventListener('icegatheringstatechange',check);resolve();};
        const check=()=>{if(conn.iceGatheringState==='complete')done();};
        const timeout=setTimeout(done,6000);
        conn.addEventListener('icegatheringstatechange',check);
        check();
      });
    }
    current(id);
    return conn.localDescription.sdp;
  }
  async function prepare(profile,code){
    const id=reset();
    try{
      const checked=await directWire.checkProfile(profile);
      const offer=code==null?null:await directWire.unpack(code,scope);
      current(id);
      local=checked.profile;
      if(offer){
        if(offer.type!=='offer')throw Error('Choose an invitation, not a reply.');
        remote=offer.profile;
        if(remote.id===local.id)throw Error('Ask someone else for their invitation.');
      }
      const conn=start(id);
      if(offer)await conn.setRemoteDescription({type:'offer',sdp:offer.sdp});
      const sdp=await gather(conn,id);
      const packet=await directWire.issue(offer?'answer':'offer',local,sdp,sign,offer,scope);
      current(id);
      pending=packet;
      if(offer)binding=packet.digest;
      timer=setTimeout(()=>finish('failed'),Math.max(0,packet.expires-Date.now()));
      change(offer?'connecting':'waiting');
      return packet.code;
    }catch(e){if(id===generation)finish('failed');throw e;}
  }
  async function checkReply(code){
    const id=generation;
    if(!pc||status!=='waiting'||accepting)throw Error('Open the device that created this invitation.');
    const answer=await directWire.unpack(code,scope);
    current(id);
    if(accepting||status!=='waiting')throw Error('This invitation already has a reply.');
    directWire.checkExpiry(pending.expires);
    if(answer.type!=='answer'||answer.previous!==pending.digest||answer.expires!==pending.expires)
      throw Error('This reply belongs to a different invitation.');
    if(answer.profile.id===local.id)throw Error('Choose someone else’s reply.');
    return answer;
  }
  async function accept(code){
    const id=generation;
    const answer=await checkReply(code);
    current(id);
    if(accepting||status!=='waiting')throw Error('This invitation already has a reply.');
    accepting=true;
    remote=answer.profile;
    binding=answer.digest;
    change('connecting');
    try{
      await pc.setRemoteDescription({type:'answer',sdp:answer.sdp});
      current(id);
      if(status!=='connected'){
        clearTimeout(timer);
        timer=setTimeout(()=>finish('failed'),Math.min(45000,Math.max(0,pending.expires-Date.now())));
      }
      return remote;
    }catch(e){if(id===generation)finish('failed');throw e;}
  }
  function send(frame){
    if(interrupted||status!=='connected'||channel?.readyState!=='open')return false;
    const target=output;
    let s;
    try {s=JSON.stringify(frame);}catch{return false;}
    if(!s||s.length>maxFrame||interrupted||target!==output)return false;
    const bytes=utf8.encode(s).length;
    return bytes<=maxFrame&&target.write(s,bytes);
  }
  return {info,offer:p=>prepare(p,null),answer:(code,p)=>prepare(p,code??''),checkReply,accept,send,close:()=>finish('closed')};
}
