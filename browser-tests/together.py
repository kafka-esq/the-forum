"""Reconnect two saved contacts. Real WebRTC and QR image decoding, no camera."""
from functools import partial
from http.server import ThreadingHTTPServer
from importlib import import_module
import os
from pathlib import Path
import re
import threading

from playwright.sync_api import expect, sync_playwright

from client import Quiet, WEB, fits, keyboard_action, post
from direct import launch_options, loopback_fixture


first = import_module('return')
SCAN = '#sheet [data-act=together-scan]'
QR = '#together-qr canvas'
START = '#ribbon [data-act=together]'
TOPIC, NOTE, LATER = 'Meet by the library', 'I can bring coffee.', 'Rain plan'


def start(pages):
    # Neither person has to decide who sends the first code.
    for page in pages:
        first.enter(page, START)
    for page in pages:
        expect(page.locator(SCAN)).to_be_visible()
        fits(page)
    senders = [p for p in pages if p.locator(QR).is_visible()]
    assert len(senders) == 1, 'Expected one code and one person waiting to scan it'
    sender = senders[0]
    return sender, next(p for p in pages if p != sender)


def paste(page, code):
    text = page.locator('#together-text')
    if not text.evaluate('el => el.open'):
        text.locator('summary').click()
    page.fill('#input-code', code)
    first.enter(page, '#paste button')


def scan(sender, reader):
    # Transfer the rendered PNGs through the scanner's normal photo input.
    canvas = sender.locator(QR)
    expect(canvas).to_be_visible()
    total = int(canvas.get_attribute('data-total'))
    assert 1 <= total <= 24
    keyboard_action(reader, 'together-scan')
    for i in range(1, total + 1):
        if i > 1:
            first.enter(sender, '#together-next')
        # Exercise the rendered grid, including the browser's scaling.
        # After a rejected paste the page scrolls to the error at the bottom.
        # Bring the entire square back into view, clear of the sticky header.
        canvas.evaluate('c => c.scrollIntoView({block:"center"})')
        assert canvas.evaluate("""c => c.getBoundingClientRect().top >=
                               document.querySelector('#sheet header').getBoundingClientRect().bottom""")
        png = canvas.screenshot(animations='disabled')
        reader.set_input_files('#handoff-file', {
            'name': f'code-{i}.png', 'mimeType': 'image/png',
            'buffer': png,
        })
        if i < total:
            expect(reader.locator('#handoff-status')).to_contain_text(f'Read {i} of {total}')
    expect(reader.locator('#handoff')).to_be_hidden()
    fits(sender)
    fits(reader)
    return total


def still_separate(a, b):
    expect(a.locator('#messages')).not_to_contain_text(NOTE)
    expect(b.locator('#messages')).not_to_contain_text(LATER)
    for page in (a, b):
        assert first.counts(page) == [1, 1]


