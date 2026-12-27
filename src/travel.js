// Owner-only offline transfer. No active link, message file or invitation
// can trigger an install. The caller must review the exact encrypted bytes.
function createProfileTransfer({run,transact,refresh,broadcast,encode,decode,shared,
    current,checkDevice,checkPin,peers,verifyDevice,verifyContact,pairRooms,sameProfile}){
  const domain='common-room.pocket.backup.v1',header=new TextEncoder().encode('CRB1\n');
  const limit=16*1024*1024,postLimit=20000,rosterLimit=500;
  const stores=['device','contacts','journal'];
  const wire=createGroupWire({});
  const {stateRange,stateKey,historyKey,indexKey}=shared;
  const invalid=()=>Error('This profile could not be verified. Check the file and recovery key.');
  const occupied=()=>Error('Restore requires an empty browser profile. Your existing data stays here.');
  const stale=()=>Error('Review this backup again before restoring.');
  const tooLarge=()=>Error('This profile exceeds the backup limit. Keep the original device and its site data.');
  const check=ok=>{if(!ok)throw invalid();};
  const time=n=>Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000;
  const exact=(obj,fields)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&
    Object.keys(obj).length===fields.length&&fields.every(k=>Object.hasOwn(obj,k));
  const publicFields=['id','name','box','proof'];
  function recoveryKey(text){
    if(typeof text!=='string'||text.length>256)throw invalid();
    const hex=text.replace(/[ \t\r\n\f\v]/g,'');
    if(!/^[0-9a-fA-F]{64}$/.test(hex))throw invalid();
    return Uint8Array.from(hex.match(/../g),h=>parseInt(h,16));
  }
  function encrypt(bytes){
    const key=nacl.randomBytes(32),nonce=nacl.randomBytes(24);
    try{
      if(bytes.length+header.length+40>limit)throw tooLarge();
      const cipher=nacl.secretbox(bytes,nonce,key);
      const output=new Uint8Array(header.length+nonce.length+cipher.length);
      output.set(header);output.set(nonce,header.length);output.set(cipher,header.length+nonce.length);
      const code=Array.from(key,n=>n.toString(16).padStart(2,'0')).join('').toUpperCase();
      return {bytes:output,key:code.match(/.{8}/g).join(' ')};
    }finally{bytes.fill(0);key.fill(0);}
  }
  function open(bytes,text){
    check(header.every((byte,i)=>bytes[i]===byte));
    const key=recoveryKey(text),offset=header.length+24;
    let clear;
    try{
      clear=nacl.secretbox.open(bytes.subarray(offset),bytes.subarray(header.length,offset),key);
      check(clear);
      const data=decode(clear);
      // Reject ambiguous objects, duplicate keys and non-canonical numbers.
      const canonical=encode(data);
      try{check(nacl.verify(clear,canonical));}finally{canonical.fill(0);}
      return data;
    }finally{key.fill(0);clear?.fill(0);}
  }
  // Derive authority only from the original key proofs, approved contacts
  // and signed group records. A backup cannot override local room policy.
  async function inspect(data){
    check(Array.isArray(data)&&data.length===7&&data[0]===domain);
    const [,created,lastTime,keys,contacts,events,groups]=data;
    check(time(created)&&time(lastTime)&&Array.isArray(keys)&&keys.length===3);
    check(Array.isArray(contacts)&&contacts.length<=rosterLimit&&Array.isArray(groups)&&
          groups.length<=rosterLimit&&Array.isArray(events)&&events.length<=postLimit);
    const [self,secret,box]=keys;
    check(exact(self,publicFields));
    relayDecode(secret,48).fill(0);
    const device={profile:self,identity:{id:self.id,secret},secret:box};
    const own=await verifyDevice(device);
    const approved=new Map(),routes=new Map(),seen=new Set(),rooms=new Set();
    try{
      for(const p of contacts){
        check(exact(p,publicFields)&&!approved.has(p.id));
        await verifyContact(p,self,own.secret);
        approved.set(p.id,p);
        for(const {id} of Object.values(await pairRooms(self.id,p.id))){
          check(!routes.has(id));routes.set(id,p.id);
        }
      }
    }finally{own.secret.fill(0);}
    async function record(e){
      check(e&&!seen.has(e.id)&&seen.size<postLimit);
      await verifyPost(e);
      check(e.author!==self.id||e.time<=lastTime);
      seen.add(e.id);
    }
    for(const e of events){
      check(e&&routes.has(e.room)&&(e.author===self.id||e.author===routes.get(e.room)));
      await record(e);
    }
    let live=0,pending=0;
    for(const row of groups){
      check(Array.isArray(row)&&row.length===4);
      const [id,state,targets,posts]=row;
      relayDecode(id,32);
      check(!rooms.has(id)&&!routes.has(id)&&Array.isArray(posts)&&posts.length+seen.size<=postLimit);
      rooms.add(id);
      if(state===null){check(targets===null&&!posts.length);continue;}
      const founder=state.creator===self.id;
      check(state.id===id&&(founder?Array.isArray(targets):targets===null));
      const verified=await wire.inspect(state,targets??undefined);
      const disclosed=verified.introductions.map(x=>x.profile);
      const roster=targets||disclosed;
      for(const member of roster){
        if(member.id===self.id)check(sameProfile(member,self));
        else if(founder||member.id===verified.creator)check(sameProfile(member,approved.get(member.id)));
      }
      // Guests hold either an offer, their own introduction, or the full roster.
      if(!founder&&disclosed.length>1)check(disclosed.some(p=>p.id===self.id));
      if(verified.joins.length===3)live++;
      else{check(!posts.length);pending++;}
      for(const event of posts){
        check(event?.room===id&&disclosed.some(p=>p.id===event.author));
        await record(event);
      }
    }
    return {device,contacts,events,groups,routes,lastTime,
      info:{id:self.id,name:self.name,created,contacts:contacts.length,posts:seen.size,groups:live,pending,dismissed:groups.length-live-pending}};
  }
  // Snapshot all stores in one read transaction. No sequence number, old
  // storage key, report flag or live route belongs in a portable profile.
  async function snapshot(){
    if(!current())throw Error('Create a profile before making a backup.');
    const raw=await transact(stores,false,(get,finish,guard)=>{
      const db=get('device'),out={};
      db.get('self').onsuccess=e=>{out.device=e.target.result;};
      db.get('time').onsuccess=e=>{out.clock=e.target.result??0;};
      get('contacts').getAll(undefined,rosterLimit+1).onsuccess=e=>{out.contacts=e.target.result;};
      get('journal').getAll(undefined,postLimit+1).onsuccess=e=>{out.log=e.target.result;};
      db.getAll(stateRange,rosterLimit+1).onsuccess=e=>guard(()=>{
        out.heads=e.target.result;
        if(out.heads.length>rosterLimit)throw tooLarge();
        let count=0;
        for(const row of out.heads){
          check(Number.isSafeInteger(row.count)&&row.count>=0);
          if((count+=row.count)>postLimit)throw tooLarge();
          row.posts=[];
          if(row.count)db.getAll(IDBKeyRange.bound(historyKey(row.id,1),historyKey(row.id,row.count)),
            row.count+1).onsuccess=r=>{row.posts=r.target.result;};
        }
      });
      finish(out);
    });
    checkDevice(raw.device);
    const pins=new Map(raw.contacts.map(p=>[p.id,p]));
    for(const {profile} of peers.values())checkPin(profile,pins.get(profile.id));
    if(raw.contacts.length>rosterLimit||raw.log.length+raw.heads.reduce((n,h)=>n+h.count,0)>postLimit)
      throw tooLarge();
    const d=raw.device,archive=relayDecode(d.archive,32);
    let clock=raw.clock;
    function unseal(row){
      const clear=nacl.secretbox.open(row.cipher,row.nonce,archive);
      check(clear);
      try{return decode(clear);}finally{clear.fill(0);}
    }
    function readPost(row){
      const event=unseal(row);
      if(event.author===d.profile.id)clock=Math.max(clock,event.time);
      return event;
    }
    try{
      const events=raw.log.map(row=>{
        const event=readPost(row);
        check(event.id===row.id);
        return event;
      });
      const groups=raw.heads.map(row=>{
        const value=unseal(row);
        check(value.owner===d.profile.id&&value.id===row.id&&row.posts.length===row.count);
        return [row.id,value.left?null:value.state,value.left?null:value.targets,row.posts.map(readPost)];
      });
      const data=[domain,Date.now(),clock,[d.profile,d.identity.secret,d.secret],raw.contacts,events,groups];
      const {info,routes}=await inspect(data);
      check(events.every((e,i)=>routes.get(e.room)===raw.log[i].peer));
      return {...encrypt(encode(data)),info:{...info,canRestore:false}};
    }finally{archive.fill(0);}
  }
  // Prepare fresh local storage before opening a transaction. A failed
  // quota check, competing tab or late cancellation must leave no half user.
  async function install(plan,stillCurrent,onSaved){
    const {device,contacts,events,groups,routes,lastTime}=plan;
    const key=nacl.randomBytes(32),rows=[],journal=[];
    function seal(value){
      const nonce=nacl.randomBytes(24),plain=encode(value);
      try{return {nonce,cipher:nacl.secretbox(plain,nonce,key)};}
      finally{plain.fill(0);}
    }
    try{
      rows.push(['self',{...device,archive:relayEncode(key)}],['time',lastTime]);
      for(const event of events)journal.push({id:event.id,peer:routes.get(event.room),...seal(event)});
      for(const [id,state,targets,posts] of groups){
        const owner=device.profile.id;
        const value=state?{id,owner,state,targets}:{id,owner,left:true};
        rows.push([stateKey(id),{id,count:posts.length,...seal(value)}]);
        posts.forEach((event,i)=>{
          rows.push([historyKey(id,i+1),seal(event)],[indexKey(id,event.id),true]);
        });
      }
    }finally{key.fill(0);}
    try{
      await transact(stores,true,(get,finish,guard)=>{
        installing=get('device').transaction;
        let remaining=stores.length;
        for(const name of stores)get(name).count().onsuccess=e=>guard(()=>{
          if(e.target.result||current())throw occupied();
          if(--remaining)return;
          if(!stillCurrent())throw stale();
          for(const [k,value] of rows)get('device').add(value,k);
          for(const p of contacts)get('contacts').add(p);
          for(const event of journal)get('journal').add(event);
          finish(true);
        });
      });
    }finally{installing=null;}
    broadcast();
    // The transaction is durable even if reading it back fails. Retire
    // the empty-profile UI before starting that separate, fallible step.
    try{onSaved?.();}finally{await refresh();}
    return current();
  }
  let review,epoch=0,installing;
  function cancelProfileReview(){
    review=null;epoch++;
    try{installing?.abort();}catch{} // Already committed or aborted.
  }
  function checkedInput(bytes){
    if(!(bytes instanceof Uint8Array)||bytes.byteLength>limit||bytes.byteLength<=header.length+40)
      throw invalid();
    return new Uint8Array(bytes);
  }
  async function read(bytes,key){
    try{return await inspect(open(bytes,key));}catch{throw invalid();}
  }
  function reviewProfile(input,key){
    cancelProfileReview();
    const token=epoch,bytes=checkedInput(input);
    return run(async()=>{
      const plan=await read(bytes,key);
      const digest=await postDigest(bytes);
      if(token!==epoch)throw stale();
      const me=current();
      if(me&&!sameProfile(me,plan.device.profile))throw Error('This file belongs to a different profile.');
      const info=Object.freeze({...plan.info,canRestore:!me});
      if(!me)review={digest,info,expires:Date.now()+300000};
      return info;
    });
  }
  function restoreProfile(input,key,info,onSaved){
    const prior=review;
    cancelProfileReview();
    const token=epoch;
    const stillCurrent=()=>prior&&token===epoch&&prior.info===info&&Date.now()<prior.expires;
    if(!stillCurrent())return Promise.reject(stale());
    const bytes=checkedInput(input);
    return run(async()=>{
      if(current())throw occupied();
      if(!stillCurrent()||prior.digest!==await postDigest(bytes))throw stale();
      const plan=await read(bytes,key);
      if(!stillCurrent())throw stale();
      return install(plan,stillCurrent,onSaved);
    });
  }
  return {backupProfile:()=>run(snapshot),reviewProfile,restoreProfile,cancelProfileReview};
}
