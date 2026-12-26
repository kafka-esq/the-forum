// No inferred holders. This is a deliberate private message to one person.
// The server recomputes the text, last request and visibility at commit.
function askMember(id){
  const post=missingPosts().find(e=>e.id===id);
  if(!post)return listMissingPosts();
  recoverySheet('Ask one person',post,
    '<p>Who might remember this? Choose someone to review a private request. Nobody has been contacted.</p>'+
    '<label>Find a member<input type="search" id="member-search" autocomplete="off"></label>'+
    '<div id="member-list" class="stack tight"></div>'+
    button('find-post','Cancel','link','',id),'ask-member');
  const search=$('member-search'),list=$('member-list');
  function draw(){
    const query=search.value.trim();
    const matches=members.filter(m=>m.id!==profile.id&&m.box&&
      (m.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())||m.id.includes(query)));
    list.innerHTML=matches.length?'':'<p role="status">No matching members.</p>';
    let start=0;
    function more(){
      const paused=new Set(data.private.paused);
      list.insertAdjacentHTML('beforeend',matches.slice(start,start+24).map(m=>
        tab('choose-member',m.name,(paused.has(m.id)?'Incoming mail paused · ':'')+'Key ending '+m.id.slice(-8),'lock',m.id)).join(''));
      if(start)list.children[start].focus();
      start+=24;
      if(start<matches.length){
        list.insertAdjacentHTML('beforeend','<button type="button" class="secondary">Show more</button>');
        list.lastElementChild.onclick=e=>{e.currentTarget.remove();more();};
      }
    }
    more();
  }
  search.oninput=draw;
  draw();
}
function privateRequest(post,to){
  const room=data.rooms.find(r=>r.id===post.room);
  if(to===profile.id||!room?.members.includes(to)||!spaces.some(r=>r.dm===to))return;
  const content=postRequestText(post,room.name,person(post.author));
  const last=lastPostRequest(data.private.messages,profile.id,to,post.id);
  return {to,content,previous:last?.id??null,pending:['queued','stored'].includes(last?.status),
    paused:data.private.paused.includes(to)};
}
function reviewMember(to){
  const panel=$('post-finder'),current=postFinders.get(panel);
  if(!dialog.open||current?.action!=='ask-member'||!validRecovery(current))return;
  const {post}=current,request=privateRequest(post,to);
  if(!request)return;
  const {content,previous,paused,pending}=request;
  const notice=paused?'Incoming mail from this person is paused. Choose someone else or review your settings.':
    pending?'You already have a request waiting for delivery.':previous?'You asked before. Check your private conversation before asking again.':'';
  recoverySheet('Private request',post,
    '<div class="stack tight"><b>To <bdi>'+esc(person(to))+'</bdi> only</b>'+
    '<details><summary>Key ending '+esc(to.slice(-8))+'</summary><code class="code" dir="ltr">'+esc(to)+'</code></details></div>'+
    (notice?'<p role="status" class="notice">'+notice+'</p>':'')+
    (paused||pending?'':'<div class="bubble" id="request-text">'+esc(content)+'</div>'+
      '<p class="sub">This stays in both private histories after delivery. Mailboxes can see who exchanged messages and when. If offline, your computer will try when it reconnects.</p>'+
      button('send-request',previous?'Ask again privately':'Send private request','primary','lock'))+
    (previous?button('open','View private conversation','secondary','chat','dm:'+to):'')+
    button('ask-member','Choose someone else','link','back',post.id)+
    button('find-post','Cancel','link','',post.id),'send-request');
  postFinders.get($('post-finder')).request=request;
}
function requestCurrent(state){
  const r=state.request;
  if(!r)return true;
  const current=privateRequest(state.post,r.to);
  return !!current&&['content','previous','paused','pending'].every(k=>current[k]===r[k]);
}
async function sendPostRequest(){
  const panel=$('post-finder'),state=postFinders.get(panel);
  if(state?.action!=='send-request'||!dialog.open||state.busy)return;
  const {post,request:{to,content,previous,paused,pending}}=state;
  const active=()=>dialog.open&&panel.isConnected&&validRecovery(state);
  if(pending||paused||!active())return;
  state.busy=true;
  try{
    await refreshDesktop();
    if(!active()||!requestCurrent(state)||!missingPosts().some(e=>samePost(e,post)))return;
    await api('request-post',{id:post.id,to,content,previous,confirm:true});
    if(!active())return;
    protectionSheet('Private request saved',
      '<p role="status">Check your conversation with <bdi>'+esc(person(to))+'</bdi> for delivery. They can choose whether to help.</p>'+
      '<p class="sub">If you get a signed file, return to Saved posts → Missing posts to check it.</p>'+
      button('open','View private conversation','primary','chat','dm:'+to)+button('close','Done','link'));
    await refreshDesktop();
  }catch{
    if(active()){
      await refreshDesktop();
      if(active())throw Error('Check your private conversation before trying again.');
    }
  }finally{state.busy=false;}
}

// The sender can write any text they like. Only the ID can be used as a
// search term. No remote lookup, acknowledgement of custody or auto-reply.
function referenceButton(e){
  return e.private&&e.author!==profile.id&&requestedPostId(e.content)?
    button('locate-post','Find requested post','link break','search',e.id):'';
}
function visibleRequestedPost(message){
  if(!canProtect()||!current()?.dm)return;
  const item=data.private.messages.find(m=>m.id===message&&m.to===profile.id&&m.from===current().dm);
  const id=requestedPostId(item?.content);
  if(!id)return;
  const byId=new Map(all.filter(e=>!e.private&&e.signature).map(e=>[e.id,e]));
  const event=byId.get(id);
  if(!event)return;
  let root=event;
  const seen=new Set([event.id]);
  while(root.parent){
    root=byId.get(root.parent);
    if(!root||root.room!==event.room||seen.has(root.id))return;
    seen.add(root.id);
  }
  if(data.memory.feed.some(e=>e.id===root.id))return event;
}
async function locatePost(message){
  const access=lock,dm=here;
  await refreshDesktop();
  if(access!==lock||here!==dm||!canProtect()||dialog.open)return;
  const e=visibleRequestedPost(message);
  if(!e)return protectionSheet('No visible copy',
    '<p>This post wasn’t found in your visible group history. No request or reply was sent.</p>'+button('close','Done','primary'));
  protectionSheet('Found in your history',
    '<div id="local-result" class="stack break" data-key="'+esc(message)+'">'+
    '<p>'+esc(postDetails({...e,reply:!!e.parent}))+'</p>'+
    '<p class="sub">Nothing has been sent. Check the original conversation first. If you choose to help, use Message options → Keep a signed copy.</p>'+
    button('jump','Open post','primary','next',e.id)+button('close','Cancel','link')+'</div>');
}
function syncLocalResult(){
  const result=$('local-result');
  if(result&&(!dialog.open||!visibleRequestedPost(result.dataset.key))){
    closeSheet();$('sheet-body').replaceChildren();
  }
}
dialog.addEventListener('close',()=>{if(!dialog.open&&$('local-result'))$('sheet-body').replaceChildren();});
