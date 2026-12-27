let practiceOwner;
function previewRoom(){
  practiceOwner=profile?.id;
  closeSheet();mode='preview';here='chat';inside=true;selection='';reply=null;search='';
  profile={id:'you',name:'You'};members=[profile,{id:'a',name:'Mira'},{id:'b',name:'Jonah'},{id:'c',name:'Sam'}];
  spaces=[{name:'The neighbourhood',id:'chat',format:'chat'},{name:'Weekend plans',id:'board',format:'board'}];
  const sample=[
    ['chat','a','Anyone up for a walk on Saturday? The path by the river is open again.'],
    ['chat','b','Count me in. Long loop or short one?'],
    ['chat','you','Let’s take the short one. I’ll bring coffee.'],
    ['chat','a','Perfect. Meet at the footbridge at 10?'],
    ['chat','c','I’ll bring some extra mugs.'],
    ['board','a','Saturday’s walking route\nMeet on the east side of the footbridge. The short loop takes about 40 minutes.'],
    ['board','c','The garden gate is open too. We can stop there on the way back.',5],
    ['board','b','What should we plant in the shared garden?\nI have some spare tomato seedlings.'],
  ];
  preview=sample.map(([room,author,content,parent],i)=>({id:'m'+i,room,author,content,parent:parent==null?null:'m'+parent,time:Date.now()-(sample.length-i)*120000}));
  all=preview;openShell();
}
function endDemo(){
  closeSheet();mode='web';inside=false;search='';selection=here='';preview=null;reply=null;loaded=false;
  drafts.delete('chat');drafts.delete('board');
  // A sibling tab may have created a profile while we were in practice.
  profile=practiceOwner&&book?.self()?.id===practiceOwner?book.self():null;
  practiceOwner=null;
  if(profile)showBook();else home();
}
// Pocket room IDs already include both profiles and the format. Keep only a
// navigation hint, never a name, draft, message, or invitation. A hint cannot
// select a different contact when an incoming connection finishes.
const lastRoomKey='cr-pocket-last-room';
const boardKey=id=>'cr-pocket-board-'+id;
function savedRoom(peer){
  const board=book.room(peer,'board').id;
  return storeGet(boardKey(board))===true?board:book.room(peer,'chat').id;
}
function rememberRoom(room){
  const board=book.room(room.peer,'board').id;
  storeSet(boardKey(board),room.id===board?true:null);
  storeSet(lastRoomKey,room.id);
}
function showBook(){
  const previous=here;
  profile=book.self();members=[profile,...withContactLabels(book.contacts())];spaces=[];all=[];
  for(const c of members.slice(1)){
    for(const format of ['chat','board']){
      const r=book.room(c.id,format);
      spaces.push({id:r.id,name:format==='board'?c.name+' · Board':c.name,format,peer:c.id});
      all.push(...book.events(c.id,format));
    }
  }
  for(const group of labelledGroups()){
    if(group.status!=='active')continue;
    spaces.push({id:group.id,name:group.name,format:group.format,group});
    all.push(...book.groupEvents(group.id));
  }
  closeDepartedGroups();
  for(const id of drafts.keys())if(!spaces.some(r=>r.id===id))drafts.delete(id);
  if(!current()){
    // A different tab may have left the current group. Never carry the
    // composition or reply target into an unrelated conversation.
    if(previous){
      drafts.delete(previous);selection='';reply=null;inside=false;
      if(storeGet(lastRoomKey)===previous)storeSet(lastRoomKey,null);
    }
    const last=storeGet(lastRoomKey);
    here=spaces.find(r=>r.id===last)?.id||spaces[0]?.id||'';
  }
  if(!loaded&&book.keepDrafts()){
    for(const r of spaces){
      const d=book.localDraft(r.id);
      if(d&&!drafts.has(r.id))drafts.set(r.id,d);
    }
  }
  if(!$('layout')||!loaded)openShell();
  else{paint();if(previous!==here)loadDraft();}
}
function openShell(){
  loaded=true;lastList=lastLog='';
  $('client').innerHTML='<div id="layout" class="layout"><aside class="sidebar" aria-label="Conversations"><header class="row spread">'+brand+iconBtn('new',mode==='web'?'Connect with someone':'New space','add')+'</header><div class="scroll">'+landscape()+
   '<label class="searchbox">'+ic('search')+'<input id="search" type="search" aria-label="Search conversations" placeholder="Search conversations"></label>'+
   (mode==='web'?button('website-boards','Website boards','link','board'):'')+
   '<div id="list"></div></div><div class="me row" id="me"></div></aside>'+
   '<section class="conversation" aria-label="Open conversation"><header class="row topline" id="title"></header>'+
   (!DESKTOP&&mode==='web'?'<div class="statusbar" id="helper-guide" hidden></div>':'')+
   '<div class="statusbar" id="ribbon" hidden></div><div role="status" id="board-cue"></div>'+
   '<section tabindex="0" id="log" class="scroll chatlog" aria-label="Messages"><div id="messages" class="wrap"></div></section>'+
   '<form id="composer"><div id="post-status" class="row" hidden><span role="status" class="fill">Saved on this device. Refresh to see your post.</span>'+button('refresh-posts','Refresh','link','refresh')+'</div><div id="send-hint" class="sub"></div><div id="web-draft-status" role="status" class="sub" hidden></div><div id="replying" role="status" hidden></div><div class="composebox"><textarea id="write" aria-label="Write a message" aria-describedby="conversation-name audience send-hint" rows="1" required maxlength="2000"></textarea><button class="go primary" id="deliver" aria-label="Send" disabled>'+ic('send')+'</button></div></form></section></div>';
  $('search').value=search;
  $('search').oninput=()=>{search=$('search').value;renderList();};
  $('write').oninput=()=>{drafts.set(here,{text:composerText(),parent:reply});if(mode==='desktop')cacheDraft();else if(mode==='web')saveWebDraft();sizeComposer();};
  $('write').onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing&&!e.shiftKey&&(e.ctrlKey||e.metaKey||(!narrow.matches&&current()?.format==='chat'))){
      e.preventDefault();if(!$('deliver').disabled)$('composer').requestSubmit();
    }
  };
  $('composer').onsubmit=e=>{
    e.preventDefault();
    const room=here,field=$('write'),parent=reply;
    handle(()=>{
      if(field.isConnected&&room===here&&parent===reply&&!dialog.open)return sendMessage();
    });
  };
  paint(true);loadDraft();
}
function emptyInvite(){
  const site=mode==='web'&&relayAvailable();
  const links=mode==='web'&&offersCardLink();
  const remote=site?'Talk live through this site, or send encrypted files.':'Exchange encrypted files. Live chat from afar needs a site with forwarding.';
  return '<div class="empty first-contact"><span class="pic">'+ic('people')+'</span><h2>Hi, '+esc(profile.name)+'.</h2>'+
    '<p>Start a chat and a shared board.</p>'+
    '<div class="route-choice" role="group" aria-label="Nearby"><h3>Nearby</h3><p class="sub">Connect directly on the same Wi-Fi.</p>'+
      button('invite','Invite someone','primary','share')+'</div>'+
    '<div class="route-choice" role="group" aria-label="Far away"><h3>Far away</h3><p class="sub">'+remote+'</p>'+
      (links?button('card-link','Make a contact link','primary','share'):button('exchange','Exchange contact cards','primary','people'))+'</div>'+
    button('paste-invite','Use an invitation','secondary','arrive')+
    (links?button('exchange','Other ways to connect','link','folder'):'')+'</div>';
}
function blurb(r){
  if(mode==='preview')return 'Practice room · Only on this device';
  if(r.dm)return data?.private?.paused?.includes(r.dm)?'Private · Incoming mail paused':'Private · End-to-end encrypted';
  if(r.group&&!groupConnections(r.group))return 'For all 3 members · No live group link here';
  if(r.group)return ([...links.values()].some(p=>p.scope===r.id&&p.relay)?'Via this site · ':'')+'All 3 group members can read this';
  if(r.peer&&links.get(r.peer)?.paused)return 'Reconnecting…';
  if(r.peer){
    const link=links.get(r.peer);
    if(!link)return 'No link here · Other tabs may sync';
    if(link.via&&link.relay)return 'Via '+link.via+' · Encrypted chat and board only';
    if(link.relay)return link.membership?'Via this site · Chat, board and invitations':'Via this site · Encrypted chat and board only';
    return link.groups?'Connected · Encrypted between your devices':'Connected · Encrypted chat and board only';
  }
  if(localOnly)return 'Saved group copy · Drafts stay here';
  return 'All '+members.length+' group members can read this';
}
// Keep only IDs from this view of the boards. The first snapshot (including
// an existing history after restart) is the baseline. Nothing goes on disk,
// into outgoing frames or into a different profile's screen.
const boardSnapshots=new WeakMap();
function boardCue(layout,boards){
  const room=current();
  const shared=room?.peer&&room.format==='chat'&&spaces.find(r=>r.format==='board'&&r.peer===room.peer);
  const change=shared&&boards.get(shared.id)?.change;
  const elsewhere=!change&&[...boards.values()].some(b=>b.change);
  // Leave a scrolled reader alone. Keep the latest message visible if
  // inserting the shortcut makes a chat shorter while at the bottom.
  const log=$('log'),pinned=change&&!$('board-cue').querySelector('button')&&
    log.scrollHeight-log.clientHeight-log.scrollTop<2;
  layout.toggleAttribute('data-other-board',elsewhere);
  replaceIfChanged('board-cue',change?button('jump','New on your board','link','board'):
    elsewhere?'<span>New posts on a board in Conversations.</span>':'');
  // Keep this button (and its keyboard focus) when a second post arrives.
  if(change)$('board-cue').querySelector('button').dataset.key=change;
  if(pinned)log.scrollTop=log.scrollHeight;
}
function renderList(){
  $('search').closest('label').hidden=spaces.length===0;
  const needle=search.trim().toLocaleLowerCase();
  let html='';
  if(mode==='preview'&&narrow.matches)html+='<div class="row spread help">Practice room'+button('end-demo','Leave','link')+'</div>';
  if(!spaces.length)html+=narrow.matches?emptyInvite():'<div class="bar">Conversations</div><p class="sub" style="padding:.64rem">Your chats and boards will appear here.</p>';
  if(mode==='web')html+=groupRows();
  const buckets=mode==='desktop'?[['Spaces',r=>!r.dm],['Private messages',r=>r.dm]]:
    [['Groups',r=>r.group],['Chats',r=>!r.group&&r.format==='chat'],['Boards',r=>!r.group&&r.format==='board']];
  const latest=new Map(),incomingById=new Map(),unconfirmed=new Map();
  const layout=$('layout'),snapshot=boardSnapshots.get(layout);
  const previous=snapshot?.owner===profile.id&&!localOnly?snapshot.boards:null;
  const boards=new Map(spaces.filter(r=>r.format==='board').map(r=>[r.id,{ids:new Set()}]));
  for(const e of all){
    const board=boards.get(e.room);
    if(board&&!e.private&&e.author!==profile.id){
      board.ids.add(e.id);
      const before=previous?.get(e.room);
      // On a phone the selected board can be hidden behind the room list.
      if(before&&(e.room!==here||(narrow.matches&&!inside))&&
         (before.change===e.id||!before.ids.has(e.id)))board.change=e.id;
    }
    latest.set(e.room,e);
    if(needsReport(e))unconfirmed.set(e.room,(unconfirmed.get(e.room)||0)+1);
    if(e.private&&e.author!==profile.id)incomingById.set(e.author,(incomingById.get(e.author)||0)+1);
  }
  if(localOnly)boardSnapshots.delete(layout);
  else boardSnapshots.set(layout,{owner:profile.id,boards});
  boardCue(layout,boards);
  for(const [group,filter]of buckets){
    const list=spaces.filter(r=>filter(r)&&r.name.toLocaleLowerCase().includes(needle));
    if(!list.length)continue;
    html+='<div class="bar">'+group+'</div>';
    for(const r of list){
      const last=latest.get(r.id);
      const unread=r.dm&&data?.private?Math.max(0,(incomingById.get(r.dm)||0)-(data.private.seen?.[r.dm]||0)):0;
      const hint=r.dm&&data?.private?.paused?.includes(r.dm)?'Incoming mail paused':unread?unread+' unread':last?(last.author===profile.id?'You · ':r.format==='board'&&last.parent?authorName(last)+' · ':'')+last.content:r.dm?'Start a private chat':r.format==='board'?'Post a topic':'Start the conversation';
      html+='<button class="tab" type="button" aria-current="'+(here===r.id)+'" data-act="open" data-key="'+esc(r.id)+'">'+img(r)+'<span class="fill"><span class="cut">'+esc(r.name)+'</span><span class="sub cut">'+(r.group?groupFormat(r.group)+' · ':'')+esc(hint)+'</span></span>'+(unread?'<span class="badge">'+unread+'</span>':boards.get(r.id)?.change?'<span class="board-new">New</span>':'')+'</button>';
      if(unconfirmed.has(r.id))html+=sharingButton(r,unconfirmed.get(r.id));
    }
  }
  if(needle){
    const found=all.filter(e=>e.content.toLocaleLowerCase().includes(needle)).sort((a,b)=>b.time-a.time).slice(0,50);
    html+='<div class="bar">Messages</div>'+(found.map(e=>'<button type="button" class="tab search-result" data-act="jump" data-key="'+esc(e.id)+'"><small class="cut">'+esc(authorName(e))+' · '+esc(spaces.find(r=>r.id===e.room)?.name)+'</small>'+esc(e.content.slice(0,112))+'</button>').join('')||'<p class="sub" style="padding:.64rem">No matching messages on this device.</p>');
  }else if(mode==='web'&&spaces.length){
    html+='<div class="bar">Connections</div>'+tab('new','Connect or exchange','Invitation or encrypted file','share');
  }
  if(mode==='desktop')html+='<div class="bar">Your group</div>'+tab('saved','Saved posts',data?.memory?data.memory.saved.length+' saved':'','save')+
    '<a class="tab button" href="./advanced.html" id="advanced"><span class="pic">'+ic('settings')+'</span><span class="fill">Advanced view<span class="sub">Feed, votes and network</span></span>'+ic('next')+'</a>';
  if(html!==lastList){
    // An incoming post changes the preview while the user may be choosing
    // a room by keyboard. Keep focus only on the exact same destination.
    const list=$('list'),active=document.activeElement;
    const keep=list.contains(active)&&['open','jump','check-sharing'].includes(active.dataset.act);
    list.innerHTML=html;lastList=html;
    if(keep){
      const choices=Array.from(list.querySelectorAll('[data-act]')).filter(el=>el.dataset.key===active.dataset.key);
      const pick=choices.find(el=>el.dataset.act===active.dataset.act)||
        (active.dataset.act==='check-sharing'&&choices.find(el=>el.dataset.act==='open'));
      pick?.focus({preventScroll:true});
    }
  }
}
function returnToList(){
  inside=false;paint();
  if(!narrow.matches||dialog.open)return;
  // The Back button just became hidden. Give keyboard navigation a stable
  // starting point, even when the current thread was filtered out.
  const currentRow=$('list').querySelector('[data-act="open"][aria-current="true"]');
  const target=currentRow||$('layout').querySelector('aside [data-act="new"]');
  target?.focus({preventScroll:true});
  target?.scrollIntoView({block:'nearest'});
}
function showThread(id,jump='',fromHistory=false){
  const room=spaces.find(r=>r.id===id);
  if(!room)return;
  if(mode==='web'&&room.peer)rememberRoom(room);
  if(room.group)storeSet(lastRoomKey,id);
  closeSheet();here=id;inside=true;selection=jump;
  if(narrow.matches&&!fromHistory&&history.state?.room!==id)history.pushState({room:id},'',location.href);
  paint(true);loadDraft();
  if(jump){
    const item=document.getElementById('post-'+jump);
    // A board topic contains all its replies. Center its own heading,
    // not a descendant several screens below the selected post.
    const target=item?.querySelector(':scope > .row,:scope > .topic-update')||item;
    target?.scrollIntoView({block:target.clientHeight>$('log').clientHeight?'start':'center'});
    item?.focus({preventScroll:true});
  }
}
window.addEventListener('popstate',e=>{
  if(!$('layout')||location.hash.startsWith('#join='))return;
  if(e.state?.room&&spaces.some(r=>r.id===e.state.room))showThread(e.state.room,'',true);
  else returnToList();
});
narrow.addEventListener('change',()=>{if($('layout'))paint();});
function authorName(e){
  const group=mode==='web'&&spaces.find(r=>r.id===e.room)?.group;
  return group?groupPerson(group,e.author):person(e.author);
}
const showCopyState=e=>mode==='web'&&e.author===profile.id;
const reportedLabel='Another copy reported';
// Derive this view from the existing local copy flags. Neither a connection,
// a file export nor the passage of time proves that another profile has a post.
const needsReport=e=>showCopyState(e)&&!book.hasCopy(e.room,e.id);
function sharingButton(r,count){
  const label=count+(count===1?' post':' posts')+' · No copy reported';
  return '<button type="button" class="sharing-hint" data-act="check-sharing" data-key="'+esc(r.id)+
    '" aria-label="'+esc(label+' · Check sharing in '+r.name)+'"><span>'+label+'</span>'+ic('next')+'</button>';
}
function checkSharing(id){
  if(mode!=='web'||!spaces.some(r=>r.id===id))return;
  sheet('Check sharing','<section id="sharing" class="stack" data-update-room="'+esc(id)+'">'+
    '<p id="sharing-room" class="break"></p><p id="sharing-help" class="sub"></p>'+
    '<p id="sharing-status" role="status"></p><div id="sharing-posts" class="stack tight"></div>'+
    button('more-copies','Show more','secondary')+button('close','Done','link')+'</section>');
  refreshSharing();
  groupFocus();
}
function refreshSharing(more=false){
  const panel=$('sharing');
  if(mode!=='web'||!dialog.open||!panel)return;
  const r=spaces.find(s=>s.id===panel.dataset.updateRoom);
  if(!r)return;
  const posts=rows(r.id).filter(needsReport);
  const limit=Number(panel.dataset.limit||12)+(more?12:0);
  panel.dataset.limit=limit;
  const title=r.name+(r.group?' · Group '+r.format:' · One to one');
  if($('sharing-room').textContent!==title)$('sharing-room').textContent=title;
  const help=posts.length?'These posts may have arrived. '+(r.group?
    'A post leaves this list as soon as one other member reports a copy. The third person may still need it.':
    'A post leaves this list when your contact’s profile reports a copy.')+
    ' Choose a post to find it. To share just that post, use Message options.':
    'A copy report doesn’t tell you who read a post or kept it.';
  if($('sharing-help').textContent!==help)$('sharing-help').textContent=help;
  const status=posts.length?'No copy reported · '+posts.length:'No posts waiting for a copy report.';
  if($('sharing-status').textContent!==status)$('sharing-status').textContent=status;
  const list=$('sharing-posts'),active=document.activeElement,keep=list.contains(active);
  const next=panel.querySelector('[data-act=more-copies]'),wasNext=next===active;
  const before=list.children.length;
  replaceIfChanged('sharing-posts',posts.slice(0,limit).map(e=>{
    const chars=Array.from(e.content);
    return '<button type="button" class="tab sharing-post" data-act="locate-copy" data-key="'+esc(e.id)+
    '"><span class="fill break"><small class="sub">'+esc(day(e.time)+' · '+clock(e.time))+
    '</small><bdi>'+esc(chars.slice(0,112).join(''))+(chars.length>112?'…':'')+'</bdi></span>'+ic('next')+'</button>';
  }).join(''));
  next.hidden=posts.length<=limit;
  let target;
  if(more)target=list.children[before];
  else if(keep&&!active.isConnected)target=Array.from(list.children).find(b=>b.dataset.key===active.dataset.key);
  else if(!wasNext||!next.hidden)return;
  if(target){
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'center'});
  }else{
    dialog.scrollTop=0;
    groupFocus();
  }
}
function locateCopy(id){
  const panel=$('sharing');
  if(mode!=='web'||!dialog.open||!panel)return;
  const event=all.find(e=>e.room===panel.dataset.updateRoom&&e.id===id);
  if(!event||!needsReport(event))return refreshSharing();
  showThread(event.room,event.id);
}
function copyState(e,prefix=''){
  // Reserve room for the longer label. Keep reports out of lastLog so a
  // background update never replaces a focused button or moves a thread.
  return '<span class="copy-line" data-size="'+prefix+reportedLabel+'"><span>'+prefix+'<span class="copy-state" data-copy-id="'+esc(e.id)+'"></span></span></span>';
}
function copyDetail(room,id){
  if(!book.hasCopy(room.id,id))return 'Saved here. No other profile has reported a copy yet. Your post may already have arrived.';
  return room.group?'At least one other approved profile in this group reported a copy. Others may still be waiting. This doesn’t tell you who read it or kept it.':
    'Your contact’s profile reported a copy. This doesn’t tell you whether they read it or still have it.';
}
function refreshCopyStates(room){
  for(const el of $('messages').querySelectorAll('.copy-state')){
    const label=book.hasCopy(room.id,el.dataset.copyId)?reportedLabel:'Saved here';
    if(el.textContent!==label)el.textContent=label;
  }
  const detail=$('copy-detail');
  if(detail?.dataset.room===room.id){
    const text=copyDetail(room,detail.dataset.copyId);
    if(detail.textContent!==text)detail.textContent=text;
  }
}
function ownTopic(id){
  return current()?.format==='board'&&all.find(e=>e.id===id&&e.room===here&&e.parent===null&&
    e.author===profile.id&&!e.private);
}
function topicForUpdate(event){
  if(localOnly||event.author!==profile.id||current()?.format!=='board'||event.private)return;
  if(event.parent===null)return event;
  const root=ownTopic(event.parent);
  if(root&&topicUpdate(root,[{event}]))return root;
}
function renderPost(e,board=false,depth=0,parent=null,update=null){
  const own=e.author===profile.id,via=e.status==='received'?'Received':e.status==='stored'?'Stored in mailbox':e.status==='delivered'?'Delivered':e.status==='expired'?'Expired':e.status==='queued'?'Queued':'';
  const showCopy=showCopyState(e);
  const author=own?'You':authorName(e);
  const prev=board?parent:e.parent&&all.find(p=>p.id===e.parent&&p.room===e.room);
  const more=iconBtn('post-actions','Message options','more',e.id,'more');
  const attr=' id="post-'+esc(e.id)+'" tabindex="-1"';
  if(board){
    const header=(post,menu)=>'<div class="row">'+avatar(post.author,own?profile.name:author)+
      '<span class="fill break"><b>'+esc(author)+'</b><small class="cut">'+esc(day(post.time))+' · '+esc(clock(post.time))+'</small>'+
      (showCopyState(post)?copyState(post):'')+'</span>'+menu+'</div>';
    const body=text=>{
      const [lead,...rest]=text.split('\n');
      return '<div class="body"><h3>'+esc(lead)+'</h3>'+esc(rest.join('\n'))+'</div>';
    };
    const context=depth>1&&prev?'<button type="button" class="branch-parent" data-act="jump" data-key="'+esc(prev.id)+'">'+ic('reply')+'<span class="cut">'+esc(authorName(prev))+' · '+esc(prev.content.slice(0,90))+'</span></button>':
      !depth&&e.parent?'<small class="sub">Earlier post unavailable</small>':'';
    const content=update?
      '<article class="topic-update" id="post-'+esc(update.id)+'" tabindex="-1">'+
      header(update,iconBtn('post-actions','Message options','more',update.id,'more'))+
      '<b class="update-label">Updated by the author</b>'+body(update.content.slice(topicUpdatePrefix.length).trim())+'</article>'+
      '<details class="original"><summary>Original topic</summary>'+header(e,more)+'<div class="body">'+esc(e.content)+'</div></details>':
      header(e,more)+context+(depth?'<div class="body">'+esc(e.content)+'</div>':body(e.content));
    const respond=button('reply','Reply','link','chat',e.id);
    const controls=own&&!depth&&e.parent===null&&!localOnly&&!e.private?
      '<div class="topic-actions">'+respond+button('update-topic','Update topic','link','',e.id)+'</div>':respond;
    return '<article'+attr+' data-depth="'+depth+'" class="'+(depth?'response':'topic')+'">'+content+
      controls+(depth?'</article>':'');
  }
  const time=esc(clock(e.time))+(via?' · '+esc(via):'');
  return '<article'+attr+' class="post '+(own?'mine':'')+(showCopy?' with-copy':'')+'">'+(own?'':avatar(e.author,author))+'<div style="min-width:0">'+
    (!own&&!current().dm&&!current().peer?'<div class="byline">'+esc(author)+'</div>':'')+
    '<div class="bubble">'+(e.parent?'<div class="quote">'+esc(prev?.content||'Earlier message unavailable')+'</div>':'')+esc(e.content)+'</div>'+referenceButton(e)+'<div class="post-info">'+(showCopy?copyState(e,time+' · '):time)+'</div></div>'+more+'</article>';
}
function focusedPost(){
  const active=document.activeElement,article=active?.closest('#messages article');
  if(!article||!here)return null;
  const {act,key}=active.dataset;
  if(active!==article&&!act)return null;
  return {layout:$('layout'),room:here,article:article.id,act,key};
}
function restorePostFocus(saved,reveal=false){
  if(!saved||saved.layout!==$('layout')||saved.room!==here||dialog.open)return;
  const article=$(saved.article);
  if(!article)return;
  const target=saved.act?Array.from(article.querySelectorAll('[data-act]')).find(el=>
    el.closest('article')===article&&el.dataset.act===saved.act&&el.dataset.key===saved.key):article;
  target?.focus({preventScroll:true});
  if(reveal)target?.scrollIntoView({block:'nearest'});
}
let renderedRoom;
const boardMarkup=new WeakMap();
// Reuse the same authenticated revision chosen for each visible headline.
// Originals and ordinary replies retain their exact signed text and IDs.
let topicVersions;
function replyText(event){
  const update=topicVersions.get(event);
  return update?update.content.slice(topicUpdatePrefix.length).trim():event.content;
}
function renderPosts(r,focus){
  topicVersions=new WeakMap();
  const posts=rows();
  const log=$('log'),end=log.scrollHeight-log.clientHeight-log.scrollTop<85;
  const messages=$('messages'),topics=[];
  let html='';
  if(!r)html=narrow.matches?'':emptyInvite();
  else if(!posts.length)html='<div class="empty"><span class="pic">'+ic(r.format)+'</span><h2>'+(r.format==='board'?'Start a topic':'Say hello')+'</h2><p>'+esc(blurb(r))+'.</p></div>';
  else if(r.format==='board'){
    const byId=new Map(posts.map(e=>[e.id,e]));
    for(const {root,replies} of conversationThreads(r.id,posts)){
      const update=topicUpdate(root,replies);
      if(update)topicVersions.set(root,update).set(update,update);
      let part=renderPost(root,true,0,null,update);
      for(const {event,depth} of replies)if(event!==update)part+=renderPost(event,true,depth,byId.get(event.parent));
      topics.push(part+'</article>');
    }
    html=topics.join('');
  }else{
    let last=0;
    for(const e of posts){if(!last||!sameDay(last,e.time))html+='<div class="divider">'+esc(day(e.time))+'</div>';html+=renderPost(e);last=e.time;}
  }
  const changed=lastLog!==html;
  const keep=changed&&focusedPost();
  // Only reuse a complete, identical run of previously rendered articles.
  // Reordering, late parents, changed names, edits and removals fall back
  // to the full renderer. Copy receipts stay live outside the markup.
  const sameView=changed&&lastLog&&renderedRoom===r?.id&&$('messages').firstElementChild?.matches('.topic,.divider');
  if(sameView&&r?.format==='chat'&&html.startsWith(lastLog)){
    $('messages').insertAdjacentHTML('beforeend',html.slice(lastLog.length));
  }else if(changed){
    const expanded=Array.from(messages.querySelectorAll('details.original[open]'),el=>el.parentElement.id);
    // A reply usually changes the first thread. Keep the untouched tail,
    // including its keyboard focus and expanded original topics.
    const previous=sameView&&topics.length&&boardMarkup.get(messages);
    let keepTail=0;
    if(previous&&previous.length===messages.childElementCount){
      while(keepTail<Math.min(previous.length,topics.length)&&
        previous[previous.length-1-keepTail]===topics[topics.length-1-keepTail])keepTail++;
    }
    if(keepTail){
      while(messages.childElementCount>keepTail)messages.firstElementChild.remove();
      messages.insertAdjacentHTML('afterbegin',topics.slice(0,-keepTail).join(''));
    }else messages.innerHTML=html;
    for(const id of expanded){const details=$(id)?.querySelector('details.original');if(details)details.open=true;}
    restorePostFocus(keep);
  }
  if(changed)boardMarkup.set(messages,topics);
  lastLog=html;renderedRoom=r?.id;
  if(mode==='web'&&r)refreshCopyStates(r);
  if(focus||(end&&!keep&&r?.format==='chat'&&(changed||mode!=='web')))log.scrollTop=r?.format==='chat'?log.scrollHeight:0;
}
// Browser serialization rewrites SVG and entities. Comparing against innerHTML
// would recreate buttons during a background refresh and drop keyboard focus.
const painted=new WeakMap();
function replaceIfChanged(id,html){
  const el=$(id);
  if(painted.get(el)===html)return;
  el.innerHTML=html;painted.set(el,html);
}
function paint(focus=false){
  if(!$('layout'))return;
  $('layout').classList.toggle('inside',inside);
  const r=current();
  renderList();
  const status=mode==='preview'?'Practice':mode==='web'?(links.size?([...links.values()].some(p=>!p.paused)?'Connected':'Reconnecting…'):'Saved on this device'):localOnly?'Offline copy':!data.online?'Offline':data.neighbours.length?'Connected':'Waiting for peers';
  const footer='<button class="tab" data-act="settings">'+avatar(profile.id)+'<span class="fill"><span class="cut">'+esc(profile.name)+'</span><span class="sub">'+status+'</span></span></button>'+iconBtn('appearance','Appearance','paint')+iconBtn('settings','Settings','settings');
  replaceIfChanged('me',footer);
  const head=iconBtn('back','Conversations','back','','back')+(r?img(r):'')+'<div class="fill"><h2 id="conversation-name" class="cut">'+esc(r?.name||'Conversations')+'</h2><div class="sub">'+(r?.dm||r?.peer&&links.has(r.peer)?ic('lock'):'')+'<span id="audience">'+esc(r?blurb(r):'Private by invitation')+'</span></div></div><div class="actions">'+iconBtn('appearance','Appearance','paint')+(r?iconBtn('info','Conversation details','info'):'')+'</div>';
  replaceIfChanged('title',head);
  let ribbon='';
  if(mode==='preview')ribbon='Try a message. Only you can see this example.'+button('end-demo','Leave example');
  else if(mode==='desktop'&&localOnly)ribbon='Saved copy. Draft here and reopen the desktop app to send.';
  else if(mode==='desktop'&&!data.online)ribbon=(data.linked||data.linking?'Group disconnected. Linked screens can still connect.':'Working offline. Posts will sync when you reconnect.')+button('online','Connect');
  else if(mode==='desktop'&&!data.neighbours.length)ribbon='No other members connected yet. Your posts stay here until you connect.';
  else if(r?.group)ribbon=groupRibbon(r.group);
  else if(r?.peer&&links.get(r.peer)?.paused)ribbon='Keep writing. Posts are saved here while the connection returns.';
  else if(r?.peer&&!links.has(r.peer))ribbon='<div class="ways">'+
    '<button type="button" class="primary" data-act="together" data-key="'+esc(r.peer)+'" aria-label="Connect together">'+ic('qr')+
    '<span>Connect<span class="extra"> together</span></span></button>'+
    '<button type="button" data-act="more-ways" aria-label="More ways"><span>More<span class="extra"> ways</span></span></button>'+
    (mode==='web'&&!DESKTOP?'<span id="helper-ribbon"></span>':'')+'</div>';
  else if(mode==='web'&&r?.peer){
    const pending=book.groups().find(g=>g.creator===r.peer&&(g.status==='offer'||g.status==='review'));
    if(pending)ribbon='Group invitation'+button('group-review','Review','','people',pending.id);
  }
  if(!DESKTOP&&mode==='web'&&(teamHost||helpers.hosting()))ribbon+=button('helper-open','Helping · Manage','','people');
  $('ribbon').hidden=!ribbon;
  replaceIfChanged('ribbon',ribbon);
  if(mode==='web'&&!DESKTOP){
    refreshHelperGuide(r);
    // A volunteer coming or going must not replace the button which
    // opened More ways. The native dialog needs it to return focus.
    if($('helper-ribbon'))refreshHelperRibbon();
    if(dialog.open){refreshHelperSetup();refreshHelpMenu();refreshHelperOptions();}
  }
  // Never let keystrokes continue into a different conversation after
  // navigation or removal of a room. A fresh selection is required.
  const composer=$('composer');
  if(composer.dataset.room!==here){
    const typing=composer.contains(document.activeElement);
    composer.dataset.room=here;
    if(typing){
      const title=$('conversation-name');
      title.tabIndex=-1;title.focus({preventScroll:true});
    }
    if(!r){$('write').value='';reply=null;}
  }
  composer.hidden=!r;
  if(r){
    const hint=!narrow.matches&&r.format==='chat'?'Enter sends · Shift + Enter adds a line':
      narrow.matches?'Enter adds a line · Tap Send':'Enter adds a line · Ctrl or ⌘ + Enter sends';
    if($('send-hint').textContent!==hint)$('send-hint').textContent=hint;
  }
  if(r){$('write').placeholder=$('write').dataset.update?'Write the full updated plan…':reply?'Write a reply…':r.format==='board'?'Start a topic…':r.dm?'Private message…':'Write a message…';}
  renderPosts(r,focus);
  if(mode==='web'){refreshContactDetails(r);refreshGroupReview();refreshSharing();showDraftState();}
  if(r)renderReply();
  sizeComposer();
  if(mode==='desktop'&&r?.dm&&(!narrow.matches||inside))markSeen(r);
}
function sizeComposer(){
  const el=$('write');if(!el)return;
  el.style.height='auto';el.style.height=el.scrollHeight+'px';
  const pending=mode==='web'&&book.postPending(here);
  $('post-status').hidden=!pending;
  // An existing topic can use all 2,000 characters. Prefill it intact and
  // explain the extra room needed for the update marker before permitting Send.
  const limit=$('update-limit');
  if(limit)limit.hidden=el.value.length<=el.maxLength;
  $('deliver').disabled=pending||!el.value.trim()||saving||localOnly||unavailableReply()||blockedUpdate();
}
const draftWrites=new WeakMap();
function showDraftState(){
  const badge=$('web-draft-status');
  if(!badge||mode!=='web')return;
  const d=drafts.get(here);
  let message='';
  if(!book.keepDrafts()){
    if(d?.text.trim())message='Draft only in this tab · Save in Settings';
  }else if(book.staleDraft(here)){
    message='Draft changed in another tab. Copy this text before reopening.';
  }else if(d){
    const saved=book.localDraft(here);
    // Enabling drafts in a different room doesn't save earlier text here.
    message=draftWrites.get(d)||(!d.text.trim()?'':saved?.text===d.text&&saved.parent===d.parent?
      'Draft saved here':'Draft only in this tab · Edit to save');
  }
  // One path to consent. Never enable device-wide storage just by typing.
  if(badge.textContent!==message){
    if(!book.keepDrafts()&&message){
      badge.innerHTML='Draft only in this tab · '+button('draft-settings','Save in Settings','link');
    }else badge.textContent=message;
  }
  badge.hidden=!message;
}
function saveWebDraft(){
  const room=here,d=drafts.get(room);
  if(!room||!d||d.template||d.text.length>2000||!book.keepDrafts())return showDraftState();
  if(d.text.trim())draftWrites.set(d,'Saving draft…');
  showDraftState();
  book.updateDraft(room,d.text,d.parent).then(()=>draftWrites.delete(d)).catch(()=>{
    draftWrites.set(d,(d.text?'Draft only in this tab.':'Couldn’t clear the saved draft.')+' Check other tabs and storage before closing.');
  }).finally(()=>{if(mode==='web'&&room===here&&d===drafts.get(room))showDraftState();});
}
function composerText(){
  const field=$('write');
  return field.dataset.update&&field.value?(topicUpdatePrefix+field.value):field.value;
}
function editMode(updating){
  const field=$('write');
  field.dataset.update=updating?'yes':'';
  field.maxLength=2000-(updating?topicUpdatePrefix.length:0);
}
function blockedUpdate(){
  const field=$('write');
  if(!field.dataset.update)return false;
  const topic=ownTopic(reply);
  return !topic||field.value.length>field.maxLength||drafts.get(here)?.template||
    field.value.trim()===replyText(topic).trim();
}
function beginTopicUpdate(id){
  if(!ownTopic(id)||localOnly)return;
  if($('write').value||reply)throw Error('Finish your draft or cancel the reply before updating this topic.');
  // Keep the starting text out of draft storage until the author edits it.
  closeSheet();
  drafts.set(here,{text:'',parent:id,template:true});
  loadDraft();
  $('write').focus();
  $('write').setSelectionRange(0,0);
}
function loadDraft(){
  const r=current();if(!r||!$('write'))return;
  const d=drafts.get(here)||(mode==='desktop'&&cacheEnabled&&!r.dm?storeGet(draftId()):null);
  reply=d?.parent||null;
  const text=d?.text??d?.content??'';
  const topic=reply&&ownTopic(reply);
  const updating=topic&&(d.template||text.startsWith(topicUpdatePrefix));
  editMode(updating);
  $('write').value=updating?text.slice(topicUpdatePrefix.length):text;
  if(mode==='web')showDraftState();
  renderReply();
  $('write').placeholder=$('write').dataset.update?'Write the full updated plan…':reply?'Write a reply…':r.format==='board'?'Start a topic…':r.dm?'Private message…':'Write a message…';
  sizeComposer();
}
// A missing parent can mean a mute on another screen, expiry, or an
// incomplete offline copy. Keep the draft attached until its writer decides.
function replyTarget(){return reply&&all.find(e=>e.id===reply&&e.room===here&&!e.private);}
function unavailableReply(){return !!reply&&!replyTarget();}
function setReply(parent){
  if(parent&&!all.some(e=>e.id===parent&&e.room===here&&!e.private))
    throw Error('That message is no longer available.');
  closeSheet();
  if(reply!==parent){
    reply=parent;drafts.set(here,{text:$('write').value,parent});
    if(mode==='desktop')cacheDraft();
    if(mode==='web')saveWebDraft();
    loadDraft();
  }
  $('write').focus();
}
function chooseReply(parent){
  if(drafts.get(here)?.template){
    drafts.delete(here);reply=null;
    loadDraft();
  }
  const text=$('write').value;
  if(!reply||parent===reply||!text.trim())return setReply(parent);
  const to=parent&&all.find(e=>e.room===here&&e.id===parent&&!e.private);
  if(parent&&!to)throw Error('That message is no longer available.');
  const kind=current().format==='board'?'topic':'message';
  const state={parent,previous:reply,room:here,owner:profile.id,text};
  sheet(to?'Move your reply?':'Use your draft as a new '+kind+'?',
    '<p>Your text will stay in the writing box. Nothing will be sent.</p>'+
    (to?'<p class="help break">Reply to <bdi>'+esc(authorName(to))+'</bdi> · '+esc(replyText(to).slice(0,120))+'</p>':
      '<p class="sub break">It will no longer be a reply in <bdi>'+esc(current().name)+'</bdi>.</p>')+
    button('keep-reply',$('write').dataset.update?'Keep updating':'Keep replying','primary')+
    button('change-reply',to?'Reply here instead':'Use as new '+kind,'secondary'));
  for(const el of dialog.querySelectorAll('[data-act=keep-reply],[data-act=change-reply]'))reviews.set(el,state);
}
function decideReply(state,change){
  if(!state||!dialog.open||reviews.get(dialog.querySelector('[data-act=change-reply]'))!==state)return;
  if(state.room!==here||state.owner!==profile.id||state.previous!==reply||state.text!==$('write').value)
    throw Error('This draft changed. Close this window and check the conversation.');
  if(change)return setReply(state.parent);
  closeSheet();$('write').focus();
}
function renderReply(){
  const el=$('replying'),e=replyTarget();
  el.hidden=!reply;
  const updating=$('write').dataset.update;
  const marker=reply?(e?(updating?'updating:':'shown:'):'missing:')+reply:'';
  const version=topicVersions.get(e)?.id||'';
  if(updating&&drafts.get(here)?.template){
    const plan=e?replyText(e):'';
    if($('write').value!==plan)$('write').value=plan;
  }
  if(el.dataset.target===marker){
    if(e&&el.dataset.version!==version){
      el.dataset.version=version;
      el.querySelector('.cut').textContent=replyText(e);
    }
    return;
  }
  el.dataset.target=marker;
  el.dataset.version=version;
  el.innerHTML=!reply?'':'<div class="fill">'+(e?
    '<b>'+(updating?'Updating topic':'Reply to '+esc(authorName(e)))+'</b><span class="cut">'+esc(replyText(e))+'</span>'+
    (updating?'<span id="update-limit" hidden>Shorten to '+$('write').maxLength+' characters to save or send.</span>':''):
    '<b>Reply unavailable</b><span class="sub"> Cancel the reply to use your text as a new '+(current()?.format==='board'?'topic':'message')+'.</span>')+
    '</div>'+iconBtn('cancel-reply',updating?'Cancel update':'Cancel reply','close');
}
async function sendMessage(){
  if(saving||localOnly||!current()||unavailableReply()||(mode==='web'&&book.postPending(here)))return;
  const originalDraft=drafts.get(here);
  if(!$('write').value.trim()||blockedUpdate())return;
  const text=composerText().trim();
  const r=current(),parent=reply,author=profile.id,startedIn=mode;
  saving=true;sizeComposer();
  try{
    if(mode==='preview')preview.push({id:'p'+preview.length,room:here,content:text,time:Date.now(),parent,author:profile.id});
    else if(mode==='web'&&r.group)await book.postGroup(r.id,text,parent);
    else if(mode==='web')await book.post(r.peer,r.format,text,parent);
    else if(r.dm)await api('dm',{to:r.dm,content:text});
    else await api('post',{room:r.id,content:text,parent});
    if(profile?.id!==author||startedIn!==mode)return;
    const latest=drafts.get(r.id);
    if(latest===originalDraft&&latest?.text.trim()===text&&latest.parent===parent)drafts.delete(r.id);
    if(mode==='desktop'&&!r.dm&&cacheEnabled&&!drafts.has(r.id)){
      const row=storeGet(draftId(r.id));
      if(row?.content?.trim()===text&&row.parent===parent)storeSet(draftId(r.id),null);
    }
    if(here===r.id)loadDraft();
    if(mode==='web')showBook();
    if(mode==='desktop')await refreshDesktop();
    if(here===r.id)paint(true);
  }finally{saving=false;sizeComposer();}
}
