// Keep profile keys separate from the invitation, message and sharing paths.
// A review belongs only to the open sheet and the profile that started it.
function profileTravel(backingUp){
  if(DESKTOP||mode!=='web'||!!profile!==backingUp||incoming)return;
  if(!book||book.self()?.id!==profile?.id)
    throw Error('Reopen The Forum and check the profile on this device.');
  const owner=book;
  const listeners=new AbortController();
  const watch=new MutationObserver(()=>{if(!live(page))dispose();});
  let page,bytes,secret,review;
  const quiet=()=>button('close','Cancel','link');
  const live=form=>!listeners.signal.aborted&&form===page&&form?.isConnected&&
    dialog.open&&mode==='web'&&owner===book;
  const notice='<p class="notice">Anyone with the file and key can read your messages and post as you. Never share them. You can’t reset the key or revoke a copy.</p>';
  function forget(){
    bytes?.fill(0);bytes=secret=review=null;
    owner.cancelProfileReview();
  }
  function clearPage(){
    if(!page)return;
    for(const field of page.querySelectorAll('input')){field.value='';field.onchange=null;}
    const check=page.querySelector('#travel-check');
    if(check)check.onclick=null;
    const key=page.querySelector('#travel-key');
    if(key)key.textContent='';
    page.onsubmit=null;
    page.replaceChildren();
  }
  function dispose(){
    if(listeners.signal.aborted)return;
    listeners.abort();watch.disconnect();
    clearPage();forget();
  }
  function leave(){
    const visible=live(page);
    dispose();
    if(visible)closeSheet();
  }
  function screen(title,body,submit){
    clearPage();
    sheet(title,'<form id="travel" class="stack" autocomplete="off">'+body+'</form>');
    const form=page=$('travel');
    const gate=form.querySelector('input[type=checkbox]');
    const action=form.querySelector('button[type=submit]');
    if(gate){
      action.disabled=true;
      gate.onchange=()=>{action.disabled=!gate.checked||!!form.dataset.busy;};
    }
    form.onsubmit=async e=>{
      e.preventDefault();
      if(!submit||!live(form)||form.dataset.busy||gate&&!gate.checked)return;
      $('problem').hidden=true;
      form.dataset.busy='1';
      form.setAttribute('aria-busy','true');
      action.disabled=true;
      const inputs=form.querySelectorAll('input');
      for(const field of inputs)field.disabled=true;
      try{await submit(form);}
      catch(err){if(live(form))fail(err);}
      finally{
        if(live(form)){
          delete form.dataset.busy;
          form.removeAttribute('aria-busy');
          for(const field of inputs)field.disabled=false;
          action.disabled=!!gate&&!gate.checked;
        }
      }
    };
    $('sheet-title').tabIndex=-1;
    $('sheet-title').focus({preventScroll:true});
  }
  function checkOption(){
    const form=page;
    $('travel-check').onclick=()=>{if(live(form)&&!form.dataset.busy)chooseFile();};
  }
  function offer(){
    screen('Back up this profile',
      '<p>Save an encrypted file of your identity, contacts, groups and posts. Keep the recovery key somewhere separate.</p>'+
      '<p class="sub">Drafts, connections, appearance and copy reports stay out of the file. Each backup has its own key.</p>'+
      notice+
      '<label class="row"><input type="checkbox" id="travel-consent" required>I’m somewhere private and ready to save a key.</label>'+
      '<button type="submit" class="primary" id="travel-create">Create backup</button>'+
      '<button type="button" class="secondary" id="travel-check">Check a saved backup</button>'+quiet(),async form=>{
        const copy=await owner.backupProfile();
        if(!live(form)){copy.bytes.fill(0);return;}
        bytes=copy.bytes;
        screen('Save your recovery key',
          '<p>Write this key down or save it in a password manager. Keep it separate from the backup file. You’ll see it only here.</p>'+
          '<pre id="travel-key" tabindex="0" dir="ltr" class="pair-code"></pre>'+
          '<label class="row"><input type="checkbox" id="travel-saved" required>I saved this key somewhere safe.</label>'+
          '<button type="submit" class="primary" id="travel-download">Download encrypted file</button>'+quiet(),download);
        $('travel-key').textContent=copy.key;
      });
    checkOption();
  }
  function download(){
    const link=document.createElement('a');
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
    link.href=url;link.download='The-Forum-Profile.forum';
    document.body.append(link);
    try{link.click();}
    finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);}
    screen('Check your backup',
      '<p>Look for <b class="break">The-Forum-Profile.forum</b> in your downloads. Before moving, check that the file opens with the key you saved.</p>'+
      '<p class="sub">Your current profile stays here. To move, close the original app and choose <b>Restore a profile</b> in an unused browser you trust.</p>'+
      '<button type="button" class="primary" id="travel-check">Check this backup</button>'+
      '<button type="submit" class="secondary">Download again</button>'+button('close','Done','link'),download);
    checkOption();
  }
  function chooseFile(){
    forget();
    screen(backingUp?'Check a saved backup':'Restore a profile',
      (backingUp?'<p>Verify a backup of this profile without changing any messages.</p>':
        '<p>Only open your own backup in an app you trust. You’ll see the profile before deciding whether to restore it.</p>'+notice)+
      '<label>Encrypted backup file<input type="file" id="travel-file" accept=".forum,application/octet-stream" required></label>'+
      '<label>Recovery key<input type="password" id="travel-secret" dir="ltr" spellcheck="false" autocapitalize="off" autocomplete="off" required></label>'+
      '<p class="sub">Use the key you saved with this backup. The Forum can’t recover a lost key.</p>'+
      '<button type="submit" class="primary" id="travel-review">'+(backingUp?'Check backup':'Review profile')+'</button>'+quiet(),async form=>{
        const file=$('travel-file').files[0],key=$('travel-secret').value;
        if(!file||!file.size||file.size>16*1024*1024)throw Error('Choose a complete profile backup up to 16 MiB.');
        const data=new Uint8Array(await file.arrayBuffer());
        if(!live(form)){data.fill(0);return;}
        bytes=data;
        try{
          const info=await owner.reviewProfile(data,key);
          if(!live(form))return;
          if(info.canRestore===backingUp)throw Error('This browser profile changed. Reopen the app to check it.');
          if(backingUp)forget();
          else{secret=key;review=info;}
          previewBackup(info);
        }catch(err){if(live(form))forget();throw err;}
      });
  }
  function previewBackup(info){
    const count=(n,label)=>n+' '+label+(n===1?'':'s');
    const summary='<div id="travel-summary" class="stack tight break"><h3><bdi>'+esc(info.name)+'</bdi></h3>'+
      '<p>'+count(info.contacts,'contact')+' · '+count(info.groups,'group')+' · '+count(info.posts,'post')+'</p>'+
      (info.pending||info.dismissed?'<p class="sub">'+info.pending+' pending · '+info.dismissed+' left or dismissed</p>':'')+
      '<p class="sub">Saved '+esc(new Date(info.created).toLocaleString())+'</p>'+
      '<p class="sub">Profile fingerprint</p><div class="pair-code" dir="ltr">'+shortKey(info.id)+'</div></div>';
    if(backingUp){
      screen('Backup verified',summary+'<p>The key opened a backup of this profile. Nothing changed on this device.</p>'+
        button('close','Done','primary'));
      return;
    }
    screen('Restore this profile?',summary+
      '<p>Check the name, fingerprint and date. An older file may bring back groups you left later. Newer posts may be missing.</p>'+
      '<p class="notice">This restores a separate copy of your identity. It won’t link the devices or disable the original. Keep only one copy in use.</p>'+
      '<label class="row"><input type="checkbox" id="travel-confirm" required>This is my backup and I’ve stopped using the original.</label>'+
      '<button type="submit" class="primary" id="travel-install">Restore this profile</button>'+quiet(),async form=>{
        // Never show registration or offer to install again after commit.
        // Reopening can take time on a device with a long conversation.
        function saved(){
          leave();
          if(owner!==book||mode!=='web')return;
          mode='restoring';incoming=null;
          welcome('<h1 id="travel-saved-title" tabindex="-1">Profile saved</h1>'+
            '<p id="travel-status" role="status">Opening your conversations… If this takes too long, reopen The Forum.</p>'+
            '<button type="button" id="travel-reopen" class="primary">Reopen The Forum</button>');
          $('travel-reopen').onclick=()=>location.reload();
          $('travel-saved-title').focus();
        }
        try{await owner.restoreProfile(bytes,secret,review,saved);}
        catch(err){
          if(owner===book&&mode==='restoring'&&$('travel-status'))
            $('travel-status').textContent='Your profile is saved on this device. Reopen The Forum to finish.';
          else if(live(form)){chooseFile();fail(err);}
          return;
        }
        if(owner!==book||mode!=='restoring')return;
        mode='web';profile=owner.self();
        showBook();toast('Profile restored. Reconnect when you’re ready.');
      });
  }
  watch.observe($('sheet-body'),{childList:true});
  watch.observe(dialog,{attributes:true,attributeFilter:['open']});
  const options={signal:listeners.signal,capture:true};
  for(const event of ['pagehide','popstate','hashchange'])window.addEventListener(event,leave,options);
  dialog.addEventListener('cancel',dispose,options);
  if(backingUp)offer();else chooseFile();
}
