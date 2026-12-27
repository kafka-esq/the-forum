"""Check first contact between trusted 2.22.3 and 2.22.4 browser builds.

Run from the current main checkout. Pass two web directories, older first.
Only the site assets vary. Both profiles reach the same loopback relay.
"""
from importlib import import_module
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from time import monotonic
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

if not __debug__ or len(sys.argv) not in (3, 4):
    raise SystemExit('Use python3 -Bu bench/trials/card-versions.py OLD_WEB NEW_WEB [DELAY_MS]')
older, newer = (Path(arg).resolve(strict=True) for arg in sys.argv[1:3])
delay = int(sys.argv[3]) if len(sys.argv) == 4 else 0
if not 0 <= delay <= 1000:
    raise SystemExit('Choose a delay per relay request between 0 and 1000 milliseconds.')
for path, version in ((older, '2.22.3'), (newer, '2.22.4')):
    if 'source/' + version not in (path / 'index.html').read_text(encoding='utf-8'):
        raise SystemExit('Expected a web build of ' + version)

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'browser-tests'))
import meet
from meet import cold, first
import relay
from client import post

live = import_module('first-live')

# Switch the GET snapshot on the local HTTPS proxy between page loads. The
# old tab can still post to the same service while the new version is open.
# Keep this special fixture outside the distributed server and browser.
PROXY = """
import {createServer} from 'node:https';
import {request} from 'node:http';
import {readFileSync,existsSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {openMeeting} from './src/meet-server.mjs';
const host='127.0.0.1';
const proxy=createServer({
  key:readFileSync(process.env.TEST_KEY),cert:readFileSync(process.env.TEST_CERT)
}, async (req,res)=>{
  const get=req.method==='GET';
  if(!get && !(req.method==='POST' && req.url==='/relay')){
    res.writeHead(403).end();
    return;
  }
  if(!get && Number(process.env.DELAY_MS))await wait(Number(process.env.DELAY_MS));
  if(req.destroyed||res.destroyed)return;
  const server=get&&existsSync(process.env.USE_OLD)?previous.server:current.server;
  const upstream=request({host,port:server.address().port,path:req.url,
                          method:req.method,headers:req.headers},response=>{
    response.on('error',()=>res.destroy());
    res.writeHead(response.statusCode,response.headers);
    response.pipe(res);
  });
  upstream.on('error',()=>res.destroy());
  res.on('close',()=>{if(!res.writableFinished)upstream.destroy();});
  req.pipe(upstream);
});
await new Promise(resolve=>proxy.listen(0,host,resolve));
const base='https://'+host+':'+proxy.address().port;
const current=await openMeeting({port:0,base,root:process.env.FORUM_WEB,relay:true});
const previous=await openMeeting({port:0,base,root:process.env.OLD_WEB,relay:true});
console.log(base+'/');
"""


def check(engine, root, previous_starts, interrupted):
    switch = root / 'serve-previous'

    def select(use_previous):
        if use_previous:
            switch.touch()
        else:
            switch.unlink(missing_ok=True)

    with (patch.object(live, 'PROXY', PROXY), patch.object(live, 'WEB', newer),
          patch.dict(os.environ, USE_OLD=str(switch), OLD_WEB=str(older), DELAY_MS=str(delay)),
          live.site(root) as (base, pin), live.cards.profiles(engine, root, pin) as (a, b)):
        seen = {page: meet.observe(page, base) for page in (a, b)}
        select(previous_starts)
        a.goto(base)
        a.wait_for_function('navigator.serviceWorker.controller !== null')
        first.register(a, first.HOST)
        invitation, code = live.link(a, base, '#layout')
        select(not previous_starts)
        first.welcome(b, base, invitation.split('#join=')[1])
        first.register(b, first.GUEST)
        live.cards.approve(b, code)
        reply, other = live.link(b, base, '#sheet')
        select(previous_starts)
        a.goto(reply)
        live.cards.approve(a, other)
        select(False)
        old, new = (a, b) if previous_starts else (b, a)
        assert 'source/2.22.3' in old.content() and 'source/2.22.4' in new.content()
        room = a.locator(cold.CURRENT).get_attribute('data-key')
        assert room and room == b.locator(cold.CURRENT).get_attribute('data-key')
        expect(old.locator(live.LIVE)).to_have_count(0)
        first.enter(old, '#dismiss')
        relay.choice(old, seen[old])
        live.choice(new, base)
        assert not any(seen.values())
        if interrupted:
            # The site stops forwarding just after both cards are saved.
            # Switching routes or losing the saved conversation would make
            # the helper's availability a condition of keeping a contact.
            new.route(base + 'relay', lambda route: route.fulfill(status=503))
            first.enter(new, live.LIVE)
            expect(new.locator('#relay-problem')).to_be_visible(timeout=12000)
            expect(new.locator('#sheet [data-act=pack]')).to_be_visible()
            expect(new.locator('#matching')).to_have_count(0)
            assert not seen[old] and len(seen[new]) == 1
            assert seen[new][0].response().status == 503
            new.unroute(base + 'relay')
            first.enter(new, '#sheet [data-act=together]')
            expect(new.locator(relay.VIA)).to_be_visible()
            assert len(seen[new]) == 1
            print('PASS site unavailable, file offered and retry waited for a fresh choice')
        a.wait_for_function('Date.now() % 300000 < 294000')
        start = monotonic()
        for page in a, b:
            first.enter(page, live.LIVE if page == new and not interrupted else relay.VIA)
            if page == a:
                expect(a.locator('#relay-wait')).to_be_visible()
                assert not seen[b]
        meet.approve(a, b, room, None, lambda: None)
        approved = monotonic()
        post(a, relay.OPENING)
        expect(b.locator('.bubble')).to_have_text(relay.OPENING, timeout=12000)
        post(b, relay.ANSWER)
        for page in a, b:
            expect(page.locator('.bubble')).to_have_text([relay.OPENING, relay.ANSWER], timeout=12000)
            relay.inspect(seen[page], base, [*cold.public_ids(page), room, invitation, reply])
        print('PASS first invitation from', '2.22.3' if previous_starts else '2.22.4',
              'and a two-way conversation after both approvals',
              f'({delay} ms added per POST, {approved-start:.2f} s to connect, '
              f'{monotonic()-approved:.2f} s for a message and reply)')


with sync_playwright() as pw:
    for previous_starts, interrupted in ((False, False), (True, False), (False, True)):
        with TemporaryDirectory() as tmp:
            check(pw.chromium, Path(tmp), previous_starts, interrupted)
