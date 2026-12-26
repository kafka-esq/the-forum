// Records are a user-selected file transfer. Never fetch a name, expand a
// missing parent or pass the selected file to a peer or group.
function recordOption(e){
  return !e.private&&e.signature&&DESKTOP&&!localOnly?
    button('record','Keep a signed copy','secondary','folder',e.id):'';
}
function selectedRecord(id){
  const e=all.find(e=>e.id===id&&e.room===here);
  if(!e||!recordOption(e)||mode!=='desktop'||current()?.dm)
    throw Error('Open this group post again.');
  return e;
}
function canShareRecord(){
  try{
    const example=new File(['{}'],'The-Forum-Post.json',{type:'application/json'});
    return !!navigator.share&&navigator.canShare?.({files:[example]});
  }catch{return false;}
}
function recordReview(id){
  const e=selectedRecord(id);
  sheet('Keep a signed copy?', '<p id="record-preview" tabindex="-1" data-message-preview="'+esc(e.id)+'" class="break">Save just this post by <b>'+esc(person(e.author))+'</b> in a readable file. No report is filed.</p>'+
    '<p class="notice">Anyone with the file can read the text and see the author’s public key, time, space ID and any reply ID. Keep it private.</p>'+
    '<p class="sub">The file leaves out names, other messages and private keys. Check a copy later in Settings.</p>'+
    button('record-download','Download signed post','primary','folder',e.id)+
    (canShareRecord()?'<p class="sub">Or choose an app and recipient on this device. Anyone you share with can keep and forward the file.</p>'+
      button('record-share','Share signed file…','secondary','share',e.id):'')+
    button('close','Cancel','link'));
  $('record-preview').focus({preventScroll:true});
}
async function downloadRecord(id,share=false){
  const e=selectedRecord(id), panel=$('record-preview'), owner=profile.id, access=lock;
  if(!dialog.open||!panel)return;
  const file=await writeRecord(e);
  if(!dialog.open||panel!==$('record-preview')||panel.dataset.messagePreview!==id||owner!==profile?.id||access!==lock)return;
  if(selectedRecord(id).signature!==e.signature)throw Error('Reopen this post before saving it.');
  if(share){
    try{
      const files=[new File([file],'The-Forum-Post.json',{type:'application/json'})];
      if(!navigator.canShare?.({files}))throw Error();
      await navigator.share({files});
      if(dialog.open&&panel===$('record-preview'))closeSheet();
    }catch(e){
      if(e.name!=='AbortError'&&panel===$('record-preview')&&dialog.open)
        throw Error('Couldn’t open sharing on this device. You can download the file instead.');
    }
    return;
  }
  const url=URL.createObjectURL(new Blob([file],{type:'application/json'}));
  const a=document.createElement('a');
  a.href=url;a.download='The-Forum-Post.json';
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);
  closeSheet();
  toast('Look for the signed post in your downloads.');
}
function checkRecord(){
  sheet('Check a signed post',
    '<p>This browser checks one downloaded post here. It won’t send the file or add it to your conversations.</p>'+
    '<label>Signed post file<input id="record-file" type="file" accept=".json,application/json"></label>'+
    '<p id="record-status" role="status" class="sub">Choose a JSON file up to 16 KiB.</p>'+
    button('close','Cancel','link'));
  const input=$('record-file');
  input.onchange=()=>handle(async()=>{
    const file=input.files[0];
    if(!file)return;
    const active=()=>dialog.open&&input===$('record-file');
    $('problem').hidden=true;
    input.disabled=true;
    $('record-status').textContent='Checking on this device…';
    try{
      if(!file.size||file.size>recordLimit)throw Error('Choose a signed post file up to 16 KiB.');
      const verified=await readRecord(new Uint8Array(await file.arrayBuffer()));
      if(active())showRecord(verified);
    }catch(error){
      if(!active())return;
      input.value='';input.disabled=false;
      $('record-status').textContent='No post was opened.';
      throw error;
    }
  });
  input.focus();
}
function readableRecord(text){
  // Preserve the signed bytes. Make invisible direction overrides and
  // control characters explicit only in the reviewer's display.
  return esc(text.replace(/[\p{Bidi_Control}\p{Cc}\p{Cs}]/gu,c=>
    c==='\n'||c==='\t'?c:'⟦U+'+c.codePointAt(0).toString(16).toUpperCase().padStart(4,'0')+'⟧'));
}
function showRecord(e){
  const match=mode==='desktop'&&!localOnly&&all.some(p=>!p.private&&p.id===e.id&&p.signature===e.signature);
  sheet('Signature checked','<div id="record-result" class="stack tight">'+
    '<p role="status" tabindex="-1" id="record-valid">The signing key below matches the signed post.</p>'+
    '<p class="sub">'+(match?'This post also appears in your current group history.':'This file alone cannot establish who used the key or where the post appeared.')+'</p>'+
    '<p class="notice">The author supplies the time. Check the original conversation for context before acting.</p>'+
    '<details><summary>Show signed text</summary><pre dir="auto" class="break" id="record-text"><span>'+readableRecord(e.content)+'</span></pre>'+
    '<p class="sub">Direction controls and some invisible characters appear as character codes.</p></details>'+
    '<p>Signing key</p><code class="code" id="record-key">'+esc(e.author)+'</code>'+
    '<details><summary>Post details</summary><div class="stack tight"><p>Time supplied by the author</p><small class="break">'+esc(new Date(e.time).toISOString())+'</small>'+
    '<p>Space ID</p><code class="code" dir="auto">'+readableRecord(e.room)+'</code>'+
    '<p>Post ID</p><code class="code">'+esc(e.id)+'</code>'+
    (e.parent?'<p>Reply to</p><code class="code">'+esc(e.parent)+'</code>':'')+'</div></details></div>'+
    button('close','Done','primary')+button('check-record','Check another file','link'));
  $('record-valid').focus({preventScroll:true});
}
dialog.addEventListener('close',()=>{
  if(!dialog.open&&($('record-result')||$('record-file')||$('record-preview')))$('sheet-body').replaceChildren();
});
