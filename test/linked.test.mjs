import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLinks } from '../src/linked.mjs';

const origin = 'https://192.168.1.7:8443';
const start = 1760000000000;
const minute = 60_000;
const lifetime = 12 * 60 * minute;
const credential = /^[\w-]{43}$/;
const header = value => 'Bearer '+value;
const empty = {pending:null,sessions:[]};
function fixture(limit) {
  let time = start;
  const api = createLinks({origin,now:()=>time,limit});
  const {local,remote} = api;
  const list = () => local({action:'list'});
  function invite() {
    const {url,expires} = local({action:'invite'});
    assert.equal(expires,time + 2*minute);
    assert.equal(new URL(url).origin,origin);
    const ticket = new URL(url).hash.slice('#link='.length);
    assert.match(ticket,credential);
    assert.equal(url,origin+'/#link='+ticket);
    return ticket;
  }
  const request = ticket => remote({action:'request',ticket});
  const claim = proof => remote({action:'claim',proof});
  function pair() {
    const {proof,code} = request(invite());
    const {id} = list().pending;
    local({action:'approve',id});
    return {...claim(proof),id,code};
  }
  return {...api, list, invite, request, claim, pair, at:t=>{time=t;}};
}

test('link needs a separate host decision, returns one token and never lists credentials',()=>{
  const {invite,request,claim,local,list,authorized} = fixture();
  const ticket = invite();
  assert.deepEqual(list(),empty);
  assert.throws(()=>claim(ticket));
  const {proof,code,expires} = request(ticket);
  assert.match(proof,credential);
  assert.match(code,/^\d{6}$/);
  assert.equal(expires,start+2*minute);
  assert.throws(()=>request(ticket));
  assert.throws(()=>claim(ticket));
  assert.throws(()=>claim(code));
  assert.throws(()=>local({action:'approve',id:code}));
  assert.deepEqual(claim(proof),{waiting:true});
  const {pending} = list();
  const {id} = pending;
  assert.match(id,/^[\w-]{22}$/);
  assert.deepEqual(list(),{pending:{id,code,expires},sessions:[]});
  pending.expires = 0; // Lists are snapshots, never references to live grants.
  assert.deepEqual(local({action:'approve',id}),{ok:true});
  assert.throws(()=>local({action:'approve',id}));
  assert.throws(()=>local({action:'deny',id}));
  assert.deepEqual(list(),{...empty,approved:{id,code,expires}});
  assert.throws(()=>claim(code));
  assert.throws(()=>claim(ticket));
  const result = claim(proof);
  assert.equal(result.expires,start+lifetime);
  assert.match(result.token,credential);
  assert.equal(new Set([ticket,proof,result.token]).size,3);
  assert.throws(()=>claim(proof));
  assert.throws(()=>request(ticket));
  assert.deepEqual(list(),{pending:null,sessions:[{id,code,expires:result.expires}]});
  for (const other of [id,code,proof,ticket]) assert.equal(authorized(header(other)),false);
  assert(authorized(header(result.token)));
});

test('denial, replacement, cancellation and stale host actions leave no reusable ticket or pending proof',()=>{
  const {invite,request,claim,local,list} = fixture();
  const ticket = invite();
  const {proof} = request(ticket);
  const {id} = list().pending;
  assert.deepEqual(local({action:'deny',id}),{ok:true});
  assert.throws(()=>request(ticket));
  assert.throws(()=>claim(proof));
  assert.deepEqual(list(),empty);

  const old = invite(), next = invite();
  assert.throws(()=>request(old));
  const pending = request(next);
  assert.throws(()=>local({action:'approve',id}));
  assert.throws(()=>local({action:'deny',id}));
  assert.deepEqual(claim(pending.proof),{waiting:true});
  const current = request(invite());
  assert.throws(()=>claim(pending.proof));
  local({action:'approve',id:list().pending.id});
  assert.deepEqual(local({action:'cancel'}),{ok:true});
  assert.throws(()=>claim(current.proof));
  const unused = invite();
  local({action:'cancel'});
  assert.throws(()=>request(unused));
  const cancelled = request(invite());
  local({action:'cancel'});
  assert.throws(()=>claim(cancelled.proof));
  assert.deepEqual(list(),empty);
});

test('all steps share one two-minute window, while sessions expire twelve hours from claim',()=>{
  for (const state of ['open','pending','approved']) {
    const {invite,request,claim,local,list,at} = fixture();
    const ticket = invite();
    at(start + 119999);
    const proof = state === 'open' ? null : request(ticket).proof;
    const id = list().pending?.id;
    if (state === 'approved') local({action:'approve',id});
    at(start + 120000);
    assert.throws(()=>request(ticket));
    assert.throws(()=>local({action:'approve',id}));
    assert.throws(()=>claim(proof));
    assert.deepEqual(list(),empty);
  }
  const {invite,request,claim,local,list,at,authorized} = fixture();
  const {proof} = request(invite());
  local({action:'approve',id:list().pending.id});
  const claimed = start + 119999;
  at(claimed);
  const {token,expires} = claim(proof);
  assert.equal(expires,claimed+lifetime);
  at(expires-1);
  assert(authorized(header(token)));
  at(expires);
  assert.equal(authorized(header(token)),false);
  assert.deepEqual(list(),empty);
});

