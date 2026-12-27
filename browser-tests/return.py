"""First invitation and return to a board. Build with npm run build:web first.

Set FORUM_WELCOME_SCREENSHOT=1 to capture only the fictional invitee's landing.
"""
from functools import partial
from http.server import ThreadingHTTPServer
import os
from pathlib import Path
import re
import threading

from playwright.sync_api import expect, sync_playwright

from client import WEB, Quiet, fits, post
from direct import launch_options, loopback_fixture


HOST, GUEST = 'River', 'Robin'
HELLO, REPLY = 'Still free this weekend?', 'See you Saturday.'
TOPIC = 'Meet at the footbridge'
LATER, NOTE = 'Pack a raincoat', 'See you on the west side.'
ROOMS = '#list [data-act=open]'


def enter(page, selector):
    button = page.locator(selector)
    expect(button).to_be_visible()
    button.focus()
    expect(button).to_be_focused()
    button.press('Enter')


def counts(page):
    # Count records without reading either person's private keys or history.
    return page.evaluate("""() => new Promise((resolve, reject) => {
      const request = indexedDB.open('common-room-pocket-v2');
      request.onupgradeneeded = () => request.transaction.abort();
      request.onerror = () => reject(Error('No local database'));
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction(['device', 'contacts'], 'readonly');
        const records = [tx.objectStore('device').count('self'), tx.objectStore('contacts').count()];
        tx.oncomplete = () => { db.close(); resolve(records.map(r => r.result)); };
        tx.onabort = () => { db.close(); reject(Error('Unable to read record counts')); };
      };
    })""")


def welcome(page, base, code):
    # Force an initial navigation instead of dispatching a hashchange event.
    page.goto('about:blank')
    page.goto(base+'#join='+code)
    expect(page.locator('#client h1')).to_contain_text(HOST)
    expect(page.locator('#nickname')).to_have_value('')
    expect(page.locator('[data-act=decline-invite]')).to_be_visible()
    page.wait_for_function('navigator.serviceWorker.controller !== null')
    assert page.url == base
    assert counts(page) == [0, 0]
    fits(page)


def screenshot(page):
    page.tap('.brandhero .brand')
    page.evaluate('document.fonts.ready')
    assert page.viewport_size == {'width': 375, 'height': 812}
    assert page.evaluate('devicePixelRatio') == 2
    assert '#' not in page.url and '?' not in page.url
    assert not re.search(r'CR2\.|https?://|#join=|[\w-]{43}|(?:\d+\.){3}\d+|(?:[0-9A-F]{4} ){4}',
                         page.locator('body').inner_text())
    expect(page.locator('#nickname')).to_have_value('')
    expect(page.locator('#sheet')).to_be_hidden()
    path = Path(__file__).resolve().parents[1]/'docs'/'images'/'first-invite.png'
    page.screenshot(path=str(path), caret='hide', animations='disabled')


def register(page, name):
    page.fill('#nickname', name)
    page.press('#nickname', 'Enter')
    expect(page.locator('#layout')).to_be_attached()
    fits(page)


def complete(host, guest, initial):
    # Exchange the answer as text, then require a fresh comparison and both
    # approvals even when these two profiles already know each other.
    enter(guest, '#sheet [data-act=accept-direct]')
    answer = guest.locator('#outgoing').input_value()
    assert answer.startswith('CR2.')
    fits(guest)
    enter(host, '#sheet [data-act=receive]')
    host.fill('#input-code', answer)
    enter(host, '#paste button')
    enter(host, '#sheet [data-act=accept-direct]')
    for page in (host, guest):
        expect(page.locator('#matching')).to_be_visible(timeout=12000)
        fits(page)
    code = host.locator('#matching').inner_text().split()
    assert len(code) == 5 and code == guest.locator('#matching').inner_text().split()
    enter(host, '#sheet [data-act=approve]')
    expect(guest.locator('#matching')).to_be_visible()
    for page in (host, guest):
        assert counts(page) == [1, 0 if initial else 1]
    enter(guest, '#sheet [data-act=approve]')
    for page in (host, guest):
        expect(page.locator('#sheet')).to_be_hidden(timeout=12000)
        expect(page.locator(ROOMS)).to_have_count(2)
        assert counts(page) == [1, 1]
        fits(page)
    return code


def open_room(page, key):
    if page.locator('#title [data-act=back]').is_visible():
        enter(page, '#title [data-act=back]')
    enter(page, ROOMS+'[data-key="'+key+'"]')
    expect(page.locator('#write')).to_be_visible()
    fits(page)


