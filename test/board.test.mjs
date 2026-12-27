// Isolated loopback boards only. The test signer uses Web Crypto and the shared
// event codec, without depending on the bundled board UI or a desktop profile.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer, get } from 'node:http';
import { promisify } from 'node:util';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openBoard } from '../board/server.mjs';
import { readBoard, websiteTopics } from '../src/follow.mjs';
import { conversationThreads, newIdentity, relayDecode, relayEncode, signPost, verifyPost } from '../src/core.mjs';

async function stop(board) {
  if (board.server.listening)
    await new Promise((done, fail) => board.server.close(err => err ? fail(err) : done()));
}

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'common-room-board-'));
  const servers = [];
  t.after(async () => {
    await Promise.all(servers.map(stop));
    rmSync(directory, {recursive:true, force:true});
  });
  return {
    directory,
    async start(options={}) {
      const board = await openBoard({port:0, directory, ...options});
      servers.push(board);
      return board;
    }
  };
}

function byline(event,name) {
  return new TextEncoder().encode(JSON.stringify(['common-room.byline.v1', event.room, event.id, name]));
}

async function signer() {
  const identity = await newIdentity();
  const key = await crypto.subtle.importKey('pkcs8', relayDecode(identity.secret), 'Ed25519', false, ['sign']);
  return {
    id:identity.id,
    async row(board, name, content, parent=null, time=Date.now()) {
      const event = await signPost(identity, board.room, content, parent, time);
      const proof = relayEncode(await crypto.subtle.sign('Ed25519', key, byline(event,name)));
      return {event, name, proof};
    }
  };
}

async function readVerified(row,room) {
  const event = await verifyPost(row.event);
  assert.equal(event.room,room);
  const author = await crypto.subtle.importKey('raw', relayDecode(event.author,32), 'Ed25519', false, ['verify']);
  assert(await crypto.subtle.verify('Ed25519', author, relayDecode(row.proof,64), byline(event,row.name)));
}

async function api(board, {path='/posts', row, pass=board.pass, origin=board.address, type='application/json', audience, status=200}={}) {
  const headers = {};
  if (audience) headers['x-forum-audience'] = audience;
  if (pass) headers.authorization = 'Bearer '+pass;
  if (origin) headers.origin = origin;
  const send = row !== undefined;
  if (send) headers['content-type'] = type;
  const response = await fetch(board.address+path, {
    method:send ? 'POST' : 'GET', headers, body:send ? JSON.stringify(row) : undefined,
    signal:AbortSignal.timeout(5000)
  });
  assert.equal(response.status,status);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.match(response.headers.get('content-type'),/^application\/json/);
  const data = await response.json();
  if (status !== 200) assert.equal(typeof data.error,'string');
  return data;
}

test('private board gates both reads and writes and only exposes its own assets', async t => {
  const instance = fixture(t);
  const board = await instance.start({site:'https://club.example'});
  const {address} = board;
  assert.equal(board.server.address().address,'127.0.0.1');
  for (const path of ['/','/core.mjs']) {
    const page = await fetch(address+path);
    assert.equal(page.status,200);
    const csp = page.headers.get('content-security-policy');
    assert.match(csp, /frame-ancestors 'self' https:\/\/club\.example;/);
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /connect-src 'self'/);
    assert.equal(page.headers.get('referrer-policy'),'no-referrer');
    assert.equal(page.headers.get('x-content-type-options'),'nosniff');
    assert.equal(page.headers.get('access-control-allow-origin'),null);
    assert(!(await page.text()).includes(board.pass));
  }
  for (const path of ['/board.json','/topics.jsonl','/api/state','/api/dm'])
    await api(board,{path,status:404});
  const user = await signer(), row = await user.row(board,'Sam','First topic');
  for (const pass of [null,'invalid']) {
    await api(board,{pass,status:401});
    await api(board,{pass,row,status:401});
  }
  // Embedding permission does not confer API access on the parent document.
  await api(board,{origin:'https://club.example',status:403});
  await api(board,{origin:'https://club.example',row,status:403});
  await api(board,{origin:null,row,status:403});
  await api(board,{row,type:'text/plain',status:403});
  await api(board,{row:{padding:'x'.repeat(16385)},status:413});
  const first = await api(board);
  assert.equal(first.total,0);
  assert.equal(first.publicAccess,false);
  assert.equal(first.restricted,false);
});

