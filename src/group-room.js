// A group is a new, fixed conversation. It shares the approved transport
// with a pair but never the pair's engine, roster, file or post journal.
// Array keys in the existing device store keep older clients compatible.
function createGroupRooms({run,transact,refresh,me,identity,archive,boxSecret,sign,verify,
  peers,links,encode,decode,toText,fromText,readText,maxCode,maxEvents,broadcast,reserveTime}){
  const wire=createGroupWire({sign}),entries=new Map();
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
      // different name. Reopen the signed roster as it was. Routes and
      // incoming traffic still require an exact match to a saved contact.
      if(restoring&&!targets&&p.id!==self.id&&p.id!==state.creator)continue;
      const expected=p.id===self.id?self:personal(p.id);
      if((expected&&!same(p,expected))||(!expected&&(targets||p.id===state.creator)))
        throw Error('A group profile does not match the saved contact.');
    }
    if(targets&&self.id!==state.creator)throw Error('Unexpected invitation list.');
    if(full(state)&&!same(self,participant(state,self.id)))throw Error('This group belongs to another profile.');
  }
  function routes(entry){
    if(!participant(entry.state,me().id))return [];
    return list(entry).filter(p=>p.id!==me().id&&links.get(p.id)?.groups&&same(personal(p.id),p)).map(p=>p.id);
  }
  // Keep each introduction between its author and the organizer until all
  // three signatures exist. Never send a draft list or its private nonce.
  function announce(entry,to){
    const s=entry.state;
    const visible=full(s)?s:{...s,nonce:'',introductions:s.introductions.filter(x=>
      [s.creator,me().id,to].includes(x.profile.id))};
    links.get(to)?.emit({type:'GROUP',state:visible});
  }
  async function sync(to){
    if(!links.get(to)?.groups)return;
    for(const entry of entries.values()){
      if(!entry.state||!routes(entry).includes(to))continue;
      announce(entry,to);
      if(entry.engine)await entry.engine.sync(to);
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
      entry.engine=await createPeer({identity:identity(),rooms:[room],
        neighbours:()=>routes(entry),
        send:(to,frame)=>{
          const link=links.get(to);
          if(entry===entries.get(id)&&link?.groups&&same(personal(to),inRoom(entry,to)))link.emit(frame);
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
      const updated=entry?.revision!==revision;
      if(updated)entry=await install(row,revision);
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
      if(updated&&entry.state)for(const to of routes(entry)){
        announce(entry,to);
        if(entry.engine)await entry.engine.sync(to);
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
        if(!state&&row?.count){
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
  async function saveEvents(entry,events,contact){
    const id=entry.state.id;
    const rows=events.map(event=>({id:event.id,sealed:seal(event)}));
    const added=await transact(['device'],true,(get,finish,guard)=>{
      const db=get('device');
      db.get(stateKey(id)).onsuccess=e=>guard(()=>{
        const head=e.target.result;
        if(!head||relayEncode(head.nonce)!==entry.revision)throw stale();
        let count=0;
        if(!rows.length)return finish(0);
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
    await refresh();
    if(added)broadcast();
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
  async function acceptState(from,input){
    const incoming=await wire.inspect(input),id=incoming.id,self=me();
    // Concurrent tabs may both learn signatures. Merge against the latest
    // committed state. Never overwrite or resurrect a local dismissal.
    for(let attempt=0;attempt<3;attempt++){
      await refresh();
      const prior=entries.get(id);
      if(prior&&!prior.state)return false;
      const creator=incoming.creator,guest=creator!==self.id;
      if(!same(personal(from),participant(incoming,from)))return false;
      if(!prior){
        if(from!==creator||!guest||incoming.introductions.length!==1||incoming.nonce)return false;
        // Bound unattended requests per approved contact, including on restart.
        if([...entries.values()].filter(e=>e.state?.creator===creator&&!participant(e.state,self.id)).length>=8)return false;
        if(await change(id,null,incoming,null,personal(from)))return true;
        continue;
      }
      const s=prior.state;
      if(s.creator!==creator||s.name!==incoming.name||s.format!==incoming.format)return false;
      if(!guest){
        if(!prior.targets.some(p=>p.id===from)||(!full(incoming)&&incoming.introductions.length!==2))return false;
        if(!full(incoming)&&incoming.introductions.some(x=>![creator,from].includes(x.profile.id)))return false;
      }else{
        if(!participant(s,self.id))return false;
        if(!full(incoming)||(!full(s)&&from!==creator))return false;
        if(!same(self,participant(incoming,self.id)))return false;
      }
      const next=merge(s,incoming);
      if(s.introductions.length===next.introductions.length&&s.joins.length===next.joins.length)return true;
      const checked=await wire.inspect(next,prior.targets||undefined);
      validateProfiles(checked,prior.targets);
      if(await change(id,prior,checked,prior.targets,personal(from)))return true;
    }
    return false;
  }
  async function receive(from,frame){
    if(!links.get(from)?.groups)return false;
    if(frame.type==='GROUP'){
      try{return await acceptState(from,frame.state);}catch{return false;}
    }
    const entry=entries.get(frame.room);
    if(!inRoom(entry,from)||!same(personal(from),participant(entry.state,from)))return false;
    if(frame.type!=='EVENT')return entry.engine.receive(from,frame);
    if(frame.event?.room!==frame.room||!participant(entry.state,frame.event.author))return false;
    let event;
    try{event=await verifyPost(frame.event);}catch{return false;}
    if(!entry.engine.get(event.id))await saveEvents(entry,[event],personal(from));
    links.get(from)?.done(event.id,frame.room);
    return true;
  }
  async function post(id,content,parent=null){
    await refresh();
    const entry=known(id);
    if(!inRoom(entry,me().id))throw Error('Wait for everyone to join before posting.');
    if(parent!==null&&!entry.engine.get(parent))throw Error('Choose a topic in this group.');
    const event=await signPost(identity(),id,content,parent,await reserveTime());
    await saveEvents(entry,[event]);
    return event;
  }
  const packet='common-room.pocket.group-update.v1';
  async function pack(id,to){
    await refresh();
    const entry=known(id),from=me().id,target=inRoom(entry,to);
    if(!target||from===to)throw Error('Choose another member of this conversation.');
    const events=entry.engine.events();
    if(events.length>maxEvents)throw Error('Too many posts for one file. Connect live instead.');
    const data=encode([packet,from,to,id,events]);
    if(data.length>maxCode)throw Error('This group is too large for a file. Connect live instead.');
    const nonce=nacl.randomBytes(nacl.box.nonceLength);
    const cipher=nacl.box(data,nonce,relayDecode(target.box,32),boxSecret());
    const body=[packet,from,to,relayEncode(nonce),toText(cipher)];
    const code='CRG2.'+toText(encode([body,await sign(encode(body))]));
    if(code.length>maxCode)throw Error('The group is too large for a file. Connect live instead.');
    return code;
  }
  async function unpack(code,save){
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
      if(save)result.added=await saveEvents(entry,[...items.values()]);
      return result;
    }
    throw Error('This group file could not be opened.');
  }
  return {
    stateRange,load,sync,receive,
    hasEvent:(room,id)=>entries.get(room)?.engine?.get(id),
    api:{
      groups:()=>[...entries.values()].filter(e=>e.state).map(describe),
      groupEvents:id=>known(id).engine?.events()||[],
      newGroup:(ids,name,format)=>run(()=>create(ids,name,format)),
      introduceGroup:id=>run(()=>decide(id,'introduce')),
      joinGroup:id=>run(()=>decide(id,'join')),
      leaveGroup:id=>run(()=>decide(id,'leave')),
      postGroup:(id,text,parent)=>run(()=>post(id,text,parent)),
      packGroup:(id,to)=>run(()=>pack(id,to)),
      unpackGroup:code=>run(()=>unpack(code,false)),
      importGroup:code=>run(()=>unpack(code,true))
    }
  };
}
