// One two-helper trial per approved connection. Invitations
// stay passive until reviewed. Closing a trial never closes its parent.
const teamInbox=new Map(),teamSpent=new WeakSet();
let teamHost=null;
const teamFree=link=>(link?.direct||link?.site)&&!teamSpent.has(link)&&liveSupport(link)===link;
const teamLinks=()=>[...links.values()].map(p=>p.support).filter(teamFree);
const teamRequests=()=>[...teamInbox.values()].filter(r=>r.ask&&!r.expired());
const teamCurrent=row=>teamInbox.get(row.link)===row&&liveSupport(row.link)===row.link&&
  (row.ask?!row.expired():row.view===row.caller.review());
const teamOffers=target=>[...teamInbox.values()].filter(row=>row.caller&&row.link.peer!==target&&teamCurrent(row));
function teamReady(target,rows){
  return !!target&&target===current()?.peer&&!links.has(target)&&rows.length>=1&&rows.length<=3&&
    rows.every(row=>row.link.peer!==target&&teamCurrent(row));
}
function teamInterrupt(link){
  const row=teamInbox.get(link);
  if(row)row.stop();
  teamHost?.adapter.interrupt(link);
}
function teamReceive(link,frame){
  if(teamHost?.links.includes(link)){
    const {adapter}=teamHost, before=adapter.info().phase;
    adapter.receive(link,frame);
    if(before!==adapter.info().phase)helperChanged();
    return;
  }
  const prior=teamInbox.get(link);
  if(prior){
    if(prior.caller)prior.caller.receive(link,frame);
    else if(frame.type==='TWOSTOP'&&frame.lease===prior.ask.lease)prior.clear();
    return;
  }
  if(!teamFree(link)||!['TWOFIND','TWOWINDOW'].includes(frame.type)||
    (frame.type==='TWOFIND'&&!link.direct)||
    Object.keys(frame).length!==3||typeof frame.lease!=='string'||!/^[0-9a-f]{32}$/.test(frame.lease)||
    !Number.isSafeInteger(frame.period)||Math.abs(frame.period-Math.floor(Date.now()/300000))>1)return;
  const row={link};
  teamSpent.add(link);
  row.clear=()=>{
    if(teamInbox.get(link)!==row)return;
    teamInbox.delete(link);
    clearTimeout(row.timer);
    link.signal.removeEventListener('abort',row.clear);
    helperChanged();
  };
  if(frame.type==='TWOFIND'){
    const wall=Date.now()+60000,mono=performance.now()+60000;
    row.ask=Object.freeze({...frame});
    row.expired=()=>Date.now()>=wall||performance.now()>=mono;
    row.stop=()=>{
      row.clear();
      link.send({type:'TWOSTOP',lease:row.ask.lease});
    };
    row.timer=setTimeout(row.stop,60000);
    link.signal.addEventListener('abort',row.clear,{once:true});
  }else{
    row.caller=pairedCaller(link,{onClose:row.clear});
    row.stop=row.caller.stop;
    row.caller.receive(link,frame);
    row.view=row.caller.review();
    if(!row.view?.matching)return row.stop();
    row.number=helpers.routeNumber(frame.lease);
  }
  teamInbox.set(link,row);
  helperChanged();
}
function twoSiteHelp(){
  if(!relayAvailable())return '';
  return '<details id="team-sites"><summary>Helping across two sites?</summary>'+
    '<p>Ask both friends first. You’ll see who connects, when and how much data moves.</p>'+
    '<ol class="stack tight"><li>Open each trusted trial site in its own tab on this computer. Use separate test profiles. Both sites need forwarding.</li>'+
    '<li>Use <b>Nearby</b> to connect the two tabs. Copy the invitation text to the other tab and bring the reply back. Check both codes.</li>'+
    '<li>In each tab, connect to one friend using <b>Connect via this site</b>. Your friends need each other’s verified cards too.</li>'+
    '<li>In the first tab, choose <b>Work with another helper</b> and select your other profile. In the other tab choose <b>Review help request</b>.</li>'+
    '<li>Ask your friends to open their chat and choose <b>Find a connection</b>. They should compare their codes privately.</li></ol>'+
    '<p class="sub">Keep both tabs open. Each site sees network addresses and traffic timing. Choose <b>Stop helping</b> in either tab to end the offer.</p></details>';
}
function teamMenu(){
  return '<div id="helper-requests" class="stack tight" aria-live="polite">'+
    button('helper-team-requests','Review help requests','secondary','people')+
    button('helper-team-partner','Work with another helper','secondary','people')+
    '<p class="sub" id="team-needs-direct" hidden>Connect directly to the other helper using Nearby. Each friend can connect via their own site with a compatible trial app. Reconnect after each two-helper offer, even if declined.</p></div>'+twoSiteHelp();
}
function refreshHelpMenu(){
  const entry=$('helper-tab'),panel=$('helper-requests');
  if(!entry&&!panel)return;
  const waiting=teamRequests().length>0;
  if(entry){
    if(waiting&&!teamHost&&!helpers.hosting())entry.setAttribute('data-request','');
    const [label,hint]=helpEntry(waiting,entry.hasAttribute('data-request'));
    const [title,sub]=entry.querySelectorAll('.cut');
    if(title.textContent!==label)title.textContent=label;
    if(sub.textContent!==hint)sub.textContent=hint;
  }
  if(!panel)return;
  const [ask,partner]=panel.querySelectorAll('button');
  const eligibleLinks=teamLinks();
  const eligible=eligibleLinks.length>=2&&eligibleLinks.some(link=>link.direct);
  if((!waiting&&document.activeElement===ask)||(!eligible&&document.activeElement===partner))focusMeeting();
  ask.hidden=!waiting;
  partner.hidden=!eligible;
  const explain=!waiting&&!eligible&&availableHelpers().length>=2;
  $('team-needs-direct').hidden=!explain;
  panel.hidden=!waiting&&!eligible&&!explain;
}
function teamEnded(){
  sheet('Offer ended','<p role="status">A connection changed. Review the available choices again.</p>'+button('close','Done','primary'));
  dialog.querySelector('[data-act=close]').focus();
}
function refreshTeamSheet(){
  const request=reviews.get(dialog.querySelector('[data-act=helper-team-decline]'));
  if(request&&!teamCurrent(request))return teamEnded();
  const item=reviews.get(dialog.querySelector('[data-act=helper-team-confirm]'));
  if(item&&!item.refresh())return teamEnded();
  const stop=dialog.querySelector('[data-act=helper-team-stop]');
  if(stop){
    if(!teamHost||reviews.get(stop)!==teamHost)return teamEnded();
    $('team-phase').textContent=teamStatus();
  }
  for(const el of dialog.querySelectorAll('[data-act=helper-team-pick]')){
    const {link,request}=reviews.get(el);
    if(request?!teamCurrent(request):!teamFree(link))return teamEnded();
  }
}
function teamStatus(){
  const phase=teamHost.adapter.info().phase;
  return phase==='asking'?'Waiting for the other helper to agree.':
    phase==='active'?'Two people found each other. You can end the route at any time.':
    'Waiting for two people to choose each other.';
}
function manageTeam(){
  const active=teamHost;
  const status=teamStatus();
  if(active!==teamHost)return teamEnded();
  sheet('Helping together','<p>With '+groupName(person(active.bridge.peer))+'</p>'+
    '<p role="status" id="team-phase">'+status+'</p><p>Keep the app open. This offer lasts up to five minutes. Stopping leaves your own chats connected.</p>'+
    button('helper-team-stop','Stop helping','primary')+button('close','Keep helping','link'));
  reviews.set(dialog.querySelector('[data-act=helper-team-stop]'),active);
}
function teamPartners(asked){
  const items=asked?teamRequests().map(request=>({link:request.link,request})):
    teamLinks().filter(link=>link.direct).map(link=>({link}));
  if(!items.length&&!asked)return teamEnded();
  sheet(asked?'Review help requests':'Choose another helper',
    (items.length?'<p>You each choose who can use your side of a temporary connection. Both helpers must agree.</p>':
      '<p role="status">The request ended. No offer was made.</p>')+
    items.map(({link})=>tab('helper-team-pick',person(link.peer),shortKey(link.peer),'people')).join('')+
    (asked?button('helper-open','Make a separate offer','secondary','people'):'')+button('close','Cancel','link'));
  dialog.querySelectorAll('[data-act=helper-team-pick]').forEach((el,i)=>reviews.set(el,items[i]));
  focusMeeting();
}
function teamPicker({title,lead,items,limit,details,label,valid,available,submit,request,target,singles=[]}){
  if(!valid())return teamEnded();
  const shown=[...singles,...items];
  const filters=target&&shown.length>1;
  const options=(filters?numberPanel(true):'')+singles.map(offerRow).join('');
  sheet(title,lead+options+(items.length?(target?'<div id="team-choices" class="stack">':'')+
    '<fieldset class="group-picker stack tight"><legend>'+
    (target?(items.length===1?'Choose this route':'Choose up to '+Math.min(limit,items.length)+' routes'):'Choose up to '+limit)+'</legend>'+
    items.map(({link,number})=>'<label class="row"><input type="checkbox" name="team-person"><span class="fill break">'+
      (number?'<bdi class="team-route" dir="ltr">Route '+esc(number.slice(0,3))+' '+esc(number.slice(3))+'</bdi>':'')+
      groupName(person(link.peer))+'<span class="sub" dir="ltr">'+esc(shortKey(link.peer))+'</span></span></label>').join('')+'</fieldset>'+
    '<p class="sub" id="team-count" role="status"></p>'+details+button('helper-team-confirm',label,'primary','people')+(target?'</div>':''):
    '<p>Connect to a friend first. Use Nearby or, on a compatible trial site, Connect via this site. Reconnect after a previous offer.</p>')+
    (request?button('helper-team-decline','Decline','secondary'):'')+button('close','Cancel','link'));
  if(request)reviews.set(dialog.querySelector('[data-act=helper-team-decline]'),request);
  if(!items.length)return;
  const inputs=[...dialog.querySelectorAll('[name=team-person]')];
  const selected=()=>items.filter((_,i)=>inputs[i].checked);
  const confirm=dialog.querySelector('[data-act=helper-team-confirm]');
  const picks=[...dialog.querySelectorAll('[data-act=helper-pick]')];
  picks.forEach((button,i)=>reviews.set(button,{offer:singles[i],target,offers:shown}));
  const filter=filters?numberFilter(shown,[...picks,...inputs.map(el=>el.closest('label'))],true):null;
  const liveRows=new Set(shown);
  let late=false;
  const update=()=>{
    const n=selected().length;
    confirm.disabled=n<1||n>limit;
    $('team-count').textContent=n>limit?'Choose at most '+limit+'.':n+' selected';
    for(const [i,pick] of picks.entries())pick.disabled=n>0||!liveRows.has(singles[i]);
    filter?.(liveRows,late,n>0);
  };
  for(const el of inputs)el.onchange=update;
  update();
  const refresh=()=>{
    if(!valid())return false;
    if(target){
      const live=[...helpers.offers(target),...teamOffers(target)];
      if(live.some(row=>!shown.includes(row))&&!late){
        late=true;
        $('team-new').textContent='Another offer arrived. Cancel and reopen to see all offers.';
      }
      for(const [i,pick] of picks.entries()){
        if(!liveRows.has(singles[i])||live.includes(singles[i]))continue;
        liveRows.delete(singles[i]);
        if(pick===document.activeElement)dialog.querySelector('[data-act=close]').focus();
        pick.disabled=true;
        pick.querySelector('.sub').textContent='Offer ended';
      }
    }
    for(const [i,input] of inputs.entries()){
      if(input.disabled||available(items[i]))continue;
      // A checked row was part of a decision. Do not silently reduce it.
      if(input.checked)return false;
      if(input===document.activeElement)dialog.querySelector('[data-act=close]').focus();
      input.disabled=true;
      liveRows.delete(items[i]);
      const label=input.closest('label');
      label.querySelector('.sub').textContent='Unavailable';
      const route=label.querySelector('.team-route');
      if(route)route.hidden=true;
      $('team-count').textContent='An option ended. Your choices are unchanged.';
    }
    filter?.(liveRows,late,selected().length>0);
    return liveRows.size>0;
  };
  reviews.set(confirm,{refresh,apply:()=>{
    const rows=selected();
    if(rows.length<1||rows.length>limit||!refresh()||!rows.every(available)||
        inputs.some(input=>input.checked&&input.closest('label').hidden))return teamEnded();
    return submit(rows);
  }});
}
function teamContacts({link:bridge,request}){
  const items=teamLinks().filter(link=>link!==bridge).map(link=>({link}));
  teamPicker({title:'Help with '+person(bridge.peer)+'?',request,items,limit:4,
    lead:'<p>'+(request?'This person asked for your help. ':'')+'Choose who can use your side. The first pair to find each other can connect.</p>',
    details:'<p>Both helpers can see timing and traffic volume. Comparing notes could reveal who connected.</p>'+
      (items.some(i=>i.link.site)?'<p class="sub">This site sees the network addresses, timing and traffic volume of connections through it.</p>':'')+
      '<p class="sub">Carry encrypted traffic for up to five minutes. Allow 4 MiB plus overhead. You can stop at any time. Each link can take part once before reconnecting.</p>',
    label:request?'Agree to help':'Ask to help together',
    valid:()=>!teamHost&&!helpers.hosting()&&(request?teamCurrent(request):teamFree(bridge)),available:i=>teamFree(i.link),
    submit:rows=>{
      const contacts=rows.map(r=>r.link);
      const host={bridge,links:[bridge,...contacts]};
      host.adapter=pairedHelper({bridge,contacts,role:request?'pass':'match',onClose(){
        if(teamHost===host)teamHost=null;
        helperChanged();
      }});
      for(const link of host.links)teamSpent.add(link);
      teamHost=host;
      try{
        if(request){
          request.clear();
          host.adapter.receive(bridge,request.ask);
          host.adapter.approve(host.adapter.review());
        }else host.adapter.offer();
      }catch(err){host.adapter.stop();throw err;}
      if(teamHost===host)manageTeam();
      else teamEnded();
    }});
}
function teamSearch(singles){
  const target=current()?.peer,offers=teamOffers(target);
  if(!target||!offers.length||pairing)return teamEnded();
  // Only sort when opening. Later arrivals must never move a checkbox.
  const items=helpers.routeOrder(offers[0].link.local,target,offers);
  teamPicker({title:'Find a connection with '+person(target)+'?',items,limit:3,target,singles,
    lead:'<p>'+(singles.length?'An Offer uses one helper. A Route uses two. ':'Your friend may see different names for the same route. ')+
      'Read a number from the shorter list on your call. Choose together, then try at the same time.</p>'+
      '<p class="sub">Numbers can repeat. They don’t verify anyone. If you’re unsure, ask for a new offer.</p>'+
      '<span id="team-new" role="status" class="sub"></span>',
    details:'<p>Every helper you select sees the attempt and may use up an offer. One person may run both sides and see who connected. Helpers see timing and traffic sizes.</p>'+
      (items.some(i=>i.link.site)?'<p class="sub">This site sees the network addresses, timing and traffic volume of connections through it.</p>':'')+
      '<p class="sub">We’ll try for 20 seconds. Compare a fresh code and both approve before your private chat and board sync. Either helper can stop the connection. It lasts up to five minutes.</p>',
    label:'Try selected helpers',valid:()=>!pairing&&current()?.peer===target&&!links.has(target),available:teamCurrent,
    submit:rows=>teamReady(target,rows)?together(target,'',false,false,{team:rows}):teamEnded()});
}
function teamAction(action,review){
  if(action==='helper-team-partner')return teamPartners(false);
  if(action==='helper-team-requests')return teamPartners(true);
  if(!dialog.open||!review||![...dialog.querySelectorAll('button[data-act]')].some(
    el=>el.dataset.act===action&&reviews.get(el)===review))return;
  if(action==='helper-team-pick')return teamContacts(review);
  if(action==='helper-team-confirm')return review.apply();
  if(action==='helper-team-stop'&&review===teamHost)review.adapter.stop();
  if(action==='helper-team-decline'&&teamCurrent(review))review.stop();
  closeSheet();
}