def check(a, b, outsider, base):
    pages = (a, b)
    for page, name in zip(pages, ('River', 'Robin')):
        page.goto(base)
        page.wait_for_function('navigator.serviceWorker.controller !== null')
        first.register(page, name)
    first.enter(a, '#client [data-act=invite]:visible')
    b.goto(base + '#join=' + a.locator('#outgoing').input_value())
    original = first.complete(a, b, True)
    board = a.locator(first.ROOMS + '[aria-current=false]').get_attribute('data-key')
    for page in pages:
        first.open_room(page, board)
    post(a, TOPIC)
    expect(b.locator('.topic h3')).to_have_text(TOPIC)

    for page in pages:
        page.context.set_offline(True)
        page.reload()
        first.open_room(page, board)
        expect(page.locator(START)).to_be_visible()
    post(a, LATER)
    first.enter(b, '.topic [data-act=reply]')
    post(b, NOTE)
    still_separate(a, b)
    for page in pages:
        page.context.set_offline(False)

    sender, reader = start(pages)
    if os.getenv('FORUM_RETURN_SCREENSHOT') == '1':
        # The waiting screen has no invitation or QR image. Sample data only.
        before = reader.viewport_size
        reader.set_viewport_size({'width': 375, 'height': 812})
        reader.locator('#sheet p').first.click()
        reader.evaluate('document.fonts.ready')
        assert reader.locator(QR + ', #outgoing, #matching').count() == 0
        assert not re.search(r'CR2\.|https?://|#join=|[\w-]{43}|(?:\d+\.){3}\d+',
                             reader.locator('body').inner_text())
        path = Path(__file__).resolve().parents[1]/'docs'/'images'/'connect-together.png'
        reader.screenshot(path=str(path), caret='hide', animations='disabled')
        reader.set_viewport_size(before)
    old = sender.locator('#outgoing').input_value()
    paste(reader, old)
    expect(reader.locator(QR)).to_be_visible()
    stale = reader.locator('#outgoing').input_value()
    reader.keyboard.press('Escape')
    first.enter(sender, '#sheet [data-act=cancel-pair]')
    for page in pages:
        expect(page.locator('#sheet')).to_be_hidden()
    still_separate(a, b)
    assert start(pages[::-1]) == (sender, reader)
    offer = sender.locator('#outgoing').input_value()
    assert offer.startswith('CR2.') and offer != old
    print('PASS simultaneous start, text reply, cancel on each device and fresh offer in the same roles')

    outsider.goto(base)
    first.register(outsider, 'River' if sender == a else 'Robin')
    first.enter(outsider, '#client [data-act=invite]:visible')
    other = outsider.locator('#outgoing').input_value()
    paste(reader, other)
    expect(reader.locator('#problem')).to_be_visible()
    expect(reader.locator(SCAN)).to_be_visible()
    expect(reader.locator(QR)).to_have_count(0)
    paste(sender, stale)
    expect(sender.locator('#problem')).to_be_visible()
    sender.evaluate("s => {location.hash = 'join=' + s}", other)
    sender.wait_for_function('!location.hash')
    expect(sender.locator(SCAN)).to_be_visible()
    assert sender.locator('#outgoing').input_value() == offer
    for page in pages:
        expect(page.locator('[data-act=accept-direct]')).to_have_count(0)
    still_separate(a, b)
    print('PASS wrong identity with the same name, stale reply and unrelated link leave this attempt intact')

    # Exercise the uncompressed fallback. An ignored SDP extension makes
    # the real, signed reply reliably span several QR images on loopback.
    reader.evaluate(r"""() => {
      window.CompressionStream = undefined;
      window.RTCPeerConnection = class extends RTCPeerConnection {
        get localDescription() {
          const d = super.localDescription;
          return d && {type:d.type, sdp:d.sdp + 'a=x-pager-test:' + 'x'.repeat(256) + '\r\n'};
        }
      };
    }""")
    out = scan(sender, reader)
    back = scan(reader, sender)
    assert back > 1
    for page in pages:
        expect(page.locator('#matching')).to_be_visible(timeout=12000)
        fits(page)
    match = sender.locator('#matching').inner_text().split()
    assert len(match) == 5 and original != match == reader.locator('#matching').inner_text().split()
    still_separate(a, b)
    first.enter(sender, '#sheet [data-act=approve]')
    expect(reader.locator('#matching')).to_be_visible()
    still_separate(a, b)
    first.enter(reader, '#sheet [data-act=approve]')
    for page in pages:
        expect(page.locator('#sheet')).to_be_hidden(timeout=12000)
        expect(page.locator(first.ROOMS)).to_have_count(2)
        expect(page.locator(first.ROOMS + '[aria-current=true]')).to_have_attribute('data-key', board)
        expect(page.locator('.topic h3')).to_have_count(2, timeout=12000)
        expect(page.locator('.topic h3').filter(has_text=LATER)).to_have_count(1)
        expect(page.locator('.topic').filter(has_text=TOPIC).locator('.response .body')).to_have_text(NOTE, timeout=12000)
        expect(page.locator('.response')).to_have_count(1)
        assert first.counts(page) == [1, 1]
        fits(page)
    print(f'PASS {out} + {back} QR images, two fresh approvals, separate offline edits synced once on the original board')

    # The old manual invitation path is available to previous clients.
    # Even if both people send one, two current clients can keep one
    # outstanding offer intact and explicitly discard the other.
    for page in pages:
        page.reload()
        first.open_room(page, board)
        first.enter(page, '#ribbon [data-act=more-ways]')
        first.enter(page, '#sheet [data-act=reconnect]')
    invitations = [p.locator('#outgoing').input_value() for p in (sender, reader)]
    for page, code in zip((sender, reader), reversed(invitations)):
        page.evaluate("s => {location.hash = 'join=' + s}", code)
        page.wait_for_function('!location.hash')
    expect(sender.locator('#problem')).to_contain_text('both sent')
    assert sender.locator('#outgoing').input_value() == invitations[0]
    expect(reader.locator('#sheet .notice')).to_contain_text('cancel')
    first.complete(sender, reader, False)
    for page in pages:
        expect(page.locator('.topic h3')).to_have_count(2)
        assert first.counts(page) == [1, 1]
    print('PASS crossed fallback invitations use one original offer with explicit replacement')


def run():
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(WEB))) as web, sync_playwright() as pw:
        threading.Thread(target=web.serve_forever, daemon=True).start()
        native = bool(os.getenv('NATIVE_LAN'))
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=[] if native else launch_options)
        errors, pages = [], []
        try:
            for width in (1200, 320, 900):
                ctx = browser.new_context(viewport={'width': width, 'height': 740},
                                          is_mobile=width == 320, has_touch=width == 320)
                if not native:
                    ctx.add_init_script(loopback_fixture)
                page = ctx.new_page()
                page.on('pageerror', lambda exc: errors.append(type(exc).__name__))
                page.set_default_timeout(12000)
                pages.append(page)
            check(*pages, f'http://127.0.0.1:{web.server_port}/')
            assert not errors, errors
        finally:
            browser.close()
            web.shutdown()


if __name__ == '__main__':
    run()
