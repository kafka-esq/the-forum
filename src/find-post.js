// Only a missing entry in this group's own history can start a recovery.
// The standalone signed file checker never enters this flow.
function missingPosts(){
  if(!canProtect())return [];
  const hidden=new Set(data.memory.hidden.map(e=>e.id));
  const muted=new Set(data.memory.muted.map(e=>e.room+'/'+e.author));
  return data.memory.expired.concat(data.missingReplies||[])
    .filter(e=>!hidden.has(e.id)&&!muted.has(e.room+'/'+e.author));
}
function postDetails(e,withName=true){
  const space=data.rooms.find(r=>r.id===e.room);
  const date=new Date(e.time);
  return [...(withName?[person(e.author)]:[]),space?.name,date.toLocaleDateString(),
    date.toLocaleTimeString(),(e.reply?'Reply ':'Post ')+e.id.slice(0,10)].join(' · ');
}
async function openMissingPosts(){
  const panel=$('saved-posts')||$('post-finder');
  if(!panel||!dialog.open)return;
  await refreshDesktop();
  if(panel.isConnected&&dialog.open&&canProtect())listMissingPosts();
}
const missingLists=new WeakMap();
function listMissingPosts(){
  if(!canProtect())return;
  const cards=missingPosts().sort((a,b)=>b.time-a.time);
  protectionSheet('Missing posts',
    '<div id="missing-posts" class="stack">'+
    (cards.length?'<p class="sub">Posts and replies can expire on this computer. Choose one to ask for a copy or restore a file.</p>'+
      '<label>Find by person, space or post ID<input type="search" id="missing-search" autocomplete="off"></label>'+
      '<div id="missing-list" class="stack tight"></div>':'<p>There are no missing posts to show.</p>')+
    button('saved','Saved posts','link','back')+'</div>');
  missingLists.set($('missing-posts'),new Set(cards.map(e=>e.id)));
  if(!cards.length)return;
  const input=$('missing-search'),list=$('missing-list');
  function draw(){
    const id=input.value.trim(),query=id.toLocaleLowerCase();
    const matches=cards.filter(e=>e.id.includes(id)||person(e.author).toLocaleLowerCase().includes(query)||
      data.rooms.find(r=>r.id===e.room)?.name.toLocaleLowerCase().includes(query));
    list.innerHTML=matches.length?'':'<p role="status">No matching posts.</p>';
    let start=0;
    function more(){
      const batch=matches.slice(start,start+30);
      list.insertAdjacentHTML('beforeend',batch.map(e=>tab('find-post',person(e.author),postDetails(e,false),'search',e.id)).join(''));
      if(start)list.children[start].focus();
      start+=batch.length;
      if(start<matches.length){
        list.insertAdjacentHTML('beforeend','<button type="button" class="secondary">Show more</button>');
        list.lastElementChild.onclick=e=>{e.currentTarget.remove();more();};
      }
    }
    more();
  }
  input.oninput=draw;
  draw();
}