def check(host, guest, base):
    host.goto(base)
    host.wait_for_function('navigator.serviceWorker.controller !== null')
    register(host, HOST)
    expect(host.get_by_role('group', name='Far away', exact=True)).to_contain_text('encrypted files')
    expect(host.get_by_role('group', name='Nearby', exact=True)).to_contain_text('same Wi-Fi')
    enter(host, '#client [data-act=exchange]:visible')
    enter(host, '#sheet [data-act=card]')
    card = host.locator('#outgoing').input_value()
    welcome(guest, base, card)
    expect(guest.locator('#client h1')).to_contain_text('Contact card')
    enter(guest, '[data-act=decline-invite]')
    assert counts(guest) == [0, 0]
    host.keyboard.press('Escape')
    enter(host, '#client [data-act=invite]:visible')
    invite = host.locator('#outgoing').input_value()
    assert invite.startswith('CR2.')
    welcome(guest, base, invite)
    if os.getenv('FORUM_WELCOME_SCREENSHOT') == '1':
        screenshot(guest)
    guest.fill('#nickname', 'Still deciding')
    enter(guest, '[data-act=decline-invite]')
    expect(guest.locator('[data-act=decline-invite]')).to_have_count(0)
    guest.reload()
    expect(guest.locator('#nickname')).to_be_visible()
    expect(guest.locator('#client h1')).not_to_contain_text(HOST)
    assert counts(guest) == [0, 0]

    guest.goto('about:blank')
    guest.goto(base+'#join=CR2.broken')
    expect(guest.locator('#error')).to_be_visible()
    expect(guest.locator('#nickname')).to_be_editable()
    expect(guest.locator('[data-act=decline-invite]')).to_have_count(0)
    assert guest.url == base and counts(guest) == [0, 0]
    fits(guest)
    print('PASS declining and a broken first link left no saved identity or contact')

    welcome(guest, base, invite)
    guest.set_viewport_size({'width': 320, 'height': 740})
    fits(guest)
    register(guest, GUEST)
    first = complete(host, guest, True)
    post(host, HELLO)
    expect(guest.locator('#messages')).to_contain_text(HELLO)
    post(guest, REPLY)
    expect(host.locator('#messages')).to_contain_text(REPLY)
    chat = host.locator(ROOMS+'[aria-current=true]').get_attribute('data-key')
    board = host.locator(ROOMS+'[aria-current=false]').get_attribute('data-key')
    assert chat and board and chat != board
    for page in (host, guest):
        open_room(page, board)
    post(host, TOPIC)
    expect(guest.locator('.topic h3')).to_have_text(TOPIC)
    print('PASS first meeting from a link, two approvals, two-way chat and one board')

    for page in (host, guest):
        page.context.set_offline(True)
        page.reload()
        expect(page.locator(ROOMS)).to_have_count(2)
        open_room(page, board)
        expect(page.locator('.topic h3')).to_have_text(TOPIC)
        expect(page.locator('#ribbon [data-act=more-ways]')).to_be_visible()
    post(host, LATER)
    enter(guest, '.topic [data-act=reply]')
    post(guest, NOTE)
    expect(host.locator('#messages')).not_to_contain_text(NOTE)
    expect(guest.locator('#messages')).not_to_contain_text(LATER)
    for page in (host, guest):
        page.context.set_offline(False)
    enter(host, '#ribbon [data-act=more-ways]')
    enter(host, '#sheet [data-act=reconnect]')
    next_offer = host.locator('#outgoing').input_value()
    assert next_offer.startswith('CR2.') and next_offer != invite
    guest.goto(base+'#join='+next_offer)
    expect(guest.locator('#sheet [data-act=accept-direct]')).to_be_visible()
    assert guest.url == base
    assert complete(host, guest, False) != first
    # Check the initiator's return location before any navigation can fix it.
    expect(host.locator(ROOMS+'[aria-current=true]')).to_have_attribute('data-key', board)
    expect(host.locator('.topic h3').filter(has_text=TOPIC)).to_be_visible()
    expect(guest.locator(ROOMS+'[aria-current=true]')).to_have_attribute('data-key', board)
    for page in (host, guest):
        expect(page.locator('.topic h3')).to_have_count(2, timeout=12000)
        expect(page.locator('.topic h3').filter(has_text=LATER)).to_have_count(1)
        original = page.locator('.topic').filter(has_text=TOPIC)
        expect(original.locator('.response')).to_contain_text(NOTE, timeout=12000)
        expect(page.locator('.response')).to_have_count(1)
        fits(page)
        open_room(page, chat)
        expect(page.locator('#messages .bubble')).to_have_text([HELLO, REPLY])
        expect(page.locator(ROOMS)).to_have_count(2)
        assert counts(page) == [1, 1]
    print('PASS offline reload, separate edits, fresh comparison and return to the same board without duplicates')


def run():
    assert (WEB/'index.html').is_file(), 'Build dist/web first with npm run build:web'
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(WEB))) as server, \
            sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        native = bool(os.getenv('NATIVE_LAN'))
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                     args=[] if native else launch_options)
        pages, errors = [], []
        try:
            for mobile in (False, True):
                ctx = browser.new_context(
                    viewport={'width': 375, 'height': 812} if mobile else {'width': 1200, 'height': 830},
                    is_mobile=mobile, has_touch=mobile, device_scale_factor=2 if mobile else 1,
                    color_scheme='light', reduced_motion='reduce')
                if not native:
                    ctx.add_init_script(loopback_fixture)
                page = ctx.new_page()
                page.set_default_timeout(12000)
                page.on('pageerror', lambda error: errors.append(type(error).__name__))
                pages.append(page)
            check(*pages, 'http://127.0.0.1:'+str(server.server_port)+'/')
            assert not errors, 'Unexpected script error during registration or reconnect.'
        finally:
            browser.close()
            server.shutdown()


if __name__ == '__main__':
    run()
