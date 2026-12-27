// Optional, single-process WebRTC rendezvous and opt-in encrypted relay.
// Nothing is written to disk and this service never dials a peer.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const site = fileURLToPath(new URL('../web/', import.meta.url));
const built = fileURLToPath(new URL('../dist/web/', import.meta.url));
const feature = '<meta name="forum-meet" content="1">';
const relayFeature = '<meta name="forum-relay" content="1">';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// Serve an immutable snapshot of the browser shell, never the kit directory.
// Keep the manifest order and release calculation in sync with build.mjs.
function assets(root,relay) {
  const read = name => {
    const path = join(root,name);
    if (!lstatSync(path).isFile()) throw Error('Use regular files in the browser build.');
    return readFileSync(path);
  };
  const types = {html:'text/html', png:'image/png', webmanifest:'application/manifest+json', js:'text/javascript'};
  const files = ['index.html','Memory-Lab.html','Governance-Lab.html','app.webmanifest',
    'icon-192.png','icon-512.png','apple-touch-icon.png','Common-Room.html'];
  const entries = new Map();
  function add(name, bytes) {
    entries.set('/'+name, {type:types[name.split('.').pop()], bytes});
  }
  const manifest = files.map(name=>{
    let bytes = read(name);
    if (name==='index.html') {
      const html = bytes.toString();
      if (!html.includes('<head>') || html.includes(feature) || html.includes(relayFeature))
        throw Error('Use the original browser build.');
      bytes = Buffer.from(html.replace('<head>', '<head>'+feature+(relay?relayFeature:'')));
    }
    add(name, bytes);
    return [name,digest(bytes)];
  });
  const worker = read('sw.js').toString();
  const paths = JSON.stringify(['./',...files.map(name=>'./'+name)]);
  const marker = /^const release = 'browser-[a-f0-9]{64}';\nconst files = (\[.*\]);$/m;
  if (worker.match(marker)?.[1] !== paths) throw Error('Choose a complete browser build.');
  const template = worker.replace(marker,'/* generated shell */');
  const version = 'browser-'+digest(JSON.stringify([template,manifest]));
  add('sw.js',Buffer.from(worker.replace(marker,"const release = '"+version+"';\nconst files = "+paths+";")));
  entries.set('/',entries.get('/index.html'));
  return entries;
}

function canonical(value,min,max=min) {
  if (typeof value!=='string' || !/^[A-Za-z0-9_-]+$/.test(value)) return false;
  const bytes = Buffer.from(value,'base64url');
  return bytes.length>=min && bytes.length<=max && bytes.toString('base64url')===value;
}

function parse(bytes,maxPacket) {
  const text = bytes.toString();
  // These three scalar values contain no quotes, escapes or nested objects.
  if (text.split('"',12).length!==11 || text.includes('\\') || !/"side"\s*:\s*[01]\s*[,}]/.test(text)) return;
  const row = JSON.parse(text);
  if (row && Object.keys(row).length===3 && canonical(row.slot,32) &&
      (row.side===0 || row.side===1) && canonical(row.data,72,maxPacket)) return row;
}

