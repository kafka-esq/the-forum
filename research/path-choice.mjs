// Research only. One reviewed search for one already verified contact.
// No candidate may access a journal. Only the selected, mutually approved
// live exchange accepts private sync frames. Ordinary direct chats are independent.
import {relayDecode} from '../src/core.mjs';
import {createSiteLink} from '../src/site-link.mjs';

const active=new Set();
const denied=()=>Error('A shared route was not confirmed.');
const check=value=>{ if (!value) throw denied(); };
const control=(frame,binding)=>frame && Object.getPrototypeOf(frame)===Object.prototype &&
  Object.keys(frame).length===2 && Object.hasOwn(frame,'type') && frame.binding===binding;

// The host provides fresh pairedCaller handles, a verified card on each
// end, a private room and an abort signal tied to the current conversation.
export function pathChoice({me,peer,secret,room,board,nacl,callers,signal,onFrame,onStatus}) {
  check(Array.isArray(callers) && callers.length>=1 && callers.length<=3 &&
    signal instanceof AbortSignal && !signal.aborted && typeof onFrame==='function');
  for (const value of [me.id,me.box,peer.id,peer.box,room]) relayDecode(value,32);
  if (board!==undefined) {
    relayDecode(board,32);
    check(board!==room);
  }
  const own=me.id, target=peer.id, box=me.box, remoteBox=peer.box;
  check(own!==target && box!==remoteBox);
  const key=own+'.'+target, proposes=own<target;
  const options=Array.from(callers,caller=>{
    const view=caller.review();
    check(view?.matching && view.link.local===own && view.link.peer!==target &&
      view.link.peer!==own && !view.link.signal.aborted);
    return {caller,view,retired:false};
  });
  const helpers=Object.freeze(options.map(c=>c.view.link.peer));
  check(new Set(helpers).size===options.length);
  const review=Object.freeze({own,target,room,helpers});
  let status='review', winner, resolve, reject, timer, expired, ours=false, theirs=false;
  const finished=()=>status==='closed'||status==='failed';
  function retire(c) {
    if (c.retired) return;
    // Abort and onStatus can re-enter this object synchronously.
    c.retired=true;
    if (c.path) c.caller.stop();
    c.link?.close();
  }
  function finish(reason='failed') {
    if (finished()) return;
    if (status!=='review') active.delete(key);
    const attached=status==='connected';
    status=reason;
    if (attached && onStatus) queueMicrotask(()=>onStatus(reason));
    clearTimeout(timer);
    signal.removeEventListener('abort',close);
    options.forEach(retire);
    reject?.(denied());
    resolve=reject=undefined;
  }
  function close() { finish('closed'); }
  function live() {
    if (signal.aborted) close();
    if (expired?.()) finish();
    return !finished();
  }
  function lost(c) {
    if (c.retired || finished()) return;
    if (winner===c) return finish();
    retire(c);
    if (options.every(o=>o.retired)) finish();
  }
  function choose(c) {
    check(!winner && !c.retired && status==='searching');
    winner=c;
    status='confirming';
    for (const other of options) if (other!==c) retire(other);
  }
  function sendControl(c,type) {
    check(c.link.send({type,binding:c.link.info().binding}));
  }
  function confirmed() {
    check(live() && status==='confirming' && !winner.retired);
    clearTimeout(timer);
    expired=undefined;
    status='connected';
    resolve();
    resolve=reject=undefined;
  }
  // The browser supplies its own two private room IDs. The one-room
  // experiment retains the original EVENT-only contract. Never pass an
  // unknown room to the book, where it could be interpreted as a group.
  function permitted(frame) {
    if (!frame || (frame.room!==room && (!board || frame.room!==board))) return false;
    if (frame.type==='EVENT') return frame.event?.room===frame.room;
    return !!board && ['HAVE','WANT','NEXT'].includes(frame.type);
  }
  async function receive(c,frame) {
    if (c.retired || !live()) return;
    const current=c.link.info();
    check(current.status==='connected' && current.binding);
    if (status!=='connected') {
      check(control(frame,current.binding));
      if (status==='searching') {
        check(frame.type===(proposes?'AVAILABLE':'PICK'));
        choose(c);
        sendControl(c,proposes?'PICK':'PICKED');
      } else {
        check(status==='confirming' && c===winner && frame.type===(proposes?'PICKED':'COMMIT'));
        if (proposes) sendControl(c,'COMMIT');
        confirmed();
      }
      return;
    }
    check(c===winner);
    if (frame.type==='READY') {
      check(!theirs && control(frame,current.binding));
      theirs=true;
    } else check(ours && theirs && permitted(frame));
    await onFrame(frame);
  }
  function statusChanged(c,next) {
    if (c.retired || !live()) return;
    if (next==='connected' && !proposes) sendControl(c,'AVAILABLE');
    if (next==='closed' || next==='failed') lost(c);
  }
  async function start(decision) {
    check(status==='review' && decision===review && live() && !active.has(key));
    check(me.id===own && peer.id===target && me.box===box && peer.box===remoteBox);
    for (const c of options) check(c.caller.review()===c.view && !c.view.link.signal.aborted);
    active.add(key);
    status='searching';
    signal.addEventListener('abort',close,{once:true});
    const mono=performance.now()+20000, wall=Date.now()+20000;
    expired=()=>performance.now()>=mono || Date.now()>=wall;
    timer=setTimeout(()=>finish(),20000);
    // Reserve the complete reviewed set before sending the first request.
    try {
      const origins=new Set();
      for (const c of options) {
        c.path=c.caller.accept(c.view);
        const {origin,period,exchange,signal:leg}=c.path;
        check(/^https:\/\/two-match-[0-9a-f]{32}\.invalid$/.test(origin) && !origins.has(origin));
        origins.add(origin);
        c.link=createSiteLink({me,peer,secret,nacl,origin,exchange,signal:leg,
          now:()=>period*300000,onFrame:f=>receive(c,f),onStatus:s=>statusChanged(c,s)});
      }
    } catch {
      finish();
      throw denied();
    }
    return new Promise((ok,no)=>{
      resolve=ok;
      reject=no;
      for (const c of options) if (!c.retired && live()) c.link.start().catch(()=>lost(c));
    });
  }
  function send(frame) {
    if (!live() || status!=='connected' || winner.retired) return false;
    if (frame?.type==='READY') {
      if (ours || !control(frame,winner.link.info().binding)) return false;
      ours=winner.link.send(frame);
      return ours;
    }
    return !!(ours && theirs && permitted(frame) && winner.link.send(frame));
  }
  function info() {
    live();
    const ready=status==='connected';
    return {status,local:me,remote:peer,binding:ready?winner.link.info().binding:null,
      via:ready?winner.view.link.peer:null,approved:ready && ours && theirs};
  }
  return Object.freeze({review:()=>status==='review' && live()?review:undefined, start,close,info,send});
}
