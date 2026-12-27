"""Exercise the bundled phone text and a real offline backup in two browsers.

Run from the source root with python3 -B ios/browser-check.py. Requires
Playwright and its Chromium and Firefox builds. CHROMIUM may override the
executable. Desktop emulation cannot verify WKWebView or the Files picker.
"""
import os
from pathlib import Path
import re
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ENTRY = (ROOT / 'Common-Room-Client.html').as_uri()
PHONE = (ROOT / 'ios/App/Phone.js').read_text(encoding='utf-8')


def open_profile(engine, folder, width):
    options = {}
    if engine.name == 'chromium' and os.environ.get('CHROMIUM'):
        options['executable_path'] = os.environ['CHROMIUM']
    return engine.launch_persistent_context(
        folder, offline=True, accept_downloads=True, **options,
        viewport={'width': width, 'height': 660})


def open_page(context):
    page = context.pages[0] if context.pages else context.new_page()
    page.set_default_timeout(10000)
    page.goto(ENTRY)
    page.evaluate(PHONE)
    return page


def contact_card(page, *, try_export=False):
    page.click('#me [aria-label=Settings]')
    page.click('#sheet [data-act=card]')
    value = page.locator('#outgoing').input_value()
    assert value.startswith('CRC2.')
    if try_export:
        # Test the same button and the same blob as the simulator. Discard
        # the first copy, then compare the second locally without printing it.
        for attempt in range(2):
            with page.expect_download() as request:
                page.get_by_role('button', name='Save as a file', exact=True).click()
            file = request.value
            assert file.url.startswith('blob:') and file.suggested_filename == 'Common-Room-card.txt'
            if attempt:
                assert file.path().read_text(encoding='utf-8') == value
            file.delete()
    page.click('#dismiss')
    return value


def save(page, path):
    page.click('#me [aria-label=Settings]')
    page.click('#sheet [data-act=travel-backup]')
    page.check('#travel-consent')
    page.click('#travel-create')
    key = page.locator('#travel-key').text_content().strip()
    assert re.fullmatch(r'[A-F0-9]{8}( [A-F0-9]{8}){7}', key)
    page.check('#travel-saved')
    with page.expect_download() as first:
        page.get_by_role('button', name='Save encrypted file').click()
    # Discard the first browser download. The actual iOS system cancellation
    # is a separate native test. Never log, print or persist the recovery key.
    first.value.delete()
    expect(page.locator('#travel')).to_contain_text('If you cancelled')
    expect(page.locator('#travel-key')).to_have_count(0)
    with page.expect_download() as retry:
        page.get_by_role('button', name='Save again').click()
    assert retry.value.suggested_filename == 'The-Forum-Profile.forum'
    retry.value.save_as(path)
    assert path.read_bytes().startswith(b'CRB1\n')
    page.click('#travel-check')
    review(page, key, path)
    expect(page.locator('#travel-install')).to_have_count(0)
    return key


def review(page, key, path):
    page.set_input_files('#travel-file', path)
    page.fill('#travel-secret', key)
    page.click('#travel-review')
    expect(page.locator('#travel-summary')).to_contain_text('River')
    expect(page.locator('#travel-secret')).to_have_count(0)


def move(sender, receiver, folder):
    backup = folder / 'profile.forum'
    with open_profile(sender, folder / 'old', 390) as browser:
        page = open_page(browser)
        expect(page.locator('#local-profile')).to_contain_text('this iPhone')
        expect(page.locator('[data-act=install-help]')).to_be_hidden()
        page.click('[data-act=demo]')
        page.click('[data-act=end-demo]:visible')
        assert page.locator('.welcome a.source-link').get_attribute('href').endswith('/trial/iphone-v2222')
        page.fill('#nickname', 'River')
        page.set_viewport_size({'width': 390, 'height': 405})
        page.wait_for_function("""() => document.querySelector('#register button')
            .getBoundingClientRect().bottom <= innerHeight &&
            document.querySelector('#nickname').getBoundingClientRect().top >= 0""", timeout=3000)
        page.click('#register button')
        page.set_viewport_size({'width': 390, 'height': 660})
        expect(page.get_by_role('button', name='Invite someone', exact=True)).to_be_visible()
        signed = contact_card(page)
        key = save(page, backup)
    with open_profile(receiver, folder / 'new', 320) as browser:
        page = open_page(browser)
        page.click('[data-act=travel-restore]')
        review(page, key, backup)
        expect(page.locator('#travel-install')).to_be_disabled()
        page.check('#travel-confirm')
        page.click('#travel-install')
        expect(page.locator('#sheet')).to_be_hidden()
        assert contact_card(page) == signed
    with open_profile(receiver, folder / 'new', 320) as browser:
        page = open_page(browser)
        assert contact_card(page, try_export=True) == signed
    print('PASS', sender.name, 'to', receiver.name,
          'offline backup retry, verification, consent, restore and signed card export after restart')


if __name__ == '__main__':
    with sync_playwright() as pw:
        for a, b in ((pw.chromium, pw.firefox), (pw.firefox, pw.chromium)):
            with TemporaryDirectory() as directory:
                move(a, b, Path(directory))
