import {newIdentity,signPost,verifyPost,relayEncode,relayDecode,conversationThreads} from '/core.mjs';

const $=id=>document.getElementById(id);
const params=new URLSearchParams(location.search);
const appearance=matchMedia('(prefers-color-scheme: dark)');
function theme(){
  const mode=params.get('theme');
  const dark=mode==='dark'||(mode!=='light'&&appearance.matches);
  const root=document.documentElement;
  root.dataset.theme=dark?'dark':'light';
  const hex=(params.get('accent')||'').replace(/^#/,'');
  if(!/^[a-fA-F0-9]{6}$/.test(hex))return;
  const [r,g,b]=hex.match(/../g).map(v=>parseInt(v,16)/255)
    .map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  root.style.setProperty('--accent','#'+hex);
  root.style.setProperty('--on-accent',.2126*r+.7152*g+.0722*b>.179?'#000':'#fff');
}
if($('demo')){
  // The example updates the frame URL without inspecting its contents.
  $('options').onsubmit=e=>{
    e.preventDefault();
    const u=new URL('/',location.origin);
    u.searchParams.set('theme',$('theme').value);
    u.searchParams.set('accent',$('accent').value.slice(1));
    $('demo').src=u.href;
    $('snippet').textContent='<iframe title="Discussion" src="'+u.href.replaceAll('&','&amp;')+'" width="100%" height="600" referrerpolicy="no-referrer"></iframe>';
  };
  $('options').requestSubmit();
}else{
  theme();
  appearance.addEventListener('change',theme);
  start();
}

function start(){
  let pass='',room='',identity,displayName='',profileStored=false;
  let count=0,visible=20,restricted=false,open=false,replyTo=null,busy=false,processing=false,refreshNeeded=false;
  // A reader can request a reply target, never supply text or authorize a write.
  // Drop the fragment before loading the board. An invalid target must not
  // leave an unrelated board or a top-level composer open by accident.
  const returning=location.hash.startsWith('#reply');
  let destination=returning&&/^#reply=(board-[\w-]{32})\.([\w-]{43})$/.exec(location.hash);
  if(returning){
    const clean=new URL(location.href);
    clean.hash='';
    history.replaceState(null,'',clean);
  }
  function unavailable(reason){
    destination=null;
    $('loading').hidden=$('retry').hidden=true;
    error(reason);
    $('visit').hidden=false;
    $('visit').onclick=()=>location.reload();
  }
  const invitedDrafts=new Set();
  const byId=new Map(),threads=new Map(),expanded=new Set(),drafts=new Map(),names=new Map();
  const utf8=new TextEncoder();
  const validName=/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _.-]{0,31}$/u;
  const error=(message='')=>{$('error').textContent=message;$('error').hidden=!message;};
  const problem=(message='')=>{$('failed').textContent=message;$('failed').hidden=!message;};
  const keyName=()=>'common-room:board:v1:'+room;
  const proofBytes=(event,name)=>utf8.encode(JSON.stringify(['common-room.byline.v1',event.room,event.id,name]));
  function node(tag,text,cls){
    const o=document.createElement(tag);
    if(text!==undefined)o.textContent=text;
    if(cls)o.className=cls;
    return o;
  }
  function button(text,click,cls){
    const o=node('button',text,cls);
    o.type='button';
    o.onclick=click;
    return o;
  }
  function dialog(title,...children){
    $('dialog-title').textContent=title;
    $('details').replaceChildren(...children);
    if(!$('dialog').open)$('dialog').showModal();
  }
  $('close').onclick=()=>$('dialog').close();
  $('info').onclick=()=>dialog('About this discussion',
    node('p',open?'Anyone who can reach this website can read this board.':'Anyone with the board code can read and copy its contents.'),
    node('p','This site stores posts in readable form. Nothing from your private groups is connected here.'),
    node('p','Your name and a signing key for this board stay in this browser if storage is available. On shared devices, use a private window. Clearing browser data loses your identity.'),
    node('p','Your browser checks the signature on every post and name. Select a name to compare public keys. Different people can use the same name.'));
  function copyable(value,label){
    const code=node('code',value);
    const copy=button(label,async()=>{
      try{await navigator.clipboard.writeText(value);copy.textContent='Copied';}
      catch{
        getSelection().selectAllChildren(code);
        copy.textContent='Selected · copy manually';
      }
    });
    return [code,copy];
  }
  const publicKey=key=>copyable(key,'Copy public key');
  $('follow').onclick=()=>dialog('Follow this board',
    node('p','Copy this address. In The Forum, open Website boards, choose Follow a board and paste it there.'),
    ...copyable(location.origin,'Copy board address'),
    node('p','This is a public board. Return here to write a reply with your board profile.'));
  function restore(){
    try{
      const data=JSON.parse(localStorage.getItem(keyName())||'null');
      if(!data || !validName.test(data.name))return;
      relayDecode(data.id,32);relayDecode(data.secret,48);
      identity={id:data.id,secret:data.secret};displayName=data.name;
      profileStored=true;
    }catch{ /* Browsers may turn off embedded storage. */ }
  }
  async function saveName(name){
    if(!validName.test(name))throw Error('Start with a letter or number. Use up to 32 letters, numbers, spaces, dots, hyphens or underscores.');
    if(!identity){
      try{ identity=await newIdentity(); }
      catch{throw Error('This browser cannot sign a post. Use a recent browser with Web Crypto over HTTPS or localhost.');}
    }
    displayName=name;
    try{
      localStorage.setItem(keyName(),JSON.stringify({...identity,name}));
      profileStored=true;
    }catch{profileStored=false;}
    profile();
  }
  function profile(){
    $('profile').textContent=displayName||'Your name';
    $('profile').title='Your board profile';
    $('profile').setAttribute('aria-label','Your board profile'+(displayName?' · '+displayName:''));
    $('first').hidden=!!displayName;
    $('name').required=!displayName;
    $('writer').hidden=!displayName;
    $('writer').textContent='As '+displayName+(profileStored?'':' · This tab only');
  }
  function editProfile(){
    const form=node('form'),field=node('input'),label=node('label','Display name');
    field.id='nickname';field.maxLength=32;field.required=true;field.autocomplete='off';
    field.value=displayName||$('name').value;label.htmlFor=field.id;
    const save=node('button','Save name','primary'),notice=node('div','','problem');
    notice.setAttribute('role','alert');
    form.append(label,field,save,notice);
    form.onsubmit=async e=>{
      e.preventDefault();
      save.disabled=true;
      try{
        await saveName(field.value.trim());
        if(restricted)editProfile();
        else $('dialog').close();
      }catch(e){notice.textContent=e.message;}
      finally{save.disabled=false;}
    };
    const data=identity?[node('p',profileStored?'Your public key for this board':'Storage is blocked. This key lasts for this tab only.'),...publicKey(identity.id)]:[];
    dialog('Your board profile',node('p','Choose the name shown on new posts. Your browser creates a separate key for this board.'),form,...data);
    field.focus();
  }
  $('profile').onclick=editProfile;
  async function request(path,body,audience){
    const headers={};
    if(pass)headers.authorization='Bearer '+pass;
    if(body){
      headers['content-type']='application/json';
      headers['X-Forum-Audience']=audience;
    }
    const abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),12000);
    try{
      const r=await fetch(path,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
        signal:abort.signal,credentials:'omit',cache:'no-store',redirect:'error'});
      const data=await r.json();
      if(!r.ok)throw Object.assign(Error(data.error||'Request failed.'),{status:r.status});
      // Keep the existing /posts JSON fields compatible with other readers.
      return body?data:{...data,follow:r.headers.get('X-Forum-Follow')==='yes'};
    }finally{clearTimeout(timeout);}
  }
  async function check(row){
    const {event,name,proof}=row;
    if(event.room!==room||typeof name!=='string'||!validName.test(name))throw Error();
    const post=await verifyPost(event);
    const key=await crypto.subtle.importKey('raw',relayDecode(post.author,32),'Ed25519',false,['verify']);
    if(!await crypto.subtle.verify('Ed25519',key,relayDecode(proof,64),proofBytes(post,name)))throw Error();
    return {event:post,name};
  }
  async function addPage(data){
    if(!/^board-[\w-]{32}$/.test(data.room)||room&&data.room!==room||!Array.isArray(data.posts)||
        data.posts.length>100||data.next!==count+data.posts.length||
        !Number.isSafeInteger(data.total)||data.total<data.next||!data.posts.length&&data.next<data.total)throw Error();
    if(!room){
      room=data.room;
      restore();profile();
      $('title').textContent=document.title=String(data.title||'Discussion');
    }
    // Commit a page only after verifying all signatures and parent links.
    const items=await Promise.all(data.posts.map(check)),seen=new Set();
    for(const {event:{id,parent}} of items){
      if(byId.has(id)||seen.has(id)||parent&&!byId.has(parent)&&!seen.has(parent))throw Error();
      seen.add(id);
    }
    for(const item of items){
      const {id,parent}=item.event;
      item.root=parent?byId.get(parent).root:id;
      const name=item.name.toLowerCase();
      if(!names.has(name))names.set(name,new Set());
      names.get(name).add(item.event.author);
      byId.set(id,item);
      const thread=threads.get(item.root)||[];
      thread.push(item);
      threads.delete(item.root);threads.set(item.root,thread);
    }
    count=data.next;
  }
  async function refresh(manual=false){
    if(busy)return;
    busy=true;
    $('refresh').disabled=true;
    const before=count;
    try{
      let data;
      do{
        data=await request('/posts?after='+count);
        if(destination){
          if(data.room!==destination[1])return unavailable('This link points to a different board. No reply was started.');
          if(!data.follow||data.publicAccess!==true)
            return unavailable('This board no longer accepts links from readers. Open the board to check the discussion.');
        }
        await addPage(data);
      }while(count<data.total);
      if(destination&&!byId.has(destination[2]))return unavailable('The linked post is missing from this board. No reply was started.');
      // Commit the policy and its visible notice together. A failed page
      // must never leave a private label on a public composer.
      open=data.publicAccess===true;
      if(open)pass='';
      restricted=data.restricted===true;
      $('leave').hidden=open;$('restricted').hidden=!restricted;
      const opening=$('room').hidden;
      $('welcome').hidden=$('retry').hidden=true;
      $('room').hidden=false;
      $('follow').hidden=!open||!data.follow;
      error();
      // Reading permissions can change without a new post. Keep the notice
      // attached to the composer even when it moves under a reply.
      $('summary').textContent=(open?'Public':'Invitation only')+' · '+count+' '+(count===1?'post':'posts');
      const audience=open?'Public board. Anyone can read your post, including the site operator.':
        'The site operator and anyone with the board code can read your post.';
      if($('audience').textContent!==audience)$('audience').textContent=audience;
      if(destination){
        const parent=destination[2];
        destination=null;
        respond(parent);
      }else if(opening||before!==count||!count)render();
      if(manual)$('updates').textContent=before===count?'Up to date.':'New posts loaded.';
    }catch(e){
      $('follow').hidden=true;
      if(e.status===401){
        if(destination)return unavailable('This board requires an invitation code. No reply was started.');
        const bad=!!pass;
        pass='';
        $('room').hidden=true;$('welcome').hidden=false;
        $('code').focus();
        error(bad?'That code didn’t work. Check with the organizer.':'');
      }else{
        $('retry').hidden=false;
        error(e.status?e.message:e instanceof TypeError||e.name==='AbortError'?
          'The board is unavailable. Your draft stays in this tab.':'Could not verify the discussion. New posts were withheld.');
      }
    }finally{
      busy=false;
      $('loading').hidden=true;
      $('refresh').disabled=false;
      $('access').querySelector('button').disabled=false;
      if(refreshNeeded){refreshNeeded=false;refresh();}
    }
  }
  $('access').onsubmit=e=>{
    e.preventDefault();if(busy)return;
    pass=$('code').value.trim();$('code').value='';
    $('access').querySelector('button').disabled=true;
    refresh();
  };
  $('refresh').onclick=$('retry').onclick=()=>refresh(true);
  $('leave').onclick=()=>{
    const exit=button('Leave board',()=>location.reload(),'primary');
    dialog('Leave this board?',node('p','This clears the code and any unsent drafts. Your name and key stay in this browser if storage is available.'),exit);
  };
  $('more').onclick=()=>{visible+=20;render();};
  const date=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  function article(item){
    const {name,event:{author,time,content,id,parent}}=item;
    const row=node('article'),body=node('div'),head=node('div',undefined,'who');
    const avatar=node('span',Array.from(name)[0].toUpperCase(),'avatar');
    avatar.dataset.tint=author.charCodeAt(0)%4;avatar.setAttribute('aria-hidden','true');
    const person=button('',()=>dialog(name,node('p','This post and display name were signed by the key below. Compare the full public key with the author to confirm their identity.'),...publicKey(author)));
    person.title='Signed post · View public key';
    const tag=identity?.id===author?'You':names.get(name.toLowerCase()).size>1?author.slice(0,5):'';
    person.append(node('span',name),node('span',tag,'badge'));
    const stamp=node('time',date.format(time));stamp.dateTime=new Date(time).toISOString();
    head.append(person,stamp);
    body.append(head);
    if(parent&&parent!==item.root){
      row.className='nested';
      const prev=byId.get(parent);
      body.append(node('div','↳ '+prev.name+' · '+prev.event.content.slice(0,90),'quote'));
    }
    const copy=node('div',content,'copy');copy.dir='auto';
    const reply=button('Reply',()=>respond(id),'reply');
    reply.setAttribute('aria-label','Reply to '+name);
    const slot=node('div');slot.id='reply-'+id;
    body.append(copy,reply);
    row.append(avatar,body);
    slot.className='slot';row.append(slot);
    return row;
  }
  function render(){
    const all=Array.from(threads).reverse();
    const list=all.slice(0,visible);
    if(replyTo){
      const root=byId.get(replyTo).root;
      if(!list.some(([id])=>id===root))list.push([root,threads.get(root)]);
    }
    const target=$('threads');
    // An inline reply is part of the subtree replaced below. Keep the real
    // form, including its draft, selection and handlers, across a refresh.
    const focus=document.activeElement,composer=$('composer');
    const fragment=document.createDocumentFragment();
    for(const [id,thread] of list){
      const block=node('section',undefined,'thread');
      block.append(article(thread[0]));
      if(thread.length>1){
        const children=node('div',undefined,'children');
        const fold=thread.length>4&&!expanded.has(id)&&!(replyTo&&byId.get(replyTo).root===id);
        if(fold){
          const toggle=button('Show '+(thread.length-3)+' earlier replies',()=>{expanded.add(id);render();},'thread-toggle');
          block.append(toggle);
        }
        // The compact preview shows the two latest arrivals. The full
        // discussion keeps each reply with its own branch, even across pages.
        if(fold){
          for(const row of thread.slice(-2))children.append(article(row));
        }else{
          const [tree]=conversationThreads(room,thread.map(row=>row.event));
          for(const {event,depth} of tree.replies){
            const row=article(byId.get(event.id));
            row.dataset.depth=depth;
            children.append(row);
          }
        }
        block.append(children);
      }
      fragment.append(block);
    }
    target.replaceChildren(fragment);
    if(replyTo){
      $('reply-'+replyTo).append(composer);
      if(composer.contains(focus))focus.focus({preventScroll:true});
    }
    $('empty').hidden=!!count;
    $('more').hidden=all.length<=visible;
  }
  function respond(parent){
    if(processing)return;
    drafts.set(replyTo,$('message').value);
    replyTo=parent;
    $('message').value=drafts.get(parent)||'';
    $('replying').hidden=!parent;
    $('message').setAttribute('aria-describedby',parent?'target audience':'audience');
    $('message').placeholder=parent?'Write a reply…':'Start a conversation…';
    $('send').textContent=parent?'Reply':'Post';
    $('target').textContent=parent?'Replying to '+byId.get(parent).name:'';
    // A link can name a collapsed reply in a topic outside the first page.
    if(parent&&!$('reply-'+parent))render();
    else $(parent?'reply-'+parent:'top').append($('composer'));
    problem();changed();$('message').focus();
  }
  function changed(){
    const left=2000-$('message').value.length;
    $('remaining').textContent=left+' left';
    $('remaining').hidden=left>150;
    $('send').disabled=processing||!$('message').value.trim();
  }
  $('cancel').onclick=()=>respond(null);
  $('message').oninput=()=>{
    if(!$('message').value.trim())invitedDrafts.delete(replyTo);
    else if(!open)invitedDrafts.add(replyTo);
    changed();
  };
  $('message').onkeydown=e=>{
    if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.isComposing){e.preventDefault();$('composer').requestSubmit();}
  };
  let retry,confirmed=false;
  $('composer').onsubmit=async e=>{
    e.preventDefault();
    if(processing||!$('message').value.trim())return;
    const audience=open?'public':'invited';
    if(open&&invitedDrafts.has(replyTo)&&!confirmed){
      const target=replyTo, text=$('message').value;
      const publish=button('Post publicly',()=>{
        $('dialog').close();
        if(!open||target!==replyTo||text!==$('message').value)return;
        confirmed=true;
        try{$('composer').requestSubmit();}finally{confirmed=false;}
      },'primary');
      dialog('This board is now public',node('p','You started this draft when a code was required. Anyone can read it if you post now.'),
        button('Keep editing',()=>$('dialog').close()),publish);
      return;
    }
    processing=true;changed();problem();
    $('message').readOnly=true;
    $('profile').disabled=$('cancel').disabled=true;
    const content=$('message').value;
    let sent=false;
    try{
      if(!identity)await saveName($('name').value.trim());
      // If an acknowledgement was lost, retry the identical signed event.
      if(!retry||retry.event.content!==content||retry.event.parent!==replyTo||retry.name!==displayName){
        const event=await signPost(identity,room,content,replyTo);
        const key=await crypto.subtle.importKey('pkcs8',relayDecode(identity.secret),'Ed25519',false,['sign']);
        const proof=relayEncode(await crypto.subtle.sign('Ed25519',key,proofBytes(event,displayName)));
        retry={event,name:displayName,proof};
      }
      if(audience==='invited')invitedDrafts.add(replyTo);
      const result=await request('/posts',retry,audience);
      if(result.id!==retry.event.id)throw Error();
      sent=true;retry=null;invitedDrafts.delete(replyTo);
      if(replyTo)expanded.add(byId.get(replyTo).root);
      $('message').value='';
      $('updates').textContent=replyTo?'Reply posted.':'Posted.';
    }catch(e){
      if(e.status===409||e.status===401){
        if(busy)refreshNeeded=true;
        else await refresh();
      }
      problem(e.status||e.message.startsWith('Start with')||e.message.startsWith('This browser')?
        e.message:'Could not confirm delivery. Check your connection and retry. Your draft is still here.');
    }finally{
      processing=false;$('message').readOnly=false;
      $('profile').disabled=$('cancel').disabled=false;changed();
    }
    if(sent){
      if(replyTo)respond(null);
      if(busy)refreshNeeded=true;
      else await refresh();
    }
  };
  if(returning&&!destination)return unavailable('This reply link is incomplete. Return to the discussion and try again.');
  refresh();
  setInterval(()=>{if(!document.hidden&&!processing&&!$('room').hidden&&!replyTo)refresh();},15000);
}
