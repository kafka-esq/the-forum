// A returning pair can agree on who goes first without a presence service.
// Compare canonical, case-sensitive public IDs using the same order everywhere.
// The order has no effect on permissions or message direction.
function moreWays(){
  const id=current()?.peer;
  if(!id||mode!=='web')return;
  sheet('More ways to connect','<p class="break">With '+esc(person(id))+' on the same Wi-Fi, one of you can send an invitation.</p>'+
    button('reconnect','Send an invitation','secondary','share')+
    button('receive','Open an invitation','secondary','arrive')+
    '<p class="break">At different times or without Wi-Fi, pass a file privately. Each file updates one device.</p>'+
    button('pack','Send encrypted file','secondary','lock',id)+button('receive','Open their file','secondary','folder'));
}
function activeMeeting(p){
  return p?.together&&p===pairing&&!p.cancelled&&dialog.open&&mode==='web';
}
function cancelMeeting(){
  if(pairing?.together)dropPair(pairing);
}
dialog.addEventListener('close',()=>{if(!dialog.open)cancelMeeting();});
window.addEventListener('pagehide',()=>{
  if(pairing?.together){cancelMeeting();closeSheet();}
});
async function together(expected){
  if(mode!=='web'||!expected||expected!==current()?.peer||links.has(expected))return;
  if(pairing?.together&&!dialog.open)cancelMeeting();
  if(pairing)return choosePair(expected,true);
  const pinned=book.contacts().find(c=>c.id===expected);
  if(!pinned)throw Error('Open a saved contact first.');
  const p=startPair(expected);
  p.together=true;
  p.first=profile.id<expected;
  sheet('Connect with '+person(expected),'<p>Preparing this device…</p>'+meetingStop());
  p.deadline=setTimeout(()=>{
    if(p!==pairing)return;
    dropPair(p);
    if(dialog.open)meetingFailed(p);
  },15*60*1000);
  try{
    await book.checkSaved(expected,pinned);
    if(!activeMeeting(p))return;
    if(p.first)p.code=await p.host.offer(profile);
    if(activeMeeting(p))meetingSheet(p);
  }catch(e){
    if(activeMeeting(p)){dropPair(p);meetingFailed(p,e.message);}
  }
}
const meetingStop=()=>button('cancel-pair','Cancel','link');
function meetingFailed(p,reason){
  sheet('Connection ended','<p>'+esc(reason||'Try again with both screens open on the same Wi-Fi. Some networks block direct connections.')+'</p>'+
    button('together','Try again','primary','refresh',p.expected)+
    button('pack','Send an encrypted file','secondary','folder',p.expected));
}
function meetingSheet(p){
  const name='<bdi>'+esc(person(p.expected))+'</bdi>';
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
  sheet('Connect with '+person(p.expected),'<p class="break">'+intro+'</p>'+
    (send?'<div id="together-qr">'+window.handoff.panel('together')+'</div>':'')+
    '<p class="sub">Codes share your name and local network details. This link syncs only after you both confirm.</p>'+
    (receive?button('together-scan',p.first?'Scan their reply':'Scan their code','primary','qr'):'')+
    details+meetingStop());
  const title=$('sheet-title');
  title.tabIndex=-1;title.focus({preventScroll:true});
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
    const remote=await readDirect(code);
    if(!ready())return;
    if(remote.type!==(p.first?'answer':'offer'))
      throw Error(p.first?'Scan the reply on their screen.':'Scan the first code on their screen.');
    await book.checkSaved(p.expected,remote.profile);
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
