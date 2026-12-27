"""Quit both Chromium processes, stop the web host, then reopen from disk.

Build the web client first. Optionally pass an extracted website's web/
directory to test that exact build. NATIVE_LAN=1 disables loopback assistance.
"""
from contextlib import contextmanager, ExitStack
from functools import partial
from http.server import ThreadingHTTPServer
from importlib import import_module
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import Error as BrowserError, expect, sync_playwright

from client import Quiet, WEB, fits, post
from direct import launch_options, loopback_fixture

first = import_module('return')
CURRENT = first.ROOMS + '[aria-current=true]'
DRAFT = 'Can we take the west path?'
TRANSIENT = 'I might be free Thursday.'
OFFLINE = 'I found another route.'
ANSWER = 'We can start earlier.'
LATER = 'Are the gates open at eight?'


@contextmanager
def pair(pw, root, offline):
    """Each persistent context owns a separate browser and a separate disk directory."""
    native = bool(os.getenv('NATIVE_LAN'))
    errors = []
    with ExitStack() as stack:
        pages = []
        for name, width in [('one', 1200), ('two', 375)]:
            ctx = pw.chromium.launch_persistent_context(
                user_data_dir=str(root/name), executable_path=os.getenv('CHROMIUM'),
                viewport={'width': width, 'height': 825}, offline=offline,
                args=[] if native else launch_options, reduced_motion='reduce')
            stack.callback(ctx.close)
            if not native:
                # Only the candidate addresses change. The connection still
                # uses Chromium's real WebRTC data channels and UDP sockets.
                ctx.add_init_script(loopback_fixture)
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            page.on('pageerror', lambda e: errors.append(type(e).__name__))
            page.set_default_timeout(15000)
            pages.append(page)
        yield pages
    assert all(t.is_closed() for t in pages), 'One of the browsers stayed open.'
    assert not errors, 'A script failed during the browser session.'


def public_ids(page):
    # Only compare public identity and contact IDs. Do not log or export secrets.
    return page.evaluate("""()=>new Promise((resolve,reject)=>{
        const req=indexedDB.open('common-room-pocket-v2');
        req.onupgradeneeded=()=>req.transaction.abort();
        req.onerror=()=>reject(Error('No profile'));
        req.onsuccess=()=>{
            const db=req.result,tx=db.transaction(['device','contacts']);
            const self=tx.objectStore('device').get('self');
            const peers=tx.objectStore('contacts').getAllKeys();
            tx.oncomplete=()=>{db.close();resolve([self.result.profile.id,...peers.result]);};
            tx.onabort=()=>reject(Error('Local profile unavailable'));
        };
    })""")


def relaunch(page, url, identity, selected):
    response = page.goto(url)
    assert response and response.ok and response.from_service_worker
    assert page.evaluate('!!navigator.serviceWorker.controller')
    # A freshly launched persistent Chromium profile can report onLine even
    # when networking is disabled. Verify the actual block in another tab.
    # The worker handles only exact asset URLs, so this query must bypass it.
    probe = page.context.new_page()
    try:
        probe.goto(url + '?offline-probe=1', timeout=5000)
    except BrowserError as error:
        if 'net::ERR_INTERNET_DISCONNECTED' not in str(error):
            raise
    else:
        raise AssertionError('The offline context could reach the site.')
    finally:
        probe.close()
    expect(page.locator(first.ROOMS)).to_have_count(2)
    assert first.counts(page) == [1, 1]
    assert public_ids(page) == identity, 'Identity or approved contact changed.'
    assert page.locator(CURRENT).get_attribute('data-key') == selected, 'Active room changed.'
    expect(page.locator('#sheet')).to_be_hidden()
    first.open_room(page, selected)
    expect(page.locator('#ribbon [data-act=more-ways]')).to_be_visible()


def chat_history(page, chat, *later):
    first.open_room(page, chat)
    expect(page.locator('#messages .bubble')).to_have_text([first.HELLO, first.REPLY, *later], timeout=12000)
    fits(page)


def board_history(page, *replies):
    expect(page.locator('.topic h3')).to_have_text(first.TOPIC)
    expect(page.locator('.topic .response')).to_have_count(len(replies), timeout=12000)
    for reply in replies:
        expect(page.locator('.response .body').filter(has_text=reply)).to_have_count(1)
    if DRAFT in replies:
        nested = page.locator('.response[data-depth="2"]').filter(has_text=DRAFT)
        expect(nested.locator('.branch-parent')).to_contain_text(first.NOTE)
    else:
        expect(page.locator('#messages')).not_to_contain_text(DRAFT)
    fits(page)


def check_draft(page):
    expect(page.locator('#write')).to_have_value(DRAFT)
    expect(page.locator('#replying')).to_contain_text(first.NOTE)
    assert page.evaluate('text=>![localStorage,sessionStorage].some(s=>JSON.stringify(s).includes(text))', DRAFT)


def enable_drafts(page):
    first.enter(page, '#me [aria-label=Settings]')
    checkbox = page.locator('#remember-drafts')
    expect(checkbox).not_to_be_checked()
    checkbox.check()
    expect(checkbox).to_be_enabled()
    expect(checkbox).to_be_checked()
    first.enter(page, '#dismiss')


def invitation(page):
    page.locator('#outgoing, #sheet [data-act=invite]').first.wait_for(state='attached')
    assert page.locator('#outgoing').count() == 1, 'No local WebRTC candidate for an invitation.'
    return page.locator('#outgoing').input_value()


