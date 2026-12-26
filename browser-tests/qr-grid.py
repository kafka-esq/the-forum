"""Check the displayed QR image at small and large scales on a single host."""
from functools import partial
from http.server import ThreadingHTTPServer
import os
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from client import Quiet, WEB
from direct import launch_options, loopback_fixture
from together import QR, first, start


def check(browser, base, scale):
    pages = []
    try:
        for name in ('River', 'Robin'):
            ctx = browser.new_context(viewport={'width': 320, 'height': 740}, device_scale_factor=scale,
                                      is_mobile=True, has_touch=True, reduced_motion='reduce')
            if not os.getenv('NATIVE_LAN'):
                ctx.add_init_script(loopback_fixture)
            page = ctx.new_page()
            pages.append(page)
            page.goto(base)
            page.wait_for_function('navigator.serviceWorker.controller !== null')
            first.register(page, name)
        a, b = pages
        first.enter(a, '#client [data-act=invite]:visible')
        b.goto(base+'#join='+a.locator('#outgoing').input_value())
        first.complete(a, b, True)
        for page in pages:
            page.reload()
            expect(page.locator(first.ROOMS)).to_have_count(2)
            first.open_room(page, page.locator(first.ROOMS+'[aria-current=true]').get_attribute('data-key'))
        sender, reader = start(pages)
        code = sender.locator('#outgoing').input_value()
        # Read each screenshot through the actual file decoder. This isolated
        # scanner records only a match, leaving the pending attempt unchanged.
        for width in (320, 375, 510, 900):
            sender.set_viewport_size({'width': width, 'height': 740})
            reader.evaluate("""text => {
                window.matched = false;
                handoff.scan(value => {window.matched = value === text;});
            }""", code)
            for i in range(int(sender.locator(QR).get_attribute('data-total'))):
                if i:
                    first.enter(sender, '#together-next')
                reader.set_input_files('#handoff-file', {
                    'name': 'grid.png', 'mimeType': 'image/png',
                    'buffer': sender.locator(QR).screenshot(animations='disabled')
                })
                if reader.locator('#handoff').count() and sender.locator('#together-next').is_enabled():
                    expect(reader.locator('#handoff-status')).to_contain_text(f'Read {i+1} of ')
            reader.wait_for_function('window.matched', timeout=5000)
            while sender.locator('#together-prev').is_enabled():
                first.enter(sender, '#together-prev')
        print(f'PASS screen PNGs decoded at {scale}x in 320, 375, 510 and 900 pixel views')
    finally:
        for page in pages:
            page.context.close()


with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(WEB))) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                 args=[] if os.getenv('NATIVE_LAN') else launch_options)
    try:
        for scale in (1, 2, 3):
            check(browser, f'http://127.0.0.1:{server.server_port}/', scale)
    finally:
        browser.close()
        server.shutdown()
