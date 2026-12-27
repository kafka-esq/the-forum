// Public subscriptions live independently of conversations, contacts and
// keys. One transaction compares revisions and saves a whole verified batch.
function openWebsiteLibrary(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('the-forum-website-boards-v1',1);
    request.onupgradeneeded=()=>{
      request.result.createObjectStore('boards',{keyPath:'origin'});
      request.result.createObjectStore('sizes',{keyPath:'origin'});
    };
    request.onsuccess=()=>{
      const db=request.result;
      db.onversionchange=()=>db.close();
      resolve(db);
    };
    request.onerror=()=>reject(Error('Allow local storage to follow public boards.'));
  });
}
function websiteLibrary(db,signal,prior,next){
  signal.throwIfAborted();
  const write=!!(prior||next);
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['boards','sizes'],write?'readwrite':'readonly');
    const rows=tx.objectStore('boards'),sizes=tx.objectStore('sizes');
    let result,problem;
    const abort=()=>{try{tx.abort();}catch{}};
    signal.addEventListener('abort',abort,{once:true});
    tx.onabort=()=>{
      signal.removeEventListener('abort',abort);
      reject(problem||Error('Couldn’t save the change. Check the space on this device.'));
    };
    tx.oncomplete=()=>{
      signal.removeEventListener('abort',abort);
      resolve(result);
    };
    if(!write){
      rows.getAll().onsuccess=e=>{result=e.target.result;};
      return;
    }
    const origin=(prior||next).origin;
    sizes.getAll().onsuccess=e=>{
      try{
        const all=e.target.result,old=all.find(b=>b.origin===origin);
        if(old?.revision!==prior?.revision||!!old!==!!prior)
          throw Error('This list changed in another tab. Close and reopen Website boards.');
        if(!next){rows.delete(origin);sizes.delete(origin);return;}
        const size=feedSize(next),rest=all.filter(b=>b!==old);
        if(rest.reduce((n,b)=>n+b.size,size)>32*1024*1024||
           rest.reduce((n,b)=>n+b.count,next.posts.length)>20000||rest.length>=100)
          throw Error('The reader holds up to 100 boards, 20,000 posts or 32 MiB. Remove a board to make space.');
        sizes.put({origin,revision:next.revision,size,count:next.posts.length});
        if(prior)rows.put(next);else rows.add(next);
      }catch(err){problem=err;abort();}
    };
  });
}

