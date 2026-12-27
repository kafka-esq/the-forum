// Run node --test research/help-window-check.mjs after npm run build:web.
// Disposable control windows and guest links only. Never print credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import {request} from 'node:http';
import {setTimeout as pause} from 'node:timers/promises';
import {format} from 'node:util';
import nacl from 'tweetnacl';
import {openMeeting} from '../src/meet-server.mjs';
import {guestCaller, guestCode} from './guest-link.mjs';
import {relayExchange} from './guest-host.mjs';
import {openHelpWindow} from './help-window.mjs';

const claim = {action:'claim'}, status = {action:'status'};
const create = sites => ({action:'create', sites});
const bearer = token => ({authorization:'Bearer '+token});
function refused(response) {
  assert.ok(response.status >= 400 && response.status < 500, 'Expected a refused request.');
}
function read(response) {
  assert.equal(response.status, 200);
  try { return JSON.parse(response.body); }
  catch { assert.fail('Expected a JSON reply.'); }
}

async function setup(t, options) {
  const logs = [];
  for (const method of ['log','info','warn','error','debug'])
    t.mock.method(console, method, (...args) => logs.push(format(...args)));
  const app = await openHelpWindow(options);
  t.after(() => app.close());
  const match = /^http:\/\/127\.0\.0\.1:(\d+)\/#setup=([\w-]{43})$/.exec(app.url);
  assert.ok(match, 'Expected a one-use local launch link.');
  const [,port,launch] = match, origin = 'http://127.0.0.1:'+port;
  let token;
  const privateData = text => [launch,token].some(secret => secret && text.includes(secret));
  t.after(() => assert.ok(!logs.some(privateData), 'Control credential in console output.'));

  // Connect only to our listener, even when testing an incorrect Host header.
  async function send(body, headers={}) {
    const post = body !== undefined;
    const reqHeaders = post ? {origin, 'content-type':'application/json', ...headers} : headers;
    if (reqHeaders.origin === null) delete reqHeaders.origin;
    const response = await new Promise((resolve,reject) => {
      const req = request({hostname:'127.0.0.1', port, agent:false, path:post?'/control':'/',
        method:post?'POST':'GET', headers:reqHeaders, signal:AbortSignal.timeout(5000)}, res => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', part => { body += part; });
        res.on('error', reject);
        res.on('end', () => resolve({status:res.statusCode, headers:res.headers, body}));
      });
      req.on('error', reject);
      req.end(post ? JSON.stringify(body) : undefined);
    });
    assert.ok(!privateData(JSON.stringify(response)), 'Control credential echoed in HTTP response.');
    assert.ok(!response.headers['set-cookie'] && !response.headers['access-control-allow-origin']);
    assert.equal(response.headers['cache-control'],'no-store');
    return response;
  }
  function own(response) {
    const data = read(response);
    assert.ok(Object.keys(data).length === 1 && /^[\w-]{43}$/.test(data.token) && data.token !== launch);
    token = data.token;
    assert.ok(!privateData(JSON.stringify(response.headers)));
  }
  const control = (body,headers) => send(body, {...bearer(token),...headers});
  return {app, send, launch, own, control, async claim() { own(await send(claim,bearer(launch))); }};
}

