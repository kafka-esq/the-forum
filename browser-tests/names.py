"""Check how two distinct, approved contacts with the same name appear in the PWA."""
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
import os

from playwright.sync_api import sync_playwright, expect
from client import Quiet, WEB, click, fits, post


def trial():
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(WEB))) as web, sync_playwright() as pw:
        Thread(target=web.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))

        def profile(name):
            page = browser.new_page(viewport={'width': 1100, 'height': 870})
            page.set_default_timeout(8000)
            page.goto(f'http://127.0.0.1:{web.server_port}/')
            page.fill('#nickname', name)
            page.click('#register button')
            page.wait_for_selector('#layout')
            return page

        viewer = profile('Lee')
        contacts = []
        for name in ['Taylor', 'TAYLOR']:
            remote = profile(name)
            click(remote, 'exchange')
            click(remote, 'card', '#sheet')
            code = remote.locator('#outgoing').input_value()
            label = remote.locator('.pair-code').inner_text()[:9] + ' · ' + name
            contacts.append((code, label))
        first, other = contacts

        def review(card, warning):
            click(viewer, 'new')
            click(viewer, 'receive', '#sheet')
            viewer.fill('#input-code', card[0])
            viewer.click('#paste button')
            expect(viewer.locator('[data-act=add-card]')).to_be_visible()
            expect(viewer.get_by_text('Same name, different identity.')).to_have_count(int(warning))

        def accept():
            click(viewer, 'add-card')
            expect(viewer.locator('#sheet-title')).to_contain_text('Connected with')
            click(viewer, 'close', '#sheet')

        review(first, False)
        accept()
        post(viewer, 'Only for the first Taylor.')
        review(other, True)
        click(viewer, 'close', '#sheet')
        expect(viewer.locator('#list [data-act=open]')).to_have_count(2)
        review(other, True)
        accept()
        expect(viewer.locator('#conversation-name')).to_have_text(other[1])
        expect(viewer.locator('#messages')).not_to_contain_text('Only for the first Taylor.')
        post(viewer, 'Only for the second Taylor.')
        viewer.reload()
        viewer.wait_for_selector('#list [data-act=open]')
        review(first, False)
        click(viewer, 'close', '#sheet')
        click(viewer, 'new', '#list')
        click(viewer, 'exchange', '#sheet')
        for _, label in contacts:
            expect(viewer.locator('#sheet-body')).to_contain_text('Send to ' + label)
        viewer.click('#dismiss')
        viewer.set_viewport_size({'width': 320, 'height': 780})
        for i, (_, label) in enumerate(contacts):
            if viewer.locator('#title [data-act=back]').is_visible():
                click(viewer, 'back')
            viewer.locator('#list [data-act=open]').filter(has_text=label).first.click()
            expect(viewer.locator('#conversation-name')).to_have_text(label)
            expect(viewer.locator('#messages')).to_contain_text(['first Taylor', 'second Taylor'][i])
            expect(viewer.locator('#messages')).not_to_contain_text(['second Taylor', 'first Taylor'][i])
            fits(viewer)
        print('PASS same-name warning, cancellation, existing card, distinct labels on reload, separate histories and file destinations')
        browser.close()


if __name__ == '__main__':
    trial()
