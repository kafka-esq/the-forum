"""Exercise the offline worksheet. These scripted checks are not physical trials."""
from copy import deepcopy
import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


SHEET = Path(__file__).resolve().parents[1]/'docs'/'device-check.html'


def fits(page):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')


def exercise(browser):
    ctx = browser.new_context(viewport={'width': 320, 'height': 740}, reduced_motion='reduce')
    ctx.set_offline(True)
    page = ctx.new_page()
    page.set_default_timeout(5000)
    errors, network = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    ctx.on('request', lambda r: network.append(r.url) if r.url.startswith(('http:', 'https:')) else None)
    page.goto(SHEET.as_uri())
    version = json.loads((SHEET.parents[1]/'package.json').read_text())['version']
    expect(page).to_have_title('Device check · The Forum '+version)
    expect(page.locator('header small')).to_contain_text(version)
    # Exercise a connectivity change before starting. Chromium 143 can
    # retain an initial "online" flag on file URLs until a transition.
    # The listener above must see no HTTP requests in any of these states.
    ctx.set_offline(False)
    page.wait_for_function('navigator.onLine')
    ctx.set_offline(True)
    page.wait_for_function('!navigator.onLine')
    fits(page)
    expect(page.locator('#begin')).to_be_disabled()
    expect(page.locator('#load')).to_be_disabled()
    page.press('#consent', 'Space')
    page.press('#begin', 'Enter')
    expect(page.locator('#error')).to_be_visible()
    for key, value in [('os0', 'Android'), ('version0', '14–15'), ('browser0', 'Chrome'), ('os1', 'iOS')]:
        page.select_option('#'+key, value)
    page.click('#begin')
    expect(page.locator('#work')).to_be_hidden()
    page.select_option('#mode', 'simulated')
    page.click('#begin')
    expect(page.locator('#kind')).to_contain_text('Simulation')
    expect(page.locator('#camera0')).to_be_disabled()
    expect(page.locator('#totals')).to_contain_text('0 tested')
    page.select_option('#install0', 'pass')
    page.select_option('#install1', 'help')
    page.select_option('#first0', 'failed')
    page.select_option('#board0', 'skipped')
    page.select_option('#board1', 'blocked')
    expect(page.locator('#totals')).to_contain_text('3 tested')
    fits(page)
    for name in ['Access', 'Return', 'Keep', 'Review']:
        page.get_by_role('button', name=name, exact=True).press('Enter')
        expect(page.locator('#heading')).to_be_focused()
        if name == 'Return':
            expect(page.locator('#switch0')).to_be_disabled()
            expect(page.locator('#returnlink0')).to_have_value('untested')
            page.select_option('#returnlink1', 'skipped')
            expect(page.locator('#meet0')).to_have_value('untested')
            page.select_option('#meet0', 'failed')
            expect(page.locator('#relay0')).to_have_value('untested')
            page.select_option('#relay0', 'skipped')
            expect(page.locator('#reconnect0')).to_have_value('untested')
            page.select_option('#reconnect0', 'pass')
            expect(page.locator('#totals')).to_contain_text('5 tested')
        fits(page)
    expect(page.locator('#returning')).to_have_count(0)
    expect(page.locator('#save')).to_be_disabled()
    page.check('#allow-save')
    page.select_option('#elapsed', '5–15 minutes')
    expect(page.locator('#save')).to_be_disabled()
    page.check('#allow-save')
    with page.expect_download() as event:
        page.press('#save', 'Enter')
    download = event.value
    assert download.suggested_filename == 'The-Forum-device-check.json'
    data = download.path().read_bytes()
    report = json.loads(data)
    assert set(report) == {'format', 'build', 'mode', 'devices', 'checks', 'elapsed', 'returning'}
    assert report['mode'] == 'simulated' and report['returning'] == 'unknown'
    assert report['build'] == version
    assert report['checks']['returnlink'] == ['untested', 'skipped']
    assert report['checks']['relay'] == ['skipped']
    assert report['checks']['meet'] == ['failed'] and report['checks']['reconnect'] == ['pass']
    assert report['checks']['board'] == ['skipped', 'blocked']
    assert report['checks']['install'] == ['pass', 'help']
    assert all(set(row) == {'os', 'version', 'browser'} for row in report['devices'])
    expect(page.locator('#save')).to_be_disabled()
    page.click('#clear')
    page.click('#stay')
    expect(page.locator('#work')).to_be_visible()
    page.click('#clear')
    page.click('#erase')
    expect(page.locator('#begin')).to_be_disabled()
    expect(page.locator('#mode')).to_have_value('')
    print('PASS offline 320px, keyboard traversal, consent gates, separate outcomes, sanitized simulated export and discard')

    def load(raw, valid=False):
        with page.expect_file_chooser() as picker:
            page.click('#load')
        picker.value.set_files({'name': 'sample.json', 'mimeType': 'application/json', 'buffer': raw})
        if valid:
            expect(page.locator('#imported')).to_be_visible()
        else:
            expect(page.locator('#error')).to_be_visible()
            expect(page.locator('#work')).to_be_hidden()
            expect(page.locator('body')).not_to_contain_text('OutOfScope')
            page.uncheck('#consent')
            page.check('#consent')

    page.check('#consent')
    for edit in [
        lambda d: d.update(notes='OutOfScope'),
        lambda d: d['devices'][0].update(version='OutOfScope'),
        lambda d: d['checks'].update(install=['OutOfScope', 'pass']),
        lambda d: d['checks'].update(camera=['pass', 'pass']),
        lambda d: d['checks'].update(meet=['pass', 'pass']),
        lambda d: d.update(returning='both'),
        lambda d: d.update(build='0.0.0'),
        lambda d: d['checks'].pop('restore')
    ]:
        invalid = deepcopy(report)
        edit(invalid)
        load(json.dumps(invalid, ensure_ascii=False, indent=2).encode())
    load(b'{' + b'"mode":"physical",' + data[1:])
    load(b' ' * 16385)
    load(data, True)
    expect(page.locator('#install1')).to_have_value('help')
    page.get_by_role('button', name='Return', exact=True).click()
    expect(page.locator('#relay0')).to_have_value('skipped')
    expect(page.locator('#meet0')).to_have_value('failed')
    expect(page.locator('#reconnect0')).to_have_value('pass')
    expect(page.locator('#kind')).to_contain_text('Simulation')
    page.reload()
    expect(page.locator('#work')).to_be_hidden()
    expect(page.locator('#consent')).not_to_be_checked()
    assert page.evaluate('!localStorage.length && !sessionStorage.length')
    assert not page.evaluate('indexedDB.databases()')
    print('PASS malformed and over-limit inputs refused, clean file reopened offline, no saved browser state')

    # Inspect the hardware instructions as UI fixtures only. Never record
    # outcomes or persist a report that claims a physical device was tested.
    page.emulate_media(color_scheme='dark')
    page.evaluate("document.documentElement.style.fontSize='200%'")
    for first, second in [('Android', 'iOS'), ('Linux', 'macOS'), ('Windows', 'Linux')]:
        page.check('#consent')
        page.select_option('#mode', 'physical')
        page.select_option('#os0', first)
        page.select_option('#os1', second)
        page.click('#begin')
        expect(page.locator('#kind')).to_contain_text('Self-reported')
        expect(page.locator('#camera1')).to_be_enabled()
        expect(page.locator('#totals')).to_contain_text('0 tested')
        fits(page)
        page.get_by_role('button', name='Return', exact=True).click()
        assert page.locator('#switch0').is_enabled() == (first == 'Android')
        for field in ['#meet0', '#relay0', '#reconnect0']:
            expect(page.locator(field)).to_have_value('untested')
        fits(page)
        page.click('#review')
        expect(page.locator('#returning')).to_have_value('unknown')
        fits(page)
        page.click('#clear')
        page.click('#erase')
    assert not network and not errors, (network, errors)
    ctx.close()
    print('PASS instructions rendered for all five platforms at 200% text with no network requests. No physical evidence collected.')


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        try:
            exercise(browser)
        finally:
            browser.close()
