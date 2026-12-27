// Research only. End — matcher — forwarder — end. No public lookup,
// chaining of offers, directory, automatic dialing or fallback.
// A trusted client supplies approved, ordered personal channels. Only the
// outer contacts may use a site. Each handle gets one trial, even on refusal.
import {relayDecode} from '../src/core.mjs';
import {pairWindow} from './pair-window.mjs';
import {helperLinks} from './helper-links.mjs';
import {openVolunteer} from './volunteer.mjs';
import {volunteerFrames} from './volunteer-frames.mjs';

const used = new WeakSet();
const check = ok => { if (!ok) throw Error('Two-helper route unavailable.'); };
const exact = (o, ...fields) => o && Object.getPrototypeOf(o) === Object.prototype &&
  Object.keys(o).length === fields.length && fields.every(k=>Object.hasOwn(o,k));
const period = () => Math.floor(Date.now()/300000);
const fresh = n => Number.isSafeInteger(n) && n>=0 && Math.abs(n-period())<=1;
const label = s => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s);
const matches = frame => typeof frame?.type === 'string' && frame.type.startsWith('TWO');
function claim(...links) {
  const peers = new Set();
  for (const link of links) {
    check(link && Object.isFrozen(link) && !used.has(link) &&
      ((link.direct===true && (link.site===undefined || link.site===false)) ||
       (link.direct===false && link.site===true)) &&
      link.authenticated===true && link.private===true && !link.scope && !link.via &&
      link.signal instanceof AbortSignal && !link.signal.aborted && typeof link.send==='function');
    relayDecode(link.local,32);
    relayDecode(link.peer,32);
    check(link.local===links[0].local && link.local!==link.peer && !peers.has(link.peer));
    peers.add(link.peer);
  }
  for (const link of links) used.add(link);
}
function write(link, frame) {
  try { return !link.signal.aborted && link.send(frame)===true; }
  catch { return false; }
}
function packet(data) {
  check(typeof data==='string' && data.length>=96 && data.length<=87435);
  check(/^[A-Za-z0-9_-]+$/.test(data));
  const raw = data.replaceAll('-', '+').replaceAll('_', '/');
  const payload = atob(raw);
  check(btoa(payload).replace(/=+$/, '')===raw);
  const size = payload.length;
  check(size===72 || (size-40)%256===0);
}

// The caller must explicitly review the two-helper offer. Only the local
// codec reuses carry framing. No ordinary helper frame goes on this link.
export function pairedCaller(parent,{onClose}={}) {
  claim(parent);
  const client = helperLinks();
  let lease, finding=false, ended = false;
  const link = Object.freeze({...parent, timed:true, matching:true, send(frame) {
    if (ended || frame.lease!==lease) return false;
    if (finding && frame.type==='HELPSEEK') return write(parent,{type:'TWOSEEK',lease,slot:frame.slot});
    if (frame.type==='HELP1') return write(parent, {...frame,type:'TWO1'});
    if (frame.type==='HELPCANCEL' || frame.type==='HELPSTOP') {
      stop();
      return true;
    }
    return false;
  }});
  client.attach(link);
  const lost = () => finish(false);
  parent.signal.addEventListener('abort', lost, {once:true});
  function finish(notify) {
    if (ended) return;
    ended = true;
    parent.signal.removeEventListener('abort',lost);
    if (notify && lease) write(parent,{type:'TWOSTOP',lease});
    client.close();
    onClose?.();
  }
  function stop() { finish(true); }
  function receive(source, frame) {
    if (source!==parent || !matches(frame)) return false;
    if (ended) return true;
    if (!lease) {
      if ((frame.type!=='TWOWINDOW' && !(parent.direct && frame.type==='TWOFFER')) ||
          !exact(frame,'type','lease','period') ||
          !label(frame.lease) || !fresh(frame.period)) return true;
      lease = frame.lease;
      finding=frame.type==='TWOWINDOW';
      client.receive(link,{...frame,type:finding?'HELPWINDOW':'HELPOFFER',sequence:1,mode:'carry'});
    } else if (frame.lease===lease) {
      if (frame.type==='TWOSTOP') finish(false);
      else if (finding && frame.type==='TWOMATCH' && exact(frame,'type','lease'))
        client.receive(link,{type:'HELPMATCH',lease});
      else if (frame.type==='TWO1') client.receive(link,{...frame,type:'HELP1'});
      else stop();
    }
    return true;
  }
  function accept(review) {
    const path = client.use(review);
    // Separate exchange context. The .invalid label is never contacted.
    return Object.freeze({...path,origin:(finding?'https://two-match-':'https://two-')+lease+'.invalid'});
  }
  return Object.freeze({receive, review:()=>client.offers()[0], accept, stop, refresh:client.refresh});
}

