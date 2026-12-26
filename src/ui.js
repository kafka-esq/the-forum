const $=id=>document.getElementById(id);
const esc=value=>String(value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const shapes={
  help:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 2.8c-1 .4-1 1.4-1 2.2M12 17h.01"/>',
  play:'<path d="M6 4l13 8-13 8z" fill="currentColor"/>',
  close:'<path d="M6 6l12 12M6 18 18 6"/>',
  tag:'<path d="M10 4 6 20M18 4l-4 16M4 9h17M3 15h17"/>',
  chat:'<path d="M5 4h14q2 0 2 2v10q0 2-2 2H9l-6 3V6q0-2 2-2Z"/>',
  forum:'<path d="M4 4h16M4 8h10M5 13v5h5m4 0h6"/>',
  check:'<path d="M12 2 4 5v6q0 6 8 11 8-5 8-11V5Z"/><path d="m8 11 3 3 5-5"/>',
  reply:'<path d="M9 5 3 11l6 6M3 11h10q7 0 7 8"/>',
  up:'<path d="M12 20V4M4 12l8-8 8 8"/>',
  disk:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>',
  back:'<path d="M20 12H4m7-7-7 7 7 7"/>'
};
const icon=(k,size=17)=>'<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+shapes[k]+'</svg>';
const storageKey='commonroom-v1';
let box=null, state, room='runs', savedMain, tourResult, activeTour=false, running=false, busy=false;
let newestRequest=0, inMemory=false, lastSnapshot='',toastTimer,polling=false;
const drafts=new Map(),formats=new Map(),unfolded=new Map();
const getName=id=>state.members.find(m=>m.id===id)?.name??'Unknown';
const label=id=>esc(getName(id));
const tint=id=>'t'+(state.members.findIndex(m=>m.id===id)%3);
const avatar=id=>'<span aria-hidden="true" class="avatar '+tint(id)+'">'+esc([...getName(id)][0]?.toUpperCase())+'</span>';
const time=(v,seconds=false)=>new Date(v).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',...(seconds?{second:'2-digit'}:{}),hour12:false});
const keyFor=()=>state.me+':'+room;
const format=()=>formats.get(state.me)??'chat';
const currentPosts=()=>state.events.filter(e=>e.room===room);

function toast(s){$('toast').textContent=s;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3200);}
function warn(msg=''){$('notice').textContent=msg;$('notice').hidden=!msg;}
function persist(){
  if(!DEMO||activeTour)return;
  try{localStorage.setItem(storageKey,JSON.stringify(box.save()));inMemory=false;}
  catch{inMemory=true;warn('Storage unavailable. Your changes are in memory only.');}
}
function show(title,html){
  $('modtitle').textContent=title;$('modbody').innerHTML=html;
  $('modal').showModal();$('modal').scrollTop=0;
}
function eventDetails(e){
  const via=state.via[e.id];
  const route=via==null?'Created on this device':via===e.author?'Delivered directly by '+label(via):'Delivered by '+label(via)+' on behalf of '+label(e.author);
  show('Signed message','<p class="verified">'+icon('check')+' Signature verified · '+label(e.author)+'</p><div class="eventtext">'+esc(e.content)+'</div><p>'+route+'</p><p class="minor">The signature matches the author’s public key. It cannot establish who was operating that key.</p><details><summary>Original signed event</summary><pre>'+esc(JSON.stringify(e,null,2))+'</pre></details>');
}
function about(){
  if(!state)return;
  show('Common Room · 0.1',
    (DEMO?'<p>This browser simulates three peers. Each signs and stores its own messages. Select a name to switch devices, or use a switch to disconnect one. No messages leave this page.</p><p>Run handoff uses a temporary conversation. Returning restores your original demo.</p>':'<p>This browser controls one peer. Use the switch beside your name to disconnect. You can write while offline and exchange messages on reconnect.</p>')+
    '<h3>Protocol</h3><p>HAVE announces message IDs. WANT requests missing ones. EVENT carries the original signed message. Each recipient checks its room roster, the event ID and the author’s signature.</p>'+
    '<h3>What stays local</h3><p>Chat and forum use the same posts. Your choice of view and your unsent drafts stay on this device.</p>'+
    '<h3>Prototype limits</h3><p>For test messages only. Posts are signed but unencrypted. Membership is fixed. '+(DEMO?'The three demo identities and histories share this browser’s local storage. Use one tab at a time.':'Use a trusted local network. Peers and other devices on the network may read the messages.')+'</p><details><summary>Public keys</summary>'+state.members.map(m=>'<p>'+esc(m.name)+'<br><span class="mono">'+esc(m.id)+'</span></p>').join('')+'</details>');
}
function renderMembers(){
  $('rooms').innerHTML=state.rooms.map(r=>'<button class="room '+(r.id===room?'current':'')+'" data-room="'+esc(r.id)+'" aria-pressed="'+(r.id===room)+'">'+icon('tag')+esc(r.name)+'<span>'+state.events.filter(e=>e.room===r.id).length+'</span></button>').join('');
  $('members').innerHTML=state.members.map(({id})=>{
    const mine=id===state.me;
    const on=DEMO?state.switches[id]:mine?state.online:state.connected.includes(id);
    const choice=avatar(id)+'<span class="name">'+label(id)+(mine?'<span class="me">You</span>':'')+'</span>';
    return '<div class="member '+(mine?'current':'')+'">'+(DEMO?
      '<button class="choose" title="View as '+label(id)+'" aria-label="View as '+label(id)+'" aria-pressed="'+mine+'" data-peer="'+id+'">'+choice+'</button>':
      '<div class="choose">'+choice+'</div>')+
      (mine||DEMO?'<button role="switch" class="power" aria-checked="'+on+'" data-switch="'+id+'" aria-label="'+label(id)+' online" title="'+(on?'Disconnect ':'Connect ')+label(id)+'"><span></span></button>':
      '<span class="dot '+(on?'':'off')+'" aria-label="'+(on?'Connected':'Disconnected')+'" title="'+(on?'Connected':'Disconnected')+'"></span>')+'</div>';
  }).join('');
  $('localnote').innerHTML='<div>'+icon('disk',15)+(activeTour?'Temporary demo':inMemory?'In memory only':DEMO?'Saved in this browser':'Saved on this device')+'</div>'+(DEMO?'Switch peers to see their copies.':'Trusted networks only. No encryption.');
}
function renderGraph(){
  const ids=state.members.map(m=>m.id);
  const coords=ids.length===2?[[22,44],[78,44]]:[[50,15],[20,66],[80,66]];
  const isUp=id=>DEMO?state.switches[id]:id===state.me?state.online:state.connected.includes(id);
  let lines='';
  ids.forEach((id,i)=>ids.slice(i+1).forEach((other,k)=>{
    const j=i+k+1;
    if(!DEMO&&id!==state.me&&other!==state.me)return;
    const up=isUp(id)&&isUp(other);
    const [a,b]=coords[i], [x,y]=coords[j];
    lines+='<line x1="'+a+'" y1="'+b+'" x2="'+x+'" y2="'+y+'" stroke="'+(up?'#78a899':'#c5d0cc')+'" stroke-width="1.6" vector-effect="non-scaling-stroke" '+(up?'':'stroke-dasharray="4 5"')+'/>';
  }));
  $('graph').innerHTML='<svg aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 100 100">'+lines+'</svg>'+ids.map((id,i)=>{
    const [x,y]=coords[i],n=state.counts?.[id],up=isUp(id);
    return '<div class="vertex" style="left:'+x+'%;top:'+y+'%"><span class="ball '+tint(id)+(up?'':' off')+(id===state.me?' self':'')+'">'+esc([...getName(id)][0].toUpperCase())+'</span><b>'+label(id)+'</b><span class="minor">'+(!up?(DEMO||id===state.me?'Offline':'No link'):n!=null?(n+' post'+(n!==1?'s':'')):id===state.me?'You':'Connected')+'</span></div>';
  }).join('');
  const count=state.connected.length;
  $('netcaption').innerHTML='<span class="dot '+(!count?'off':'')+'"></span>'+(state.online?count+' of '+(ids.length-1)+' peers connected':'Offline · local history');
}
function renderLog(full=false){
  const rows=state.log.slice(full?0:-12).reverse().map(p=>{
    const n=p.ids.length;
    return '<div class="packet"><span class="pkt '+esc(p.type)+'">'+esc(p.type)+'</span><span class="path">'+(p.dir==='in'?label(p.peer)+' → You':'You → '+label(p.peer))+'<small>#'+esc(p.room)+' · '+(p.type==='EVENT'?'Signed post':n+' ID'+(n!==1?'s':''))+'</small></span><time>'+time(p.time,true)+'</time></div>'+(full&&n?'<details><summary class="minor">Event IDs</summary><pre>'+p.ids.map(esc).join('<br>')+'</pre></details>':'');
  }).join('');
  return rows||'<div class="empty">No peer exchanges yet.</div>';
}
function renderFeed(jump){
  const posts=currentPosts(), map=new Map(posts.map(e=>[e.id,e])),isChat=format()==='chat',feed=$('feed');
  const anchor=feed.scrollTop,atEnd=feed.scrollHeight-anchor-feed.clientHeight<75;
  $('roomname').innerHTML=icon('tag',20)+esc(room);
  $('chat').setAttribute('aria-pressed',isChat);
  $('forum').setAttribute('aria-pressed',!isChat);
  function message(e,context){
    const p=map.get(e.parent), via=state.via[e.id];
    const indirect=via&&via!==e.author;
    const seen=indirect?'Via '+label(via):'';
    const quoted=context&&p?'<button class="context" data-ref="'+p.id+'">'+icon('reply',14)+'<span>'+label(p.author)+' · '+esc(p.content.slice(0,85))+'</span></button>':e.parent&&!p?'<div class="minor">Original post unavailable</div>':'';
    return '<article class="post" id="msg-'+e.id+'">'+avatar(e.author)+'<div class="post-body"><div class="post-top"><span class="name">'+label(e.author)+'</span><button class="verified" data-details="'+e.id+'" title="Inspect signature'+(indirect?' · '+seen:'')+'" aria-label="Inspect signed message from '+label(e.author)+'">'+icon('check',15)+(seen?'<span>'+seen+'</span>':'')+'</button><time title="'+esc(new Date(e.time).toLocaleString())+'">'+time(e.time)+'</time><button class="reply-btn" aria-label="Reply to '+label(e.author)+'" data-reply="'+e.id+'">'+icon('reply',15)+'<span>Reply</span></button></div>'+quoted+'<p dir="auto">'+esc(e.content)+'</p></div></article>';
  }
  if(!posts.length)feed.innerHTML='<div class="empty">'+icon('chat',29)+'<h2>Start the conversation</h2>Write the first message in #'+esc(room)+'.</div>';
  else if(isChat){
    let day='';
    feed.innerHTML=posts.map(e=>{
      const dt=new Date(e.time),ds=dt.toDateString(),title=ds===day?'':'<div class="dateline">'+(ds===new Date().toDateString()?'Today':dt.toLocaleDateString([], {month:'short',day:'numeric',year:'numeric'}))+'</div>';
      day=ds;return title+message(e,true);
    }).join('');
  } else {
    const threads=new Map();
    for(const e of posts){
      let t=e;
      while(map.has(t.parent)) t=map.get(t.parent);
      if(!threads.has(t.id))threads.set(t.id,{t,list:[],last:t.time});
      const group=threads.get(t.id);group.last=Math.max(group.last,e.time);if(e!==t)group.list.push(e);
    }
    feed.innerHTML=[...threads.values()].sort((a,b)=>b.last-a.last).map(({t,list})=>{
      const open=unfolded.get(state.me+t.id)??true;
      return '<section class="topic" data-root="'+t.id+'">'+message(t,false)+(list.length?'<button class="fold" aria-expanded="'+open+'" data-thread="'+t.id+'">'+(open?'Hide':'Show')+' '+list.length+' '+(list.length===1?'reply':'replies')+'</button>'+(open?'<div class="branch">'+list.map(e=>message(e,e.parent!==t.id)).join('')+'</div>':''):'')+'</section>';
    }).join('');
  }
  if(jump)feed.scrollTop=isChat?feed.scrollHeight:0;
  else feed.scrollTop=atEnd&&isChat?feed.scrollHeight:anchor;
}
function draft(){
  if(!drafts.has(keyFor()))drafts.set(keyFor(),{content:'',parent:null});
  return drafts.get(keyFor());
}
function resize(){
  const m=$('message');m.style.height='auto';m.style.height=Math.min(135,m.scrollHeight)+'px';
  $('send').disabled=!m.value.trim()||busy||running;
}
function compose(){
  const data=draft(),p=state.events.find(e=>e.id===data.parent);
  const m=$('message');m.disabled=running;if(m.value!==data.content)m.value=data.content;
  m.placeholder=p?'Reply to '+getName(p.author)+'…':format()==='forum'?'Start a topic…':'Message #'+room+'…';
  $('replying').hidden=!p;
  if(p)$('replying').innerHTML=icon('reply',15)+'<span>Reply to '+label(p.author)+' · '+esc(p.content.slice(0,90))+'</span><button class="square" type="button" id="cancel" aria-label="Cancel reply">'+icon('close',16)+'</button>';
  $('as').innerHTML=icon('check',14)+' Signing as '+label(state.me)+' · '+(state.online&&state.connected.length?'Text only':'Local copy')+(DEMO?'':' · Unencrypted');
  resize();
}
function paint(jump=false){
  $('community-meta').textContent=state.members.length+' members · '+state.rooms.length+' channels';
  $('loading').hidden=true;$('app').hidden=false;
  $('offline').hidden=state.online;$('offline').textContent='You’re offline. New posts stay here until you reconnect.';
  renderMembers();renderGraph();renderFeed(jump);compose();
  $('activity').innerHTML=renderLog();
  document.title=getName(state.me)+' · #'+room+' · Common Room';
}
async function remote(path,data){
  const r=await fetch('/api/'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{cache:'no-store'});
  const json=await r.json();
  if(!r.ok) throw Error(json.error||'Request failed.');
  return json;
}
async function refresh(jump=false){
  if(DEMO){state=box.view(state.me);persist();paint(jump);return;}
  const request=++newestRequest;
  const view=await remote('state'), snapshot=JSON.stringify(view);
  if(request<newestRequest)return;
  if(snapshot!==lastSnapshot||jump){state=view;lastSnapshot=snapshot;paint(jump);}
  warn();
}
async function act(fn){
  if(busy||running)return;
  busy=true;
  try{await fn();}catch(e){toast(e.message);}
  finally{busy=false;resize();}
}
$('members').onclick=e=>{
  const b=e.target.closest('button');
  if(!b||running||busy)return;
  if(b.dataset.peer){
    state=box.view(b.dataset.peer);paint(true);
  }else if(b.dataset.switch)act(async()=>{
    const id=b.dataset.switch;
    if(DEMO)await box.connect(id,!state.switches[id]);else await remote('online',{online:!state.online});
    await refresh();
  });
};
$('rooms').onclick=e=>{
  const b=e.target.closest('[data-room]');if(!b||running||busy)return;
  room=b.dataset.room;paint(true);
};
for(const mode of ['chat','forum'])$(mode).onclick=()=>{
  if(running||!state)return;
  formats.set(state.me,mode);paint(true);
};
$('feed').onclick=e=>{
  const b=e.target.closest('button');if(!b||busy)return;
  const d=b.dataset;
  if(d.details)eventDetails(state.events.find(ev=>ev.id===d.details));
  if(running)return;
  if(d.thread){unfolded.set(state.me+d.thread,b.getAttribute('aria-expanded')!=='true');renderFeed(false);}
  if(d.reply){draft().parent=d.reply;compose();$('message').focus();}
  if(d.ref){
    const el=$('msg-'+d.ref);if(!el)return;
    el.scrollIntoView({block:'nearest'});el.classList.add('focuspost');
    setTimeout(()=>el.classList.remove('focuspost'),1100);
  }
};
$('replying').onclick=()=>{draft().parent=null;compose();$('message').focus();};
$('message').oninput=()=>{draft().content=$('message').value;resize();};
$('message').onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!$('send').disabled)$('composer').requestSubmit();}
  if(e.key==='Escape'){draft().parent=null;compose();}
};
$('composer').onsubmit=e=>{
  e.preventDefault();const data=draft(),content=data.content.trim(),parent=data.parent;if(!content)return;
  act(async()=>{
    if(DEMO)await box.post(state.me,room,content,parent);
    else await remote('post',{room,content,parent});
    if(data.content.trim()===content){data.content='';data.parent=null;}
    if(parent){let root=state.events.find(it=>it.id===parent);while(root?.parent&&state.events.some(it=>it.room===room&&it.id===root.parent))root=state.events.find(it=>it.id===root.parent);if(root)unfolded.set(state.me+root.id,true);}
    await refresh(true);$('message').focus();
  });
};
$('history').onclick=()=>show('Sync log · '+getName(state.me),'<p class="minor">Recent frames on this device, newest first. Open the IDs to match requests with deliveries.</p>'+renderLog(true));
$('about').onclick=about;
$('close').innerHTML=icon('close',19);$('close').onclick=()=>$('modal').close();
$('modal').onclick=e=>{if(e.target===$('modal')){const r=e.target.getBoundingClientRect();if(e.clientX<r.x||e.clientX>r.right||e.clientY<r.y||e.clientY>r.bottom)e.target.close();}};
$('send').innerHTML=icon('up',18);
$('about').innerHTML=icon('help',18)+'<span>How it works</span>';
$('edition').textContent=DEMO?'Local simulation':'Peer mode';
$('chat').innerHTML=icon('chat',15)+'Chat';$('forum').innerHTML=icon('forum',15)+'Forum';
$('community-name').textContent=DEMO?'Winnipeg Runners':'Common Room';

