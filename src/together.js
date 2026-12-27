// A returning pair can agree on who goes first without a presence service.
// Compare canonical, case-sensitive public IDs using the same order everywhere.
// The order has no effect on permissions or message direction.
function moreWays(){
  const room=current(),id=room?.peer;
  if(!id||mode!=='web')return;
  // Pin the choice to the message shown here. A later post from another
  // tab must never change what gets shared after someone reads the preview.
  const last=room.format==='chat'&&all.findLast(e=>e.room===room.id&&e.author===profile.id&&e.signature);
  connectionOptions(id,'More ways to connect','<p class="break">To reach <bdi>'+esc(person(id))+'</bdi> later, send a file privately. Drafts stay here.</p>',
    (last?'<div class="stack tight"><p class="sub">Your last saved chat message</p>'+
      '<p class="break" dir="auto" data-message-room="'+esc(room.id)+'" data-message-preview="'+esc(last.id)+'">'+
      esc(last.content.length>140?last.content.slice(0,140)+'…':last.content)+'</p>'+
      button('share-post','Send just this message','primary','lock',last.id)+'</div>':'')+
    '<p class="sub">To include your whole chat and shared board</p>'+
    button('pack','Send encrypted file','secondary','lock',id)+button('receive','Open their file','secondary','folder')+
    (relayAvailable()&&!pairing&&!links.has(id)?button('guest-open','Use a guest invitation','secondary','people',id):'')+
    '<p>On the same Wi-Fi, one of you can send an invitation.</p>'+
    button('reconnect','Send an invitation','secondary','share')+
    button('receive','Open an invitation','secondary','arrive')+
    (offersCardLink()?'<p>Help them find this conversation again on their device.</p>'+
      button('card-link','Make a contact link','secondary','share'):''));
}
function activeMeeting(p){
  return p?.together&&p===pairing&&!p.cancelled&&dialog.open&&mode==='web'&&
    (!p.scope||(here===p.scope&&groupById(p.scope)?.status==='active'));
}
function cancelMeeting(){
  if(pairing?.together)dropPair(pairing);
}
dialog.addEventListener('close',()=>{if(!dialog.open)cancelMeeting();});
window.addEventListener('pagehide',()=>{
  if(pairing?.together){cancelMeeting();closeSheet();}
  for(const p of links.values())if(p.relay)dropPair(p);
});
window.addEventListener('offline',()=>{
  if(pairing?.relay){
    const p=pairing;
    dropPair(p);
    if(dialog.open)meetingFailed(p);
  }
  for(const p of links.values())if(p.relay)dropPair(p);
});
function checkMeetingMember(p,peer){
  return p.scope?book.checkGroupMember(p.scope,p.expected,peer):book.checkSaved(p.expected,peer);
}
function meetingAvailable(){
  return !!document.querySelector('meta[name="forum-meet"][content="1"]')&&
    window.isSecureContext&&['http:','https:'].includes(location.protocol)&&
    ['/','/index.html'].includes(location.pathname);
}
function canStartFromCard(peer){
  return mode==='web'&&peer&&!pairing&&!links.has(peer)&&meetingAvailable()&&relayAvailable();
}
function talkAfterSaving(peer,guided=guestCardStep()){
  if(guided&&!links.has(peer)&&!pairing&&relayAvailable()){
    return '<p>Once you’ve both saved the cards, reopen the invitation your helper sent you. If it expired, ask for a new one.</p>'+
      button('receive','Open helper invitation','primary','arrive');
  }
  if(!canStartFromCard(peer))return '';
  return '<div class="stack tight"><p id="first-live-note" class="break">Once you and <bdi>'+esc(person(peer))+
    '</bdi> have saved each other’s cards, both choose this on <bdi>'+esc(location.host)+'</bdi> at the same time.</p>'+
    '<p class="sub" id="first-live-privacy">The site sees both network addresses, timing and traffic volume. '+
    'Your encrypted chat and board sync only after you compare a new code and both approve.</p>'+
    '<button type="button" data-act="first-live" class="secondary" aria-describedby="first-live-note first-live-privacy">'+
    ic('lock')+'Connect via this site</button></div>';
}
async function together(expected,scope='',manual=false,viaSite=false,helper=null){
  if(mode!=='web'||!expected||links.has(linkKey(expected,scope)))return;
  const g=scope?groupById(scope):null;
  if(scope?(here!==scope||g?.status!=='active'):expected!==current()?.peer)return;
  if(pairing?.together&&!dialog.open)cancelMeeting();
  if(helper&&(scope||manual||viaSite||pairing))throw Error('Finish your other connection first.');
  if(pairing){
    if(!scope&&!pairing.scope)return choosePair(expected,true);
    return sheet('One connection at a time','<p>Finish or cancel the invitation already open on this device.</p>'+
      button('resume','Continue invitation','primary')+button('cancel-pair','Cancel invitation','link'));
  }
  const pinned=(g?g.profiles:book.contacts()).find(c=>c.id===expected&&c.id!==profile.id);
  if(!pinned)throw Error('Choose someone in this conversation.');
  const p=startPair(expected,scope);
  p.together=true;
  p.member=g?groupPerson(g,expected):person(expected);
  p.title=g?.name;
  p.first=profile.id<expected;
  sheet('Connect with '+p.member,'<p>Preparing this device…</p>'+meetingStop());
  p.deadline=setTimeout(()=>{
    if(p!==pairing)return;
    dropPair(p);
    if(dialog.open)meetingFailed(p);
  },15*60*1000);
  try{
    await checkMeetingMember(p,pinned);
    if(!activeMeeting(p))return;
    if(helper){
      p.pinned=pinned;
      if(helper.team){
        p.team=helper.team;
        p.via='Two helpers';
        return startRelay(p);
      }
      if(helper.guest){
        p.via='a guest helper';
        p.guest=helper.guest;
        p.offerNumber=helper.number;
        p.path=helper.path;
        if(p.path.signal.aborted)throw Error('The guest connection ended.');
        p.path.signal.addEventListener('abort',()=>helperEnded(p),{once:true});
        return startRelay(p);
      }
      p.via=person(helper.link.peer);
      p.offerNumber=helper.number;
      p.path=helpers.use(helper,p.expected);
      p.path.signal.addEventListener('abort',()=>helperEnded(p),{once:true});
      return helper.mode==='carry'?startRelay(p):startMeeting(p);
    }
    // A decision to use the current site must never switch to a different
    // transport or reveal network details through a new direct invitation.
    if(viaSite&&(!meetingAvailable()||!relayAvailable()))throw Error('Site forwarding is unavailable. Choose another way to connect.');
    if(!manual&&meetingAvailable()){
      p.pinned=pinned;
      return viaSite&&relayAvailable()?startRelay(p):meetingChoice(p);
    }
    if(p.first)p.code=await p.host.offer(profile);
    if(activeMeeting(p))meetingSheet(p);
  }catch(e){
    if(activeMeeting(p)){dropPair(p);meetingFailed(p,e.message);}
  }
}
const meetingStop=()=>button('cancel-pair','Cancel','link');
function focusMeeting(){
  const title=$('sheet-title');
  title.tabIndex=-1;title.focus({preventScroll:true});
}
const manualChoice=()=>button('meet-manual','Use QR or text','secondary','qr');
function relayAvailable(){
  return !!document.querySelector('meta[name="forum-relay"][content="1"]');
}
function siteChoice(p){
  return '<p class="sub">Far away? This site can pass encrypted '+(p.scope?'posts from this group only':'messages from your chat and board. Group invitations are optional')+'. It sees both network addresses, timing and traffic volume.</p>'+
    button('via-relay','Connect via this site','primary','lock');
}
function meetingChoice(p){
  if(relayAvailable()){
    sheet('Connect with '+p.member,
      (p.scope?'<p>Only <b>'+groupName(p.title)+'</b> will sync.</p>':'')+
      '<p>Ask them to open this conversation too. Both choose the same option, then compare a code before messages sync.</p>'+
      '<p class="sub">On the same Wi-Fi, connect directly. This site sees addresses and timing while it passes encrypted connection details.</p>'+
      button('meet','Connect without scanning','primary')+
      siteChoice(p)+'<p class="sub">To skip the site, exchange codes directly on your Wi-Fi.</p>'+
      manualChoice()+meetingStop());
  }else sheet('Connect with '+p.member,
    '<p>On the same Wi-Fi, both choose <b>Connect without scanning</b>. Then compare a short code.</p>'+
    (p.scope?'<p class="break">Only <b>'+groupName(p.title)+'</b> will sync after you both confirm.</p>':
      '<p>Your chat, board and shared groups sync after you both confirm.</p>')+
    '<p class="sub">This site passes encrypted connection details between you. It sees both network addresses and when you connect. Use QR or text to skip the site.</p>'+
    button('meet','Connect without scanning','primary')+manualChoice()+meetingStop());
  for(const el of dialog.querySelectorAll('[data-act=meet],[data-act=meet-manual],[data-act=via-relay]'))reviews.set(el,p);
  focusMeeting();
}
function manualMeeting(p){
  if(!p||!dialog.open||p!==reviews.get(dialog.querySelector('[data-act=meet-manual]')))return;
  if(pairing){
    if(!activeMeeting(p)||p.assisted)return;
    dropPair(p);
  }else if(!p.cancelled||!p.assisted)return;
  return together(p.expected,p.scope,true);
}
async function meetingRequest(row,signal,relay=false){
  const res=await fetch(relay?'/relay':'/meet',{method:'POST',body:JSON.stringify(row),signal,
    headers:{'Content-Type':'application/json'},mode:'same-origin',credentials:'omit',
    referrerPolicy:'strict-origin',cache:'no-store',redirect:'error'});
  if(res.status===204)return null;
  if(res.status!==200||res.headers.get('Content-Type')?.split(';')[0]!=='application/json')throw Error();
  const reader=res.body.getReader(),bytes=new Uint8Array(relay?90000:45000);
  let size=0;
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    if(size+value.length>bytes.length){await reader.cancel();throw Error();}
    bytes.set(value,size);size+=value.length;
  }
  const reply=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size)));
  if(Object.keys(reply).length!==1||typeof reply.data!=='string')throw Error();
  return reply.data;
}
function relayMeeting(p){
  if(!p||!dialog.open||!relayAvailable()||reviews.get(dialog.querySelector('[data-act=via-relay]'))!==p)return;
  if(p.cancelled&&!pairing&&p.assisted&&!p.relay)return together(p.expected,p.scope,false,true);
  if(activeMeeting(p)&&!p.assisted)return startRelay(p);
}
async function startRelay(p){
  if(!activeMeeting(p)||p.assisted||!p.pinned)return;
  p.assisted=true;p.relay=true;
  p.controller=new AbortController();
  const {signal}=p.controller;
  const stop=()=>{
    if(!activeMeeting(p))return;
    dropPair(p);meetingFailed(p);
  };
  p.meetDeadline=setTimeout(stop,85000);
  sheet('Connect with '+p.member,
    (p.team?'<p role="status">Looking for a connection for up to 20 seconds. Ask them to choose <b>Find a connection</b> now.</p>':
      p.guest?'<p role="status">Waiting for '+groupName(p.member)+' to choose Connect together for '+offerLabel(p.offerNumber)+'. Keep this open.</p>':
      p.via?helperWait(p):'<p id="relay-wait" role="status">Ask them to choose <b>Connect via this site</b> now. Keep both screens open. Waiting here won’t alert them.</p>')+
    '<p class="sub">Nothing syncs until you both compare and approve.</p>'+meetingStop());
  focusMeeting();
  try{
    const host=p.team?await book.findPath(p.expected,p.pinned,{
      signal,callers:p.team.map(row=>row.caller),onFrame:p.handlers.onFrame,onStatus:p.handlers.onStatus
    }):await book.siteLink(p.expected,p.scope,p.pinned,{
      signal,helperOrigin:p.path?.origin,helperPeriod:p.path?.period,exchange:p.path?p.path.exchange:(row,s)=>meetingRequest(row,s,true),
      onFrame:p.handlers.onFrame,onStatus:p.handlers.onStatus
    });
    if(!activeMeeting(p)||signal.aborted){host.close();return;}
    // The direct transport is still idle. No ICE gathering or offer on this path.
    p.host=host;
    if(p.team){
      if(!teamReady(p.expected,p.team))return stop();
      await host.start(host.review());
      if(!activeMeeting(p)||signal.aborted)return;
      p.via=person(host.info().via);
    }else await host.start();
    await checkMeetingMember(p,p.pinned);
    if(!activeMeeting(p)||signal.aborted)return;
    p.signalled=true;
    pairSheet(p);
  }catch{stop();}
}
async function startMeeting(p){
  if(!activeMeeting(p)||p.assisted||(!p.path&&p!==reviews.get(dialog.querySelector('[data-act=meet]'))))return;
  p.assisted=true;
  p.controller=new AbortController();
  const {signal}=p.controller;
  const stop=()=>{
    if(!activeMeeting(p))return;
    dropPair(p);
    meetingFailed(p);
  };
  p.meetDeadline=setTimeout(stop,90000);
  window.addEventListener('offline',stop,{signal});
  sheet('Connecting with '+p.member,(p.via?helperWait(p):'<p id="meet-wait" role="status">Ask them to choose <b>Connect without scanning</b> now. Keep both screens open.</p>')+meetingStop());
  focusMeeting();
  async function verify(code,type){
    const remote=code===undefined?null:await readDirect(code,p.scope);
    if(remote&&remote.type!==type)throw Error();
    await checkMeetingMember(p,remote?remote.profile:p.pinned);
    if(!activeMeeting(p)||signal.aborted)throw Error();
  }
  try{
    await book.meet(p.expected,p.scope,p.pinned,{
      signal,helperOrigin:p.path?.origin,helperPeriod:p.path?.period,
      exchange:async row=>{await verify();return p.path?p.path.exchange(row,signal):meetingRequest(row,signal);},
      offer:async()=>{await verify();return p.host.offer(profile);},
      answer:async code=>{await verify(code,'offer');return p.host.answer(code,profile);},
      accept:async code=>{await verify(code,'answer');return p.host.accept(code);}
    });
    // Both descriptions arrived. From here the two browsers can finish
    // connecting and comparing without a live route to the volunteer.
    if(p.path){
      const path=p.path;
      p.path=null;
      path.stop();
    }
    await verify();
    p.signalled=true;
    pairSheet(p);
  }catch{stop();}
  finally{window.removeEventListener('offline',stop);}
}
function meetingFailed(p,reason){
  if(p.via){
    connectionOptions(p.expected,'Connection ended','<p role="alert">The temporary route is no longer available. Your saved messages stay here.</p>'+
      '<p>Check with both people before trying another offer. You can also pass an encrypted file.</p>',
      button('pack','Send an encrypted file','secondary','folder',p.expected)+button('close','Done','link'));
    return;
  }
  if(p.assisted){
    const advice=p.comparisonShown?comparisonEnded:p.relay?
      'Keep both screens open on the same site, check the clocks and try again. You can also exchange an encrypted file.':
      'Check that both devices are on the same Wi-Fi, have the correct time and opened the same site. Or use QR or text together.';
    const problem='<p id="'+(p.relay?'relay':'meet')+'-problem" role="alert">'+advice+'</p>';
    connectionOptions(!p.scope&&p.expected,p.comparisonShown?'Connection ended':'Couldn’t connect',problem,(!p.relay&&relayAvailable()?siteChoice(p):'')+
      manualChoice()+(p.scope?button('group-connect','Try again','secondary','refresh',p.scope)+
        button('group-review','Share a group update','secondary','folder',p.scope):
        button('together','Try again','secondary','refresh',p.expected)+
        button('pack','Send an encrypted file','secondary','folder',p.expected))+meetingStop());
    for(const el of dialog.querySelectorAll('[data-act=meet-manual],[data-act=via-relay]'))reviews.set(el,p);
    focusMeeting();
    return;
  }
  const advice=p.comparisonShown?comparisonEnded:'Try again with both screens open on the same Wi-Fi. Some networks block direct connections.';
  connectionOptions(!p.scope&&p.expected,'Connection ended','<p>'+esc(reason||advice)+'</p>',
    (p.scope?button('group-connect','Try again','primary','refresh',p.scope)+
      button('group-review','Share a group update','secondary','folder',p.scope):
      button('together','Try again','primary','refresh',p.expected)+
      button('pack','Send an encrypted file','secondary','folder',p.expected)));
}
function meetingSheet(p){
  const name='<bdi>'+esc(p.member)+'</bdi>';
  const send=!!p.code,receive=!p.answer;
  const intro=p.answer?'Show your reply to '+name+'. Keep this screen open until you both see a code to compare.':
    'On the same Wi-Fi, both choose <b>Connect together</b>. '+(p.first?
    'Show this to '+name+' first. Then scan their reply.':'Ask '+name+' to show you their code. You’ll show yours next.');
  const details='<details id="together-text"><summary>Use text instead</summary><div class="stack tight">'+
    (send?'<label>Share privately<textarea class="code" id="outgoing" rows="2" readonly>'+esc(p.code)+'</textarea></label>'+
      button('together-copy',p.answer?'Copy reply':'Copy my code','secondary','copy'):'')+
    (receive?'<form id="paste" class="stack tight"><label>Paste their '+(p.first?'reply':'code')+
      '<textarea class="code" rows="2" id="input-code" autocapitalize="off" spellcheck="false" autocomplete="off" required></textarea></label><button class="primary">Continue</button></form>':'')+
    '</div></details>';
  sheet('Connect with '+p.member,(p.scope?'<p class="sub">Only <b>'+groupName(p.title)+'</b> will sync on this connection.</p>':'')+
    '<p class="break">'+intro+'</p>'+
    (send?'<div id="together-qr">'+window.handoff.panel('together')+'</div>':'')+
    '<p class="sub">Codes share your name and local network details. This link syncs only after you both confirm.</p>'+
    (receive?button('together-scan',p.first?'Scan their reply':'Scan their code','primary','qr'):'')+
    details+meetingStop());
  focusMeeting();
  if(receive)$('paste').onsubmit=e=>{
    e.preventDefault();
    const text=$('input-code').value;
    handle(()=>meetingInput(p,text));
  };
  if(send){
    const root=$('together-qr');
    window.handoff.render(root,p.code,'together').catch(()=>{
      if(!activeMeeting(p)||!root.isConnected)return;
      root.textContent='This code is too large to show. Share the text below.';
      $('together-text').open=true;
    });
  }
}
function scanMeeting(p){
  if(!activeMeeting(p)||p.reading||p.answer)return;
  p.stopScan=window.handoff.scan(text=>handle(()=>meetingInput(p,text)),false,true);
}
async function copyMeeting(p){
  if(!activeMeeting(p)||!p.code)return;
  try{
    await navigator.clipboard.writeText(p.code);
    if(activeMeeting(p)&&$('outgoing'))dialog.querySelector('[data-act=together-copy]').textContent='Copied';
  }catch{
    if(activeMeeting(p)&&$('outgoing')){$('outgoing').focus();$('outgoing').select();}
  }
}
async function meetingInput(p,input){
  if(!activeMeeting(p)||p.reading||p.answer)return;
  const ready=()=>activeMeeting(p)&&p.host.info().status===(p.first?'waiting':'idle');
  if(!ready())return;
  p.reading=true;
  try{
    const code=extract(input);
    if(!code.startsWith('CR2.'))throw Error('Ask your contact to open Connect together.');
    const remote=await readDirect(code,p.scope);
    if(!ready())return;
    if(remote.type!==(p.first?'answer':'offer'))
      throw Error(p.first?'Scan the reply on their screen.':'Scan the first code on their screen.');
    await checkMeetingMember(p,remote.profile);
    if(!ready())return;
    if(p.first){
      await p.host.accept(code);
      if(activeMeeting(p)&&p.host.info().status==='connecting')pairSheet(p);
    }else{
      p.answer=true;
      sheet('Preparing your reply','<p>Keep both screens open.</p>'+meetingStop());
      p.code=await p.host.answer(code,profile);
      if(activeMeeting(p)&&p.host.info().status==='connecting')meetingSheet(p);
    }
  }catch(e){
    if(activeMeeting(p))throw e;
  }finally{p.reading=false;}
}
