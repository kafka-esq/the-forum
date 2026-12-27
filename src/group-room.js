// A group is a fixed conversation with its own engine, roster, file and
// journal. It can use a pair connection or a link limited to this room.
// Array keys in the existing device store keep older clients compatible.
function createGroupRooms({localDrafts,run,transact,refresh,afterAppend,me,identity,archive,boxSecret,sign,verify,
  peers,links,delivery,encode,decode,toText,fromText,readText,maxCode,maxEvents,broadcast,reserveTime,report,clearCopies}){
  const wire=createGroupWire({sign}),entries=new Map();
  let closed=false;
  const stateKey=id=>['forum.group',id];
  const historyKey=(id,n)=>['forum.group.history',id,n];
  const indexKey=(id,event)=>['forum.group.index',id,event];
  const stateRange=IDBKeyRange.bound(['forum.group'],['forum.group',[]]);
  const same=(a,b)=>a&&b&&a.id===b.id&&a.name===b.name&&a.box===b.box&&a.proof===b.proof;
  const sort=(a,b)=>a<b?-1:a>b?1:0;
  const introIDs=s=>s.introductions.map(x=>x.profile.id);
  const personal=id=>peers.get(id)?.profile;
  const full=s=>s.introductions.length===3;
  const active=s=>full(s)&&s.joins.length===3;
  const participant=(s,id)=>s.introductions.find(x=>x.profile.id===id)?.profile;
  const list=entry=>entry.targets||entry.state.introductions.map(x=>x.profile);
  const inRoom=(entry,id)=>entry?.engine&&participant(entry.state,id);
  const stale=()=>Error('This conversation changed on another screen. Reopen it and try again.');
  function known(id){
    const entry=entries.get(id);
    if(!entry?.state)throw Error('This group conversation is no longer available.');
    return entry;
  }
  function describe(entry){
    const s=entry.state,self=me(),introduced=introIDs(s),joined=s.joins.map(x=>x.id);
    const profiles=[...list(entry)];
    if(!introduced.includes(self.id))profiles.push(self);
    const status=active(s)?'active':!introduced.includes(self.id)?'offer':
      full(s)&&!joined.includes(self.id)?'review':'waiting';
    return {id:s.id,creator:s.creator,name:s.name,format:s.format,
      profiles:profiles.map(p=>({...p})),introduced,joined,status};
  }
  function seal(value){
    const nonce=nacl.randomBytes(nacl.secretbox.nonceLength);
    return {nonce,cipher:nacl.secretbox(encode(value),nonce,archive())};
  }
  function open(record){
    const clear=nacl.secretbox.open(record.cipher,record.nonce,archive());
    if(!clear)throw Error('This group record could not be opened.');
    return decode(clear);
  }
  function validateProfiles(state,targets,restoring=false){
    const self=me(),roster=targets||state.introductions.map(x=>x.profile);
    for(const p of roster){
      // A fellow guest may later be saved as a separate contact under a
      // different name. Reopen the signed roster as it was. Pair links
      // require matching saved contacts. A room link uses the roster.
      if(restoring&&!targets&&p.id!==self.id&&p.id!==state.creator)continue;
      const expected=p.id===self.id?self:personal(p.id);
      if((expected&&!same(p,expected))||(!expected&&(targets||p.id===state.creator)))
        throw Error('A group profile does not match the saved contact.');
    }
    if(targets&&self.id!==state.creator)throw Error('Unexpected invitation list.');
    if(full(state)&&!same(self,participant(state,self.id)))throw Error('This group belongs to another profile.');
  }
  function pairLink(p){
    const link=links.get(p?.id);
    return link?.groups&&same(personal(p.id),p)?link:null;
  }
  function routes(entry){
    if(!participant(entry.state,me().id))return [];
    return list(entry).filter(p=>p.id!==me().id&&pairLink(p)).map(p=>p.id);
  }
  // Pocket serializes operations. Keep a request and its replies on the
  // same link. New commits announce to all approved links for this room.
  async function over(entry,link,fn){
    entry.reply=link;
    try{return await fn();}finally{entry.reply=null;}
  }
  function syncPair(entry,to){
    const link=pairLink(inRoom(entry,to));
    if(link)return over(entry,link,()=>entry.engine.sync(to));
  }
  function stopDirect(entry){
    if(!entry?.direct)return;
    for(const link of entry.direct.values())link.stop();
    entry.direct.clear();
  }
  async function checkMember(room,id,profile){
    await refresh();
    const entry=known(room),member=inRoom(entry,id);
    if(closed||id===me().id||!same(member,profile))
      throw Error('Choose the same group and member on both devices.');
    return {entry,member};
  }
  async function attachGroup(room,id,profile,send){
    if(typeof send!=='function')throw Error('A connection is required.');
    const {entry}=await checkMember(room,id,profile);
    const link=delivery(frame=>{
      if(!closed&&entries.get(room)===entry&&entry.direct.get(id)===link&&frame.room===room)
        return send(frame);
    },(_,key)=>entry.engine.get(key),r=>r===room&&entries.get(room)===entry,send.paged);
    entry.direct.get(id)?.stop();
    entry.direct.set(id,link);
    const detach=()=>{
      link.stop();
      if(entry.direct.get(id)===link)entry.direct.delete(id);
    };
    detach.pause=link.pause;
    return detach;
  }
  async function scoped(room,id,frame,reset=false){
    // Refresh before serving even read-only requests. A different tab may
    // have left the group while this connection was asleep.
    await refresh();
    const entry=entries.get(room),link=entry?.direct?.get(id);
    if(!link||closed)return false;
    if(frame===undefined){
      if(reset)link.resume();
      if(link.inventory)link.inventory.start(entry.engine,[room]);
      else await over(entry,link,()=>entry.engine.sync(id));
      return true;
    }
    if(frame?.room!==room)return false;
    if(frame.type==='NEXT')return link.inventory?.next(frame)??false;
    if(!['HAVE','WANT','EVENT'].includes(frame.type))return false;
    return receivePost(entry,id,frame,link);
  }
  // Keep each introduction between its author and the organizer until all
  // three signatures exist. Never send a draft list or its private nonce.
  function visibleState(entry,to){
    const s=entry.state;
    return full(s)?s:{...s,nonce:'',introductions:s.introductions.filter(x=>
      [s.creator,me().id,to].includes(x.profile.id))};
  }
  function announce(entry,to){
    links.get(to)?.emit({type:'GROUP',state:visibleState(entry,to)});
  }
  // A site-relayed personal link may opt in to *pending* introductions and
  // decisions. It is never in routes(), which would allow group post traffic.
  // Reserve at most eight distinct conversations per organizer per session.
  function track(link,s){
    const rooms=link.membership;
    if(!rooms.has(s.id)){
      let count=0;
      for(const row of rooms.values())if(row.creator===s.creator)count++;
      if(count>=8)return null;
      rooms.set(s.id,{creator:s.creator});
    }
    const row=rooms.get(s.id);
    return row.creator===s.creator?row:null;
  }
  function offerMembership(entry,to,finish=false){
    const link=links.get(to),s=entry.state,self=me().id;
    if(!link?.membership||!s||to===self||!same(personal(to),list(entry).find(p=>p.id===to)))return;
    if(active(s)&&!finish)return;
    if(s.creator===self){
      // Never echo the two-person fragment to a guest who already agreed.
      if(!full(s)&&participant(s,to))return;
      if(!active(s)&&s.joins.some(j=>j.id===to))return;
    }else if(s.creator!==to||!participant(s,self)||(full(s)&&!s.joins.some(j=>j.id===self)))return;
    const row=track(link,s);
    if(!row)return;
    const state=visibleState(entry,to);
    // Signatures merge monotonically. Coalesce replays, including repeated
    // pending requests against an already completed roster.
    const mark=JSON.stringify([introIDs(state),state.joins.map(j=>j.id)]);
    if(row.mark!==mark&&link.emit({type:'GROUP',state}))row.mark=mark;
  }
  function syncMembership(to){
    if(!links.get(to)?.membership)return;
    for(const entry of entries.values())if(entry.state&&!active(entry.state))offerMembership(entry,to);
  }
  async function sync(to){
    if(!links.get(to)?.groups)return;
    for(const entry of entries.values()){
      if(!entry.state||!routes(entry).includes(to))continue;
      announce(entry,to);
      if(entry.engine)await syncPair(entry,to);
    }
  }
  async function install(row,revision){
    const {id}=row,saved=open(row);
    if(saved.id!==id||saved.owner!==me().id)throw Error('Group record mismatch.');
    if(saved.left)return {revision,count:0};
    const {targets}=saved;
    const state=await wire.inspect(saved.state,targets||undefined);
    if(state.id!==id)throw Error('Incorrect group record.');
    validateProfiles(state,targets,true);
    const entry={revision,state,targets,count:0};
    if(active(state)){
      const room={id,members:Object.freeze(introIDs(state))};
      entry.direct=new Map();
      entry.engine=await createPeer({identity:identity(),rooms:[room],
        neighbours:()=>new Set([...routes(entry),...entry.direct.keys()]),
        send:(to,frame)=>{
          if(closed||entry!==entries.get(id)||frame.room!==id)return;
          const pair=pairLink(inRoom(entry,to)),direct=entry.direct.get(to);
          if(pair&&(!entry.reply||entry.reply===pair))pair.emit(frame);
          if(direct&&(!entry.reply||entry.reply===direct))direct.emit(frame);
        }});
    }
    return entry;
  }
  async function load(rows){
    let changed=false;
    const saved=new Set(rows.map(r=>r.id));
    for(const id of entries.keys())if(!saved.has(id))throw stale();
    for(const row of rows){
      const {id,count}=row,revision=relayEncode(row.nonce);
      let entry=entries.get(id);
      const prior=entry?.state;
      const updated=entry?.revision!==revision;
      if(updated){stopDirect(entry);entry=await install(row,revision);}
      if(!Number.isSafeInteger(count)||count<entry.count||(!entry.engine&&count))throw stale();
      if(!updated&&entry.count===count)continue;
      if(count>entry.count){
        const records=await transact(['device'],false,(get,finish)=>{
          const range=IDBKeyRange.bound(historyKey(id,entry.count+1),historyKey(id,count));
          get('device').getAll(range).onsuccess=e=>finish(e.target.result);
        });
        if(records.length!==count-entry.count)throw stale();
        for(const record of records){
          const event=open(record);
          if(event.room!==id)throw Error('Invalid group history.');
          await entry.engine.loadCommitted(event);
          entry.count++;
        }
      }
      entries.set(id,entry);changed=true;
      if(updated&&entry.state){
        for(const to of routes(entry)){
          announce(entry,to);
          if(entry.engine)await syncPair(entry,to);
        }
        const finishing=prior&&!active(prior)&&(prior.creator===me().id||
          !prior.joins.some(j=>j.id===me().id));
        for(const p of list(entry))offerMembership(entry,p.id,!!finishing);
      }
    }
    return changed;
  }
  async function change(id,prior,state,targets=null,contact){
    const value=state?{id,owner:me().id,state,targets}:{id,owner:me().id,left:true};
    const sealed=seal(value);
    const saved=await transact(['device'],true,(get,finish,guard)=>{
      const db=get('device');
      db.get(stateKey(id)).onsuccess=e=>guard(()=>{
        const row=e.target.result;
        if((row&&relayEncode(row.nonce))!==prior?.revision)return finish(false);
        // Local leave keeps a replay marker. It cannot retract other copies.
        if(!state)localDrafts.leave(db,id);
        if(!state&&row?.count){
          clearCopies(db,id);
          db.delete(IDBKeyRange.bound(historyKey(id,1),historyKey(id,row.count)));
          db.delete(IDBKeyRange.bound(indexKey(id,''),indexKey(id,[])));
        }
        db.put({id,...sealed,count:state?(row?.count||0):0},stateKey(id));finish(true);
      });
    },contact);
    await refresh();
    if(saved)broadcast();
    return saved;
  }
  async function saveEvents(entry,events,contact,localPost){
    const id=entry.state.id;
    const rows=events.map(event=>({id:event.id,sealed:seal(event)}));
    const added=await transact(['device'],true,(get,finish,guard)=>{
      const db=get('device');
      db.get(stateKey(id)).onsuccess=e=>guard(()=>{
        const head=e.target.result;
        if(!head||relayEncode(head.nonce)!==entry.revision)throw stale();
        let count=0;
        if(!rows.length)return finish(0);
        if(localPost)localDrafts.sent(db,localPost);
        rows.forEach((row,i)=>{
          const key=indexKey(id,row.id);
          db.getKey(key).onsuccess=q=>guard(()=>{
            if(q.target.result===undefined){
              db.add(true,key);db.add(row.sealed,historyKey(id,++head.count));count++;
            }
            if(i===rows.length-1){if(count)db.put(head,stateKey(id));finish(count);}
          });
        });
      });
    },contact);
    await afterAppend(added,localPost);
    return added;
  }
  async function create(ids,name,format){
    await refresh();
    if(!Array.isArray(ids)||ids.length!==2||new Set(ids).size!==2||ids.some(id=>!personal(id)))
      throw Error('Choose two different saved contacts.');
    const {state,targets}=await wire.create(me(),ids.map(personal),name,format);
    if(!await change(state.id,null,state,targets))throw stale();
    return state.id;
  }
  function merge(previous,incoming){
    const intro=new Map(previous.introductions.map(x=>[x.profile.id,x]));
    const joins=new Map(previous.joins.map(x=>[x.id,x]));
    for(const x of incoming.introductions){
      const existing=intro.get(x.profile.id);
      if(existing&&!same(existing.profile,x.profile))throw Error('Group profile changed.');
      if(!existing)intro.set(x.profile.id,x);
    }
    for(const x of incoming.joins)if(!joins.has(x.id))joins.set(x.id,x);
    return {...previous,nonce:previous.nonce||incoming.nonce||'',
      introductions:[...intro.values()].sort((a,b)=>sort(a.profile.id,b.profile.id)),
      joins:[...joins.values()].sort((a,b)=>sort(a.id,b.id))};
  }
  async function decide(id,action){
    await refresh();
    const prior=known(id);
    if(action==='leave'){
      if(!await change(id,prior,null))throw stale();
      return;
    }
    if(describe(prior).status!==(action==='introduce'?'offer':'review'))throw stale();
    const record=await wire[action](prior.state,me());
    const next=merge(prior.state,{introductions:action==='introduce'?[record]:[],
      joins:action==='join'?[record]:[]});
    const state=await wire.inspect(next);
    validateProfiles(state,null);
    if(!await change(id,prior,state))throw stale();
  }
  async function acceptState(from,input,{file=false,save=true,membership=null}={}){
    const incoming=await wire.inspect(input),id=incoming.id,self=me();
    const creator=incoming.creator,guest=creator!==self.id;
    // Files travel only along the two organizer/guest relationships.
    // Live links between guests can still synchronize an existing roster.
    if(file&&(guest?from!==creator:full(incoming)&&!incoming.joins.some(j=>j.id===from)))return false;
    // Concurrent tabs may both learn signatures. Merge against the latest
    // committed state. Never overwrite or resurrect a local dismissal.
    for(let attempt=0;attempt<3;attempt++){
      await refresh();
      if(membership&&(closed||links.get(from)!==membership))return false;
      const prior=entries.get(id);
      if(prior&&!prior.state)return false;
      const sender=personal(from);
      if(!same(sender,participant(incoming,from)))return false;
      // The file itself can contain all three decisions. A merged local
      // state cannot tell us which decisions the sender already saw.
      const result=changed=>({id,changed,profile:{...sender},name:incoming.name,format:incoming.format,
        includesAllJoins:active(incoming)});
      if(!prior){
        if(from!==creator||!guest||incoming.introductions.length!==1||incoming.nonce)return false;
        // Bound unattended requests per approved contact, including on restart.
        if([...entries.values()].filter(e=>e.state?.creator===creator&&!participant(e.state,self.id)).length>=8)return false;
        if(entries.size>=500||membership&&!track(membership,incoming))return false;
        if(!save||await change(id,null,incoming,null,sender))return result(true);
        continue;
      }
      const s=prior.state;
      if(s.creator!==creator||s.name!==incoming.name||s.format!==incoming.format)return false;
      if(!guest){
        if(!prior.targets.some(p=>p.id===from)||(!full(incoming)&&incoming.introductions.length!==2))return false;
        if(!full(incoming)&&incoming.introductions.some(x=>![creator,from].includes(x.profile.id)))return false;
      }else{
        if(file&&incoming.introductions.length===1)return result(false);
        if(!participant(s,self.id))return false;
        if(!full(incoming)||(!full(s)&&from!==creator))return false;
        if(!same(self,participant(incoming,self.id)))return false;
      }
      if(membership&&!track(membership,incoming))return false;
      // A newer copy of our own profile may already have joined. An older
      // restored copy still needs local roster review before activating.
      const next=merge(s,{...incoming,joins:incoming.joins.filter(j=>j.id!==self.id)});
      if(s.introductions.length===next.introductions.length&&s.joins.length===next.joins.length)return result(false);
      const checked=await wire.inspect(next,prior.targets||undefined);
      validateProfiles(checked,prior.targets);
      if(membership&&(closed||links.get(from)!==membership))return false;
      if(!save||await change(id,prior,checked,prior.targets,sender))return result(true);
    }
    return false;
  }
  async function receive(from,frame){
    const link=links.get(from);
    if(link?.membership){
      if(frame.type!=='GROUP'||Object.keys(frame).length!==2||!Object.hasOwn(frame,'state'))return false;
      const s=frame.state;
      let accepted;
      try{accepted=await acceptState(from,s,{file:true,membership:link});}catch{return false;}
      if(!accepted||closed||links.get(from)!==link)return false;
      // A returning member may have missed the last decision. Answer their
      // verified pending state without enumerating any completed groups.
      const entry=entries.get(accepted.id);
      if(entry?.state&&active(entry.state)&&!active(s)&&
         (s.creator===me().id||full(s)&&!s.joins.some(j=>j.id===me().id)))
        offerMembership(entry,from,true);
      return true;
    }
    if(!link?.groups)return false;
    // A personal link may survive a group departure in another tab.
    await refresh();
    if(closed||!links.get(from)?.groups)return false;
    if(frame.type==='GROUP'){
      try{return !!await acceptState(from,frame.state);}catch{return false;}
    }
    const entry=entries.get(frame.room);
    if(!inRoom(entry,from)||!same(personal(from),participant(entry.state,from)))return false;
    return receivePost(entry,from,frame,links.get(from),personal(from));
  }
  async function receivePost(entry,from,frame,link,contact){
    if(frame.type!=='EVENT'){
      const valid=await over(entry,link,()=>entry.engine.receive(from,frame));
      if(valid&&frame.type==='HAVE'){
        await report(entry.engine,entry.state.id,frame.ids,contact,entry.revision);
        link.received(frame);
      }
      return valid;
    }
    if(frame.event?.room!==frame.room||!participant(entry.state,frame.event.author))return false;
    let event;
    try{event=await verifyPost(frame.event);}catch{return false;}
    if(!entry.engine.get(event.id))await saveEvents(entry,[event],contact);
    link.done(event.id,event.room);
    return true;
  }
  async function post(id,content,parent=null){
    await refresh();
    const entry=known(id);
    if(!inRoom(entry,me().id))throw Error('Wait for everyone to join before posting.');
    if(parent!==null&&!entry.engine.get(parent))throw Error('Choose a topic in this group.');
    const event=await signPost(identity(),id,content,parent,await reserveTime());
    await saveEvents(entry,[event],undefined,event);
    return event;
  }
  const packet='common-room.pocket.group-update.v1';
  function packPost(id,post,to){
    const entry=known(id),event=entry.engine?.get(post);
    if(!event||event.room!==id)throw Error('Choose a message in this group.');
    return sealGroup(entry,to,[event]);
  }
  async function pack(id,to){
    await refresh();
    const entry=known(id);
    if(!entry.engine)throw Error('Wait for everyone to join before sharing posts.');
    return sealGroup(entry,to,entry.engine.events());
  }
  async function sealGroup(entry,to,events){
    const id=entry.state.id,from=me().id,target=inRoom(entry,to);
    if(!target||from===to)throw Error('Choose another member of this conversation.');
    if(events.length>maxEvents)throw Error('Too many posts for one file. Connect live instead.');
    return sealFile('CRG2.',packet,target,[id,events],maxCode);
  }
  async function sealFile(prefix,domain,target,fields,limit){
    const header=[domain,me().id,target.id],data=encode([...header,...fields]);
    if(data.length>limit)throw Error('This group is too large for a file. Connect live instead.');
    const nonce=nacl.randomBytes(nacl.box.nonceLength);
    const cipher=nacl.box(data,nonce,relayDecode(target.box,32),boxSecret());
    const body=[...header,relayEncode(nonce),toText(cipher)];
    const code=prefix+toText(encode([body,await sign(encode(body))]));
    if(code.length>limit)throw Error('The group is too large for a file. Connect live instead.');
    return code;
  }
  const consent='common-room.pocket.group-consent.v1',consentLimit=16384;
  async function packConsent(id,to){
    await refresh();
    const entry=known(id),s=entry.state,self=me().id;
    const target=list(entry).find(p=>p.id===to);
    if(to===self||!same(personal(to),target)||(self!==s.creator&&to!==s.creator))
      throw Error('Choose the organizer or one of your invited contacts.');
    if(!participant(s,self)||(full(s)&&!s.joins.some(j=>j.id===self)))
      throw Error('Review the invitation before sharing a decision.');
    const code=await sealFile('CRJ2.',consent,target,[visibleState(entry,to)],consentLimit);
    await refresh();
    if(entries.get(id)!==entry)throw stale();
    return code;
  }
  async function openConsent(text,save){
    const invalid=()=>Error('Choose a complete membership file from a saved contact.');
    if(typeof text!=='string'||text.length>consentLimit+128)throw invalid();
    const code=text.replace(/^[\t-\r ]+|[\t-\r ]+$/g,'');
    if(code.length>consentLimit||!/^CRJ2\.[A-Za-z0-9_-]+$/.test(code))throw invalid();
    const file=readText(code,'CRJ2.',consentLimit);
    if(!Array.isArray(file)||file.length!==2||!Array.isArray(file[0])||file[0].length!==5||
       file[0][0]!==consent||toText(encode(file))!==code.slice(5))throw invalid();
    const [body,signature]=file,[,from,to,nonce,cipher]=body;
    await refresh();
    if(to!==me().id||from===to)throw Error('This membership file belongs to another person.');
    const sender=peers.get(from);
    if(!sender)throw invalid();
    await verify(sender.key,signature,body);
    const clear=nacl.box.open(fromText(cipher),relayDecode(nonce,24),relayDecode(sender.profile.box,32),boxSecret());
    if(!clear)throw invalid();
    let data;
    try{
      data=decode(clear);
      if(!Array.isArray(data)||data.length!==4||data[0]!==consent||data[1]!==from||
         data[2]!==to||toText(encode(data))!==toText(clear))throw invalid();
    }finally{clear.fill(0);}
    const result=await acceptState(from,data[3],{file:true,save});
    if(!result)throw Error('This invitation is unavailable. Check that you have the earlier steps and haven’t declined it.');
    return result;
  }
  async function unpack(code,save,showRoom=false){
    await refresh();
    const t=readText(code,'CRG2.',maxCode);
    if(!Array.isArray(t)||t.length!==2||!Array.isArray(t[0])||t[0].length!==5||t[0][0]!==packet)
      throw Error('Choose a group update.');
    const [,from,to,nonce,cipher]=t[0];
    if(to!==me().id||from===to)throw Error('This file belongs to another person.');
    const candidates=[...entries.values()].filter(e=>inRoom(e,from));
    if(!candidates.length)throw Error('This person is not in one of your groups.');
    const key=await relayCrypto().importKey('raw',relayDecode(from,32),'Ed25519',false,['verify']);
    await verify(key,t[1],t[0]);
    const bytes=fromText(cipher),iv=relayDecode(nonce,24);
    for(const box of new Set(candidates.map(e=>participant(e.state,from).box))){
      const clear=nacl.box.open(bytes,iv,relayDecode(box,32),boxSecret());
      if(!clear)continue;
      const payload=decode(clear);
      if(!Array.isArray(payload)||payload.length!==5||payload[0]!==packet||payload[1]!==from||
         payload[2]!==to||!Array.isArray(payload[4])||payload[4].length>maxEvents)break;
      const id=payload[3],entry=known(id),sender=inRoom(entry,from);
      if(!sender||sender.box!==box)break;
      const items=new Map();
      for(const event of payload[4]){
        if(event?.room!==id||!participant(entry.state,event.author))throw Error('Post from another conversation.');
        items.set(event.id,await verifyPost(event));
      }
      const result={id,name:entry.state.name,profile:{...sender},count:items.size,
        missing:[...items.keys()].filter(k=>!entry.engine.get(k)).length};
      if(save){
        result.added=await saveEvents(entry,[...items.values()]);
        if(showRoom&&items.size===1)result.post=items.keys().next().value;
        await report(entry.engine,id,items.keys(),undefined,entry.revision);
      }
      return result;
    }
    throw Error('This group file could not be opened.');
  }
  return {
    stateRange,stateKey,historyKey,indexKey,load,sync,syncMembership,receive,packPost,
    activeRevision:id=>entries.get(id)?.engine?entries.get(id).revision:null,
    close(){closed=true;for(const entry of entries.values())stopDirect(entry);},
    hasEvent:(room,id)=>entries.get(room)?.engine?.get(id),
    canSync:(room,id)=>!!pairLink(inRoom(entries.get(room),id)),
    api:{
      groups:()=>[...entries.values()].filter(e=>e.state).map(describe),
      checkGroupMember:(room,id,profile)=>run(async()=>{
        const {member}=await checkMember(room,id,profile);
        return Object.freeze({...member});
      }),
      attachGroup:(room,id,profile,send)=>run(()=>attachGroup(room,id,profile,send)),
      syncGroup:(room,id,reset=false)=>run(()=>scoped(room,id,undefined,reset)),
      receiveGroup:(room,id,frame)=>run(()=>scoped(room,id,frame??null)),
      groupEvents:id=>known(id).engine?.events()||[],
      newGroup:(ids,name,format)=>run(()=>create(ids,name,format)),
      introduceGroup:id=>run(()=>decide(id,'introduce')),
      joinGroup:id=>run(()=>decide(id,'join')),
      leaveGroup:id=>run(()=>decide(id,'leave')),
      postGroup:(id,text,parent)=>run(()=>post(id,text,parent)),
      packConsent:(id,to)=>run(()=>packConsent(id,to)),
      unpackConsent:code=>run(()=>openConsent(code,false)),
      importConsent:code=>run(()=>openConsent(code,true)),
      packGroup:(id,to)=>run(()=>pack(id,to)),
      unpackGroup:code=>run(()=>unpack(code,false)),
      importGroup:(code,{showRoom}={})=>run(()=>unpack(code,true,showRoom))
    }
  };
}
