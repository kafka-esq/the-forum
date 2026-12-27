"""Contact links on private HTTPS, then a cold return with the server gone.

Run python3 -Bu browser-tests/contact-link.py [website/web] with OpenSSL,
Playwright and Chromium. Uses disposable profiles and one temporary TLS key.
"""
from base64 import b64encode
from contextlib import contextmanager, ExitStack
from functools import partial
from hashlib import sha256
from http.server import ThreadingHTTPServer
import os
from pathlib import Path
import ssl
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright
from client import WEB, Quiet, click, fits, post, room
from meet import cold, first

OPEN = '#sheet [data-act=open-contact]'
ADD = '#sheet [data-act=add-card]'
START = '?source=do-not-share'


@contextmanager
def site(web, root):
    cert, key = root/'local.crt', root/'local.key'
    subprocess.run([
        'openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
        '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1',
        '-keyout', key, '-out', cert
    ], check=True, stderr=subprocess.DEVNULL, timeout=30)
    # Trust just this public key, only in the two disposable online processes.
    public = subprocess.check_output(['openssl', 'x509', '-in', cert, '-noout', '-pubkey'])
    der = subprocess.check_output(['openssl', 'pkey', '-pubin', '-outform', 'DER'], input=public)
    pin = b64encode(sha256(der).digest()).decode('ascii')
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(cert, key)

    assets = {'/', '/index.html'+START, '/favicon.ico', *('/'+p.name for p in web.iterdir() if p.is_file())}
    unexpected = []

    class Handler(Quiet):
        def parse_request(self):
            if not super().parse_request():
                return False
            if (self.command != 'GET' or self.path not in assets or
                    any(tag in str(self.headers) for tag in ('CRC2.', 'CRP2.', 'join='))):
                unexpected.append(True)
            return True

    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(web))) as server:
        server.socket = tls.wrap_socket(server.socket, server_side=True)
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield f'https://127.0.0.1:{server.server_port}/index.html', pin
        finally:
            server.shutdown()
    assert not unexpected, 'Unexpected request or contact data reached the site'


@contextmanager
def profiles(engine, root, pin=None):
    errors, pages = [], []
    with ExitStack() as stack:
        for name, width in [('River', 1060), ('Robin', 320)]:
            ctx = stack.enter_context(engine.launch_persistent_context(
                user_data_dir=str(root/name), executable_path=os.getenv('CHROMIUM'),
                args=['--ignore-certificate-errors-spki-list='+pin] if pin else [],
                viewport={'width': width, 'height': 810}, reduced_motion='reduce',
                is_mobile=width == 320, has_touch=width == 320))
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            page.set_default_timeout(12000)
            page.on('pageerror', lambda err: errors.append(type(err).__name__))
            page.on('websocket', lambda ws: errors.append('WebSocket'))
            page.expose_function('unexpectedLink', lambda: errors.append('WebRTC'))
            page.add_init_script("""{
                window.RTCPeerConnection = window.webkitRTCPeerConnection = class {
                    constructor() { unexpectedLink(); throw Error('No live connection expected'); }
                };
            }""")
            pages.append(page)
        yield pages
    assert all(p.is_closed() for p in pages) and not errors, errors


def check_card_formats(page, raw, folder):
    first.enter(page, '#sheet [data-act=show-qr]')
    canvas = page.locator('#handoff canvas')
    expect(canvas).to_be_visible()
    assert canvas.evaluate("""c => {
        const image = c.getContext('2d').getImageData(0, 0, c.width, c.height);
        return jsQR(image.data, image.width, image.height)?.data;
    }""") == raw
    first.enter(page, '#handoff-close')
    with page.expect_download() as download:
        click(page, 'download', '#sheet')
    assert not any(s in download.value.suggested_filename for s in (first.HOST, first.GUEST, '127.0.0.1'))
    download.value.save_as(folder/'card.txt')
    assert (folder/'card.txt').read_bytes() == raw.encode('ascii')


def contact(page, url, folder):
    first.enter(page, '#sheet [data-act=card]')
    expect(page.locator('#sheet-title')).to_have_text('My contact card')
    fingerprint = page.locator('#sheet .pair-code').inner_text()
    raw = page.locator('#outgoing').input_value()
    assert raw.startswith('CRC2.')
    check_card_formats(page, raw, folder)
    first.enter(page, '#sheet [data-act=card-link]')
    expect(page.locator('#sheet-title')).to_have_text('My contact link')
    link = page.locator('#outgoing').input_value()
    assert link == url+'#join='+raw
    first.enter(page, '#sheet [data-act=email]')
    draft = urlsplit(page.locator('#handoff-email').get_attribute('href'))
    assert draft.scheme == 'mailto' and not draft.path and parse_qs(draft.query)['body'][0].endswith(link)
    first.enter(page, '#handoff-close')
    check_card_formats(page, raw, folder)
    fits(page)
    first.enter(page, '#dismiss')
    return link, fingerprint


