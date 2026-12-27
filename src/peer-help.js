// Browser trial. The volunteer sees both contacts. An offer tells each
// recipient only who volunteered and what kind of route is available.
// There is no query for the helper's contacts or the target's presence.
const helpers=helperLinks({onChange:helperChanged});
let helpDirty=false;
function helperChanged(){
  if(helpDirty)return;
  helpDirty=true;
  queueMicrotask(()=>{
    helpDirty=false;
    if(mode!=='web'||!$('layout'))return;
    paint();
    if(!dialog.open)return;
    const stop=dialog.querySelector('[data-act=helper-stop]');
    const use=dialog.querySelector('[data-act=helper-use]');
    if(stop&&reviews.get(stop)!==helpers.hosting()||
       use&&!helpers.offers().includes(reviews.get(use)?.offer)){
      sheet('Offer ended','<p role="status">This offer is no longer available.</p>'+button('close','Done','primary'));
    }
  });
}
function updateHelper(p){
  if(p.support){
    if(p.paused)helpers.interrupt(p.support);
    return;
  }
  if(!activeLink(p)||p.paused||p.via||p.scope||!p.supported)return;
  const controller=p.supportStop=new AbortController();
  const link=Object.freeze({
    local:profile.id,peer:p.host.info().remote.id,authenticated:true,private:true,
    signal:controller.signal,
    send:frame=>activeLink(p)&&!p.paused&&!controller.signal.aborted&&p.host.send(frame)
  });
  helpers.attach(link);
  p.support=link;
}
function interruptHelpers(){
  for(const p of links.values())if(p.support)helpers.interrupt(p.support);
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
const helperWait=p=>'<p role="status">Ask '+groupName(p.member)+' to open your chat, tap <b>Try a helper</b> and choose the offer from '+
  groupName(p.via)+'. Keep both screens open.</p>';
function helperTab(){
  if(mode!=='web')return '';
  return helpers.hosting()?tab('helper-open','Manage help','Stop at any time','people'):
    tab('helper-open','Help two people connect','Experimental · One temporary route','people');
}
function helperPanel(){
  const hosted=helpers.hosting();
  if(hosted){
    const [a,b]=hosted.links.map(link=>groupName(person(link.peer)));
    sheet('Helping two people','<p role="status">'+a+' and '+b+' can use your offer now.</p>'+
      '<p>'+(hosted.mode==='carry'?'You can carry encrypted traffic for up to five minutes. Stopping ends their temporary route.':
        'The introduction ends when the connection details pass through or after one minute. They can stay connected directly.')+'</p>'+
      '<p class="sub">Keep this screen or the app open. Your own conversations stay connected if you stop helping.</p>'+
      button('helper-stop','Stop helping','primary')+button('close','Keep helping','link'));
    reviews.set(dialog.querySelector('[data-act=helper-stop]'),hosted);
    return;
  }
  const available=[...links.values()].filter(p=>p.support&&activeLink(p)&&!p.paused).map(p=>p.support);
  if(available.length<2){
    sheet('Help two people connect','<p>Connect privately with each person first. All three of you need this trial version.</p>'+
      '<p>They also need each other’s saved contact cards. Check with both before offering to help.</p>'+button('close','Done','primary'));
    return;
  }
  sheet('Help two people connect',
    '<p>Ask both people first. They’ll each need the other’s contact card.</p>'+
    '<fieldset class="group-picker stack tight"><legend>Choose two connected people</legend>'+
    available.map(link=>'<label class="row"><input type="checkbox" name="helper-person" value="'+esc(link.peer)+'"'+
      (available.length===2?' checked':'')+'>'+groupName(person(link.peer))+'</label>').join('')+'</fieldset>'+
    '<p class="sub">You can see when they connect and how much data passes through. Their messages stay encrypted. Stop at any time.</p>'+
    '<p>On shared Wi-Fi, introduce them for up to a minute. They can keep talking after you leave.</p>'+
    button('helper-meet','Introduce only','secondary','people')+
    '<p>Across networks, carry encrypted traffic for up to five minutes. Budget 4 MiB plus overhead.</p>'+
    button('helper-carry','Carry messages','secondary','lock')+button('close','Cancel','link'));
  const inputs=[...dialog.querySelectorAll('[name=helper-person]')];
  const actions=[...dialog.querySelectorAll('[data-act=helper-carry],[data-act=helper-meet]')];
  const selected=()=>available.filter((_,i)=>inputs[i].checked);
  const changed=()=>{for(const el of actions)el.disabled=selected().length!==2;};
  for(const el of actions)reviews.set(el,selected);
  for(const el of inputs)el.onchange=changed;
  changed();
}
function helperRoute(){
  const offers=helpers.offers();
  return offers.length?button('helper-route','Try a helper','','people'):'';
}
function helperChoice(offer,target){
  const via=person(offer.link.peer);
  const carry=offer.mode==='carry';
  sheet('Connect with '+person(target)+'?',
    '<p>'+groupName(via)+' offered to help. Check with them that you and '+groupName(person(target))+' are the intended pair.</p>'+
    '<p>'+(carry?'For up to five minutes, your helper can pass encrypted messages. The connection ends when they stop.':
      'Your helper can pass encrypted connection details for one minute. A direct connection shares your local network address with your contact and can continue without the helper.')+'</p>'+
    '<p class="sub">The helper sees who connects, when and how much data moves. You both compare a code and approve before your chat and board sync.</p>'+
    button('helper-use','Connect via '+via,'primary','lock')+button('close','Cancel','link'));
  reviews.set(dialog.querySelector('[data-act=helper-use]'),{offer,target});
}
function helperAction(action,review){
  if(action==='helper-open')return helperPanel();
  const target=current()?.peer;
  if(action==='helper-route'){
    if(!target||links.has(target))return;
    const offers=helpers.offers();
    if(offers.length===1)return helperChoice(offers[0],target);
    sheet('Choose a helper','<p>Confirm the offer with your helper first.</p>'+offers.map(o=>
      tab('helper-pick',person(o.link.peer),o.mode==='carry'?'Carry messages':'Introduce only','people')).join('')+
      button('close','Cancel','link'));
    dialog.querySelectorAll('[data-act=helper-pick]').forEach((el,i)=>reviews.set(el,{offer:offers[i],target}));
    return;
  }
  if(!dialog.open||!review||![...dialog.querySelectorAll('button[data-act]')].some(
    el=>el.dataset.act===action&&reviews.get(el)===review))return;
  if(action==='helper-stop'){
    if(helpers.hosting()===review)review.stop();
    return closeSheet();
  }
  if(action==='helper-meet'||action==='helper-carry'){
    const pair=review();
    if(pair.length!==2||pair.some(link=>links.get(link.peer)?.support!==link))return helperPanel();
    helpers.offer(pair,action==='helper-meet'?'meet':'carry');
    return helperPanel();
  }
  if(!target||target!==review.target||links.has(target)||!helpers.offers().includes(review.offer))
    throw Error('Check with the helper for a fresh offer.');
  if(action==='helper-pick')return helperChoice(review.offer,target);
  if(action==='helper-use')return together(target,'',false,false,review.offer);
}
