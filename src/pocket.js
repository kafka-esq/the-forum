// Each saved contact gets an independent pair engine. A shared conversation
// uses a separate engine, roster and journal after unanimous consent. The
// caller explicitly approves a contact before attaching either transport.
async function openPocket({onChange=()=>{}}={}) {
  const api=relayCrypto();
  if(!globalThis.indexedDB)throw Error('Allow this browser to save data before setting up The Forum.');
  const database='common-room-pocket-v2';
  function connect(initial){return new Promise((resolve,reject)=>{
    const req=indexedDB.open(database,1);
    let blocked=false;
    req.onblocked=()=>{
      blocked=true;
      reject(Error('Close other tabs of The Forum and try again.'));
    };
    req.onupgradeneeded=()=>{
      // Never create an empty replacement for an interrupted session.
      if(!initial||blocked){req.transaction.abort();return;}
      const store=req.result;
      store.createObjectStore('device');
      store.createObjectStore('contacts',{keyPath:'id'});
      const journal=store.createObjectStore('journal',{keyPath:'seq',autoIncrement:true});
      journal.createIndex('id','id',{unique:true});
    };
    req.onerror=()=>reject(Error('Cannot open this profile. Allow browser storage and try again.'));
    req.onsuccess=()=>blocked?req.result.close():resolve(req.result);
  });}
  let db=await connect(true);
  // A suspended browser can discard the connection. Like Dexie #1398,
  // recover only when starting the transaction failed synchronously.
  // run() serializes callers. Never repeat a body that might have written.
  async function reconnect(){
    const candidate=await connect(false);
    try{
      if(closed)throw Error('Reopen this profile.');
      candidate.onversionchange=close;
      const device=await new Promise((resolve,reject)=>{
        const tx=candidate.transaction('device','readonly');
        const req=tx.objectStore('device').get('self');
        tx.onabort=()=>reject(tx.error||Error('Could not check the saved profile.'));
        tx.oncomplete=()=>resolve(req.result);
      });
      if(closed)throw Error('Reopen this profile.');
      checkDevice(device);
      db.close();
      db=candidate;
    }catch(e){candidate.close();throw e;}
  }
  // Keep all read/modify/write steps inside IndexedDB callbacks so neither
  // backgrounding a tab nor awaiting cryptography can split a transaction.
  async function transact(stores,write,body,contact) {
    if(closed)throw Error('Reopen this profile.');
    const mode=write?'readwrite':'readonly';
    // Guard both the clock reservation and final journal transaction. A
    // successful check before signing cannot protect a write made afterwards.
    const guarded=write&&!!own;
    if(guarded)stores=[...new Set([...stores,'device',...(contact?['contacts']:[])])];
    let tx;
    try{tx=db.transaction(stores,mode);}
    catch(e){
      if(closed||!own||e.name!=='InvalidStateError')throw e;
      await reconnect();
      tx=db.transaction(stores,mode);
    }
    return new Promise((resolve,reject)=>{
      let result;
      tx.onabort=()=>reject(tx.error||Error('The browser could not save the change.'));
      tx.oncomplete=()=>resolve(result);
      const get=key=>tx.objectStore(key);
      const apply=()=>body(get,v=>{result=v;},guard);
      function guard(fn){
        try{fn();}catch(e){reject(e);try{tx.abort();}catch{}}
      }
      guard(()=>{
        if(!guarded)return apply();
        get('device').get('self').onsuccess=e=>guard(()=>{
          checkDevice(e.target.result);
          if(!contact)return apply();
          get('contacts').get(contact.id).onsuccess=r=>guard(()=>{
            checkPin(contact,r.target.result);
            apply();
          });
        });
      });
    });
  }
  const utf8=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true});
  const encode=x=>utf8.encode(JSON.stringify(x));
  const decode=b=>JSON.parse(decoder.decode(b));
  const maxCode=2*1024*1024,maxEvents=2000;
  function toText(b){
    if(b.length>maxCode)throw Error('This exchange is too large. Connect directly instead.');
    let s='';
    for(let i=0;i<b.length;i+=16384)s+=String.fromCharCode(...b.subarray(i,i+16384));
    return btoa(s).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  }
  function fromText(t) {
    if(typeof t!=='string'||!t.length||t.length>maxCode||!/^[\w-]+$/.test(t))throw Error('Incomplete exchange.');
    const b=Uint8Array.from(atob(t.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
    if(toText(b)!==t)throw Error('Invalid exchange.');
    return b;
  }
  function readText(code,prefix,limit){
    if(typeof code!=='string'||code.length>limit||!code.trim().startsWith(prefix))
      throw Error('Choose a complete Forum '+(prefix==='CRC2.'?'contact card.':'message file.'));
    try{return decode(fromText(code.replace(/\s/g,'').slice(prefix.length)));}
    catch{throw Error('This file is damaged or incomplete. Ask for a new copy.');}
  }
  let identity,own=null,privateKey,boxSecret,archive,seq=0,closed=false,ready=false,tail=Promise.resolve();
  const peers=new Map(),rooms=new Map(),links=new Map();
  function run(fn){
    const task=tail.then(()=>{if(closed)throw Error('Reopen this profile.');return fn();});
    tail=task.catch(()=>{});
    return task;
  }
  let channel;
  try{channel=new BroadcastChannel(database);}catch{} // Refresh on visibility change when unavailable.
  function notify(){try{onChange();}catch(e){console.error(e);}}
  function broadcast(kind='refresh'){try{channel?.postMessage(kind);}catch{}}
  function requireMe(){
    if(!own)throw Error('Create your profile first.');
    return own;
  }
  function peer(id){
    const entry=peers.get(id);
    if(!entry)throw Error('Add this contact first and compare their card with them.');
    return entry;
  }
  const sign=async b=>{
    requireMe();
    return relayEncode(await api.sign('Ed25519',privateKey,b));
  };
  const verify=async (key,signature,payload)=>{
    if(!await api.verify('Ed25519',key,relayDecode(signature,64),encode(payload)))
      throw Error('The signature does not match. Ask for another copy.');
  };
  async function verifyContact(value,self,secret){
    const {profile,key}=await directWire.checkProfile(value);
    if(profile.id===self.id||profile.box===self.box)throw Error('Ask the other person for their card.');
    const shared=nacl.scalarMult(secret,relayDecode(profile.box,32));
    const valid=shared.some(x=>x!==0);
    shared.fill(0);
    if(!valid)throw Error('Invalid contact key.');
    return {profile,key};
  }
  async function checkContact(value){
    const {profile,key}=await verifyContact(value,requireMe(),boxSecret);
    const prior=peers.get(profile.id)?.profile;
    if(prior&&(prior.box!==profile.box||prior.name!==profile.name))
      throw Error('This contact has changed. Check their original key and name before continuing.');
    return {profile,key};
  }
  const sameProfile=(a,b)=>!!b&&a.id===b.id&&a.name===b.name&&a.box===b.box&&a.proof===b.proof;
  function checkDevice(d){
    if(!sameProfile(own,d?.profile)||d.identity?.id!==identity.id||
       d.identity.secret!==identity.secret||d.archive!==relayEncode(archive)||d.secret!==relayEncode(boxSecret))
      throw Error('This browser profile changed. Reopen the app and check your identity.');
  }
  function checkPin(expected,stored){
    if(!sameProfile(expected,stored))
      throw Error('This saved contact changed. Reopen the app and compare contact cards before continuing.');
  }
  async function verifyDevice(d){
    const {profile,key}=await directWire.checkProfile(d.profile);
    if(d.identity.id!==profile.id)throw Error('The saved signing identity has changed.');
    const privateSigner=await api.importKey('pkcs8',relayDecode(d.identity.secret),'Ed25519',false,['sign']);
    // checkProfile verified the saved proof. Independently verify that
    // this device can still sign for that public identity. Do not require
    // two valid signatures to have identical bytes or replace its proof.
    const check=encode(['common-room.device-check.v1',profile.id,relayEncode(nacl.randomBytes(32))]);
    const signed=await api.sign('Ed25519',privateSigner,check);
    const secret=relayDecode(d.secret,32);
    if(!await api.verify('Ed25519',key,signed,check)||
       relayEncode(nacl.box.keyPair.fromSecretKey(secret).publicKey)!==profile.box)
      throw Error('The saved identity is damaged. Keep your original browser data.');
    return {profile,secret,privateSigner};
  }
  async function installDevice(d){
    const {profile,secret,privateSigner}=await verifyDevice(d);
    archive=relayDecode(d.archive,32);
    boxSecret=secret;
    privateKey=privateSigner;
    identity=d.identity;
    own=profile;
  }
  async function pairRooms(self,id){
    const members=Object.freeze([self,id].sort());
    const pair={};
    for(const format of ['chat','board']){
      const key=await postDigest(encode(['common-room.pocket.room.v2',members,format]));
      pair[format]=Object.freeze({id:key,name:format==='chat'?'Chat':'Board',format,members});
    }
    return pair;
  }
  async function installContact(record){
    const {profile,key}=await checkContact(record);
    const id=profile.id,pair=await pairRooms(own.id,id);
    const engine=await createPeer({identity,rooms:[pair.chat,pair.board],
      send:(to,frame)=>links.get(to)?.emit(frame),neighbours:()=>links.has(id)?[id]:[]});
    for(const room of Object.values(pair))rooms.set(room.id,room);
    peers.set(id,{profile,key,pair,engine});
  }
  const hasRoom=(entry,r)=>r===entry.pair.chat.id||r===entry.pair.board.id;
  function getRoom(id,format){
    if(format!=='chat'&&format!=='board')throw Error('Choose chat or board.');
    return peer(id).pair[format];
  }
  // One local bit per post we wrote. No peer list, count, timestamp or read
  // signal. Reports belong to the device, never the signed history or files.
  const copies=new Set(),copyStamp='forum.copy.revision';
  let seenStamp;
  const stamp=()=>relayEncode(nacl.randomBytes(16));
  function clearCopies(db,room){
    db.delete(IDBKeyRange.bound(['forum.copy',room],['forum.copy',room,[]]));
    db.put({id:stamp()},copyStamp);
  }
  async function report(engine,room,ids,contact,revision){
    const fresh=new Set();
    for(const id of ids){
      const event=engine.get(id);
      if(event?.room===room&&event.author===own.id&&!copies.has(room+'.'+id))fresh.add(id);
    }
    if(!fresh.size)return;
    const next=stamp();
    try{
      const saved=await transact(['device'],true,(get,finish,guard)=>{
        const db=get('device');
        const save=()=>{db.get(copyStamp).onsuccess=e=>guard(()=>{
          for(const id of fresh){
            const nonce=nacl.randomBytes(nacl.secretbox.nonceLength);
            db.put({nonce,cipher:nacl.secretbox(encode(['forum.copy',room,id]),nonce,archive)},['forum.copy',room,id]);
          }
          const previous=e.target.result?.id;
          // Keep one bounded change hint. A neighbouring tab can verify
          // only new rows. A missed change or a removal forces a full read.
          const recent=fresh.size<=128?{previous,room,ids:[...fresh]}:{};
          db.put({id:next,...recent},copyStamp);finish({previous});
        });};
        if(!revision)return save();
        // A delayed inventory cannot restore reports after another tab left.
        db.get(['forum.group',room]).onsuccess=e=>guard(()=>{
          if(e.target.result&&relayEncode(e.target.result.nonce)===revision)save();
        });
      },contact);
      if(!saved||closed)return;
      broadcast();
      if(seenStamp!==saved.previous)return await refresh();
      for(const id of fresh)copies.add(room+'.'+id);
      seenStamp=next;notify();
    }catch{
      // A status is optional. Never retry a committed post or claim success
      // for a report whose own local transaction failed.
    }
  }
  const pendingPosts=new Set();
  async function refresh(){
    const rows=await transact(['device','contacts','journal'],false,(get,finish)=>{
      const snapshot={};
      const db=get('device');
      db.get(localDrafts.consent).onsuccess=e=>{
        snapshot.draftToken=e.target.result;
        if(!ready&&snapshot.draftToken)db.getAll(localDrafts.range).onsuccess=r=>{snapshot.drafts=r.target.result;};
      };
      db.get(copyStamp).onsuccess=e=>{
        const hint=e.target.result;
        snapshot.stamp=hint?.id;
        if(snapshot.stamp===seenStamp)return;
        if(seenStamp&&hint?.previous===seenStamp&&typeof hint.room==='string'&&
           Array.isArray(hint.ids)&&hint.ids.length<=128&&hint.ids.every(id=>typeof id==='string')){
          snapshot.incremental=true;snapshot.copies=[];
          for(const id of hint.ids)db.get(['forum.copy',hint.room,id]).onsuccess=r=>snapshot.copies.push(r.target.result);
        }else db.getAll(IDBKeyRange.bound(['forum.copy'],['forum.copy',[]])).onsuccess=r=>{snapshot.copies=r.target.result;};
      };
      get('device').getAll(shared.stateRange).onsuccess=e=>{snapshot.groups=e.target.result;};
      get('device').get('self').onsuccess=e=>{snapshot.device=e.target.result;};
      get('contacts').getAll().onsuccess=e=>{snapshot.contacts=e.target.result;};
      get('journal').getAll(IDBKeyRange.lowerBound(seq,true)).onsuccess=e=>{snapshot.events=e.target.result;};
      finish(snapshot);
    });
    if(!rows.device&&!own&&!rows.contacts.length&&!rows.events.length&&!rows.groups.length)return;
    if(!rows.device)throw Error('This browser profile changed. Reopen the app.');
    let changed=!own;
    if(!own)await installDevice(rows.device);
    else checkDevice(rows.device);
    const stored=new Map(rows.contacts.map(c=>[c.id,c]));
    for(const {profile} of peers.values())checkPin(profile,stored.get(profile.id));
    for(const profile of rows.contacts)if(!peers.has(profile.id)){
      await installContact(profile);changed=true;
    }
    for(const row of rows.events){
      const entry=peer(row.peer);
      const plain=nacl.secretbox.open(row.cipher,row.nonce,archive);
      if(!plain)throw Error('A saved conversation could not be opened.');
      const event=decode(plain);
      if(row.id!==event.id||!hasRoom(entry,event.room)||
         !await entry.engine.receive(row.peer,{type:'EVENT',room:event.room,event}))
        throw Error('A saved conversation did not pass verification.');
      seq=row.seq;changed=true;
      // Send only after a durable write, including messages composed by a
      // different tab. The next inventory can repair a missed announcement.
      try{links.get(row.peer)?.emit({type:'HAVE',room:event.room,ids:[event.id]});}catch{}
    }
    if(await shared.load(rows.groups)){
      localDrafts.prune();changed=true;
    }
    if(!ready)localDrafts.load(rows.draftToken,rows.drafts||[]);
    else if(localDrafts.revoked(rows.draftToken))changed=true;
    if(rows.copies){
      if(!rows.incremental)copies.clear();
      for(const row of rows.copies){
        try{
          const [tag,room,id]=decode(nacl.secretbox.open(row.cipher,row.nonce,archive));
          if(tag==='forum.copy')copies.add(room+'.'+id);
        }catch{} // Damage to an optional indicator cannot lock out a profile.
      }
      seenStamp=rows.stamp;changed=true;
    }
    if(pendingPosts.size){pendingPosts.clear();changed=true;}
    if(changed&&ready)notify();
  }
  // Called only after the append and any matching draft removal committed.
  // Retry the read, never the signed write. A persistent read failure must
  // leave the author with a way to refresh instead of a second Send.
  async function afterAppend(added,localPost){
    if(added)broadcast();
    try{await refresh();}
    catch(error){
      if(!localPost)throw error;
      try{await refresh();}
      catch{pendingPosts.add(localPost.room);notify();}
    }
  }
  async function register(name){
    if(own)throw Error('A profile is already saved here.');
    if(typeof name!=='string'||!name.trim()||[...name.trim()].length>64||
       /[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(name))
      throw Error('Choose a name with 1 to 64 characters on one line.');
    const identity=await newIdentity();
    const key=await api.importKey('pkcs8',relayDecode(identity.secret),'Ed25519',false,['sign']);
    const keys=nacl.box.keyPair();
    const box=relayEncode(keys.publicKey);
    const proof=relayEncode(await api.sign('Ed25519',key,encode(['common-room.box.v1',identity.id,box])));
    const profile={id:identity.id,name:name.trim().normalize('NFC'),box,proof};
    const record={profile,identity,secret:relayEncode(keys.secretKey),archive:relayEncode(nacl.randomBytes(32))};
    try{await transact(['device'],true,get=>get('device').add(record,'self'));}
    catch(e){
      if(e.name!=='ConstraintError')throw e;
      await refresh();throw Error('Another tab has already created this profile.');
    }
    // A successful transaction and the following read are distinct. Never
    // offer to create another identity if only the second step failed.
    broadcast();
    try{
      await refresh();
      if(own?.id!==profile.id)throw Error('Profile changed.');
    }catch{
      const error=Error('The profile was saved but could not be reopened.');
      error.savedId=profile.id;
      throw error;
    }
    return own;
  }
  async function add(input){
    const {profile}=await checkContact(input);
    if(peers.has(profile.id))await refresh();
    else{
      try{await transact(['contacts'],true,get=>get('contacts').add(profile));}
      catch(e){if(e.name!=='ConstraintError')throw e;}
      await refresh();broadcast();
      await checkContact(profile); // A concurrent tab may have pinned a different card.
    }
    return peer(profile.id).profile;
  }
  // A reconnect must start with a contact already selected on this device.
  // Match the entire verified, frozen pin and recheck it on disk, including
  // when attaching after both approvals. Never repair a missing pin here.
  async function checkSaved(id,input){
    const saved=peer(id).profile;
    if(input?.id!==id)throw Error('This code belongs to someone else. Ask your contact for their code.');
    checkPin(saved,input);
    await refresh();
    if(closed)throw Error('Reopen this profile.');
    return saved;
  }
  // Never hold the store's write queue while waiting for the other person.
  // A temporary, shared context for this exchange. Never resolve it or
  // pass it to fetch. Ordinary meetings always use the current site.
  function routeContext(room,helperOrigin,period){
    const invalid=()=>Error('Invalid route.');
    if(helperOrigin===undefined){
      if(period!==undefined)throw invalid();
      return {origin:location.origin};
    }
    if(room||typeof helperOrigin!=='string'||!/^https:\/\/(?:help|match)-[0-9a-f]{32}\.invalid$/.test(helperOrigin))throw invalid();
    if(period===undefined){
      if(helperOrigin.startsWith('https://match-'))throw invalid();
      return {origin:helperOrigin};
    }
    if(!Number.isSafeInteger(period)||period<0||Math.abs(period-Math.floor(Date.now()/300000))>1)throw invalid();
    // Only the hello and its transcript share this period. Offer expiry,
    // signed invitations, posts and transport timeouts keep their own clocks.
    return {origin:helperOrigin,now:()=>period*300000};
  }
  async function meet(id,room,pin,{signal,exchange,offer,answer,accept,helperOrigin,helperPeriod}){
    const approved=room?await shared.api.checkGroupMember(room,id,pin):await run(()=>checkSaved(id,pin));
    return exchangeMeeting({me:requireMe(),peer:approved,room,secret:boxSecret,nacl,
      ...routeContext(room,helperOrigin,helperPeriod),signal,exchange,offer,answer,accept});
  }
  async function findPath(id,pin,{signal,callers,onFrame,onStatus}){
    const saved=await run(()=>checkSaved(id,pin));
    const {pair}=peer(id);
    return pathChoice({me:requireMe(),peer:saved,room:pair.chat.id,board:pair.board.id,
      secret:boxSecret,nacl,signal,callers,onFrame,onStatus});
  }
  async function siteLink(id,room,pin,{signal,exchange,onFrame,onStatus,helperOrigin,helperPeriod}){
    const peer=room?await shared.api.checkGroupMember(room,id,pin):await run(()=>checkSaved(id,pin));
    return createSiteLink({me:requireMe(),peer,room,secret:boxSecret,nacl,
      ...routeContext(room,helperOrigin,helperPeriod),signal,exchange,onFrame,onStatus});
  }
  async function attach(resolveContact,send,groups){
    if(typeof send!=='function')throw Error('A connection is required.');
    const {id}=await resolveContact();
    links.get(id)?.stop();
    const connection=delivery(send,(room,key)=>hasRoom(peer(id),room)?
      peer(id).engine.get(key):shared.hasEvent(room,key),
      room=>hasRoom(peer(id),room)||(groups===true&&shared.canSync(room,id)),send.paged);
    connection.groups=groups===true;
    // This is deliberately disjoint from groups. Never grant the post engine
    // a group route on a paged personal connection.
    if(!connection.groups&&send.paged===true&&send.membership===true)
      connection.membership=new Map();
    links.set(id,connection);
    const detach=()=>{connection.stop();if(links.get(id)===connection)links.delete(id);};
    detach.pause=connection.pause;
    return detach;
  }
  // Append-only storage. No whole-history snapshots and no last-writer wins.
  async function store(id,events,localPost){
    const rows=events.map(event=>{
      const nonce=nacl.randomBytes(nacl.secretbox.nonceLength);
      return {id:event.id,peer:id,nonce,cipher:nacl.secretbox(encode(event),nonce,archive)};
    });
    const added=[];
    await transact(['journal'],true,get=>{
      const log=get('journal');
      if(localPost)localDrafts.sent(get('device'),localPost);
      for(const row of rows)log.index('id').getKey(row.id).onsuccess=e=>{
        if(e.target.result===undefined){log.add(row);added.push(row.id);}
      };
    },peer(id).profile);
    await afterAppend(added.length,localPost);
    return added;
  }
  async function reserveTime(contact){
    // Reserve across tabs before signing to distinguish identical messages
    // posted in the same millisecond. Gaps after a failed write are harmless.
    return transact(['device'],true,(get,finish)=>{
      const device=get('device');
      device.get('time').onsuccess=e=>{
        const time=Math.max(Date.now(),(e.target.result||0)+1);
        device.put(time,'time');finish(time);
      };
    },contact);
  }
  async function post(id,format,text,parent=null){
    const {engine}=peer(id),room=getRoom(id,format);
    if(parent!==null&&engine.get(parent)?.room!==room.id)throw Error('Choose a topic from this conversation.');
    const event=await signPost(identity,room.id,text,parent,await reserveTime(peer(id).profile));
    await store(id,[event],event);
    return event;
  }
  // An inventory can describe thousands of posts faster than a phone can
  // verify and commit them. Keep the usual HAVE/WANT/EVENT wire format but
  // request the next records only as the preceding writes complete.
  function delivery(send,hasEvent,allowed=()=>true,paged=false){
    const waiting=new Map(),outstanding=new Map();
    const inventory=paged?relayInventory(send):null;
    let timer,paused=false,credit=null,lastPage=0;
    function advance(){
      if(!credit||waiting.size||outstanding.size||paused)return;
      const frame=credit;
      credit=null;
      if(allowed(frame.room))send(frame);
    }
    function pump(){
      clearTimeout(timer);
      if(paused)return;
      if(!waiting.size&&!outstanding.size)return advance();
      const now=Date.now(),batches=new Map();
      // A peer may go away or lose a copy. One missing response must not
      // stall the conversation. The next inventory can request it again.
      for(const [key,{deadline}] of outstanding)if(now>=deadline)outstanding.delete(key);
      for(const [token,{key,room}] of waiting){
        if(outstanding.size>=16)break;
        waiting.delete(token);
        if(!allowed(room)||hasEvent(room,key))continue;
        outstanding.set(token,{key,room,deadline:now+20000});
        if(!batches.has(room))batches.set(room,[]);
        batches.get(room).push(key);
      }
      if(outstanding.size)timer=setTimeout(pump,Math.max(0,Math.min(...Array.from(outstanding.values(),item=>item.deadline))-now));
      for(const [room,ids] of batches)send({type:'WANT',room,ids});
      advance();
    }
    return {
      inventory,
      received(frame){
        if(!inventory||frame.page===undefined)return;
        if(credit||frame.page!==lastPage+1||!Number.isSafeInteger(frame.page))
          throw Error('Reconnect to resume this inventory.');
        lastPage=frame.page;
        credit={type:'NEXT',room:frame.room,page:lastPage};
        advance();
      },
      emit(frame){
        if(frame.type!=='WANT')return send(frame);
        for(const key of frame.ids){
          if(waiting.size>=16384)break;
          const token=frame.room+'.'+key;
          if(!outstanding.has(token))waiting.set(token,{key,room:frame.room});
        }
        pump();
      },
      done(key,room){if(outstanding.delete(room+'.'+key))pump();},
      pause(){paused=true;clearTimeout(timer);},
      resume(){
        paused=false;
        // A peer on an earlier release might send no further inventory.
        // Keep queued IDs and retry only requests still missing locally.
        for(const [token,item] of outstanding)waiting.set(token,item);
        outstanding.clear();
        pump();
      },
      stop(){paused=true;credit=null;inventory?.stop();clearTimeout(timer);waiting.clear();outstanding.clear();}
    };
  }
  async function receive(id,frame){
    const entry=peer(id);
    if(!links.has(id)||!frame)return false;
    if(frame.type==='GROUP'||!hasRoom(entry,frame.room))return shared.receive(id,frame);
    const link=links.get(id);
    if(frame.type==='NEXT')return link.inventory?.next(frame)??false;
    if(frame.type!=='EVENT'){
      const valid=await entry.engine.receive(id,frame);
      if(valid&&frame.type==='HAVE'){
        await report(entry.engine,frame.room,frame.ids,entry.profile);
        link.received(frame);
      }
      return valid;
    }
    if(frame.event?.room!==frame.room||!rooms.get(frame.room).members.includes(frame.event.author))return false;
    let event;
    try{event=await verifyPost(frame.event);}catch{return false;}
    if(!entry.engine.get(event.id))await store(id,[event]);
    links.get(id)?.done(event.id,frame.room);
    return true;
  }
  const card='common-room.pocket.contact.v2', packet='common-room.pocket.exchange.v2';
  async function makeCard(){
    const {id,name,box,proof}=requireMe(),data=[card,id,name,box,proof];
    return 'CRC2.'+toText(encode([data,await sign(encode(data))]));
  }
  async function readCard(code){
    const t=readText(code,'CRC2.',4096);
    if(!Array.isArray(t)||t.length!==2||!Array.isArray(t[0])||t[0].length!==5||t[0][0]!==card)
      throw Error('Choose a Forum contact card.');
    const [,id,name,box,proof]=t[0];
    // The first screen may inspect the signed card before creating a local
    // identity. Adding a contact still goes through the full contact check.
    const fields={id,name,box,proof};
    const {profile,key}=own?await checkContact(fields):await directWire.checkProfile(fields);
    await verify(key,t[1],t[0]);
    return profile;
  }
  // Separate from the full-history APIs. Even a missing or invalid ID must
  // never expand the selection. A pair's engine holds two different rooms.
  async function packPost(room,id,to){
    await refresh();
    if(!rooms.has(room))return shared.packPost(room,id,to);
    const entry=peer(to),event=entry.engine.get(id);
    if(!hasRoom(entry,room)||!event||event.room!==room)
      throw Error('Choose a message in this conversation.');
    return sealPair(to,entry.profile,[event]);
  }
  async function pack(id,options){
    // Only an omitted options argument means full history. Invalid choices
    // must never silently turn a small handoff into a whole conversation.
    if(options!==undefined&&(!options||typeof options!=='object'||Array.isArray(options)||
      Object.keys(options).length!==1||!Object.hasOwn(options,'latest')||![1,5,20].includes(options.latest)))
      throw Error('Choose your last 1, 5 or 20 messages.');
    const latest=options?.latest;
    await refresh();
    const {engine,profile}=peer(id);
    let events=engine.events();
    if(latest!==undefined){
      events=events.filter(event=>event.author===own.id).slice(-latest);
      if(!events.length)throw Error('Write a message in this chat or board before sending a small update.');
    }
    // A draft stays local. Older files with no events are still readable.
    if(!events.length)throw Object.assign(Error('Write a message first.'),{code:'EMPTY_UPDATE'});
    return sealPair(id,profile,events);
  }
  async function sealPair(id,profile,events){
    if(events.length>maxEvents)throw Error('There are too many messages for a file. Connect directly.');
    const data=encode([packet,own.id,id,events]);
    if(data.length>maxCode)throw Error('The conversation is too large for a file. Connect directly.');
    const nonce=nacl.randomBytes(nacl.box.nonceLength);
    const cipher=nacl.box(data,nonce,relayDecode(profile.box,32),boxSecret);
    const body=[packet,own.id,id,relayEncode(nonce),toText(cipher)];
    const code='CRP2.'+toText(encode([body,await sign(encode(body))]));
    if(code.length>maxCode)throw Error('The conversation is too large for a file. Connect directly.');
    return code;
  }
  async function unpack(code,save,showRoom=false){
    const t=readText(code,'CRP2.',maxCode);
    if(!Array.isArray(t)||t.length!==2||!Array.isArray(t[0])||t[0].length!==5||t[0][0]!==packet)
      throw Error('Choose a Forum message file.');
    const [,from,to,nonce,cipher]=t[0];
    if(to!==requireMe().id)throw Error('This exchange belongs to a different profile.');
    const {profile,key,pair}=peer(from);
    await verify(key,t[1],t[0]);
    const clear=nacl.box.open(fromText(cipher),relayDecode(nonce,24),relayDecode(profile.box,32),boxSecret);
    if(!clear)throw Error('This exchange cannot be opened.');
    const payload=decode(clear);
    if(!Array.isArray(payload)||payload.length!==4||payload[0]!==packet||payload[1]!==from||payload[2]!==to||
       !Array.isArray(payload[3])||payload[3].length>maxEvents)throw Error('Invalid conversation file.');
    const items=new Map();
    for(const event of payload[3]){
      if(!pair.chat.members.includes(event?.author)||!hasRoom(peer(from),event.room))
        throw Error('This message belongs to another conversation.');
      items.set(event.id,await verifyPost(event));
    }
    const result={profile,count:items.size};
    if(save){
      const added=await store(from,[...items.values()]);
      result.added=added.length;
      for(const {id} of Object.values(pair))await report(peer(from).engine,id,items.keys(),profile);
      // A single verified post is also a useful pointer to an older
      // conversation, even when a previous delivery reached us first.
      if(showRoom&&items.size===1){
        const [event]=items.values();
        result.room=event.room;result.post=event.id;
      }else if(showRoom&&added.length){
        const rooms=new Set(added.map(id=>items.get(id).room));
        if(rooms.size===1)result.room=items.get(added[0]).room;
      }
    }
    return result;
  }
  const refreshFromDisk=()=>{if(!closed)run(refresh).catch(e=>console.error(e));};
  const compareDrafts=()=>{if(!closed)run(async()=>{if(await localDrafts.compare())notify();}).catch(()=>{});};
  const onVisible=()=>{if(!document.hidden){refreshFromDisk();compareDrafts();}};
  function close(){
    closed=true;transfer.cancelProfileReview();db.close();channel?.close();
    for(const link of links.values())link.stop();
    links.clear();shared.close();
    document.removeEventListener('visibilitychange',onVisible);
  }
  const localDrafts=createWebDrafts({run,transact,broadcast,encode,decode,me:requireMe,
    archive:()=>archive,rooms,groups:()=>shared});
  const shared=createGroupRooms({localDrafts,run,transact,refresh,afterAppend,me:requireMe,identity:()=>identity,archive:()=>archive,
    boxSecret:()=>boxSecret,sign,verify,peers,links,delivery,encode,decode,toText,fromText,readText,maxCode,maxEvents,broadcast,reserveTime,report,clearCopies});
  const transfer=createProfileTransfer({run,transact,refresh,broadcast,encode,decode,shared,
    current:()=>own,checkDevice,checkPin,peers,verifyDevice,verifyContact,pairRooms,sameProfile});
  db.onversionchange=close;
  if(channel)channel.onmessage=e=>e.data==='drafts'?compareDrafts():refreshFromDisk();
  document.addEventListener('visibilitychange',onVisible);
  try{await run(refresh);ready=true;}catch(e){close();throw e;}
  return {
    ...shared.api,...transfer,...localDrafts.api,
    self:()=>own,register:name=>run(()=>register(name)),sign,
    postPending:room=>pendingPosts.has(room),refreshPosts:()=>run(refresh),
    // A welcome page can outlive registration or restoration in another tab.
    // Check the saved identity again before displaying its conversations.
    resumeProfile:id=>run(async()=>{
      await refresh();
      if(!id||own?.id!==id)throw Error('The saved profile changed. Reopen the app.');
      return own;
    }),
    contacts:()=>[...peers.values()].map(p=>p.profile),
    room:(id,format)=>format===undefined?rooms.get(id):getRoom(id,format),
    add:p=>run(()=>add(p)),
    meet,siteLink,findPath,checkSaved:(id,profile)=>run(()=>checkSaved(id,profile)),
    attach:(profile,send,groups=false)=>run(()=>attach(()=>add(profile),send,groups)),
    attachSaved:(id,profile,send,groups=false)=>run(()=>attach(()=>checkSaved(id,profile),send,groups)),
    receive:(id,frame)=>run(()=>receive(id,frame)),
    hasCopy:(room,id)=>copies.has(room+'.'+id)&&(rooms.has(room)||!!shared.hasEvent(room,id)),
    sync:(id,reset=false)=>run(async()=>{
      await refresh();
      if(reset)links.get(id)?.resume();
      const pages=links.get(id)?.inventory;
      if(pages){
        const {engine,pair}=peer(id);
        await shared.syncMembership(id);
        return pages.start(engine,[pair.chat.id,pair.board.id]);
      }
      await peer(id).engine.sync(id);await shared.sync(id);
    }),
    post:(id,format,text,parent=null)=>run(()=>post(id,format,text,parent)),
    events:(id,format)=>peer(id).engine.events(format===undefined?null:getRoom(id,format).id),
    packPost:(room,id,to)=>run(()=>packPost(room,id,to)),
    makeCard,readCard,pack:(id,options)=>run(()=>pack(id,options)),
    unpack:code=>run(()=>unpack(code,false)),importPack:(code,{showRoom}={})=>run(()=>unpack(code,true,showRoom)),close
  };
}