export async function openMeeting({port=8092,base='',root=existsSync(site)?site:built,relay=false,
                                   waitMs=20000,maxWaiting=256,maxPerIp=64}={}) {
  if (!Number.isInteger(port)||port<0||port>65535) throw Error('Choose a valid port.');
  if (typeof relay!=='boolean') throw Error('Use a boolean relay option.');
  if (base) {
    const url = new URL(base);
    if (base!==url.origin || url.protocol!=='https:') throw Error('Use an exact HTTPS origin without a trailing slash.');
  }
  if (![waitMs,maxWaiting,maxPerIp].every(n=>Number.isSafeInteger(n)&&n>0) || waitMs>20000)
    throw Error('Choose positive limits and a wait of at most 20 seconds.');
  const pages = assets(root,relay), slots = new Map(), counts = new Map();
  let address,host,stopping;
  function meet(route,{slot,side,data},ip,res) {
    if (res.destroyed) return;
    // Both routes share the same capacity limits but can never match each other.
    const key=route+':'+slot;
    let peer = slots.get(key);
    if (peer && (peer.res.destroyed || performance.now()>=peer.expires)) {
      peer.end(204);
      peer = null;
    }
    if (peer) {
      if (peer.side===side) { res.writeHead(409).end(); return; }
      peer.end(200,data);
      res.writeHead(200).end(JSON.stringify({data:peer.data}));
      return;
    }
    const count = counts.get(ip)||0;
    if (count>=maxPerIp || slots.size>=maxWaiting) { res.writeHead(429).end(); return; }
    counts.set(ip,count+1);
    const timer = setTimeout(()=>end(204),waitMs);
    function end(status,other) {
      clearTimeout(timer);
      res.off('close',cancel);
      slots.delete(key);
      const remaining = counts.get(ip)-1;
      if (remaining) counts.set(ip,remaining);
      else counts.delete(ip);
      if (!res.destroyed) res.writeHead(status).end(status===200?JSON.stringify({data:other}):undefined);
    }
    const cancel = ()=>end(204);
    res.once('close',cancel);
    slots.set(key,{side,data,res,end,expires:performance.now()+waitMs});
  }
  const server = createServer({requestTimeout:10000,headersTimeout:8000,connectionsCheckingInterval:1000,
    joinDuplicateHeaders:true},(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Content-Security-Policy',"frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
    const {method,headers,url} = req;
    const deny = status=>res.writeHead(status,{'Connection':'close'}).end();
    if (stopping) return deny(503);
    if (headers.host!==host || (headers.origin!==undefined && headers.origin!==address)) return deny(403);
    if (method==='GET' && pages.has(url)) {
      const {bytes,type}=pages.get(url);
      res.writeHead(200,{'Content-Type':type});
      return res.end(bytes);
    }
    const forwarding=relay && url==='/relay';
    if (method!=='POST'||(url!=='/meet'&&!forwarding)) return deny(404);
    if (headers.origin!==address || ['cookie','authorization','proxy-authorization'].some(k=>k in headers))
      return deny(403);
    if (headers['content-type']!=='application/json' || 'content-encoding' in headers) return deny(415);
    const limit=forwarding?90000:45000;
    if (Number(headers['content-length'])>limit) return deny(413);
    res.setHeader('Content-Type','application/json');
    // Bound allocations even if a sender writes one byte per HTTP chunk.
    const body=Buffer.alloc(limit);
    let length=0;
    req.on('data',part=>{
      if (res.writableEnded) return;
      if (length+part.length>limit) return deny(413);
      length+=part.copy(body,length);
    });
    req.on('end',()=>{
      if (res.writableEnded || res.destroyed) return;
      if (stopping) return deny(503);
      let row;
      try { row=parse(body.subarray(0,length),forwarding?65576:32808); } catch {}
      if (!row) return deny(400);
      meet(url,row,req.socket.remoteAddress,res);
    });
  });
  server.maxConnections=maxWaiting+64;
  await new Promise((ok,fail)=>{
    server.once('error',fail);
    server.listen(port,'127.0.0.1',()=>{server.off('error',fail);ok();});
  });
  address=base||'http://127.0.0.1:'+server.address().port;
  host=new URL(address).host;
  function close() {
    if (!stopping) stopping = new Promise(done=>{
      for (const peer of slots.values()) peer.end(503);
      server.close(done);
      server.closeAllConnections();
    });
    return stopping;
  }
  return {server,address,close,pending:()=>slots.size};
}

if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const {PORT='8092',FORUM_ORIGIN:base,FORUM_WEB:root,FORUM_RELAY='0'} = process.env;
  if (!['0','1'].includes(FORUM_RELAY)) throw Error('Set FORUM_RELAY to 0 or 1.');
  const app = await openMeeting({port:Number(PORT),base,root,relay:FORUM_RELAY==='1'});
  console.log('Open '+app.address+'/');
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,app.close);
}