$('devices-title').textContent=DEMO?'Switch device':'Members';
function runLabel(){
  $('run').hidden=!DEMO;$('run').disabled=running;
  $('run').innerHTML=activeTour?(running?'Running…':icon('back',16)+'Back to demo'):icon('play',15)+'Run handoff';
}
const delay=n=>new Promise(resolve=>setTimeout(resolve,n));
async function walkthrough(){
  savedMain={box,id:state.me,room};activeTour=running=true;runLabel();
  box=await sandbox();room='runs';
  const {sam,alice,bob}=box;
  $('tour').hidden=false;
  async function step(index,who,title,desc){
    state=box.view(who);
    $('tour').innerHTML='<span class="step">'+index+' / 5</span><span class="body"><strong>'+title+'</strong> '+desc+'</span>';
    paint(true);await delay(1500);
  }
  const first=await box.post(sam,room,'Saturday run at The Forks?');
  await step(1,sam,'Sam starts a thread.','All three devices have a copy.');
  await box.connect(sam,false);
  const response=await box.post(alice,room,'Nine works. Meet by the bridge?',first.id);
  await step(2,alice,'Sam is offline.','Alice signs a reply. Bob receives it.');
  await box.post(bob,room,'See you there!',first.id);
  await box.connect(alice,false);
  await step(3,bob,'Alice disconnects.','Only Bob is online. He still has the signed reply.');
  await box.connect(sam,true);
  await step(4,sam,'Sam reconnects.','Bob sends both missing posts. Alice is still offline.');
  const received=box.view(sam);
  if(!received.events.some(e=>e.id===response.id&&e.signature===response.signature)||received.via[response.id]!==bob||received.connected.includes(alice))throw Error('Could not confirm delivery.');
  tourResult=response.id;formats.set(sam,'forum');running=false;runLabel();
  $('tour').innerHTML='<span class="step">5 / 5</span><span class="body"><strong>Handoff verified.</strong> Sam got Alice’s original reply through Bob. Sam reads the forum, Bob sees chat.</span><button class="action" id="proof">Inspect signature</button>';
  $('proof').onclick=()=>{const original=box.view(sam);const before=state;state=original;eventDetails(original.events.find(e=>e.id===tourResult));state=before;};
  paint(true);
}
function restore(){
  for(const m of state.members){formats.delete(m.id);for(const r of state.rooms)drafts.delete(m.id+':'+r.id);}
  running=activeTour=false;box=savedMain.box;room=savedMain.room;state=box.view(savedMain.id);savedMain=null;
  $('tour').hidden=true;runLabel();paint(true);
}
$('run').onclick=async()=>{
  if(busy||running)return;
  if(activeTour){restore();return;}
  try{await walkthrough();}catch(err){restore();toast(err.message);}
};
async function boot(){
  if(DEMO){
    let data;
    try{data=localStorage.getItem(storageKey);}catch{inMemory=true;}
    box=await sandbox(data?JSON.parse(data):null);
    if(!data)await box.seed();
    state=box.view(box.sam);persist();runLabel();paint(true);
  }else{
    if(location.protocol==='file:'){ $('loading').textContent='Open Common-Room.html for the offline demo, or run node peer.mjs demo and open the addresses it prints.';return; }
    await refresh(true);
    setInterval(async()=>{
      if(polling||busy)return;polling=true;
      try{await refresh();}catch(err){warn('Cannot reach your local peer. '+err.message);}
      finally{polling=false;}
    },850);
  }
}
boot().catch(e=>{$('loading').textContent='Could not open this peer. '+e.message+' '+(DEMO?'Open the downloaded file in a current browser with Web Crypto and Ed25519 support.':'Start your local node and open the address it prints.');});