// A local reading list. Only Preview or Refresh makes a network request.
// Writing happens in a separate tab on the original site with its own keys.
async function websiteBoards(){
  if(dialog.open&&$('website-boards'))return;
  sheet('Website boards','<div id="website-boards" class="stack break"><p id="boards-status" role="status">Opening saved boards…</p></div>');
  const panel=$('website-boards'),controller=new AbortController(),{signal}=controller;
  let db,busy=false,boards=[],broken=[],filter='',query='',limit=20,items=[],failures=new Set();
  const live=()=>!signal.aborted&&dialog.open&&panel.isConnected&&mode==='web';
  let changes;
  try{changes=new BroadcastChannel('the-forum-website-boards-v1');}catch{}
  function stop(){
    controller.abort();watch.disconnect();db?.close();changes?.close();
    panel.remove();
  }
  function invalidate(){
    if(!live())return;
    closeSheet();stop();
    toast('Your list changed in another tab. Reopen Website boards.');
  }
  if(changes)changes.onmessage=invalidate;
  const watch=new MutationObserver(()=>{if(!live())stop();});
  watch.observe($('sheet-body'),{childList:true});
  watch.observe(dialog,{attributes:true,attributeFilter:['open']});
  window.addEventListener('pagehide',()=>{if(live())closeSheet();stop();},{signal});
  const act=(id,text,style='secondary',icon='')=>'<button type="button" id="boards-'+id+'" class="'+style+'">'+
    (icon?ic(icon):'')+text+'</button>';
  const label=b=>'<div class="stack tight boards-name"><strong><bdi>'+esc(b.title)+'</bdi></strong><span class="sub" dir="ltr">'+esc(b.origin)+'</span></div>';
  const back=()=>act('back','Back to boards','link','back');
  const count=(n,noun)=>n+' '+noun+(n===1?'':'s');
  const posted=row=>'<span class="sub"><bdi>'+esc(row.name)+'</bdi> · '+esc(day(row.event.time))+'</span>';
  const checked=b=>'Checked '+esc(day(b.checked))+' · '+esc(clock(b.checked));
  function screen(html,message=''){
    if(!live())return;
    panel.innerHTML='<p id="boards-status" role="status" class="sub">'+esc(message)+'</p><p class="notice" role="alert" id="boards-error" hidden></p>'+html;
    dialog.scrollTop=0;
    $('sheet-title').tabIndex=-1;$('sheet-title').focus({preventScroll:true});
    if($('boards-back'))$('boards-back').onclick=()=>list();
  }
  function problem(message){
    if(!live())return;
    const error=$('boards-error');
    if(!error)return fail(Error(message));
    error.hidden=false;error.textContent=message;
    error.scrollIntoView({block:'nearest'});
  }
  async function perform(message,fn){
    if(!live()||busy)return;
    busy=true;
    const status=$('boards-status');
    status.textContent=message;
    if($('boards-error'))$('boards-error').hidden=true;
    const controls=Array.from(panel.querySelectorAll('button,input,select'));
    for(const el of controls)el.disabled=true;
    try{await fn();}
    catch(error){
      if(live()){
        if(!panel.querySelector('#boards-error'))screen('');
        status.textContent='';
        problem(error.message||'Couldn’t open this board.');
      }
    }finally{
      for(const el of controls)el.disabled=false;
      busy=false;
    }
  }
  function follow(){
    screen(back()+'<form id="boards-form" class="stack">'+
      '<label>Public board address<input id="boards-url" type="url" inputmode="url" placeholder="https://board.example.org" autocomplete="off" spellcheck="false" autocapitalize="off" required></label>'+
      '<p class="sub">Use the address from “Follow this board” on the original website. Never paste a private invite or code.</p>'+
      '<p class="sub">Preview contacts the site directly. Its operator can see your network address and may see where you opened The Forum.</p>'+
      '<button class="primary" type="submit" id="boards-preview">Preview board</button></form>');
    $('boards-url').focus();
    $('boards-form').onsubmit=e=>{
      e.preventDefault();
      const url=$('boards-url').value;
      perform('Checking the site and its signed posts…',async()=>{
        const origin=boardOrigin(url);
        if([...boards,...broken].some(b=>b.origin===origin))throw Error('You already follow this address. Go back to your boards to refresh it.');
        const board=await readBoard(origin,null,{signal});
        if(!live())return;
        screen(back()+label(board)+'<p>'+count(board.posts.length,'public post')+(board.restricted?' · Approved writers only':'')+'</p>'+
          '<p>Follow this site and keep its public posts on this device for offline reading?</p>'+
          '<p class="sub">Anyone using this browser profile can see the list and saved posts. These stay separate from your private conversations and profile backup. Refresh when you want to check for new posts.</p>'+
          act('confirm','Follow this board','primary','add')+act('different','Use another address','link'));
        $('boards-different').onclick=follow;
        $('boards-confirm').onclick=()=>perform('Saving…',async()=>{
          await websiteLibrary(db,signal,null,board);
          if(!live())return;
          changes?.postMessage('changed');
          boards.push(board);filter=query='';limit=20;
          list('Board saved on this device.');
        });
      });
    };
  }
  function manage(){
    const entries=[...boards,...broken];
    screen(back()+'<p class="sub">Your list and the public posts saved with it belong to this browser.</p>'+
      entries.map(b=>'<section class="boards-subscription stack tight">'+label(b)+
        (b.posts?'<p class="sub">'+checked(b)+' · '+count(b.posts.length,'post')+'</p>':'<p>Saved posts couldn’t be verified.</p>')+
        '<button type="button" class="boards-remove danger">Remove board</button></section>').join(''));
    panel.querySelectorAll('.boards-remove').forEach((btn,i)=>btn.onclick=()=>{
      const board=entries[i];
      screen(label(board)+'<p>Remove this board and its saved posts from this browser? The original website keeps its posts and your identity there.</p>'+
        act('forget','Remove from this browser','primary')+act('cancel','Cancel','link'));
      $('boards-cancel').onclick=manage;
      $('boards-forget').onclick=()=>perform('Removing…',async()=>{
        await websiteLibrary(db,signal,board,null);
        if(!live())return;
        changes?.postMessage('changed');
        boards=boards.filter(b=>b!==board);broken=broken.filter(b=>b!==board);
        failures.delete(board.origin);filter=query='';list('Board removed.');
      });
    });
  }
  function refresh(){
    perform('Checking public boards…',async()=>{
      const errors=[],queue=boards.map((board,i)=>({board,i}));let added=0;
      async function worker(){
        while(queue.length&&live()){
          const {board,i}=queue.shift();
          try{
            // Recheck before each request, including queued sites. A sleeping
            // tab may have missed the other tab's removal announcement.
            const current=await new Promise((resolve,reject)=>{
              const tx=db.transaction('sizes');
              const req=tx.objectStore('sizes').get(board.origin);
              tx.onabort=()=>reject(tx.error);
              tx.oncomplete=()=>resolve(req.result);
            });
            if(!live())return;
            if(!current||current.revision!==board.revision){invalidate();return;}
            const next=await readBoard(board.origin,board,{signal});
            if(!live())return;
            await websiteLibrary(db,signal,board,next);
            boards[i]=next;added+=next.posts.length-board.posts.length;failures.delete(board.origin);
          }catch(e){errors.push(board.origin);failures.add(board.origin);}
        }
      }
      await Promise.all([worker(),worker(),worker()]);
      if(!live())return;
      list(added?count(added,'new post')+' saved.':errors.length?'Saved copies are still available.':'Up to date.');
      if(errors.length)problem('Couldn’t update '+errors.join(', ')+'. Check the connection and original site. Your last verified posts are still here.');
    });
  }
  function thread(item,index){
    const {board,index:authors,root,replies}=item;
    const posts=[{event:root,depth:0},...replies];
    screen(back()+label(board)+'<p class="sub">'+checked(board)+' · Public. Replies open on the original site in a new tab. '+(board.restricted?'Only approved writers can post.':'')+'</p>'+
      '<div id="boards-posts"></div>'+act('more-posts','More replies')+act('return','Back to boards','link','back'));
    const go=()=>{list();panel.querySelectorAll('.boards-open')[index]?.focus();};
    $('boards-back').onclick=$('boards-return').onclick=go;
    let shown=0;
    const more=()=>{
      const chunk=posts.slice(shown,shown+40);
      $('boards-posts').insertAdjacentHTML('beforeend',chunk.map(({event,depth})=>{
        const parent=authors.get(event.parent);
        const url=board.origin+'/#reply='+board.room+'.'+event.id;
        return '<article class="boards-post stack tight" style="--indent:'+Math.min(depth,3)+'">'+
          posted(authors.get(event.id))+
          (parent?'<p class="sub boards-parent">↳ <bdi>'+esc(parent.name)+'</bdi> · <bdi>'+esc(parent.event.content.slice(0,100))+'</bdi></p>':'')+
          '<p class="boards-text" dir="auto">'+esc(event.content)+'</p>'+
          '<a class="button link boards-reply" href="'+esc(url)+'" rel="noopener noreferrer" referrerpolicy="no-referrer" target="_blank">Reply on board ↗</a></article>';
      }).join(''));
      shown+=chunk.length;$('boards-more-posts').hidden=shown>=posts.length;
    };
    $('boards-more-posts').onclick=more;more();
  }
  function results(){
    const needle=query.trim().toLowerCase();
    const matches=items.filter(({board,index,root,replies})=>{
      if(filter&&board.origin!==filter)return false;
      const found=e=>e.content.toLowerCase().includes(needle)||index.get(e.id).name.toLowerCase().includes(needle);
      return !needle||board.title.toLowerCase().includes(needle)||board.origin.includes(needle)||found(root)||replies.some(r=>found(r.event));
    });
    const rows=matches.slice(0,limit);
    const destination=$('boards-topics');
    destination.innerHTML=rows.map(({board,index,root,replies})=>
      '<article class="boards-topic stack tight">'+label(board)+
      '<button type="button" class="boards-open"><bdi>'+esc(root.content.slice(0,240))+(root.content.length>240?'…':'')+'</bdi>'+ic('next')+'</button>'+
      '<div class="row spread">'+posted(index.get(root.id))+'<span class="sub">'+replies.length+(replies.length===1?' reply':' replies')+'</span></div>'+
      (failures.has(board.origin)?'<span class="sub">Last saved copy</span>':'')+'</article>').join('')||
      '<p class="sub">'+(needle?'No matching topics.':'No topics here yet.')+'</p>';
    destination.querySelectorAll('.boards-open').forEach((el,i)=>el.onclick=()=>thread(rows[i],i));
    $('boards-more').hidden=matches.length<=limit;
  }
  function list(message=''){
    if(!live())return;
    const any=boards.length||broken.length;
    const tool=(id,name,icon)=>'<button type="button" id="boards-'+id+'" class="link" aria-label="'+name+'" title="'+name+'">'+ic(icon)+'<span>'+name+'</span></button>';
    screen('<div class="row boards-tools">'+act('follow','Follow a board',any?'secondary':'primary','add')+
      (boards.length?tool('refresh','Refresh','refresh'):'')+(any?tool('manage','Manage','settings'):'')+'</div>'+
      (boards.length?'<p class="sub">Saved on this device. Refresh checks all the sites you follow. Each board gets a turn.</p>'+
        '<label>Show<select id="boards-filter"><option value="">All boards</option>'+
          boards.map(b=>'<option value="'+esc(b.origin)+'">'+esc(b.title+' · '+b.origin)+'</option>').join('')+'</select></label>'+
        '<input type="search" id="boards-search" aria-label="Search saved posts" placeholder="Search saved posts">'+
        '<div id="boards-topics" class="stack"></div>'+act('more','More topics'):
        '<p>Read public discussions from different websites in one place.</p><p class="sub">Look for “Follow this board” on a website that uses The Forum. No account is needed to read. Your private conversations stay separate.</p>'),message);
    $('boards-follow').onclick=follow;
    if(any)$('boards-manage').onclick=manage;
    if(broken.length)problem('Some saved boards couldn’t be verified. You can remove them under Manage.');
    if(!boards.length)return;
    items=websiteTopics(boards);
    $('boards-refresh').onclick=refresh;
    $('boards-filter').value=filter;
    $('boards-filter').onchange=e=>{filter=e.target.value;limit=20;results();};
    $('boards-search').value=query;
    $('boards-search').oninput=e=>{query=e.target.value;limit=20;results();};
    $('boards-more').onclick=()=>{limit+=20;results();};
    results();
  }
  await perform('Checking saved posts…',async()=>{
    db=await openWebsiteLibrary();
    if(!live()){db.close();return;}
    const saved=await websiteLibrary(db,signal);
    for(const b of saved){
      if(!live())return;
      try{boards.push(await checkSavedBoard(b,signal));}
      catch{broken.push({origin:b.origin,revision:b.revision,title:'Unavailable board'});}
    }
    list();
  });
}
