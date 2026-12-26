const $=id=>document.getElementById(id);
const esc=value=>String(value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const shapes={
  ballot:'<path d="m9 6 2 2 4-4M6 2h12v10H6ZM6 9H4l-2 6v6h20v-6l-2-6h-2M2 15h20"/>',
  feed:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M8 9h8M8 14h5"/>',
  save:'<path d="M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4Z"/>',
  lab:'<path d="m6 16 5-9m2 0 5 9m-10 1h8"/><circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="18" r="2.5"/>',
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
const dmDrafts=new Map(),marking=new Set();
let dm=null, access='', feedView=null, governing='';
const accessKey='common-room-private-v2';
const offlineKey='common-room-public-v1';
let peerDown=false,keepOffline=false;
const publicCopyKey=me=>offlineKey+':'+me;
const draftKey=()=>publicCopyKey(state.me)+':drafts';
const cacheFailure='Browser storage unavailable or full. New changes may only be in this tab.';
const canDraft=()=>!readOnly()||(peerDown&&keepOffline);

// Keep a separate, opt-in browser copy. Explicit field lists prevent a future
// change in the authenticated API response from silently persisting private data.
function visiblePosts(events,memory){
  if(!memory?.muted?.length)return events;
  const skip=new Set(memory.muted.map(({room,author})=>room+'/'+author));
  return events.filter(e=>!skip.has(e.room+'/'+e.author));
}
function publicCopy({me,members,rooms,events,memory}){
  return {me,
    members:members.map(({id,name})=>({id,name})),
    rooms:rooms.map(({id,name,format,creator})=>({id,name,format,creator})),
    events:visiblePosts(events,memory).slice(-200).map(({id,room,author,time,parent,content})=>({id,room,author,time,parent,content}))
  };
}
function rememberPublic(){
  if(!keepOffline||peerDown||DEMO)return;
  try{
    const key=publicCopyKey(state.me),before=localStorage.getItem(key);
    if(before===null){keepOffline=false;return;}
    const after=JSON.stringify(publicCopy(state));
    if(before!==after)localStorage.setItem(key,after);
    localStorage.setItem(offlineKey,state.me);
  }catch{toast(cacheFailure);}
}
// A tab writing in one room must never replace another room's draft.
const roomDraftKey=id=>draftKey()+':'+id;
const validDraft=d=>typeof d?.content==='string'&&d.content.length<=2000&&
  (d.parent===null||(typeof d.parent==='string'&&/^[\w-]{43}$/.test(d.parent)));
function clearDrafts(){
  const base=draftKey();
  for(const key of Object.keys(localStorage)){
    if(key===base||key.startsWith(base+':'))localStorage.removeItem(key);
  }
}
function saveDrafts(all=false){
  if(!keepOffline||DEMO||!canDraft())return;
  try{
    if(localStorage.getItem(publicCopyKey(state.me))===null){keepOffline=false;return;}
    for(const {id} of all?state.rooms:[{id:room}]){
      const d=drafts.get(state.me+':'+id);
      if(d&&(d.content||d.parent))localStorage.setItem(roomDraftKey(id),JSON.stringify({content:d.content,parent:d.parent}));
      else if(!all)localStorage.removeItem(roomDraftKey(id));
    }
  }catch{toast(cacheFailure);}
}
function loadRoomDraft(id){
  const key=state.me+':'+id;
  const d=JSON.parse(localStorage.getItem(roomDraftKey(id))||'null');
  if(d===null)drafts.delete(key);
  else if(validDraft(d))drafts.set(key,{content:d.content,parent:d.parent});
}
function selectCopy(){
  keepOffline=false;
  try{
    // A different peer may later occupy this port. Never offer it another
    // identity’s drafts or silently opt it in to local persistence.
    keepOffline=localStorage.getItem(publicCopyKey(state.me))!==null;
    if(!keepOffline){localStorage.removeItem(offlineKey);return;}
    if(!canDraft())return;
    // Move v0.6 draft arrays once. An interrupted migration must not replace
    // a newer per-room draft or delete the old array before all writes finish.
    const previous=localStorage.getItem(draftKey());
    if(previous!==null){
      for(const row of JSON.parse(previous)){
        if(!validDraft(row)||!state.rooms.some(r=>r.id===row.id))continue;
        const key=roomDraftKey(row.id);
        if(localStorage.getItem(key)===null){
          localStorage.setItem(key,JSON.stringify({content:row.content,parent:row.parent}));
        }
      }
      localStorage.removeItem(draftKey());
    }
    for(const {id} of state.rooms)loadRoomDraft(id);
  }catch{toast(cacheFailure);}
}
function readCopy(owner){
  try{
    const me=owner||localStorage.getItem(offlineKey);
    if(!me)return;
    const copy=publicCopy(JSON.parse(localStorage.getItem(publicCopyKey(me))));
    const valid=id=>typeof id==='string'&&/^[\w-]{43}$/.test(id);
    if(copy.me!==me||!copy.members.some(m=>m.id===me)||!copy.rooms.length||
       copy.members.some(m=>!valid(m.id)||typeof m.name!=='string')||
       copy.rooms.some(r=>!['chat','board'].includes(r.format)||typeof r.name!=='string'||
          !(valid(r.id)||['runs','gear'].includes(r.id)))||
       copy.events.some(e=>!valid(e.id)||!valid(e.author)||typeof e.content!=='string'||
          !(e.parent===null||valid(e.parent))||!Number.isSafeInteger(e.time)))return;
    return copy;
  }catch{return;}
}
function hideConversation(message){
  if($('modal').open)$('modal').close();
  for(const id of ['modtitle','modbody','rooms','members','graph','netcaption','private-label','activity','feed','community-notice','community-meta','roomname','replying','as','dm-as','mailbox','toast','offline','space-format'])$(id).replaceChildren();
  $('roomname').title=$('space-format').title='';
  $('message').value=$('dm-message').value=$('dm-message').placeholder='';
  $('app').hidden=$('mailbox').hidden=$('toast').hidden=true;
  $('loading').hidden=false;
  $('loading').textContent=message;
}
function peerUnavailable(error){
  if(peerDown)return;
  peerDown=true;
  lastSnapshot='';
  if(access&&(dm||linkedScreen&&!keepOffline)){
    // A failed connection must never change a private reply into a group post.
    const owner=state?.me;
    hideConversation(linkedScreen?'Reconnecting to your computer…':'Private conversation paused. Reopen The Forum on this computer to reconnect.');
    document.title='The Forum · Reconnecting';
    state=undefined;
    if(!linkedScreen&&keepOffline&&owner){
      const saved=document.createElement('button');
      saved.textContent='Read saved group rooms';
      saved.className='soft';
      saved.onclick=()=>{
        const copy=readCopy(owner);
        if(!peerDown||state||copy?.me!==owner)return;
        saved.remove();
        showOffline(copy);
      };
      $('loading').append(' ',saved);
    }
    return;
  }
  // If another screen updated the shared copy first, honour its filters.
  showOffline(state&&!keepOffline?publicCopy(state):readCopy(state?.me));
  if(error.name!=='TypeError')warn(error.message);
}
function showOffline(copy){
  dm=feedView=null;governing='';
  if($('modal').open)$('modal').close();
  $('modbody').replaceChildren();
  $('toast').hidden=true;
  if(!copy){
    hideConversation('Waiting for your local peer. No offline copy is available in this browser.');
    state=undefined;keepOffline=false;
    document.title='The Forum · Offline';
    return;
  }
  state={...copy,online:false,connected:[],neighbours:[],via:{},log:[]};
  selectCopy();
  if(!state.rooms.some(r=>r.id===room))room=state.rooms[0].id;
  paint(true);
}
const readOnly=()=>!DEMO&&!state?.private;
const linkedScreen=!DEMO&&location.protocol==='https:';
const edition=$('edition').textContent.slice(1);
const unlockHint=linkedScreen?'Scan a new device code from Settings → Linked devices on your computer.':'Read-only. Open your full link from the terminal to post or use private messages.';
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
  ++newestRequest;
  dm=feedView=null;governing='';dmDrafts.clear();marking.clear();drafts.clear();
  // Never repaint a private snapshot without its visibility filters, even
  // for a single frame while a new session or locked response is pending.
  state=undefined;keepOffline=peerDown=false;lastSnapshot='';
  hideConversation(linkedScreen?unlockHint:'This peer is locked. Choose Unlock and paste the private link printed by your peer.');
  document.title='The Forum · Locked';
  $('unlock-peer').hidden=linkedScreen;
}
// The same members appear in the sidebar, slates and vote records.
let indexedMembers,memberPositions;
function memberPosition(id){
  if(indexedMembers!==state.members){
    indexedMembers=state.members;
    memberPositions=new Map(indexedMembers.map((m,i)=>[m.id,i]));
  }
  return memberPositions.get(id)??-1;
}
const getName=id=>state.members[memberPosition(id)]?.name??'Unknown';
const label=id=>esc(getName(id));
const tint=id=>'t'+memberPosition(id)%5;
const avatar=id=>'<span aria-hidden="true" class="avatar '+tint(id)+'">'+esc([...getName(id)][0]?.toUpperCase())+'</span>';
const time=(v,seconds=false)=>new Date(v).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',...(seconds?{second:'2-digit'}:{}),hour12:false});
const keyFor=()=>state.me+':'+room;
const space=()=>state.rooms.find(r=>r.id===room);
const format=()=>space().format;
const spaceLabel=r=>(r.format==='board'?'':'#')+r.name;
const currentPosts=()=>visiblePosts(state.events.filter(e=>e.room===room),state.memory);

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
  if(peerDown)return show('Cached public post','<p>'+label(e.author)+'</p><div class="eventtext">'+esc(e.content)+'</div><p class="minor">Reconnect to your local peer to check the signature.</p>');
  const via=state.via[e.id];
  const route=via==='file'?'Recovered from a signed file':via==null?'Created on this device':via===e.author?'Delivered directly by '+label(via):'Delivered by '+label(via)+' on behalf of '+label(e.author);
  show('Signed message','<p class="verified">'+icon('check')+' Signature verified · '+label(e.author)+'</p><div class="eventtext">'+esc(e.content)+'</div><p>'+route+'</p><p class="minor">The signature matches the author’s public key. It cannot establish who was operating that key.</p><details><summary>Original signed event</summary><pre>'+esc(JSON.stringify(e,null,2))+'</pre></details>');
  $('modbody').querySelector('.eventtext').dataset.inspected=e.id;
  if(!activeTour&&state.memory&&e.author!==state.me){
    const trusted=state.memory.trusted.some(t=>t.author===e.author&&t.room===e.room);
    const button=document.createElement('button');
    button.className='soft';
    button.dataset.memory=trusted?'untrust':'trust';
    button.dataset.id=e.id;
    button.textContent=(trusted?'Revoke trust in ':'Trust ')+getName(e.author)+' in this space';
    button.onclick=()=>{$('modal').close();memoryAction(button.dataset);};
    $('modbody').append(button);
    const mute=document.createElement('button');
    mute.className='soft';
    mute.dataset.memory='mute';
    mute.dataset.id=e.id;mute.dataset.author=e.author;
    mute.textContent='Mute '+getName(e.author)+' in this space';
    mute.onclick=()=>{$('modal').close();memoryAction(mute.dataset);};
    $('modbody').append(mute);
  }
}
// An installed shortcut starts on the bare URL, possibly outside the tab
// that launched the local peer. Never send a pasted link to another origin.
$('unlock-peer').onclick=()=>{
  if(DEMO||linkedScreen||peerDown||!readOnly())return;
  show('Unlock this peer','<p>Paste the full link printed by your local peer for this address. It stays in this session.</p><div class="settings"><label for="terminal-link">Private terminal link</label><input id="terminal-link" type="password" autocomplete="off" spellcheck="false" style="display:block;width:100%;padding:10px;margin:10px 0"><button class="action" id="unlock-now">Unlock</button></div>');
  const field=$('terminal-link');
  field.focus();
  $('unlock-now').onclick=async()=>{
    let url;
    try{url=new URL(field.value.trim());}catch{}
    field.value='';
    if(!url||url.origin!==location.origin||url.username||url.password||url.pathname!=='/'||url.search||!/^#key=[\w-]{43}$/.test(url.hash)){
      field.placeholder='Use the full link for this peer.';
      return;
    }
    $('modal').close();
    ++newestRequest;
    access=url.hash.slice(5);
    try{sessionStorage.setItem(accessKey,access);}catch{}
    await refresh(true);
    if(!state?.private)toast('Use the latest terminal link for this peer.');
  };
  field.onkeydown=e=>{if(e.key==='Enter')$('unlock-now').click();};
  $('modal').addEventListener('close',()=>{field.value='';},{once:true});
};
function about(){
  const install='<h3>Install The Forum</h3><p>Open this page from a secure web address or localhost. Use Install app in your browser menu or Add to Home Screen in the share menu. Wait for the first visit to finish loading before going offline.</p>';
  if(!state)return show('The Forum · '+edition,install);
  const controls=DEMO?'':'<div class="settings local-copy"><label class="check-line"><input type="checkbox" id="keep-offline" '+(keepOffline?'checked':readOnly()?'disabled':'')+'>Keep public rooms offline</label>'+
    '<p class="minor">Store up to 200 recent public posts across rooms, member names, public IDs and unsent public drafts in this browser. Anyone with access to this browser profile can read them. Turning this off removes this peer’s browser copies. Private messages and feed choices stay with your peer.</p>'+
    '<p class="minor">When your peer is unavailable, you can draft here. Reconnect and send manually once the peer returns.</p></div>';
  show('The Forum · '+edition,controls+install+
    (DEMO?'<p>This browser simulates three peers in public channels. Select a name to switch devices, or use a switch to disconnect one. No messages leave this page. Private messages require the live application.</p><p>Run handoff uses a temporary conversation. Returning restores your original demo.</p>':'<p>This browser controls one peer. In larger groups a few neighbours relay signed room posts. Private messages can open a temporary direct link. Use the switch beside your name to disconnect. You can write while offline and exchange messages on reconnect.</p><h3>Private messages</h3><p>Choose a peer’s name to open a private conversation. Only link screens you control. They can also access your messages.</p><p>Your peer encrypts messages for the recipient. If the recipient is offline, their approved peers can hold copies for up to seven days. The recipient chooses the target number of copies. Mailbox hosts can see routing information. Delivered means the recipient’s device confirmed delivery.</p>')+
    '<h3>My feed</h3><p>This device ranks public threads across spaces. Opening a thread from My feed tells the device you want to return. Scrolling past it has no effect. Trust gives someone’s posts more weight in one space. You can revoke it under Trust.</p><p>Your own posts and their context stay here. Other posts have a seven-day starting window. Opening a thread extends the window, and spaced visits can extend it again. Save keeps a thread until you unsave it. Hiding changes your feed only. Expired threads can be requested again if a peer still has a copy.</p>'+
    '<h3>Governance</h3><p>Create a community and choose its first voting rules. Each proposal names the decision and the voters who can make it. Votes are signed and visible to this group. A trusted author gets the same vote as anyone else. <a href="./Governance-Lab.html" target="_blank" rel="noopener noreferrer">Explore voting thresholds</a>.</p>'+
    '<h3>Protocol</h3><p>HAVE announces message IDs. WANT requests missing ones. EVENT carries the original signed message. Each recipient checks its room roster, the event ID and the author’s signature.</p>'+
    '<h3>Spaces</h3><p>The creator chooses chat or a message board when creating a space. Everyone uses that format. Press Enter in a chat to send. On a board, Enter adds a line and Ctrl or ⌘ + Enter publishes. Public drafts stay in this tab.'+(DEMO?'':' You can keep them in this browser with offline copies.')+'</p>'+
    '<h3>Private beta limits</h3><p>For test messages only. All members can read signed channel posts. Membership is fixed. '+(DEMO?'All three demo identities, histories and feed choices share this browser’s local storage. Advancing the demo clock affects all three devices. Use one tab at a time.':'Peer links use TLS. Only private messages are encrypted end to end. Use a private network and protect your device.')+'</p><details><summary>Public keys</summary>'+state.members.map(m=>'<p>'+esc(m.name)+'<br><span class="mono">'+esc(m.id)+'</span></p>').join('')+'</details>');
  if(!DEMO)$('keep-offline').onchange=e=>{
    const input=e.target;
    try{
      if(input.checked){
        if(readOnly())throw Error(unlockHint);
        localStorage.setItem(publicCopyKey(state.me),JSON.stringify(publicCopy(state)));
        localStorage.setItem(offlineKey,state.me);
        keepOffline=true;
        saveDrafts(true);
      }else{
        clearDrafts();
        localStorage.removeItem(publicCopyKey(state.me));
        localStorage.removeItem(offlineKey);
        keepOffline=false;
      }
      $('modal').close();
      paint();
      toast(keepOffline?'Public rooms and drafts saved in this browser.':'Browser copies removed. This tab can still show recent posts.');
    }catch(err){input.checked=keepOffline;input.closest('.settings').querySelector('p').textContent=readOnly()?unlockHint:cacheFailure;}
  };
}
function renderMembers(){
  const totals=new Map(),received=new Map();
  for(const e of visiblePosts(state.events,state.memory))totals.set(e.room,(totals.get(e.room)||0)+1);
  for(const m of state.private?.messages||[])received.set(m.from,(received.get(m.from)||0)+1);
  $('my-feed').hidden=!state.memory;
  const governingNow=feedView==='governance';
  $('my-feed').classList.toggle('current',!!feedView&&!governingNow);
  $('my-feed').setAttribute('aria-pressed',!!feedView&&!governingNow);
  $('governance').hidden=!state.governance||activeTour||readOnly();
  $('governance').classList.toggle('current',governingNow);
  $('governance').setAttribute('aria-pressed',governingNow);
  const count=(state.governance||[]).reduce((sum,c)=>sum+c.proposals.filter(p=>p.status==='open').length,0);
  $('ballot-count').textContent=count||'';
  $('governance').title=count?count+' open '+(count===1?'proposal':'proposals'):'Governance';
  const spaceScroll=$('rooms').scrollLeft,memberScroll=$('members').scrollLeft;
  $('rooms').innerHTML=state.rooms.map(r=>{
    const selected=!dm&&!feedView&&r.id===room;
    const title=(r.format==='board'?'Message board':'Chat')+(r.creator?' · Created by '+label(r.creator):'');
    return '<button class="room '+(selected?'current':'')+'" data-room="'+esc(r.id)+'" aria-pressed="'+selected+'" title="'+title+'">'+icon(r.format==='board'?'forum':'tag')+'<b>'+esc(r.name)+'</b><span>'+(totals.get(r.id)||0)+'</span></button>';
  }).join('');
  const personal=state.private;
  $('create-space').hidden=!personal;
  $('unlock-peer').hidden=DEMO||linkedScreen||peerDown||!!personal;
  $('mailbox').hidden=!personal;
  $('mail-hint').hidden=DEMO||!!personal||peerDown;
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
      const unseen=count-(personal.seen?.[id]??0);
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
  $('localnote').innerHTML='<div>'+icon('disk',15)+(activeTour?'Temporary demo':inMemory?'In memory only':DEMO?'Saved in this browser':keepOffline?'Public rooms saved offline':peerDown?'In this tab only':'Saved on this device')+'</div>'+(DEMO?'Public channels · Switch peers to see their copies.':'Use a trusted network.');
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
// The local peer ranks the threads. Drawing or scrolling the list is read-only.
const memoryText={
  feed:['Opening a thread keeps it longer on this device. Trust applies to one space.', 'New public threads will appear here.'],
  saved:['You keep these threads on this device until you unsave them.', 'Save a thread to keep a local copy.'],
  hidden:['Hidden threads stay out of your feed. You can still open available copies in their spaces.', 'No hidden threads.'],
  expired:['Request a signed copy from the group. The author is often the best source. Recovery can fail if they are offline.', 'No expired threads.'],
  muted:['Muted posts disappear from this space and your feed. Other members and votes are unaffected. Existing saves remain on this device.', 'You haven’t muted anyone. Select a post’s verification icon to mute its author in that space.'],
  trusted:['Your feed gives these authors more weight in the spaces shown. Only you see this list.', 'You haven’t trusted an author in any space.']
};
function renderMemory(jump){
  const list=$('feed'), offset=list.scrollTop;
  const names=new Map(state.rooms.map(r=>[r.id,spaceLabel(r)]));
  let [hint,empty]=memoryText[feedView];
  if(DEMO&&feedView==='trusted')hint='These choices affect only '+getName(state.me)+'’s feed in this simulation.';
  if(DEMO&&feedView==='feed')hint='Save a thread, advance all three devices by a week, then check Expired to request missing copies.';
  $('roomname').innerHTML=icon('feed',20)+'<span>My feed</span>';
  $('space-format').textContent=DEMO?'Day '+(state.elapsedDays+1):'On this device';
  $('space-format').title='Only public space posts are ranked';
  for(const tab of $('feed-nav').children)tab.setAttribute('aria-pressed',tab.dataset.view===feedView);
  const rows=state.memory[feedView].map(card=>{
    const {id,author,room:roomId,available,saved,hidden,trusted}=card;
    const where=esc(names.get(roomId)||'Space');
    const byline='<div class="memory-byline">'+avatar(author)+'<b class="name">'+label(author)+'</b><span>'+where+'</span></div>';
    if(feedView==='muted'){
      return '<article class="trust-row">'+byline+'<button class="soft" data-memory="unmute" data-room-id="'+esc(roomId)+'" data-author="'+esc(author)+'">Unmute</button></article>';
    }
    if(feedView==='trusted'){
      return '<article class="trust-row">'+byline+'<button class="soft" data-memory="untrust" data-room-id="'+esc(roomId)+'" data-author="'+esc(author)+'">Revoke trust</button></article>';
    }
    function action(name,caption,symbol=''){
      return '<button class="soft" data-memory="'+name+'" data-id="'+esc(id)+'">'+(symbol?icon(symbol,14):'')+caption+'</button>';
    }
    const date=new Date(card.last||card.time);
    const age=date.toLocaleDateString([], {month:'short',day:'numeric'});
    const info='<span>'+age+' · '+card.replies+' '+(card.replies===1?'reply':'replies')+'</span>';
    return '<article class="memory-card" data-id="'+esc(id)+'">'+
      '<div class="memory-head">'+byline+info+'</div>'+
      (available?'<p class="preview" dir="auto">'+esc(card.content)+'</p>':
        '<div class="minor">Text unavailable · '+esc(id.slice(0,10))+'…</div>')+
      '<div class="memory-meta"><span>'+esc(card.reason)+'</span><span>'+icon('disk',13)+esc(card.retention)+'</span></div>'+
      '<div class="memory-actions">'+
        (available?action('open','Open thread'):hidden?'<span class="minor">Restore to request a copy.</span>':action('recall','Request copy'))+
        (saved?action('unsave','Unsave','save'):available?action('save','Save','save'):'')+
        (hidden?action('restore','Restore'):action('hide','Hide'))+
        (author===state.me?'':trusted?action('untrust','Revoke trust'):action('trust','Trust here'))+
      '</div></article>';
  });
  list.innerHTML='<p class="memory-hint minor">'+esc(hint)+'</p>'+(rows.join('')||'<div class="empty">'+icon('feed',27)+esc(empty)+'</div>');
  list.scrollTop=jump?0:offset;
}
function focusPost(id){
  const el=$('msg-'+id);
  if(!el)return;
  el.scrollIntoView({block:'nearest'});
  el.classList.add('focuspost');
  setTimeout(()=>el.classList.remove('focuspost'),1100);
}
function memoryAction({memory:action,id,author,roomId}){
  if(!state.memory||readOnly())return;
  if(action==='recall'&&!state.online)return toast('Reconnect before requesting a copy.');
  act(async()=>{
    const key=access;
    const choice=id?{action,id}:{action,room:roomId,author};
    const result=DEMO?await box.remember(state.me,choice):await remote('memory',choice);
    await refresh();
    if(!state?.memory||key!==access)return;
    if(action==='open'){
      const post=state.events.find(e=>e.id===id);
      if(!post)return toast('This copy is unavailable. Check Expired to request it again.');
      dm=feedView=null;
      room=post.room;
      unfolded.set(state.me+id,true);
      paint(true);
      focusPost(id);
    }else{
      const notes={save:'Saved on this device.',unsave:'Removed from Saved.',hide:'Hidden from your feed.',
        restore:'Removed from Hidden.',trust:'Trusted in this space only.',untrust:'Trust revoked in this space.',
        mute:'Muted here. Undo in My feed → Muted.',unmute:'Posts visible again in this space.',
        recall:result?.lookups?'Looking for a signed copy through nearby peers.':result?.neighbours?'Asked connected peers for a copy.':'No connected neighbours. Try again when a peer returns.'};
      if(DEMO&&action==='recall')notes.recall=state.events.some(e=>e.id===id)?
        'Copy restored from a peer.':'No online peer had this post. Reconnect another device and try again.';
      toast(notes[action]);
    }
  });
}
function openFeed(view){
  if(!state.memory||busy||running)return;
  dm=null;
  feedView=view;
  paint(true);
}
$('my-feed').onclick=()=>openFeed('feed');
$('demo-week').onclick=()=>{
  if(!DEMO||activeTour||!feedView)return;
  act(async()=>{
    box.advanceWeek();
    await refresh(true);
    const count=state.memory.expired.length;
    toast('One week later · '+count+' expired thread'+(count===1?'':'s')+' on this device.');
  });
};
$('feed-nav').onclick=e=>{
  const tab=e.target.closest('[data-view]');
  if(tab)openFeed(tab.dataset.view);
};
function renderFeed(jump){
  const posts=currentPosts(), map=new Map(posts.map(e=>[e.id,e])),isChat=format()==='chat',feed=$('feed');
  const anchor=feed.scrollTop,atEnd=feed.scrollHeight-anchor-feed.clientHeight<75;
  $('roomname').innerHTML=icon(isChat?'tag':'forum',20)+'<span>'+esc(space().name)+'</span>';
  $('space-format').textContent=isChat?'Chat':'Message board';
  $('space-format').title=space().creator?'Created by '+getName(space().creator):'Built-in space';
  const saved=new Set(state.memory?.saved.map(c=>c.id));
  function message(e,context){
    const p=map.get(e.parent), via=state.via[e.id];
    const indirect=via&&via!==e.author&&via!=='file';
    const seen=indirect?'Via '+label(via):'';
    const quoted=context&&p?'<button class="context" data-ref="'+p.id+'">'+icon('reply',14)+'<span>'+label(p.author)+' · '+esc(p.content.slice(0,85))+'</span></button>':e.parent&&!p?'<div class="minor">Original post unavailable</div>':'';
    const keep=!running&&state.memory&&!e.parent?'<button class="keep" data-memory="'+(saved.has(e.id)?'unsave':'save')+'" data-id="'+e.id+'" aria-label="'+(saved.has(e.id)?'Unsave':'Save')+' thread" title="'+(saved.has(e.id)?'Unsave':'Save')+' thread">'+icon('save',15)+'</button>':'';
    const reply=!canDraft()?'':'<button class="reply-btn" aria-label="Reply to '+label(e.author)+'" data-reply="'+e.id+'">'+icon('reply',15)+'<span>Reply</span></button>';
    return '<article class="post" id="msg-'+e.id+'">'+avatar(e.author)+'<div class="post-body"><div class="post-top"><span class="name">'+label(e.author)+'</span>'+(peerDown?'':'<button class="verified" data-details="'+e.id+'" title="Inspect signature'+(indirect?' · '+seen:'')+'" aria-label="Inspect signed message from '+label(e.author)+'">'+icon('check',15)+(seen?'<span>'+seen+'</span>':'')+'</button>')+'<time title="'+esc(new Date(e.time).toLocaleString())+'">'+time(e.time)+'</time>'+reply+keep+'</div>'+quoted+'<p dir="auto">'+esc(e.content)+'</p></div></article>';
  }
  if(!posts.length)feed.innerHTML='<div class="empty">'+icon(isChat?'chat':'forum',29)+(peerDown?'<h2>No cached posts here</h2>Reconnect to read more.':readOnly()?'<h2>No posts yet</h2>'+unlockHint:isChat?'<h2>Start the conversation</h2>Write the first message in '+esc(spaceLabel(space()))+'.':'<h2>Start the first topic</h2>Each new discussion gets its own thread. New replies bring a topic to the top.')+'</div>';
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
      for(let i=0;i<posts.length&&map.has(t.parent);i++)t=map.get(t.parent);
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
let replyUnavailable=false;
function resize(){
  const m=$(dm?'dm-message':'message');m.style.height='auto';m.style.height=Math.min(135,m.scrollHeight)+'px';
  $(dm?'dm-send':'send').disabled=m.disabled||peerDown||!m.value.trim()||busy||running||(!dm&&replyUnavailable);
}
function compose(){
  const data=draft(),p=data.parent&&currentPosts().find(e=>e.id===data.parent);
  // If another screen mutes the author or a post expires, keep the draft
  // attached. Only the writer can turn a reply into a new group topic.
  replyUnavailable=!!data.parent&&!p;
  const board=format()==='board';
  const m=$('message');m.disabled=running||!canDraft();if(m.value!==data.content)m.value=data.content;
  m.placeholder=replyUnavailable?'Reply unavailable':p?'Reply to '+getName(p.author)+'…':board?'New topic…':'Message #'+space().name+'…';
  const action=board?(data.parent?'Post reply':'Post topic'):'Send message';
  $('send').innerHTML=board?action:icon('up',18);
  $('send').title=action;$('send').setAttribute('aria-label',action);
  $('replying').hidden=!data.parent;
  m.setAttribute('aria-describedby',data.parent?'replying as':'as');
  $('replying').innerHTML=data.parent?icon('reply',15)+'<span>'+(p?'Reply to '+label(p.author)+' · '+esc(p.content.slice(0,90)):'Reply unavailable')+'</span>'+
    (p?'<button class="square" type="button" id="cancel" aria-label="Cancel reply">'+icon('close',16)+'</button>':
      '<button class="soft" type="button" id="cancel">Cancel reply</button>'):'';
  $('as').innerHTML=peerDown?'Public draft · Send manually when reconnected':icon('check',14)+' Signing as '+label(state.me)+' · Public'+(board?' · Ctrl/⌘ + Enter to publish':'')+(DEMO?'':' · Group members can read');
  resize();
}
function delivery(m){
  if(m.status==='received')return m.via&&m.via!==m.from?'Via '+getName(m.via):'Received directly';
  if(m.status==='delivered')return 'Delivered';
  if(m.status==='stored')return 'Stored in '+m.copies+' encrypted mailbox'+(m.copies===1?'':'es');
  if(m.status==='expired')return 'Expired · Delivery unconfirmed';
  return 'Queued · Retries automatically';
}
function markDisplayed(){
  if(!dm||!state?.private||document.visibilityState!=='visible')return;
  const incoming=state.private.messages.filter(m=>m.from===dm);
  if(incoming.length<=(state.private.seen?.[dm]??0))return;
  const through=incoming.at(-1).id;
  if(marking.has(through))return;
  marking.add(through);
  remote('seen',{sender:dm,through}).catch(()=>toast('Could not save the unread count.'))
    .finally(()=>marking.delete(through));
}
document.addEventListener('visibilitychange',markDisplayed);
function renderPrivate(jump){
  const feed=$('feed'),m=$('dm-message'),name=getName(dm);
  const anchor=feed.scrollTop,atEnd=feed.scrollHeight-anchor-feed.clientHeight<75;
  const canSend=state.private&&state.members.find(peer=>peer.id===dm)?.box;
  const paused=state.private?.paused?.includes(dm);
  $('private-label').textContent=paused?'Resume mail':'Pause mail';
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
  markDisplayed();
  m.disabled=!canSend;
  const value=dmDrafts.get(dm)||'';
  if(m.value!==value)m.value=value;
  m.placeholder=canSend?'Private message to '+name+'…':'Private messaging unavailable';
  $('dm-as').textContent=paused?'Incoming mail paused · You can still send':canSend?'End-to-end encrypted · Only you and '+name:
    state.private?'Waiting for '+name+'’s encryption key. Check that both peers have exchanged updated cards.':unlockHint;
  resize();
}
function paint(jump=false){
  if(!space())room=state.rooms[0].id;
  // A dialog may outlive the visible post or a pause setting changed
  // from another screen. Discard stale details and confirmation buttons.
  const inspected=$('modbody').querySelector('[data-inspected]')?.dataset.inspected;
  const pause=$('pause-form');
  if((inspected&&!currentPosts().some(e=>e.id===inspected))||
     (pause&&(dm!==pause.dataset.sender||String(state.private?.paused.includes(dm))!==pause.dataset.paused))){
    if($('modal').open)$('modal').close();
    $('modbody').replaceChildren();
    $('modtitle').textContent='';
  }
  const governingNow=feedView==='governance';
  $('community-meta').textContent=state.members.length+' members · '+state.rooms.length+' spaces';
  $('loading').hidden=true;$('app').hidden=false;
  $('offline').hidden=state.online;
  $('offline').textContent=peerDown?'Local peer unavailable. '+(keepOffline?'Offline copy · Drafts stay in this browser.':'Read-only · Waiting for reconnection.'):state.offlineReason||(state.linked||state.linking?'Group disconnected. Linked screens can still connect.':'You’re offline. New messages stay here until you reconnect.');
  $('private-label').hidden=$('dm-composer').hidden=!dm;
  $('space-format').hidden=!!dm||governingNow;
  $('create-community').hidden=!governingNow;
  const c=!dm&&!feedView&&communityById(room);
  $('community-notice').hidden=!c;
  $('community-notice').innerHTML=c?icon('ballot',16)+'<span>'+esc((c.proposals.some(p=>p.provisional)?'Provisional · ':'')+(c.notice||modelNames[c.model]))+'</span><strong>Governance</strong>':'';
  $('composer').hidden=!!dm||!!feedView||!canDraft();
  if(dm||feedView){
    $('replying').replaceChildren();
    $('message').value=$('message').placeholder='';
    $('message').disabled=$('send').disabled=true;
  }
  $('feed-nav').hidden=!feedView||governingNow;
  $('demo-week').hidden=!DEMO||activeTour||!feedView||governingNow;
  if(!dm){
    $('dm-message').disabled=$('dm-send').disabled=true;
    $('dm-message').value='';
    $('dm-message').placeholder='';
    $('dm-as').textContent='';
  }
  $('roomname').title=dm?getName(dm):governingNow?'Governance':feedView?'My feed':space().name;
  $('feed').setAttribute('aria-label',dm?'Private messages':governingNow?'Governance':feedView?'My feed':'Messages');
  renderMembers();renderGraph();
  if(dm)renderPrivate(jump);
  else if(governingNow)renderGovernance(jump);
  else if(feedView)renderMemory(jump);
  else{renderFeed(jump);compose();}
  $('activity').innerHTML=renderLog();
  document.title=getName(state.me)+' · '+(dm?'Private':governingNow?'Governance':feedView?'My feed':spaceLabel(space()))+' · The Forum';
}
async function remote(path,data){
  const headers={};
  const key=access;
  if(key)headers.Authorization='Bearer '+key;
  if(data)headers['Content-Type']='application/json';
  const r=await fetch('/api/'+path,{headers,cache:'no-store',redirect:'error',...(data?{method:'POST',body:JSON.stringify(data)}:{signal:AbortSignal.timeout?.(5000)})});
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
  let view;
  try{view=await remote('state');}
  catch(error){if(request===newestRequest)peerUnavailable(error);return;}
  if(request<newestRequest)return;
  if(view.locked){
    if(access)lockPrivate();
    if(state||peerDown||lastSnapshot!=='locked'){
      hideConversation(linkedScreen?unlockHint:'This peer is locked. Choose Unlock and paste the private link printed by your peer.');
      $('unlock-peer').hidden=linkedScreen;
      document.title='The Forum · Locked';
      state=undefined;peerDown=keepOffline=false;lastSnapshot='locked';warn();
    }
    return;
  }
  const snapshot=JSON.stringify(view);
  const changed=state?.me!==view.me||peerDown||!!state?.private!==!!view.private;
  peerDown=false;
  if(access&&!view.private)lockPrivate();
  if(state&&state.me!==view.me){dm=feedView=null;governing='';drafts.clear();dmDrafts.clear();marking.clear();}
  if(!view.memory)feedView=null;
  if(!view.rooms.some(r=>r.id===room))room=view.rooms[0].id;
  if(snapshot!==lastSnapshot||jump){
    state=view;lastSnapshot=snapshot;
    if(changed)selectCopy();
    rememberPublic();
    paint(jump);
  }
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
    feedView=null;dm=b.dataset.dm;paint(true);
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
  dm=feedView=null;room=b.dataset.room;paint(true);
};
$('feed').onclick=e=>{
  const b=e.target.closest('button');if(!b||busy)return;
  const d=b.dataset;
  if(d.gov)return governanceClick(d);
  if(d.memory)return memoryAction(d);
  if(d.details)eventDetails(state.events.find(ev=>ev.id===d.details));
  if(running)return;
  if(d.thread){unfolded.set(state.me+d.thread,b.getAttribute('aria-expanded')!=='true');renderFeed(false);}
  if(d.reply){draft().parent=d.reply;saveDrafts();compose();$('message').focus();}
  if(d.ref)focusPost(d.ref);
};
$('replying').onclick=e=>{
  if(!e.target.closest('#cancel')||dm||feedView||!canDraft())return;
  draft().parent=null;saveDrafts();compose();$('message').focus();
};
$('message').oninput=()=>{if(!dm&&!feedView&&canDraft()){draft().content=$('message').value;saveDrafts();resize();}};
$('message').onkeydown=e=>{
  if(dm||feedView)return;
  if(!peerDown&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&(format()==='chat'||e.ctrlKey||e.metaKey)){e.preventDefault();if(!$('send').disabled)$('composer').requestSubmit();}
  if(e.key==='Escape'&&!replyUnavailable){draft().parent=null;saveDrafts();compose();}
};
$('composer').onsubmit=e=>{
  e.preventDefault();if(dm||feedView||readOnly())return;const data=draft(),content=data.content.trim(),parent=data.parent;if(!content)return;
  if(parent&&!currentPosts().some(e=>e.id===parent))return toast('Choose another reply or cancel this reply first.');
  act(async()=>{
    if(DEMO)await box.post(state.me,room,content,parent);
    else await remote('post',{room,content,parent});
    // A storage event can replace the draft while the send is pending.
    if(!state||readOnly())return;
    if(draft()===data&&data.content.trim()===content&&data.parent===parent){data.content='';data.parent=null;saveDrafts();}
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
// Community business lives outside the ranked feed. The peer validates all
// decisions. The UI submits a choice, never a claimed tally or voter identity.
const modelNames={
  representative:'Representative democracy',direct:'Direct democracy',council:'Council',founder:'Founder-led'
};
const modelNotes={
  representative:'An elected representative can post a provisional notice. Members can overrule it or elect a replacement.',
  direct:'Members vote on every decision. There is no standing leader.',
  council:'A majority of councillors can post a provisional notice. Members can overrule it or replace the council.',
  founder:'The first leader handles notices. Members can replace that leader or change the rules.'
};
const proposalNames={notice:'Community notice',model:'Voting model',leadership:'Leadership',admit:'Voter admission'};
const listNames=ids=>ids.map(label).join(', ');
const threshold=n=>Math.floor(n/2)+1;
const communityById=id=>state.governance?.find(c=>c.id===id);
function proposalText(p){
  switch(p.type){
    case 'admit': return 'Give '+label(p.value)+' voting rights';
    case 'leadership': return 'Elect '+listNames(p.value);
    case 'model': return modelNames[p.value]+(p.leaders?.length?' · '+listNames(p.leaders):'');
    case 'notice': return p.value?esc(p.value):'Clear the current notice';
  }
}
function ballotCard(p,eligible){
  const open=p.status==='open';
  const total=p.electorateSize??p.voters?.length;
  const voted=p.mine!=null;
  const spoiled=p.spoiled.includes(state.me);
  const voteButtons=open&&eligible&&!voted&&!spoiled?'<div class="vote-buttons">'+
    ['yes','no'].map(v=>'<button class="soft" data-gov="vote" data-vote="'+v+'" data-id="'+esc(p.id)+'">Vote '+v+'</button>').join('')+'</div>':'';
  return '<article class="ballot" data-status="'+esc(p.status)+'">'+
    '<div class="ballot-head"><b>'+proposalNames[p.type]+'</b> · '+label(p.author)+'<span>'+(p.provisional?'Provisional':esc(p.status))+'</span></div>'+
    '<p dir="auto">'+proposalText(p)+'</p>'+
    '<div class="vote-meter" aria-hidden="true"><i style="width:'+100*p.yes/total+'%"></i><i style="width:'+100*p.no/total+'%"></i></div>'+
    '<div class="ballot-tally"><span>'+p.yes+' yes · '+p.no+' no · '+p.needed+' of '+total+' needed</span>'+voteButtons+'</div>'+
    '<details data-record="'+esc(p.id)+'"><summary>'+(spoiled?'Conflicting votes · ':voted?'You voted '+(p.mine?'yes':'no')+' · ':'')+'Voting record</summary>'+total+' eligible when proposed'+
    (p.approvals?.length?'<p>Yes · '+listNames(p.approvals)+'</p>':'')+
    (p.objections.length?'<p>No · '+listNames(p.objections)+'</p>':'')+
    (p.spoiled.length?'<p>Conflicting votes · '+listNames(p.spoiled)+'</p>':'')+'</details>'+
    (p.status==='contested'?'<p class="minor">Conflicting majorities. A fresh vote is needed.</p>':'')+
    '</article>';
}
function renderGovernance(jump){
  const list=$('feed'),offset=list.scrollTop;
  const communities=state.governance||[];
  const labLink='<a class="gov-lab" href="./Governance-Lab.html" target="_blank" rel="noopener noreferrer">Explore voting thresholds ↗</a>';
  $('roomname').innerHTML=icon('ballot',20)+'<span>Governance</span>';
  if(!communities.length){
    list.innerHTML='<div class="empty gov-start">'+icon('ballot',37)+'<h2>Start a community</h2>'+
      '<p>Choose a chat or board and its first government. Everyone in the group gets a vote. A majority can replace leaders and change the rules.</p>'+
      '<button class="action" data-gov="create">Get started</button>'+labLink+'</div>';
    return;
  }
  const c=communityById(governing)||communities[0];
  governing=c.id;
  const voters=c.voters.length, eligible=c.voters.includes(state.me);
  const pending=c.proposals.filter(p=>p.status==='open');
  const closed=c.proposals.filter(p=>p.status!=='open');
  const applied=c.applicants.includes(state.me);
  const expanded=jump?[]:Array.from(list.querySelectorAll('details[open]'),el=>el.dataset.record);
  const status=c.leaders.includes(state.me)?c.model==='council'?'Councillor':'Leader':eligible?'Voter':'Observer';
  const options=communities.map(item=>{
    const open=item.proposals.filter(p=>p.status==='open').length;
    return '<option value="'+esc(item.id)+'" '+(item.id===c.id?'selected':'')+'>'+esc(item.name)+' · '+label(item.founder)+(open?' · '+open+' open':'')+'</option>';
  }).join('');
  const change=eligible?'<button class="action" id="propose-change" data-gov="propose">Propose change</button>':
    applied?'<span class="minor">Voting request pending</span>':'<button class="action" data-gov="apply">Request voting rights</button>';
  list.innerHTML='<section class="gov-panel">'+
    '<div class="gov-switch"><select id="community-select" aria-label="Community">'+options+'</select>'+
    '<button id="community-room" data-gov="room" class="soft">Open '+(c.format==='chat'?'chat':'board')+'</button></div>'+
    '<div class="gov-summary">'+
    '<div class="gov-title"><h3>'+modelNames[c.model]+'</h3><span>'+status+'</span></div>'+
    (c.leaders.length?'<p>'+(c.model==='council'?'Council':'Leader')+' · '+listNames(c.leaders)+'</p>':'')+
    '<p class="minor">'+threshold(voters)+' of '+voters+' voters can change the rules. '+(voters===2?'Both must agree.':'Offline voters count toward the total.')+'</p>'+
    (c.legacyRestricted?'<p class="minor">Legacy charter · Only '+voters+' of '+state.members.length+' members can vote. This room requires a saved copy of its founding record on each device.</p>':'')+
    '<details data-record="roster"><summary>Voters and rules</summary>'+listNames(c.voters)+'<p>'+modelNotes[c.model]+'</p>'+
    '<p>Each decision uses the voters eligible when it was proposed. Passing one change closes other proposals on the same revision. Decisions may change as other peers reconnect.</p>'+labLink+
    '<p class="mono">Community ID · '+esc(c.id)+'</p></details></div>'+
    (c.notice?'<div class="gov-message"><b>'+(pending.some(p=>p.provisional)?'Provisional notice':'Community notice')+'</b><p dir="auto">'+esc(c.notice)+'</p></div>':'')+
    '<div class="gov-tools"><h3>Open votes · '+pending.length+'</h3>'+change+'</div>'+
    (c.applicants.length?'<p class="minor">Requesting voting rights · '+listNames(c.applicants)+'</p>':'')+
    '<p class="minor">'+(eligible?'Votes are signed and visible to this group. Results can change on reconnection.':'Observers can read and post. Current voters decide who gains voting rights.')+'</p>'+
    (pending.length?pending.map(p=>ballotCard(p,eligible)).join(''):'<div class="gov-none">No open proposals.</div>')+
    (closed.length?'<h3 class="gov-history">Past decisions</h3>'+closed.map(p=>ballotCard(p,eligible)).join(''):'')+'</section>';
  for(const el of list.querySelectorAll('details'))el.open=expanded.includes(el.dataset.record);
  list.scrollTop=jump?0:offset;
}
function enterGovernance(id){
  if(!state.governance||readOnly()||activeTour||busy)return;
  governing=id||governing;
  dm=null;feedView='governance';paint(true);
}
$('governance').onclick=()=>enterGovernance();
$('community-notice').onclick=()=>enterGovernance(room);
$('feed').onchange=e=>{
  if(e.target.id==='community-select')enterGovernance(e.target.value);
};
function modelField(id,exclude){
  return '<label for="'+id+'">Governance model</label><select id="'+id+'" name="model">'+
    Object.entries(modelNames).filter(([key])=>key!==exclude).map(([key,name])=>'<option value="'+key+'">'+name+'</option>').join('')+
    '</select><p class="minor" id="model-note"></p>';
}
function personOptions(ids,selected=[]){
  return ids.map(id=>'<option value="'+esc(id)+'" '+(selected.includes(id)?'selected':'')+'>'+label(id)+'</option>').join('');
}
function personChecks(ids,selected,name){
  const chosen=new Set(selected);
  return '<div class="contacts">'+ids.map(id=>'<label class="check-line"><input type="checkbox" name="'+name+'" value="'+esc(id)+'" '+
    (chosen.has(id)?'checked ':'')+(name==='voters'&&id===state.me?'disabled ':'')+'>'+label(id)+(id===state.me?' (you)':'')+'</label>').join('')+'</div>';
}
function leaderField(model,voters,leaders){
  if(model==='direct')return '';
  const council=model==='council';
  const eligible=new Set(voters);
  const selected=leaders.filter(id=>eligible.has(id));
  return council?'<fieldset><legend>Choose '+(voters.length>1?'at least two councillors':'the first councillor')+'</legend>'+
    personChecks(voters,selected,'leaders')+'</fieldset>':
    '<label for="leader-select">Choose a leader</label><select name="leaders" id="leader-select">'+personOptions(voters,selected.slice(0,1))+'</select>';
}
function governanceForm(title,html,submitId,caption,action,community=null){
  if(!state.governance||readOnly()||activeTour||busy)return;
  const actor=state.me;
  show(title,'<form class="settings" id="governance-form">'+html+
    '<div role="alert"></div><button class="action" id="'+submitId+'" type="submit">'+caption+'</button></form>');
  bindSettings('governance-form',async fields=>{
    if(!state.governance||actor!==state.me)throw Error('Open this action again on the current peer.');
    if(community&&communityById(community.id)?.revision!==community.revision)
      throw Error('The community changed. Close this window to review it before deciding.');
    const body=action(fields);
    const result=DEMO?await box.govern(actor,body):await remote('governance',body);
    $('modal').close();
    if(actor!==state.me||!state.governance)return;
    if(body.action==='create')governing=result.id;
    await refresh(true);
  });
}
function createCommunity(){
  const everyone=state.members.map(m=>m.id);
  governanceForm('Create community',
    '<label for="community-name-input">Community name</label><input id="community-name-input" type="text" name="name" required placeholder="e.g. River trail club" autocomplete="off">'+
    '<label for="community-format">Home space</label><select id="community-format" name="format"><option value="board">Message board</option><option value="chat">Chat</option></select>'+
    modelField('community-model')+
    '<details><summary>All '+everyone.length+' members can vote</summary><p>'+listNames(everyone)+'</p></details>'+
    '<p id="voter-summary" class="minor" role="status"></p>'+
    '<div id="initial-leaders"></div>',
    'community-submit','Create community',fields=>{
      const name=fields.get('name').trim().normalize('NFC');
      if(!name||[...name].length>40)throw Error('Use 1 to 40 characters for the name.');
      const model=fields.get('model');
      const body={action:'create',name,model,format:fields.get('format'),voters:everyone};
      if(['council','representative'].includes(model))body.leaders=fields.getAll('leaders');
      return body;
    });
  const update=()=>{
    const model=$('community-model').value;
    $('model-note').textContent=modelNotes[model];
    const fields=new FormData($('governance-form'));
    const voters=everyone;
    const leaders=fields.getAll('leaders');
    $('voter-summary').textContent=threshold(voters.length)+' of '+voters.length+' votes can change leadership. Everyone keeps their vote, even when offline.';
    $('initial-leaders').innerHTML=['council','representative'].includes(model)?
      leaderField(model,voters,leaders.length?leaders:voters.slice(0,2)):'';
  };
  $('governance-form').onchange=e=>{if(e.target.name==='model')update();};
  update();
  $('community-name-input').focus();
}
$('create-community').onclick=createCommunity;
function proposeChange(c){
  const types=Object.keys(proposalNames).filter(key=>(key!=='leadership'||c.model!=='direct')&&(key!=='admit'||c.applicants.length));
  governanceForm('Propose a change','<label for="proposal-type">Decision</label><select id="proposal-type" name="type">'+
    types.map(t=>'<option value="'+t+'">'+proposalNames[t]+'</option>').join('')+'</select><div id="proposal-fields"></div>'+
    '<p class="minor">You cannot edit your signed yes vote. '+threshold(c.voters.length)+' of '+c.voters.length+' voters must support this decision. A competing majority triggers a new vote.</p>',
    'proposal-submit','Propose and vote yes',fields=>{
      const type=fields.get('type'),leaders=fields.getAll('leaders');
      const value=type==='model'?fields.get('model'):type==='leadership'?leaders:fields.get('value').trim();
      return {action:'propose',community:c.id,base:c.revision,type,value,...(type==='model'?{leaders}:{})};
    },c);
  const updateModel=()=>{
    const model=$('proposal-value').value;
    $('model-note').textContent=modelNotes[model];
    $('proposal-leaders').innerHTML=leaderField(model,c.voters,c.leaders);
  };
  const update=()=>{
    const type=$('proposal-type').value;
    const fields=$('proposal-fields');
    if(type==='notice'){
      fields.innerHTML='<label for="proposal-value">Group notice</label><input type="text" id="proposal-value" name="value" maxlength="240" placeholder="Up to 240 characters" '+(c.notice?'':'required')+' value="'+esc(c.notice)+'">'+
        '<p class="minor">'+(c.notice?'Submit an empty notice to clear the current one. ':'')+
        (c.lockedNotice?'This notice requires a majority vote to change.':modelNotes[c.model])+'</p>';
    }else if(type==='leadership')fields.innerHTML=leaderField(c.model,c.voters,c.leaders);
    else if(type==='admit')fields.innerHTML='<label for="proposal-value">Applicant</label><select id="proposal-value" name="value">'+personOptions(c.applicants)+'</select>';
    else{
      fields.innerHTML=modelField('proposal-value',c.model)+'<div id="proposal-leaders"></div>';
      $('proposal-value').onchange=updateModel;
      updateModel();
    }
  };
  $('proposal-type').onchange=update;
  update();
}
function governanceClick(d){
  if(feedView!=='governance'||!state.governance||activeTour||readOnly()||busy)return;
  if(d.gov==='create')return createCommunity();
  const c=communityById(governing);
  if(!c)return;
  if(d.gov==='room'){
    feedView=null;room=c.id;paint(true);
    document.querySelector('#rooms .room.current')?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  if(d.gov==='propose')proposeChange(c);
  if(d.gov==='apply')governanceForm('Request voting rights',
    '<p>Ask the voters of <b>'+esc(c.name)+'</b> to admit you. This request will be visible to everyone in the group.</p>',
    'apply-submit','Send request',()=>({action:'apply',community:c.id}),c);
  if(d.gov==='vote'){
    const p=c.proposals.find(p=>p.id===d.id&&p.status==='open');
    if(!p||p.mine!=null||p.spoiled.includes(state.me)||!c.voters.includes(state.me))return;
    governanceForm('Vote '+d.vote+'?', '<p>'+esc(c.name)+' · '+proposalNames[p.type]+'</p><div class="eventtext">'+proposalText(p)+'</div>'+
      '<p>Everyone in this group can see your signed vote. You cannot edit this vote. Competing majorities trigger a new vote.</p>',
      'confirm-vote','Confirm '+d.vote,()=>({action:'vote',proposal:p.id,yes:d.vote==='yes'}),c);
  }
}

function bindSettings(id,action){
  const form=$(id);
  form.onsubmit=e=>{
    e.preventDefault();
    if(id==='governance-form' ? !state.governance||readOnly() : !state.private)return;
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
      dm=feedView=null;room=id;paint(true);
      document.querySelector('.room.current')?.scrollIntoView({block:'nearest',inline:'nearest'});
      $('message').focus();
    }
  });
};
$('private-label').onclick=()=>{
  if(!dm||!state?.private||busy)return;
  const sender=dm, target=!state.private.paused.includes(dm);
  show(target?'Pause incoming mail?':'Resume incoming mail?',
    '<form class="settings" id="pause-form"><p>'+(target?'Your device will stop accepting new private messages from '+label(sender)+'. You will keep your history. They may notice missing delivery receipts. Group posts, votes and mailbox hosting are unaffected.':'Your device will accept private messages from '+label(sender)+' again. Pending mail from the last seven days may still arrive.')+
    '</p><div role="alert"></div><button class="action" type="submit" id="pause-submit">'+(target?'Pause incoming mail':'Resume incoming mail')+'</button></form>');
  $('pause-form').dataset.sender=sender;
  $('pause-form').dataset.paused=String(!target);
  bindSettings('pause-form',async()=>{
    if(sender!==dm||state.private.paused.includes(sender)===target)throw Error('Mail settings changed. Review this conversation again.');
    await remote('pause',{sender,paused:target});
    $('modal').close();
    await refresh();
  });
};
$('mailbox').onclick=()=>{
  if(!state.private||busy)return;
  const {count,used,limit,approved,enabled,copies=3,version,reconciled}=state.private.mailbox;
  const choices=state.members.filter(p=>p.id!==state.me).map(p=>
    '<label class="check-line"><input name="approved" type="checkbox" value="'+p.id+'" '+(approved.includes(p.id)?'checked':'')+'>'+label(p.id)+'</label>').join('');
  show('Mailbox settings','<form id="mail-form" class="settings">'+
    (reconciled?'<p role="status">This device recovered newer mailbox settings. Check the permissions below before saving.</p>':'')+
    '<fieldset><legend>While I’m offline</legend>'+
    '<p class="minor">Choose who may hold incoming encrypted messages for you. Pick several for better availability. Leave all unchecked for direct delivery only.</p>'+
    '<div class="contacts">'+choices+'</div>'+
    '<label class="capacity">Target copies<input id="mail-copies" type="number" name="copies" min="1" step="1" required value="'+copies+'"></label>'+
    '<p class="minor">Each copy needs a different approved peer with available storage. The sender and recipient don’t count.</p></fieldset>'+
    '<fieldset><legend>On my device</legend>'+
    '<label class="check-line"><input type="checkbox" id="host-mail" name="enabled" '+(enabled?'checked':'')+'>Hold encrypted copies for others</label>'+
    '<label class="capacity">Storage limit (KiB)<input id="mail-limit" type="number" name="limit" min="0" max="10240" step="1" required value="'+limit+'"></label>'+
    '<p class="minor">'+count+' sealed '+(count===1?'message':'messages')+' · '+used.toLocaleString()+' bytes in use · 10 MiB maximum</p></fieldset>'+
    '<p class="minor">Mailboxes hold copies for up to seven days. Hosts can see who’s exchanging messages. Keep your access links private.</p>'+
    '<div role="alert"></div><button class="action" type="submit" id="mail-save">Save settings</button></form>');
  bindSettings('mail-form',async fields=>{
    await remote('mailbox',{version,enabled:fields.has('enabled'),limit:Number(fields.get('limit')),approved:fields.getAll('approved'),copies:Number(fields.get('copies'))});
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
$('simple').hidden=DEMO;
$('edition').textContent=DEMO?'Public simulation':'Advanced · '+edition;
$('governance').innerHTML=icon('ballot')+'<b>Governance</b><span id="ballot-count"></span>';
$('my-feed').innerHTML=icon('feed')+'<b>My feed</b>';
$('lab').innerHTML=icon('lab',18)+'<span>Network lab</span>';
if(!DEMO)$('lab').href='/Memory-Lab.html';
$('community-name').textContent=DEMO?'Running Club':'The Forum';

$('devices-title').textContent=DEMO?'Switch device':'Members';
function runLabel(){
  $('run').hidden=!DEMO;$('run').disabled=running;
  $('run').innerHTML=activeTour?(running?'Running…':icon('back',16)+'Back to demo'):icon('play',15)+'Run handoff';
}
const delay=n=>new Promise(resolve=>setTimeout(resolve,n));
async function walkthrough(){
  savedMain={box,id:state.me,room,feedView};feedView=null;activeTour=running=true;runLabel();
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
  running=activeTour=false;box=savedMain.box;room=savedMain.room;feedView=savedMain.feedView;state=box.view(savedMain.id);savedMain=null;
  $('tour').hidden=true;runLabel();paint(true);
}
$('run').onclick=async()=>{
  if(busy||running)return;
  if(activeTour){restore();return;}
  try{await walkthrough();}catch(err){restore();toast(err.message);}
};
async function boot(){
  if(location.protocol!=='file:'&&isSecureContext&&'serviceWorker' in navigator){
    navigator.serviceWorker.register('./sw.js').catch(()=>toast('Could not install offline support in this browser.'));
  }
  if(DEMO){
    let data;
    try{data=localStorage.getItem(storageKey);}catch{inMemory=true;}
    box=await sandbox(data?JSON.parse(data):null);
    if(!data)await box.seed();
    state=box.view(box.sam);persist();runLabel();paint(true);
  }else{
    if(location.protocol==='file:'){ $('loading').textContent='Open Common-Room.html for the offline demo, or run node peer.mjs demo and open the addresses it prints.';return; }
    readAccess();
    window.addEventListener('storage',e=>{
      if(!state||e.storageArea!==localStorage)return;
      if(e.key===null||e.key===publicCopyKey(state.me)){
        const wasEnabled=keepOffline;
        keepOffline=localStorage.getItem(publicCopyKey(state.me))!==null;
        const control=$('keep-offline');
        if(control)control.checked=keepOffline;
        if(peerDown&&(wasEnabled||keepOffline)){
          const copy=readCopy(state.me);
          if(!copy)return showOffline();
          // Do not write back, replace an active draft or reopen a DM.
          state={...state,...copy};
          paint();
        }else if(wasEnabled!==keepOffline)paint();
      }else if(keepOffline&&e.key?.startsWith(draftKey()+':')&&canDraft()){
        const id=e.key.slice(draftKey().length+1);
        if(!state.rooms.some(r=>r.id===id))return;
        try{
          // Events can arrive late. Read the latest value, including removal.
          loadRoomDraft(id);
          if(id===room&&!dm&&!feedView)compose();
        }catch{toast(cacheFailure);}
      }
    });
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
