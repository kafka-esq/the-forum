// A browser with a linked session uses the same shell, peer API and identity.
// Management stays on the original computer. No signing key crosses this boundary.
const companion=location.protocol==='https:';
let linkScreen=0;
function stopLinkView(){
  ++linkScreen;
  // Closed dialogs stay in the DOM. Remove any old image, URL and approval.
  if($('sheet-body').querySelector('[data-link-panel]'))$('sheet-body').replaceChildren();
}
dialog.addEventListener('close',stopLinkView);
function linkSheet(title,content){
  sheet(title,'<div data-link-panel class="stack">'+content+'</div>');
}
function lockedLinked(){
  hideDesktop();
  welcome('<h1 id="locked-linked">Open your group</h1><p>On your computer, open Settings → Linked devices. Scan a fresh code with this device’s camera. Keep your computer running while you’re connected.</p>'+
    (savedSnapshot()?button('offline-copy','Read saved rooms','secondary','folder'):''));
}
const linkCode=code=>'<div class="pair-code" id="link-code" dir="ltr">'+esc(code)+'</div>';
const expiresAt=time=>new Date(time).toLocaleString(undefined,{hour:'numeric',minute:'2-digit',day:'numeric',month:'short'});
async function manageDevices(){
  const turn=++linkScreen;
  const {sessions,pending,approved}=await api('devices',{action:'list'});
  if(turn!==linkScreen)return;
  if(pending)return confirmDevice(pending,sessions);
  const max=data.deviceLimit;
  const full=max!==null&&sessions.length+1>=max;
  linkSheet('Linked devices','<p class="break">Use '+esc(profile.name)+' on another screen. Both screens share messages, decisions and one vote. Keep this computer running.</p>'+
    (full?'<p class="notice">Session limit reached. End a link to free a place.</p>':button('link-new','Link a device','primary','add'))+
    '<p class="sub">This computer'+(max===null?'':' · '+(sessions.length+1)+' of '+max+' sessions used')+'</p>'+
    (approved?'<p>Approved. Waiting for the other screen to connect.</p>'+sessionRows([approved]):'')+
    (sessions.length?sessionRows(sessions):approved?'':'<p>No other devices linked.</p>')+
    '<p class="sub">Links end after 12 hours or when the peer restarts. Ending a link stops new access. Copies already saved on the other device may remain.</p>');
}
function sessionRows(sessions){
  return sessions.map(s=>'<div class="row spread"><div class="fill"><b>Link '+esc(s.code)+'</b><p class="sub">Until '+esc(expiresAt(s.expires))+'</p></div>'+button('link-revoke','End link','danger','',s.id)+'</div>').join('');
}
function confirmDevice(p,sessions){
  ++linkScreen;
  linkSheet('Is this your device?','<p>Compare all six digits on both screens.</p>'+linkCode(p.code)+
    '<p class="notice">Approving lets this device read private messages, post, vote and change group settings as you. Only approve your own device.</p>'+
    button('link-approve','Codes match · Approve','primary','check',p.id)+button('link-deny','Decline','secondary','close',p.id)+sessionRows(sessions));
}
async function newDevice(){
  const turn=++linkScreen;
  const {url,expires}=await api('devices',{action:'invite'});
  if(turn!==linkScreen||!dialog.open)return;
  linkSheet('Scan with your device','<p>Use the camera on your other device. Keep this code private. It expires in two minutes.</p>'+
    '<canvas id="link-qr" width="260" height="260" role="img" aria-label="One-time device link" style="width:min(100%,260px);height:auto;margin:auto;image-rendering:pixelated"></canvas>'+
    '<details><summary>Use a link instead</summary><label>Private link<input id="link-url" readonly autocomplete="off" spellcheck="false"></label></details>'+
    '<p class="sub">Both screens need to reach your private network. Stop if you see a certificate warning.</p>'+button('link-cancel','Cancel','secondary'));
  $('link-url').value=url;
  $('link-url').onclick=e=>e.currentTarget.select();
  const qr=qrcode(0,'M');qr.addData(url,'Byte');qr.make();
  const n=qr.getModuleCount(),unit=7,canvas=$('link-qr');
  canvas.width=canvas.height=(n+8)*unit;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='black';
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))ctx.fillRect((x+4)*unit,(y+4)*unit,unit,unit);
  while(turn===linkScreen&&dialog.open&&$('link-qr')){
    await new Promise(done=>setTimeout(done,800));
    if(turn!==linkScreen||!dialog.open||!$('link-qr'))return;
    const {pending,sessions}=await api('devices',{action:'list'});
    if(turn!==linkScreen||!dialog.open||!$('link-qr'))return;
    if(pending)return confirmDevice(pending,sessions);
    if(Date.now()>=expires)return linkSheet('Code expired',button('link-new','Create another code','primary','refresh'));
  }
}
async function decideLink(action,id){
  ++linkScreen;
  await api('devices',id?{action,id}:{action});
  if(action==='approve'){closeSheet();toast('Approved. Finish linking on the other device.');return;}
  return manageDevices();
}
let ticket='';
function beginLink(fragment){
  if(!companion||!/^#link=[\w-]{43}$/.test(fragment))return lockedLinked();
  if(lock)return toast('This tab is already linked. End that link first.');
  ticket=fragment.slice(6);
  welcome('<h1>Link this device?</h1><p>Continue only if you opened this code on your own computer. You’ll have access to the same group, private messages and vote for up to 12 hours.</p>'+
    '<p class="sub break">Check the address on the computer<br>'+esc(location.origin)+'</p>'+
    button('link-request','Request access','primary','lock')+button('link-stop','Cancel','secondary'));
}
async function requestLink(){
  const turn=++linkScreen;
  const code=ticket;ticket='';
  try{
    const pending=await api('link',{action:'request',ticket:code});
    if(turn!==linkScreen)return;
    welcome('<h1>Check your computer</h1><p>Only approve if the numbers match on both screens.</p>'+linkCode(pending.code)+
      '<p class="sub" role="status">Waiting for approval…</p>'+button('link-stop','Cancel','secondary'));
    while(turn===linkScreen){
      await new Promise(done=>setTimeout(done,800));
      if(turn!==linkScreen)return;
      const result=await api('link',{action:'claim',proof:pending.proof});
      if(turn!==linkScreen)return;
      if(result.waiting)continue;
      if(!/^[\w-]{43}$/.test(result.token))throw Error('Invalid response.');
      lock=result.token;
      await refreshDesktop();
      return;
    }
  }catch(e){
    if(turn===linkScreen){lockedLinked();fail(e);}
  }
}
async function leaveLink(){
  await api('unlink',{});
  lockedLinked();
}
