// Browser trial. The volunteer sees both contacts. An offer tells each
// recipient only who volunteered and what kind of route is available.
// There is no query for the helper's contacts or the target's presence.
const helpers=helperLinks({onChange:helperChanged,digest:nacl.hash});
const offerLabel=n=>'<bdi class="offer-no" dir="ltr">Offer '+esc(n.slice(0,3))+' '+esc(n.slice(3))+'</bdi>';
const offerMode=o=>o.matching?'Help the first pair':o.mode==='carry'?'Carry messages':'Introduce only';
function offerRow(o){
  const hint=offerMode(o);
  return '<button type="button" class="tab" data-act="helper-pick">'+
    '<span class="pic">'+ic('people')+'</span><span class="fill break">'+groupName(person(o.link.peer))+
    '<span class="sub">'+offerLabel(o.number)+' · '+hint+'</span></span>'+ic('next')+'</button>';
}
// Never reorder, replace or activate a volunteer under a finger. Refreshing
// explicitly snapshots a new list. The filter only hides or shows old rows.
const refreshOffers='<button id="offer-refresh" data-act="helper-refresh" type="button" class="secondary" hidden>Show new offers</button>';
function numberPanel(routes=false){
  return '<div class="stack tight"><label for="offer-number">Find an offer by number</label>'+
    '<div class="row offer-filter"><input id="offer-number" class="fill" dir="ltr" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" aria-describedby="help-choices" placeholder="123 456">'+
    '<button type="button" id="offer-clear" class="link" hidden>Clear</button></div>'+
    '<p id="help-choices" class="sub" role="status">'+
      (routes?'Compare the word and the six digits. Helpers on a Route can have different names.':'Choose the same helper and offer number.')+
      ' Checking a number stays on this device.</p></div>';
}
// Compare the original objects. Equal numbers never select a connection.
// Lock the filter while a route is checked so no request can be hidden.
function numberFilter(offers,rows,hasRoutes=false){
  const input=$('offer-number'),clear=$('offer-clear'),status=$('help-choices');
  if(!input)return ()=>{};
  const initial=status.textContent;
  const messages={
    partial:'Enter all six digits.',
    invalid:'Use six digits, like 123 456.',
    missing:'No offer here with that number. Try a different one or ask a mutual contact for help.',
    ended:'That offer ended. Clear the number to see other choices.',
    multiple:'More than one offer used this number. Check the type of help and the helper before continuing.',
    one:hasRoutes?'One match. Check the word and number with your friend.':'One offer here. Check the helper and the type of help with your friend.'
  };
  let active=new Set(offers),late=false,locked=false;
  function filter(){
    if(locked)return;
    const {state,visible}=offerLookup(input.value,offers,active);
    rows.forEach((row,i)=>row.hidden=!visible[i]);
    const group=$('team-choices');
    if(group)group.hidden=!group.querySelector('label:not([hidden])');
    clear.hidden=!input.value;
    const full=active.size<offers.length?'An offer ended. Choose another helper or cancel.':initial;
    const text=(messages[state]||full)+(late?' New offers are available.':'');
    if(status.textContent!==text)status.textContent=text;
  }
  input.oninput=filter;
  input.onkeydown=e=>{if(e.key==='Enter')e.preventDefault();};
  clear.onclick=()=>{if(!locked){input.value='';input.focus();filter();}};
  filter();
  return (live,fresh,checked=false)=>{
    active=live;
    late=fresh;
    locked=checked;
    input.disabled=clear.disabled=locked;
    if(!locked)return filter();
    const hint='Uncheck your routes to change the search or choose a different offer.';
    if(status.textContent!==hint)status.textContent=hint;
  };
}
function watchOffers(target,offers){
  const el=$('offer-refresh');
  const picks=[...dialog.querySelectorAll('[data-act=helper-pick]')];
  const repeat=$('offer-duplicate');
  const filter=numberFilter(offers,picks);
  const snapshot=new Set(offers);
  reviews.set(el,{target,update(){
    const live=current()?.peer===target&&!links.has(target)?helpers.offers(target):[];
    const active=new Set(live.filter(o=>snapshot.has(o)));
    if(!active.size)return false;
    const cancel=dialog.querySelector('[data-act=close]');
    for(const [i,pick] of picks.entries()){
      if(pick.disabled||active.has(offers[i]))continue;
      if(pick===document.activeElement)cancel.focus();
      pick.disabled=true;
      pick.querySelector('.sub').textContent='Offer ended';
    }
    const routes=teamOffers(target);
    if(repeat&&[...live,...routes].some(o=>o!==offers[0]&&o.number===offers[0].number))repeat.hidden=false;
    const fresh=routes.length>0||live.some(o=>!snapshot.has(o));
    if(!fresh&&el===document.activeElement)cancel.focus();
    el.hidden=!fresh;
    filter(active,fresh);
    return true;
  }});
}
function helperList(target){
  if(!target||target!==current()?.peer||links.has(target))return;
  const offers=helpers.offers(target);
  if(teamOffers(target).length)return teamSearch(offers);
  if(!offers.length)return teamEnded();
  if(offers.length===1)return helperChoice(offers[0],target);
  sheet('Choose a helper','<p>Compare offers with '+groupName(person(target))+'. If one of you has a shorter list, start with a number from that list.</p>'+
    numberPanel()+
    offers.map(offerRow).join('')+refreshOffers+button('close','Cancel','link'));
  dialog.querySelectorAll('[data-act=helper-pick]').forEach((el,i)=>reviews.set(el,{offer:offers[i],target,offers}));
  watchOffers(target,offers);focusMeeting();
}
dialog.addEventListener('close',()=>{
  if(!dialog.open&&($('offer-refresh')||$('team-new')))$('sheet-body').replaceChildren();
});
let helpDirty=false;
function helperChanged(){
  if(helpDirty)return;
  helpDirty=true;
  queueMicrotask(()=>{
    helpDirty=false;
    if(mode!=='web'||!$('layout'))return;
    paint();
    if(!dialog.open)return;
    refreshTeamSheet();
    const stop=dialog.querySelector('[data-act=helper-stop]');
    const choosing=reviews.get($('offer-refresh'));
    const hosted=stop&&helpers.hosting();
    if(hosted?.round&&reviews.get(stop)===hosted&&$('help-ticket')){
      $('help-ticket').innerHTML=offerLabel(hosted.number);
      $('help-waiting').innerHTML=helperStatus(hosted);
      $('help-duration').textContent=hosted.round===1?'They can ask together for a second offer. Stop to end both.':'This is the last offer.';
    }
    if(hosted?.matching&&hosted.pair&&reviews.get(stop)===hosted&&$('help-waiting')){
      // Keep focus on the stop control when the match arrives.
      $('help-waiting').innerHTML=helperStatus(hosted);
    }
    if(stop&&reviews.get(stop)!==hosted||choosing&&!choosing.update()){
      sheet('Offer ended','<p role="status">This offer is no longer available.</p>'+button('close','Done','primary'));
    }
  });
}
// During an ICE pause retain only cancellations, never a request, a
// destination or a payload. This map belongs to one approved connection.
// Two active single-helper directions, one team and the bounded offers
// that could arrive before this connection recovers or is dropped.
function holdWithdrawal(p,type,lease){
  if(!p.paused||!activeLink(p)||!p.withdrawals||p.withdrawals.size>=10||
    !['HELPSTOP','TWOSTOP'].includes(type)||typeof lease!=='string'||!/^[0-9a-f]{32}$/.test(lease))return false;
  p.withdrawals.set(type+lease,{type,lease});
  return true;
}
function helperFrame(p,frame,team){
  if(!p.support||team&&!p.canTeam)return;
  if(p.paused){
    const opening=team?['TWOFIND','TWOWINDOW']:['HELPOFFER','HELPWINDOW','HELPNEXT'];
    if(opening.includes(frame.type))holdWithdrawal(p,team?'TWOSTOP':'HELPSTOP',frame.lease);
    return;
  }
  if(team)teamReceive(p.support,frame);
  else helpers.receive(p.support,frame);
}
function refreshHelpers(){
  pendingGuest?.caller?.refresh();
  pairing?.guest?.refresh();
  for(const p of links.values())p.guest?.refresh();
  helpers.refresh();
  teamHost?.adapter.info();
  for(const row of teamInbox.values()){
    if(row.ask){if(row.expired())row.stop();}
    else row.caller.refresh();
  }
  if(pairing?.team)pairing.host.info();
}
function updateHelper(p){
  if(p.support){
    if(p.paused){helpers.interrupt(p.support);teamInterrupt(p.support);}
    else if(p.withdrawals.size){
      const pending=[...p.withdrawals.values()];
      p.withdrawals.clear();
      for(const frame of pending)p.support.send(frame);
    }
    return;
  }
  if(!activeLink(p)||p.paused||p.via||p.scope||!p.supported)return;
  const controller=p.supportStop=new AbortController();
  p.withdrawals=new Map();
  controller.signal.addEventListener('abort',()=>p.withdrawals.clear(),{once:true});
  const link=Object.freeze({
    local:profile.id,peer:p.host.info().remote.id,authenticated:true,private:true,
    direct:p.canTeam===true&&!p.relay,site:p.canTeam===true&&p.relay===true,
    again:p.canAskAgain===true,matching:p.canMatch===true,timed:p.helpPeriod===true,signal:controller.signal,
    send:frame=>activeLink(p)&&!controller.signal.aborted&&
      (p.paused?holdWithdrawal(p,frame.type,frame.lease):p.host.send(frame))
  });
  helpers.attach(link);
  p.support=link;
}
function interruptHelpers(){
  for(const p of links.values())if(p.support){helpers.interrupt(p.support);teamInterrupt(p.support);}
}
window.addEventListener('pagehide',interruptHelpers);
window.addEventListener('offline',interruptHelpers);
function helperEnded(p){
  if(!p.path||p.cancelled)return;
  const waiting=activeMeeting(p);
  dropPair(p);
  if(waiting)meetingFailed(p);
  else toast('Temporary route ended. Your messages stay here.');
}
const helperWait=p=>'<p role="status">Ask '+groupName(p.member)+' to open your chat, tap <b>Find a connection</b> and choose the offer from '+
  groupName(p.via)+' ('+offerLabel(p.offerNumber)+'). Keep both screens open.</p>';
