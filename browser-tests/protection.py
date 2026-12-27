"""Run from the source root with Chromium and optionally the packaged Linux executable."""
import json
import os
import tempfile

from playwright.sync_api import expect, sync_playwright

from desktop import demo, local_ports, open_tab, private_to, room, send


TOPIC = 'Doors open at six'
SELECTED = 'Meet me at the side entrance'
SECOND = 'Another message about the entrance'
BOARD = 'Saturday notice'
OTHER = 'I can unlock the front door'
DRAFT = 'Could you bring an extra key?'
PRIVATE = 'My private arrival time'
WAITING = 'A private update before the meeting'
UNRELATED = 'A different private note'


def options(page, body):
    post = page.locator('#messages .post').filter(has_text=body)
    post.locator('[data-act=post-actions]').click()
    expect(page.locator('#sheet')).to_be_visible()


def review(page, action, *, cancel=False):
    page.click(f'#sheet [data-act={action}]')
    confirm = page.locator('#sheet [data-act=protect-confirm]')
    expect(confirm).to_be_visible()
    expect(page.locator('#sheet-body')).to_contain_text('Alice')
    assert page.locator('#sheet').evaluate('el => el.scrollWidth <= el.clientWidth')
    if cancel:
        page.click('#sheet [data-act=close]')
    else:
        confirm.press('Enter')
    expect(page.locator('#sheet')).to_be_hidden()


def protections(page):
    page.click('#me [aria-label=Settings]')
    page.click('#sheet [data-act=protections]')


def record(page):
    # Compare the downloaded file to the selected signed reply, including
    # its parent ID. The parent text, other posts and DMs stay out of it.
    downloads = []
    page.on('download', lambda d: downloads.append(d))
    options(page, SELECTED)
    original = json.loads(page.locator('#sheet pre.code').text_content())
    assert original['parent'] and original['signature'] and original['content'] == SELECTED
    page.click('#sheet [data-act=record]')
    expect(page.locator('#sheet [data-act=record-download]')).to_be_visible()
    page.click('#dismiss')
    assert not downloads
    options(page, SELECTED)
    page.click('#sheet [data-act=record]')
    with page.expect_download() as saved:
        page.press('#sheet [data-act=record-download]', 'Enter')
    expect(page.locator('#sheet')).to_be_hidden()
    assert len(downloads) == 1
    result = saved.value.path().read_text(encoding='utf-8')
    assert set(original) == {'id', 'room', 'author', 'time', 'parent', 'content', 'signature'}
    assert json.loads(result) == {'format': 'the-forum.record.v1', 'event': original}
    assert all(value not in result for value in (TOPIC, OTHER, PRIVATE))
    print('PASS one signed reply saved after confirmation, with no parent text, private mail or extra fields')


def check_muted(page):
    expect(page.locator('#messages')).to_contain_text(OTHER)
    expect(page.locator('#messages')).not_to_contain_text(SELECTED)
    expect(page.locator('#messages')).not_to_contain_text(SECOND)
    page.fill('#search', 'entrance')
    expect(page.locator('.search-result')).to_have_count(0)
    page.fill('#search', '')
    stored = page.evaluate('JSON.stringify(localStorage)')
    assert all(value not in stored for value in (SELECTED, SECOND, PRIVATE, WAITING, UNRELATED))


def check_reply(page):
    expect(page.locator('#write')).to_have_value(DRAFT)
    expect(page.locator('#replying')).to_contain_text('Reply unavailable')
    expect(page.locator('#replying')).not_to_contain_text(SELECTED)
    expect(page.locator('#deliver')).to_be_disabled()


