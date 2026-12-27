"""Pass the extracted 2.7 and 2.8 website web/ directories. No external service."""
from http.server import ThreadingHTTPServer
import os
from pathlib import Path
import sys
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from client import post
from direct import launch_options, loopback_fixture
from together import first, start, scan, START
from update import App, UPDATE, shells


def check(web, browser, old, new):
    prior, old_key = shells(old, 'browser')[0]
    release, new_key = shells(new, 'browser')[0]
    assert old_key != new_key
    web.sites = {'pair': (prior, False)}
    base = f'http://127.0.0.1:{web.server_port}/pair/'
    pages, errors = [], []
    for name, width in [('River', 1000), ('Robin', 375)]:
        ctx = browser.new_context(viewport={'width': width, 'height': 800}, reduced_motion='reduce')
        if not os.getenv('NATIVE_LAN'):
            ctx.add_init_script(loopback_fixture)
        page = ctx.new_page()
        pages.append(page)
        page.on('pageerror', lambda e: errors.append(type(e).__name__))
        page.set_default_timeout(12000)
        page.goto(base)
        page.wait_for_function("navigator.serviceWorker.controller?.state==='activated'")
        first.register(page, name)
    a, b = pages
    first.enter(a, '#client [data-act=invite]:visible')
    b.goto(base+'#join='+a.locator('#outgoing').input_value())
    earlier = first.complete(a, b, True)
    board = a.locator(first.ROOMS+'[aria-current=false]').get_attribute('data-key')
    for page in pages:
        first.open_room(page, board)
    post(a, 'Repair night')
    expect(b.locator('.topic h3')).to_have_text('Repair night')

    for page in pages:
        page.context.set_offline(True)
        page.reload()
        first.open_room(page, board)
    post(a, 'Extra tools')
    first.enter(b, '.topic [data-act=reply]')
    post(b, 'I have the key.')
    for page in pages:
        page.context.set_offline(False)
    web.sites['pair'] = (release, True)
    assert a.evaluate(UPDATE) == 'redundant'
    a.context.set_offline(True)
    a.reload()
    first.open_room(a, board)
    first.enter(a, '#title [data-act=info]')
    expect(a.locator('#sheet [data-act=group-new]')).to_have_count(0)
    a.click('#dismiss')
    expect(a.locator('.topic h3')).to_have_count(2)
    a.context.set_offline(False)
    print('PASS incomplete 2.8 installation kept 2.7 usable offline with pending posts')

    web.sites['pair'] = (release, False)
    for page in pages:
        # A browser may already have started installing the fixed worker on
        # reconnect. Check the resulting controller and caches, even when the
        # updatefound event happened before the explicit update call.
        await_update = """async () => {
            const r = await navigator.serviceWorker.getRegistration();
            await r.update();
        }"""
        page.evaluate(await_update)
        prefix = 'common-room-shell:'+base+':'
        assert page.evaluate("""async ([oldKey, newKey]) => {
            const r = await navigator.serviceWorker.getRegistration();
            for(let i=0; i<240; i++){
                const keys = await caches.keys();
                if(!r.installing && !r.waiting && r.active?.state==='activated'
                   && navigator.serviceWorker.controller===r.active && !keys.includes(oldKey)
                   && keys.includes(newKey) && await caches.match(location.href,{cacheName:newKey}))
                    return true;
                await new Promise(resolve=>setTimeout(resolve,50));
            }
            return false;
        }""", [prefix+old_key, prefix+new_key]), 'Old controller or incomplete upgrade'
        page.context.set_offline(True)
        page.reload()
        first.open_room(page, board)
        expect(page.locator(START)).to_be_visible()
        first.enter(page, '#title [data-act=info]')
        expect(page.locator('#sheet [data-act=group-new]')).to_be_visible()
        page.click('#dismiss')
        assert first.counts(page) == [1, 1]
        assert 'common-room-shell:'+base+':'+new_key in page.evaluate('caches.keys()')
    expect(a.locator('.response')).to_have_count(0)
    expect(b.locator('.response')).to_contain_text('I have the key.')
    expect(b.locator('.topic h3')).to_have_count(1)
    for page in pages:
        page.context.set_offline(False)
    sender, reader = start(pages)
    scan(sender, reader)
    scan(reader, sender)
    for page in pages:
        expect(page.locator('#matching')).to_be_visible()
    match = sender.locator('#matching').inner_text().split()
    assert len(match) == 5 and earlier != match == reader.locator('#matching').inner_text().split()
    for page in pages:
        first.enter(page, '#sheet [data-act=approve]')
    for page in pages:
        expect(page.locator('#sheet')).to_be_hidden()
        expect(page.locator('.topic h3')).to_have_count(2)
        expect(page.locator('.topic h3').filter(has_text='Extra tools')).to_have_count(1)
        expect(page.locator('.topic').filter(has_text='Repair night').locator('.response .body')).to_have_text('I have the key.')
        assert first.counts(page) == [1, 1]
    assert not errors, errors
    print('PASS two 2.7 profiles updated in place, reloaded offline and exchanged pending edits once on 2.8')


if __name__ == '__main__':
    old, new = map(Path, sys.argv[1:])
    with ThreadingHTTPServer(('127.0.0.1', 0), App) as web, sync_playwright() as pw:
        Thread(target=web.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                     args=[] if os.getenv('NATIVE_LAN') else launch_options)
        try:
            check(web, browser, old, new)
        finally:
            browser.close()
            web.shutdown()
