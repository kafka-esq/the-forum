// An introduction is a separate decision from joining. Keep group profiles
// scoped to their own room. Knowing a group member never creates a pair.
const groupPanels=new WeakMap();
// Two founders can pick the same title. Distinguish these rooms even
// when a narrow screen clips the end of the name.
function labelledGroups(){
  const groups=book.groups(),counts=new Map();
  for(const g of groups)counts.set(nameKey(g.name),(counts.get(nameKey(g.name))||0)+1);
  return groups.map(g=>counts.get(nameKey(g.name))===1?g:
    {...g,name:shortKey(g.id).slice(0,9)+' · '+g.name});
}
const groupById=id=>labelledGroups().find(g=>g.id===id);
const groupFormat=g=>g.format==='board'?'Board':'Chat';
const groupProfiles=g=>withContactLabels(g.profiles).map(p=>
  p.id!==profile.id&&nameKey(p.name)==='you'?{...p,name:shortKey(p.id).slice(0,9)+' · '+p.name}:p);
const groupPerson=(g,id)=>groupProfiles(g).find(p=>p.id===id)?.name||'Unknown';
const groupLink=id=>!!links.get(id)?.groups;
const groupName=name=>'<bdi class="break">'+esc(name)+'</bdi>';
function groupRows(){
  const pending=labelledGroups().filter(g=>g.status!=='active');
  if(!pending.length)return '';
  return '<div class="bar">Group invitations</div>'+pending.map(g=>{
    const next=g.status==='offer'?'Review introduction':g.status==='review'?'Review members':'Waiting for others';
    return tab('group-review',g.name,next+' · '+groupFormat(g),'people',g.id);
  }).join('');
}
function groupRibbon(g){
  const connected=g.profiles.filter(p=>p.id!==profile.id&&groupLink(p.id)).length;
  return '<div class="ways"><span role="status">'+(connected?connected+' group link'+(connected===1?'':'s')+' here':'No group link here · Other tabs may sync')+'</span>'+
    button('group-review','Members and updates','','people',g.id)+'</div>';
}
function groupFocus(){
  $('sheet-title').tabIndex=-1;$('sheet-title').focus({preventScroll:true});
}
function newGroupForm(ids=[],name='',format='chat'){
  const contacts=withContactLabels(book.contacts());
  if(contacts.length<2){
    const contact=contacts[0];
    sheet('Start a group',(contact?'<p>You and '+groupName(contact.name)+' need one more person. Connect privately with them first. We’ll return here so you can review the group.</p>':'<p>Start by connecting with two people you know.</p>')+
      '<p class="sub">Your existing conversations stay private. Each person will decide whether to join.</p>'+
      (contact?button('group-invite','Connect with one more person','primary','share',contact.id):button('invite','Invite someone','primary','share'))+
      button('exchange','Exchange contact cards','secondary','people')+button('close','Cancel','link'));
    return;
  }
  sheet('Start a group','<form id="group-form" class="stack">'+
    '<label>Group name<input id="group-name" type="text" placeholder="e.g. Saturday walks" autocomplete="off" required maxlength="80" value="'+esc(name)+'"></label>'+
    '<label>How will you talk?<select id="group-format" aria-describedby="group-style"><option value="chat">Chat</option><option value="board">Board</option></select></label>'+
    '<p id="group-style" class="sub">Chat for quick messages. Board for topics and replies. This choice is permanent.</p>'+
    '<fieldset class="group-picker"><legend>Choose two people</legend>'+
    contacts.map(c=>'<label class="row"><input type="checkbox" name="contact" value="'+esc(c.id)+'"'+(ids.includes(c.id)?' checked':'')+'>'+
      '<span class="fill break">'+groupName(c.name)+'</span></label>').join('')+'</fieldset>'+
    '<p id="group-count" role="status" class="sub"></p><button type="submit" class="primary">Review invitations</button></form>'+button('close','Cancel','link'));
  $('group-format').value=format;
  const form=$('group-form'),checks=Array.from(form.querySelectorAll('[name=contact]'));
  const selected=()=>checks.filter(el=>el.checked).map(el=>el.value);
  function update(){
    const n=selected().length;
    for(const el of checks)el.disabled=n>=2&&!el.checked;
    $('group-count').textContent=n+' of 2 selected. Private conversations stay separate.';
    form.querySelector('[type=submit]').disabled=n!==2;
  }
  form.onchange=update;update();
  form.onsubmit=e=>{
    e.preventDefault();
    handle(()=>{
      if(!form.isConnected||!dialog.open)return;
      const name=$('group-name').value.trim().normalize('NFC');
      if(!name||[...name].length>40||/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(name))throw Error('Choose a group name of 1 to 40 characters on one line.');
      const invitees=selected().map(id=>book.contacts().find(c=>c.id===id));
      if(invitees.length!==2||invitees.some(c=>!c))throw Error('Choose two saved contacts.');
      const settings={name,format:$('group-format').value,invitees,me:profile.id};
      sheet('Review invitations','<div id="group-preview" class="stack">'+
        '<p class="break"><b>'+groupName(name)+'</b> · '+groupFormat(settings)+' for three</p>'+
        groupRoster({profiles:[profile,...invitees],creator:profile.id})+
        '<p>Both people will see your name, your public keys and this group name. Keep their names out of the title.</p>'+
        '<p class="sub">Each person can agree to an introduction, then decide whether to join. Invitations travel over your existing or next live connections. The group starts empty when everyone joins.</p>'+
        button('group-create','Create and invite','primary','people')+button('group-edit','Edit','secondary')+button('close','Cancel','link')+'</div>');
      groupPanels.set($('group-preview'),settings);
      groupFocus();
    });
  };
  $('group-name').focus({preventScroll:true});
}
function groupRoster(g){
  return '<div class="group-roster">'+groupProfiles(g).map(p=>{
    const label=p.id===profile.id?'You':g.creator===p.id?'Started the group':'';
    const name=groupName(p.name);
    const collision=p.id!==profile.id&&!book.contacts().some(c=>c.id===p.id)&&similarName(p);
    return '<details><summary>'+name+(label?' <span class="sub">· '+label+'</span>':'')+
      '<small dir="ltr">'+shortKey(p.id)+'</small>'+
      (collision?'<small class="notice">Same name as a contact, different identity.</small>':'')+'</summary>'+
      '<p class="sub">Public signing key</p><div class="code" dir="ltr">'+esc(p.id)+'</div>'+
      '<p class="sub">Public encryption key</p><div class="code" dir="ltr">'+esc(p.box)+'</div></details>';
  }).join('')+'</div>';
}
function groupRouteHint(id){
  return groupLink(id)?'Private chat · Group link open here':
    links.has(id)?'Private chat · Group link unavailable':'Open private chat';
}
function groupRoutes(g){
  const contacts=book.contacts();
  const routes=groupProfiles(g).filter(p=>p.id!==profile.id&&contacts.some(c=>c.id===p.id));
  if(!routes.length)return '';
  return '<div class="stack tight"><p class="sub">To reconnect, open a private chat and choose <b>Connect together</b>. Both apps need group support.</p>'+
    routes.map(p=>tab('group-contact',p.name,groupRouteHint(p.id),'chat',p.id)).join('')+'</div>';
}
function groupStage(g){
  // Another guest joining must not close the keys someone is reviewing.
  return JSON.stringify([g.status,g.name,g.introduced,g.status==='waiting'?g.joined:null,g.profiles.map(p=>p.id)]);
}
function groupReview(id){
  const g=groupById(id);
  if(!g)throw Error('This group is no longer available.');
  const starter=groupName(groupPerson(g,g.creator)),mine=profile.id===g.creator;
  const active=g.status==='active';
  let html='<p class="sub">'+groupFormat(g)+' for three · '+(mine?'Started by you':'Started by '+starter)+'</p>';
  if(g.status==='offer'){
    html+='<p>'+starter+' wants to introduce you to one other person. Ask who it is before agreeing.</p>'+
      '<p>Allow '+starter+' to share your name, <b>'+groupName(profile.name)+'</b>, and your public keys with that person? They can recognize these keys elsewhere.</p>'+
      '<p class="sub">You’ll review everyone before deciding to join. Your private conversations stay separate.</p>'+
      button('group-introduce','Allow introduction','primary','people',id);
  }else if(g.status==='review'){
    html+='<p>Check who will see your posts. Open each name to see both public keys.</p>'+groupRoster(g)+
      '<p class="sub">Joining shares your decision with this group. When all three join, posts sync over live connections and members can pass them on. Your private chats stay separate.</p>'+
      button('group-join','Join group','primary','check',id);
  }else if(active){
    html+=(here!==id||!inside&&narrow.matches?button('open','Open group','primary',g.format,id):'')+
      '<p>All three members can read and share posts. This group syncs over live links with saved contacts.</p>'+
      groupRoster(g)+'<p><b>Share a group update</b></p><p class="sub">Send the group history in an encrypted file. Anyone with the file can see both public IDs.</p>'+
      groupProfiles(g).filter(p=>p.id!==profile.id).map(p=>button('group-pack','Send to '+p.name,'secondary break','lock',p.id)).join('')+
      button('receive','Open update','secondary','folder');
  }else{
    const joining=g.introduced.length===3;
    html+='<p role="status"><b>'+(joining?g.joined.length+' of 3 have joined':'Waiting for introductions')+'</b></p>'+
      '<p>'+(joining?'The group opens when all three join.':mine?'Each person can agree to an introduction before reviewing the group.':'You allowed an introduction. You’ll review everyone once both agree.')+'</p>'+
      (g.profiles.length===3?groupRoster(g):'')+
      '<p class="sub">Stay connected '+(mine?'to both invitees':'to the person who started the group')+' or reconnect later. You can return under Group invitations.</p>';
  }
  html+=button('close',active?'Done':'Close','secondary')+groupRoutes(g)+
    button('group-leave',active?'Leave group':mine?'Stop waiting':'Decline invitation','danger','',id);
  sheet(g.name,'<div id="group-panel" class="stack">'+html+'</div>');
  groupPanels.set($('group-panel'),{id,stage:groupStage(g),me:profile.id});
  groupFocus();
}
function refreshGroupReview(){
  if(!dialog.open)return;
  const panel=$('group-panel'),state=groupPanels.get(panel);
  if(!state)return;
  const g=groupById(state.id);
  if(!g||profile.id!==state.me){
    closeSheet();if(!state.leaving)toast('This group is no longer available.');return;
  }
  if(groupStage(g)!==state.stage)return groupReview(g.id);
  for(const route of panel.querySelectorAll('[data-act=group-contact]')){
    const hint=route.querySelector('.sub'),next=groupRouteHint(route.dataset.key);
    if(hint.textContent!==next)hint.textContent=next;
  }
}
async function groupAction(action,key){
  if(mode!=='web'||!profile)return;
  if(action==='group-new')return newGroupForm(key?[key]:[]);
  if(action==='group-invite'&&book.contacts().some(p=>p.id===key)){
    if(pairing)return sheet('One invitation at a time','<p>Finish or cancel your current invitation before inviting another person.</p>'+
      button('resume','Continue invitation','primary')+button('cancel-pair','Cancel invitation','link'));
    return offer('',key);
  }
  if(action==='group-review')return groupReview(key);
  if(!dialog.open)return;
  if(action==='group-create'||action==='group-edit'){
    const preview=$('group-preview'),settings=groupPanels.get(preview);
    if(!settings||settings.me!==profile.id)return;
    const {invitees,name,format}=settings,ids=invitees.map(p=>p.id);
    if(action==='group-edit')return newGroupForm(ids,name,format);
    const id=await book.newGroup(ids,name,format);
    showBook();
    if(dialog.open&&preview.isConnected)groupReview(id);
    return;
  }
  const panel=$('group-panel'),state=groupPanels.get(panel);
  if(!state||state.me!==profile.id)return;
  const {id}=state,g=groupById(id);
  if(!g||state.stage!==groupStage(g))return refreshGroupReview();
  if(action==='group-contact'||action==='group-pack'){
    const recipient=g.profiles.find(p=>p.id===key&&p.id!==profile.id);
    if(!recipient)return;
    if(action==='group-contact'){
      if(!book.contacts().some(c=>c.id===key))throw Error('Open a saved contact first.');
      return showThread(book.room(key,'chat').id);
    }
    if(g.status!=='active')return;
    const code=await book.packGroup(id,key);
    if(!panel.isConnected||!dialog.open||groupById(id)?.status!=='active')return;
    sheet('Send to '+groupPerson(g,key),'<p>Includes the signed posts in <b>'+groupName(g.name)+'</b> only. The encrypted file shows both public IDs. Share it privately.</p>'+
      shareBlock(code,'group update')+button('close','Done','link'));
    return;
  }
  if(id!==key)return;
  if(action==='group-leave'){
    const leaving=g.status==='active';
    sheet(leaving?'Leave this group?':'Hide this invitation?','<div id="group-panel" class="stack">'+
      '<p>This permanently hides <b>'+groupName(g.name)+'</b> in this browser. Your private contacts stay available.</p>'+
      '<p class="sub">Others won’t be notified. This cannot take back approvals, invitations or posts already shared.</p>'+
      button('group-leave-confirm',leaving?'Leave group':'Hide invitation','danger','',id)+
      button('group-review','Cancel','secondary','',id)+'</div>');
    groupPanels.set($('group-panel'),{...state,leaving:true});groupFocus();return;
  }
  if(action==='group-leave-confirm'&&state.leaving){
    await book.leaveGroup(id);showBook();
    if(panel.isConnected&&dialog.open)closeSheet();
    return;
  }
  if(action==='group-introduce'&&g.status==='offer')await book.introduceGroup(id);
  else if(action==='group-join'&&g.status==='review')await book.joinGroup(id);
  else return;
  showBook();
  if(panel.isConnected&&dialog.open)groupReview(id);
}