def paste(page, link):
    attempts = []
    page.route('**://forum.invalid/**', lambda route: (attempts.append(True), route.abort()))
    click(page, 'paste-invite')
    card = link.split('#join=')[1]
    for prefix in ('http://forum.invalid/', 'https://name@forum.invalid/', 'https://forum.invalid/?q=1',
                   'https://forum.invalid/#join=other', 'https://forum.invalid/../app', 'https://forum.invalid/a//b'):
        page.fill('#input-code', prefix+'#join='+card)
        first.enter(page, '#paste button')
        expect(page.locator('#problem')).to_contain_text('complete HTTPS contact link')
        expect(page.locator(ADD)).to_have_count(0)
        assert first.counts(page) == [1, 0]
    page.fill('#input-code', 'https://forum.invalid/chosen/app.html#join='+card)
    first.enter(page, '#paste button')
    expect(page.locator(ADD)).to_be_visible()
    assert not attempts and first.counts(page) == [1, 0]
    first.enter(page, '#dismiss')
    print('PASS pasted links checked locally, ambiguous links refused, mail draft has no address')


def approve(page, fingerprint):
    expect(page.locator(ADD)).to_be_visible()
    expect(page.locator('#sheet .pair-code')).to_have_text(fingerprint)
    assert first.counts(page) == [1, 0]
    fits(page)
    first.enter(page, ADD)
    expect(page.locator('#sheet-title')).to_have_text('Contact saved')
    assert first.counts(page) == [1, 1]


def exchange(sender, recipient, text):
    post(sender, text)
    expect(recipient.locator('#messages')).not_to_contain_text(text)
    first.enter(sender, '#title [data-act=info]')
    first.enter(sender, '#sheet [data-act=pack]')
    update = sender.locator('#outgoing').input_value()
    assert update.startswith('CRP2.') and text not in update
    first.enter(sender, '#dismiss')
    first.enter(recipient, '#title [data-act=info]')
    click(recipient, 'receive', '#sheet')
    recipient.fill('#input-code', update)
    first.enter(recipient, '#paste button')
    first.enter(recipient, '#sheet [data-act=import]')
    expect(recipient.locator('#messages')).to_contain_text(text)
    fits(recipient)


def enlarged(page, selector):
    # A visible DOM element can still sit behind a sticky header.
    page.evaluate("document.documentElement.style.fontSize='200%'")
    assert page.evaluate("getComputedStyle(document.documentElement).fontSize === '32px'")
    fits(page)
    target = page.locator(selector)
    expect(target).to_be_visible()
    assert target.evaluate("""button => {
        button.scrollIntoView({block: 'center'});
        const r = button.getBoundingClientRect();
        return button.scrollWidth <= button.clientWidth + 1 && r.left >= 0 && r.right <= innerWidth &&
            [r.top + 5, r.bottom - 5].every(y => button.contains(document.elementFromPoint(r.x+r.width/2, y)));
    }"""), selector
    if page.locator('#sheet').is_visible():
        assert page.locator('#sheet-title').evaluate(
            'h => h.clientHeight < h.closest("dialog").clientHeight / 2')


def reopen(page, url, link, ids, selected, text):
    response = page.goto(link)
    assert response and response.ok and response.from_service_worker
    expect(page.locator('#sheet-title')).to_have_text('Open your conversation?')
    expect(page.locator(OPEN)).to_have_text('Open conversation')
    expect(page.locator(ADD)).to_have_count(0)
    assert page.url == url and cold.public_ids(page) == ids
    first.enter(page, '#sheet [data-act=close]')
    expect(page.locator('#sheet')).to_be_hidden()
    if page.viewport_size['width'] == 320:
        expect(page.locator('#write')).to_be_hidden()
    page.goto(link)
    expect(page.locator(OPEN)).to_be_visible()
    expect(page.locator(ADD)).to_have_count(0)
    if page.viewport_size['width'] == 320:
        enlarged(page, OPEN)
        expect(page.locator('#sheet-title')).to_be_focused()
        page.keyboard.press('Tab')
        expect(page.locator('#dismiss')).to_be_focused()
        page.keyboard.press('Tab')
        expect(page.locator(OPEN)).to_be_focused()
        page.keyboard.press('Enter')
        print('PASS 320px and 200% text, confirmation visible and keyboard reachable')
    else:
        first.enter(page, OPEN)
    expect(page.locator('#sheet')).to_be_hidden()
    expect(page.locator(cold.CURRENT)).to_have_attribute('data-key', selected)
    expect(page.locator('#write')).to_be_visible()
    expect(page.locator('#messages')).to_contain_text(text)
    assert page.url == url and cold.public_ids(page) == ids and first.counts(page) == [1, 1]
    fits(page)