test('the board offers matching source without a board code or referrer', async t => {
  const {address} = await fixture(t).start();
  const response = await fetch(address+'/index.html?theme=dark&source=ignored');
  assert.equal(response.status,200);
  assert.equal(response.headers.get('referrer-policy'),'no-referrer');
  assert.equal(response.headers.get('x-dns-prefetch-control'),'off');
  const html = await response.text();
  // The static link remains outside both the invitation gate and the room.
  const footer = html.slice(html.lastIndexOf('</section>'),html.indexOf('</main>'));
  const link = footer.match(/<a\b[^>]*>Source code and licences<\/a>/)?.[0];
  assert(link);
  assert.equal(link.match(/href="([^"]+)"/)?.[1], 'https://github.com/kafka-esq/the-forum/tree/trial/peer-help');
  assert.match(link, /target="_blank"/);
  assert.match(link, /rel="noopener noreferrer"/);
  assert.match(link, /referrerpolicy="no-referrer"/);
});

test('only explicitly published boards allow anonymous cross-origin feed reads', async t => {
  const a = fixture(t), b = fixture(t), writer = await signer();
  const board = await a.start({publicAccess:true,follow:true,keys:[writer.id]});
  const other = await b.start({follow:true,site:board.address});
  const topic = await writer.row(board,'Sage','Public discussion');
  const secret = await writer.row(other,'Sage','Invitation only');
  await api(board,{pass:null,row:topic});
  await api(other,{row:secret});
  const origin = other.address;
  async function request(host, path, options={}) {
    const reply = await fetch(host.address+path,{signal:AbortSignal.timeout(5000),redirect:'error',...options});
    assert.equal(reply.headers.get('access-control-allow-credentials'),null);
    assert.equal(reply.headers.get('set-cookie'),null);
    assert.equal(reply.headers.get('cache-control'),'no-store');
    const data = await reply.json();
    assert(!JSON.stringify(data).includes(host.pass));
    const sharing = path.startsWith('/feed') && reply.ok;
    assert.equal(reply.headers.get('access-control-allow-origin'),sharing ? '*' : null);
    const discovery = path==='/posts' && reply.ok && host===board;
    assert.equal(reply.headers.get('x-forum-follow'),discovery ? 'yes' : null);
    return {status:reply.status,data};
  }
  const {data} = await request(board,'/posts');
  assert(!Object.hasOwn(data,'follow'));
  assert.equal(data.restricted,true);
  assert.deepEqual(data.posts,[topic]);
  for(const source of [origin,'null','https://reader.example']){
    const feed = await request(board,'/feed?after=0',{headers:{origin:source}});
    assert.deepEqual(feed,{status:200,data:{...data,follow:true}});
    await readVerified(feed.data.posts[0],board.room);
  }
  for(const credentials of [{},{authorization:'Bearer '+other.pass}]){
    const hidden = await request(other,'/feed',{headers:{origin:board.address,...credentials}});
    assert.equal(hidden.status,404);
    assert(!JSON.stringify(hidden.data).includes(secret.event.content));
  }
  for(const headers of [{authorization:'Bearer '+board.pass},{cookie:'session=demo'}])
    assert.equal((await request(board,'/feed',{headers})).status,403);
  const row = await writer.row(board,'Sage','New reply',topic.event.id);
  for(const path of ['/posts','/feed']){
    const headers = {origin,'content-type':'application/json'};
    const post = await request(board,path,{method:'POST',headers,body:JSON.stringify(row)});
    assert.equal(post.status,403);
    assert.equal((await request(board,path,{method:'OPTIONS',headers:{origin}})).status,403);
  }
  assert.equal((await request(board,'/posts',{headers:{origin}})).status,403);
  assert.equal((await request(board,'/feed',{method:'POST',headers:{origin:board.address}})).status,404);
  assert.equal((await request(board,'/feed?after=2')).status,400);
  assert.equal((await request(board,'/feed')).data.total,1);
  const wrongHost = await new Promise((resolve,reject)=>{
    get(board.address+'/feed',{headers:{host:'wrong.example',origin}},res=>{
      res.resume();
      resolve(res);
    }).on('error',reject);
  });
  assert.equal(wrongHost.statusCode,403);
  assert.equal(wrongHost.headers['access-control-allow-origin'],undefined);
  // Disabling either option withdraws the feed even for the same journal.
  await stop(board);
  for(const options of [{publicAccess:true},{follow:true},{}]){
    const reopened = await a.start(options);
    const page = await request(reopened,'/posts',{headers:{authorization:'Bearer '+reopened.pass}});
    assert.deepEqual(page.data.posts,[topic]);
    assert.equal((await request(reopened,'/feed',{headers:{origin}})).status,404);
    await stop(reopened);
  }
});

