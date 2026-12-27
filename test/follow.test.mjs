// Local fixtures only. Sign real board records, then vary pages independently
// of the reference server to exercise an alternative publisher's boundaries.
import test from 'node:test';
import assert from 'node:assert/strict';
import {newIdentity,relayDecode,relayEncode,signPost} from '../src/core.mjs';
import {boardOrigin,checkSavedBoard,readBoard,websiteTopics} from '../src/follow.mjs';

const origin='https://club.example', other='https://other.example';
const room='board-'+'a'.repeat(32), second='board-'+'b'.repeat(32);
const page=(posts=[],changes={})=>({
  title:'Planning',room,restricted:false,publicAccess:true,follow:true,
  posts,next:posts.length,total:posts.length,...changes
});
const read=(body,previous=null)=>readBoard(origin,previous,{fetcher:()=>Response.json(body)});

async function writer(){
  const id=await newIdentity();
  const key=await crypto.subtle.importKey('pkcs8',relayDecode(id.secret),'Ed25519',false,['sign']);
  return async (text,{board=room,name='Jo',parent=null,time=100}={})=>{
    const event=await signPost(id,board,text,parent,time);
    const bytes=new TextEncoder().encode(JSON.stringify(['common-room.byline.v1',board,event.id,name]));
    return {event,name,proof:relayEncode(await crypto.subtle.sign('Ed25519',key,bytes))};
  };
}

test('follow accepts a board origin, never a path, credential, fragment or remote HTTP address',async()=>{
  assert.equal(boardOrigin(' HTTPS://Club.Example:443/ '),origin);
  assert.equal(boardOrigin('https://club.example:444/'),origin+':444');
  assert.equal(boardOrigin('http://127.0.0.1:8090/'),'http://127.0.0.1:8090');
  assert.equal(boardOrigin('http://localhost:8000'),'http://localhost:8000');
  let sent=0;
  for(const value of [null,1,{},'', 'file:///posts','//club.example','http://club.example',
    'http://localhost.example','http://127.0.0.2','http://127.1','http://2130706433',
    'http://0x7f000001','http://localhost:',origin+':','https://user:code@club.example',
    'https://@club.example','https://club.example\\private','https://club.exa\nmple',
    'https://club%2eexample',origin+'/feed',origin+'//',origin+'/..',origin+'?code=x',
    origin+'?',origin+'#',origin+'/#reply=private',origin+':99999',origin+'a'.repeat(2048)]){
    assert.throws(()=>boardOrigin(value));
    await assert.rejects(readBoard(value,null,{fetcher:()=>{sent++;}}));
  }
  assert.equal(sent,0);
});

test('a canceled read starts neither a fetch nor a timeout',async t=>{
  const setTimer=globalThis.setTimeout;
  let timers=0,requests=0;
  t.mock.method(globalThis,'setTimeout',(...args)=>{
    timers++;
    return setTimer(...args).unref();
  });
  await assert.rejects(readBoard(origin,null,{
    signal:AbortSignal.abort(),fetcher:()=>{requests++;}
  }),{name:'AbortError'});
  assert.equal(requests,0);
  assert.equal(timers,0);
});

test('anonymous GET pins the source and stops at the first verified total while a board grows',async()=>{
  const sign=await writer();
  const topic=await sign('Plan a trip',{name:'Марія'});
  const reply=await sign('First stop 🌉',{parent:topic.event.id});
  const later=await sign('On the next refresh',{parent:reply.event.id});
  const calls=[];
  const first=await readBoard(origin+'/',null,{fetcher:async(url,options)=>{
    calls.push(url);
    assert.equal(options.method,'GET');
    assert.equal(options.mode,'cors');
    assert.equal(options.credentials,'omit');
    assert.equal(options.cache,'no-store');
    assert.equal(options.redirect,'error');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.equal(options.headers,undefined);
    assert.equal(options.body,undefined);
    assert(!options.signal.aborted);
    return Response.json(calls.length===1 ? page([topic],{total:2}) :
      page([reply,later],{next:3,total:3}));
  }});
  assert.deepEqual(calls,[origin+'/feed?after=0',origin+'/feed?after=1']);
  assert.deepEqual(first.posts,[topic,reply]);
  assert.deepEqual(await checkSavedBoard(structuredClone(first)),first);
  const updated=await readBoard(origin,first,{fetcher:url=>{
    assert.equal(url,origin+'/feed?after=1');
    return Response.json(page([reply,later],{title:'Planning team',next:3,total:3,restricted:true}));
  }});
  assert.deepEqual(updated.posts,[topic,reply,later]);
  assert.equal(updated.restricted,true);
  assert.equal(updated.title,'Planning team');
  assert.notEqual(updated.revision,first.revision);
  assert.deepEqual(first.posts,[topic,reply]);
});

