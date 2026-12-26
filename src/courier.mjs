// Transport framing for offline contact cards and sealed updates.
// Check words detect damage. Only the recipient can authenticate an update.
const frameMax=4096, payloadMax=2097152, inputMax=4194304;
const payloadOK=s=>s.length<=payloadMax&&/^CR[CP]2\.[\w-]+$/.test(s);
async function courierHash(s,n){
  const d=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));
  return btoa(String.fromCharCode(...new Uint8Array(d,0,n))).replaceAll('+','-').replaceAll('/','_');
}
const base36=n=>n.toString(36).padStart(3,'0');
export async function splitForCarrier(code,width=160){
  if(typeof code!=='string'||!payloadOK(code))throw Error('Select one signed contact card or encrypted update.');
  if(!Number.isInteger(width)||width<64||width>2048)throw Error('Choose a line length between 64 and 2048.');
  // R2. + 16 + . + 3 + . + 3 + . + 8 + . = 37 bytes
  const capacity=width-37, count=Math.ceil(code.length/capacity);
  if(count>frameMax)throw Error('Too many parts. Choose fewer messages or a wider connection.');
  const id=await courierHash(code,12),parts=[];
  for(let start=0;start<count;start+=64){
    const page=Array.from({length:Math.min(64,count-start)},async(_,offset)=>{
      const i=start+offset;
      const head='R2.'+id+'.'+base36(i+1)+'.'+base36(count)+'.';
      const data=code.slice(i*capacity,(i+1)*capacity);
      return head+await courierHash(head+data,6)+'.'+data;
    });
    parts.push(...await Promise.all(page));
  }
  return parts;
}
export async function collectFrames(text,previous=[]){
  if(typeof text!=='string'||text.length>inputMax||previous.length>frameMax)throw Error('Choose a smaller transfer.');
  const incoming=text.split(/\r?\n/,3*frameMax+1);
  if(incoming.length>3*frameMax)throw Error('Too many lines. Send them in smaller batches.');
  let total=0,id='',corrupt=0,duplicates=0,bytes=0;
  const rows=new Map();
  for(const raw of [...previous,...incoming]){
    const line=raw.trim();if(!line)continue;
    const m=line.length<=2048&&/^R2\.([\w-]{16})\.([0-9a-z]{3})\.([0-9a-z]{3})\.([\w-]{8})\.([\w.-]+)$/.exec(line);
    if(!m){corrupt++;continue;}
    const [,transfer,index,num,check,data]=m;
    const idx=parseInt(index,36),count=parseInt(num,36);
    if(!idx||idx>count||count>frameMax||check!==await courierHash(line.slice(0,28)+data,6)){
      corrupt++;continue;
    }
    if(id&&(transfer!==id||total!==count))throw Error('These parts belong to different updates. Open one update at a time.');
    id=transfer;total=count;
    if(rows.has(idx)){
      if(rows.get(idx).line!==line)throw Error('Conflicting copies of a part. Ask for a fresh transfer.');
      duplicates++;continue;
    }
    bytes+=data.length;
    if(bytes>payloadMax)throw Error('This transfer is too large.');
    rows.set(idx,{line,data});
  }
  if(!rows.size)throw Error('No intact parts. Ask for another copy.');
  const frames=[],missing=[],data=[];
  for(let i=1;i<=total;i++){
    const r=rows.get(i);
    if(!r){missing.push(i);continue;}
    frames.push(r.line);data.push(r.data);
  }
  let code=null;
  if(!missing.length){
    code=data.join('');
    if(!payloadOK(code)||await courierHash(code,12)!==id)throw Error('Parts do not reconstruct the original. Ask for a fresh transfer.');
  }
  return {code,id,total,frames,missing,corrupt,duplicates};
}
