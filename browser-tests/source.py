"""Exercise the source offer in both clients. Run after npm run build:web.

All GitHub navigations terminate at a local Playwright stub.
"""
from functools import partial
from http.server import ThreadingHTTPServer
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from client import WEB, Quiet, fits
from desktop import demo, local_ports

VERSION = json.loads((Path(__file__).resolve().parents[1]/'package.json').read_text())['version']
URL = 'https://github.com/kafka-esq/the-forum/tree/source/' + VERSION
NAME = 'Source code and licences on GitHub (opens in a new tab)'


def check(browser, url, *, desktop):
    requests = []

    def intercept(route):
        req = route.request
        if req.url.startswith('http://127.0.0.1:'):
            return route.continue_()
        requests.append((req.url, req.headers.get('referer')))
        route.fulfill(content_type='text/html', body='<title>Local stand-in</title>')

    context = browser.new_context(viewport={'width': 320, 'height': 780}, reduced_motion='reduce')
    context.route('**/*', intercept)
    page = context.new_page()
    page.set_default_timeout(7000)
    page.goto(url)
    page.add_style_tag(content='html {font-size:200% !important}')

    def follow():
        link = page.get_by_role('link', name=NAME, exact=True)
        expect(link).to_have_attribute('href', URL)
        expect(link).to_have_attribute('target', '_blank')
        assert set(link.get_attribute('rel').split()) == {'noreferrer', 'noopener'}
        for _ in range(32):
            if link.evaluate('a => a === document.activeElement'):
                break
            page.keyboard.press('Tab')
        expect(link).to_be_focused()
        expect(link).to_be_in_viewport()
        fits(page)
        assert link.evaluate('a => a.scrollWidth <= a.clientWidth+1 && a.clientHeight >= 44')
        assert not requests
        with context.expect_page(timeout=7000) as opened:
            page.keyboard.press('Enter')
        tab = opened.value
        expect(tab).to_have_title('Local stand-in')
        assert tab.evaluate('window.opener === null && document.referrer === ""')
        assert requests == [(URL, None)]
        requests.clear()
        tab.close()

    if not desktop:
        page.wait_for_selector('#nickname')
        follow()
        page.fill('#nickname', 'River')
        page.press('#nickname', 'Enter')
    page.wait_for_selector('#layout')
    if page.locator('#title [data-act=back]').is_visible():
        page.click('#title [data-act=back]')
    page.get_by_role('button', name='Settings', exact=True).press('Enter')
    expect(page.locator('#sheet footer')).to_contain_text(VERSION)
    expect(page.locator('#sheet footer')).to_contain_text('RIGHTS.txt')
    follow()
    assert urlsplit(page.url).netloc == urlsplit(url).netloc
    context.close()


if __name__ == '__main__':
    with sync_playwright() as pw, TemporaryDirectory() as home:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(WEB))) as web:
            Thread(target=web.serve_forever, daemon=True).start()
            check(browser, f'http://127.0.0.1:{web.server_port}/', desktop=False)
            web.shutdown()
        with demo(home, local_ports()) as urls:
            check(browser, urls[0], desktop=True)
        browser.close()
    print('PASS source links at 320px and 200% text in welcome and both settings screens')
    print('PASS keyboard activation opened the versioned source without an opener or referrer')