test('only one tab can claim the launch link and only its new credential controls the window', async t => {
  const {send, launch, own, control} = await setup(t);
  const page = await send();
  assert.equal(page.status, 200);
  assert.ok(/\bid=["']first-site["']/.test(page.body));
  const bad = [{origin:null}, {origin:'null'}, {origin:'https://elsewhere.invalid'},
    {host:'elsewhere.invalid'}, {cookie:'other=1'}, {'content-type':'text/plain'},
    {'sec-fetch-site':'cross-site'}, {'proxy-authorization':'Basic example'}];
  refused(await send(claim));
  refused(await send(status,bearer(launch)));
  for (const headers of bad) refused(await send(claim,{...bearer(launch), ...headers}));
  const race = await Promise.all([send(claim,bearer(launch)), send(claim,bearer(launch))]);
  assert.equal(race.filter(r => r.status === 200).length, 1);
  refused(race.find(r => r.status !== 200));
  own(race.find(r => r.status === 200));
  refused(await send(claim,bearer(launch)));
  refused(await send(status,bearer(launch)));
  refused(await send(status));
  refused(await control(claim));
  for (const headers of bad) refused(await control(status,headers));
  refused(await control({action:'status',extra:'x'.repeat(2100)}));
  const state = read(await control(status));
  assert.equal(state.phase,'setup');
  assert.ok([state.sites,state.tickets,state.codes].every(a => Array.isArray(a) && !a.some(Boolean)));
  assert.ok((await send()).body === page.body);
});

test('strict origin review is local and a second create cannot replace the two tickets', async t => {
  const outgoing = t.mock.method(globalThis,'fetch',() => { throw Error('Unexpected request'); });
  const ui = await setup(t);
  await ui.claim();
  const sites = ['https://first.invalid','https://second.invalid'];
  for (const value of ['http://127.0.0.1:8080', 'http://second.invalid', 'https://name@second.invalid',
    'https://second.invalid/path', 'https://second.invalid?query', 'https://second.invalid#fragment',
    'https://second.invalid//', 'https://second.invalid:0', 'file:///', null])
    refused(await ui.control(create([sites[0],value])));
  for (const values of [[sites[0]], [...sites,sites[0]], [sites[0],sites[0]+'/']])
    refused(await ui.control(create(values)));
  const first = read(await ui.control(create([sites[0]+'/',sites[1]])));
  assert.deepEqual(first.sites, sites);
  assert.equal(first.tickets.length, 2);
  assert.ok(first.tickets.every(s => s.startsWith('FG1.')) && first.tickets[0] !== first.tickets[1]);
  const replay = await ui.send(status,bearer(ui.launch));
  refused(replay);
  assert.ok(!first.tickets.some(ticket => replay.body.includes(ticket)));
  refused(await ui.control(create(sites)));
  const next = read(await ui.control(status));
  assert.ok(next.tickets.every((ticket,i) => ticket === first.tickets[i]) && next.tickets.length === 2);
  assert.equal(outgoing.mock.callCount(),0);
});

for (const wrongSeat of [false,true]) {
  test((wrongSeat?'another seat’s':'a malformed')+' reply is rejected before contacting a site', async t => {
    const outgoing = t.mock.method(globalThis,'fetch',() => { throw Error('Unexpected request'); });
    const ui = await setup(t,{testSites:true});
    await ui.claim();
    const sites = ['http://127.0.0.1:9011','http://127.0.0.1:9012'];
    for (const wrong of ['https://elsewhere.invalid','http://localhost:8092','http://127.0.0.1'])
      refused(await ui.control(create([sites[0],wrong])));
    const {tickets} = read(await ui.control(create(sites)));
    const guest = guestCaller({nacl,ticket:tickets[0]});
    t.after(guest.stop);
    const reply = wrongSeat ? guest.reply : 'not a reply';
    refused(await ui.control({action:'connect',index:1,reply}));
    assert.equal(outgoing.mock.callCount(),0);
  });
}

async function until(ready) {
  const deadline = performance.now()+4000;
  while (!await ready()) {
    assert.ok(performance.now()<deadline, 'Expected a guest transition on loopback.');
    await pause(10);
  }
}

async function site(t) {
  const server = await openMeeting({port:0,relay:true});
  t.after(() => server.close());
  return {origin:server.address, exchange:relayExchange(server.address), pending:server.pending};
}

test('two separate local sites require both comparisons and both guest decisions before carrying',
  {timeout:15000}, async t => {
    const endpoints = await Promise.all([site(t),site(t)]);
    const sites = endpoints.map(s => s.origin);
    const ui = await setup(t,{testSites:true});
    await ui.claim();
    const {tickets} = read(await ui.control(create(sites)));
    const bindings = [], active = [], ended = new Set();
    const guests = tickets.map((ticket,i) => {
      const guest = guestCaller({nacl,ticket,onCompare:b => { bindings[i]=b; },
        onActive:n => { active[i]=n; },onClose:() => ended.add(i)});
      t.after(guest.stop);
      return guest;
    });
    const state = async () => read(await ui.control(status));
    const approve = codes => ui.control({action:'approve',codes});
    const connect = index => ({action:'connect',index,reply:guests[index].reply});
    refused(await approve(['','']));
    refused(await ui.control({...connect(1),index:2}));
    refused(await ui.control({...connect(1),site:sites[0]}));
    for (const i of [1,0]) {
      const [response] = await Promise.all([ui.control(connect(i)), guests[i].start(endpoints[i])]);
      assert.equal(read(response).phase,'waiting');
      await until(async () => (await state()).codes[i] === guestCode(bindings[i]));
      refused(await ui.control(connect(i)));
      if (i===1) refused(await approve((await state()).codes));
    }
    const codes = bindings.map(guestCode);
    refused(await approve([...codes].reverse()));
    guests[0].approve(bindings[0]);
    assert.equal(read(await approve(codes)).phase,'approved');
    refused(await approve(codes));
    assert.equal((await state()).phase,'approved');
    assert.equal(active.length,0);
    guests[1].approve(bindings[1]);
    await until(async () => active.filter(Boolean).length===2 && (await state()).phase==='active');
    const current = await state();
    assert.ok(current.number && active.every(n => n===current.number));
    const last = read(await ui.control({action:'stop'}));
    assert.equal(last.phase,'ended');
    assert.ok(!last.tickets.length && !last.sites.length && !last.codes.some(Boolean) && !last.number);
    await ui.app.done;
    await until(() => ended.size===2 && endpoints.every(s => s.pending()===0));
  });

test('outer shutdown cancels a pending exchange without waiting for the absent guest',
  {timeout:6000}, async t => {
    const first = await site(t), second = await site(t);
    const ui = await setup(t,{testSites:true});
    await ui.claim();
    const {tickets} = read(await ui.control(create([first.origin,second.origin])));
    const guest = guestCaller({nacl,ticket:tickets[0]});
    t.after(guest.stop);
    read(await ui.control({action:'connect',index:0,reply:guest.reply}));
    await until(() => first.pending()===1);
    assert.equal(second.pending(),0);
    ui.app.close();
    await ui.app.done;
    await until(() => first.pending()===0);
  });

test('polling a stopped window cannot prolong the listener', {timeout:4000}, async t => {
  const ui = await setup(t);
  await ui.claim();
  assert.equal(read(await ui.control({action:'stop'})).phase,'ended');
  let closed = false;
  ui.app.done.then(() => { closed=true; });
  const end = performance.now()+1000;
  while (!closed && performance.now()<end) {
    try { assert.equal(read(await ui.control(status)).phase,'ended'); }
    catch (e) {
      if (!['ECONNREFUSED','ECONNRESET'].includes(e.code)) throw e;
      break;
    }
    await pause(20);
  }
  assert.ok(closed,'Background controls kept a stopped window alive.');
});

test('a missing heartbeat closes the claimed listener', {timeout:4000}, async t => {
  const ui = await setup(t,{heartbeatMs:350});
  await ui.claim();
  assert.equal(read(await ui.control(status)).phase,'setup');
  await ui.app.done;
  await assert.rejects(ui.send(), {code:'ECONNREFUSED'});
});

test('a late heartbeat after suspension cannot revive a window before its timer runs',
  {timeout:4000}, async t => {
    const ui = await setup(t);
    await ui.claim();
    const late = Date.now()+16000;
    t.mock.method(Date,'now',() => late);
    await assert.rejects(ui.control(status), {code:'ECONNRESET'});
    await ui.app.done;
  });

test('outer shutdown is idempotent even before a tab claims the link', {timeout:4000}, async t => {
  const ui = await setup(t);
  await Promise.all([ui.app.close(),ui.app.close(),ui.app.done]);
  await assert.rejects(ui.send(), {code:'ECONNREFUSED'});
});
