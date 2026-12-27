"""First visit with a failed cache fill, recovery and an interrupted upgrade.

Run python3 -Bu browser-tests/worker-install.py [website/web]. Uses a
loopback server, disposable browser storage and the unchanged built worker.
"""
from http.server import ThreadingHTTPServer
import os
from pathlib import Path
import sys
from threading import Event, Thread

from playwright.sync_api import expect, sync_playwright

from client import WEB, assert_offline_app
from update import App, UPDATE, shells


WARNING = 'Offline installation unavailable. Keep this tab open.'
INSTALL = '[data-act=install-help]'
NOTE = '#sheet #offline-warning'


def first_visit(server, browser, url, web, release):
    (files, _), (upgrade, _) = shells(web, 'browser')
    server.sites = {'client': (files, True)}
    context = browser.new_context(viewport={'width': 375, 'height': 825})
    errors = []
    context.on('weberror', lambda error: errors.append(type(error.error).__name__))
    page = context.new_page()
    page.goto(url, wait_until='domcontentloaded')
    page.fill('#nickname', 'Unsubmitted name')
    page.click(INSTALL)
    expect(page.locator(NOTE)).to_be_hidden()
    release.set()
    expect(page.locator(NOTE)).to_contain_text(WARNING, timeout=10000)
    expect(page.locator(NOTE)).to_be_visible()
    expect(page.locator('#toast')).to_contain_text(WARNING)
    page.click('#dismiss')
    expect(page.locator('#nickname')).to_have_value('Unsubmitted name')
    expect(page.locator('#toast')).to_be_hidden(timeout=8000)
    page.click(INSTALL)
    expect(page.locator(NOTE)).to_be_visible()
    expect(page.locator(NOTE)).to_contain_text('Reopen the site while online')
    assert not page.evaluate('!!navigator.serviceWorker.controller')
    page.close()
    print('PASS first install lost an asset to HTTP 503, warning persisted in Install, field stayed intact')

    server.sites['client'] = (files, False)
    page = context.new_page()
    page.goto(url)
    page.wait_for_function("navigator.serviceWorker.controller?.state==='activated'")
    page.click(INSTALL)
    expect(page.locator(NOTE)).to_be_hidden()
    server.sites['client'] = (upgrade, True)
    assert page.evaluate(UPDATE) == 'redundant'
    expect(page.locator(NOTE)).to_be_hidden()
    expect(page.locator('#toast')).not_to_contain_text(WARNING)
    context.set_offline(True)
    page.close()
    page = context.new_page()
    response = page.goto(url)
    assert response.ok and response.from_service_worker
    assert_offline_app(page)
    page.click(INSTALL)
    expect(page.locator(NOTE)).to_be_hidden()
    assert not errors
    context.close()
    print('PASS reopening installed the shell, broken upgrade kept the old copy usable offline without a warning')


def restricted(browser, url, web):
    # These browser settings are independent of the HTTP failure above.
    for getter in ('get(){throw new DOMException("Blocked","SecurityError")}', 'value:undefined'):
        page = browser.new_page()
        page.add_init_script('Object.defineProperty(navigator,"serviceWorker",{' + getter + '});')
        errors = []
        page.on('pageerror', lambda error: errors.append(type(error).__name__))
        page.goto(url)
        expect(page.locator('#nickname')).to_be_visible()
        page.click(INSTALL)
        expect(page.locator(NOTE)).to_contain_text(WARNING)
        page.goto((web/'index.html').as_uri())
        expect(page.locator('#nickname')).to_be_visible()
        page.click(INSTALL)
        expect(page.locator(NOTE)).to_be_hidden()
        expect(page.locator('#toast')).not_to_contain_text(WARNING)
        assert not errors
        page.context.close()
    print('PASS denied and disabled workers did not prevent startup, downloaded file stayed quiet')


def run(web):
    release = Event()

    class Fixtures(App):
        def serve_asset(self):
            if self.path == '/client/icon-512.png':
                release.wait(15)  # Let Install help open before the first failure.
            super().serve_asset()

    with ThreadingHTTPServer(('127.0.0.1', 0), Fixtures) as server, sync_playwright() as pw:
        url = f'http://127.0.0.1:{server.server_port}/client/'
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        try:
            first_visit(server, browser, url, web, release)
            restricted(browser, url, web)
        finally:
            release.set()
            browser.close()
            server.shutdown()


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) > 2:
        sys.exit('Use python3 -Bu browser-tests/worker-install.py [website/web]')
    run(Path(sys.argv[1]).resolve() if len(sys.argv) == 2 else WEB)