test('a refresh cannot change origin, replace a room, rewind, or silently rewrite the overlap',async()=>{
  const sign=await writer();
  const topic=await sign('Original post');
  const reply=await sign('One reply',{parent:topic.event.id});
  const previous=await read(page([topic,reply]));
  const before=structuredClone(previous);
  let contacts=0;
  await assert.rejects(readBoard(other,previous,{fetcher:()=>{contacts++;}}));
  assert.equal(contacts,0);
  await assert.rejects(read(page([],{room:second}),await read(page())));
  await assert.rejects(read(page([],{next:1,total:1}),previous));
  const samePost=await sign('One reply',{parent:topic.event.id,name:'Rae'});
  assert.equal(samePost.event.id,reply.event.id);
  for(const boundary of [samePost,await sign('Another post'),{...reply,proof:topic.proof}]){
    await assert.rejects(read(page([boundary],{next:2,total:2}),previous));
  }
  assert.deepEqual(previous,before);
});

test('mutating a stale caller’s copy cannot move a board or edit earlier posts during verification',async()=>{
  const sign=await writer(), topic=await sign('Original'), reply=await sign('Reply',{parent:topic.event.id});
  const original=await read(page([topic,reply]));
  const stale=structuredClone(original);
  const checking=checkSavedBoard(stale);
  stale.origin=other;
  stale.title='A later title';
  stale.revision='0'.repeat(32);
  stale.posts.length=1;
  assert.deepEqual(await checking,original);

  const old=structuredClone(original);
  const pending=readBoard(origin,old,{fetcher:()=>Response.json(page([reply],{next:2,total:2}))});
  old.origin=other;
  old.posts[0].name='A new name';
  old.posts[0].event.content='Changed locally';
  const current=await pending;
  assert.equal(current.origin,origin);
  assert.deepEqual(current.posts,original.posts);
});

test('partial pages, policy changes and an interrupted download never commit a prefix',async()=>{
  const sign=await writer(), first=await sign('Original'), extra=await sign('Extra'), last=await sign('Last');
  const saved=await read(page([first])),before=structuredClone(saved);
  for(const finish of [
    ()=>{throw new TypeError('offline');},
    ()=>new Response('{'),
    ()=>Response.json(page([last],{next:3,total:3,title:'A new title'})),
    ()=>Response.json(page([last],{next:3,total:3,restricted:true})),
    ()=>Response.json(page([last],{next:3,total:3,publicAccess:false})),
    ()=>Response.json(page([last],{next:3,total:3,follow:false})),
    ()=>Response.json(page([last],{next:3,total:3,room:second})),
    ()=>Response.json(page([extra],{next:3,total:3})),
    ()=>Response.json(page([],{next:2,total:2})),
    ()=>Response.json(page([],{next:2,total:3}))
  ]){
    let n=0;
    await assert.rejects(readBoard(origin,saved,{fetcher:()=>{
      if(++n===1)return Response.json(page([first,extra],{total:3}));
      if(n===2)return finish();
      throw Error('No cursor progress');
    }}));
    assert.equal(n,2);
    assert.deepEqual(saved,before);
  }
  const controller=new AbortController();
  await assert.rejects(readBoard(origin,saved,{signal:controller.signal,fetcher:(_,options)=>{
    controller.abort();
    assert(options.signal.aborted);
    return Response.json(page([first,extra]));
  }}),{name:'AbortError'});
  assert.deepEqual(saved,before);
});

test('feed rejects redirects, bad status or media, invalid UTF-8, oversized bodies and malformed pages',async()=>{
  const json={'content-type':'application/json'};
  // The bytes would still parse as a valid board if decoding substituted �.
  const badTitle=new TextEncoder().encode(JSON.stringify(page()));
  badTitle[badTitle.indexOf('P'.charCodeAt(0))]=255;
  for(const res of [
    new Response(null,{status:401}),new Response(null,{status:403}),new Response(null,{status:404}),
    new Response(null,{status:500}),new Response(JSON.stringify(page())),
    new Response(badTitle,{headers:json}),
    new Response(JSON.stringify(page())+' '.repeat(2*1024*1024),{headers:json}),
    Response.redirect(other),
    Object.defineProperty(Response.json(page()),'url',{value:other+'/feed?after=0'}),
    Object.defineProperty(Response.json(page()),'redirected',{value:true})
  ])await assert.rejects(readBoard(origin,null,{fetcher:()=>res}));
  for(const patch of [
    {room:'bad'}, {title:'   '}, {title:'x'.repeat(161)}, {title:'Name\u202Etitle'}, {restricted:'no'},
    {publicAccess:false}, {publicAccess:1}, {follow:false}, {follow:undefined}, {extra:0},
    {posts:null}, {next:'0'}, {next:1}, {next:-1}, {total:-1}, {total:1.5}, {total:1},
    {posts:[{}],next:1,total:0}
  ])await assert.rejects(read(page([],patch)));
  await assert.rejects(read(page([{}],{total:10001})),/10,000/);
});