export function pairedHelper({contact, contacts, bridge, role, onClose}) {
  check((role==='match' || role==='pass') && bridge?.direct===true);
  const matcher=role==='match', finding=contacts!==undefined;
  if (finding) check(contact===undefined && Array.isArray(contacts) && contacts.length>=1 && contacts.length<=4);
  else check(contact?.direct===true);
  const candidates=Object.freeze(finding?[...contacts]:[contact]);
  let links=[...candidates,bridge];
  claim(...links);
  const life = new AbortController(), codecs = new Map(), waiting = new Map();
  const counters = new Map(), listeners = new Map();
  let phase='idle', lease, started, review, expires, timer, gate, firstSide, search, slotChosen;
  let bytes=0, requests=0, offered=false;
  const lost = () => stop();
  for (const link of links) {
    const abort=()=>{
      interrupt(link,false);
    };
    listeners.set(link,abort);
    link.signal.addEventListener('abort',abort,{once:true});
  }
  // During a pause the parent may still send a withdrawal or keep it
  // until its own ordered connection recovers. An aborted leg is gone.
  function interrupt(link,notify=true) {
    if (!listeners.has(link)) return;
    if (phase==='search' && link!==bridge) search.remove(link,notify);
    else stop(notify ? undefined : link);
  }
  function detach(link) {
    link.signal.removeEventListener('abort',listeners.get(link));
    listeners.delete(link);
  }
  function begin() {
    const wall=Date.now()+300000, mono=performance.now()+300000;
    expires = () => Date.now()>=wall || performance.now()>=mono;
    timer=setTimeout(lost,300000);
  }
  function stop(skip) {
    if (phase==='closed') return;
    phase='closed';
    review=undefined;
    clearTimeout(timer);
    search?.clear();
    gate?.close();
    for (const pending of waiting.values()) clearTimeout(pending.timer);
    waiting.clear();
    life.abort();
    for (const link of links) {
      detach(link);
      if (link!==skip && lease && (link===bridge || offered)) write(link,{type:'TWOSTOP',lease});
    }
    onClose?.();
  }
  function live() {
    search?.refresh();
    for (const codec of codecs.values()) if (!codec.refresh()) return false;
    if (expires?.() || gate?.info().closed ||
        [...waiting.values()].some(w=>w.expired()) || links.some(l=>l.signal.aborted)) stop();
    return phase!=='closed';
  }
  function send(link,type,fields={}) {
    if (!live() || !write(link,{...fields,type,lease})) { stop(); return false; }
    return true;
  }
  function offer() {
    check(matcher && phase==='idle' && live());
    lease=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
    started=period();
    begin();
    phase='asking';
    check(send(bridge,finding?'TWOFIND':'TWOASK',{period:started}));
  }
  function approve(item) {
    check(!matcher && phase==='review' && item===review && live() && fresh(started));
    review=undefined;
    phase='accepted';
    check(send(bridge,'TWOYES'));
  }
  function reserve(key) {
    check(waiting.size<4 && !waiting.has(key));
    const wall=Date.now()+25000, mono=performance.now()+25000;
    waiting.set(key,{timer:setTimeout(lost,25000),expired:()=>Date.now()>=wall||performance.now()>=mono});
  }
  function charge(msg) {
    const amount=JSON.stringify(msg).length;
    check(amount+bytes<=4194304);
    bytes+=amount;
  }
  function reply(link,key,value,index=key) {
    if (!live()) return;
    const item=waiting.get(index);
    check(item);
    clearTimeout(item.timer);
    waiting.delete(index);
    check(codecs.get(link).write({key,value}));
  }
  function deliver(link,msg) {
    check(live() && phase==='active');
    if (!matcher && link===bridge) {
      check(exact(msg,'key','value') && Number.isSafeInteger(msg.key) && waiting.has(msg.key));
      if (msg.value!==null) packet(msg.value);
      charge(msg);
      return reply(contact,msg.key,msg.value);
    }
    check(exact(msg,'key','row') && msg.key===counters.get(link)+1 &&
      exact(msg.row,'slot','side','data') && ++requests<=512);
    const {key,row} = msg;
    counters.set(link,key);
    const {slot,side,data}=row;
    check(typeof slot==='string' && slot.length===43 && (side===0 || side===1));
    relayDecode(slot,32);
    packet(data);
    if (key===1) check(data.length===96 && (!finding || slot===slotChosen));
    // The wire sides refer to the two callers. Bind each incoming channel
    // once, and require the other channel to use the opposite side.
    const direction = link===contact ? side : 1-side;
    if (firstSide===undefined) firstSide=direction;
    check(direction===firstSide);
    if (!matcher) {
      charge(msg);
      reserve(key);
      check(codecs.get(bridge).write(msg));
      return;
    }
    // openVolunteer checks its *local* channel ordering. Translate only
    // that bookkeeping bit. Never rewrite the slot, payload or identity.
    const neighbour=link===contact?bridge:contact;
    const index=(link===contact?'c':'b')+key;
    reserve(index);
    gate.exchange(link,{slot,side:Number(link.peer>neighbour.peer),data},life.signal)
      .then(value=>reply(link,key,value,index)).catch(lost);
  }
  function activate() {
    check(fresh(started));
    if (finding) {
      search=pairWindow({matcher,bridge,candidates,lease,stop:lost,
        write:(link,frame)=>write(link,frame),
        retire(link) {
          links=links.filter(item=>item!==link);
          detach(link);
        },
        select(link,slot) {
          contact=link;
          slotChosen=slot;
          search=undefined;
          connect();
        }});
      phase='search';
      if (matcher && !send(bridge,'TWOLIVE')) return;
      offered=true;
      for (const link of candidates) {
        if (phase==='search' && links.includes(link)) send(link,'TWOWINDOW',{period:started});
      }
      return;
    }
    connect();
  }
  function connect() {
    check(fresh(started) && links.length===2 && links.includes(contact) && links.includes(bridge));
    for (const link of links) counters.set(link,0);
    if (matcher) gate=openVolunteer({approved:true,links});
    for (const link of links) codecs.set(link,volunteerFrames({
      signal:life.signal,stop:lost,deliver:msg=>deliver(link,msg),
      send:frame=>send(link,'TWO1',frame)
    }));
    phase='active';
    if (finding) {
      if (matcher && !send(bridge,'TWOCOMMIT',{slot:slotChosen})) return;
      send(contact,'TWOMATCH');
    } else {
      if (matcher && !send(bridge,'TWOLIVE')) return;
      offered=true;
      send(contact,'TWOFFER',{period:started});
    }
  }
  function receive(source,frame) {
    if ((!candidates.includes(source) && source!==bridge) || !matches(frame)) return false;
    if (!links.includes(source)) return true;
    if (!live() || !links.includes(source)) return true;
    if (phase==='idle') {
      if (!matcher && source===bridge && frame.type===(finding?'TWOFIND':'TWOASK') &&
          exact(frame,'type','lease','period') && label(frame.lease) && fresh(frame.period)) {
        lease=frame.lease;
        started=frame.period;
        begin();
        phase='review';
        review=Object.freeze(finding?{contacts:candidates,bridge}:{contact,bridge});
      }
      return true;
    }
    if (frame.lease!==lease || (source!==bridge && !offered)) return true;
    try {
      if (phase==='search' && (source!==bridge || frame.type!=='TWOSTOP')) search.receive(source,frame);
      else if (frame.type==='TWOSTOP') stop(source);
      else if (source===bridge && exact(frame,'type','lease') &&
        ((phase==='asking' && frame.type==='TWOYES') ||
         (phase==='accepted' && frame.type==='TWOLIVE'))) activate();
      else {
        check(phase==='active' && frame.type==='TWO1');
        const {lease:ignored,...body}=frame;
        check(codecs.get(source).read({...body,type:'HELP1'}));
      }
    } catch { stop(); }
    return true;
  }
  return Object.freeze({offer,approve,receive,stop:lost,interrupt:link=>interrupt(link),review:()=>live()?review:undefined,
    info() {
      live();
      return {phase,requests,bytes:gate?.info().bytes??bytes,waiting:waiting.size};
    }});
}