test('independent authors sign a topic and reply, then a reopened board can read both', async t => {
  const instance = fixture(t);
  const board = await instance.start({title:'Walking club'});
  const a = await signer(), b = await signer();
  const root = await a.row(board,'Wren','Do we want to meet at the bridge?');
  const reply = await b.row(board,'Леся','I’ll be there 🌿',root.event.id);
  assert.notEqual(root.event.author,reply.event.author);
  await api(board,{row:reply,status:400});
  assert.equal((await api(board)).total,0);
  // A repeated submit, including one concurrent with the first, is idempotent.
  const writes = await Promise.all([api(board,{row:root}),api(board,{row:root})]);
  assert.deepEqual(writes,[{id:root.event.id},{id:root.event.id}]);
  assert.deepEqual(await api(board,{row:reply}),{id:reply.event.id});
  const result = await api(board);
  assert.equal(result.title,'Walking club');
  assert.equal(result.next,2);
  assert.equal(result.total,2);
  assert.deepEqual(result.posts,[root,reply]);
  for (const row of result.posts) await readVerified(row,board.room);
  assert.deepEqual((await api(board,{path:'/posts?after=1'})).posts,[reply]);
  assert.deepEqual((await api(board,{path:'/posts?after=2'})).posts,[]);
  for (const cursor of ['-1','3','1.2','bogus'])
    await api(board,{path:'/posts?after='+cursor,status:400});
  await stop(board);
  const journal = readFileSync(join(instance.directory,'topics.jsonl'),'utf8').trim().split('\n');
  assert.deepEqual(journal.map(x=>JSON.parse(x)),[root,reply]);
  const restored = await instance.start({title:'Walking club'});
  assert.equal(restored.pass,board.pass);
  assert.equal(restored.room,board.room);
  assert.deepEqual(await api(restored),result);
  assert.deepEqual(await api(restored,{row:reply}),{id:reply.event.id});
  assert.equal((await api(restored)).total,2);
});

