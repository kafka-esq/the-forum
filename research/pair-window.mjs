// A single, bounded offer between two helpers. All inputs are from the
// parent adapter's approved channels and current lease. This object cannot
// open a connection or deliver a message. It chooses one existing leg.
import {relayDecode} from '../src/core.mjs';

function slotOf(frame) {
  if (Object.getPrototypeOf(frame)!==Object.prototype || Object.keys(frame).length!==3 ||
      !Object.hasOwn(frame,'slot') || typeof frame.slot!=='string' || frame.slot.length!==43)
    throw Error('Invalid search request.');
  relayDecode(frame.slot,32);
  return frame.slot;
}

export function pairWindow({matcher,bridge,candidates,lease,write,retire,select,stop}) {
  const local=new Map(candidates.map(link=>[link,{}]));
  const remote=new Map(), seen=new Set(), spent=new Set();
  function deadline() {
    const wall=Date.now()+20000, mono=performance.now()+20000;
    return ()=>Date.now()>=wall || performance.now()>=mono;
  }
  function activeRemote(slot) {
    const expired=remote.get(slot);
    return !!expired && !expired();
  }
  let chosen, closed=false;
  function clear() {
    closed=true;
    for (const entry of local.values()) clearTimeout(entry.timer);
    local.clear();
    remote.clear();
    seen.clear();
    spent.clear();
    chosen=undefined;
  }
  function control(type,slot) {
    if (!write(bridge,{type,lease,slot})) stop();
  }
  function remove(link,notify=true) {
    const entry=local.get(link);
    if (!entry || closed) return;
    if (chosen===link) return stop();
    local.delete(link);
    clearTimeout(entry.timer);
    retire(link);
    if (notify) write(link,{type:'TWOSTOP',lease});
    if (!local.size) return stop();
    if (!matcher && entry.slot && !chosen) control('TWODROP',entry.slot);
  }
  function refresh() {
    // A withdrawal can lag or disappear. A ticket from the other helper
    // cannot be used or committed past its local receipt deadline either.
    if (chosen && matcher && !activeRemote(local.get(chosen).slot)) return stop();
    for (const [link,entry] of local) {
      if (link.signal.aborted || entry.expired?.()) remove(link);
    }
  }
  function reserve(slot) {
    if (chosen || closed || (matcher && !activeRemote(slot))) return;
    for (const [link,entry] of local) {
      if (entry.slot!==slot) continue;
      if (entry.expired() || link.signal.aborted) return stop();
      chosen=link;
      control(matcher?'TWOPICK':'TWOPICKED',slot);
      return;
    }
    if (!matcher) stop(); // The requested leg already left. No substitution.
  }
  function commit(slot) {
    const entry=local.get(chosen);
    if (!entry || entry.slot!==slot || entry.expired() || chosen.signal.aborted ||
        (matcher && !activeRemote(slot))) return stop();
    const winner=chosen;
    for (const link of local.keys()) if (link!==winner) remove(link);
    if (closed) return;
    clear();
    select(winner,slot);
  }
  function request(link,frame) {
    const entry=local.get(link);
    if (!entry) return;
    if (frame.type==='TWOSTOP') return remove(link,false);
    if (chosen && chosen!==link) return;
    if (entry.slot || frame.type!=='TWOSEEK') return remove(link);
    let slot;
    try { slot=slotOf(frame); } catch { return remove(link); }
    // Equal requests on the same side can never match one another.
    if (spent.has(slot)) return remove(link);
    spent.add(slot);
    entry.slot=slot;
    entry.expired=deadline();
    entry.timer=setTimeout(()=>remove(link),20000);
    if (!matcher) control('TWOSEEK',slot);
    else if (activeRemote(slot)) reserve(slot);
  }
  function receive(link,frame) {
    if (closed) return;
    if (link!==bridge) return request(link,frame);
    const slot=slotOf(frame);
    if (matcher && frame.type==='TWOSEEK') {
      if (seen.size>=4 || seen.has(slot)) return stop();
      seen.add(slot);
      remote.set(slot,deadline());
      reserve(slot);
    } else if (matcher && frame.type==='TWODROP') {
      if (!remote.delete(slot) || (chosen && local.get(chosen)?.slot===slot)) stop();
    } else if (!matcher && frame.type==='TWOPICK' && !chosen) {
      reserve(slot);
    } else if (frame.type===(matcher?'TWOPICKED':'TWOCOMMIT')) {
      commit(slot);
    } else stop();
  }
  return Object.freeze({receive,refresh,remove,clear});
}