function helpEntry(waiting,wasWaiting=false){
  return teamHost||helpers.hosting()?['Manage help','Stop at any time']:
    waiting?['Review help request','Someone you know is asking for help']:
    wasWaiting?['Help request ended','Review other ways to help']:
    ['Help two people connect','Experimental · One temporary route'];
}
function helperTab(){
  if(mode!=='web')return '';
  const waiting=!teamHost&&!helpers.hosting()&&teamRequests().length>0;
  return '<div id="helper-tab" aria-live="polite"'+(waiting?' data-request':'')+'>'+
    tab('helper-open',...helpEntry(waiting),'people')+'</div>';
}
function helperStatus(hosted){
  if(hosted.matching&&!hosted.pair)return 'Waiting for two people to choose each other. Only the contacts you selected can use this offer.';
  const [a,b]=(hosted.pair||hosted.links).map(link=>groupName(person(link.peer)));
  if(hosted.round)return 'Offer '+hosted.round+' of 2 for '+a+' and '+b+'. Both offers share the original five minutes and 4 MiB plus overhead.';
  return hosted.matching?a+' and '+b+' requested the same connection. Their offer ends when you stop.':
    'Offer sent to '+a+' and '+b+'.';
}
const availableHelpers=()=>[...links.values()]
  .filter(p=>p.support&&activeLink(p)&&!p.paused).map(p=>p.support);
