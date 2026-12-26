// Invitation handoff runs entirely on this device. Decode text and let the
// caller's normal signed invitation review decide whether it belongs here.
window.handoff=(()=>{
  let active;
  const by=id=>document.getElementById('handoff-'+id);
  const style=document.createElement('style');
  style.textContent=
    '#handoff{box-sizing:border-box;padding:20px;margin:auto;width:min(94vw,480px);max-height:94dvh;border:0;border-radius:22px;background:var(--panel,#fff);color:var(--ink,#183d34);box-shadow:0 16px 65px #09281f35}'+
    '#handoff::backdrop{background:#071a1877}#handoff [hidden]{display:none!important}'+
    '#handoff h2{font-size:1.28rem;line-height:1.3;margin:0}#handoff p{font-size:1rem;line-height:1.45;margin:12px 0}'+
    '#handoff :is(button,a){border:0;border-radius:14px;background:var(--accent,#166650);color:#fff;display:flex;align-items:center;justify-content:center;min-height:44px;padding:8px 14px;font:inherit;font-weight:600;text-decoration:none;cursor:pointer;text-align:center}'+
    '#handoff :is(button,a){background:#14604d}#handoff button:disabled{opacity:.5;cursor:auto}'+
    '#handoff .qh-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}'+
    '#handoff #handoff-close,#handoff #handoff-photo{background:#e4efe9;color:#154636}'+
    '#handoff :is(video,canvas){display:block;max-width:100%;height:auto;max-height:60dvh;object-fit:contain;margin:12px auto;border-radius:6px}'+
    '#handoff canvas{image-rendering:pixelated;width:round(down,min(100%,60dvh),var(--qr-grid))}#handoff :focus-visible{outline:3px solid #458ab6;outline-offset:3px}'+
    '#handoff-status{overflow-wrap:anywhere}#handoff-status:empty{display:none}';
  document.head.append(style);
  function open(title,content){
    active?.end();
    const el=document.createElement('dialog');
    el.id='handoff';el.setAttribute('aria-labelledby','handoff-title');
    el.innerHTML='<div class="qh-row"><h2 id="handoff-title"></h2><button type="button" id="handoff-close">Close</button></div>'+
      content+'<p id="handoff-status" role="status" aria-live="polite"></p>';
    document.body.append(el);
    by('title').textContent=title;
    const status=by('status');
    let ended=false;
    const view={el,cleanup:()=>{},say:s=>{if(status.textContent!==s)status.textContent=s;},end(){
      if(ended)return;
      ended=true;view.cleanup();el.close();el.remove();
      if(active===view)active=null;
    }};
    active=view;
    by('close').onclick=view.end;
    el.oncancel=e=>{e.preventDefault();view.end();};
    el.showModal();
    return view;
  }
  window.addEventListener('pagehide',()=>active?.end());
  const enc=new TextEncoder();
  const b64=u=>btoa(Array.from(u,x=>String.fromCharCode(x)).join('')).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const digest=async text=>b64(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(text)),0,12));
  async function frames(text,limit){
    if(!text||text.length>24000)throw Error('Share this larger invitation by file.');
    if(text.length<=limit&&/^[\x20-\x7e]+$/.test(text))return [text];
    // The QR encoder's default byte mode is not UTF-8. Carry Unicode as
    // unpadded base64url. The fingerprint also prevents mixing invitations.
    const encoded=b64(enc.encode(text));
    const size=Math.min(1400,Math.max(limit-32,Math.ceil(encoded.length/24)));
    const total=Math.ceil(encoded.length/size);
    if(total>24)throw Error('Use a file for this larger group.');
    const id=await digest(encoded);
    return Array.from({length:total},(_,i)=>'CRQ2.'+id+'.'+(i+1)+'.'+total+'.'+encoded.slice(i*size,(i+1)*size));
  }
  // Keep one renderer for a standalone handoff and an inline saved contact.
  const panel=prefix=>'<canvas hidden role="img" aria-label="Private QR code"></canvas>'+
    '<div class="qh-row" id="'+prefix+'-pager" hidden><button type="button" id="'+prefix+'-prev">Previous</button><span id="'+prefix+'-count" role="status"></span><button type="button" id="'+prefix+'-next">Next</button></div>';
  async function render(root,text,prefix){
    const canvas=root.querySelector('canvas'),control=id=>root.querySelector('#'+prefix+'-'+id);
    // Prefer at least two screen pixels per module on narrow displays.
    // Preserve the existing part size and count bounds on every device.
    const dpr=window.devicePixelRatio||1;
    const available=Math.min(root.clientWidth-(prefix==='handoff'?40:0),innerHeight*(prefix==='handoff'?0.60:0.48))*dpr;
    const group=await frames(text,available>=310?1500:available>=250?970:560);
    if(!canvas.isConnected||!root.contains(canvas))return;
    canvas.dataset.total=String(group.length);
    let index=0;
    function draw(){
      const qr=qrcode(0,'M');
      qr.addData(group[index],'Byte');qr.make();
      const n=qr.getModuleCount(),unit=6;
      canvas.width=canvas.height=(n+8)*unit;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle='black';
      for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))ctx.fillRect((x+4)*unit,(y+4)*unit,unit,unit);
      // A fractional grid introduced uneven dark stripes in screenshots.
      // Rounding keeps a whole number of physical pixels per QR module.
      canvas.style.setProperty('--qr-grid',(n+8)/dpr+'px');
      canvas.hidden=false;
      control('pager').hidden=group.length===1;
      control('prev').disabled=index===0;control('next').disabled=index+1===group.length;
      control('count').textContent=(index+1)+' of '+group.length;
    }
    control('prev').onclick=()=>{if(index>0){index--;draw();}};
    control('next').onclick=()=>{if(index+1<group.length){index++;draw();}};
    draw();
  }
  async function show(text,kind){
    const view=open('Share QR code','<p>On the other device, choose <b>Scan QR code</b> in The Forum. Show this only to the people you trust.</p>'+
      panel('handoff')+'<p>Prefer text? Close this window to copy, email or save the '+(kind==='card'?'card':kind==='reply'?'reply':'invitation')+'.</p>');
    try{await render(view.el,text,'handoff');}catch{view.say('This invitation is too large for a QR code. Close and share the file instead.');}
  }
  function email(text,kind){
    const title='Forum '+(kind==='card'?'card':kind==='reply'?'reply':'invitation');
    const url=body=>'mailto:?subject='+encodeURIComponent(title)+'&body='+encodeURIComponent(body);
    const direct=url('Open The Forum and review this '+title+'. Compare the code with me before accepting.\r\n\r\n'+text);
    const attach=direct.length>1800;
    const view=open('Email privately','<p>This may share names and local network details with your email provider and recipient. Choose the address carefully. You review and send the draft yourself.</p>'+
      (attach?'<p>This is too long for an email link. Save the file, then attach it to the draft yourself.</p><a id="handoff-save">Save file</a><br>':'')+
      '<a id="handoff-email">Open email draft</a><p>If your mail app does not open, go back and use Copy or Save.</p>');
    by('email').href=attach?url('Open the attached '+title+' file in The Forum. Compare the code with me before accepting.'):direct;
    if(attach){
      const file=by('save'),json=text.startsWith('{');
      const raw=json?text:text.split('#join=').at(-1);
      file.href=URL.createObjectURL(new Blob([raw],{type:json?'application/json':'text/plain'}));
      file.download=title.replaceAll(' ','-')+(json?'.json':'.txt');
      view.cleanup=()=>URL.revokeObjectURL(file.href);
    }
  }
  function scan(accept,device=false,together=false){
    const view=open('Scan QR code','<p>'+(device?'Scan the link on your own computer.':together?'Scan the code on your contact’s screen.':'Read a Forum invitation, reply or contact card.')+' Images stay on this device.</p>'+
      '<video muted playsinline hidden></video>'+
      '<div class="qh-row"><button type="button" id="handoff-camera">Use camera</button>'+
      '<button type="button" id="handoff-photo">Choose image</button></div>'+
      '<input hidden type="file" accept="image/png,image/jpeg,image/webp" id="handoff-file">');
    const video=view.el.querySelector('video'),photo=by('file'),camera=by('camera');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
    let stream,timer,epoch=0,group='',total=0,busy=false;
    const parts=new Map();
    function stop(){
      epoch++;clearTimeout(timer);
      stream?.getTracks().forEach(t=>t.stop());stream=null;
      video.srcObject=null;video.hidden=true;camera.disabled=false;camera.textContent='Use camera';
    }
    const visibility=()=>{if(document.hidden)stop();};
    document.addEventListener('visibilitychange',visibility);
    view.cleanup=()=>{stop();document.removeEventListener('visibilitychange',visibility);};
    async function read(code){
      if(!code||active!==view||busy)return;
      busy=true;
      try{
        if(code.startsWith('CRQ2.')){
          const m=/^CRQ2\.([\w-]{16})\.([1-9]\d?)\.([1-9]\d?)\.([\w-]{1,1400})$/.exec(code);
          if(!m||+m[2]>+m[3]||+m[3]>24)throw Error();
          const [,id,num,count,data]=m;
          if(group&&(id!==group||+count!==total))return view.say('This belongs to another invitation. Close and start again to switch.');
          group=id;total=+count;
          if(parts.has(+num)&&parts.get(+num)!==data)throw Error();
          parts.set(+num,data);
          const list=Array.from({length:total},(_,i)=>i+1);
          if(parts.size<total)return view.say('Read '+parts.size+' of '+total+'. Show code '+list.find(i=>!parts.has(i))+' next.');
          const raw=list.map(i=>parts.get(i)).join('');
          if(await digest(raw)!==group)throw Error();
          code=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(raw.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0)));
        }else if(group)return view.say('Finish the current invitation or close to start again.');
        if(active!==view)return;
        // Never navigate to a scanned URL. Only hand text to the normal review.
        if(device?!/^https:\/\/[^\s#]+\/#link=[\w-]{43}$/.test(code):!/^(?:CRC?2\.|https:\/\/[^\s#]+#join=CR2\.|\{)/.test(code))throw Error();
        view.end();
        await accept(code);
      }catch{view.say('This code could not be read. Try a Forum code or use the file.');}
      finally{busy=false;}
    }
    function decode(image,w,h){
      const scale=Math.min(1,1280/Math.max(w,h));
      canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
      return jsQR(pixels.data,pixels.width,pixels.height,{inversionAttempts:'dontInvert'})?.data;
    }
    async function frame(){
      if(active!==view||!stream)return;
      try{if(video.readyState>=2&&video.videoWidth)await read(decode(video,video.videoWidth,video.videoHeight));}
      catch{view.say('Move the code into better light or choose a saved image.');}
      if(active===view&&stream)timer=setTimeout(frame,250);
    }
    camera.onclick=async()=>{
      if(stream){stop();return;}
      const now=++epoch;camera.disabled=true;
      try{
        const got=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280}},audio:false});
        if(active!==view||now!==epoch){got.getTracks().forEach(t=>t.stop());return;}
        stream=got;video.srcObject=got;video.hidden=false;await video.play();
        if(now!==epoch)return;
        camera.disabled=false;camera.textContent='Stop camera';view.say('Fit the entire square in the frame.');frame();
      }catch{if(now===epoch){stop();view.say('Camera unavailable. Choose a photo, or go back to paste or open a file.');}}
    };
    by('photo').onclick=()=>photo.click();
    photo.onchange=async()=>{
      const file=photo.files[0];photo.value='';if(!file)return;
      stop();let bitmap;
      try{
        if(file.size>12*1024*1024||!/^image\/(png|jpeg|webp)$/.test(file.type))throw Error();
        bitmap=await createImageBitmap(file);
        const code=decode(bitmap,bitmap.width,bitmap.height);
        if(!code)throw Error();
        await read(code);
      }catch{view.say('No readable code. Choose a clear PNG, JPEG or WebP under 12 MB.');}
      finally{bitmap?.close();}
    };
    return view.end;
  }
  return Object.freeze({show,email,scan,panel,render});
})();
