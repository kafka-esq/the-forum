// The Forum's everyday client. The local API and browser peers expose a
// common room list here. No account or event is shared across the two stores.
const $=id=>document.getElementById(id);
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const symbols={
  add:'M12 5v14M5 12h14',send:'M12 20V4M5 11l7-7 7 7',close:'M6 6l12 12M6 18L18 6',
  back:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7',check:'M4 12l5 5L20 6',down:'M5 9l7 7 7-7',
  chat:'M4 18Q2 16 2 11a10 8 0 1 1 8 8l-6 2 1-4M8 11h.2M12 11h.2M16 11h.2',
  board:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2M7 9h10M7 13h6',
  lock:'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2M7 10V8a5 5 0 1 1 10 0v2M12 14v3',
  share:'M5 10H3v11h18V10h-2M12 15V3M7 8l5-5 5 5',save:'M6 3h12a1 1 0 0 1 1 1v17l-7-5-7 5V4a1 1 0 0 1 1-1Z',
  settings:'M3 7h5m4 0h9M3 17h10m4 0h4M8 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  search:'M18 10A7.5 7.5 0 1 1 3 10a7.5 7.5 0 1 1 15 0M16 16l5 5',
  more:'M5 12h.3M12 12h.3M19 12h.3',info:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M12 11v6M12 7v.3',
  people:'M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 20a7 6 0 0 1 14 0M16 4a4 4 0 0 1 0 8M17 14q5 1 5 6',
  leaf:'M3 21L15 9M6 17C-1 6 16 5 20 3Q22 21 6 17Z',paint:'M12 2a10 10 0 0 0 0 20c6 0-2-8 5-8c8 0 5-12-5-12ZM6 13h.4M8 8h.4M13 6h.4M17 9h.4',
  copy:'M8 8h13v13H8ZM16 4V3H3v13h1',folder:'M3 5h7l2 3h9v11H3Z',
  arrive:'M4 4h16v16H4zM9 12h7M12 8l4 4-4 4',refresh:'M3 10a9 9 0 0 1 15-5l2 3M21 3v6h-6M21 14a9 9 0 0 1-15 5l-2-3M3 21v-6h6',
  help:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2q-2 1-2 3M12 17h.1',
  reply:'M10 5 3 11l7 6M3 11h10a8 8 0 0 1 8 8',
  pencil:'M5 15L17 3l4 4L9 19l-6 2ZM15 5l4 4',
};
function ic(k){return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(k==='more'?3.5:1.8)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+symbols[k]+'"/></svg>';}
const logo='<svg class="logo" viewBox="0 0 48 32" fill="currentColor" aria-hidden="true"><path d="/*arcade*/"/></svg>';
const brand='<span class="brand">'+logo+'The Forum</span>';
const landscape=() => '<div class="scenery" aria-hidden="true">'+$('art').innerHTML+'</div>';
function button(action,caption,style='',icon='',key=''){
  return '<button type="button" data-act="'+action+'"'+(key?' data-key="'+esc(key)+'"':'')+' class="'+style+'">'+(icon?ic(icon):'')+esc(caption)+'</button>';
}
function iconBtn(action,caption,icon,key='',style=''){
  return '<button type="button" aria-label="'+esc(caption)+'" title="'+esc(caption)+'" data-act="'+action+'" data-key="'+esc(key)+'" class="icon '+style+'">'+ic(icon)+'</button>';
}
function tab(action,title,hint,symbol,key='',custom=''){
  return '<button type="button" class="tab" data-act="'+action+'" data-key="'+esc(key)+'">'+(custom||'<span class="pic">'+ic(symbol)+'</span>')+'<span class="fill"><span class="cut">'+esc(title)+'</span>'+(hint?'<span class="sub cut">'+esc(hint)+'</span>':'')+'</span>'+ic('next')+'</button>';
}
function storeGet(k){try{return JSON.parse(localStorage.getItem(k));}catch{return null;}}
function storeSet(k,v){try{if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(v));return true;}catch{return false;}}
const scheme=matchMedia('(prefers-color-scheme: dark)'),narrow=matchMedia('(max-width:790px)');
const defaults={scheme:'system',accent:'lake',scale:'1',density:'relaxed',appearance:'plain'};
let prefs={...defaults,...storeGet('cr-appearance')};
function styleNow(){
  const el=document.documentElement;
  Object.assign(el.dataset,{scheme:prefs.scheme==='system'?scheme.matches?'dark':'light':prefs.scheme,
    accent:prefs.accent,density:prefs.density,appearance:prefs.appearance});
  el.style.setProperty('--scale',['1','1.12','1.24'].includes(prefs.scale)?prefs.scale:'1');
  document.querySelector('meta[name=theme-color]').content=el.dataset.scheme==='dark'?'#172320':'#f7f9f6';
}
styleNow();scheme.addEventListener('change',styleNow);
let toastTimer;
function toast(message){
  $('toast').textContent=message;$('toast').hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3800);
}
const dialog=$('sheet');
$('dismiss').innerHTML=ic('close');
let openerPost=null;
function sheet(title,html){
  const nested=dialog.open;
  if(!nested){
    openerPost=focusedPost();
    delete dialog.dataset.guestCards;
  }
  $('sheet-title').textContent=title;$('sheet-body').innerHTML='<div class="stack">'+html+'</div>';
  $('problem').hidden=true;
  if(!nested)dialog.showModal();
  else if(!dialog.contains(document.activeElement)||document.activeElement===dialog){
    $('sheet-title').tabIndex=-1;
    $('sheet-title').focus({preventScroll:true});
  }
  dialog.scrollTop=0;
}
// Native dialogs normally restore focus. A sync can replace the original
// article while its menu is open. Restore only that exact post and action.
dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  // Some engines still report the hidden dialog heading during close.
  if(document.activeElement===document.body||dialog.contains(document.activeElement))
    restorePostFocus(openerPost,true);
  openerPost=null;
});
// A late operation may still save its result. Only the original, visible
// step may choose the next conversation or close what the user is doing.
function watchStep(){
  const panel=$('sheet-body').firstElementChild,open=dialog.open;
  const layout=$('layout'),owner=profile?.id,client=mode;
  return ()=>dialog.open===open&&panel===$('sheet-body').firstElementChild&&
    layout===$('layout')&&owner===profile?.id&&client===mode;
}
const closeSheet=()=>dialog.close();
$('dismiss').onclick=closeSheet;
dialog.onclick=e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.x||e.clientX>r.right||e.clientY<r.y||e.clientY>r.bottom)closeSheet();}};
function fail(e){
  const msg=e?.message||'That didn’t work. Please try again.';
  if(dialog.open){$('problem').textContent=msg;$('problem').hidden=false;dialog.scrollTop=dialog.scrollHeight;}
  else if($('error')){
    const alert=$('error');
    alert.textContent=msg;alert.hidden=false;
    alert.focus({preventScroll:true});alert.scrollIntoView({block:'nearest'});
  }
  else toast(msg);
}
function handle(task){Promise.resolve().then(task).catch(fail);}
function option(title,name,entries){
  return '<label>'+title+'<select data-pref="'+name+'">'+entries.map(([value,label])=>'<option value="'+value+'" '+(prefs[name]===value?'selected':'')+'>'+label+'</option>').join('')+'</select></label>';
}
function appearance(){
  const choices=[['forest','Forest','#12644f'],['lake','Lake','#2e609f'],['iris','Iris','#6a5094'],['brick','Clay','#993f2c'],['ink','Slate','#2d424b']];
  sheet('Appearance','<div class="stack tight"><div class="post mine"><div class="bubble">See you by the bridge.</div></div><div class="post"><div class="bubble">I’ll bring coffee!</div></div></div><label>Colour</label><div class="swatches">'+choices.map(([key,title,color])=>'<button class="swatch" type="button" data-act="accent" data-key="'+key+'" aria-pressed="'+(prefs.accent===key)+'" aria-label="'+title+'"><span style="background:'+color+'">'+(prefs.accent===key?ic('check'):'')+'</span></button>').join('')+'</div>'+
    option('Mode','scheme',[['system','Match device'],['light','Light'],['dark','Dark']])+
    option('Text size','scale',[['1','Standard'],['1.12','Large'],['1.24','Extra large']])+
    option('Spacing','density',[['relaxed','Comfortable'],['compact','Compact']])+
    option('Illustrations','appearance',[['scenic','Show landscapes'],['plain','Keep it plain']])+
    '<div class="row spread">'+button('reset-appearance','Reset','link')+button('close','Done','primary')+'</div>');
}
function setPref(k,v){
  prefs[k]=v;styleNow();
  if(!storeSet('cr-appearance',prefs))toast('Appearance applies to this tab only.');
}
document.addEventListener('change',e=>{if(e.target.dataset.pref)setPref(e.target.dataset.pref,e.target.value);});
let installEvent;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;});
let offlineWarning='';
async function setupOffline(){
  if(location.protocol==='file:')return;
  let workers,registration;
  function warn(message){
    if(message===offlineWarning)return;
    if(message)toast(message);
    else if($('toast').textContent===offlineWarning)$('toast').hidden=true;
    offlineWarning=message;
    const note=$('offline-warning');
    if(note){note.textContent=message;note.hidden=!message;}
  }
  function unavailable(){
    // A failed upgrade leaves the previous offline copy in use.
    if(workers?.controller||registration?.active||registration?.waiting)return;
    warn('Offline installation unavailable. Keep this tab open. Reopen the site while online to try again.');
  }
  try{
    workers=navigator.serviceWorker;
    if(!workers)return unavailable();
    registration=await workers.register('./sw.js');
    // Registration can succeed before cache.addAll fails. In that case
    // ready may never settle. Observe the installing worker immediately.
    const candidate=registration.installing;
    if(candidate){
      const check=()=>{if(candidate.state==='redundant')unavailable();};
      candidate.addEventListener('statechange',check);
      check();
    }else unavailable();
    const ready=await workers.ready;
    warn('');
    // A late tab can miss the activation claim. Keep invitations and drafts.
    if(!workers.controller)ready.active?.postMessage('forum-claim-v1');
  }catch{unavailable();}
}
function installHelp(){
  sheet('Keep The Forum handy',
    '<p id="offline-warning" class="notice" role="alert"'+(offlineWarning?'':' hidden')+'>'+esc(offlineWarning)+'</p>'+
    (installEvent?button('install','Install on this device','primary','add'):'')+
    '<p><b>iPhone or iPad</b><br>Open this site in Safari. Tap Share, then Add to Home Screen. Turn on Open as Web App if offered.</p>'+
    '<p><b>Android</b><br>Open the browser menu and choose Install app or Add to Home screen.</p>'+
    '<p><b>Computer</b><br>Look for the install icon near the address bar. You can also bookmark this page.</p>'+
    '<p class="sub">'+(location.protocol==='file:'?'This downloaded file works in supported browsers. Installation needs an HTTPS copy of the client.':'Use one browser profile for your conversations. A separate installed app may have separate storage.')+'</p>');
}
let mode=DESKTOP?'desktop':'web',profile,book,here='',inside=false,reply=null,lock='',selection='',lastList='',lastLog='',search='',localOnly=false;
let spaces=[],members=[],all=[],data,preview=null,issue='',saving=false,loaded=false;
const drafts=new Map(),links=new Map();
const current=()=>spaces.find(s=>s.id===here);
const rows=(id=here)=>all.filter(e=>e.room===id);
const person=id=>members.find(m=>m.id===id)?.name||'Unknown';
const avatar=(id,name=person(id))=>'<span class="pic person p'+((id||'').charCodeAt(0)%4||0)+'" aria-hidden="true">'+esc(Array.from(name)[0]?.toLocaleUpperCase())+'</span>';
const img=r=>r.dm||r.peer?avatar(r.peer||r.dm):'<span class="pic">'+ic(r.format==='board'?'board':'chat')+'</span>';
// Reuse formatters across a whole transcript. Refresh on return to pick
// up a changed time zone or system language after travelling.
let timeFormat,dateFormat;
function resetTimeFormats(){
  timeFormat=new Intl.DateTimeFormat([],{hour:'numeric',minute:'2-digit'});
  dateFormat=new Intl.DateTimeFormat([],{month:'short',day:'numeric',year:'numeric'});
}
resetTimeFormats();
window.addEventListener('pageshow',resetTimeFormats);
window.addEventListener('languagechange',resetTimeFormats);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)resetTimeFormats();});
const clock=t=>timeFormat.format(t);
const sameDay=(a,b)=>new Date(a).toDateString()===new Date(b).toDateString();
const day=t=>sameDay(t,Date.now())?'Today':sameDay(t,Date.now()-86400000)?'Yesterday':dateFormat.format(t);
const sourceLink='<a class="source-link" href="https://github.com/kafka-esq/the-forum/tree/trial/peer-help" target="_blank" rel="noreferrer noopener" aria-label="Source code and licences on GitHub (opens in a new tab)">Source code and licences on GitHub</a>';
function welcome(content){
  $('client').innerHTML='<div class="welcome"><div class="arrival"><div class="brandhero">'+landscape()+'<div>'+brand+'</div></div><div class="form stack">'+(DESKTOP?'':'<p class="notice">Peer help trial · Use sample messages only.</p>')+content+'<p id="error" class="notice" role="alert" tabindex="-1" hidden></p><div class="foot">'+button('appearance','Appearance','','paint')+button('install-help','Install','','add')+sourceLink+'</div></div></div></div>';
}
let profileIssue='',savedProfileId='';
function showProfileIssue(){
  const saved=profileIssue==='saved',unsupported=profileIssue==='unsupported';
  const title=saved?'Your profile was saved':unsupported?'Open in a browser':'Can’t open your profile';
  const advice=saved?'The Forum couldn’t read it back. Try opening it again in this browser. Keep your site data.':
    unsupported?'Open the downloaded file directly in an up-to-date browser, or use the secure HTTPS link for your community.':
    'Allow storage for The Forum and close other Forum tabs. Keep your site data to protect any saved profile.';
  welcome('<div class="stack" id="profile-trouble"><h1>'+title+'</h1>'+
    '<p class="notice" role="alert" tabindex="-1">'+advice+'</p>'+
    button('retry-profile',saved?'Open saved profile':'Try again','primary','refresh')+
    button('demo','Show me around','link','help')+'</div>');
  const panel=$('profile-trouble');
  panel.querySelector('[role=alert]').focus({preventScroll:true});
  panel.scrollIntoView({block:'start'});
}
function home(){
  if(profileIssue)return showProfileIssue();
  const invitation=incoming;
  const heading=invitation?
    (invitation.card?'Contact card from ':'Invitation from ')+'<bdi>'+esc(invitation.name)+'</bdi>':'Start a conversation';
  const saved=book?.self();
  if(saved&&!profile&&mode==='web'){
    welcome('<div id="resume-profile" class="stack">'+
      '<h1 class="break" tabindex="-1">'+(invitation?heading:'Welcome back')+'</h1>'+
      '<p>This browser already has a profile. Continue only if it’s yours.</p>'+
      (invitation?'<p class="sub">You’ll review this '+(invitation.card?'contact card':'invitation')+' before deciding.</p>':'')+
      button('continue-profile','Continue as '+saved.name,'primary break','next',saved.id)+
      (invitation?button('decline-invite','Decline','secondary'):'')+
      '<p class="sub">Sharing this device? Use your own browser profile or a different browser.</p></div>');
    if(!dialog.open)$('resume-profile').querySelector('h1').focus({preventScroll:true});
    return;
  }
  const description=invitation?
    (invitation.card?'Compare contact codes before adding each other.':
      'You’ll need the same Wi-Fi. Send a reply, then compare codes together.')+
    ' You can review before connecting.':
    'Start with a friend nearby or far away. Choose a nickname or open an invitation.';
  welcome('<div class="stack tight"><h1 class="break">'+heading+'</h1><p class="sub">'+description+'</p></div>'+
    '<form class="stack" id="register" novalidate><label>Your display name<input id="nickname" name="name" maxlength="32" required autocomplete="off" placeholder="Name or nickname" aria-describedby="local-profile"></label>'+
    '<p class="sub" id="local-profile">This browser keeps your profile and chats. Return here on this device to find them.</p>'+
    '<button class="primary" aria-live="polite">'+(invitation?(invitation.card?'Review contact card':'Review invitation'):'Continue')+ic('next')+'</button></form>'+
    (invitation?button('decline-invite','Decline','secondary'):
      button('paste-invite','I have an invitation','secondary','arrive')+button('link-peer','Link to my computer','secondary','qr')+
      (DESKTOP?'':button('website-boards','Website boards','link','board'))+button('demo','Show me around','link','help')+button('travel-restore','Restore a profile','link','save')+button('check-record','Check a signed post','link','check')));
  const alert=$('error'),field=$('nickname');
  $('register').append(alert);
  field.oninput=()=>{
    if(field.hasAttribute('aria-invalid')){
      field.removeAttribute('aria-invalid');
      field.setAttribute('aria-describedby','local-profile');
      alert.hidden=true;
      $('register').append(alert);
    }
  };
  $('register').onsubmit=e=>{e.preventDefault();handle(async()=>{
    if(!book)throw Error('Use a browser with storage enabled on HTTPS or localhost.');
    const form=e.target;
    if(!form.isConnected||form.dataset.busy||incoming!==invitation)return;
    alert.hidden=true;
    const name=field.value.trim();
    if(!name||/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(name)){
      field.closest('label').after(alert);
      alert.textContent=name?'Enter a display name on one line.':'Enter a name or nickname to continue.';
      alert.hidden=false;
      field.setAttribute('aria-invalid','true');
      field.setAttribute('aria-describedby','error local-profile');
      field.focus();alert.scrollIntoView({block:'nearest'});
      return;
    }
    if(invitation?.expires<=Date.now()){
      incoming=null;home();
      throw Error('This invitation has expired. Ask for a fresh one.');
    }
    form.dataset.busy='1';
    const submit=form.querySelector('button'),caption=submit.innerHTML;
    submit.textContent='Saving profile…';
    const slow=setTimeout(()=>{
      if(form.isConnected)submit.textContent='Still saving… Keep this tab open.';
    },4000);
    const controls=[...$('client').querySelectorAll('button,input')];
    controls.forEach(el=>el.disabled=true);
    try{
      try{await book.register(name);}
      catch(error){
        if(error.savedId){
          savedProfileId=error.savedId;
          book.close();book=null;
          profileIssue='saved';home();return;
        }
        if(book.self()&&form.isConnected&&incoming===invitation&&mode==='web'&&!profile){
          home();return;
        }
        if(error.name==='NotSupportedError')throw Error('This browser can’t create a profile. Update your browser and try again.');
        throw Error('Couldn’t save your profile. Check free space and allow storage for The Forum, then try again.');
      }
      if(!form.isConnected||incoming!==invitation||mode!=='web')return;
      profile=book.self();
      incoming=null;showBook();
      if(invitation)await inspectCode(invitation.code);
      else if(!DESKTOP&&form.dataset.guestCards&&!dialog.open&&relayAvailable())guestCards();
    }finally{
      clearTimeout(slow);
      submit.innerHTML=caption;
      delete form.dataset.busy;
      controls.forEach(el=>el.disabled=false);
    }
  });};
}
async function continueProfile(id){
  const panel=$('resume-profile'),invitation=incoming,owner=book;
  if(!panel||mode!=='web'||profile||owner?.self()?.id!==id||dialog.open)return;
  const saved=await owner.resumeProfile(id);
  if(!panel.isConnected||mode!=='web'||profile||book!==owner||incoming!==invitation||dialog.open)return;
  profile=saved;
  incoming=null;
  showBook();
  if(invitation)await inspectCode(invitation.code);
}