// Remember only that this tab left the checklist to open a chat or an
// invitation. The shortcut never retains a contact or grants permission.
const helperSetups=new WeakSet();
function endHelperSetup(){
  helperSetups.delete(book);
  const el=$('helper-guide');
  if(el)el.hidden=true;
}
window.addEventListener('pagehide',endHelperSetup);
function refreshHelperGuide(room){
  const el=$('helper-guide');
  if(!el)return;
  if(teamHost||helpers.hosting())return endHelperSetup();
  el.hidden=!helperSetups.has(book)||!room?.peer||room.format!=='chat';
  if(el.hidden)return;
  // Keep the controls and keyboard focus stable through connection changes.
  if(!el.firstChild)el.innerHTML='<span role="status" id="guide-progress"></span>'+
    '<button type="button" data-act="helper-continue" aria-describedby="guide-progress">Continue helper setup</button>'+
    iconBtn('helper-dismiss','Hide helper setup shortcut','close');
  const ready=availableHelpers().length;
  const progress=ready>=2?'Ready to choose':ready+' of 2 ready';
  if($('guide-progress').textContent!==progress)$('guide-progress').textContent=progress;
}
// Keep actions in place through a disconnect. Opening a chat never starts
// a handshake or volunteers this device. Both decisions still need consent.
function refreshHelperSetup(){
  const panel=$('helper-setup');
  if(!panel||!dialog.open)return;
  const ready=availableHelpers(),eligible=new Set(ready);
  const progress=ready.length>=2?'Ready to choose two people.':
    ready.length?'1 of 2 connected here · '+person(ready[0].peer):'0 of 2 connected here';
  if($('helper-progress').textContent!==progress)$('helper-progress').textContent=progress;
  if(ready.length<2&&$('helper-choose').contains(document.activeElement))focusMeeting();
  $('helper-choose').hidden=ready.length<2;
  for(const row of panel.querySelectorAll('[data-act=open]')){
    const p=links.get(row.dataset.peer),hint=row.querySelector('.sub');
    const text=!p?'Open chat to connect':p.paused?'Reconnecting…':
      eligible.has(p.support)?'Connected here':'This connection can’t carry an offer';
    if(hint.textContent!==text)hint.textContent=text;
  }
}
function helperSetup(extra){
  const contacts=withContactLabels(book.contacts());
  const chats=contacts.map(c=>{
    const room=book.room(c.id,'chat');
    return '<button type="button" class="tab" data-act="open" data-key="'+esc(room.id)+'" data-peer="'+esc(c.id)+'">'+
      '<span class="pic">'+ic('chat')+'</span><span class="fill break">'+groupName(c.name)+
      '<span class="sub"></span></span>'+ic('next')+'</button>';
  }).join('');
  const list=contacts.length>3?'<details><summary>Saved chats</summary>'+chats+'</details>':chats;
  sheet('Help two people connect','<div id="helper-setup" class="stack">'+
    '<p id="helper-progress" class="break" role="status"></p>'+
    '<div id="helper-choose" hidden>'+button('helper-open','Choose two people','primary','people')+'</div>'+
    '<p>Connect privately with each person in this tab. All three of you need the trial app. Keep the first chat connected while you start the second.</p>'+
    (pairing?button('resume','Resume current invitation','secondary','refresh'):'')+
    (list?'<p class="sub">Open a saved chat and both choose <b>Connect together</b>.'+
      (relayAvailable()?' On different networks, choose <b>Connect via this site</b> together.':' Use the same Wi-Fi for a live connection here.')+'</p>'+list:'')+
    tab('invite','Invite someone nearby','On the same Wi-Fi','share')+
    tab('receive','Open an invitation or card','Scan, paste or open a file','arrive')+
    tab('exchange','Exchange contact cards',relayAvailable()?'Then connect via this site':'Save a contact for later','people')+
    '<p class="sub">In either chat, choose <b>Continue helper setup</b> to come back here. Ask both first. They’ll also need each other’s cards.</p>'+
    extra+button('close','Done','link')+'</div>');
  refreshHelpMenu();
  refreshHelperSetup();
  focusMeeting();
}
function helperPanel(){
  if(teamHost)return manageTeam();
  const hosted=helpers.hosting();
  if(hosted){
    sheet('Helping two people','<p id="help-ticket">'+offerLabel(hosted.number)+'</p><p id="help-waiting" role="status">'+helperStatus(hosted)+'</p>'+
      '<p id="help-duration">'+(hosted.round?(hosted.round===1?'They can ask together for a second offer. Stop to end both.':'This is the last offer.'):
        hosted.mode==='carry'?'You can carry encrypted traffic for up to five minutes. Stopping ends their temporary route.':
        'The introduction ends when the connection details pass through or after one minute. They can stay connected directly.')+'</p>'+
      '<p class="sub">Keep this screen or the app open. Your own conversations stay connected if you stop helping.</p>'+
      button('helper-stop','Stop helping','primary')+button('close','Keep helping','link'));
    reviews.set(dialog.querySelector('[data-act=helper-stop]'),hosted);
    return;
  }
  const available=availableHelpers();
  const extra=teamMenu();
  if(available.length<2)return helperSetup(extra);
  const matchable=available.filter(link=>link.matching).length>=3;
  sheet('Help two people connect',
    (matchable?'<p>Pick two people, or choose up to eight and help the first two who ask for each other.</p>':
      '<p>Ask both people first. They’ll each need the other’s contact card.</p>')+
    '<fieldset class="group-picker stack tight"><legend>'+(matchable?'Choose connected people':'Choose two connected people')+'</legend>'+
    available.map(link=>'<label class="row"><input type="checkbox" name="helper-person" value="'+esc(link.peer)+'"'+
      (available.length===2?' checked':'')+'>'+groupName(person(link.peer))+
      (matchable&&!link.matching?'<span class="sub">Pair only</span>':'')+'</label>').join('')+'</fieldset>'+
    (matchable?'<p class="sub" role="status" id="help-count"></p>':'')+
    '<p class="sub">You can see when they connect and how much data passes through. Their messages stay encrypted. Stop at any time.</p>'+
    (matchable?'<div class="stack tight" id="help-any" hidden><p>The first pair to choose each other can send encrypted messages for up to five minutes.</p>'+
      button('helper-window','Review offer','primary','people')+'</div>':'')+
    '<div class="stack tight" id="help-two"><p>On shared Wi-Fi, introduce them for up to a minute. They can keep talking after you leave.</p>'+
    button('helper-meet','Introduce only','secondary','people')+
    '<p>Across networks, carry encrypted traffic for up to five minutes. Budget 4 MiB plus overhead.</p>'+
    button('helper-carry','Carry messages','secondary','lock')+
    button('helper-repeat','Allow one return','secondary','refresh')+'</div>'+extra+button('close','Cancel','link'));
  refreshHelpMenu();
  const inputs=[...dialog.querySelectorAll('[name=helper-person]')];
  const actions=[...dialog.querySelectorAll('[data-act=helper-carry],[data-act=helper-meet]')];
  const repeat=dialog.querySelector('[data-act=helper-repeat]');
  const selected=()=>available.filter((_,i)=>inputs[i].checked);
  const open=dialog.querySelector('[data-act=helper-window]');
  const changed=()=>{
    const choices=selected(),n=choices.length;
    for(const el of actions)el.disabled=n!==2;
    repeat.hidden=n!==2||choices.some(link=>!link.again);
    if(!open)return;
    $('help-any').hidden=n<3;
    $('help-two').hidden=n!==2;
    const old=choices.some(link=>!link.matching);
    open.disabled=n<3||n>8||old;
    $('help-count').textContent=n>8?'Choose at most eight people.':
      n>=3&&old?'Choose two people, or remove those marked “Pair only”.':
      n<2?'Choose at least two people.':n+' selected · One connection';
  };
  reviews.set(repeat,selected);
  if(open)reviews.set(open,selected);
  for(const el of actions)reviews.set(el,selected);
  for(const el of inputs)el.onchange=changed;
  changed();
}
function reviewWindow(links){
  if(links.length<3||links.length>8||links.some(link=>!link.matching||liveSupport(link)!==link))
    return helperPanel();
  const names=links.map(link=>'<li>'+groupName(person(link.peer))+'</li>').join('');
  sheet('Help the first pair?',
    '<p>These contacts will see your offer. Each sees only your name.</p><ul class="tight">'+names+'</ul>'+
    '<p>For the next five minutes, the first two who choose each other can use your connection. You’ll see the pair, timing and traffic volume.</p>'+
    '<p class="sub">Their messages stay encrypted. Allow 4 MiB plus overhead. You can stop at any time.</p>'+
    button('helper-allow','Offer help for five minutes','primary','people')+button('close','Cancel','link'));
  reviews.set(dialog.querySelector('[data-act=helper-allow]'),links);
}
function liveSupport(link){
  const p=links.get(link.peer);
  return p&&!p.paused&&activeLink(p)?p.support:null;
}
function reviewRepeat(pair){
  if(pair.length!==2||pair.some(link=>!link.again||liveSupport(link)!==link))return helperPanel();
  const [a,b]=pair.map(link=>groupName(person(link.peer)));
  sheet('Allow one return?',
    '<p>Carry encrypted messages for '+a+' and '+b+'. They can ask together for one more connection.</p>'+
    '<p>Both connections share five minutes and 4 MiB plus overhead. You see both contacts, their requests, timing and traffic volume.</p>'+
    '<p class="sub">A disconnect ends the offer. Choose Helping · Manage to stop at any time.</p>'+
    button('helper-repeat-confirm','Help for five minutes','primary','people')+button('close','Cancel','link'));
  reviews.set(dialog.querySelector('[data-act=helper-repeat-confirm]'),pair);
}
function helpAgainButton(p){
  if(!p.path?.requestAgain)return '';
  if(p.path.requested)return '<p role="status">Waiting for the other person to ask. This connection will end within 20 seconds.</p>';
  return '<p class="sub">Want to come back? Both choose this option within 20 seconds. The helper sees your requests. This connection ends even if only one person asks.</p>'+
    button('helper-again','Finish and ask to return','secondary','people');
}
function helperRoute(){
  const id=current()?.peer;
  const offers=helpers.offers(id);
  const routes=teamOffers(id).length,count=routes+offers.length;
  if(!count)return '';
  return button(routes?'helper-search':'helper-route','Find a connection · '+count+(count===1?' offer':' offers'),'','people');
}
function refreshHelperRibbon(){
  const region=$('helper-ribbon');
  const before=region.contains(document.activeElement)&&document.activeElement.dataset.act;
  replaceIfChanged('helper-ribbon',helperRoute());
  if(before&&!region.contains(document.activeElement)){
    const same=[...region.querySelectorAll('button')].find(b=>b.dataset.act===before);
    (same||region.querySelector('button')||$('ribbon').querySelector('[data-act=more-ways]'))?.focus();
  }
}
// Only count offers the device has already received. This view cannot
// start a connection, even if a volunteer was replaced during review.
function connectionOptions(target,title,lead,content){
  if(!target||pairing||current()?.peer!==target||links.has(target)||!availableHelpers().length)
    return sheet(title,lead+content);
  // Reserve the same space for guidance and review so an incoming offer
  // cannot move the message preview or a send button under a finger.
  sheet(title,lead+'<div id="helper-options">'+
    '<p id="helper-notice" role="status" tabindex="-1" class="sub">'+
    '<span>No offers yet. Ask a mutual contact to choose + → Help two people connect. Different helpers can choose Work with another helper.</span>'+
    '<span></span></p><button type="button" data-act="helper-options" class="secondary" disabled>'+
    ic('people')+'<span>Review 1 offer of help</span></button></div>'+content);
  const el=$('helper-options').querySelector('button');
  reviews.set(el,{target,valid:watchStep()});
  refreshHelperOptions();
}
function refreshHelperOptions(){
  const panel=$('helper-options');
  if(!panel)return;
  const btn=panel.querySelector('button'),review=reviews.get(btn);
  if(!review)return;
  const {target,valid}=review;
  const eligible=valid()&&!pairing&&!links.has(target)&&current()?.peer===target;
  const count=eligible?helpers.offers(target).length+teamOffers(target).length:0;
  const note=$('helper-notice');
  const status=count?(count===1?'1 offer of help.':count+' offers of help.')+' Review privately on this device.':'';
  const text=count>1?'Review '+count+' offers of help':'Review 1 offer of help';
  if(btn.lastElementChild.textContent!==text)btn.lastElementChild.textContent=text;
  if(note.lastElementChild.textContent!==status)note.lastElementChild.textContent=status;
  panel.classList.toggle('offered',!!count);
  if(!count&&btn===document.activeElement){
    if(eligible)note.focus();
    else focusMeeting();
  }
  btn.disabled=!count;
  panel.hidden=!eligible;
}
function reviewHelperOptions(review){
  const btn=$('helper-options')?.querySelector('button');
  if(!dialog.open||!review||!btn||reviews.get(btn)!==review||btn.disabled||!review.valid())return;
  const id=review.target;
  if(pairing||links.has(id)||current()?.peer!==id)return;
  helperList(id);
}
function helperChoice(offer,target,original=[]){
  const via=person(offer.link.peer);
  const carry=offer.mode==='carry';
  const currentOffers=[...helpers.offers(target),...teamOffers(target)];
  const sameNumber=o=>o!==offer&&o.number===offer.number;
  const duplicate=original.some(sameNumber)||currentOffers.some(sameNumber);
  sheet('Connect with '+person(target)+'?',
    '<div class="stack tight"><p>'+offerLabel(offer.number)+' · '+groupName(via)+' · '+offerMode(offer)+'</p>'+
    '<p class="sub">Helper’s contact code</p><bdi class="code" id="helper-fingerprint" dir="ltr">'+shortKey(offer.link.peer)+'</bdi></div>'+
    (offer.again?'<p>Both of you can ask to come back once. Look in conversation details before disconnecting. The five minutes are shared.</p>':
      offer.last?'<p>Final offer. Only the time left from your first offer is available. Compare a fresh code.</p>':'')+
    '<p id="offer-duplicate" role="status" '+(duplicate?'':'hidden')+'>Another offer used this number. Compare the helper’s code or ask for a fresh offer.</p>'+
    (offer.matching?
      '<p>'+groupName(via)+' can help one pair. Ask '+groupName(person(target))+' to choose the same helper now.</p>'+
      '<p>We’ll wait 20 seconds for a match. Your helper sees that you asked. The request leaves out your contact’s name. A match reveals the pair.</p>'+
      '<p class="sub">Your helper can carry encrypted messages for up to five minutes. Another pair may connect first.</p>':
      '<p>'+groupName(via)+' offered to help. Check with them that you and '+groupName(person(target))+' are the intended pair.</p>'+
      '<p>'+(carry?'For up to five minutes, your helper can pass encrypted messages. The connection ends when they stop.':
        'Your helper can pass encrypted connection details for one minute. A direct connection shares your local network address with your contact and can continue without the helper.')+'</p>')+
    '<p class="sub">The helper sees who connects, when and how much data moves. Compare a separate code and both approve before your chat and board sync.</p>'+
    button('helper-use','Connect via '+via,'primary','lock')+refreshOffers+button('close','Cancel','link'));
  reviews.set(dialog.querySelector('[data-act=helper-use]'),{offer,target});
  watchOffers(target,[offer]);
  if(currentOffers.length>1){
    $('offer-refresh').hidden=false;
    $('offer-refresh').textContent='See other offers';
  }
  focusMeeting();
}
function helperAction(action,review){
  if(action==='helper-continue'||action==='helper-dismiss'){
    if(dialog.open||!helperSetups.has(book)||$('helper-guide')?.hidden!==false)return;
    if(action==='helper-continue')return helperPanel();
    endHelperSetup();
    return ($('ribbon').querySelector('[data-act=together]')||$('title').querySelector('[data-act=info]'))?.focus();
  }
  if(action==='helper-open'){
    // If the request went away, keep this shortcut separate from offering.
    if(dialog.open&&$('helper-tab')?.hasAttribute('data-request')&&!teamHost&&!helpers.hosting())return teamPartners(true);
    return helperPanel();
  }
  if(action==='helper-options')return reviewHelperOptions(review);
  if(action.startsWith('helper-team-'))return teamAction(action,review);
  const target=current()?.peer;
  if(action==='helper-route'||action==='helper-search')return helperList(target);
  if(action==='helper-refresh'){
    const el=$('offer-refresh');
    if(dialog.open&&el&&!el.hidden&&review&&reviews.get(el)===review&&target===review.target)return helperList(target);
    return;
  }
  if(!dialog.open||!review||![...dialog.querySelectorAll('button[data-act]')].some(
    el=>!el.hidden&&!el.disabled&&el.dataset.act===action&&reviews.get(el)===review))return;
  if(action==='helper-stop'){
    if(helpers.hosting()===review)review.stop();
    return closeSheet();
  }
  if(action==='helper-again'){
    if(links.get(target)!==review||!activeLink(review)||!review.path?.requestAgain||review.path.requested)return;
    review.path.requestAgain();
    closeSheet();
    return toast('Asked to return. Both choose within 20 seconds, or the connection ends.');
  }
  if(action==='helper-repeat')return reviewRepeat(review());
  if(action==='helper-repeat-confirm'){
    if(teamHost||helpers.hosting()||review.some(link=>liveSupport(link)!==link))return helperPanel();
    helpers.repeat(review);
    return helperPanel();
  }
  if(action==='helper-window')return reviewWindow(review());
  if(action==='helper-allow'){
    if(teamHost||review.some(link=>liveSupport(link)!==link))return helperPanel();
    helpers.available(review);
    return helperPanel();
  }
  if(action==='helper-meet'||action==='helper-carry'){
    const pair=review();
    if(teamHost||pair.length!==2||pair.some(link=>liveSupport(link)!==link))return helperPanel();
    helpers.offer(pair,action==='helper-meet'?'meet':'carry');
    return helperPanel();
  }
  if(!target||target!==review.target||links.has(target)||!helpers.offers(target).includes(review.offer))
    throw Error('Check with the helper for a fresh offer.');
  if(action==='helper-pick')return helperChoice(review.offer,target,review.offers);
  if(action==='helper-use')return together(target,'',false,false,review.offer);
}
