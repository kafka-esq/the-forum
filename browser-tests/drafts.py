"""Exercise the browser client and the two desktop composers."""
import os
from pathlib import Path
import tempfile

from playwright.sync_api import expect, sync_playwright
from client import fits
from desktop import demo, local_ports, open_tab, private_to, room, send
from membership import add_second_browser
from groups import first, show_list, CURRENT


def toggle(page, enabled):
    show_list(page)
    first.enter(page, '#me [aria-label=Settings]')
    option = page.get_by_role('checkbox', name='Keep unfinished messages')
    expect(option).to_be_checked(checked=not enabled)
    option.focus()
    expect(option).to_be_in_viewport()
    page.keyboard.press('Space')
    expect(option).to_be_checked(checked=enabled)
    expect(option).to_be_enabled()
    page.keyboard.press('Escape')
    expect(page.locator('#sheet')).to_be_hidden()


def browser_drafts(browser):
    url = (Path(__file__).resolve().parents[1] / 'Common-Room-Client.html').as_uri()
    with browser.new_context(viewport={'width': 320, 'height': 720}) as narrow, browser.new_context() as other:
        writer, peer = narrow.new_page(), other.new_page()
        for page, name in ((writer, 'River'), (peer, 'Robin')):
            page.goto(url)
            first.register(page, name)
        add_second_browser(writer, peer)
        chat = writer.locator(CURRENT).get_attribute('data-key')
        board = writer.locator(first.ROOMS + '[aria-current=false]').get_attribute('data-key')
        field, status = writer.locator('#write'), writer.locator('#web-draft-status')
        hint = 'Draft only in this tab · Save in Settings'
        first.open_room(writer, chat)
        expect(status).to_be_hidden()
        field.focus()
        start = field.bounding_box()['y']
        writer.keyboard.type('By the entrance')
        expect(status).to_have_text(hint)
        expect(status).to_be_in_viewport()
        expect(field).to_be_focused()
        assert abs(field.bounding_box()['y'] - start) < 2
        fits(writer)
        first.open_room(writer, board)
        expect(status).to_be_hidden()
        field.fill('Board topic')
        expect(status).to_have_text(hint)
        hint_button = status.get_by_role('button', name='Save in Settings')
        hint_button.focus()
        writer.keyboard.press('Enter')
        consent = writer.locator('#remember-drafts')
        expect(consent).to_be_focused()
        expect(consent).not_to_be_checked()
        expect(writer.locator('#sheet')).to_contain_text('Anyone using this browser profile')
        writer.keyboard.press('Escape')
        expect(field).to_have_value('Board topic')
        expect(status).to_have_text(hint)
        hint_button.click()
        consent.check()
        expect(consent).to_be_enabled()
        writer.keyboard.press('Escape')
        first.open_room(writer, board)
        expect(status).to_have_text('Draft saved here')
        first.open_room(writer, chat)
        expect(field).to_have_value('By the entrance')
        expect(status).to_have_text('Draft only in this tab · Edit to save')
        field.press('End')
        writer.keyboard.type('.')
        expect(status).to_have_text('Draft saved here')
        toggle(writer, False)
        first.open_room(writer, chat)
        expect(field).to_have_value('By the entrance.')
        expect(status).to_have_text(hint)
        field.press('Control+a')
        writer.keyboard.press('Backspace')
        expect(status).to_be_hidden()
        writer.keyboard.type('See you there.')
        expect(status).to_have_text(hint)
        writer.keyboard.press('Control+Enter')
        expect(writer.locator('.bubble')).to_have_text('See you there.')
        expect(field).to_have_value('')
        expect(status).to_be_hidden()
        first.open_room(writer, board)
        expect(field).to_have_value('Board topic')
        expect(status).to_have_text(hint)
        writer.reload()
        first.open_room(writer, board)
        expect(field).to_have_value('')
        expect(status).to_be_hidden()
        print('PASS keyboard draft hints at 320px, opt-in, room changes, opt-out, send and reload')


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
            browser_drafts(browser)
            run(browser, home)
        finally:
            browser.close()
