// A deterministic, in-memory transport. No socket, database, or third-party service.
// Instances only learn another peer's posts via HAVE, WANT, and EVENT.
async function sandbox(saved = null) {
  const who = saved?.keys ?? await Promise.all(['Sam','Alice','Bob'].map(async name=>({name,...await newIdentity()})));
  const members = who.map(({id,name})=>({id,name}));
  const rooms = ['runs','gear'].map(id=>({id,name:id,format:id==='gear'?'board':'chat',creator:null,members:members.map(x=>x.id)}));
  const nodes = new Map();
  const queue = [];
  let sampleTime, elapsed=saved?.elapsed??0;
  const now=()=>sampleTime??Date.now()+elapsed;
  const link = (a,b)=>nodes.get(a)?.online && nodes.get(b)?.online && a!==b;
  const [sam,alice,bob]=members.map(m=>m.id);
  function track(n,peer,dir,f) {
    n.log.push({time:now(),peer,dir,room:f.room,type:f.type,ids:f.ids??[f.event.id]});
    if(n.log.length>100) n.log.shift();
  }
  function send(from,to,f){
    if(!link(from,to)) return false;
    track(nodes.get(from),to,'out',f);
    queue.push({from,to,frame:structuredClone(f)});
    return true;
  }
  async function drain(){
    while(queue.length) {
      const {from,to,frame}=queue.shift();
      if (!link(from,to)) continue;
      const n=nodes.get(to);
      track(n,from,'in',frame);
      await n.engine.receive(from,frame);
    }
  }
  const errors=[];
  for (const key of who) {
    const owner=key.id;
    const prev=saved?.data[owner];
    const memory=createMemory({me:owner,now,initial:prev?.memory});
    const node={via:prev?.via??{},log:prev?.log??[],online:prev?.online??true,memory};
    nodes.set(owner,node);
    node.engine=await createPeer({identity:key,rooms,now,initial:prev?.events??[],wants:memory.wants,
      send:(to,f)=>send(owner,to,f),onEvent:(e,via)=>{
        node.via[e.id]=via;
        memory.track(e);
        if(e.parent)node.engine.request(e.room,memory.context(e.id));
      },
      onError:err=>errors.push(err)});
    // Signed posts from pre-0.4 demos have no receipt dates. Keep those copies.
    for(const event of node.engine.events()){
      const row=memory.get(event.id);
      memory.track(event,row?.received??now(),!row||!!row.legacy);
    }
  }
  function sweep(){
    for(const n of nodes.values()){
      const ids=n.memory.expiring();
      n.engine.evict(ids);
      n.memory.drop(ids);
      for(const id of ids)delete n.via[id];
    }
  }
  sweep();
  async function settle(){
    await drain();
    if(errors.length) throw errors.shift();
  }
  const lockstep=async (a,b)=>{
    if (!link(a,b)) return;
    await nodes.get(a).engine.sync(b);
    await nodes.get(b).engine.sync(a);
  };
  const api={
    sam,alice,bob,
    advanceWeek(){
      elapsed+=7*DAY;
      sweep();
    },
    async remember(me,choice){
      const {memory,engine}=nodes.get(me);
      const ids=memory.act(choice);
      if(ids.length)engine.request(memory.get(choice.id).room,ids);
      await settle();
    },
    async connect(id,online){
      sweep();
      const n=nodes.get(id);
      if(n.online===online)return;
      n.online=online;
      if(online)for(const other of nodes.keys())await lockstep(id,other);
      await settle();
    },
    async post(id,room,content,parent=null){
      const event=await nodes.get(id).engine.post(room,content,parent);
      await settle();
      return event;
    },
    view(me) {
      sweep();
      const n=nodes.get(me);
      return {me,members,rooms,online:n.online,events:n.engine.events(),log:n.log.slice(),
        memory:n.memory.view(),elapsedDays:elapsed/DAY,
        connected:[...nodes.keys()].filter(other=>link(me,other)),via:{...n.via},
        counts:Object.fromEntries([...nodes].map(([id,p])=>[id,p.engine.events().length])),
        switches:Object.fromEntries([...nodes].map(([id,p])=>[id,p.online]))};
    },
    save(){
      return {keys:who,elapsed,data:Object.fromEntries([...nodes].map(([id,n])=>
        [id,{online:n.online,events:n.engine.events(),memory:n.memory.checkpoint(),via:n.via,log:n.log.slice(-32)}]))};
    },
    async seed() {
      sampleTime=Date.now()-13*60_000;
      const topic=await api.post(sam,'runs','Anyone up for a Saturday run at The Forks?');
      sampleTime+=2*60_000;
      await api.post(alice,'runs','Count me in. Could we do a shorter loop this week?',topic.id);
      sampleTime+=1*60_000;
      await api.post(bob,'gear','I have a spare headlamp if someone needs one.');
      sampleTime+=3*60_000;
      await api.post(bob,'runs','The river trail is open again. It’s about 5 km out and back.',topic.id);
      sampleTime+=2*60_000;
      await api.post(alice,'runs','Who’s doing the Sunday trail run at Assiniboine Park?');
      sampleTime+=4*60_000;
      await api.post(sam,'runs','Let’s meet at the footbridge at 9 on Saturday.',topic.id);
      sampleTime=undefined;
    }
  };
  return api;
}
