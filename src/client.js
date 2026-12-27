
function narrowOptions(id,open=false){
  return '<details id="narrow-options" '+(open?'open':'')+'><summary>Slow connection? Send less</summary><div class="stack"><label>Include<select id="howmany"><option value="1">My last message</option><option value="5">My last 5 messages</option><option value="20">My last 20 messages</option></select></label><label>Maximum characters per part<select id="line-size"><option>160</option><option>80</option><option>512</option></select></label>'+button('small-update','Prepare small update','secondary','share',id)+'</div></details>';
}
async function dispatch(action,key,review){
  if(action.startsWith('group-')&&action!=='group-import'&&mode==='web')return groupAction(action,key);
  if(!DESKTOP&&mode==='web'&&action.startsWith('guest-')){
    if(action==='guest-open')return guestOpen(key);
    if(dialog.open&&typeof review==='function'&&
      reviews.get(dialog.querySelector('[data-act="'+action+'"]'))===review)return review();
    return;
  }
  if(!DESKTOP&&mode==='web'&&action.startsWith('helper-'))return helperAction(action,review);
  switch(action){
    case 'close':return closeSheet();
    case 'settings':return settings();
    case 'draft-settings':
      if(mode!=='web'||book.keepDrafts()||!drafts.get(here)?.text.trim())return;
      settings();
      $('remember-drafts').focus();
      $('remember-drafts').scrollIntoView({block:'center'});
      return;
    case 'website-boards':if(!DESKTOP&&mode==='web'&&!incoming)return websiteBoards();return;
    case 'travel-backup':case 'travel-restore':
      if(!DESKTOP&&mode==='web')return profileTravel(action==='travel-backup');
      return;
    case 'link-peer':return linkToPeer();
    case 'scan-link':return window.handoff.scan(text=>handle(()=>reviewDeviceLink(text)),true);
    case 'device-help':return sheet('Linked devices','<p>'+esc(data.linkUnavailable||'To use this account on your phone, enable private HTTPS on this computer first. The setup guide is in docs/linked-devices.md in the application folder.')+'</p><p class="sub">Once enabled, open this screen to show a one-time QR code. Keep your computer running and use your private network.</p>'+button('close','Done','primary'));
    case 'devices':return manageDevices();
    case 'link-new':return newDevice();
    case 'link-cancel':return decideLink('cancel');
    case 'link-approve':return decideLink('approve',key);
    case 'link-deny':return decideLink('deny',key);
    case 'link-revoke':return decideLink('revoke',key);
    case 'link-request':return requestLink();
    case 'link-stop':stopLinkView();ticket='';return lockedLinked();
    case 'unlink':return leaveLink();
    case 'info':return info();
    case 'install-help':return installHelp();
    case 'install':if(installEvent){await installEvent.prompt();installEvent=null;}return closeSheet();
    case 'check-record':return checkRecord();
    case 'record':return recordReview(key);
    case 'record-download':return downloadRecord(key);
    case 'record-share':return downloadRecord(key,true);
    case 'export':return reviewExport();
    case 'export-now':return exportMine();
    case 'appearance':return appearance();
    case 'accent':setPref('accent',key);appearance();return;
    case 'reset-appearance':prefs={...defaults};styleNow();storeSet('cr-appearance',null);return appearance();
    case 'retry-profile':if(profileIssue&&mode==='web'&&!book)return openProfile(true);return;
    case 'continue-profile':return continueProfile(key);
    case 'decline-invite':incoming=null;home();$('nickname')?.focus();return;
    case 'demo':if(pairing)dropPair(pairing);return previewRoom();
    case 'end-demo':return endDemo();
    case 'open':{
      const setup=mode==='web'&&!DESKTOP&&dialog.open&&$('helper-setup');
      showThread(key);
      if(setup&&here===key)$('ribbon').querySelector('[data-act=together]')?.focus();
      return;
    }
    case 'jump':{const m=all.find(e=>e.id===key);if(m)showThread(m.room,m.id);return;}
    case 'back':return returnToList();
    case 'new':
      if(mode==='web')return connections();
      if(mode==='preview')return sheet('Practice room','<p>Try replying in the chat or on the board. Leave this practice room to connect with someone you know.</p>'+button('end-demo','Leave example','primary'));
      if(!localOnly)return newSpace();
      return toast('Open the desktop app to create a space.');
    case 'refresh-posts':{
      if(mode!=='web'||!book.postPending(here))return;
      const room=here,owner=book;
      try{await owner.refreshPosts();}
      catch{throw Error('Your post is saved. Check browser storage, then try Refresh again.');}
      if(mode!=='web'||owner!==book)return;
      showBook();
      if(room===here){paint(true);$('write').focus();}
      return;
    }
    case 'check-sharing':return checkSharing(key);
    case 'more-copies':return refreshSharing(true);
    case 'locate-copy':return locateCopy(key);
    case 'post-actions':return messageMenu(key);
    case 'update-topic':return beginTopicUpdate(key);
    case 'share-post':if(mode==='web')return sharePost(key);
      return;
    case 'protections':return showProtections();
    case 'mute':case 'unmute':case 'pause':case 'resume-mail':return reviewProtection(action,key);
    case 'protect-confirm':return applyProtection();
    case 'copy-post':{
      const post=all.find(e=>e.id===key&&e.room===here);
      if(!post)throw Error('That message is no longer available.');
      await navigator.clipboard.writeText(post.content);closeSheet();toast('Message copied.');return;
    }
    case 'reply':return chooseReply(key);
    case 'cancel-reply':return chooseReply(null);
    case 'keep-reply':case 'change-reply':return decideReply(review,action==='change-reply');
    case 'saved':return showSaved();
    case 'missing-posts':return openMissingPosts();
    case 'find-post':return findPost(key);
    case 'ask-copy':return reviewCopy(key);
    case 'ask-member':return askMember(key);
    case 'choose-member':return reviewMember(key);
    case 'send-request':return sendPostRequest();
    case 'locate-post':return locatePost(key);
    case 'confirm-copy':case 'confirm-recover':return confirmRecovery(action);
    case 'save':case 'unsave':
      await api('memory',{action,id:key});closeSheet();await refreshDesktop();return toast(action==='save'?'Saved on this device.':'Removed from saved.');
    case 'online':await api('online',{online:!data.online});closeSheet();return refreshDesktop();
    case 'offline-copy':{const cache=savedSnapshot();if(cache)displayDesktop(cache,true);return;}
    case 'backup-help':
      if(!data?.canQuit||companion||localOnly)return;
      return sheet('Back up or move','<p>Quit here, then open The Forum again on this computer. You’ll be able to save or check an encrypted file while the group is disconnected.</p>'+
        '<p>Save any unfinished messages first. Drafts stay out of the backup. Linked screens will disconnect.</p>'+
        button('backup-next','Quit for backup','primary')+button('close','Stay here'));
    case 'backup-next':
      if(!data?.canQuit||companion||localOnly)return;
      await api('quit',{confirm:true,backup:true});hideDesktop();
      return welcome('<h1>Open The Forum again</h1><p>The desktop app has stopped. Close this tab and launch the app as usual to save or check your backup. No file has been created yet.</p>');
    case 'quit':return sheet('Quit The Forum?','<p>Other members can keep talking. Open the desktop app again to receive updates.</p>'+button('quit-confirm','Quit','primary')+button('close','Stay here'));
    case 'quit-confirm':await api('quit',{confirm:true});hideDesktop();return welcome('<h1>See you soon.</h1><p>The Forum has stopped. You can close this window.</p>');
    case 'paste-invite':case 'receive':return pasteSheet();
    case 'choose-file':return $('pick-code').click();
    case 'scan-qr':return window.handoff.scan(inspectScan);
    case 'show-qr':case 'email':{
      const {attachment,shareName,transfer}=currentShare();
      if(!isPairCode(attachment,shareName))throw Error('Open an invitation, reply or contact card first.');
      return action==='show-qr'?window.handoff.show(attachment,shareName):window.handoff.email(transfer,shareName);
    }
    case 'invite':return offer();
    case 'resume':if(pairing)pairSheet(pairing);return;
    case 'cancel-pair':dropPair(pairing);closeSheet();return;
    case 'disconnect':
      if(!review||!dialog.open||reviews.get(dialog.querySelector('[data-act=disconnect]'))!==review||
         links.get(current()?.peer)!==review)return;
      disconnectPair(review);closeSheet();return;
    case 'reconnect':return offer(current()?.peer);
    case 'more-ways':return moreWays();
    case 'together':return together(key||current()?.peer);
    case 'meet':return startMeeting(review);
    case 'via-relay':return relayMeeting(review);
    case 'meet-manual':return manualMeeting(review);
    case 'together-scan':return scanMeeting(pairing);
    case 'together-copy':return copyMeeting(pairing);
    case 'switch-together':case 'switch-offer':
      dropPair(pairing);return action==='switch-together'?together(key):offer(key);
    case 'accept-direct':{
      if(!review||review.pending!==pairing||pairing?.together)throw Error('Open the invitation again.');
      const {code,type}=review;
      if(type==='offer'){
        const known=book.contacts().some(c=>c.id===review.peer.id);
        if(known)await book.checkSaved(review.peer.id,review.peer);
        if(pairing!==review.pending||!dialog.open||reviews.get(dialog.querySelector('[data-act=accept-direct]'))!==review)return;
        const p=startPair(known?review.peer.id:'');
        sheet('Preparing your reply','<p>Finding your device on the network…</p>');
        p.visible=watchStep();
        try{p.answer=true;p.code=await p.host.answer(code,profile);if(p.visible?.())pairSheet(p);}
        catch{if(!p.cancelled){dropPair(p);if(p.visible?.())pairFailed();}}
      }else{
        const p=pairing;if(!p)throw Error('Prepare a fresh invitation first.');
        p.visible=watchStep();
        await p.host.accept(code);if(p.visible?.())pairSheet(p);
      }return;
    }
    case 'approve':{
      const p=pairing;
      const approved=$('matching');
      const current=()=>{
        if(!DESKTOP&&p?.via&&p.relay)refreshHelpers();
        return p&&p===pairing&&!p.paused&&dialog.open&&approved&&approved===$('matching')&&p.host.info().status==='connected';
      };
      if(!current())throw Error('Connection lost. Try a new invitation.');
      if(p.together){
        await checkMeetingMember(p,p.host.info().remote);
        if(!current()||!activeMeeting(p))return;
      }
      // This choice is per contact and per session. It never enables group posts.
      p.allowMembership=!!(!p.via&&p.relay&&p.expected&&!p.scope&&$('relay-membership')?.checked);
      const ready=p.via?{}:p.scope?{room:p.scope}:p.relay?(p.allowMembership?{membership:1}:{}):{groups:1};
      if(p.relay&&!p.via)ready.end=1;
      if(!DESKTOP&&!p.scope&&!p.via){
        ready.help=1;ready.helpMatch=1;ready.helpPeriod=1;ready.helpAgain=1;
        if(!p.relay)ready.helpTeam=1;
        else if(p.expected)ready.helpTeamSite=1;
      }
      if(!p.host.send({type:'READY',...ready,...(p.team?{}:{resume:1}),binding:p.host.info().binding}))throw Error('Connection lost. Try a new invitation.');
      p.local=true;pairSheet(p);
      try{await attachPair(p);}catch(e){dropPair(p);throw e;}return;
    }
    case 'exchange':return exchange();
    case 'card':return myCard(false,review);
    case 'card-link':return myCard(true,review);
    case 'first-live':
      if(DESKTOP||!sameWriter(review)||reviews.get(dialog.querySelector('[data-act=first-live]'))!==review)return;
      if(!canStartFromCard(review.peer))throw Error('Check your conversation and choose how to connect again.');
      return together(review.peer,'',false,true);
    case 'write-first':
      if(!sameWriter(review)||reviews.get(dialog.querySelector('[data-act=write-first]'))!==review)return;
      closeSheet();$('write').focus();return;
    case 'open-contact':return openContact(review);
    case 'add-card':{
      const valid=()=>review&&review.owner===book&&mode==='web'&&dialog.open&&
        reviews.get(dialog.querySelector('[data-act=add-card]'))===review;
      if(!valid())return;
      const c=await book.add(review.peer);
      if(!valid())return;
      // Opening the saved chat closes the card dialog. Carry just its
      // next-screen hint into the confirmation for this specific save.
      const guided=guestCardStep();
      showBook();showThread(book.room(c.id,'chat').id);
      sheet('Contact saved','<p class="break">You saved <bdi>'+esc(person(c.id))+'</bdi>. If they don’t have your card yet, send it privately so they can check your code.</p>'+
        (!guided&&offersCardLink()?button('card-link','Make a contact link','primary','share'):'')+
        button('card','Share my card',guided||offersCardLink()?'secondary':'primary','share')+
        talkAfterSaving(c.id,guided)+
        (guided?'':'<p class="sub">On the same Wi-Fi, open your chat and both choose <b>Connect together</b>.</p>'+
          '<p class="sub">At different times, write a message, press <b>Send</b> to save it here, then open <b>More ways</b> to share it privately.</p>')+
        button('close','Done','link'));
      if(guided)dialog.dataset.guestCards='1';
      bindWriter(c.id);
      focusMeeting();return;
    }
    case 'pack':{
      const visible=watchStep(),room=here,owner=book;
      const active=()=>visible()&&mode==='web'&&book===owner&&room===here&&current()?.peer===key;
      if(!active())return;
      let code;
      try{code=await owner.pack(key);}catch(e){
        if(!active())return;
        if(e.code==='EMPTY_UPDATE'){
          const draft=!!$('write').value.trim();
          sheet('Write a message first','<p>Your chat and board are empty. Drafts stay here.</p>'+
            '<p>Press <b>Send</b> to save your message. Then choose <b>More ways</b> to share it in an encrypted file.</p>'+
            button('write-first',draft?'Back to my draft':'Write a message','primary')+button('close','Cancel','link'));
          bindWriter(key);focusMeeting();return;
        }
        sheet('Smaller update','<p>'+esc(e.message)+'</p>'+narrowOptions(key,true));return;
      }
      if(!active())return;
      return sheet('Send to '+person(key),'<p class="break">Includes your whole chat and shared board with <bdi>'+esc(person(key))+'</bdi>. Drafts stay here.</p>'+
        '<p class="sub">The file is encrypted between your two profiles. Anyone with it can see both public IDs.</p>'+shareBlock(code,'update')+narrowOptions(key));
    }
    case 'consent-import':{
      if(mode!=='web'||!review||book!==review.owner)throw Error('Reopen the membership file.');
      const result=await book.importConsent(review.code);
      if(book!==review.owner)return;
      showBook();
      if(dialog.open&&reviews.get(dialog.querySelector('[data-act=consent-import]'))===review)
        groupReview(result.id,groupById(result.id)?.creator===profile.id,
          result.includesAllJoins?result.profile.id:null);
      return;
    }
    case 'group-import':case 'import':{
      if(mode!=='web'||!review||!dialog.open||reviews.get(dialog.querySelector('[data-act="'+action+'"]'))!==review)return;
      const owner=book,visible=watchStep(),group=action==='group-import';
      const result=group?await owner.importGroup(review.code,{showRoom:true}):await owner.importPack(review.code,{showRoom:true});
      if(mode!=='web'||owner!==book)return;
      const follow=visible();
      showBook();
      if(follow)showThread(group?result.id:result.room||savedRoom(result.profile.id),result.post);
      const noun=group?'group post':'message';
      toast(!result.added?'Already up to date.':result.added+' new '+noun+(result.added===1?'.':'s.'));return;
    }
    case 'discard-parts':parts=[];closeSheet();return;
    case 'small-update':{
      const visible=watchStep(),n=Number($('howmany').value),size=Number($('line-size').value);
      const code=await book.pack(key,{latest:n});
      const lines=await splitForCarrier(code,size);
      if(!visible())return;
      sheet('Small update','<p>For '+esc(person(key))+' · '+lines.length+' numbered parts. The messages are encrypted between your two profiles. The complete file shows both public IDs.</p><p class="sub">Includes up to '+n+' of your latest messages across this chat and board. Missing parts can be sent again from the same file.</p>'+shareBlock(lines.join('\n'),'update'));return;
    }
    case 'download':{
      const {attachment,filename}=currentShare();
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([attachment],{type:'text/plain'}));link.download=filename;document.body.append(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),15000);return;
    }
    case 'copy':{
      const {field,transfer}=currentShare();
      try{await navigator.clipboard.writeText(transfer);if(field.isConnected&&dialog.open){$('share-status').hidden=false;$('share-status').textContent='Copied to clipboard';}}
      catch{if(field.isConnected&&dialog.open){$('manual').open=true;field.focus();field.select();}}
      return;
    }
    case 'share':{
      const {attachment,shareName,transfer,filename}=currentShare();
      const file=new File([attachment],filename,{type:'text/plain'});
      try{
        if((shareName==='update'||shareName==='group update'||shareName==='membership'||transfer.length>6000)&&navigator.canShare?.({files:[file]}))await navigator.share({files:[file]});
        else await navigator.share({text:transfer});
      }catch(e){if(e.name!=='AbortError')throw Error('Try saving the file or copying the code.');}
      return;
    }
  }
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button[data-act]');
  if(!b||b.disabled||b.getAttribute('aria-disabled')==='true')return;
  // Disabling a focused button makes Chromium forget the dialog opener.
  // Guard repeated activation without moving the keyboard cursor.
  b.setAttribute('aria-disabled','true');
  handle(async()=>{
    try{
      if(!b.isConnected||b.disabled)return;
      if(!DESKTOP&&mode==='web'&&dialog.open&&b.closest('#helper-setup')&&
          ['open','invite','receive','exchange','resume'].includes(b.dataset.act))helperSetups.add(book);
      await dispatch(b.dataset.act,b.dataset.key,reviews.get(b));
    }finally{b.removeAttribute('aria-disabled');}
  });
});
let repaintTimer,parts=[];
async function boot(){
  const fragment=location.hash;
  if(fragment){try{history.replaceState(null,'',location.pathname+location.search);}catch{}}
  setupOffline();
  if(DESKTOP){
    if(!companion&&/^#key=[\w-]{43}$/.test(fragment))lock=fragment.slice(5);
    else try{lock=sessionStorage.getItem(authKey)||'';}catch{}
    window.addEventListener('hashchange',()=>{
      const fragment=location.hash;
      if(companion){
        history.replaceState(null,'',location.pathname+location.search);
        if(fragment.startsWith('#link=')){stopLinkView();beginLink(fragment);}
        return;
      }
      if(!fragment.startsWith('#key='))return;
      history.replaceState(null,'',location.pathname+location.search);
      if(!/^#key=[\w-]{43}$/.test(fragment)){toast('Use the complete link from the app.');return;}
      lock=fragment.slice(5);handle(refreshDesktop);
    });
    if(lock)await refreshDesktop();
    else if(companion&&fragment.startsWith('#link='))beginLink(fragment);
    else unlock();
    setInterval(()=>{if(lock&&!refreshing&&!document.hidden)handle(refreshDesktop);},1250);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&lock)handle(refreshDesktop);});
    return;
  }
  try{
    if(typeof BroadcastChannel==='function'&&location.protocol!=='file:'){
      channel=new BroadcastChannel('common-room-reply-v2');
      channel.onmessage=e=>{
        const code=e.data?.response;
        if(!pairing?.together&&pairing?.host.info().status==='waiting'&&typeof code==='string'&&code.startsWith('CR2.'))
          handle(()=>inspectCode(code,true));
      };
    }
  }catch{} // A browser may disable cross-tab messaging while still allowing storage.
  if(fragment.startsWith('#join='))pendingJoin=fragment.slice(6);
  window.addEventListener('hashchange',()=>{
    if(!location.hash.startsWith('#join='))return;
    const code=location.hash.slice(6);
    history.replaceState(null,'',location.pathname+location.search);
    if(!book){
      if(mode==='web'&&!savedProfileId)pendingJoin=code;
      return;
    }
    handle(()=>followInvitation(code));
  });
  await openProfile(false);
}
// Keep links in memory across a failed open. A retry never needs a reload.
let pendingJoin='';
async function openProfile(retry){
  const action=$('profile-trouble')?.querySelector('button');
  if(action){
    action.textContent='Opening profile…';
    $('profile-trouble').querySelector('[data-act=demo]').disabled=true;
  }
  try{
    book=await openPocket({onChange(){
      if(mode!=='web'||repaintTimer)return;
      repaintTimer=setTimeout(()=>{
        repaintTimer=null;
        if(mode!=='web'||!book?.self())return;
        if(profile)showBook();
        else if($('register')&&!$('register').dataset.busy&&!dialog.open)home();
      },120);
    }});
    if(savedProfileId&&book.self()?.id!==savedProfileId){
      book.close();book=null;
      throw Error('This browser profile changed.');
    }
  }catch(e){
    profileIssue=savedProfileId?'saved':globalThis.crypto?.subtle?'storage':'unsupported';
    home();return;
  }
  savedProfileId=profileIssue='';
  // A retry can discover a profile created by another tab. Ask before use.
  profile=retry?null:book.self();
  if(profile)showBook();else home();
  const code=pendingJoin;pendingJoin='';
  if(code)await followInvitation(code);
}
async function followInvitation(code){
  if(mode!=='web'||$('register')?.dataset.busy||pairing?.together)return;
  try{await inspectCode(code);}
  catch(e){
    if(!profile&&mode==='web'){incoming=null;home();}
    throw e;
  }
}
handle(boot);
