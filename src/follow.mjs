// Anonymous public reader. The only network operation is a direct GET to
// the origin the reader chose. No access to the peer store or a site's keys.
import { verifyPost, relayDecode, conversationThreads } from './core.mjs';

const feedPageLimit=2*1024*1024,feedStorageLimit=16*1024*1024;
const feedError=()=>Error('Couldn’t verify this board. No new posts were saved.');
const changedFeed=()=>Error('The board or its history changed. Check the original site before following it again.');
function feedCheck(ok){if(!ok)throw feedError();}
function feedShape(value,fields){
  feedCheck(value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).length===fields.length&&fields.every(k=>Object.hasOwn(value,k)));
}
export function boardOrigin(value){
  const invalid=()=>Error('Paste just the board’s HTTPS address, without a path, code or private link.');
  if(typeof value!=='string'||value.length>2048)throw invalid();
  const text=value.trim();
  if(!/^https?:\/\/[^\s?@#\\/%]+\/?$/i.test(text))throw invalid();
  if(/:\/?$/.test(text)||(/^http:/i.test(text)&&!/^http:\/\/(?:localhost|127\.0\.0\.1)(?::[0-9]+)?\/?$/i.test(text)))throw invalid();
  let u;
  try{u=new URL(text);}catch{throw invalid();}
  if(u.protocol!=='https:'&&!(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)))throw invalid();
  if(u.pathname!=='/'||u.username||u.password||u.search||u.hash||!u.hostname)throw invalid();
  return u.origin;
}
function feedMeta(data){
  feedCheck(typeof data.room==='string'&&/^board-[\w-]{32}$/.test(data.room));
  feedCheck(typeof data.title==='string'&&data.title.trim()&&data.title.length<=160&&
    !/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(data.title));
  feedCheck(typeof data.restricted==='boolean');
}
async function checkFeedRow(row,room,seen){
  feedShape(row,['event','name','proof']);
  const {name,proof}=row;
  feedCheck(typeof name==='string'&&/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _.-]{0,31}$/u.test(name));
  const event=await verifyPost(row.event);
  feedCheck(event.room===room&&!seen.has(event.id)&&(event.parent===null||seen.has(event.parent)));
  const key=await crypto.subtle.importKey('raw',relayDecode(event.author,32),'Ed25519',false,['verify']);
  const bytes=new TextEncoder().encode(JSON.stringify(['common-room.byline.v1',room,event.id,name]));
  feedCheck(await crypto.subtle.verify('Ed25519',key,relayDecode(proof,64),bytes));
  return {event,name,proof};
}
const feedSize=rows=>new TextEncoder().encode(JSON.stringify(rows)).length;
function feedBounds(bytes,count){
  if(bytes>feedStorageLimit||count>10000)throw Error('This board exceeds the local reader limit of 10,000 posts or 16 MiB.');
}
// Check local copies again on reopen. The site controls its title, order
// and availability. The event and byline signatures belong to the writer.
export async function checkSavedBoard(data,signal){
  signal?.throwIfAborted();
  data=structuredClone(data);
  feedShape(data,['origin','room','title','restricted','posts','checked','revision']);
  feedCheck(data.origin===boardOrigin(data.origin)&&Array.isArray(data.posts));
  feedMeta(data);
  feedCheck(Number.isSafeInteger(data.checked)&&data.checked>=0&&data.checked<=8640000000000000);
  feedCheck(typeof data.revision==='string'&&/^[a-f0-9]{32}$/.test(data.revision));
  feedBounds(feedSize(data.posts),data.posts.length);
  const seen=new Set(),posts=[];
  for(const row of data.posts){
    signal?.throwIfAborted();
    const verified=await checkFeedRow(row,data.room,seen);
    seen.add(verified.event.id);posts.push(verified);
  }
  return {...data,posts};
}
async function feedPage(address,after,fetcher,signal){
  signal?.throwIfAborted();
  const cancel=new AbortController(),timer=setTimeout(()=>cancel.abort(),15000);
  const abort=()=>cancel.abort();
  signal?.addEventListener('abort',abort,{once:true});
  try{
    const url=address+'/feed?after='+after;
    const res=await fetcher(url,{method:'GET',mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',
      redirect:'error',cache:'no-store',signal:cancel.signal});
    if(res.status===404||res.status===401||res.status===403)throw Error('This site isn’t offering a public feed.');
    if(res.status!==200||res.redirected||(res.url&&res.url!==url)||
      !/^application\/json(?:;|$)/i.test(res.headers.get('content-type')||''))throw feedError();
    const reader=res.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
    let size=0,json='';
    try{
      for(;;){
        const {value,done}=await reader.read();
        if(done)break;
        size+=value.byteLength;
        if(size>feedPageLimit)throw feedError();
        json+=decoder.decode(value,{stream:true});
      }
      return JSON.parse(json+decoder.decode());
    }finally{reader.cancel().catch(()=>{});}
  }catch(e){
    signal?.throwIfAborted();
    if(e instanceof TypeError||cancel.signal.aborted)throw Error('Can’t reach a public feed here. Check the address, the connection and whether the site allows following.');
    if(e instanceof SyntaxError)throw feedError();
    throw e;
  }finally{
    clearTimeout(timer);signal?.removeEventListener('abort',abort);
  }
}
// The last checked row overlaps the first new page. A reset, missing
// boundary or replaced room can never silently replace a followed board.
// Earlier omissions by a host cannot be detected by this cursor alone.
export async function readBoard(address,previous=null,{fetcher=fetch,signal}={}){
  const origin=boardOrigin(address);
  if(previous&&origin!==previous.origin)throw changedFeed();
  signal?.throwIfAborted();
  const posts=previous?structuredClone(previous.posts):[],seen=new Set(posts.map(row=>row.event.id));
  let cursor=Math.max(0,posts.length-1),ceiling,room=previous?.room,title,restricted;
  let bytes=feedSize(posts),pages=0;
  do{
    // A board returning tiny pages must not keep the reader fetching indefinitely.
    if(++pages>128)throw feedError();
    const data=await feedPage(origin,cursor,fetcher,signal);
    signal?.throwIfAborted();
    feedShape(data,['room','title','publicAccess','restricted','posts','next','total','follow']);
    feedMeta(data);
    feedCheck(data.publicAccess===true&&data.follow===true);
    if(room&&room!==data.room)throw changedFeed();
    const {next,total}=data;
    feedCheck(Number.isSafeInteger(total)&&total>=0&&Array.isArray(data.posts)&&
      data.posts.length<=100&&next===cursor+data.posts.length&&next<=total&&
      (next===total||next>cursor));
    feedBounds(bytes,total);
    if(ceiling===undefined){
      if(total<posts.length)throw changedFeed();
      ceiling=total;room=data.room;title=data.title;restricted=data.restricted;
    }else if(data.title!==title||data.restricted!==restricted||total<ceiling)throw changedFeed();
    for(const row of data.posts){
      signal?.throwIfAborted();
      if(cursor>=ceiling)break;
      if(cursor<posts.length){
        const prior=posts[cursor];
        const first=await checkFeedRow(row,room,new Set(prior.event.parent?[prior.event.parent]:[]));
        if(first.event.id!==prior.event.id||first.proof!==prior.proof||first.name!==prior.name||
           first.event.signature!==prior.event.signature)throw changedFeed();
      }else{
        const verified=await checkFeedRow(row,room,seen);
        bytes+=feedSize(verified)+(posts.length?1:0);
        feedBounds(bytes,posts.length+1);
        seen.add(verified.event.id);posts.push(verified);
      }
      cursor++;
    }
  }while(cursor<ceiling);
  signal?.throwIfAborted();
  feedCheck(posts.length===ceiling);
  const revision=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  return {origin,room,title,restricted,posts,checked:Date.now(),revision};
}
// Give every board a turn. Within a board, use arrival order so an
// author's clock, number of replies or global popularity cannot set rank.
export function websiteTopics(boards){
  const queues=boards.map(board=>{
    const index=new Map(board.posts.map((row,i)=>[row.event.id,{...row,i}]));
    return conversationThreads(board.room,board.posts.map(r=>r.event)).map(({root,replies})=>{
      let last=index.get(root.id).i;
      for(const {event} of replies)last=Math.max(last,index.get(event.id).i);
      return {board,index,root,replies,last};
    }).sort((a,b)=>b.last-a.last);
  }).filter(q=>q.length);
  const result=[];
  for(let i=0;queues.length;i++){
    for(let k=0;k<queues.length;){
      result.push(queues[k][i]);
      if(i+1===queues[k].length)queues.splice(k,1);else k++;
    }
  }
  return result;
}