test('remote sign-out and local revocation remove only the intended session, and restart forgets all',()=>{
  const {pair,list,local,authorized,revokeSelf,request,invite,claim} = fixture();
  const a = pair(), b = pair();
  const {proof} = request(invite());
  const old = list();
  old.sessions[0].id = b.id;
  assert.equal(list().sessions[0].id,a.id);
  assert.throws(()=>revokeSelf(header(b.id)));
  assert.throws(()=>local({action:'revoke',id:a.token}));
  assert.deepEqual(revokeSelf(header(a.token)),{ok:true});
  assert.throws(()=>revokeSelf(header(a.token)));
  assert.equal(authorized(header(a.token)),false);
  assert(authorized(header(b.token)));
  assert.equal(fixture().authorized(header(b.token)),false);
  assert.deepEqual(local({action:'revoke',id:b.id}),{ok:true});
  assert.throws(()=>local({action:'revoke',id:b.id}));
  assert.equal(authorized(header(b.token)),false);
  assert.deepEqual(claim(proof),{waiting:true});
});

test('strict action, credential and bearer formats reject tampering without consuming valid approvals',()=>{
  const {pair,invite,request,claim,local,remote,list,authorized} = fixture();
  const {token} = pair();
  for (const value of [null,undefined,42,[],{},token,[header(token)],'bearer '+token,header(token+' '),
    header(' '+token),header(token+'\n'),header(token.slice(1)),header(token.slice(0,-1)+'='),
    header(token)+', '+header(token)]) assert.equal(authorized(value),false);
  assert(authorized(header(token)));
  const ticket = invite();
  const change = s => (s[0]==='x'?'y':'x') + s.slice(1);
  for (const bad of [null,undefined,[],{},[ticket],token,'',42,ticket+' ',change(ticket)]) {
    assert.throws(()=>request(bad));
  }
  const {proof} = request(ticket);
  const {id} = list().pending;
  for (const bad of [null,[],undefined,'list',{},Object.create({action:'list'}),
    {action:'approve',id},{action:'revoke',id},{action:'invite'},{action:'list'},
    {action:'claim',proof,ticket}]) assert.throws(()=>remote(bad));
  for (const bad of [null,[],undefined,'list',{},Object.create({action:'list'}),
    {action:'approve',id,extra:true},{action:'approve',id:[id]},{action:'claim',proof},
    {action:'cancel',id},{action:'invite',ticket}]) assert.throws(()=>local(bad));
  local({action:'approve',id});
  for (const bad of [ticket,token,change(proof),[proof],id,null,proof+'\n']) assert.throws(()=>claim(bad));
  assert(authorized(header(claim(proof).token)));
});

test('observed clock rollback and invalid readings invalidate both pending and active access',()=>{
  for (const time of [start-1,NaN,Infinity,Number.MAX_SAFE_INTEGER]) {
    const {pair,invite,request,claim,list,at,authorized} = fixture();
    const {token} = pair();
    const {proof} = request(invite());
    at(time);
    if (time === start-1) assert.deepEqual(list(),empty);
    else assert.throws(list,/clock/);
    at(start);
    assert.throws(()=>claim(proof));
    assert.equal(authorized(header(token)),false);
    assert.deepEqual(list(),empty);
  }
});

test('invitation origin must be HTTPS with no credentials, path, query or fragment',()=>{
  for (const bad of [null,'not an origin','http://192.168.1.7','https://user@host',
    origin+'/path',origin+'?x=y',origin+'#fragment',origin+'\n']) {
    assert.throws(()=>createLinks({origin:bad}));
  }
  assert(createLinks({origin:'https://localhost:443'}));
});

test('operator can limit active remote sessions and immediately reuse vacant slots',()=>{
  for (const bad of [null,false,-1,-Infinity,NaN,0.1,'1',Number.MAX_SAFE_INTEGER+1]) {
    assert.throws(()=>createLinks({origin,limit:bad}),/limit/);
  }
  assert.throws(()=>fixture(0).invite(),/limit/);
  const {invite,request,local,list,pair,at,authorized,revokeSelf} = fixture(2);
  const first = pair();
  request(invite());
  local({action:'deny',id:list().pending.id});
  const second = pair();
  assert.throws(invite,/limit/);
  assert.equal(list().sessions.length,2);
  local({action:'revoke',id:first.id});
  assert.equal(authorized(header(first.token)),false);
  const third = pair();
  assert.throws(invite,/limit/);
  revokeSelf(header(second.token));
  at(start+minute);
  const fourth = pair();
  assert.throws(invite,/limit/);
  at(start+lifetime);
  const fifth = pair();
  assert.equal(authorized(header(third.token)),false);
  assert(authorized(header(fourth.token)));
  assert(authorized(header(fifth.token)));
  assert.throws(invite,/limit/);
});

test('an approved session remains visible and revocable before the phone collects it',()=>{
  const {invite,request,claim,local,list}=fixture();
  const {proof}=request(invite());
  const {id}=list().pending;
  local({action:'approve',id});
  assert.equal(list().approved.id,id);
  local({action:'revoke',id});
  assert.throws(()=>claim(proof));
  assert.deepEqual(list(),empty);
});
