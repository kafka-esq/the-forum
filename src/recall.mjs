// One deliberate lookup follows one path. A relay holds only enough temporary
// state to send a matching answer back. It never imports a returned post.
import { randomBytes } from 'node:crypto';
import { createPlan } from './routing.mjs';

export const RECALL_LIMITS = Object.freeze({
  grace:750, lifetime:30_000, hops:20, local:4, inbound:16, routes:128
});
const limits = RECALL_LIMITS;
const fresh = () => randomBytes(16).toString('base64url');

function encoded(value,length) {
  if (typeof value!=='string' || value.length!==Math.ceil(length*4/3)) return false;
  const bytes=Buffer.from(value,'base64url');
  return bytes.length===length && bytes.toString('base64url')===value;
}
function envelope(event,id) {
  return event?.id===id && Object.keys(event).length===7 &&
    typeof event.room==='string' && event.room.length>0 && event.room.length<=256 &&
    encoded(event.author,32) && Number.isSafeInteger(event.time) && event.time>=0 &&
    (event.parent===null || encoded(event.parent,32)) &&
    typeof event.content==='string' && event.content.length<=2000 && event.content.trim()!=='' &&
    encoded(event.signature,64);
}

// A signing ID already retained by the local memory index is a useful hint.
// The author usually has their own post. Predict the ordinary two rings from
// the shared schedule. Never query a membership server or open a new link.
const graphs = new WeakMap();
function graphFor(members,group) {
  const shared=graphs.get(members);
  if (shared && shared.group===group) return shared;
  const plan=createPlan(members,group);
  const rank=new Map(plan.order.map((id,i)=>[id,i]));
  let last, edges;
  function graph(now) {
    const [stable,shortcut]=plan.rings(now);
    if (last!==shortcut) {
      edges=new Map(plan.order.map(id=>[id,[]]));
      for (const ring of [stable,shortcut]) for (const [a,b] of ring) {
        edges.get(a).push(b);
        edges.get(b).push(a);
      }
      last=shortcut;
    }
    return edges;
  }
  function next(choices,author,now) {
    if (choices.length===1 || !rank.has(author)) return;
    if (choices.includes(author)) return author;
    if (group) {
      // The first live neighbour reached by a backwards breadth-first search
      // has a shortest predicted route. Beyond this work bound, use the ring.
      const edges=graph(now), seen=new Set([author]);
      const targets=new Set(choices);
      let steps=0;
      for (const peer of seen) {
        if (++steps>4096) break;
        for (const id of edges.get(peer)) {
          if (targets.has(id)) return id;
          seen.add(id);
        }
      }
    }
    const distance=id=>{
      const d=Math.abs(rank.get(id)-rank.get(author));
      return Math.min(d,rank.size-d);
    };
    return choices.reduce((a,b)=>distance(a)<=distance(b)?a:b);
  }
  const route={group,has:id=>rank.has(id),next};
  if (Object.isFrozen(members)) graphs.set(members,route);
  return route;
}

export function createRecall({me,members,group,neighbours,send,lookup,get,deliver,
    now=Date.now,token=fresh}) {
  const graph=graphFor(members,group);
  const pending=new Map(), routes=new Map();
  function sweep(time) {
    for (const [key,r] of routes) if (r.until<=time) routes.delete(key);
    for (const [id,r] of pending) if (r.until<=time) pending.delete(id);
  }
  function forward(key,r,left,time) {
    if (!left) return false;
    const choices=[...neighbours].filter(id=>id!==r.from && id!==me && graph.has(id));
    if (!choices.length) return false;
    // A peer without a prior record picks a single random continuation,
    // using the random query token. Each step consumes one unit of budget.
    const hint=lookup(r.id)?.author;
    r.next=graph.next(choices,hint,time) ?? choices[key.charCodeAt(left%key.length)%choices.length];
    if (send(r.next,{type:'RECALL',token:key,id:r.id,left:left-1})) return true;
    r.next=null;
    return false;
  }
  function request(room,ids) {
    // When every member already received WANT, another path adds no reach.
    if (!neighbours.size || neighbours.size===members.length-1 || !Array.isArray(ids)) return 0;
    const time=now();
    sweep(time);
    const active=new Set(pending.keys());
    for (const r of routes.values()) if (r.from===null) active.add(r.id);
    let queued=0;
    for (const id of ids) {
      if (active.size>=limits.local || pending.size+routes.size>=limits.routes) break;
      if (active.has(id) || !encoded(id,32) || get(id) || lookup(id)?.room!==room) continue;
      pending.set(id,{id,room,from:null,next:null,start:time+limits.grace,until:time+limits.lifetime});
      active.add(id);
      queued++;
    }
    return queued;
  }
  function tick() {
    const time=now();
    sweep(time);
    for (const [id,r] of pending) {
      if (r.start>time) continue;
      pending.delete(id);
      if (get(id) || !neighbours.size || routes.size>=limits.routes) continue;
      const key=token();
      if (routes.has(key)) continue;
      routes.set(key,r);
      forward(key,r,Math.min(limits.hops,members.length-1),time);
    }
  }
  async function receive(from,frame) {
    if (!neighbours.has(from) || !graph.has(from) || !encoded(frame?.token,16)) return false;
    const time=now(), key=frame.token;
    sweep(time);
    if (frame.type==='RECALL') {
      const {id,left}=frame;
      if (Object.keys(frame).length!==4 || !encoded(id,32) || !Number.isInteger(left) ||
          left<0 || left>=limits.hops || routes.has(key) ||
          routes.size+pending.size>=limits.routes) return false;
      let count=0;
      for (const r of routes.values()) if (r.from===from && ++count>=limits.inbound) return false;
      const r={id,from,next:null,until:time+limits.lifetime};
      routes.set(key,r);
      const event=get(id);
      if (event) return send(from,{type:'RECALL_REPLY',token:key,event});
      return forward(key,r,left,time);
    }
    const r=routes.get(key);
    if (frame.type!=='RECALL_REPLY' || Object.keys(frame).length!==3 ||
        !r || !r.next || r.next!==from || !envelope(frame.event,r.id)) return false;
    const {event}=frame;
    const known=lookup(r.id);
    if (known && (known.room!==event.room || known.author!==event.author)) return false;
    r.next=null; // Answer once. Retain the token until expiry to suppress loops.
    if (r.from!==null) return neighbours.has(r.from) && send(r.from,frame);
    if (r.room!==event.room || get(r.id)) return false;
    // This is the sole import path. The caller's normal signed EVENT handler
    // verifies the original digest, author, membership and signature.
    return deliver(from,{type:'EVENT',room:r.room,event});
  }
  function clear() {pending.clear();routes.clear();}
  return {request,receive,tick,clear};
}
