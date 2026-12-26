// Keep desktop capabilities in this tab. Offline caches are restricted to
// the same explicit public fields used by the advanced client.
const authKey='common-room-private-v2',snapshotKey='common-room-public-v1';
const publicKey=()=>snapshotKey+':'+profile.id;
const draftId=(id=here)=>publicKey()+':drafts:'+id;
let cacheEnabled=false,refreshing=null,marking='',desktopStamp='',retryIdentity='';
// The advanced view and every other tab share the same opt-in room drafts.
// Read the latest row, as older events can arrive after another edit.
if(DESKTOP)window.addEventListener('storage',e=>{
  if(!profile||e.storageArea!==localStorage)return;
  const base=publicKey();
  if(e.key===null||e.key===base){
    cacheEnabled=localStorage.getItem(base)!==null;
    if($('cache'))$('cache').checked=cacheEnabled;
    return;
  }
  if(!cacheEnabled||!e.key.startsWith(base+':drafts:'))return;
  const id=e.key.slice((base+':drafts:').length);
  if(!data?.rooms.some(r=>r.id===id))return;
  const entry=storeGet(e.key);
  if(!entry)drafts.delete(id);
  else if(typeof entry.content==='string'&&entry.content.length<=2000)
    drafts.set(id,{text:entry.content,parent:entry.parent||null});
  else return;
  if(here===id)loadDraft();
});
function cacheDraft(){
  if(!cacheEnabled||current()?.dm)return;
  try{
    if(localStorage.getItem(publicKey())===null)return;
    const d=drafts.get(here);
    if(!storeSet(draftId(),d&&(d.text||d.parent)?{content:d.text,parent:d.parent}:null))toast('Couldn’t save this draft in your browser.');
  }catch{toast('Browser storage is unavailable.');}
}
function cacheDesktop(save){
  try{
    if(!save){
      for(const k of Object.keys(localStorage))if(k===publicKey()||k.startsWith(publicKey()+':drafts'))localStorage.removeItem(k);
      if(localStorage.getItem(snapshotKey)===profile.id)localStorage.removeItem(snapshotKey);
      cacheEnabled=false;return;
    }
    const cache={me:profile.id,members:members.map(({id,name})=>({id,name})),
      rooms:data.rooms.map(({id,name,format,creator})=>({id,name,format,creator})),
      events:all.filter(e=>!e.private).slice(-200).map(({id,room,author,time,parent,content})=>({id,room,author,time,parent,content}))};
    localStorage.setItem(publicKey(),JSON.stringify(cache));localStorage.setItem(snapshotKey,profile.id);cacheEnabled=true;
  }catch{toast('Room storage unavailable. Your browser may be full.');}
}
function savedSnapshot(){
  try{
    const id=localStorage.getItem(snapshotKey);
    const saved=storeGet(snapshotKey+':'+id);
    if(id&&saved?.me===id&&saved.rooms.length&&saved.members.some(m=>m.id===id)&&Array.isArray(saved.events))
      return saved;
  }catch{}
}
async function api(path,body){
  const headers=lock?{authorization:'Bearer '+lock}:{};
  const request={headers,cache:'no-store',redirect:'error'};
  if(body){request.method='POST';headers['content-type']='application/json';request.body=JSON.stringify(body);}
  if(path==='state'&&AbortSignal.timeout)request.signal=AbortSignal.timeout(4500);
  const r=await fetch('/api/'+path,request);
  const result=await r.json();
  if(!r.ok)throw Error(result.error||'The desktop app couldn’t save that change.');
  return result;
}
function unlock(){
  if(companion)return lockedLinked();
  welcome('<div class="stack tight"><h1>Open your group</h1><p class="sub">Open The Forum on this computer to return. It will open a fresh window for you.</p></div>'+
    '<form class="stack" id="unlock-form"><label>Or paste this device’s private link<input id="terminal" type="password" placeholder="Link from the desktop app" required autocomplete="off"></label><button class="primary" id="unlock-peer">Unlock</button></form>'+
    (savedSnapshot()?button('offline-copy','Read saved rooms','secondary'):''));
  $('unlock-form').onsubmit=e=>{e.preventDefault();handle(async()=>{
    let url;try{url=new URL($('terminal').value.trim());}catch{}
    if(!url||url.origin!==location.origin||url.pathname!=='/'||!/^#key=[\w-]{43}$/.test(url.hash))throw Error('Paste the full link for this device.');
    lock=url.hash.slice(5);await refreshDesktop();
  });};
}
function displayDesktop(next,cached=false){
  const old=profile?.id||retryIdentity;retryIdentity='';
  if(old&&old!==next.me){drafts.clear();search=here='';inside=false;loaded=false;closeSheet();}
  profile=next.members.find(m=>m.id===next.me);members=next.members;localOnly=cached;
  spaces=next.rooms.map(r=>({...r}));
  all=next.events.filter(e=>!next.memory?.muted?.some(m=>m.room===e.room&&m.author===e.author));
  if(next.private){
    for(const c of members)if(c.id!==profile.id&&c.box)spaces.push({id:'dm:'+c.id,name:c.name,dm:c.id,format:'chat'});
    for(const m of next.private.messages)all.push({...m,private:true,author:m.from,room:'dm:'+(m.from===profile.id?m.to:m.from)});
  }
  data=next;
  if(!current())here=spaces[0]?.id||'';
  try{cacheEnabled=!!localStorage.getItem(publicKey());}catch{cacheEnabled=false;}
  if(cacheEnabled&&!cached)cacheDesktop(true);
  if(!$('layout')||!loaded)openShell();else paint();
}
function hideDesktop(temporary=false){
  closeSheet();$('sheet-body').replaceChildren();$('sheet-title').textContent='';$('problem').textContent='';$('toast').hidden=true;profile=data=null;search=desktopStamp='';members=[];all=[];spaces=[];loaded=false;reply=null;localOnly=false;
  lastList=lastLog=marking='';
  if(temporary)return;
  retryIdentity=here='';drafts.clear();lock='';inside=false;
  try{sessionStorage.removeItem(authKey);}catch{}
}
async function fetchDesktop(){
  let next;const keyAtStart=lock;
  try{next=await api('state');if(lock!==keyAtStart)return;}
  catch{
    if(localOnly||lock!==keyAtStart)return;
    const snapshot=savedSnapshot();
    retryIdentity=profile?.id||retryIdentity;
    const same=retryIdentity?snapshot?.me===retryIdentity:!companion;
    // Never quietly replace a private conversation with a group composer.
    const privateChat=here.startsWith('dm:');
    // An interrupted poll (including a reload) is not a sign-out.
    // Keep tab credentials until the peer actually rejects them.
    hideDesktop(true);
    if(snapshot&&same&&!privateChat)displayDesktop(snapshot,true);
    else if(privateChat&&!companion){
      if(!$('dm-retry'))welcome('<h1 id="dm-retry" role="status">Private conversation paused</h1><p>Reopen The Forum on this computer to reconnect. Your private draft stays in this tab.</p>'+
        (snapshot&&same?button('offline-copy','Read saved group rooms','secondary','folder'):''));
    }else if(companion){
      if(!$('link-retry'))welcome('<h1 id="link-retry" role="status">Reconnecting…</h1><p>Keep the computer running and both devices on your private network. This tab will try again.</p>'+
        (!retryIdentity&&snapshot?button('offline-copy','Read saved rooms','secondary','folder'):''));
    }else unlock();
    return;
  }
  if(next.locked){
    if(companion){lockedLinked();return;}
    if(!localOnly){hideDesktop();unlock();if($('error'))fail(Error('Use the latest private link to open this group.'));}
    else{lock='';try{sessionStorage.removeItem(authKey);}catch{}}
    return;
  }
  try{sessionStorage.setItem(authKey,lock);}catch{}
  const stamp=JSON.stringify([next.me,next.linked,next.linking,next.linkUnavailable,next.deviceLimit,next.online,next.neighbours,next.connected,next.events,next.rooms,next.private,next.memory]);
  if(stamp===desktopStamp&&!localOnly)return;
  desktopStamp=stamp;displayDesktop(next);
}
async function refreshDesktop(){
  const pending=(refreshing||Promise.resolve()).then(fetchDesktop,fetchDesktop);
  refreshing=pending;
  try{await pending;}finally{if(pending===refreshing)refreshing=null;}
}
function markSeen(r){
  if(document.visibilityState!=='visible'||!data.private||!r?.dm)return;
  const messages=data.private.messages.filter(m=>m.from===r.dm);
  const through=messages.at(-1)?.id;
  if(!through||through===marking||messages.length<=(data.private.seen?.[r.dm]||0))return;
  marking=through;
  api('seen',{sender:r.dm,through}).catch(()=>marking='');
}
function newSpace(){
  sheet('Create a space','<form id="new-space" class="stack"><label>Space name<input maxlength="40" name="title" placeholder="e.g. Book club" required></label><label>How will you talk?<select name="format"><option value="chat">Chat · A running conversation</option><option value="board">Board · Topics and replies</option></select></label><p class="sub">Everyone in your group will see this space. Its format stays the same for all members.</p><button class="primary">Create space</button></form>');
  $('new-space').onsubmit=e=>{e.preventDefault();const form=new FormData(e.target);handle(async()=>{
    const {id}=await api('rooms',{name:form.get('title'),format:form.get('format')});
    await refreshDesktop();showThread(id);
  });};
}
function liveSettings(){
  return (localOnly?'<p class="help">This saved copy has no access to the live peer. Open the desktop app to send your drafts.</p>':
    '<label class="row"><input type="checkbox" id="cache" '+(cacheEnabled?'checked':'')+'>Keep shared rooms offline</label><p class="sub">This browser can remember up to 200 group posts and your shared drafts. Anyone using this profile can read them. Private mail stays with the desktop app.</p>'+
    button('online',data.online?'Disconnect from group':'Connect to group','secondary','refresh')+
    (data.linking||data.linked?'<p class="sub">Disconnecting from the group leaves linked screens connected to this computer.</p>':''))+
    '<a href="./advanced.html" class="button secondary">'+ic('settings')+'Advanced view</a><p class="sub">Find your feed, votes, mailbox and connection details.</p>'+
    (data?.linking?tab('devices','Linked devices','Use this account on another screen','people'):
      !companion&&!localOnly?tab('device-help','Linked devices',data.linkUnavailable?'Saved network unavailable':'Set up private access','people'):'')+
    (data?.linked?'<p class="sub">You’re linked to your computer. Both screens use the same membership. Ending this link leaves any saved offline copies on this device.</p>'+button('unlink','End this link','danger'):'')+
    (!companion?'<a href="./Common-Room-Client.html" class="button link">Open standalone pair mode</a>':'')+
    (data?.canQuit&&!companion&&!localOnly?tab('backup-help','Back up or move','Save or check an encrypted copy','save'):'')+
    (data?.canQuit?button('quit','Quit desktop app','danger'):'');
}
function settings(){
  sheet('Settings','<div class="row">'+avatar(profile.id)+'<div class="fill break"><b>'+esc(profile.name)+'</b><p class="sub">'+(mode==='desktop'?'Private group':mode==='preview'?'Practice room':'This browser')+'</p></div></div>'+
    tab('appearance','Appearance','Colour, type and spacing','paint')+tab('install-help','Install','Add to this device','add')+
    (mode!=='preview'&&!localOnly?tab('export','Take my posts','Save only what you wrote','folder'):'')+
    (mode==='desktop'?liveSettings():mode==='web'?tab('link-peer','Link to my computer','Open my existing group','qr')+tab('card','My contact card','For offline exchange','people')+tab('exchange','Encrypted updates','Send or open a file','lock')+
    '<p class="sub">Your profile and messages live in this browser. Clearing site data removes them. Anyone with this browser profile can use the account.</p>'+button('demo','Show me around','link','help'):button('end-demo','Leave example','primary')));
  if($('cache'))$('cache').onchange=e=>{cacheDesktop(e.target.checked);e.target.checked=cacheEnabled;if(cacheEnabled)cacheDraft();};
}
function info(){
  const r=current();
  if(!r)return settings();
  sheet(r.name,'<p>'+esc(blurb(r))+'.</p>'+
    (r.peer?'<p class="sub">Only your two profiles share this chat and board. A live connection encrypts traffic between browsers. Update files encrypt the messages but show both public IDs. Anyone using either browser profile can read its history.</p>'+(links.has(r.peer)?button('disconnect','Disconnect','secondary','refresh'):button('reconnect','Connect live','primary','refresh'))+
    button('pack','Send encrypted update','secondary','lock',r.peer)+button('receive','Open their update','secondary','folder')+
    '<details><summary>Contact fingerprint</summary><div class="pair-code">'+shortKey(r.peer)+'</div></details>':
    mode==='desktop'&&!r.dm?'<p class="sub">'+(localOnly?'Anyone using this browser profile can read the saved posts and drafts.':'Each link between devices is encrypted. Every group member can read the posts they forward or keep. Use a private message to reach just one person.')+'</p><div class="stack tight">'+members.map(m=>'<div class="row">'+avatar(m.id)+'<span class="break">'+esc(m.name)+(m.id===profile.id?' · You':'')+'</span></div>').join('')+'</div>':
    r.dm?'<p class="sub">You and '+esc(person(r.dm))+' can read these messages. Approved mailboxes can see both IDs, times and message sizes. They cannot read the text. Delivered means the other device acknowledged receipt.</p>':'')+
    button('settings','Settings','link','settings'));
}
function messageMenu(id){
  const event=all.find(e=>e.id===id&&e.room===here);if(!event)return;
  const saved=data?.memory?.saved.some(s=>s.id===id);
  sheet('Message','<p class="break">'+esc(event.content.slice(0,300))+'</p>'+
   (!event.private?button('reply','Reply','secondary','chat',id):'')+
   (mode==='desktop'&&!event.private&&!localOnly&&!event.parent?button(saved?'unsave':'save',saved?'Remove from saved':'Save post','secondary','save',id):'')+
   button('copy-post','Copy text','secondary','copy',id)+
   (event.signature&&!localOnly?'<details><summary>Signed message</summary><pre class="code">'+esc(JSON.stringify(event,null,2))+'</pre></details>':''));
}

// Portability is opt-in. Export the author's own signed text only. A
// reference to another post is an ID, never the other person's quoted text.
function ownPosts(){
  return all.filter(e=>e.signature&&!e.private&&e.author===profile.id).map(
    ({id,room,author,time,parent,content,signature})=>({id,room,author,time,parent,content,signature})
  );
}
function reviewExport(){
  const count=ownPosts().length;
  sheet('Take my posts',count?'<p>Save '+count+' of your signed posts from this profile in a readable JSON file. It includes your replies and the IDs of posts you replied to.</p>'+
    '<p class="notice">Anyone with the file can read your text. Keep it somewhere private.</p>'+
    '<p class="sub">Excludes other people’s messages, desktop private mail and secret keys. This file cannot restore your identity.</p>'+
    button('export-now','Save my posts','primary','folder')+button('close','Cancel','link'):'<p>You have no signed posts to export yet.</p>');
}
function exportMine(){
  const file=JSON.stringify({format:'common-room.posts.v1',author:profile.id,events:ownPosts()},null,2);
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([file+'\n'],{type:'application/json'}));a.download='Common-Room-Posts.json';
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),15000);
  closeSheet();
}
