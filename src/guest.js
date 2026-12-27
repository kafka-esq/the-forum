// One invitation in the foreground. The temporary link belongs to the
// selected conversation, never the general offer list or the address book.
let pendingGuest=null;
function closeGuest(){
  const g=pendingGuest;
  pendingGuest=null;
  g?.caller?.stop();
  if(!dialog.open&&$('guest-step'))$('sheet-body').replaceChildren();
  if(!dialog.open&&/^FGR?1\./.test($('input-code')?.value.trim()||''))$('input-code').value='';
}
dialog.addEventListener('close',()=>{if(!dialog.open)closeGuest();});
// Keep the unsent input usable. Once a reply exists, retire it visibly.
window.addEventListener('offline',()=>pendingGuest?.caller?.stop());
window.addEventListener('pagehide',()=>{
  if(dialog.open&&$('guest-step'))closeSheet();
  closeGuest();
});
// A ticket can arrive before registration or before a card. Explain what
// to share without carrying the ticket through profile or contact changes.
function guestCards(connected=false){
  const choose=!profile;
  if(choose){
    sheet('Start with your name',
      '<div class="stack" id="guest-step"><p>Choose a name on this device. Next, exchange contact cards with your friend. The helper doesn’t need either card.</p>'+
      '<p class="sub">Keep your invitation. You’ll need it after you save your friend’s card.</p>'+
      button('guest-name','Choose a name','primary','next')+button('close','Cancel','link')+'</div>');
    reviews.set(dialog.querySelector('[data-act=guest-name]'),()=>{
      const form=$('register');
      if(profile||!form||form.dataset.busy||!$('nickname'))return;
      // Remember only a screen choice on this form. No ticket, site or name.
      form.dataset.guestCards='1';
      form.querySelector('button').innerHTML='Continue to cards'+ic('next');
      closeSheet();
      $('nickname').focus();
    });
    return focusMeeting();
  }
  const intro=connected?'Your saved friends are already connected. ':'';
  sheet('Exchange cards with your friend',
    '<div class="stack" id="guest-step"><p>'+intro+
    'You and your friend need to save each other’s contact cards. The helper doesn’t need either card.</p>'+
    '<p>Send your card privately. Compare both contact codes on a trusted call before saving.</p>'+
    '<p class="sub">Keep the helper’s invitation. Open it again after you’ve both saved the cards. If it expires, ask for a fresh one.</p>'+
    button('card','Share my card','primary','share')+
    button('receive','Open my friend’s card','secondary','folder')+
    button('close','Cancel','link')+'</div>');
  dialog.dataset.guestCards='1';
  focusMeeting();
}
// A guest invitation identifies a volunteer session, never the intended
// friend. Even with one saved contact the person must choose explicitly.
function guestPick(ticket){
  if(!dialog.open||!$('paste'))return;
  if(ticket.startsWith('FGR1.'))throw Error('This is a reply for the helper. Ask them for your invitation.');
  try{readGuestTicket(ticket);}
  catch{throw Error('Paste the full guest invitation or ask the helper for a new one.');}
  if(!relayAvailable())throw Error('Open this invitation on your trusted Forum site with forwarding enabled.');
  if(pairing||parts.length)throw Error('Finish or cancel the current exchange first.');
  const owner=book,saved=profile?owner.contacts():[];
  if(!saved.length)return guestCards();
  const contacts=saved.filter(c=>!links.has(c.id));
  if(!contacts.length)return guestCards(true);
  sheet('Who do you want to reach?',
    '<div id="guest-step" class="stack"><p>Choose the friend you want to talk to. The helper sent you each a separate invitation.</p>'+
    '<p class="sub">Choosing a chat stays on this device. Check the contact code if two names look alike.</p>'+
    withContactLabels(contacts).map(c=>'<button type="button" class="tab guest-chat"><span class="pic">'+ic('chat')+'</span>'+
      '<span class="fill break">'+groupName(c.name)+'<bdi dir="ltr" class="sub">'+shortKey(c.id)+'</bdi></span>'+ic('next')+'</button>').join('')+
    button('guest-cards','Friend missing? Exchange cards','secondary','people')+
    button('close','Cancel','link')+'</div>');
  const visible=watchStep();
  let choosing=false;
  reviews.set(dialog.querySelector('[data-act=guest-cards]'),()=>{
    if(!choosing&&visible()&&owner===book)guestCards();
  });
  dialog.querySelectorAll('.guest-chat').forEach((el,i)=>{
    const peer=contacts[i];
    el.onclick=()=>handle(async()=>{
      if(choosing||!visible()||owner!==book)return;
      choosing=true;
      try{
        await owner.checkSaved(peer.id,peer);
        if(!visible()||owner!==book)return;
        if(pairing||links.has(peer.id)||!relayAvailable())throw Error('The connection changed. Open the invitation again.');
        try{readGuestTicket(ticket);}catch{throw Error('Ask the helper for a new invitation.');}
        showBook();
        showThread(owner.room(peer.id,'chat').id);
        guestOpen(peer.id,ticket);
      }finally{choosing=false;}
    });
  });
  focusMeeting();
}
function guestOpen(id,ticket=''){
  if((!dialog.open&&!ticket)||!relayAvailable()||!id||id!==current()?.peer||links.has(id)||pairing)return;
  closeGuest();
  const g=pendingGuest={id};
  const name=groupName(person(id));
  function currentStep(){
    return pendingGuest===g&&dialog.open&&g.step&&g.step===$('guest-step')&&
      !pairing&&current()?.peer===id&&!links.has(id);
  }
  function draw(title,content,action,fn){
    sheet(title,'<div id="guest-step" class="stack">'+content+button('close','Cancel','link')+'</div>');
    g.step=$('guest-step');
    if(action){
      const btn=g.step.querySelector('[data-act='+action+']');
      reviews.set(btn,()=>{
        if(!currentStep()||btn.disabled||!btn.isConnected||!relayAvailable())return;
        return fn();
      });
    }
    focusMeeting();
  }
  function ended(){
    if(g!==pendingGuest)return;
    const show=currentStep();
    pendingGuest=null;
    if(show){
      sheet('Guest connection ended','<p role="alert">Ask for a new invitation or pass an encrypted file to '+name+'.</p>'+
        button('pack','Send an encrypted file','secondary','folder',id)+button('close','Done','link'));
      focusMeeting();
    }
  }
  function compare(binding){
    if(!currentStep())return closeGuestIfCurrent();
    draw('Check with the helper','<p>Compare all five groups with the helper in a call you trust. If any differ, cancel.</p>'+
      '<div class="pair-code" id="guest-code">'+guestCode(binding)+'</div>'+
      '<p class="sub">You’ll check a separate code with '+name+' before sharing any messages.</p>'+
      button('guest-approve','My code matches the helper’s','primary','check'),'guest-approve',()=>{
        draw('Waiting for everyone','<p role="status">Keep this open while the helper and the other person finish checking their codes.</p>');
        g.caller.approve(binding);
      });
  }
  function closeGuestIfCurrent(){if(g===pendingGuest)closeGuest();}
  function offered(number){
    if(!currentStep())return closeGuestIfCurrent();
    draw('Ready to connect','<p>Check that '+name+' sees the same offer number. Choose Connect together at the same time.</p>'+
      '<div id="guest-number" class="pair-code">'+number.slice(0,3)+' '+number.slice(3)+'</div>'+
      '<p class="sub">You’ll compare a fresh code with '+name+'. Only after you both agree will your chat and board sync, including offline posts.</p>'+
      button('guest-use','Connect together','primary','lock'),'guest-use',async()=>{
        const path=g.caller.use(number);
        pendingGuest=null;
        try{await together(id,'',false,false,{guest:g.caller,path,number});}
        finally{
          if(pairing?.path!==path&&links.get(id)?.path!==path)path.stop();
        }
      });
  }
  draw('Use a guest invitation','<p>For a chat with '+name+' through a volunteer you haven’t added as a contact. Both of you need a separate invitation from the same helper.</p>'+
    '<label for="guest-ticket">Invitation from the helper</label>'+
    '<textarea rows="3" maxlength="255" spellcheck="false" autocomplete="off" autocapitalize="off" id="guest-ticket"></textarea>'+
    '<p class="sub">Preparing a reply stays on this device.</p>'+button('guest-prepare','Prepare reply','primary'),'guest-prepare',()=>{
      try{g.caller=guestCaller({nacl,ticket:$('guest-ticket').value.trim(),onCompare:compare,onActive:offered,onClose:ended});}
      catch{throw Error('Paste the full guest invitation or ask the helper for a new one.');}
      draw('Reply to the helper','<label for="guest-reply">Send this reply privately to the helper, then start the connection together.</label>'+
        '<textarea id="guest-reply" spellcheck="false" rows="3" readonly>'+esc(g.caller.reply)+'</textarea>'+
        '<button type="button" id="guest-copy" class="secondary">Copy reply</button><span id="guest-copied" class="sub" role="status"></span>'+
        '<p class="break">For your chat with '+name+', <bdi>'+esc(location.origin)+'</bdi> sees your address and the helper’s. The helper knows who asked. Both see timing and traffic volume.</p>'+
        '<p class="sub">Up to five minutes to set up, then up to five minutes to talk. No helper contact or chat is saved. You can cancel at any time.</p>'+
        button('guest-start','Connect to helper','primary','lock'),'guest-start',async()=>{
          draw('Contacting the helper','<p role="status">Keep this open. Check that the helper received your reply.</p>');
          try{await g.caller.start({origin:location.origin,exchange:(row,s)=>meetingRequest(row,s,true)});}
          catch{ended();}
        });
      const field=$('guest-reply');
      $('guest-copy').onclick=async()=>{
        if(!currentStep())return;
        try{await navigator.clipboard.writeText(field.value);
          if(field.isConnected&&currentStep())$('guest-copied').textContent='Reply copied.';}
        catch{if(field.isConnected&&currentStep()){field.focus();field.select();$('guest-copied').textContent='Copy the selected reply.';}}
      };
    });
  $('guest-ticket').value=ticket;
}
