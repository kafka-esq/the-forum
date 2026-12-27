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
    if(localOnly){
      const latest=savedSnapshot(profile.id);
      if(latest)displayDesktop(latest,true);
      else{
        // The other tab removed this profile’s offline copy. Drop its
        // rendered history, retaining drafts only for a same-account retry.
        retryIdentity=profile.id;
        hideDesktop(true);
        welcome('<h1>Offline copy removed</h1><p>Reopen The Forum on your computer to see your group.</p>');
      }
    }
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
    if(d?.template||d?.text.length>2000)return;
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
function savedSnapshot(expected=''){
  try{
    const id=expected||localStorage.getItem(snapshotKey);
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
  if(path==='state'&&dialog.open&&($('saved-posts')||$('missing-posts')||$('post-finder')))
    headers['x-forum-missing']='1';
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
  clearHiddenPreviews();
  syncPostFinder();
  syncLocalResult();
  const previous=here;
  if(!current())here=spaces[0]?.id||'';
  try{cacheEnabled=!!localStorage.getItem(publicKey());}catch{cacheEnabled=false;}
  if(cacheEnabled&&!cached)cacheDesktop(true);
  if(!$('layout')||!loaded)openShell();
  else{paint();if(previous!==here)loadDraft();}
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
    retryIdentity=profile?.id||retryIdentity;
    const snapshot=savedSnapshot(retryIdentity);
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
  const stamp=JSON.stringify([next.me,next.linked,next.linking,next.linkUnavailable,next.deviceLimit,next.online,next.neighbours,next.connected,next.events,next.rooms,next.private,next.memory,next.missingReplies]);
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
  $('new-space').onsubmit=e=>{
    e.preventDefault();
    const form=e.target,submit=form.querySelector('button');
    if(submit.disabled||!form.isConnected||!dialog.open)return;
    const visible=watchStep(),access=lock,fields=new FormData(form);
    submit.disabled=true;
    handle(async()=>{
      try{
        const {id}=await api('rooms',{name:fields.get('title'),format:fields.get('format')});
        if(access!==lock)return;
        await refreshDesktop();
        if(access===lock&&visible())showThread(id);
      }finally{submit.disabled=false;}
    });
  };
}
function liveSettings(){
  return (localOnly?'<p class="help">This saved copy has no access to the live peer. Open the desktop app to send your drafts.</p>':
    '<label class="row"><input type="checkbox" id="cache" '+(cacheEnabled?'checked':'')+'>Keep shared rooms offline</label><p class="sub">This browser can remember up to 200 group posts and your shared drafts. Anyone using this profile can read them. Private mail stays with the desktop app.</p>'+
    tab('protections','Muted and paused','Manage what reaches you','people')+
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
    (mode==='web'?tab('travel-backup','Back up this profile','Save or check an encrypted file','save')+
      '<div class="stack tight"><label class="row"><input id="remember-drafts" type="checkbox" '+(book.keepDrafts()?'checked':'')+'>Keep unfinished messages</label>'+
      '<p class="sub">Save drafts for your conversations on this device. Anyone using this browser profile can read them. Turning this off clears the saved copies.</p></div>':'')+
    (mode!=='preview'&&!localOnly?tab('export','Take my posts','Save only what you wrote','folder'):'')+
    (mode!=='preview'?tab('check-record','Check a signed post','Verify a file on this device','check'):'')+
    (mode==='desktop'?liveSettings():mode==='web'?tab('link-peer','Link to my computer','Open my existing group','qr')+tab('card','My contact card','For offline exchange','people')+tab('exchange','Encrypted updates','Send or open a file','lock')+
    '<p class="sub">Your profile and messages live in this browser. Clearing site data removes them. Anyone with this browser profile can use the account.</p>'+button('demo','Show me around','link','help'):button('end-demo','Leave example','primary'))+
    '<footer class="sub"><p>The Forum '+esc(SOURCE_VERSION)+' · Offline? See RIGHTS.txt in the kit.</p>'+sourceLink+'</footer>');
  if($('remember-drafts'))$('remember-drafts').onchange=async e=>{
    const option=e.target;
    option.disabled=true;
    try{
      await book.rememberDrafts(option.checked);
      if(mode==='web'){
        if(book.keepDrafts())saveWebDraft();
        showDraftState();
      }
    }catch(error){fail(error);}
    finally{option.checked=book.keepDrafts();option.disabled=false;}
  };
  if($('cache'))$('cache').onchange=e=>{cacheDesktop(e.target.checked);e.target.checked=cacheEnabled;if(cacheEnabled)cacheDraft();};
}
function showSaved(){
  if(!canProtect())return protectionSheet('Saved posts','<p>Open the desktop app to reach your saved and missing posts.</p>');
  const missing=new Set(missingPosts().map(e=>e.id));
  const items=data.memory.saved.map(e=>e.available?
    tab('jump',e.content.slice(0,65),person(e.author),'save',e.id):
    missing.has(e.id)?tab('find-post','Missing saved post',postDetails(e),'search',e.id):'').join('');
  protectionSheet('Saved posts','<div class="stack" id="saved-posts">'+
    tab('missing-posts','Missing posts','Find a copy of an older post','search')+
    (items||'<p>Open the options beside a group post to save it here.</p>')+'</div>');
}
function clearHiddenPreviews(){
  // Dialogs stay in the DOM after closing. Remove stale quotes and previews
  // even if a different screen changed the preference.
  const preview=$('sheet-body').querySelector('[data-message-preview]');
  const saved=$('saved-posts');
  const record=dialog.querySelector('[data-act=record-download]');
  const missing=saved?.querySelector('[data-act=find-post]')&&new Set(missingPosts().map(e=>e.id));
  if((preview&&!all.some(e=>e.id===preview.dataset.messagePreview))||
     (record&&!all.some(e=>e.id===record.dataset.key))||
     (saved&&[...saved.querySelectorAll('[data-act=jump]')].some(b=>!data.memory?.saved.some(e=>e.id===b.dataset.key&&e.available)))||
     (missing&&[...saved.querySelectorAll('[data-act=find-post]')].some(b=>!missing.has(b.dataset.key)))){
    closeSheet();$('sheet-body').replaceChildren();
  }
}
function canProtect(){
  return mode==='desktop'&&!localOnly&&!!lock&&!!data?.memory&&!!data.private&&profile?.id===data.me;
}
function mailOption(sender){
  if(!sender||!canProtect())return '';
  const paused=data.private.paused.includes(sender);
  return button(paused?'resume-mail':'pause',paused?'Resume incoming mail':'Pause incoming mail','link','',sender);
}
function protectionSheet(title,content){
  sheet(title,content);
  const heading=$('sheet-title');
  heading.tabIndex=-1;heading.focus({preventScroll:true});
}
function showProtections(){
  if(!canProtect())return;
  const muted=data.memory.muted.map(({room,author})=>{
    const where=data.rooms.find(r=>r.id===room)?.name||'this space';
    return button('unmute','Unmute '+person(author)+' in '+where,'secondary break','',room+'/'+author);
  }).join('');
  const paused=data.private.paused.map(id=>button('resume-mail','Resume mail from '+person(id),'secondary break','',id)).join('');
  protectionSheet('Muted and paused',
    '<p class="sub">These choices apply to your account and linked screens. Other members keep their own settings.</p>'+
    '<h3>Muted in a space</h3>'+(muted||'<p class="sub">To hide someone’s posts in one space, open the options on their message.</p>')+
    '<h3>Incoming mail paused</h3>'+(paused||'<p class="sub">To pause someone’s private messages, open their conversation details.</p>')+
    button('close','Done','link'));
}
// Bind confirmation to the original account, member and room. Never target
// a row by position or reinterpret a stale Pause button as a Resume.
function protectionTarget(action,key){
  if(!canProtect())return;
  if(action==='mute'){
    const e=all.find(e=>e.id===key&&e.room===here&&!e.private&&e.author!==profile.id);
    if(e)return {author:e.author,room:e.room};
  }else if(action==='unmute'){
    return data.memory.muted.find(m=>m.room+'/'+m.author===key);
  }else if(spaces.some(r=>r.dm===key)&&data.private.paused.includes(key)===(action==='resume-mail')){
    return {author:key};
  }
}
const protectionReviews=new WeakMap();
function reviewProtection(action,key){
  const target=protectionTarget(action,key);
  if(!target)throw Error('This setting has changed. Close this window and check again.');
  const {author,room}=target;
  const name=esc(person(author)),space=esc(data.rooms.find(r=>r.id===room)?.name);
  const [label,description]={
    mute:['Mute in this space','Hide posts by <b>'+name+'</b> in <b>'+space+'</b> and your feed. They can still post, vote and send private messages. Your saved copies stay on this device.'],
    unmute:['Unmute in this space','Show posts by <b>'+name+'</b> in <b>'+space+'</b> again, including any earlier posts you still have.'],
    pause:['Pause incoming mail','Stop accepting new private messages from <b>'+name+'</b>. You can still send messages and read your history. Waiting messages may arrive when you resume.'],
    'resume-mail':['Resume incoming mail','Accept private messages from <b>'+name+'</b> again. Waiting messages may arrive as soon as you resume.']
  }[action];
  protectionSheet(label+'?','<p class="break">'+description+'</p>'+
    '<p class="sub">This also changes your linked screens. Manage this in Settings → Muted and paused.</p>'+
    button('protect-confirm',label,'primary')+button('close','Cancel','link'));
  protectionReviews.set(dialog.querySelector('[data-act=protect-confirm]'),{action,key,author,room,me:profile.id,access:lock});
}
async function applyProtection(){
  const control=dialog.querySelector('[data-act=protect-confirm]');
  const review=protectionReviews.get(control);
  if(!review||!dialog.open)return;
  const {action,key,author,room,me,access}=review;
  await refreshDesktop();
  if(!dialog.open||!control.isConnected)return;
  const target=protectionTarget(action,key);
  if(!target||me!==profile?.id||access!==lock||target.author!==author||target.room!==room)
    throw Error('This setting has changed. Close this window and check again.');
  if(room)await api('memory',action==='mute'?{action,id:key}:{action,room,author});
  else await api('pause',{sender:author,paused:action==='pause'});
  if(!control.isConnected||!dialog.open||access!==lock)return;
  closeSheet();
  await refreshDesktop();
  if(!canProtect()||me!==profile?.id||access!==lock)return;
  toast({mute:'Muted here. Undo in Settings → Muted and paused.',unmute:'Posts visible in this space again.',
    pause:'Incoming mail paused. Resume in Settings → Muted and paused.','resume-mail':'Incoming mail resumed.'}[action]);
}

// Only the status and live controls change. Keep disclosures and actions
// such as exporting an update in place while a route ends or returns.
function refreshContactDetails(r){
  if(!dialog.open)return;
  const section=$('contact-route'),state=section&&reviews.get(section);
  if(!state)return;
  if(!r?.peer||state.id!==r.id||state.peer!==r.peer){closeSheet();return;}
  const link=links.get(r.peer);
  const status=$('contact-status');
  const note=link?.via&&link.relay?
    (link.team?'Each helper sees local contacts, timing and traffic volume.':'Your helper sees both contacts, timing and traffic volume.')+
      ' Disconnect to end this temporary route. Group invitations and posts stay separate.':
    link?.relay?'This site passes encrypted chat and board messages. '+
      (link.membership?'You both allowed pending group invitations and decisions for this connection. Group posts stay separate. ':'')+
      'It can see both addresses, timing and traffic volume. Disconnect to stop using the site for this chat.':
    link?.groups?'Shared group invitations and posts can travel over this connection too.':
    link?'This link does not carry group posts.':'Keep writing here. Reconnect to share saved posts.';
  const controls=link?button('disconnect','Disconnect','secondary','refresh')+
    (!DESKTOP&&mode==='web'?helpAgainButton(link):''):
    button('together','Connect together','primary','qr',r.peer)+
    (!DESKTOP&&mode==='web'?helperRoute():'')+button('reconnect','Send invitation','secondary','share');
  const html='<p class="sub">'+note+'</p>'+controls;
  if(state.link===link&&state.html===html&&state.status===blurb(r))return;
  const focused=section.contains(document.activeElement);
  if(state.link&&!link)state.ended=true;
  if(link)state.ended=false;
  const message=state.ended?'Connection ended. Saved messages stay on this device.':blurb(r)+'.';
  if(status.textContent!==message)status.textContent=message;
  // A replacement connection may have exactly the same name and text.
  // Never rebind a button that was already focused or pressed.
  if(state.html!==html||state.link!==link){
    section.innerHTML=html;
    for(const el of section.querySelectorAll('[data-act=disconnect],[data-act=helper-again]'))reviews.set(el,link);
    if(focused)status.focus();
  }
  state.link=link;
  state.html=html;
  state.status=blurb(r);
}
function info(){
  const r=current();
  if(!r)return settings();
  if(mode==='web'&&r.group)return groupReview(r.id);
  sheet(r.name,(r.peer?'<p id="contact-status" tabindex="-1" role="status"></p>':'<p>'+esc(blurb(r))+'.</p>')+
    (r.peer?'<div class="stack tight" id="contact-route"></div>'+
    '<p class="sub">Only your two profiles share this chat and board. Other tabs with this profile can sync what you post here. A live connection encrypts traffic between devices. Update files encrypt the messages but show both public IDs. Anyone using either browser profile can read its history.</p>'+
    button('pack','Send encrypted update','secondary','lock',r.peer)+button('receive','Open their update','secondary','folder')+
    button('group-new','Start a group','secondary','people',r.peer)+
    '<details><summary>Contact fingerprint</summary><div class="pair-code">'+shortKey(r.peer)+'</div></details>':
    mode==='desktop'&&!r.dm?'<p class="sub">'+(localOnly?'Anyone using this browser profile can read the saved posts and drafts.':'Each link between devices is encrypted. Every group member can read the posts they forward or keep. Use a private message to reach just one person.')+'</p><div class="stack tight">'+members.map(m=>'<div class="row">'+avatar(m.id)+'<span class="break">'+esc(m.name)+(m.id===profile.id?' · You':'')+'</span></div>').join('')+'</div>':
    r.dm?'<p class="sub">You and '+esc(person(r.dm))+' can read these messages. Approved mailboxes can see both IDs, times and message sizes. They cannot read the text. Delivered means the other device acknowledged receipt.</p>'+mailOption(r.dm):'')+
    button('settings','Settings','link','settings'));
  if(r.peer){
    reviews.set($('contact-route'),{id:r.id,peer:r.peer});
    refreshContactDetails(r);
  }
}
function messageMenu(id){
  const event=all.find(e=>e.id===id&&e.room===here);if(!event)return;
  const saved=data?.memory?.saved.some(s=>s.id===id);
  const topic=topicForUpdate(event);
  sheet('Message','<p class="break" data-message-room="'+esc(event.room)+'" data-message-preview="'+esc(event.id)+'">'+esc(event.content.slice(0,300))+'</p>'+
   (showCopyState(event)?'<p class="sub" id="copy-detail" data-room="'+esc(event.room)+'" data-copy-id="'+esc(event.id)+'">'+esc(copyDetail(current(),id))+'</p>':'')+
   (topic?button('update-topic','Update topic','secondary','',topic.id):'')+
   (!event.private?button('reply','Reply','secondary','chat',id):'')+
   (mode==='desktop'&&!event.private&&!localOnly&&!event.parent?button(saved?'unsave':'save',saved?'Remove from saved':'Save post','secondary','save',id):'')+
   (mode==='web'&&event.signature?button('share-post','Send one encrypted message','secondary','lock',id):'')+
   button('copy-post','Copy text','secondary','copy',id)+
   (DESKTOP&&!localOnly&&event.signature?recordOption(event):'')+
   (event.private?mailOption(current()?.dm):
     canProtect()&&event.author!==profile.id?button('mute','Mute '+person(event.author)+' in this space','link break','',id):'')+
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
    (mode==='web'&&spaces.some(r=>r.group)?'<p class="sub">Includes your own posts from groups and one-to-one conversations.</p>':'')+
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
