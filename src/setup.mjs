import { handoffSource } from './handoff.mjs';
import { recoveryRequest } from './recovery.mjs';
// One-shot, loopback-only setup. A backup can only cross as an encrypted
// archive. The running peer gets a separate port and capability.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { checkCard } from './invitations.mjs';

function privateAddresses() {
  let interfaces;
  // Some sandboxed processes can bind loopback but cannot enumerate adapters.
  try { interfaces=networkInterfaces(); } catch { interfaces={}; }
  const addresses=Object.values(interfaces).flat()
    .filter(a=>a.family==='IPv4'&&!a.internal).map(a=>a.address)
    .filter(a=>/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(a));
  return [...new Set([...addresses,'127.0.0.1'])];
}

export async function runSetup({setup,tcp,webPort,open,onReady,recovery}) {
  const key=randomBytes(32).toString('base64url');
  const page=readFileSync(new URL('./setup.html',import.meta.url),'utf8').replace('<script type="module">',()=>'<script>'+handoffSource()+'</script><script type="module">');
  let origin, busy=false, opened=false, finish;
  const ready=new Promise(resolve=>{finish=resolve;});
  function snapshot() {
    const {self,contacts}=setup.current();
    return {self,contacts:contacts.map(({name,id})=>({name,id})),addresses:privateAddresses(),tcp,canQuit:!!onReady,
      ...recovery?.options({self,contacts})};
  }
  const server=createServer({requestTimeout:15000,headersTimeout:10000},async(req,res)=>{
    const headers=req.headers;
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('X-Content-Type-Options','nosniff');
    function reply(status,data) {
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(data));
    }
    const fail=(status,error)=>reply(status,{error});
    if('http://'+headers.host!==origin || (headers.origin!==undefined && headers.origin!==origin))
      return fail(403,'Use the setup link from your terminal.');
    if(req.method==='GET' && req.url==='/'){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(page);
    }
    const archive=recovery&&recoveryRequest(req.url);
    if((req.url!=='/setup'&&!archive)||req.method!=='POST')return fail(404,'Unknown request.');
    if(headers.origin!==origin||headers.authorization!=='Bearer '+key)return fail(403,'Reopen the current setup link.');
    if(headers['content-type']!==(archive?.type??'application/json'))return fail(415,'Unexpected file type.');
    if(busy||opened)return fail(409,'Another setup action is in progress.');
    const limit=archive?.limit??2*1024*1024;
    const tooLarge=()=>fail(413,archive?'This backup is too large.':'The selected files exceed 2 MiB.');
    if(Number(headers['content-length'])>limit)return tooLarge();
    const chunks=[];
    let total=0,raw;
    busy=true;
    try{
      for await(const chunk of req){
        total+=chunk.length;
        if(total>limit)return tooLarge();
        chunks.push(chunk);
      }
      raw=Buffer.concat(chunks,total);
      if(archive){
        const result=await recovery.run(req.url,raw);
        if(Buffer.isBuffer(result)){
          res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':result.length,
            'Content-Disposition':'attachment; filename="The-Forum.crbackup"'});
          return res.end(result);
        }
        return reply(200,result.installed?snapshot():result);
      }
      const body=JSON.parse(raw.toString('utf8'));
      switch(body?.action){
        case 'status': return reply(200,snapshot());
        case 'cancelPreview': recovery?.clear();return reply(200,{ok:true});
        case 'quit': {
          if (!onReady || body.confirm!==true) return fail(400,'Confirm before quitting the app.');
          opened=true;
          res.once('finish',()=>{server.close();finish();});
          res.once('close',()=>{if(server.listening)server.close();finish();});
          return reply(200,{ok:true});
        }
        case 'init': {
          if(!privateAddresses().includes(body.host))throw Error('Choose a local address.');
          if(setup.current().self)throw Error('A profile already exists. Reload the page.');
          await setup.init(body.name,body.host,tcp);
          return reply(200,snapshot());
        }
        case 'sign': {
          const {self}=setup.current();
          if(!self||self.signature)throw Error('No older card needs signing.');
          await setup.init(self.name,self.host,self.port);
          return reply(200,snapshot());
        }
        case 'move': {
          const {self}=setup.current();
          if(!self||body.revision!==(self.revision??0))throw Error('Reopen your setup link to review the latest address.');
          if(body.confirm!==true)throw Error('Confirm your new address first.');
          if(!privateAddresses().includes(body.host))throw Error('Choose a local address.');
          await setup.init(self.name,body.host,tcp);
          return reply(200,snapshot());
        }
        case 'inspectAddress': {
          const card=checkCard(body.card);
          if(!card.signature)throw Error('Choose a signed .address.json file.');
          const prior=setup.current().contacts.find(c=>c.id===card.id&&c.box===card.box&&c.name===card.name);
          if(!prior)throw Error('This card does not match a saved member.');
          if(card.revision<=(prior.revision??0))throw Error('This address revision is stale or already applied.');
          return reply(200,{card,previous:{host:prior.host,port:prior.port}});
        }
        case 'address': {
          if(body.confirm!==true)throw Error('Confirm the address with the member first.');
          // Recheck the signed card, membership, revision and roster at the point of writing.
          await setup.address(body.card);
          return reply(200,snapshot());
        }
        case 'invite': return reply(200,await setup.invite(body.cards));
        case 'inspect': return reply(200,setup.inspect(body.invitation));
        case 'join': {
          if(body.confirm!==true)throw Error('Confirm the member list before joining.');
          await setup.join(body.invitation,body.organizer);
          return reply(200,snapshot());
        }
        case 'open': {
          const peer=await open();
          opened=true;
          res.once('finish',()=>{server.close();finish();});
          res.once('close',()=>{if(server.listening)server.close();finish();});
          return reply(200,{url:peer.url});
        }
        default: return fail(400,'Unknown setup step.');
      }
    }catch(error){
      const message=error.code==='EADDRINUSE'?'Port already in use. Close another running peer and try again.':
        error instanceof SyntaxError?'The selected file must contain valid JSON.':error.message;
      return fail(400,message);
    }finally{
      if(archive){
        raw?.fill(0);
        for(const chunk of chunks)chunk.fill(0);
      }
      busy=false;
    }
  });
  server.maxConnections=12;
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
  if(server.address().port===webPort||server.address().port===tcp){
    await new Promise(done=>server.close(done));
    return runSetup({setup,tcp,webPort,open,onReady,recovery});
  }
  origin='http://127.0.0.1:'+server.address().port;
  const link=origin+'/#setup='+key;
  if(onReady)onReady(link);
  else console.log('Set up this device in a browser. Keep this link private.\n'+link);
  await ready;
}
