// A separate website forum. This process imports the signed event codec only.
// It has no capability for authorizing the desktop or reading its messages.
import { createServer } from 'node:http';
import { randomBytes, createPublicKey, verify, timingSafeEqual } from 'node:crypto';
import { readFileSync, existsSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { lockDevice } from '../src/device-lock.mjs';
import { verifyPost,relayDecode } from '../src/core.mjs';

const label=/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _.-]{0,31}$/u;
function origin(value) {
  const u=new URL(value);
  if(u.origin!==value || !(u.protocol==='https:'||u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname)))
    throw Error('Use an exact HTTPS origin without a trailing slash, or HTTP on localhost.');
  return u.origin;
}
export async function openBoard(options={}) {
  const release=await lockDevice(resolve(options.directory||'.board-data'),'board');
  try{
    const board=await startBoard(options);
    board.server.once('close',release);
    return board;
  }catch(error){
    await release();
    throw error;
  }
}

async function startBoard({directory,port=8090,base='',site='',title='Community board',publicAccess=false,follow=false,keys=[],limit=10000}={}) {
  if (!Number.isInteger(port)||port<0||port>65535||(!port&&base)) throw Error('Choose a valid port.');
  if(base)origin(base);
  if(site)origin(site);
  for(const key of keys)relayDecode(key,32);
  const dir=resolve(directory||'.board-data');
  mkdirSync(dir,{recursive:true,mode:0o700});
  const config=join(dir,'board.json'), journal=join(dir,'topics.jsonl');
  if(!existsSync(config)){
    if(existsSync(journal))throw Error('Missing board identity. Restore your board.json first.');
    const room='board-'+randomBytes(24).toString('base64url');
    writeFileSync(config,JSON.stringify({room,pass:randomBytes(18).toString('base64url')}),{mode:0o600,flag:'wx'});
  }
  const {room,pass}=JSON.parse(readFileSync(config,'utf8'));
  if(!/^board-[\w-]{32}$/.test(room)||!/^[\w-]{24}$/.test(pass))throw Error('Invalid board configuration.');
  const rows=[], posts=new Map(), allowed=new Set(keys);
  const denied=(message,status=400)=>{throw Object.assign(Error(message),{status});};
  const publish=publicAccess===true&&follow===true;
  function readPage(url){
    const after=Number(url.searchParams.get('after')||0);
    if(!Number.isSafeInteger(after)||after<0||after>rows.length)denied('Invalid cursor.');
    const page=rows.slice(after,after+100);
    return {room,title,publicAccess,restricted:!!allowed.size,posts:page,next:after+page.length,total:rows.length};
  }
  let needsSeparator=false, writeFailed=false, closing=false;
  async function add(row,writing=true){
    const {event,name,proof}=row;
    if(typeof name!=='string'||!label.test(name)||event?.room!==room)
      denied('Choose a valid name and board.');
    if(writing&&allowed.size&&!allowed.has(event.author))denied('This board accepts posts from approved keys only.',403);
    const checked=await verifyPost(event);
    const key=createPublicKey({format:'jwk', key:{kty:'OKP',crv:'Ed25519',x:checked.author}});
    const bytes=Buffer.from(JSON.stringify(['common-room.byline.v1',room,checked.id,name]));
    if(!verify(null,bytes,key,relayDecode(proof,64)))denied('Could not verify the name.');
    if(posts.has(checked.id))return posts.get(checked.id);
    if(checked.parent!==null&&!posts.has(checked.parent))denied('The original post is missing.');
    if(writing&&checked.time>Date.now()+300000)denied('Check the clock on this device.');
    if(writing&&rows.length>=limit)denied('Board storage is full. Ask the operator to archive it.',507);
    const saved={event:checked,name,proof};
    if(writing){
      if(closing || writeFailed)denied('Board writes are paused. Ask the operator to check storage.',503);
      try{
        appendFileSync(journal,(needsSeparator?'\n':'')+JSON.stringify(saved)+'\n',{mode:0o600,flush:true});
        needsSeparator=false;
      }catch{
        // A failed write may have left a partial row. Never append behind it.
        writeFailed=true;
        denied('Could not confirm storage. Ask the operator to check the journal.',503);
      }
    }
    posts.set(checked.id,saved);rows.push(saved);
    return saved;
  }
  if(existsSync(journal)){
    const source=readFileSync(journal,'utf8');
    for(const [i,line] of source.split('\n').entries()){
      if(!line)continue;
      let row;
      try{row=JSON.parse(line);}
      catch{throw Error('Unreadable board journal at line '+(i+1)+'. Preserve the original files and check your backup.');}
      await add(row,false);
    }
    needsSeparator=!!source&&!source.endsWith('\n');
  }
  const assets=new Map([['/',['index.html','text/html']],['/index.html',['index.html','text/html']],['/board.js',['board.js','text/javascript']],['/board.css',['board.css','text/css']],['/core.mjs',['../src/core.mjs','text/javascript']],['/example',['example.html','text/html']]]);
  const attempts=new Map();
  function admit(ip){
    const now=Date.now();
    for(const [k,row]of attempts)if(now>=row.end)attempts.delete(k);
    if(!attempts.has(ip))attempts.set(ip,{n:0,end:now+60000});
    if(++attempts.get(ip).n>100)denied('Please wait a minute before trying again.',429);
  }
  let address;
  const server=createServer({requestTimeout:12000,headersTimeout:10000},async(req,res)=>{
    res.setHeader('Content-Security-Policy',"default-src 'none'; base-uri 'none'; frame-ancestors 'self'"+(site?' '+site:'')+"; frame-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'none'");
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-DNS-Prefetch-Control','off');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    function json(status,body){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(body));}
    const {method,headers}=req,ip=req.socket.remoteAddress;
    try{
      if(headers.host!==new URL(address).host)denied('Wrong site.',403);
      const url=new URL(req.url,address);
      if(url.origin!==address)denied('Wrong site.',403);
      // The only cross-origin resource is an explicitly published, anonymous
      // read. No code, cookie or approval to embed can grant feed access.
      if(method==='GET'&&url.pathname==='/feed'){
        if(!publish)denied('Not found.',404);
        if('authorization' in headers||'cookie' in headers||'proxy-authorization' in headers)
          denied('Read this public feed without credentials.',403);
        const page=readPage(url);
        res.setHeader('Access-Control-Allow-Origin','*');
        return json(200,{...page,follow:true});
      }
      if(headers.origin&&headers.origin!==address)denied('Wrong site.',403);
      if(method==='GET'&&assets.has(url.pathname)){
        const [file,type]=assets.get(url.pathname);
        const bytes=readFileSync(new URL(file,import.meta.url));
        res.writeHead(200,{'Content-Type':type+'; charset=utf-8'});return res.end(bytes);
      }
      if(url.pathname!=='/posts'||!['GET','POST'].includes(method))denied('Not found.',404);
      if(!publicAccess){
        const actual=Buffer.from(headers.authorization||''),expected=Buffer.from('Bearer '+pass);
        if(actual.length!==expected.length||!timingSafeEqual(actual,expected)){admit(ip);denied('Enter the invitation code for this board.',401);}
      }
      if(method==='GET'){
        const page=readPage(url);
        // Earlier independent readers require the exact original JSON fields.
        if(publish)res.setHeader('X-Forum-Follow','yes');
        return json(200,page);
      }
      admit(ip);
      if(headers.origin!==address||headers['content-type']!=='application/json')denied('Use the same origin with JSON.',403);
      // Check the audience shown to the author against this server’s current policy.
      // Older clients carry a board code when they last saw invitation-only access.
      const expected=headers['x-forum-audience']??(headers.authorization?'invited':'public');
      if(expected!==(publicAccess?'public':'invited'))
        denied('The audience changed. Check who can read the board before posting.',409);
      const chunks=[];let n=0;
      for await(const chunk of req){
        n+=chunk.length;if(n>16384)denied('Post is too large.',413);chunks.push(chunk);
      }
      const row=await add(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      json(200,{id:row.event.id});
    }catch(e){
      if(!res.headersSent)json(e.status||400,{error:e.status?e.message:'Unable to accept this signed post. Check your message and try again.'});
    }
  });
  server.once('close',()=>{closing=true;});
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(port,'127.0.0.1',ok);});
  address=base||'http://127.0.0.1:'+server.address().port;
  return {room,pass,server,address};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const env=process.env;
  const board=await openBoard({directory:env.BOARD_DATA,port:Number(env.PORT||8090),base:env.BOARD_ORIGIN,
    site:env.BOARD_SITE,title:env.BOARD_TITLE,publicAccess:env.BOARD_OPEN==='yes',follow:env.BOARD_FOLLOW==='yes',
    keys:env.BOARD_KEYS?.split(',').filter(Boolean)});
  console.log('Open '+board.address+'/example');
  if(env.BOARD_OPEN!=='yes')console.log('Private board code (share only with invited people): '+board.pass);
}