// Tie each choice to a specific panel, account, access token and missing
// post. Dropping the panel also releases the checked file.
const postFinders=new WeakMap();
function validRecovery(state){
  if(!canProtect()||profile.id!==state.me||lock!==state.access)return false;
  const {id,room,author}=state.post;
  return data.rooms.some(r=>r.id===room&&r.members.includes(author)&&r.members.includes(state.me))&&
    !data.memory.hidden.some(e=>e.id===id)&&!data.memory.muted.some(m=>m.room===room&&m.author===author);
}
function samePost(a,b){
  return a.id===b.id&&a.room===b.room&&a.author===b.author&&a.time===b.time;
}
function recoverySheet(title,post,body,action='',event=null){
  protectionSheet(title,'<div id="post-finder" class="stack break">'+
    '<p class="sub">'+esc(postDetails(post))+'</p>'+body+'</div>');
  postFinders.set($('post-finder'),{post,action,event,me:profile.id,access:lock});
}
function askOption(id){
  return data.online&&data.neighbours.length?button('ask-copy','Ask the group','primary','people',id):
    '<p class="help">'+(data.online?'No other members are connected yet.':'Connect to the group in Settings to ask for a copy.')+'</p>';
}
function findPost(id,status=''){
  const post=missingPosts().find(e=>e.id===id);
  if(!post)return listMissingPosts();
  recoverySheet('Find this post',post,
    '<details><summary>Post ID</summary><code class="code">'+esc(id)+'</code></details>'+
    '<p id="recovery-status" role="status" class="help" '+(status?'':'hidden')+'>'+esc(status)+'</p>'+
    '<div class="stack" id="ask-option">'+askOption(id)+'</div>'+
    button('ask-member','Ask one person privately','secondary','lock',id)+
    '<hr><label>Use a signed post file<input id="recover-file" type="file" accept=".json,application/json"></label>'+
    '<p class="sub">Choose a JSON file up to 16 KiB. This browser checks it before you decide whether to restore the post.</p>'+
    button('missing-posts','Missing posts','link','back'));
  const input=$('recover-file');
  input.onchange=()=>handle(async()=>{
    const file=input.files[0];
    if(!file)return;
    const active=()=>dialog.open&&input.isConnected;
    input.disabled=true;$('problem').hidden=true;
    const status=$('recovery-status');
    status.hidden=false;status.textContent='Checking on this device…';
    try{
      if(!file.size||file.size>recordLimit)throw Error('Choose a signed post file up to 16 KiB.');
      const event=await readRecord(new Uint8Array(await file.arrayBuffer()));
      if(!active())return;
      if(!samePost(event,post))throw Error('This file belongs to a different post. Choose the signed copy of this post.');
      await refreshDesktop();
      if(!active())return;
      recoverySheet('Restore this post?',post,
        '<p id="recovery-status" role="status">The signature matches this missing post.</p>'+
        '<details><summary>Show signed text</summary><pre id="recover-text" dir="auto"><span>'+readableRecord(event.content)+'</span></pre></details>'+
        '<p class="notice">This adds one post to <b>'+esc(profile.name)+'’s</b> history on the computer. All group members can receive it when connected, including after you reconnect.</p>'+
        '<p class="sub">'+(event.parent?'The app can also ask peers for earlier posts in this thread.':'This file contains no replies.')+' The usual expiry rules apply.</p>'+
        button('confirm-recover','Restore and share with group','primary')+button('find-post','Cancel','link','',id),
        'confirm-recover',event);
    }catch(error){
      if(!active())return;
      input.value='';input.disabled=false;status.textContent='Nothing was restored.';
      throw error;
    }
  });
}
function reviewCopy(id){
  const post=missingPosts().find(e=>e.id===id);
  if(!post)return listMissingPosts();
  recoverySheet('Ask for this thread?',post,
    '<p>Ask connected members for missing posts and replies in this thread. Returned posts can sync to the group.</p>'+
    '<p class="notice">The request can travel through other group members. They may see which posts you’re looking for.</p>'+
    button('confirm-copy','Ask for this thread','primary','people')+button('find-post','Cancel','link','',id),
    'confirm-copy');
}
async function confirmRecovery(action){
  const panel=$('post-finder'),state=postFinders.get(panel);
  if(!state||state.action!==action||!dialog.open)return;
  const active=()=>dialog.open&&panel.isConnected&&validRecovery(state);
  const {post,event}=state;
  await refreshDesktop();
  if(!active())return;
  const id=post.id;
  if(!missingPosts().some(e=>samePost(e,post)))return listMissingPosts();
  if(!event&&(!data.online||!data.neighbours.length))return findPost(id);
  let result;
  try{
    result=event?await api('recover-post',{id,event,confirm:true}):await api('memory',{action:'recall',id});
  }catch(error){
    if(!active())return;
    await refreshDesktop();
    if(active())throw error;
    return;
  }
  if(!active())return;
  await refreshDesktop();
  // An actual copy in history, including one restored on another screen,
  // replaces this panel during refresh. An acknowledgment alone never does.
  if(active())findPost(id,event?'The post hasn’t appeared yet. Check your history before trying again.':
    result.requested&&result.neighbours?'No copy back yet. You can wait here, try later or use a file.':
      'No request went out. Check your group connection.');
}
function syncPostFinder(){
  if(!dialog.open)return;
  const panel=$('post-finder'),state=postFinders.get(panel);
  const list=$('missing-posts');
  if(list){
    const previous=missingLists.get(list),current=missingPosts();
    if(previous?.size===current.length&&current.every(e=>previous.has(e.id)))return;
    const before=$('missing-search')?.value;
    const typing=document.activeElement===$('missing-search');
    listMissingPosts();
    if(before&&$('missing-search')){
      $('missing-search').value=before;
      $('missing-search').oninput();
    }
    if(typing)$('missing-search')?.focus();
    return;
  }
  if(!state)return;
  const {post}=state;
  if(validRecovery(state)){
    if(all.some(e=>!e.private&&samePost(e,post))){
      if(state.action!=='restored')recoverySheet('Post available',post,
        '<p role="status" id="recovery-status">This post is back in your group history.</p>'+
        button('jump','Open post','primary','next',post.id)+button('close','Done','link'),'restored');
      return;
    }
    if(state.action!=='restored'&&missingPosts().some(e=>samePost(e,post))){
      if(!requestCurrent(state))return findPost(post.id,'Your private conversation changed. Check it before asking again.');
      const option=$('ask-option'),html=askOption(post.id);
      if(option&&option.innerHTML!==html)option.innerHTML=html;
      return;
    }
  }
  closeSheet();$('sheet-body').replaceChildren();
}
dialog.addEventListener('close',()=>{
  if(!dialog.open&&($('post-finder')||$('missing-posts')))$('sheet-body').replaceChildren();
});