test('board verifies body and byline before deduplication and during recovery', async t => {
  const instance = fixture(t), board = await instance.start();
  const a = await signer(), b = await signer();
  const first = await a.row(board,'River','A quiet place');
  const second = await a.row(board,'River','A second topic');
  const other = await b.row(board,'River','Another author can use this name');
  const {event} = first;
  await api(board,{row:first});
  for (const row of [
    {...first, event:{...event,content:'Edited'}},
    {...first, event:{...event,signature:other.event.signature}},
    {...first, event:{...event,extra:true}},
    {...first, event:{...event,author:b.id}},
    {...first, name:'Someone else'},
    {...first, proof:other.proof},
    {...first, proof:second.proof},
    await a.row({room:'other-room'},'River','Wrong board'),
    await a.row(board,'River','Wrong date',null,Date.now()+600000),
    await a.row(board,'<River>','Invalid display name')
  ]) await api(board,{row,status:400});
  assert.deepEqual((await api(board)).posts,[first]);
  await stop(board);
  const file = join(instance.directory,'topics.jsonl');
  writeFileSync(file, JSON.stringify({...first,name:'Someone else'})+'\n');
  await assert.rejects(instance.start(),/verify the name/);
  writeFileSync(file, JSON.stringify({...first,event:{...event,content:'Edited'}})+'\n');
  await assert.rejects(instance.start(),/Event ID mismatch/);
});

test('open reading, approved writers and the storage limit remain separate decisions', async t => {
  const instance = fixture(t);
  const a = await signer(), b = await signer();
  const board = await instance.start({publicAccess:true,keys:[a.id],limit:1});
  const pass = null;
  const start = await api(board,{pass});
  assert.equal(start.publicAccess,true);
  assert.equal(start.restricted,true);
  const unapproved = await b.row(board,'Sage','A valid signature is insufficient');
  await api(board,{pass,row:unapproved,status:403});
  const accepted = await a.row(board,'Sage','From an approved writer');
  await api(board,{pass,row:accepted});
  await api(board,{pass,row:await a.row(board,'Sage','Over capacity'),status:507});
  await api(board,{pass,row:accepted});
  assert.deepEqual((await api(board,{pass})).posts,[accepted]);
  await stop(board);
  // Tightening admission does not discard signed historical posts.
  const next = await instance.start({keys:[b.id]});
  await api(next,{pass,status:401});
  await api(next,{row:accepted,status:403});
  await api(next,{row:unapproved});
  assert.deepEqual((await api(next)).posts,[accepted,unapproved]);
});

test('the next cursor follows insertion order across the 100-post page boundary', async t => {
  const instance = fixture(t), board = await instance.start();
  const a = await signer(), time = Date.now();
  const records = [];
  for(let i=0;i<101;i++)
    records.push(await a.row(board,'Ash','Note '+i,null,time-i));
  await stop(board);
  writeFileSync(join(instance.directory,'topics.jsonl'),records.map(r=>JSON.stringify(r)).join('\n')+'\n');
  const restored = await instance.start();
  const page = await api(restored);
  assert.equal(page.total,101);
  assert.equal(page.next,100);
  assert.deepEqual(page.posts,records.slice(0,100));
  const last = await api(restored,{path:'/posts?after='+page.next});
  assert.equal(last.next,101);
  assert.equal(last.total,101);
  assert.deepEqual(last.posts,[records[100]]);
  await stop(restored);
  const publisher = await instance.start({publicAccess:true,follow:true});
  for(const after of [0,100,101]){
    const normal = await api(publisher,{path:'/posts?after='+after,pass:null});
    const feed = await api(publisher,{path:'/feed?after='+after,origin:'https://reader.example',pass:null});
    assert.deepEqual(feed,{...normal,follow:true});
  }
});

test('a draft started behind an invitation cannot silently become a public post', async t => {
  const instance = fixture(t);
  const board = await instance.start();
  const a = await signer();
  const row = await a.row(board,'Sam','Please bring the spare key');
  await stop(board);
  const reopened = await instance.start({publicAccess:true});
  await api(reopened,{row,audience:'invited',status:409});
  await api(reopened,{row,pass:null,audience:'invited',status:409});
  await api(reopened,{row,status:409}); // older clients may still carry the private code
  assert.equal((await api(reopened)).total,0);
  await api(reopened,{row,pass:null,audience:'public'});
  assert.equal((await api(reopened)).total,1);
});

