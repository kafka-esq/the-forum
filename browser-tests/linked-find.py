"""Restore a signed post from a linked screen. Optional argument is a Linux executable."""
import json
import os
from pathlib import Path
import tempfile

from playwright.sync_api import expect, sync_playwright

from desktop import open_tab, room, send
from linked import devices, fits, peer, qr_link, setup, test_certificate, verify_storage


MESSAGES = ['The meeting is on Thursday.', 'I have the spare key.']
DESKTOP_DRAFT = 'Unfinished note on the computer'
PHONE_DRAFT = 'Unfinished note on the linked screen'


def prepare(browser, folder, cmd, peers, errors):
    # Rowan writes and exports both posts. Ivy receives them via ordinary sync.
    saved = []
    with peer(cmd, peers[0], folder) as owner, peer(cmd, peers[1], folder) as writer:
        host, other = [open_tab(browser, url, errors) for url in (owner, writer)]
        for text in MESSAGES:
            send(other, text)
            other.locator('.post').filter(has_text=text).locator('[data-act=post-actions]').click()
            other.click('#sheet [data-act=record]')
            with other.expect_download() as item:
                other.click('#sheet [data-act=record-download]')
            data = item.value.path().read_bytes()
            event = json.loads(data)['event']
            assert event['content'] == text
            saved.append((event, data))
        host.bring_to_front()
        for text in MESSAGES:
            expect(host.locator('#messages')).to_contain_text(text, timeout=12000)
        host.context.close()
        other.context.close()

    # Age the stopped recipient's local receipt times. Rowan stays offline.
    journal = Path(peers[0]['RELAY_HOME'])/'device'/'events.jsonl'
    rows = [json.loads(line) for line in journal.read_text(encoding='utf-8').splitlines()]
    assert len(rows) == 2 and {r['event']['id'] for r in rows} == {e['id'] for e, _ in saved}
    for row in rows:
        row['received'] = 1
    journal.write_text(''.join(json.dumps(r)+'\n' for r in rows), encoding='utf-8')
    return journal, saved


def approve(host, phone, origin):
    link = qr_link(host, origin)
    phone.goto(link)
    phone.click('[data-act=link-request]')
    expect(phone.locator('#link-code')).to_be_visible()
    host.bring_to_front()
    expect(host.locator('#link-code')).to_be_visible(timeout=10000)
    code = ''.join(host.locator('#link-code').inner_text().split())
    assert len(code) == 6 and code.isdigit()
    assert code == ''.join(phone.locator('#link-code').inner_text().split())
    host.click('[data-act=link-approve]')
    phone.bring_to_front()
    expect(phone.locator('#me')).to_contain_text('Ivy', timeout=10000)
    assert phone.url == origin+'/'


def review(phone, event, data):
    phone.tap('#title [data-act=back]')
    phone.tap('#list [data-act=saved]')
    phone.tap('#sheet [data-act=missing-posts]')
    phone.tap('#sheet [data-act=find-post][data-key="'+event['id']+'"]')
    phone.set_input_files('#recover-file', {'name':'Post.json','mimeType':'application/json','buffer':data})
    expect(phone.locator('#post-finder .notice')).to_contain_text('Ivy')
    expect(phone.locator('#post-finder .notice')).to_contain_text('All group members')
    phone.get_by_text('Show signed text', exact=True).tap()
    expect(phone.locator('#recover-text')).to_have_text(event['content'])
    expect(phone.locator('[data-act=confirm-recover]')).to_be_visible()
    fits(phone)


def run(browser, folder, cert, key):
    cmd, peers, origin, _ = setup(folder, cert, key)
    errors, writes = [], []
    journal, saved = prepare(browser, folder, cmd, peers, errors)
    first, second = saved
    with peer(cmd, peers[0], folder) as owner:
        host = open_tab(browser, owner, errors)
        assert not journal.read_bytes()
        phone = browser.new_page(viewport={'width': 375, 'height': 812},
                                 is_mobile=True, has_touch=True)
        phone.set_default_timeout(10000)
        phone.on('pageerror', lambda exc: errors.append(str(exc)))
        approve(host, phone, origin)
        phone.on('request', lambda r: writes.append(r.url.split('/api/')[-1])
                 if r.method == 'POST' else None)
        room(phone, 'runs')
        host.fill('#write', DESKTOP_DRAFT)
        phone.fill('#write', PHONE_DRAFT)
        review(phone, *first)
        assert not writes and not journal.read_bytes()
        phone.tap('[data-act=confirm-recover]')
        expect(phone.locator('#recovery-status')).to_contain_text('back in your group history')
        phone.tap('#sheet [data-act=jump]')
        expect(phone.locator('#write')).to_have_value(PHONE_DRAFT)
        for page in (phone, host):
            page.bring_to_front()
            expect(page.locator('#messages .post')).to_have_count(1)
            expect(page.locator('#messages')).to_contain_text(MESSAGES[0])
        expect(host.locator('#write')).to_have_value(DESKTOP_DRAFT)
        assert writes == ['recover-post']
        assert json.loads(journal.read_text(encoding='utf-8'))['event'] == first[0]
        print('PASS one linked restoration with the author offline reached the owner and kept both drafts unsent')

        phone.bring_to_front()
        review(phone, *second)
        devices(host)
        host.click('[data-act=link-revoke]')
        expect(host.locator('[data-act=link-new]')).to_be_visible()
        phone.bring_to_front()
        expect(phone.locator('#locked-linked')).to_be_visible(timeout=10000)
        expect(phone.locator('#post-finder, #recover-text, [data-act=confirm-recover]')).to_have_count(0)
        assert all(text not in phone.content() for text in [*MESSAGES, PHONE_DRAFT])
        verify_storage(phone, [*MESSAGES, PHONE_DRAFT], False)
        assert writes == ['recover-post']
        host.bring_to_front()
        host.click('#dismiss')
        expect(host.locator('#write')).to_have_value(DESKTOP_DRAFT)
        host.click('#list [data-act=saved]')
        host.click('#sheet [data-act=missing-posts]')
        expect(host.locator('#missing-list [data-act=find-post]')).to_have_count(1)
        expect(host.locator('#missing-list [data-act=find-post]')).to_have_attribute('data-key', second[0]['id'])
        assert json.loads(journal.read_text(encoding='utf-8'))['event'] == first[0]
        assert not errors, 'Unexpected script error during linked recovery.'
        print('PASS revocation cleared the pending signed file review and no second recovery request was sent')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as fresh, sync_playwright() as driver:
        folder = Path(fresh)
        cert, key, pin = test_certificate(folder)
        browser = driver.chromium.launch(executable_path=os.getenv('CHROMIUM'),
                                         args=['--ignore-certificate-errors-spki-list='+pin])
        try:
            run(browser, folder, cert, key)
        finally:
            browser.close()
