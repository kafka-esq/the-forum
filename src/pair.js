let incoming=null,pairing=null,channel=null;
// A button can only accept the exact object it was rendered for.
const reviews=new WeakMap();
function reviewSheet(state,title,html){
  sheet(title,html);
  const action=dialog.querySelector('[data-act=accept-direct],[data-act=import],[data-act=add-card],[data-act=open-contact],[data-act=group-import],[data-act=consent-import]');
  reviews.set(action,state);
}
function extract(input){
  let s=String(input).trim();
  if(s.includes('#join=CRC2.')){
    // A pasted site is never contacted. Only unwrap a single, unambiguous
    // HTTPS card link, with the same syntax as the terminal client.
    let u;
    try{u=new URL(s);}catch{}
    if(!u||s.length>=4000||u.protocol!=='https:'||u.origin.length>300||u.port==='0'||
       ![u.origin+u.pathname+u.hash,u.origin+u.hash].includes(s)||
       !/^\/[\w.~/-]*$/.test(u.pathname)||u.pathname.includes('//')||
       !/^#join=CRC2\.[\w-]+$/.test(u.hash)||!cardHost(u.hostname))
      throw Error('Paste a complete HTTPS contact link or the card code.');
    s=u.hash.slice(6);
  }else if(s.includes('#join='))s=s.split('#join=').at(-1);
  if(s.length>2097152||!/^CR(?:P|C|G|J)?2\.[\w.-]+$/.test(s))throw Error('Paste a complete Forum link, code or update.');
  return s;
}
function keyCode(bytes){return [...bytes.subarray(0,10)].map(b=>b.toString(16).padStart(2,'0')).join('').toUpperCase().match(/.{4}/g).join(' ');}
const shortKey=id=>keyCode(relayDecode(id,32));
// Labels are only a local aid. A matching name never reuses an identity,
// and the abbreviated label never replaces the full pairing comparison.
const nameKey=name=>name.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
function similarName(peer){
  return book.contacts().some(c=>c.id!==peer.id&&nameKey(c.name)===nameKey(peer.name));
}
function describeCard(peer){
  const known=book.contacts().find(c=>c.id===peer.id);
  if(known&&(known.box!==peer.box||known.name!==peer.name))
    throw Error('This contact has changed. Check their original key and name before continuing.');
  if(known)return '<p class="sub">This matches a saved contact.</p>';
  return similarName(peer)?'<p class="notice" role="alert"><b>Same name, different identity.</b> This is a separate contact. Your existing conversation stays separate. Check the full code directly with the person you intend to add.</p>':'';
}
function withContactLabels(contacts){
  const counts=new Map();
  for(const c of contacts)counts.set(nameKey(c.name),(counts.get(nameKey(c.name))||0)+1);
  return contacts.map(c=>counts.get(nameKey(c.name))===1?c:
    {...c,name:shortKey(c.id).slice(0,9)+' · '+c.name});
}
symbols.qr='M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM14 14h3v3h-3zM21 14v3M14 21h3M21 21h.1';
symbols.envelope='M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3 7l9 6 9-6';
function isPairCode(code,kind){
  return kind==='card'?code.startsWith('CRC2.'):
    (kind==='invitation'||kind==='reply')&&code.startsWith('CR2.');
}
function inspectScan(text){
  // QR is just an input method. Use the same validation, identity review
  // and manual confirmation as a pasted code. Updates stay on the file path.
  handle(async()=>{
    const code=extract(text);
    if(!/^CR(?:C)?2\./.test(code))throw Error('Scan a Forum invitation, reply or contact card.');
    await inspectCode(code);
  });
}
// A card is reusable. Let the owner decide separately whether to disclose
// the site as well. Do not put the path of a downloaded file into a link.
function cardHost(host){
  return host.startsWith('[')||host.length<=253&&host.split('.').every(
    part=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part));
}
function offersCardLink(){
  return !DESKTOP&&mode==='web'&&location.protocol==='https:'&&location.origin.length<=300&&
    location.port!=='0'&&cardHost(location.hostname)&&['/','/index.html'].includes(location.pathname);
}
function shareBlock(code,title,asLink=false){
  const webLink=location.protocol==='https:'&&!DESKTOP&&
    (code.startsWith('CR2.')||asLink&&title==='card'&&code.startsWith('CRC2.')&&offersCardLink());
  const transfer=webLink?location.origin+location.pathname+'#join='+code:code;
  // Distinguish several downloads without putting names or public IDs on disk.
  const ticket=title==='membership'?String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,'0'):'';
  const useFile=title==='update'||title==='group update'||title==='membership',pairCode=isPairCode(code,title);
  return '<div class="stack tight">'+(navigator.share?button('share',asLink?'Share contact link':'Share '+title,'primary','share'):'')+
    button('copy',asLink?'Copy contact link':webLink?'Copy private link':'Copy '+title,navigator.share?'secondary':'primary','copy')+
    (pairCode?button('show-qr','Show QR code','secondary','qr')+
      button('email',asLink?'Email contact link':'Email '+title,'link','envelope'):'')+
    button('download',ticket?'Save as a file · '+ticket:'Save as a file',useFile?'secondary':'link','folder')+
    '<span id="share-status" class="sub" role="status" hidden></span><details id="manual"><summary>Show '+(asLink?'contact link':esc(title)+' text')+'</summary><textarea class="code" rows="4" id="outgoing" data-ticket="'+ticket+'" data-share-name="'+esc(title)+'" aria-label="Share text" readonly>'+esc(transfer)+'</textarea></details></div>';
}
// Keep a way back to the same conversation without putting its identity
// in a contact card. The device never sends the card automatically.
function bindWriter(peer){
  if(mode!=='web'||current()?.peer!==peer)return;
  const state={owner:book,peer,room:here};
  for(const el of dialog.querySelectorAll('[data-act=card],[data-act=card-link],[data-act=write-first],[data-act=first-live]'))
    reviews.set(el,state);
}
function sameWriter(state){
  return state&&mode==='web'&&dialog.open&&state.owner===book&&state.room===here&&current()?.peer===state.peer;
}
function guestCardStep(){
  return !DESKTOP&&mode==='web'&&dialog.open&&dialog.dataset.guestCards==='1';
}
async function myCard(asLink,writer){
  if(mode!=='web'||!profile||asLink&&!offersCardLink()||writer&&!sameWriter(writer))return;
  const owner=book,me=profile,fromSheet=dialog.open;
  const source=fromSheet?$('sheet-body').firstElementChild:$('layout');
  const code=await owner.makeCard();
  if(book!==owner||profile!==me||mode!=='web'||dialog.open!==fromSheet||!source?.isConnected)return;
  if(writer&&!sameWriter(writer))return;
  const live=writer?talkAfterSaving(writer.peer):'';
  const intro=asLink?
    '<p>This link opens <bdi class="break">'+esc(location.host)+'</bdi> with your card. A friend who saved it can return to your conversation on their device.</p>'+
    '<p class="sub">Anyone with the link can see your name, public keys and this site. The card can be reused. Share it privately. No messages are included.</p>':
    '<p>Send your name and public keys privately. The card can be reused.'+(writer?'':' You’ll need the other person’s card too.')+'</p>';
  sheet(asLink?'My contact link':'My contact card',
    '<p class="break">Sharing as <bdi>'+esc(me.name)+'</bdi>'+
    (live&&!guestCardStep()?'. After sharing, choose <b>Connect via this site</b> below to talk now.':'')+'</p>'+intro+
    '<p class="sub">Read this code to your friend over a trusted call or in person.</p><div class="pair-code">'+shortKey(me.id)+'</div>'+
    (!asLink&&!guestCardStep()&&offersCardLink()?button('card-link','Make a contact link','secondary','share'):'')+
    shareBlock(code,'card',asLink)+
    (asLink?'<p class="sub">QR and file share just the card.</p>'+button('card','Card without the site address','link'):'')+
    (writer?live+(guestCardStep()?button('close','Done','link'):
      '<p class="break">At different times, ask <bdi>'+esc(person(writer.peer))+'</bdi> to check and save your card before opening your message file.</p>'+
      button('write-first','Write a message','secondary')):button('receive','Open their card','link','arrive')));
  if(writer)bindWriter(writer.peer);
  focusMeeting();
}
async function openContact(review){
  const valid=()=>review&&review.owner===book&&mode==='web'&&dialog.open&&
    reviews.get(dialog.querySelector('[data-act=open-contact]'))===review;
  if(!valid())return;
  // The original link is never a permission to add a contact, replace
  // a pin or start a live connection. Recheck the saved profile on disk.
  const peer=await book.checkSaved(review.peer.id,review.peer);
  if(!valid())return;
  showBook();
  showThread(savedRoom(peer.id));
  $('conversation-name').tabIndex=-1;
  $('conversation-name').focus({preventScroll:true});
}
// The file belongs to its visible sheet. Replacing or closing the sheet
// retires its actions, including a delayed clipboard completion.
function currentShare(){
  const field=$('outgoing');
  if(!field||!dialog.open||!dialog.contains(field))throw Error('Open the message to share again.');
  const shareName=field.dataset.shareName,transfer=field.defaultValue;
  const attachment=transfer.startsWith('https:')?extract(transfer):transfer;
  const filename=shareName==='membership'?'The-Forum-membership-'+field.dataset.ticket+'.txt':'Common-Room-'+shareName+'.txt';
  return {field,shareName,transfer,attachment,filename};
}
dialog.addEventListener('close',()=>{
  if(!dialog.open&&($('outgoing')||$('one-post'))) $('sheet-body').replaceChildren();
});
function receiveBox(label='Paste an invitation, card or update'){
  return (parts.length?'':button('scan-qr','Scan QR code','secondary','qr'))+
    '<form id="paste" class="stack"><label>'+label+'<textarea id="input-code" class="code" rows="3" autocapitalize="off" spellcheck="false" autocomplete="off" required placeholder="Paste a link or code"></textarea></label><button class="primary">Review</button></form>'+
    button('choose-file','Choose a file','secondary','folder')+
    '<input type="file" id="pick-code" hidden accept=".txt,.commonroom,text/plain">';
}
function listenReceive(){
  // Only an explicit paste or file selection can enter the guest picker.
  // Never accept guest invitations in a site link or from another tab.
  function review(input){
    const code=String(input).trim();
    if(!DESKTOP&&mode==='web'&&/^FGR?1\./.test(code))return guestPick(code);
    return inspectCode(input);
  }
  $('paste').onsubmit=e=>{e.preventDefault();handle(()=>review($('input-code').value));};
  $('pick-code').onchange=e=>handle(async()=>{
    const f=e.target.files[0];if(!f)return;
    if(f.size>4194304)throw Error('This file is too large. Choose a Forum file.');
    const visible=watchStep(),input=e.target;
    let code;
    try{code=await f.text();}
    catch{if(visible())throw Error('Couldn’t read this file. Choose it again.');return;}
    if(visible()&&input.files[0]===f)await review(code);
  });
}
function pasteSheet(){
  const waiting=pairing?.host.info().status==='waiting';
  sheet(waiting?'Open their reply':'Open an invitation',receiveBox(waiting?'Paste the reply they sent you':undefined)+(parts.length?button('discard-parts','Discard partial update','link'):''));
  listenReceive();
}
function exchange(){
  const site=mode==='web'&&relayAvailable();
  sheet('Exchange contact cards','<p>Send your card privately and ask for theirs. Open each other’s cards and compare both codes on a trusted call.</p>'+
   (site?'<p>For live chat, both open your conversation and choose <b>Connect together → Connect via this site</b>. You can also exchange encrypted files.</p>':
    '<p>Open your chat and choose <b>More ways → Send encrypted file</b>. Send the file privately. For live chat across networks, both people need the same site with forwarding.</p>')+
   (offersCardLink()?tab('card-link','Make a contact link','Include this site address','share'):'')+
   tab('card','Share my card','Name and public keys','share')+tab('receive','Open a card or update','From a person you know','folder')+
   withContactLabels(book.contacts()).map(c=>tab('pack','Send to '+c.name,'Their chat and board','lock',c.id)).join(''));
}
// A scanned URL cannot navigate without a separate decision. Accept only
// the canonical, private IPv4 origins printed by the peer.
function reviewDeviceLink(raw){
  const text=String(raw).trim();
  let u;
  try{u=new URL(text);}catch{}
  if(!u || text!==u.origin+'/'+u.hash || u.protocol!=='https:' ||
     !/^#link=[\w-]{43}$/.test(u.hash) ||
     !/^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(u.hostname) ||
     !/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname))
    throw Error('Choose a private device link from your own computer.');
  sheet('Open your group?','<p>Check this address against the link on your own computer.</p><p class="pair-code break">'+esc(u.origin)+'</p>'+
    '<p class="sub">Your group opens in a new tab. Your chats here stay separate. Stop if the browser shows a certificate warning.</p>'+
    '<a id="open-device" class="button primary" href="'+esc(u.href)+'" target="_blank" rel="noopener noreferrer">Open my group</a>'+button('close','Cancel','link'));
}
function linkToPeer(){
  sheet('Link to my computer','<p>On your computer, open Settings → Linked devices → Link a device. Scan the code here or use your phone’s camera.</p>'+
    button('scan-link','Scan device code','primary','qr')+
    '<form id="paste-link" class="stack"><label>Or paste your private device link<input id="private-url" type="password" autocomplete="off" spellcheck="false" required></label><button class="secondary">Check link</button></form>'+
    '<p class="sub">Your peer needs private HTTPS enabled. The link expires in two minutes.</p>');
  $('paste-link').onsubmit=e=>{e.preventDefault();handle(()=>reviewDeviceLink($('private-url').value));};
}
function connections(){
  sheet('Connect with someone',(book.contacts().length?tab('group-new','Start a group','A new chat or board for three people','people'):'')+tab('invite','Nearby','Invite someone on the same Wi-Fi','share')+
    tab('exchange','Far away',relayAvailable()?'Exchange cards for live chat via this site':'Exchange cards for encrypted files','people')+
    tab('receive','Use an invitation','Scan a QR code or open a link or file','arrive')+
    tab('link-peer','Link to my computer','Use the same group and inbox','qr')+(!DESKTOP?helperTab():'')+
    (pairing?button('resume','Resume current invitation','secondary','refresh'):''));
}
async function inspectCode(input,fromTab=false){
  const pending=pairing,initial=profile;
  const visible=watchStep();
  const outdated=()=>mode!=='web'||pending!==pairing||profile!==initial||pending?.together||!visible();
  if(outdated())return;
  if(String(input).trim().startsWith('R2.')||String(input).includes('\nR2.')){
    const result=await collectFrames(input,parts);
    if(outdated())return;
    if(!result.code){
      parts=result.frames;
      sheet('Waiting for more parts','<p>'+parts.length+' of '+result.total+' parts received. Keep this tab open.</p><p class="help">Missing '+result.missing.slice(0,36).join(', ')+(result.missing.length>36?'…':'')+'</p>'+receiveBox('Paste more parts')+button('discard-parts','Discard partial update','link'));
      listenReceive();return;
    }
    parts=[];input=result.code;
  }
  const code=extract(input);
  if(!profile){
    if(/^CR[PGJ]2\./.test(code))throw Error('Open this update on your paired device.');
    let invitation;
    if(code.startsWith('CR2.')){
      const remote=await readDirect(code);
      if(outdated())return;
      invitation={code,name:remote.profile.name,expires:remote.expires};
      if(remote.type==='answer'){
        if(channel)channel.postMessage({response:code});
        sheet('Return to your invitation','<p>If your invitation is still open in the same browser, return to that tab to check the connection.</p><p class="sub">Otherwise copy this reply into the app that sent the invitation.</p>'+shareBlock(code,'reply'));return;
      }
    }
    if(code.startsWith('CRC2.')){
      const card=await book.readCard(code);if(outdated())return;
      invitation={code,name:card.name,card:true};
    }
    if(!invitation||profile||mode!=='web'||$('register')?.dataset.busy)return;
    incoming=invitation;closeSheet();home();
    const heading=$('client').querySelector('h1');
    heading.tabIndex=-1;heading.focus({preventScroll:true});
    return;
  }
  incoming=null;
  if(code.startsWith('CRJ2.')){
    const result=await book.unpackConsent(input);
    if(outdated())return;
    const details='<p class="break">'+groupName(result.name)+' · '+groupFormat(result)+' for three</p>'+
      '<p class="break">From '+groupName(person(result.profile.id))+'</p>'+
      '<p class="sub">Sender · '+shortKey(result.profile.id)+'</p>'+
      '<p class="sub">Group · '+shortKey(result.id)+'</p>';
    if(!result.changed){
      sheet('Already up to date',details+button('group-review','See members','primary','people',result.id)+
        button('close','Close','link'));
      return;
    }
    reviewSheet({code:input,owner:book},'Save membership update?',details+
      '<p>This saves an invitation or a member’s decision. It won’t approve an introduction or join for you. No posts are included.</p>'+
      button('consent-import','Save and review','primary','check')+button('close','Cancel','link'));
    return;
  }
  if(code.startsWith('CRG2.')){
    const result=await book.unpackGroup(code);
    if(outdated())return;
    const group=groupById(result.id);
    if(group?.status!=='active')throw Error('This group is no longer available.');
    reviewSheet({code},'Add to '+group.name+'?',
      '<p class="break" data-update-room="'+esc(result.id)+'">Group update from <bdi>'+esc(groupPerson(group,result.profile.id))+'</bdi>. The file contains '+result.count+
      ' signed post'+(result.count===1?'':'s')+'. '+result.missing+' new here.</p><p class="sub">These posts can sync with everyone in this group.</p>'+
      '<details><summary>Check sender and conversation</summary><p class="break">Sender · '+shortKey(result.profile.id)+
      '</p><p class="break">Conversation · '+shortKey(result.id)+'</p></details>'+
      button('group-import','Add group posts','primary','check')+button('close','Cancel','link'));
    return;
  }
  if(code.startsWith('CRP2.')){
    const result=await book.unpack(code);if(outdated())return;
    reviewSheet({code,...result},'Import messages?','<p>From '+esc(person(result.profile.id))+' · '+result.count+' signed message'+(result.count===1?'':'s')+' in this file.</p><p class="sub">Only messages you don’t have will be added.</p>'+button('import','Add messages','primary','check'));
    return;
  }
  if(code.startsWith('CRC2.')){
    const peer=await book.readCard(code);if(outdated())return;
    if(book.contacts().some(c=>c.id===peer.id)){
      await book.checkSaved(peer.id,peer);
      if(outdated())return;
      const name=withContactLabels(book.contacts()).find(c=>c.id===peer.id).name;
      reviewSheet({owner:book,peer},'Open your conversation?',
        '<p class="break">This card matches your saved contact <bdi>'+esc(name)+'</bdi>.</p>'+
        '<div class="pair-code">'+shortKey(peer.id)+'</div>'+
        '<p class="sub">Return to the chat or board you last used with them on this device. Opening it won’t start a connection.</p>'+
        button('open-contact','Open conversation','primary','next')+button('close','Cancel','link'));
      focusMeeting();
      return;
    }
    reviewSheet({owner:book,peer,code},'Add '+peer.name+'?',describeCard(peer)+'<p>Ask '+esc(peer.name)+' to read the code on their contact card to you. If it matches, save this contact.</p><div class="pair-code">'+shortKey(peer.id)+'</div>'+button('add-card','The codes match','primary','check')+button('close','Cancel','link'));
    return;
  }
  const {type,profile:other}=await readDirect(code);
  if(outdated()||(fromTab&&type!=='answer'))return;
  if(type==='answer'&&!pairing){
    channel?.postMessage({response:code});
    sheet('Return to your invitation','<p>Switch to the tab that sent the invitation. If it’s open in another browser, copy this reply there.</p>'+shareBlock(code,'reply'));return;
  }
  if(other.id===profile.id)throw Error('This is your own invitation. Share it with someone else.');
  if(type==='answer'&&pairing?.expected&&pairing.expected!==other.id)throw Error('This reply belongs to someone else. Check who received the invitation.');
  if(type==='answer'){
    await pending.host.checkReply(code);
    if(pending.expected)await book.checkSaved(pending.expected,other);
    if(outdated()||pending.host.info().status!=='waiting')return;
  }
  // Two saved contacts can also cross invitations on the legacy link path.
  // Keep one live offer until its owner has explicitly chosen to replace it.
  if(type==='offer'&&pending?.expected===other.id&&pending.host.info().status==='waiting'&&profile.id<other.id){
    pairSheet(pending);throw Error('You both sent invitations. Keep this one open and ask them to reply to yours.');
  }
  const replace=type==='offer'&&pending?'<p class="notice">Preparing this reply will cancel your current invitation'+
    (pending.expected?' with '+esc(person(pending.expected)):'')+'.</p>':'';
  reviewSheet({code,peer:other,type,pending},type==='offer'?'Connect with '+other.name+'?':'Reply from '+other.name,
    describeCard(other)+replace+'<p>Confirm the '+(type==='offer'?'invitation':'reply')+' came from '+esc(other.name)+'. You’ll compare a shared code before any conversation is exchanged.</p><p class="sub">A direct connection reveals your local network address to the other device. Only continue with someone you know.</p>'+
    '<details><summary>Contact fingerprint</summary><div class="pair-code">'+shortKey(other.id)+'</div></details>'+
    button('accept-direct',type==='offer'?'Prepare my reply':'Check connection','primary','check')+button('close','Cancel','link'));
}
// A group connection has no authority over a personal conversation,
// even when both are open to the same person in this tab.
const linkKey=(id,scope)=>scope?scope+'.'+id:id;
// Keep trust separate from reachability. Only the same, mutually approved
// live channel can resume. A wake-up is a hint, never permission to dial.
function activeLink(p){
  return !p.cancelled&&p.detach&&p.local&&p.other&&
    links.get(linkKey(p.host.info().remote?.id,p.scope))===p;
}
async function catchUp(p,ask){
  if(!activeLink(p)||p.paused)return;
  if(p.via&&p.relay&&!DESKTOP)refreshHelpers();
  if(!activeLink(p)||p.host.info().status!=='connected')return;
  const {remote,binding}=p.host.info();
  if(ask&&p.resume)p.host.send({type:'RESYNC',binding,...(p.scope?{room:p.scope}:{})});
  if(!activeLink(p))return;
  if(p.scope)await book.syncGroup(p.scope,remote.id,true);
  else await book.sync(remote.id,true);
}
function scheduleCatchUp(p,ask=true){
  const timer=ask?'wake':'replyTimer',deadline=ask?'nextWake':'nextReply';
  if(!activeLink(p)||p.paused||p[timer])return;
  // A single transition may fire ICE, pageshow, visibility and online.
  // Keep a trailing attempt for a second interruption during cooldown.
  const wait=Math.max(0,(p[deadline]||0)-performance.now());
  p[timer]=setTimeout(()=>{
    p[timer]=null;
    if(!activeLink(p)||p.paused)return;
    p[deadline]=performance.now()+5000;
    catchUp(p,ask).catch(()=>{
      if(activeLink(p)){
        dropPair(p);toast('Couldn’t refresh this connection. Check your saved conversation.');
      }
    });
  },wait);
}
function wakeLinks(){
  if(mode!=='web'||document.hidden)return;
  if(!DESKTOP)refreshHelpers();
  for(const p of links.values())scheduleCatchUp(p);
}
document.addEventListener('visibilitychange',wakeLinks);
window.addEventListener('online',wakeLinks);
window.addEventListener('pageshow',e=>{if(e.persisted)wakeLinks();});
function disconnectPair(p){
  // Only an explicit Disconnect after mutual approval can send END.
  dropPair(p,false,!!(p?.relay&&p.canEnd&&activeLink(p)));
}
function dropPair(p,quiet=false,announce=false){
  if(!p)return;
  if(pairing===p)pairing=null;
  const id=p.host.info().remote?.id;
  const key=linkKey(id,p.scope);
  if(links.get(key)===p)links.delete(key);
  p.cancelled=true;clearTimeout(p.meetDeadline);
  p.supportStop?.abort();
  p.path?.stop();
  clearTimeout(p.wake);clearTimeout(p.replyTimer);clearTimeout(p.deadline);p.stopScan?.();p.detach?.();
  if(announce)p.host.end();
  else {p.controller?.abort();p.host.close();}
  if(!quiet&&mode==='web'&&$('layout'))paint();
}
function startPair(expected='',scope=''){
  if(pairing)dropPair(pairing);
  const p={expected,scope,local:false,other:false,returnTo:current()?.peer?here:''};
  p.handlers={sign:book.sign,scope,onInterrupted:paused=>{
    if(p.cancelled)return;
    p.paused=paused;
    if(paused)p.detach?.pause();
    if(pairing===p){
      if(dialog.open&&($('matching')||$('pair-wait')||$('pair-paused')))pairSheet(p);
      return;
    }
    if(!activeLink(p))return;
    if(p.supported)updateHelper(p);
    if(!paused)scheduleCatchUp(p);
    if(mode==='web'&&$('layout'))paint();
  },onFrame:async frame=>{
    if(p.cancelled)return;
    if(frame?.type==='READY'){
      if(frame.binding!==p.host.info().binding||(scope?frame.room!==scope:frame.room!==undefined))
        throw Error('Connection does not match.');
      if(!p.other){
        p.supported=!DESKTOP&&!scope&&!p.via&&frame.help===1;
        p.canMatch=p.supported&&frame.helpMatch===1;
        p.helpPeriod=p.supported&&frame.helpPeriod===1;
        p.canAskAgain=p.helpPeriod&&frame.helpAgain===1;
        // Pin each capability to its own transport on the first READY.
        // Only a direct connection can join the two volunteers.
        p.canTeam=p.supported&&(p.relay?!!p.expected&&frame.helpTeamSite===1:frame.helpTeam===1);
        p.groups=!p.via&&!scope&&!p.relay&&frame.groups===1;
        p.remoteMembership=!!(!p.via&&p.relay&&p.expected&&!scope&&frame.membership===1);
        p.resume=frame.resume===1;
        p.canEnd=!!(!p.via&&p.relay&&frame.end===1);
      }
      p.other=true;await attachPair(p);return;
    }
    if(p.attaching)await p.attaching;
    if(!p.detach||!p.local||!p.other)throw Error('Unconfirmed connection.');
    if(!DESKTOP&&typeof frame?.type==='string'&&frame.type.startsWith('TWO')){
      helperFrame(p,frame,true);
      return;
    }
    if(typeof frame?.type==='string'&&frame.type.startsWith('HELP')){
      if(!DESKTOP)helperFrame(p,frame,false);
      return;
    }
    if(p.relay&&frame?.type==='END'){
      if(!p.canEnd||frame.binding!==p.host.info().binding||frame.room!==(scope||undefined)||
          Object.keys(frame).length!==(scope?3:2))throw Error('Connection does not match.');
      p.host.close();
      return;
    }
    if(frame?.type==='RESYNC'){
      if(!p.resume||frame.binding!==p.host.info().binding||frame.room!==(scope||undefined))return;
      // A request elicits only the ordinary inventory, never another request.
      return scheduleCatchUp(p,false);
    }
    if(scope)await book.receiveGroup(scope,p.expected,frame);
    else await book.receive(p.host.info().remote.id,frame);
  },onStatus:status=>{
    if(p.cancelled)return;
    if(status==='connected'){
      if(p.together&&!activeMeeting(p)){dropPair(p);return;}
      p.stopScan?.();
      if(p.together||p.visible?.())pairSheet(p);
      else toast('Ready to compare codes. Choose + to resume your invitation.');
    }
    if(status==='closed'||status==='failed'){
      const was=links.get(linkKey(p.host.info().remote?.id,scope))===p;
      dropPair(p);
      if(was)toast('Disconnected. Your messages stay on this device.');
      else if(p.together){if(dialog.open)meetingFailed(p);}
      else if(mode==='web'&&p.visible?.())pairFailed(p);
      else if(mode==='web')toast('The invitation ended. You can start a new one.');
    }
  }};
  p.host=createDirect(p.handlers);pairing=p;return p;
}
// Closing during comparison looks the same as losing the connection.
// Keep that choice private and use only the step shown on this device.
const comparisonEnded='The other person may have cancelled, or the connection may have dropped. Try again if you both want to.';
function pairFailed(p){
  const advice=p?.comparisonShown?comparisonEnded:'Keep both apps open on the same Wi-Fi. Some networks prevent devices from talking to each other.';
  sheet(p?.comparisonShown?'Connection ended':'Couldn’t connect','<p>'+advice+'</p>'+button('invite','Try a new invitation','primary','refresh')+button('exchange','Use contact cards instead','secondary','folder'));
}
function choosePair(expected,nearby){
  const p=pairing;
  if(!nearby&&p.expected===expected&&!p.together)return pairSheet(p);
  const original=p.expected||p.host.info().remote?.id;
  const label=original&&members.some(c=>c.id===original)?' with '+esc(person(original)):'';
  sheet('A connection is in progress','<p>You already started an invitation'+label+'.</p>'+
    button('resume','Continue it','secondary','refresh')+
    button(nearby?'switch-together':'switch-offer',expected?'Cancel it and connect with '+person(expected):'Cancel it and start a new invitation','primary','',expected));
}
async function offer(expected='',groupContact=''){
  if(pairing)return choosePair(expected,false);
  sheet('Preparing invitation','<p>Finding this device on your local network…</p>');
  const p=startPair(expected);p.groupContact=groupContact;
  p.visible=watchStep();
  try{p.code=await p.host.offer(profile);if(p.visible?.())pairSheet(p);}
  catch{if(!p.cancelled){dropPair(p);if(p.visible?.())pairFailed();}}
}
function pairSheet(p){
  if(pairing!==p||p.cancelled)return;
  if(p.assisted&&!p.signalled)return;
  function show(title,body){
    sheet(title,body);p.visible=watchStep();
  }
  const {status,binding,remote}=p.host.info();
  const stop=p.together?meetingStop():button('cancel-pair','Cancel invitation','link');
  if(status==='connected'){
    clearTimeout(p.meetDeadline);
    if(p.paused)return show('Reconnecting…','<p id="pair-paused">Keep both apps open. Wait for the connection before continuing.</p>'+stop);
    if(p.local){
      show('Waiting for '+(p.scope?p.member:remote.name),(p.scope?'<p>Only '+groupName(p.title)+' will sync here.</p>':'')+
        '<p id="pair-wait">Ask them to confirm the same code. Keep both apps open.</p><div class="pair-code">'+keyCode(relayDecode(binding,32))+'</div>'+stop);
      return;
    }
    const label=p.scope?p.member:p.expected?person(p.expected):remote.name;
    const intro=p.scope?'<p>Sync only <b>'+groupName(p.title)+'</b> with '+groupName(label)+'?</p>':describeCard(remote);
    const route=p.via?'<p>'+(p.relay?'Via ':'Introduced by ')+groupName(p.via)+(p.team?' and another helper':'')+'</p>':p.relay?'<p>Via this site · Encrypted. The site can see both addresses, timing and traffic volume.</p>':'';
    show('Compare with '+label,route+intro+'<p>Read this code to each other in person or on a call. Confirm only if all five groups match.</p>'+
      (p.scope?'<p class="sub">All three members can read and pass along group posts. This connection keeps private chats and other groups separate.</p>':
        p.via?'<p class="sub">Only your private chat and board will sync, including offline posts. '+(p.team?'Either helper can end this connection.':p.relay?'The helper can stop forwarding at any time.':'This direct connection can continue without the helper.')+'</p>':
        p.relay?'<p class="sub">Your chat and board will sync, including posts written offline.</p>'+
          '<label class="row"><input id="relay-membership" type="checkbox" aria-describedby="membership-detail"><span>Exchange pending group invitations and decisions</span></label>'+
          '<p class="sub" id="membership-detail">Only if you both choose this, for this connection. You still approve introductions and joining separately. Group posts stay separate.</p>':
        '<p class="sub">Both devices will sync your chat and board, including posts written offline. Compatible versions also exchange group invitations and posts from groups you share.</p>')+
      '<div class="pair-code" id="matching">'+keyCode(relayDecode(binding,32))+'</div>'+button('approve','The codes match','primary','check')+stop);
    p.comparisonShown=true;
    if(p.together)$('sheet-title').focus({preventScroll:true});
  }else if(p.together)show('Connecting','<p>Keep both screens open to compare codes.</p>'+stop);
  else if(p.code&&status==='waiting'){
    const target=p.expected?person(p.expected):'one person';
    show(p.expected?'Reconnect with '+target:'Invite someone',
      '<p>Send this invitation privately to <bdi>'+esc(target)+'</bdi> on your Wi-Fi. Keep this screen open.</p>'+
      '<p class="sub">It includes your name and local connection details. They have 15 minutes to reply.</p>'+
      shareBlock(p.code,'invitation')+'<hr><p>When they send a reply, open it here to compare codes.</p>'+
      button('receive','I have their reply','secondary','arrive')+stop);
  }else if(p.code&&p.answer){
    show('Send your reply to '+remote.name,'<p>This lets your devices connect. Return here after sharing to compare a code.</p>'+shareBlock(p.code,'reply')+stop);
  }else show('Connecting','<p>Keep both apps open. This may take a moment.</p>'+stop);
}
async function attachPair(p){
  if(!p.local||!p.other||p.cancelled||p.attaching)return;
  if(p.together&&!activeMeeting(p)){dropPair(p);return;}
  p.attaching=(async()=>{
    const other=p.host.info().remote;
    const key=linkKey(other.id,p.scope);
    const old=links.get(key);if(old)dropPair(old);
    const send=frame=>p.host.send(frame);
    send.paged=p.relay===true;
    p.membership=send.membership=p.allowMembership===true&&p.remoteMembership===true;
    p.detach=p.scope?await book.attachGroup(p.scope,p.expected,other,send):
      p.expected?await book.attachSaved(p.expected,other,send,p.groups):await book.attach(other,send,p.groups);
    if(p.cancelled){p.detach();return;}
    if(p.paused)p.detach.pause();
    if(p.together&&!activeMeeting(p)){dropPair(p);return;}
    clearTimeout(p.deadline);p.code='';p.stopScan=null;
    // Dismissing a direct invitation after approval leaves the agreement
    // in place. It does not authorize a future change of writing target.
    const foreground=p.visible?.()&&dialog.open;
    p.visible=null;
    links.set(key,p);pairing=null;
    if(p.supported&&!p.paused)updateHelper(p);
    if(foreground)closeSheet();
    if(p.scope){
      // Keep the selected group, scroll position, reply target and draft.
      showBook();
      if(foreground)$('ribbon')?.querySelector('[data-act=group-connect]')?.focus({preventScroll:true});
      await book.syncGroup(p.scope,other.id);
      return;
    }
    const resume=current()?.peer===other.id&&p.returnTo&&here===p.returnTo?p.returnTo:null;
    showBook();
    if(foreground)showThread(resume||savedRoom(other.id));
    else toast('Connected. Your conversation is in the list.');
    await book.sync(other.id);
    if(p.allowMembership&&!p.membership&&activeLink(p))
      toast('Chat and board connected. To exchange invitations, both people must choose that option.');
    if(foreground&&p.groupContact&&p.groupContact!==other.id&&!p.cancelled&&current()?.peer===other.id&&!dialog.open){
      if(!p.groups)toast('Both people need a version with group support to start a group.');
      else newGroupForm([p.groupContact,other.id]);
    }
  })();
  await p.attaching;
}
