const $=id=>document.getElementById(id);
const esc=value=>String(value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const shapes={
  lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  mail:'<rect x="2" y="5" width="20" height="14" rx="3"/><path d="m3 7 9 7 9-7"/>',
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
const drafts=new Map(),unfolded=new Map();
const dmDrafts=new Map(),lastSeen=new Map();
let dm=null, access='';
const accessKey='common-room-private-v2';
const readOnly=()=>!DEMO&&!state?.private;
const unlockHint='Read-only. Open your full link from the terminal to post or use private messages.';
function readAccess(){
  const supplied=location.hash.startsWith('#key=');
  let key='';
  if(supplied){
    key=location.hash.slice(5);
    history.replaceState(null,'',location.pathname+location.search);
  }else{
    try{key=sessionStorage.getItem(accessKey)||'';}catch{}
  }
  access=/^[A-Za-z0-9_-]+$/.test(key)?key:'';
  try{if(access)sessionStorage.setItem(accessKey,access);else sessionStorage.removeItem(accessKey);}catch{}
}
function lockPrivate(){
  access='';
  try{sessionStorage.removeItem(accessKey);}catch{}
  dm=null;dmDrafts.clear();lastSeen.clear();drafts.clear();
  $('dm-message').value='';
  if($('mail-form')||$('space-form')){
    $('modal').close();
    $('modbody').replaceChildren();
  }
  if(state?.private){
    delete state.private;
    lastSnapshot='';
    paint(true);
  }
}
const getName=id=>state.members.find(m=>m.id===id)?.name??'Unknown';
const label=id=>esc(getName(id));
const tint=id=>'t'+state.members.findIndex(m=>m.id===id)%5;
const avatar=id=>'<span aria-hidden="true" class="avatar '+tint(id)+'">'+esc([...getName(id)][0]?.toUpperCase())+'</span>';
const time=(v,seconds=false)=>new Date(v).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',...(seconds?{second:'2-digit'}:{}),hour12:false});
const keyFor=()=>state.me+':'+room;
const space=()=>state.rooms.find(r=>r.id===room);
const format=()=>space().format;
const spaceLabel=r=>(r.format==='board'?'':'#')+r.name;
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
  show('Common Room · 0.3',
    (DEMO?'<p>This browser simulates three peers in public channels. Select a name to switch devices, or use a switch to disconnect one. No messages leave this page. Private messages require the live application.</p><p>Run handoff uses a temporary conversation. Returning restores your original demo.</p>':'<p>This browser controls one peer. In larger groups a few neighbours relay signed room posts. Private messages can open a temporary direct link. Use the switch beside your name to disconnect. You can write while offline and exchange messages on reconnect.</p><h3>Private messages</h3><p>Open your full terminal link and choose a peer’s name. Keep that link private. It grants access to your messages until you restart the peer.</p><p>Your peer encrypts messages for the recipient. If the recipient is offline, their approved peers can hold copies for up to seven days. The recipient chooses the target number of copies. Mailbox hosts can see routing information. Delivered means the recipient’s device confirmed delivery.</p>')+
    '<h3>Protocol</h3><p>HAVE announces message IDs. WANT requests missing ones. EVENT carries the original signed message. Each recipient checks its room roster, the event ID and the author’s signature.</p>'+
    '<h3>Spaces</h3><p>The creator chooses chat or a message board when creating a space. Everyone uses that format. Press Enter in a chat to send. On a board, Enter adds a line and Ctrl or ⌘ + Enter publishes. Unsent drafts stay in this tab.</p>'+
    '<h3>Prototype limits</h3><p>For test messages only. Channel posts are signed and readable on the network. Membership is fixed. '+(DEMO?'The three demo identities and histories share this browser’s local storage. Use one tab at a time.':'Use a trusted local network and protect your device. Private messaging is experimental.')+'</p><details><summary>Public keys</summary>'+state.members.map(m=>'<p>'+esc(m.name)+'<br><span class="mono">'+esc(m.id)+'</span></p>').join('')+'</details>');
}
function renderMembers(){
  const totals=new Map(),received=new Map();
  for(const e of state.events)totals.set(e.room,(totals.get(e.room)||0)+1);
  for(const m of state.private?.messages||[])received.set(m.from,(received.get(m.from)||0)+1);
  const spaceScroll=$('rooms').scrollLeft,memberScroll=$('members').scrollLeft;
  $('rooms').innerHTML=state.rooms.map(r=>{
    const selected=!dm&&r.id===room;
    const title=(r.format==='board'?'Message board':'Chat')+(r.creator?' · Created by '+label(r.creator):'');
    return '<button class="room '+(selected?'current':'')+'" data-room="'+esc(r.id)+'" aria-pressed="'+selected+'" title="'+title+'">'+icon(r.format==='board'?'forum':'tag')+'<b>'+esc(r.name)+'</b><span>'+(totals.get(r.id)||0)+'</span></button>';
  }).join('');
  const personal=state.private;
  $('create-space').hidden=!personal;
  $('mailbox').hidden=!personal;
  $('mail-hint').hidden=DEMO||!!personal;
  $('mail-hint').textContent=DEMO||personal?'':unlockHint;
  if(personal){
    $('mailbox').innerHTML=icon('mail',18)+'<span>Mailbox</span><b id="mail-count">'+personal.mailbox.count+'</b>';
  }else $('mailbox').textContent='';
  $('devices-title').textContent=DEMO?'Switch device':personal?'Private messages':'Members';
  $('members').classList.toggle('many',state.members.length>3);
  $('members').innerHTML=state.members.map(({id})=>{
    const mine=id===state.me;
    const on=DEMO?state.switches[id]:mine?state.online:state.connected.includes(id);
    const choice=avatar(id)+'<span class="name">'+label(id)+(mine?'<span class="me">You</span>':'')+'</span>';
    if(personal&&!mine){
      const count=received.get(id)||0;
      if(!lastSeen.has(id)||id===dm)lastSeen.set(id,count);
      const unseen=count-lastSeen.get(id);
      const title='Private message '+label(id);
      return '<button class="member contact '+(id===dm?'selected':'')+'" data-dm="'+id+'" aria-pressed="'+(dm===id)+'" title="'+title+'" aria-label="'+title+'"><span class="choose">'+choice+'</span>'+
        (unseen>0?'<b class="badge">'+unseen+'</b>':icon('lock',15))+
        '<span class="dot '+(on?'':'off')+'" title="'+(on?'Direct link':'No direct link')+'"></span></button>';
    }
    return '<div class="member '+(mine?'current':'')+'">'+(DEMO?
      '<button class="choose" title="View as '+label(id)+'" aria-label="View as '+label(id)+'" aria-pressed="'+mine+'" data-peer="'+id+'">'+choice+'</button>':
      '<div class="choose">'+choice+'</div>')+
      (mine||DEMO?'<button role="switch" class="power" '+(readOnly()?'disabled ':'')+'aria-checked="'+on+'" data-switch="'+id+'" aria-label="'+label(id)+' online" title="'+(on?'Disconnect ':'Connect ')+label(id)+'"><span></span></button>':
      '<span class="dot '+(on?'':'off')+'" aria-label="'+(on?'Direct link':'No direct link')+'" title="'+(on?'Direct link':'No direct link')+'"></span>')+'</div>';
  }).join('');
  $('rooms').scrollLeft=spaceScroll;$('members').scrollLeft=memberScroll;
  $('localnote').innerHTML='<div>'+icon('disk',15)+(activeTour?'Temporary demo':inMemory?'In memory only':DEMO?'Saved in this browser':'Saved on this device')+'</div>'+(DEMO?'Public channels · Switch peers to see their copies.':'Use a trusted network.');
}
function renderGraph(){
  const ids=state.members.map(m=>m.id);
  const count=state.connected.length;
  $('netcaption').innerHTML='<span class="dot '+(!count?'off':'')+'"></span>'+(state.online?count+' of '+(ids.length-1)+' peers connected':'Offline · local history');
  if(ids.length>5){
    $('graph').className='summary';
    const routes = state.neighbours.length;
    $('graph').innerHTML='<strong>'+routes+'</strong><span>Neighbours</span><strong>'+(count-routes)+'</strong><span>On demand</span>';
    $('netcaption').textContent=!state.online?'Offline · local history':routes?
      'Via '+state.neighbours.map(getName).sort().join(', '):'Looking for neighbours…';
    return;
  }
  $('graph').className='';
  if(ids.length>3)ids.unshift(ids.splice(ids.indexOf(state.me),1)[0]);
  $('graph').classList.toggle('large',ids.length>3);
  const coords=ids.length===2?[[22,44],[78,44]]:ids.length===3?[[50,15],[20,66],[80,66]]:
    ids.length===4?[[50,46],[18,10],[82,10],[50,82]]:[[50,46],[18,10],[82,10],[18,82],[82,82]];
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
}
function renderLog(full=false){
  const names=new Map(state.rooms.map(r=>[r.id,spaceLabel(r)]));
  const rows=state.log.slice(full?0:-12).reverse().map(p=>{
    const n=p.ids.length;
    return '<div class="packet"><span class="pkt '+esc(p.type)+'">'+esc(p.type)+'</span><span class="path">'+(p.dir==='in'?label(p.peer)+' → You':'You → '+label(p.peer))+'<small>'+esc(names.get(p.room)||'Space')+' · '+(p.type==='EVENT'?'Signed post':n+' ID'+(n!==1?'s':''))+'</small></span><time>'+time(p.time,true)+'</time></div>'+(full&&n?'<details><summary class="minor">Event IDs</summary><pre>'+p.ids.map(esc).join('<br>')+'</pre></details>':'');
  }).join('');
  return rows||'<div class="empty">No peer exchanges yet.</div>';
}
function renderFeed(jump){
  const posts=currentPosts(), map=new Map(posts.map(e=>[e.id,e])),isChat=format()==='chat',feed=$('feed');
  const anchor=feed.scrollTop,atEnd=feed.scrollHeight-anchor-feed.clientHeight<75;
  $('roomname').innerHTML=icon(isChat?'tag':'forum',20)+'<span>'+esc(space().name)+'</span>';
  $('space-format').textContent=isChat?'Chat':'Message board';
  $('space-format').title=space().creator?'Created by '+getName(space().creator):'Built-in space';
  function message(e,context){
    const p=map.get(e.parent), via=state.via[e.id];
    const indirect=via&&via!==e.author;
    const seen=indirect?'Via '+label(via):'';
    const quoted=context&&p?'<button class="context" data-ref="'+p.id+'">'+icon('reply',14)+'<span>'+label(p.author)+' · '+esc(p.content.slice(0,85))+'</span></button>':e.parent&&!p?'<div class="minor">Original post unavailable</div>':'';
    const reply=readOnly()?'':'<button class="reply-btn" aria-label="Reply to '+label(e.author)+'" data-reply="'+e.id+'">'+icon('reply',15)+'<span>Reply</span></button>';
    return '<article class="post" id="msg-'+e.id+'">'+avatar(e.author)+'<div class="post-body"><div class="post-top"><span class="name">'+label(e.author)+'</span><button class="verified" data-details="'+e.id+'" title="Inspect signature'+(indirect?' · '+seen:'')+'" aria-label="Inspect signed message from '+label(e.author)+'">'+icon('check',15)+(seen?'<span>'+seen+'</span>':'')+'</button><time title="'+esc(new Date(e.time).toLocaleString())+'">'+time(e.time)+'</time>'+reply+'</div>'+quoted+'<p dir="auto">'+esc(e.content)+'</p></div></article>';
  }
  if(!posts.length)feed.innerHTML='<div class="empty">'+icon(isChat?'chat':'forum',29)+(readOnly()?'<h2>No posts yet</h2>'+unlockHint:isChat?'<h2>Start the conversation</h2>Write the first message in '+esc(spaceLabel(space()))+'.':'<h2>Start the first topic</h2>Each new discussion gets its own thread. New replies bring a topic to the top.')+'</div>';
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
    feed.innerHTML='<div class="board-meta minor">'+threads.size+' topic'+(threads.size===1?'':'s')+' · Latest activity first</div>'+[...threads.values()].sort((a,b)=>b.last-a.last).map(({t,list})=>{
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
  const m=$(dm?'dm-message':'message');m.style.height='auto';m.style.height=Math.min(135,m.scrollHeight)+'px';
  $(dm?'dm-send':'send').disabled=m.disabled||!m.value.trim()||busy||running;
}
function compose(){
  const data=draft(),p=state.events.find(e=>e.id===data.parent);
  const board=format()==='board';
  const m=$('message');m.disabled=running||readOnly();if(m.value!==data.content)m.value=data.content;
  m.placeholder=p?'Reply to '+getName(p.author)+'…':board?'New topic…':'Message #'+space().name+'…';
  const action=board?(p?'Post reply':'Post topic'):'Send message';
  $('send').innerHTML=board?action:icon('up',18);
  $('send').title=action;$('send').setAttribute('aria-label',action);
  $('replying').hidden=!p;
  if(p)$('replying').innerHTML=icon('reply',15)+'<span>Reply to '+label(p.author)+' · '+esc(p.content.slice(0,90))+'</span><button class="square" type="button" id="cancel" aria-label="Cancel reply">'+icon('close',16)+'</button>';
  $('as').innerHTML=icon('check',14)+' Signing as '+label(state.me)+' · Public'+(board?' · Ctrl/⌘ + Enter to publish':'')+(DEMO?'':' · Unencrypted');
  resize();
}
function delivery(m){
  if(m.status==='received')return m.via&&m.via!==m.from?'Via '+getName(m.via):'Received directly';
  if(m.status==='delivered')return 'Delivered';
  if(m.status==='stored')return 'Stored in '+m.copies+' encrypted mailbox'+(m.copies===1?'':'es');
  if(m.status==='expired')return 'Expired · Delivery unconfirmed';
  return 'Queued · Retries automatically';
}
function renderPrivate(jump){
  const feed=$('feed'),m=$('dm-message'),name=getName(dm);
  const anchor=feed.scrollTop,atEnd=feed.scrollHeight-anchor-feed.clientHeight<75;
  const canSend=state.private&&state.members.find(peer=>peer.id===dm)?.box;
  $('roomname').innerHTML=icon('lock',19)+'<span>'+label(dm)+'</span>';
  $('roomname').title=name;
  const history=(state.private?.messages||[]).filter(item=>item.from===dm||item.to===dm);
  let day='';
  feed.innerHTML=history.map(item=>{
    const dt=new Date(item.time), ds=dt.toDateString();
    const divider=day===ds?'':'<div class="dateline">'+(ds===new Date().toDateString()?'Today':dt.toLocaleDateString([], {month:'short',day:'numeric',year:'numeric'}))+'</div>';
    day=ds;
    return divider+'<article class="post dm-post">'+avatar(item.from)+'<div class="post-body">'+
      '<div class="post-top"><span class="name">'+label(item.from)+'</span><time title="'+esc(dt.toLocaleString())+'">'+time(item.time)+'</time></div>'+
      '<p dir="auto">'+esc(item.content)+'</p><div class="dm-status minor" data-status="'+esc(item.status)+'">'+esc(delivery(item))+'</div></div></article>';
  }).join('')||'<div class="empty">'+icon('lock',29)+'<h2>Private conversation</h2>'+
    (state.private?'Messages are encrypted for '+label(dm)+'. Approved peers can hold a sealed copy for up to seven days.':unlockHint)+'</div>';
  feed.scrollTop=jump||atEnd?feed.scrollHeight:anchor;
  m.disabled=!canSend;
  const value=dmDrafts.get(dm)||'';
  if(m.value!==value)m.value=value;
  m.placeholder=canSend?'Private message to '+name+'…':'Private messaging unavailable';
  $('dm-as').textContent=canSend?'End-to-end encrypted · Only you and '+name:
    state.private?'Waiting for '+name+'’s encryption key. Check that both peers have exchanged updated cards.':unlockHint;
  resize();
}
function paint(jump=false){
  $('community-meta').textContent=state.members.length+' members · '+state.rooms.length+' spaces';
  $('loading').hidden=true;$('app').hidden=false;
  $('offline').hidden=state.online;$('offline').textContent='You’re offline. New messages stay here until you reconnect.';
  $('private-label').hidden=$('dm-composer').hidden=!dm;
  $('space-format').hidden=!!dm;
  $('composer').hidden=!!dm||readOnly();
  if(!dm){
    $('dm-message').disabled=$('dm-send').disabled=true;
    $('dm-message').value='';
    $('dm-message').placeholder='';
    $('dm-as').textContent='';
  }
  $('roomname').title=dm?getName(dm):space().name;
  $('feed').setAttribute('aria-label',dm?'Private messages':'Messages');
  renderMembers();renderGraph();
  if(dm)renderPrivate(jump);
  else{renderFeed(jump);compose();}
  $('activity').innerHTML=renderLog();
  document.title=getName(state.me)+' · '+(dm?'Private':spaceLabel(space()))+' · Common Room';
}
async function remote(path,data){
  const headers={};
  const key=access;
  if(key)headers.Authorization='Bearer '+key;
  if(data)headers['Content-Type']='application/json';
  const r=await fetch('/api/'+path,{headers,cache:'no-store',redirect:'error',...(data?{method:'POST',body:JSON.stringify(data)}:{})});
  if(key&&key===access&&(r.status===401||r.status===403)){
    lockPrivate();
    if(path==='state')return remote('state');
    throw Error(unlockHint);
  }
  const json=await r.json();
  if(!r.ok) throw Error(json.error||'Request failed.');
  return json;
}
async function refresh(jump=false){
  if(DEMO){state=box.view(state.me);persist();paint(jump);return;}
  const request=++newestRequest;
  const view=await remote('state'), snapshot=JSON.stringify(view);
  if(request<newestRequest)return;
  if(access&&!view.private)lockPrivate();
  if(state&&state.me!==view.me){dm=null;drafts.clear();dmDrafts.clear();lastSeen.clear();}
  if(!view.rooms.some(r=>r.id===room))room=view.rooms[0].id;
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
  if(!b||running||busy||readOnly())return;
  if(b.dataset.dm&&state.private){
    dm=b.dataset.dm;paint(true);
    $('dm-message').focus();
  }else if(b.dataset.peer){
    state=box.view(b.dataset.peer);paint(true);
  }else if(b.dataset.switch)act(async()=>{
    const id=b.dataset.switch;
    if(DEMO)await box.connect(id,!state.switches[id]);else await remote('online',{online:!state.online});
    await refresh();
  });
};
$('rooms').onclick=e=>{
  const b=e.target.closest('[data-room]');if(!b||running||busy)return;
  dm=null;room=b.dataset.room;paint(true);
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
$('message').oninput=()=>{if(!dm){draft().content=$('message').value;resize();}};
$('message').onkeydown=e=>{
  if(dm)return;
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&(format()==='chat'||e.ctrlKey||e.metaKey)){e.preventDefault();if(!$('send').disabled)$('composer').requestSubmit();}
  if(e.key==='Escape'){draft().parent=null;compose();}
};
$('composer').onsubmit=e=>{
  e.preventDefault();if(dm||readOnly())return;const data=draft(),content=data.content.trim(),parent=data.parent;if(!content)return;
  act(async()=>{
    if(DEMO)await box.post(state.me,room,content,parent);
    else await remote('post',{room,content,parent});
    if(data.content.trim()===content){data.content='';data.parent=null;}
    if(parent){let root=state.events.find(it=>it.id===parent);while(root?.parent&&state.events.some(it=>it.room===room&&it.id===root.parent))root=state.events.find(it=>it.id===root.parent);if(root)unfolded.set(state.me+root.id,true);}
    await refresh(true);$('message').focus();
  });
};
$('dm-message').oninput=()=>{if(dm){dmDrafts.set(dm,$('dm-message').value);resize();}};
$('dm-message').onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!$('dm-send').disabled)$('dm-composer').requestSubmit();}
};
$('dm-composer').onsubmit=e=>{
  e.preventDefault();
  const to=dm, field=$('dm-message'), content=field.value.trim();
  if(!to||!state.private||field.disabled||!content)return;
  act(async()=>{
    await remote('dm',{to,content});
    if(dmDrafts.get(to)?.trim()===content){
      dmDrafts.delete(to);
      if(dm===to)field.value='';
    }
    await refresh(true);field.focus();
  });
};
function bindSettings(id,action){
  const form=$(id);
  form.onsubmit=e=>{
    e.preventDefault();
    if(!state.private)return;
    act(async()=>{
      const submit=form.querySelector('button[type=submit]'), error=form.querySelector('[role=alert]');
      submit.disabled=true;
      error.textContent='';
      try{await action(new FormData(form));}
      catch(e){if($('modal').open)error.textContent=e.message;else throw e;}
      finally{submit.disabled=false;}
    });
  };
}
$('create-space').onclick=()=>{
  if(!state.private||busy)return;
  show('Create space','<form id="space-form" class="settings">'+
    '<label for="space-name">Space name</label><input id="space-name" required name="name" type="text" placeholder="e.g. Trail conditions" autocomplete="off">'+
    '<fieldset><legend>How will people talk here?</legend>'+
    '<label class="format-choice"><input id="space-chat" name="format" type="radio" value="chat" checked>'+icon('chat')+'<span>Chat<small>Quick messages in a timeline. Enter sends.</small></span></label>'+
    '<label class="format-choice"><input id="space-board" name="format" type="radio" value="board">'+icon('forum')+'<span>Message board<small>Topics with threaded replies. Active topics rise to the top.</small></span></label></fieldset>'+
    '<p class="minor">Everyone in this group can read and post here. The format is permanent.</p>'+
    '<div role="alert"></div><button class="action" id="create-submit" type="submit">Create space</button></form>');
  $('space-name').focus();
  bindSettings('space-form',async fields=>{
    const name=fields.get('name').trim().normalize('NFC');
    if(!name||[...name].length>40)throw Error('Enter a name with 1 to 40 characters.');
    const {id}=await remote('rooms',{name,format:fields.get('format')});
    $('modal').close();
    await refresh();
    if(state.rooms.some(r=>r.id===id)){
      dm=null;room=id;paint(true);
      document.querySelector('.room.current')?.scrollIntoView({block:'nearest',inline:'nearest'});
      $('message').focus();
    }
  });
};
$('mailbox').onclick=()=>{
  if(!state.private||busy)return;
  const {count,used,limit,approved,enabled,copies=3}=state.private.mailbox;
  const choices=state.members.filter(p=>p.id!==state.me).map(p=>
    '<label class="check-line"><input name="approved" type="checkbox" value="'+p.id+'" '+(approved.includes(p.id)?'checked':'')+'>'+label(p.id)+'</label>').join('');
  show('Mailbox settings','<form id="mail-form" class="settings">'+
    '<fieldset><legend>While I’m offline</legend>'+
    '<p class="minor">Choose who may hold incoming encrypted messages for you. Pick several for better availability. Leave all unchecked for direct delivery only.</p>'+
    '<div class="contacts">'+choices+'</div>'+
    '<label class="capacity">Target copies<input id="mail-copies" type="number" name="copies" min="1" step="1" required value="'+copies+'"></label>'+
    '<p class="minor">Each copy needs a different approved peer with available storage. The sender and recipient don’t count.</p></fieldset>'+
    '<fieldset><legend>On my device</legend>'+
    '<label class="check-line"><input type="checkbox" id="host-mail" name="enabled" '+(enabled?'checked':'')+'>Hold encrypted copies for others</label>'+
    '<label class="capacity">Storage limit (KiB)<input id="mail-limit" type="number" name="limit" min="0" max="10240" step="1" required value="'+limit+'"></label>'+
    '<p class="minor">'+count+' sealed '+(count===1?'message':'messages')+' · '+used.toLocaleString()+' bytes in use · 10 MiB maximum</p></fieldset>'+
    '<p class="minor">Mailboxes hold copies for up to seven days. Hosts can see who’s exchanging messages. Keep your terminal link private.</p>'+
    '<div role="alert"></div><button class="action" type="submit" id="mail-save">Save settings</button></form>');
  bindSettings('mail-form',async fields=>{
    await remote('mailbox',{enabled:fields.has('enabled'),limit:Number(fields.get('limit')),approved:fields.getAll('approved'),copies:Number(fields.get('copies'))});
    $('modal').close();
    await refresh();toast('Mailbox settings saved.');
  });
};
$('history').onclick=()=>show('Sync log · '+getName(state.me),'<p class="minor">Recent public exchanges on this device, newest first. Open the IDs to match requests with deliveries.</p>'+renderLog(true));
$('about').onclick=about;
$('close').innerHTML=icon('close',19);$('close').onclick=()=>$('modal').close();
$('modal').onclick=e=>{if(e.target===$('modal')){const r=e.target.getBoundingClientRect();if(e.clientX<r.x||e.clientX>r.right||e.clientY<r.y||e.clientY>r.bottom)e.target.close();}};
$('dm-send').innerHTML=icon('up',18);
$('about').innerHTML=icon('help',18)+'<span>How it works</span>';
$('edition').textContent=DEMO?'Public simulation':'Peer mode · 0.3';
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
  tourResult=response.id;running=false;runLabel();
  $('tour').innerHTML='<span class="step">5 / 5</span><span class="body"><strong>Handoff verified.</strong> Sam got Alice’s original chat reply through Bob while Alice was offline.</span><button class="action" id="proof">Inspect signature</button>';
  $('proof').onclick=()=>{const original=box.view(sam);const before=state;state=original;eventDetails(original.events.find(e=>e.id===tourResult));state=before;};
  paint(true);
}
function restore(){
  for(const m of state.members)for(const r of state.rooms)drafts.delete(m.id+':'+r.id);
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
    readAccess();
    window.addEventListener('hashchange',()=>{
      if(!location.hash.startsWith('#key='))return;
      lockPrivate();readAccess();
      refresh(true).catch(e=>warn(e.message));
    });
    await refresh(true);
    setInterval(async()=>{
      if(polling||busy)return;polling=true;
      try{await refresh();}catch(err){warn('Cannot reach your local peer. '+err.message);}
      finally{polling=false;}
    },850);
  }
}
boot().catch(e=>{$('loading').textContent='Could not open this peer. '+e.message+' '+(DEMO?'Open the downloaded file in a current browser with Web Crypto and Ed25519 support.':'Start your local node and open the address it prints.');});