def short_window(page, reply=False):
    draft = 'I could do Friday instead.' if reply else 'Would Thursday evening work instead? Call me!'
    if reply:
        page.locator('#messages [data-act=reply]').first.click()
        expect(page.locator('#replying')).to_be_visible()
    page.locator('#write').tap()
    page.keyboard.type(draft)
    # A tap or click can scroll an obscured button into view. Check the
    # actual bounds before each action, including with wider glyphs.
    send = page.locator('#deliver')
    expect(send).to_be_enabled()
    for height in (500, 460):
        page.set_viewport_size({'width': 320, 'height': height})
        page.wait_for_function("expected => innerHeight === expected", arg=height)
        for font in ('', 'DejaVu Sans, monospace', 'monospace'):
            page.evaluate("family => document.documentElement.style.fontFamily=family", font)
            expect(page.locator('#web-draft-status')).to_contain_text('Draft only in this tab')
            geometry = send.evaluate("""async button => {
                await document.fonts.ready;
                await new Promise(requestAnimationFrame);
                const r = button.getBoundingClientRect();
                return {top:r.top, bottom:r.bottom, left:r.left, right:r.right,
                    history:document.getElementById('log').clientHeight,
                    hint:document.getElementById('web-draft-status').getBoundingClientRect().top,
                    reachable:[r.top + 6, r.bottom - 6].every(y =>
                        button.contains(document.elementFromPoint(r.x+r.width/2, y)))};
            }""")
            assert (geometry['top'] >= 0 and geometry['bottom'] <= height and geometry['left'] >= 0
                    and geometry['right'] <= 320 and geometry['reachable'] and geometry['hint'] > 0
                    and geometry['history'] >= 90), (
                        height, font, geometry)
    page.evaluate("document.documentElement.style.removeProperty('font-family')")
    send.tap()
    expect(page.locator('#messages')).to_contain_text(draft)
    expect(page.locator('#write')).to_have_value('')
    print('PASS reduced height after typing, Send stayed reachable and the post was saved offline')


def test(engine, root, web):
    with site(web, root) as (url, pin), profiles(engine, root, pin) as (a, b):
        a.goto(url+START)
        a.wait_for_function('navigator.serviceWorker.controller !== null')
        first.register(a, first.HOST)
        expect(a.get_by_role('group', name='Far away', exact=True)).to_contain_text('Make a contact link')
        first.enter(a, '#layout [data-act=card-link]')
        expect(a.locator('#sheet-title')).to_have_text('My contact link')
        direct = a.locator('#outgoing').input_value()
        first.enter(a, '#dismiss')
        click(a, 'exchange')
        invitation, code = contact(a, url, root)
        assert direct == invitation
        first.welcome(b, url, invitation.split('#join=')[1])
        enlarged(b, '#register button')
        first.register(b, first.GUEST)
        enlarged(b, ADD)
        approve(b, code)
        expect(b.locator('#sheet [data-act=first-live]')).to_have_count(0)
        enlarged(b, '#sheet [data-act=card-link]')
        b.evaluate("document.documentElement.style.removeProperty('font-size')")
        reply, other = contact(b, url, root)
        expect(b.locator('#sheet [data-act=first-live]')).to_have_count(0)
        paste(a, reply)
        a.goto(reply)
        approve(a, other)
        expect(a.locator('#sheet [data-act=first-live]')).to_have_count(0)
        assert a.url == url
        first.enter(a, '#sheet [data-act=close]')
        ids = cold.public_ids(a)
        assert len(ids) == 2 and ids[::-1] == cold.public_ids(b)
        print('PASS private HTTPS links, raw QR and file, stripped query and two explicit approvals')

        exchange(a, b, first.HELLO)
        chat = a.locator(cold.CURRENT).get_attribute('data-key')
        for page in a, b:
            room(page, 'Board')
        exchange(b, a, first.TOPIC)
        board = b.locator(cold.CURRENT).get_attribute('data-key')
        assert chat and board and chat != board
        first.open_room(a, chat)
        print('PASS first chat message and board topic by encrypted update without live connections')

    with profiles(engine, root) as (a, b):
        reopen(a, url, reply, ids, chat, first.HELLO)
        reopen(b, url, invitation, ids[::-1], board, first.TOPIC)
        short_window(b)
        short_window(b, reply=True)
        expect(b.locator('#messages .response')).to_contain_text('I could do Friday instead.')
        print('PASS server stopped, fresh browser processes, cancel and reopen last chat or board')


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) > 2:
        sys.exit('Use python3 -Bu browser-tests/contact-link.py [website/web]')
    web = Path(sys.argv[1]).resolve() if len(sys.argv) == 2 else WEB
    assert (web/'index.html').is_file()
    with TemporaryDirectory() as temp, sync_playwright() as pw:
        test(pw.chromium, Path(temp), web)
