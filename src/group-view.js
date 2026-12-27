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
function closeDepartedGroups(){
  const panel=dialog.querySelector('[data-update-room],[data-message-room]');
  const scope=panel?.dataset.updateRoom||panel?.dataset.messageRoom;
  if(scope&&!spaces.some(r=>r.id===scope)){
    $('sheet-body').replaceChildren();
    if(dialog.open){closeSheet();toast('This conversation is no longer available.');}
  }
  const gone=p=>p?.scope&&!spaces.some(r=>r.group&&r.id===p.scope);
  for(const p of links.values())if(gone(p))dropPair(p,true);
  if(gone(pairing)){dropPair(pairing,true);closeSheet();toast('This group is no longer available.');}
}
function pairRoute(person){
  const remote=links.get(person.id);
  const live=remote?.groups&&!remote.paused&&remote.host.info().remote;
  return live&&live.name===person.name&&live.box===person.box&&live.proof===person.proof;
}
const specificLink=(g,id)=>links.get(linkKey(id,g.id));
const groupName=name=>'<bdi class="break">'+esc(name)+'</bdi>';
function groupRows(){
  const pending=labelledGroups().filter(g=>g.status!=='active');
  if(!pending.length)return '';
  return '<div class="bar">Group invitations</div>'+pending.map(g=>{
    const next=g.status==='offer'?'Review introduction':g.status==='review'?'Review members':'Waiting for others';
    return tab('group-review',g.name,next+' · '+groupFormat(g),'people',g.id);
  }).join('');
}
function groupConnections(g){
  return g.profiles.filter(p=>p.id!==profile.id).filter(p=>{
    const direct=specificLink(g,p.id);
    return (direct&&!direct.paused)||pairRoute(p);
  }).length;
}
function groupRibbon(g){
  const others=g.profiles.filter(p=>p.id!==profile.id);
  const connected=groupConnections(g);
  const paused=others.some(p=>specificLink(g,p.id)?.paused||(links.get(p.id)?.groups&&links.get(p.id).paused));
  return '<div class="ways">'+button('group-connect',connected?connected+' connected':paused?'Reconnecting…':'Connect together',
    connected?'':'primary',connected?'lock':'qr',g.id)+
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
        '<p class="sub">Each guest approves an introduction and then decides whether to join. The group starts empty.</p>'+
        (relayAvailable()?'<p class="sub">For a chat via this site, both people must enable invitations when comparing codes. You can also share a membership file privately.</p>':'')+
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
// One signed message keeps its original audience. A recipient is chosen
// only from this room, even when they also belong to another conversation.
async function sharePost(id){
  const room=current(),owner=book,me=profile.id;
  const event=all.find(e=>e.room===room?.id&&e.id===id&&e.signature);
  const preview=dialog.querySelector('[data-message-preview]');
  if(!dialog.open||!event||preview?.dataset.messagePreview!==id||preview.dataset.messageRoom!==room.id)return;
  const group=room.group;
  const people=group?groupProfiles(group).filter(p=>p.id!==me):
    withContactLabels(owner.contacts()).filter(p=>p.id===room.peer);
  const safe=panel=>panel.isConnected&&dialog.open&&owner===book&&mode==='web'&&profile?.id===me&&
    here===room.id&&(!group||groupById(room.id)?.status==='active');
  const format=room.format==='board'?'Board':'Chat';
  const summary='<div class="stack tight"><p class="sub break">'+(group?format+' · '+groupName(room.name):format+' · One to one')+'</p>'+
    '<p class="one-message" dir="auto">'+esc(event.content)+'</p></div>';
  const audience=group?'This stays a group post. All three members can read it when they sync.':
    'Only your two profiles have this conversation.';
  const wrap=html=>'<div id="one-post" data-update-room="'+esc(room.id)+'" class="stack">'+html+'</div>';
  async function prepare(panel,recipient){
    if(!safe(panel))return;
    let code;
    try{code=await owner.packPost(room.id,id,recipient.id);}
    catch(error){if(safe(panel))throw error;return;}
    if(!safe(panel))return;
    sheet('Encrypted for '+recipient.name,wrap(summary+
      '<p>Only this message is in the file.'+(event.parent?' The reply keeps a reference to the earlier message.':'')+'</p>'+
      '<p class="sub">'+audience+' Anyone with the file can see both public IDs.</p>'+
      '<details><summary>Check recipient</summary><p class="break">'+groupName(recipient.name)+'</p><div class="pair-code" dir="ltr">'+shortKey(recipient.id)+'</div></details>'+
      shareBlock(code,group?'group update':'update')+button('close','Done','link')));
    groupFocus();
  }
  if(!group&&people.length===1)return prepare(preview,people[0]);
  if(!group||people.length!==2)throw Error('Reopen the conversation before sharing.');
  sheet('Who needs a copy?',wrap(summary+'<p>'+audience+'</p><div class="stack tight" id="one-people"></div>'+
    button('close','Cancel','link')));
  const panel=$('one-post');
  for(const recipient of people){
    const choice=document.createElement('button');
    choice.type='button';choice.className='tab';
    choice.innerHTML=ic('lock')+'<span class="fill break">'+groupName(recipient.name)+'<small class="sub" dir="ltr">'+shortKey(recipient.id)+'</small></span>'+ic('next');
    choice.onclick=()=>handle(async()=>{
      if(!safe(panel)||choice.disabled)return;
      const choices=panel.querySelectorAll('#one-people button');
      choices.forEach(el=>el.disabled=true);
      try{await prepare(panel,recipient);}
      finally{choices.forEach(el=>el.disabled=false);}
    });
    $('one-people').append(choice);
  }
  groupFocus();
}
function groupRouteHint(id){
  if(links.get(id)?.paused)return 'Private chat · Reconnecting…';
  if(links.get(id)?.via)return 'Private chat and board only';
  if(links.get(id)?.membership)return 'Via this site · Invitations enabled';
  if(links.get(id)?.relay)return 'Via this site · Chat and board only';
  return links.get(id)?.groups?'Private chat · Group link open here':
    links.has(id)?'Private chat · Group link unavailable':'Open private chat';
}
function groupRoutes(g){
  const contacts=book.contacts();
  const routes=groupProfiles(g).filter(p=>p.id!==profile.id&&contacts.some(c=>c.id===p.id));
  if(!routes.length)return '';
  return '<div class="stack tight"><p class="sub">'+(relayAvailable()?
    'In your private chat, choose <b>Connect together</b>. If you use this site, both select <b>Exchange pending group invitations and decisions</b> when comparing codes.':
    'Together now? Open the private chat below and choose <b>Connect together</b> over Wi-Fi.')+'</p>'+
    routes.map(p=>tab('group-contact',p.name,groupRouteHint(p.id),'chat',p.id)).join('')+'</div>';
}
function groupChoices(g,connect){
  return groupProfiles(g).filter(p=>p.id!==profile.id).map(p=>{
    const live=specificLink(g,p.id);
    const viaPair=pairRoute(g.profiles.find(person=>person.id===p.id));
    if(live)return tab('group-disconnect','Disconnect '+p.name,
      live.paused?'Reconnecting…':live.relay?'Via this site · Group only':viaPair?'Private chat will stay connected':'End this group connection','refresh',p.id);
    if(!connect)return '';
    if(viaPair)return '<p class="sub">'+groupName(p.name)+' is connected through your private chat.</p>';
    return tab('group-together',p.name,'Group only','qr',p.id);
  }).join('');
}
function groupConnect(id){
  const g=groupById(id);
  if(g?.status!=='active'||here!==id)return;
  sheet('Connect together','<div id="group-panel" class="stack">'+
    '<p>'+(relayAvailable()?'Open <b>':'On the same Wi-Fi, open <b>')+groupName(g.name)+'</b> on both devices and choose each other.</p>'+
    '<div id="group-live" class="stack tight"></div>'+
    '<p class="sub">Only this group syncs here. All three members can read its posts. Other connections or tabs may sync separately.</p>'+
    '<p class="sub">Using an older app or different Wi-Fi? Share an encrypted update.</p>'+
    button('group-review','Members and updates','secondary','people',id)+
    button('close','Done','link')+'</div>');
  replaceIfChanged('group-live',groupChoices(g,true));
  groupPanels.set($('group-panel'),{me:profile.id,id,stage:groupStage(g),connect:true});
  groupFocus();
}
function groupStage(g){
  // Another guest joining must not close the keys someone is reviewing.
  return JSON.stringify([g.status,g.name,g.introduced,g.status==='waiting'?g.joined:null,g.profiles.map(p=>p.id)]);
}
// The membership file has one recipient and no posts. Never offer it to
// another guest, even if the guests have a separate private connection.
// Use the last file only while this review is on screen. A prepared file
// is never a receipt. Reopening Members always allows another copy.
function membershipRecipients(g,completeFrom){
  const mine=g.creator===profile.id,ready=g.introduced.length===3;
  return groupProfiles(g).filter(p=>{
    if(p.id===profile.id)return false;
    if(!mine)return p.id===g.creator&&g.introduced.includes(profile.id)&&(!ready||g.joined.includes(profile.id));
    if(g.status==='active')return p.id!==completeFrom;
    return !(ready?g.joined:g.introduced).includes(p.id);
  });
}
function membershipOptions(g,highlight=false,completeFrom=null){
  const recipients=membershipRecipients(g,completeFrom);
  if(!recipients.length)return '';
  const mine=g.creator===profile.id,complete=g.introduced.length===3,active=g.status==='active';
  const step=mine?(active?'Final agreement':complete?'Member list':'Invitation'):
    complete?'My decision to join':'My introduction';
  const send=p=>button('group-consent',step+' for '+p.name,'secondary break','lock',p.id);
  const known=mine&&active&&groupProfiles(g).find(p=>p.id===completeFrom&&p.id!==profile.id);
  let help;
  if(active&&!highlight)help=mine?'If anyone is still waiting, send them a copy. If everyone is in, you’re done.':
    'If the organizer is still waiting, send them a copy. If everyone is in, you’re done.';
  else if(!mine)help=active?'The group is open here. Send your decision so the others can finish.':
    'Send your decision to the organizer. Open their next file here.';
  else if(known)help=groupName(known.name)+'’s file already included all three decisions. Send the agreement to '+groupName(recipients[0].name)+'.';
  else if(active)help='The group is open here. Send the agreement to each guest still waiting.';
  else if(complete)help=recipients.length===2?
    'Send the list to both now, or wait for one reply before preparing the other list to save a step.':
    'Send the updated list to the remaining guest. Ask them to send their decision back.';
  else help=recipients.length===2?'Send each guest their own invitation.':'One introduction received. Open the other reply or send that invitation again.';
  const choices='<div class="stack tight"><p class="sub">'+help+' No posts are included.</p>'+
    recipients.map(send).join('')+
    (known?'<details id="group-resend"><summary>Need another copy?</summary>'+send(known)+'</details>':'')+
    (active?'':button('receive','Open membership file','link','folder'))+'</div>';
  if(!active&&recipients.every(p=>{
    const link=links.get(p.id);
    return link?.membership&&!link.paused;
  }))return '<p>Invitations and decisions can travel through your open chats. Group posts stay separate.</p>'+
    '<details id="group-files"><summary>Use files instead</summary>'+choices+'</details>';
  const label=highlight?(mine?'Send the final agreement':'Send your decision to the organizer'):
    (mine?'Send another copy of the final agreement':'Send another copy of my decision');
  return active?'<details id="group-files"'+(highlight?' open':'')+'><summary>'+
    label+'</summary>'+choices+'</details>':
    '<div><b>Using files?</b>'+choices+'</div>';
}
function groupReview(id,handoff=false,completeFrom=null){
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
    html+=membershipOptions(g,handoff,completeFrom)+(here!==id||!inside&&narrow.matches?button('open','Open group','primary',g.format,id):'')+
      '<p>All three members can read and share posts. Open a connection in this group to share posts. Direct Wi-Fi chats can also carry shared groups. Private chats via this site never carry group posts.</p>'+
      groupRoster(g)+'<div id="group-live" class="stack tight"></div>'+
      (here===id?button('group-connect','Connect together','secondary','qr',id):'')+'<p><b>Share a group update</b></p><p class="sub">Send the group history in an encrypted file. Anyone with the file can see both public IDs.</p>'+
      groupProfiles(g).filter(p=>p.id!==profile.id).map(p=>button('group-pack','Send to '+p.name,'secondary break','lock',p.id)).join('')+
      button('receive','Open update','secondary','folder');
  }else{
    const joining=g.introduced.length===3;
    html+='<p role="status"><b>'+(joining?g.joined.length+' of 3 have joined':'Waiting for introductions')+'</b></p>'+
      '<p>'+(joining?'The group opens when all three join.':mine?'Each person can agree to an introduction before reviewing the group.':'You allowed an introduction. You’ll review everyone once both agree.')+'</p>'+
      '<p class="sub">Someone may be offline or may have declined privately. You can stop waiting here and start a fresh invitation. Other copies may still be waiting.</p>'+
      (g.profiles.length===3?groupRoster(g):'')+
      membershipOptions(g);
  }
  html+=button('close',active?'Done':'Close','secondary')+(active?'':groupRoutes(g))+
    button('group-leave',active?'Leave group':mine?'Stop waiting':'Decline invitation','danger','',id);
  sheet(g.name,'<div id="group-panel" class="stack">'+html+'</div>');
  if(active)replaceIfChanged('group-live',groupChoices(g,false));
  groupPanels.set($('group-panel'),{id,stage:groupStage(g),me:profile.id,completeFrom});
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
  if(state.sharing)return;
  if(g.status==='active'){
    const live=$('group-live');
    if(live)replaceIfChanged('group-live',groupChoices(g,state.connect));
    return;
  }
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
  if(action==='group-connect')return groupConnect(key);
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
  if(action==='group-together'||action==='group-disconnect'){
    if(g.status!=='active'||key===profile.id||!g.profiles.some(p=>p.id===key))return;
    if(action==='group-together'){
      if(state.connect)return together(key,id);
      return;
    }
    disconnectPair(specificLink(g,key));
    if(state.connect)groupConnect(id);else groupReview(id);
    return;
  }
  if(action==='group-members')return groupReview(id,true,state.completeFrom);
  if(action==='group-consent'||action==='group-next'){
    const advance=action==='group-next';
    if(advance?(!state.sharing||key!==state.next):state.sharing)return;
    const recipients=membershipRecipients(g,state.completeFrom);
    const next=!advance&&recipients.length===2&&recipients.find(p=>p.id!==key);
    const code=await book.packConsent(id,key);
    if(!panel.isConnected||!dialog.open||!groupById(id)||groupStage(groupById(id))!==state.stage)return;
    const recipient=groupPerson(g,key);
    const info=g.creator!==profile.id?'Your signed decision':g.status==='active'?'The final membership':
      g.introduced.length===3?'The proposed membership':'Your invitation';
    sheet('Send to '+recipient,'<div id="group-panel" class="stack">'+
      '<p>'+info+' for <b>'+groupName(g.name)+'</b> is encrypted for '+groupName(recipient)+' only. No posts are included.</p>'+
      '<p class="sub">Check their code · '+shortKey(key)+'</p>'+
      '<p class="sub">Share privately. The file shows both public IDs. They can open it with <b>Use an invitation</b>.</p>'+
      shareBlock(code,'membership')+
      (next?button('group-next','Prepare for '+next.name,'secondary break','lock',next.id):'')+
      button('group-members','Back to members','secondary','people',id)+
      button('close','Done','link')+'</div>');
    groupPanels.set($('group-panel'),{...state,sharing:true,next:next?.id});
    groupFocus();
    return;
  }
  if(action==='group-contact'||action==='group-pack'){
    const recipient=g.profiles.find(p=>p.id===key&&p.id!==profile.id);
    if(!recipient)return;
    if(action==='group-contact'){
      if(!book.contacts().some(c=>c.id===key&&c.name===recipient.name&&c.box===recipient.box&&c.proof===recipient.proof))
        throw Error('The saved contact looks different. Confirm their details separately.');
      return showThread(book.room(key,'chat').id);
    }
    if(g.status!=='active')return;
    const code=await book.packGroup(id,key);
    if(!panel.isConnected||!dialog.open||groupById(id)?.status!=='active')return;
    sheet('Send to '+groupPerson(g,key),'<p data-update-room="'+esc(id)+'">Includes the signed posts in <b>'+groupName(g.name)+'</b> only. The encrypted file shows both public IDs. Share it privately.</p>'+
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
  if(dialog.open&&(panel.isConnected||groupPanels.get($('group-panel'))?.id===id))
    groupReview(id,action==='group-join'&&!links.get(g.creator)?.groups&&!links.get(g.creator)?.membership);
}