def run(pw, root, web):
    assert (web/'index.html').is_file(), 'Build the browser client first with npm run build:web.'
    print('WebRTC candidates:', 'native' if os.getenv('NATIVE_LAN') else 'loopback fixture')
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(web))) as server:
        url = f'http://127.0.0.1:{server.server_port}/'
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with pair(pw, root, False) as (a, b):
                for page in (a, b):
                    page.goto(url)
                    page.wait_for_function('navigator.serviceWorker.controller !== null')
                first.register(a, first.HOST)
                first.enter(a, '#client [data-act=invite]:visible')
                offer = invitation(a)
                b.evaluate("code=>{location.hash='join='+code}", offer)
                expect(b.locator('#client h1')).to_contain_text(first.HOST)
                first.register(b, first.GUEST)
                initial = first.complete(a, b, True)
                ids = public_ids(a)
                assert len(ids) == 2 and ids[0] != ids[1] and public_ids(b) == ids[::-1]
                chat = a.locator(CURRENT).get_attribute('data-key')
                board = a.locator(first.ROOMS+'[aria-current=false]').get_attribute('data-key')
                assert chat and board and chat != board
                post(a, first.HELLO)
                expect(b.locator('#messages')).to_contain_text(first.HELLO)
                post(b, first.REPLY)
                expect(a.locator('#messages')).to_contain_text(first.REPLY)
                for page in (a, b):
                    first.open_room(page, board)
                post(a, first.TOPIC)
                expect(b.locator('.topic h3')).to_have_text(first.TOPIC)
                first.enter(b, '.topic [data-act=reply]')
                post(b, first.NOTE)
                board_history(a, first.NOTE)
                enable_drafts(a)
                first.enter(a, '.response [data-act=reply]')
                a.fill('#write', DRAFT)
                expect(a.locator('#web-draft-status')).to_contain_text('Draft saved here')
                check_draft(a)
                chat_history(b, chat)
                b.fill('#write', TRANSIENT)
                expect(b.locator('#write')).to_have_value(TRANSIENT)
        finally:
            server.shutdown()
    print('PASS approved pair exchanged chat and threaded posts, then both browsers and the web host exited')

    # The web server remains closed for every subsequent navigation.
    with pair(pw, root, True) as (a, b):
        relaunch(a, url, ids, board)
        relaunch(b, url, ids[::-1], chat)
        board_history(a, first.NOTE)
        check_draft(a)
        expect(b.locator('#write')).to_have_value('')
        print('PASS the chosen board draft and its parent returned, the default chat draft stayed temporary')
        chat_history(a, chat)
        expect(a.locator('#write')).to_have_value('')
        chat_history(b, chat)
        post(a, OFFLINE)
        first.open_room(b, board)
        board_history(b, first.NOTE)
        expect(b.locator('#write')).to_have_value('')
        first.enter(b, '.topic > [data-act=reply]')
        post(b, ANSWER)
        first.open_room(a, board)
        board_history(a, first.NOTE)
        chat_history(b, chat)
    print('PASS offline cold start restored identities, contacts, distinct room selections and histories')

    with pair(pw, root, True) as (a, b):
        relaunch(a, url, ids, board)
        relaunch(b, url, ids[::-1], chat)
        board_history(a, first.NOTE)
        check_draft(a)
        chat_history(a, chat, OFFLINE)
        chat_history(b, chat)
        first.open_room(b, board)
        board_history(b, first.NOTE, ANSWER)
        first.open_room(a, board)
        print('PASS offline chat and board reply survived a second complete browser exit separately')
        for page in (a, b):
            page.context.set_offline(False)
        first.enter(a, '#ribbon [data-act=more-ways]')
        first.enter(a, '#sheet [data-act=reconnect]')
        new_offer = invitation(a)
        assert new_offer.startswith('CR2.') and offer != new_offer
        b.evaluate("code=>{location.hash='join='+code}", new_offer)
        expect(b.locator('#sheet [data-act=accept-direct]')).to_be_visible()
        assert first.complete(a, b, False) != initial
        for page in (a, b):
            board_history(page, first.NOTE, ANSWER)
        check_draft(a)
        expect(b.locator('#write')).to_have_value('')
        for page in (a, b):
            chat_history(page, chat, OFFLINE)
        post(b, LATER)
        expect(a.locator('#messages')).to_contain_text(LATER)
        for page in (a, b):
            first.open_room(page, board)
            board_history(page, first.NOTE, ANSWER)
        check_draft(a)
        first.enter(a, '#deliver')
        expect(a.locator('#write')).to_have_value('')
        expect(a.locator('#replying')).to_be_hidden()
        for page in (a, b):
            board_history(page, first.NOTE, ANSWER, DRAFT)
    print('PASS a new comparison and both approvals synchronized the missed posts in both directions')

    with pair(pw, root, True) as (a, b):
        for page, identity in ((a, ids), (b, ids[::-1])):
            relaunch(page, url, identity, board)
            board_history(page, first.NOTE, ANSWER, DRAFT)
            expect(page.locator('#write')).to_have_value('')
            expect(page.locator('#replying')).to_be_hidden()
            chat_history(page, chat, OFFLINE, LATER)
            expect(page.locator('#write')).to_have_value('')
    print('PASS sending cleared the saved reply, including its target, across another complete exit')
    print('PASS both independently reopened from disk offline with the complete synchronized histories')


if __name__ == '__main__':
    with TemporaryDirectory() as directory, sync_playwright() as pw:
        run(pw, Path(directory), Path(sys.argv[1]).resolve() if len(sys.argv)>1 else WEB)