test('a signed reply can cross a full page boundary but 101 posts in a single page are rejected',async()=>{
  const sign=await writer(), records=[];
  for(let i=0;i<100;i++)records.push(await sign('Topic '+i));
  const last=await sign('Reply across a page boundary',{parent:records[0].event.id});
  const calls=[];
  const result=await readBoard(origin,null,{fetcher:url=>{
    calls.push(url);
    return Response.json(calls.length===1 ? page(records,{total:101}) : page([last],{total:101,next:101}));
  }});
  assert.deepEqual(calls,[origin+'/feed?after=0',origin+'/feed?after=100']);
  assert.deepEqual(result.posts,[...records,last]);
  await assert.rejects(read(page([...records,last])));
});

test('tiny pages cannot keep a refresh running beyond 128 requests',async()=>{
  const sign=await writer(), records=[];
  for(let i=0;i<129;i++)records.push(await sign('Topic '+i));
  for(const total of [128,129]){
    let requests=0;
    const pending=readBoard(origin,null,{fetcher:()=>{
      const next=++requests;
      return Response.json(page([records[next-1]],{next,total}));
    }});
    if(total===128)assert.equal((await pending).posts.length,128);
    else await assert.rejects(pending);
    assert.equal(requests,128);
  }
});

test('the reader verifies authors, bylines, room and earlier parents online and on reopening',async()=>{
  const sign=await writer(), topic=await sign('First message');
  const reply=await sign('Reply',{parent:topic.event.id});
  const saved=await read(page([topic,reply]));
  for(const posts of [
    [reply,topic], [topic,topic], [await sign('Elsewhere',{board:second})],
    [await sign('Invalid name',{name:'<Jo>'})], [{...topic,name:'River'}],
    [{...topic,proof:reply.proof}], [{...topic,extra:'unverified'}],
    [{...topic,event:{...topic.event,content:'Edited'}}],
    [{...topic,event:{...topic.event,signature:reply.event.signature}}]
  ]){
    await assert.rejects(read(page(posts)));
    await assert.rejects(checkSavedBoard({...saved,posts}));
  }
  for(const patch of [{checked:-1},{checked:'123'},{origin:origin+'/'},{revision:''},{secret:'extra'}])
    await assert.rejects(checkSavedBoard({...saved,...patch}));
});

test('a late nested reply moves its own topic, and the next board still gets a turn',async()=>{
  const sign=await writer(), root=await sign('Root');
  const reply=await sign('Parent',{parent:root.event.id,time:150});
  const nested=await sign('Nested',{parent:reply.event.id,time:0});
  const farFuture=await sign('Future clock',{time:8640000000000000});
  const another=await sign('Other board',{board:second,time:1});
  const one=await read(page([root,reply,farFuture,nested]));
  const two=await readBoard(other,null,{fetcher:()=>Response.json(page([another],{room:second}))});
  const topics=websiteTopics([one,two]);
  assert.deepEqual(topics.map(t=>[t.board.origin,t.root.content]),
    [[origin,'Root'],[other,'Other board'],[origin,'Future clock']]);
  assert.deepEqual(topics[0].replies.map(r=>[r.event.content,r.depth]),[['Parent',1],['Nested',2]]);
  assert.equal(topics[0].index.get(reply.event.id).name,reply.name);
  assert(!topics[0].index.has(another.event.id));
});

test('round robin exhausts 40,000 topics across unequal boards without letting the busiest monopolize a turn',()=>{
  // Ordering fixture only. Validated signed posts are covered above.
  const sizes=[0,10000,1,5000,2500,0,9999,2500,10000];
  const boards=sizes.map((size,i)=>({
    room:'room-'+i,
    posts:Array.from({length:size},(_,j)=>({event:{
      room:'room-'+i,id:i+'-'+j,parent:null,time:8640000000000000-j
    }}))
  }));
  const topics=websiteTopics(boards);
  let n=0;
  for(let turn=0;turn<10000;turn++)
    for(const [i,size] of sizes.entries())if(turn<size)
      assert.equal(topics[n++].root.id,i+'-'+(size-1-turn));
  assert.equal(n,40000);
  assert.equal(topics.length,n);
});
