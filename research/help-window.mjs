// A single-use control window for the volunteer. No profile, shared book,
// unattended service, remote control or destination chosen by a ticket.
import {createServer} from 'node:http';
import {randomBytes,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import nacl from 'tweetnacl';
import {desktop} from '../src/launch.mjs';
import {guestHost,guestCode} from './guest-link.mjs';
import {relayOrigin,relayExchange} from './guest-host.mjs';

const secret = () => randomBytes(32).toString('base64url');
const exact = (obj,...keys) => obj && Object.getPrototypeOf(obj) === Object.prototype &&
  Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj,k));
const size = 2048;

function site(input, testSites) {
  const value = typeof input === 'string' ? input.trim().replace(/\/$/,'') : '';
  const origin = relayOrigin(value);
  if (testSites ? !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin) : !origin.startsWith('https://'))
    throw Error();
  return origin;
}

export async function openHelpWindow({testSites=false, heartbeatMs=15000}={}) {
  if (typeof testSites!=='boolean' || !Number.isSafeInteger(heartbeatMs) || heartbeatMs<100 || heartbeatMs>15000)
    throw Error('Check the volunteer window settings.');
  const page = readFileSync(new URL('../src/help-window.html',import.meta.url),'utf8');
  const script = page.match(/<script>([\s\S]+?)<\/script>/)[1];
  const digest = createHash('sha256').update(script).digest('base64');
  const policy = "default-src 'none'; script-src 'sha256-"+digest+"'; style-src 'unsafe-inline'; "+
    "connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
  let launch = secret(), token, origin, timer, wall, mono, closed = false, draining = false;
  let host, sites = [], tickets = [], phase = 'setup', number = '', revision = 0;
  const codes = ['',''], started = [false,false], bindings = [null,null];
  const {promise:done,resolve} = Promise.withResolvers();
  const ended = () => phase==='ended';
  function expireAfter(ms, callback) {
    clearTimeout(timer);
    wall = Date.now()+ms;
    mono = performance.now()+ms;
    timer = setTimeout(callback, ms);
  }
  function alive() {
    if (closed || ended()) return false;
    if (Date.now() >= wall || performance.now() >= mono) { close(); return false; }
    return true;
  }
  function finish() {
    if (ended()) return;
    phase='ended';
    revision++;
    host?.stop();
    host=null;
    sites=tickets=[];
    codes.fill('');
    bindings.fill(null);
    number='';
    // Let a last foreground poll display the result before exit.
    expireAfter(2500,close);
  }
  function close() {
    if (closed) return;
    closed=true;
    finish();
    clearTimeout(timer);
    launch=token=null;
    server.close(resolve);
    server.closeAllConnections();
  }
  function snapshot() {
    // Retire a ticket after its reply has been accepted.
    return {phase,revision,sites,tickets:tickets.map((ticket,i)=>started[i]?'':ticket),codes,started,number};
  }
  function create(pair) {
    host=guestHost({nacl,onClose:finish,
      onCompare(i,binding) {
        if (!alive()) return;
        bindings[i]=binding;
        codes[i]=guestCode(binding);
        revision++;
      },
      onActive(value) {
        if (!alive()) return;
        phase='active';
        number=value;
        revision++;
      }
    });
    sites=pair;
    tickets=host.tickets;
    phase='waiting';
    revision++;
  }
  function connect(i,reply) {
    const local = host;
    const target = sites[i], post = relayExchange(target);
    started[i]=true;
    revision++;
    // Never block Stop on a pending exchange. No reply can supply a URL,
    // method, headers, or any request other than an ordinary guest link.
    local.connect(i,reply,{origin:target,exchange(row,signal) {
      // Only the existing writer can finish its bounded close after Stop.
      if (!ended() && !alive()) throw Error();
      return post(row,signal);
    }}).catch(finish);
  }
  function control(body,send,fail) {
    if (body.action==='stop' && exact(body,'action')) {
      finish();
      return send(200,snapshot());
    }
    if (ended()) return send(200,snapshot());
    if (!alive()) return;
    host?.refresh();
    if (ended()) return send(200,snapshot());
    if (body.action==='status' && exact(body,'action')) {
      expireAfter(heartbeatMs,close);
    } else if (body.action==='create' && phase==='setup' && exact(body,'action','sites')) {
      if (!Array.isArray(body.sites) || body.sites.length!==2) return fail(400,'Choose two sites.');
      let pair;
      try { pair=body.sites.map(value => site(value,testSites)); }
      catch { return fail(400,'Use two trusted HTTPS addresses without a path or sign-in.'); }
      if (pair[0]===pair[1])
        return fail(400,'On the same site, ask both friends to choose Connect via this site instead.');
      create(pair);
    } else if (body.action==='connect' && phase==='waiting' && exact(body,'action','index','reply')) {
      const {index:i,reply}=body;
      if ((i!==0 && i!==1) || started[i]) return fail(409,'That invitation is already in use.');
      if (typeof reply!=='string' || !/^FGR1\.[\w-]{42}[AEIMQUYcgkosw048]\.[\w-]{42}[AEIMQUYcgkosw048]$/.test(reply) ||
          reply.split('.')[1]!==tickets[i].split('.')[3] || reply.split('.')[1]===reply.split('.')[2])
        return fail(400,'Check that the reply goes with this invitation.');
      connect(i,reply);
    } else if (body.action==='approve' && phase==='waiting' && exact(body,'action','codes')) {
      if (!Array.isArray(body.codes) || body.codes.length!==2 ||
          !codes.every((code,i) => code && code===body.codes[i]))
        return fail(409,'Compare both current codes before helping.');
      phase='approved';
      revision++;
      try { host.approve([...bindings]); } catch { finish(); }
    } else return fail(409,'That step is no longer available.');
    return send(200,snapshot());
  }

  const server=createServer({requestTimeout:5000,headersTimeout:4000,maxHeaderSize:8192,
    connectionsCheckingInterval:1000,joinDuplicateHeaders:true},async(req,res)=>{
    const {headers,method,url}=req;
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',policy);
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Referrer-Policy','no-referrer');
    function send(status,data) {
      // A last poll can shorten shutdown only once. No further request
      // can extend the lifetime of an ended window.
      if (!draining && ended() && status===200 && data.phase==='ended') {
        draining=true;
        res.once('finish',()=>{
          if (closed) return;
          clearTimeout(timer);
          timer=setTimeout(close,150);
        });
      }
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(data));
    }
    const fail=(status,error='Reopen the volunteer window.') => send(status,{error});
    if ('http://'+headers.host!==origin || (headers.origin!==undefined && headers.origin!==origin))
      return fail(403);
    if (method==='GET' && url==='/') {
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
      return res.end(page);
    }
    if (method!=='POST' || url!=='/control') return fail(404);
    if (headers.origin!==origin || 'cookie' in headers || 'proxy-authorization' in headers ||
        (headers['sec-fetch-site'] && headers['sec-fetch-site']!=='same-origin')) return fail(403);
    const allowed = () => (token||launch) && headers.authorization==='Bearer '+(token||launch);
    if (!allowed()) return fail(403);
    if (headers['content-type']!=='application/json' || 'content-encoding' in headers) return fail(415);
    if (Number(headers['content-length'])>size) return fail(413);
    const buf=Buffer.alloc(size);
    let n=0;
    try {
      for await (const part of req) {
        if (n+part.length>size) return fail(413);
        n+=part.copy(buf,n);
      }
      if (!allowed()) return fail(403);
      const body=JSON.parse(buf.toString('utf8',0,n));
      if (!body || typeof body.action!=='string') return fail(400);
      if (launch) {
        if (!exact(body,'action') || body.action!=='claim' || !alive()) return fail(403);
        token=secret();
        launch=null;
        expireAfter(heartbeatMs,close);
        return send(200,{token});
      }
      control(body,send,fail);
    } catch { if (!res.headersSent) fail(400,'Check the current step and try again.'); }
  });
  server.maxConnections=16;
  await new Promise((ok,fail)=>{
    server.once('error',fail);
    server.listen(0,'127.0.0.1',()=>{server.off('error',fail);ok();});
  });
  origin='http://127.0.0.1:'+server.address().port;
  expireAfter(90000,close);
  return {url:origin+'/#setup='+launch,close,done};
}

async function run() {
  const args=process.argv.slice(2);
  if (+process.versions.node.split('.')[0]<24) throw Error('Install Node.js 24 or newer.');
  const manual=args.includes('--no-browser'), testSites=args.includes('--test-sites');
  if (args.length!==Number(manual)+Number(testSites) || (testSites && !manual))
    throw Error('Open Help-Two-People without arguments.');
  const app=await openHelpWindow({testSites});
  const launcher=desktop(null,{manual,retry:'node research/help-window.mjs --no-browser'});
  process.once('SIGTERM',app.close);
  process.once('SIGINT',app.close);
  try { launcher.present(app.url); await app.done; }
  finally { launcher.close(); app.close(); }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  run().catch(err=>{
    console.error(err?.message==='Install Node.js 24 or newer.' ? err.message :
      'The volunteer window could not open. Try reopening Help-Two-People.');
    process.exitCode=1;
  });
}