test('a board journal admits one writer and releases it on close or startup failure', async t => {
  const instance = fixture(t);
  const board = await instance.start();
  await assert.rejects(instance.start(), {code:'ERR_DEVICE_BUSY'});
  await stop(board);
  const journal = join(instance.directory,'topics.jsonl');
  writeFileSync(journal,'{"unfinished":');
  await assert.rejects(instance.start(), /Unreadable board journal at line 1/);
  assert.equal(readFileSync(journal,'utf8'),'{"unfinished":');
  writeFileSync(journal,'');
  const restored = await instance.start();
  assert.equal(restored.room,board.room);
});

test('an intact last record without a newline survives the next append and restart', async t => {
  const instance = fixture(t), board = await instance.start(), a = await signer();
  const first = await a.row(board,'Alex','Saved before closing');
  const second = await a.row(board,'Alex','Later reply',first.event.id);
  await stop(board);
  writeFileSync(join(instance.directory,'topics.jsonl'),JSON.stringify(first));
  const restored = await instance.start();
  await api(restored,{row:second});
  await stop(restored);
  assert.deepEqual((await api(await instance.start())).posts,[first,second]);
});

test('the independent Python reader agrees on signed threads across board pages', async t => {
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const run = promisify(execFile);
  try {
    await run(python, ['-B', '-c', 'import cryptography']);
  } catch (err) {
    if (err.code === 'ENOENT' || err.stderr?.includes("No module named 'cryptography'"))
      return t.skip('The optional reader needs Python and cryptography');
    throw err;
  }

  const instance = fixture(t), seed = await instance.start({publicAccess:true});
  const [a, b] = await Promise.all([signer(), signer()]);
  const root = await a.row(seed, 'Jo', 'Issue one', null, 50);
  const child = await b.row(seed, 'Ren', 'First branch', root.event.id, 20);
  const rows = [root, await a.row(seed, 'Jo', 'Tied topic', null, 300), child,
    await a.row(seed, 'Jo', 'Second branch', root.event.id, 20),
    await b.row(seed, 'Ren', 'Earlier reply', root.event.id, 10)];
  // A late reply on the next page promotes an older topic. Its parent
  // remains on the first page despite the two authors’ clock skew.
  while (rows.length < 100)
    rows.push(await a.row(seed, 'Jo', 'Note ' + rows.length, null, 100));
  let parent = child.event.id;
  for (let depth = 2; depth <= 10; depth++) {
    const row = await b.row(seed, 'Ren', 'Level ' + depth, parent, depth === 2 ? 300 : depth);
    rows.push(row);
    parent = row.event.id;
  }
  await stop(seed);
  writeFileSync(join(instance.directory, 'topics.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  const board = await instance.start({publicAccess:true,follow:true});
  const read = async (...args) => {
    const {stdout} = await run(python, ['-B', '-X', 'utf8', 'board/reader.py', board.address, ...args],
      {cwd:join(import.meta.dirname, '..'), timeout:15000});
    return stdout.trimEnd().split(/\r?\n/);
  };
  const numbers = new Map(rows.map(({event}, i) => [event.id, i + 1]));
  const flat = rows.map(({event, name}, i) => {
    const target = event.parent ? ` → #${numbers.get(event.parent)}` : '';
    return `#${i + 1}${target}  ${name} [${event.author.slice(0, 10)}]  ${event.content}`;
  });
  assert.deepEqual(await read(), [board.room, ...flat]);

  const expected = [board.room];
  for (const {root, replies} of conversationThreads(board.room, rows.map(r => r.event))) {
    expected.push(flat[numbers.get(root.id) - 1]);
    for (const {event, depth} of replies) {
      const prefix = '  '.repeat(Math.min(depth, 8)) + (depth > 8 ? `[depth ${depth}] ` : '');
      expected.push(prefix + flat[numbers.get(event.id) - 1]);
    }
  }
  assert.deepEqual(await read('--threads', '--room', board.room), expected);
  await assert.rejects(read('--threads', '--room', 'board-' + 'x'.repeat(32)), {code:1, stdout:''});

  await t.test('three independent public feeds agree on every source, thread and reply target', async t => {
    const other = await fixture(t).start({publicAccess:true,follow:true,keys:[b.id]});
    const empty = await fixture(t).start({publicAccess:true,follow:true});
    const first = await b.row(other,'Jo','The evening meeting',null,1);
    const last = await b.row(other,'Jo','First by clock, second by arrival',null,500);
    const note = await b.row(other,'Jo','Earlier clock, newest reply',first.event.id,2);
    for (const row of [first,last,note]) await api(other,{row,pass:null});
    const sources = [board,empty,other];
    const snapshots = await Promise.all(sources.map(item=>readBoard(item.address)));
    const expected = [];
    for (const {board:site,root,replies} of websiteTopics(snapshots)) {
      expected.push(site.origin+' · '+site.title+(site.restricted?' · Approved writers only':''));
      const byNumber = new Map(site.posts.map(({event,name}, i)=>[event.id,{name,n:i+1}]));
      for (const {event,depth} of [{event:root,depth:0},...replies]) {
        const {name,n} = byNumber.get(event.id);
        const indent = '  '.repeat(Math.min(depth,8))+(depth>8?'[depth '+depth+'] ':'');
        const to = event.parent?' → #'+byNumber.get(event.parent).n:'';
        expected.push(indent+'#'+n+to+'  '+name+' ['+event.author.slice(0,10)+']  '+event.content,
          '  Reply on board '+site.origin+'/#reply='+site.room+'.'+event.id);
      }
    }
    const calls = [];
    for (const item of sources) item.server.prependListener('request',req=>{
      calls.push([req.method,req.url,req.headers.authorization,req.headers.cookie,req.headers.referer]);
    });
    const output = await read('--room',board.room,'--follow',empty.address,'--follow',other.address+'/');
    assert.deepEqual(output,expected);
    assert.deepEqual(calls.map(x=>x[1]),['/feed?after=0','/feed?after=100','/feed?after=0','/feed?after=0']);
    assert(calls.every(([method,,auth,cookie,referrer])=>method==='GET'&&!auth&&!cookie&&!referrer));
    const denied = await fixture(t).start({follow:true});
    await assert.rejects(read('--follow',denied.address),{code:1,stdout:'',stderr:/HTTP 404/});
    await assert.rejects(read('--follow',other.address,'--room',other.room),{code:1,stdout:''});
    const before = calls.length;
    await assert.rejects(read('--follow',board.address+'/'),{code:1,stdout:''});
    await assert.rejects(read('--follow',other.address+'/?code=sample'),{code:1,stdout:''});
    assert.equal(calls.length,before);
  });

  await t.test('a failed second source never prompts, redirects or publishes a partial reading', async t => {
    let status, page;
    const routes = [];
    const server = createServer((req,res)=>{
      routes.push(req.url);
      if(status===302)res.setHeader('Location','/other');
      res.writeHead(status,{'Content-Type':'application/json'});
      res.end(JSON.stringify(page));
    });
    await new Promise(done=>server.listen(0,'127.0.0.1',done));
    t.after(()=>stop({server}));
    const address='http://127.0.0.1:'+server.address().port;
    const valid={room:board.room,title:'Second',posts:[root],publicAccess:true,follow:true,restricted:false,next:1,total:1};
    for (const [code,change] of [
      [401,{}],[302,{}],[200,{follow:false}],[200,{publicAccess:false}],[200,{total:10001}],
      [200,{posts:[child]}],[200,{posts:[{...root,name:'Changed'}]}],
      [200,{posts:[{...root,event:{...root.event,content:'Changed'}}]}]
    ]) {
      status=code;
      page={...valid,...change};
      await assert.rejects(read('--follow',address),err=>
        err.code===1 && err.stdout==='' && !err.stderr.includes('Invitation code'));
      assert.deepEqual(routes.splice(0),['/feed?after=0']);
    }
  });
});
