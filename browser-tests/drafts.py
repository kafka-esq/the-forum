"""Exercise everyday and advanced composers in one browser profile."""
import os
import tempfile

from playwright.sync_api import expect, sync_playwright
from desktop import demo, local_ports, open_tab, private_to, room, send


def run(browser, home):
    errors = []
    with demo(home, local_ports()) as urls:
        first = open_tab(browser, urls[0], errors)
        send(first, 'Are we still meeting today?')
        first.click('#me [aria-label=Settings]')
        expect(first.locator('[data-act=device-help]')).to_contain_text('Set up private access')
        first.check('#cache')
        first.click('#dismiss')
        first.click('#messages [data-act=post-actions]')
        first.click('#sheet [data-act=reply]')
        first.fill('#write', 'I can bring tools')
        first.click('[data-act=cancel-reply]')
        first.click('#sheet [data-act=change-reply]')
        first.wait_for_function('navigator.serviceWorker?.controller != null')
        first.context.set_offline(True)
        try:
            expect(first.locator('#me')).to_contain_text('Offline copy', timeout=11000)
            assert first.evaluate('sessionStorage.length===1')
        finally:
            first.context.set_offline(False)
        first.reload()
        expect(first.locator('#write')).to_have_value('I can bring tools')
        expect(first.locator('#replying')).to_be_hidden()
        second = first.context.new_page()
        second.on('pageerror', lambda exc: errors.append(str(exc)))
        second.goto(urls[0])
        expect(second.locator('#write')).to_have_value('I can bring tools')
        second.fill('#write', 'Actually, I can bring the whole toolbox')
        expect(first.locator('#write')).to_have_value('Actually, I can bring the whole toolbox')
        first.click('#deliver')
        expect(second.locator('#write')).to_have_value('')
        expect(second.locator('#deliver')).to_be_disabled()
        print('PASS cancelled reply survives reload and a sent draft clears in both tabs')
        second.click('#advanced')
        second.fill('#message', 'Going over the bridge')
        expect(first.locator('#write')).to_have_value('Going over the bridge')
        private_to(first, 'Alice')
        first.fill('#write', 'Personal note')
        second.fill('#message', 'Going through town')
        expect(first.locator('#write')).to_have_value('Personal note')
        assert 'Personal note' not in first.evaluate('JSON.stringify(localStorage)')
        room(first, 'runs')
        expect(first.locator('#write')).to_have_value('Going through town')
        second.click('#send')
        expect(first.locator('#write')).to_have_value('')
        print('PASS public draft edits cross views without changing or saving a private draft')
        first.click('#me [aria-label=Settings]')
        expect(first.locator('#cache')).to_be_checked()
        second.click('#about')
        second.uncheck('#keep-offline')
        expect(first.locator('#cache')).not_to_be_checked()
        first.click('#dismiss')
        first.fill('#write', 'Local only')
        assert not first.evaluate('localStorage.length')
        print('PASS offline opt-out is reflected in the other view')
        assert not errors, errors


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as home, sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        try:
            run(browser, home)
        finally:
            browser.close()
