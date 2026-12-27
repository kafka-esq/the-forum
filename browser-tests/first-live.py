"""Two strangers to live chat through one private HTTPS site, without WebRTC.

Run python3 -Bu browser-tests/first-live.py after npm run build:web.
Uses Chromium, OpenSSL, Node.js and disposable loopback-only fixtures.
"""
from contextlib import contextmanager
from importlib import import_module
import os
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
import traceback
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from client import WEB, fits, post
from focus import activate
import meet
from meet import cold, first
import relay

cards = import_module('contact-link')
LIVE = '#sheet [data-act=first-live]'

# As in relay-https.py, terminate TLS only on loopback. Also forward GET
# so the normal meeting server supplies the client and its capability flags.
PROXY = """
import {createServer} from 'node:https';
import {request} from 'node:http';
import {readFileSync} from 'node:fs';
import {openMeeting} from './src/meet-server.mjs';
const host='127.0.0.1';
let app;
const proxy=createServer({
  key:readFileSync(process.env.TEST_KEY),cert:readFileSync(process.env.TEST_CERT)
}, (req,res)=>{
  if(!app || !(req.method==='GET' || req.method==='POST' && req.url==='/relay')){
    res.writeHead(403).end();
    return;
  }
  const upstream=request({host,port:app.server.address().port,path:req.url,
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
app=await openMeeting({port:0,base,root:process.env.FORUM_WEB,relay:true});
console.log(base+'/');
"""


@contextmanager
def site(root):
    # Reuse the contact-link fixture's disposable certificate and SPKI pin.
    with cards.site(WEB, root) as (_, pin):
        pass
    env = dict(os.environ, TEST_CERT=str(root/'local.crt'), TEST_KEY=str(root/'local.key'),
               FORUM_WEB=str(WEB))
    with subprocess.Popen(['node', '--input-type=module', '-e', PROXY], cwd=meet.ROOT, env=env,
                          stdout=subprocess.PIPE, text=True, stderr=subprocess.DEVNULL) as child:
        try:
            base = child.stdout.readline().strip()
            assert re.fullmatch(r'https://127\.0\.0\.1:\d+/', base)
            yield base, pin
        finally:
            child.terminate()


def link(page, base, panel):
    first.enter(page, panel + ' [data-act=card-link]')
    expect(page.locator('#sheet-title')).to_have_text('My contact link')
    url = page.locator('#outgoing').input_value()
    assert url.startswith(base + '#join=CRC2.')
    return url, page.locator('#sheet .pair-code').inner_text()


def choice(page, base):
    expect(page.locator(LIVE)).to_be_visible()
    expect(page.locator(LIVE)).to_have_text('Connect via this site')
    expect(page.locator(LIVE)).to_have_attribute('aria-describedby', 'first-live-note first-live-privacy')
    note = page.locator('#first-live-note')
    expect(note).to_be_visible()
    expect(note).to_contain_text(urlsplit(base).netloc)
    privacy = page.locator('#first-live-privacy')
    expect(privacy).to_be_visible()
    expect(privacy).to_contain_text('network addresses, timing and traffic volume')
    expect(privacy).to_contain_text('both approve')
    fits(page)


def connect(a, b, base):
    seen = [meet.observe(page, base) for page in (a, b)]
    a.goto(base)
    a.wait_for_function('navigator.serviceWorker.controller !== null')
    first.register(a, first.HOST)
    invitation, code = link(a, base, '#layout')
    expect(a.locator(LIVE)).to_have_count(0)
    first.welcome(b, base, invitation.split('#join=')[1])
    first.register(b, first.GUEST)
    cards.approve(b, code)
    choice(b, base)
    reply, other = link(b, base, '#sheet')
    expect(b.locator('#sheet-body p').first).to_contain_text('Connect via this site')
    choice(b, base)
    cards.enlarged(b, LIVE)
    b.evaluate("document.documentElement.style.removeProperty('font-size')")
    a.goto(reply)
    cards.approve(a, other)
    choice(a, base)
    assert a.url == b.url == base
    ids = cold.public_ids(a)
    assert len(ids) == 2 and cold.public_ids(b) == ids[::-1]
    room = a.locator(cold.CURRENT).get_attribute('data-key')
    assert room and b.locator(cold.CURRENT).get_attribute('data-key') == room

    # Leave both original sheets open. A second tab in the same profile
    # saves a real post so an early sync would be observable on Robin's side.
    tab = a.context.new_page()
    extra = meet.observe(tab, base)
    tab.goto(base)
    first.open_room(tab, room)
    post(tab, relay.OPENING)
    tab.close()
    expect(a.locator('#messages')).to_contain_text(relay.OPENING)
    choice(a, base)
    assert not any(seen) and not extra
    print('PASS two verified links, mobile return link and local post without a connection request')

    def separate():
        expect(b.locator('#messages')).not_to_contain_text(relay.OPENING)
        assert [meet.saved_events(page, room) for page in (a, b)] == [[1, 0], [0, 0]]

    separate()
    a.wait_for_function('Date.now() % 300000 < 294000')
    with a.expect_request(base+'relay'):
        activate(a, a.locator(LIVE))
    expect(a.locator('#relay-wait')).to_be_visible()
    assert not seen[1]
    activate(b, b.locator(LIVE))
    meet.approve(a, b, room, None, separate)
    expect(b.locator('.bubble')).to_have_text(relay.OPENING, timeout=12000)
    post(b, relay.ANSWER)
    for page, requests in zip((a, b), seen):
        expect(page.locator('.bubble')).to_have_text([relay.OPENING, relay.ANSWER], timeout=12000)
        relay.inspect(requests, base, [*ids, room, invitation, reply])
        fits(page)
    print('PASS keyboard connection, two approvals before sync and a live reply through the site')
    return invitation, reply, ids, room


def test(engine, root):
    with site(root) as (base, pin), cards.profiles(engine, root, pin) as (a, b):
        invitation, reply, ids, room = connect(a, b, base)

    # No host, no pin exception and fresh browser processes.
    with cards.profiles(engine, root) as (a, b):
        for page, url, expected in ((a, reply, ids), (b, invitation, ids[::-1])):
            page.context.set_offline(True)
            cards.reopen(page, base, url, expected, room, relay.ANSWER)
            expect(page.locator('.bubble')).to_have_text([relay.OPENING, relay.ANSWER])
        print('PASS both original identities and both posts after quitting and reopening offline')


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) != 1:
        sys.exit('Use python3 -Bu browser-tests/first-live.py')
    assert (WEB/'index.html').is_file(), 'Run npm run build:web first.'
    try:
        with TemporaryDirectory() as tmp, sync_playwright() as pw:
            test(pw.chromium, Path(tmp).resolve())
    except Exception as err:
        # Keep contact links and comparison codes out of CI output.
        lines = [frame.lineno for frame in traceback.extract_tb(err.__traceback__)
                 if frame.filename == __file__]
        sys.exit(f'FAIL {type(err).__name__}, first-live.py lines {lines}')