def run(browser, home):
    errors = []
    port = local_ports()
    with demo(home, port) as urls:
        sam, alice, bob = [open_tab(browser, url, errors) for url in urls]
        sam.bring_to_front()
        sam.wait_for_function('navigator.serviceWorker?.controller != null')
        sam.click('#me [aria-label=Settings]')
        sam.check('#cache')
        sam.click('#dismiss')
        send(sam, TOPIC)
        options(sam, TOPIC)
        expect(sam.locator('#sheet [data-act=mute]')).to_have_count(0)
        sam.click('#dismiss')

        alice.bring_to_front()
        private_to(alice, 'Sam')
        send(alice, PRIVATE)
        room(alice, 'runs')
        options(alice, TOPIC)
        alice.click('#sheet [data-act=reply]')
        send(alice, SELECTED)
        room(alice, 'gear')
        send(alice, BOARD)
        bob.bring_to_front()
        send(bob, OTHER)

        sam.bring_to_front()
        private_to(sam, 'Alice')
        options(sam, PRIVATE)
        expect(sam.locator('#sheet [data-act=record]')).to_have_count(0)
        expect(sam.locator('#sheet [data-act=mute]')).to_have_count(0)
        review(sam, 'pause', cancel=True)
        room(sam, 'runs')
        expect(sam.locator('#messages')).to_contain_text(OTHER)
        record(sam)
        options(sam, SELECTED)
        sam.click('#sheet [data-act=reply]')
        sam.fill('#write', DRAFT)
        expect(sam.locator('#replying')).to_contain_text(SELECTED)
        options(sam, SELECTED)

        # Apply the mute from a narrow second tab while the first tab has an
        # unfinished reply. The draft must never silently become a new post.
        second = sam.context.new_page()
        second.set_default_timeout(9000)
        second.on('pageerror', lambda error: errors.append(str(error)))
        second.set_viewport_size({'width': 320, 'height': 760})
        second.goto(urls[0])
        room(second, 'runs')
        options(second, SELECTED)
        review(second, 'mute', cancel=True)
        expect(second.locator('#messages')).to_contain_text(SELECTED)
        options(second, SELECTED)
        review(second, 'mute')
        expect(second.locator('#messages')).not_to_contain_text(SELECTED)
        second.close()
        sam.bring_to_front()
        expect(sam.locator('#sheet')).to_be_hidden()
        expect(sam.locator('#sheet-body')).not_to_contain_text(SELECTED)
        check_reply(sam)
        check_muted(sam)
        sam.reload()
        check_reply(sam)
        check_muted(sam)
        room(sam, 'gear')
        expect(sam.locator('#messages')).to_contain_text(BOARD)
        print('PASS mute in another tab clears the quote, keeps typed text and leaves the board available')

        alice.bring_to_front()
        room(alice, 'runs')
        send(alice, SECOND)
        bob.bring_to_front()
        expect(bob.locator('#messages')).to_contain_text(SECOND)
        expect(bob.locator('#messages')).to_contain_text(SELECTED)
        sam.bring_to_front()
        room(sam, 'runs')
        check_muted(sam)
        private_to(sam, 'Alice')
        expect(sam.locator('#messages')).to_contain_text(PRIVATE)
        # A stale confirmation in an older tab must never flip a pause
        # that the account owner has already applied in a newer tab.
        pause_writes = []
        sam.on('request', lambda req: pause_writes.append(req.method)
               if req.url.endswith('/api/pause') else None)
        sam.click('#title [data-act=info]')
        sam.click('#sheet [data-act=pause]')
        expect(sam.locator('#sheet [data-act=protect-confirm]')).to_be_visible()
        second = sam.context.new_page()
        second.set_default_timeout(9000)
        second.on('pageerror', lambda error: errors.append(str(error)))
        second.goto(urls[0])
        private_to(second, 'Alice')
        options(second, PRIVATE)
        review(second, 'pause')
        expect(second.locator('#audience')).to_contain_text('Incoming mail paused')
        second.close()
        sam.bring_to_front()
        sam.click('#sheet [data-act=protect-confirm]')
        expect(sam.locator('#problem')).to_contain_text('setting has changed')
        assert not pause_writes
        sam.click('#dismiss')
        expect(sam.locator('#audience')).to_contain_text('Incoming mail paused')

        alice.bring_to_front()
        private_to(alice, 'Sam')
        send(alice, WAITING)
        bob.bring_to_front()
        private_to(bob, 'Sam')
        send(bob, UNRELATED)
        sam.bring_to_front()
        private_to(sam, 'Bob')
        expect(sam.locator('#messages')).to_contain_text(UNRELATED)
        private_to(sam, 'Alice')
        expect(sam.locator('#messages')).to_contain_text(PRIVATE)
        expect(sam.locator('#messages')).not_to_contain_text(WAITING)
        options(sam, PRIVATE)
        review(sam, 'resume-mail', cancel=True)
        room(sam, 'runs')
        check_muted(sam)
        check_reply(sam)
        alice.context.close()
        bob.context.close()
        print('PASS a pause keeps past mail, withholds pending mail and lets another sender through')

    expect(sam.locator('#me')).to_contain_text('Offline copy', timeout=12000)
    check_muted(sam)
    check_reply(sam)
    sam.reload()
    expect(sam.locator('#me')).to_contain_text('Offline copy', timeout=12000)
    check_muted(sam)
    check_reply(sam)
    options(sam, OTHER)
    expect(sam.locator('#sheet [data-act=record]')).to_have_count(0)
    expect(sam.locator('#sheet [data-act=mute]')).to_have_count(0)
    sam.click('#dismiss')
    print('PASS the offline copy omits muted text and private conversations')

    with demo(home, port) as urls:
        sam.goto(urls[0])
        expect(sam.locator('#me')).to_contain_text('Connected', timeout=12000)
        check_muted(sam)
        check_reply(sam)
        sam.click('[data-act=cancel-reply]')
        sam.click('#sheet [data-act=change-reply]')
        expect(sam.locator('#write')).to_have_value(DRAFT)
        expect(sam.locator('#deliver')).to_be_enabled()
        private_to(sam, 'Alice')
        expect(sam.locator('#audience')).to_contain_text('Incoming mail paused')
        expect(sam.locator('#messages')).not_to_contain_text(WAITING)
        protections(sam)
        expect(sam.locator('#sheet [data-act=resume-mail]')).to_have_count(1)
        review(sam, 'unmute')
        expect(sam.locator('#audience')).to_contain_text('Incoming mail paused')
        room(sam, 'runs')
        expect(sam.locator('#messages')).to_contain_text(SELECTED)
        expect(sam.locator('#messages')).to_contain_text(SECOND)
        expect(sam.locator('#write')).to_have_value(DRAFT)
        expect(sam.locator('#replying')).to_be_hidden()
        protections(sam)
        expect(sam.locator('#sheet [data-act=unmute]')).to_have_count(0)
        review(sam, 'resume-mail')
        private_to(sam, 'Alice')
        expect(sam.locator('#audience')).not_to_contain_text('Incoming mail paused')
        expect(sam.locator('#messages')).to_contain_text(WAITING, timeout=15000)
        expect(sam.locator('#messages .post').filter(has_text=WAITING)).to_have_count(1)
        alice = open_tab(browser, urls[1], errors)
        private_to(alice, 'Sam')
        expect(alice.locator('.post').filter(has_text=WAITING)).to_contain_text('Delivered', timeout=15000)
        assert not errors, 'Unexpected page error during personal protection checks.'
        print('PASS both choices persisted across peer restart, independent undo and one queued delivery')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as home, sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        try:
            run(browser, home)
        finally:
            browser.close()
