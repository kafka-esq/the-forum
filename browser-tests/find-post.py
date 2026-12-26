"""Exercise explicit post recovery on disposable peers. Optional Linux executable.

Set FORUM_FIND_SCREENSHOT=1 to refresh docs/images/find-post.png.
"""
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import tempfile

from playwright.sync_api import expect, sync_playwright

from desktop import demo, local_ports, open_tab, room, send


BOARD = 'Repair night'
TOPIC = 'Tools for Thursday\nBring your bike. We’ll have spare tubes and a pump.'
CHAT = 'I left the red toolbox by the door.'
DRAFT = 'Do we have enough patches?'
REPLY = 'I can bring a patch kit.'


def download(page, message):
    post = page.locator('#messages article').filter(has_text=message.splitlines()[0]).last
    post.locator('[data-act=post-actions]').click()
    page.click('#sheet [data-act=record]')
    with page.expect_download() as item:
        page.click('#sheet [data-act=record-download]')
    raw = item.value.path().read_bytes()
    event = json.loads(raw)['event']
    assert event['content'] == message
    return raw, event


def prepare(browser, home, port, errors):
    with demo(home, port) as urls:
        sam, alice, bob = [open_tab(browser, url, errors) for url in urls]
        send(alice, CHAT)
        alice.click('[data-act=new]')
        alice.fill('#new-space [name=title]', BOARD)
        alice.select_option('#new-space [name=format]', 'board')
        alice.click('#new-space button')
        expect(alice.locator('#conversation-name')).to_have_text(BOARD)
        send(alice, TOPIC)
        # Sam and Bob receive both posts. Bob keeps signed copies of Alice's
        # originals. Nothing from Sam's own browser is used to recover them.
        bob.bring_to_front()
        other, chat = download(bob, CHAT)
        for page in (sam, bob):
            page.bring_to_front()
            expect(page.locator('#messages')).to_contain_text(CHAT)
            page.locator('#list [data-act=open]').filter(has_text=BOARD).click()
            expect(page.locator('.topic h3')).to_have_text(TOPIC.splitlines()[0])
        raw, topic = download(bob, TOPIC)
        alice.bring_to_front()
        alice.click('.topic [data-act=reply]')
        send(alice, REPLY)
        for page in (sam, bob):
            page.bring_to_front()
            expect(page.locator('.topic .response')).to_contain_text(REPLY)
        reply_file, reply = download(bob, REPLY)
        assert reply['parent'] == topic['id']
        for page in (sam, alice, bob):
            page.context.close()
    # Only age local receipt times in Sam's stopped disposable journal.
    # Startup compaction does the expiry, leaving the signed events intact
    # on the other two peers.
    journal = Path(home)/'demo'/'Sam'/'events.jsonl'
    rows = [json.loads(line) for line in journal.read_text(encoding='utf-8').splitlines()]
    assert len(rows) == 3 and {r['event']['id'] for r in rows} == {topic['id'], chat['id'], reply['id']}
    for row in rows:
        row['received'] = 1
    journal.write_text(''.join(json.dumps(r)+'\n' for r in rows), encoding='utf-8')
    return raw, topic, other, chat, reply_file, reply, journal


def switch(page, status):
    page.click('#me [aria-label=Settings]')
    page.click('#sheet [data-act=online]')
    expect(page.locator('#me')).to_contain_text(status, timeout=12000)


def fits(page):
    assert page.locator('#sheet').evaluate('el=>el.scrollWidth<=el.clientWidth')


def find(page, event, search=False):
    page.press('#list [data-act=saved]', 'Enter')
    page.press('#sheet [data-act=missing-posts]', 'Enter')
    if search:
        results = page.locator('#missing-list [data-act=find-post]')
        for query, count in [('aLiCe', 3), ('no such place', 0), (BOARD.lower(), 2), (event['id'], 1)]:
            page.fill('#missing-search', query)
            expect(results).to_have_count(count)
    button = page.locator('#sheet [data-act=find-post][data-key="'+event['id']+'"]')
    expect(button).to_contain_text('Alice')
    expect(button).to_contain_text(('Reply ' if event['parent'] else 'Post ') + event['id'][:10])
    assert event['content'].splitlines()[0] not in page.locator('#sheet').inner_text()
    fits(page)
    button.press('Enter')
    expect(page.locator('#recover-file')).to_be_visible()
    fits(page)


def illustration(browser, url, topic, errors):
    # Only the separate test profile and fictitious names enter the picture.
    page = browser.new_page(viewport={'width': 375, 'height': 812}, device_scale_factor=2,
                            is_mobile=True, has_touch=True, color_scheme='light', reduced_motion='reduce')
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    # Set only this screenshot browser's clock eight days ahead so its
    # relative date reflects the simulated expiry of the receipt.
    page.clock.set_fixed_time(datetime.fromtimestamp(topic['time']/1000 + 8*86400, tz=timezone.utc))
    page.goto(url)
    find(page, topic)
    expect(page.locator('[data-act=ask-copy]')).to_be_visible()
    page.tap('#post-finder > .sub')
    page.evaluate('document.fonts.ready')
    assert '#' not in page.url
    assert not re.search(r'https?://|#[a-z]+=|[\w-]{43}', page.locator('body').inner_text())
    image = Path(__file__).resolve().parents[1]/'docs'/'images'/'find-post.png'
    page.screenshot(path=str(image), caret='hide')
    page.context.close()


def choose(page, raw):
    page.set_input_files('#recover-file', {'name': 'Post.json', 'mimeType': 'application/json', 'buffer': raw})


def recovered(page, event):
    expect(page.locator('#recovery-status')).to_contain_text('back in your group history')
    fits(page)
    page.press('#sheet [data-act=jump][data-key="'+event['id']+'"]', 'Enter')
    post = page.locator('#post-'+event['id'])
    expect(post).to_be_focused()
    expect(post).to_contain_text(event['content'].splitlines()[0])


def run(browser, home):
    port, errors = local_ports(), []
    raw, topic, other, chat, reply_file, reply, journal = prepare(browser, home, port, errors)
    with demo(home, port) as urls:
        alice = open_tab(browser, urls[1], errors)
        switch(alice, 'Offline')
        sam = open_tab(browser, urls[0], errors)
        expect(sam.locator('#me')).to_contain_text('Connected', timeout=12000)
        expect(sam.locator('#messages')).not_to_contain_text(CHAT)
        if os.getenv('FORUM_FIND_SCREENSHOT') == '1':
            illustration(browser, urls[0], topic, errors)
            sam.bring_to_front()
        sam.fill('#write', DRAFT)
        writes = []
        sam.context.on('request', lambda r: writes.append(r.url.split('/api/')[-1])
                       if r.method == 'POST' else None)
        switch(sam, 'Offline')
        assert not journal.read_bytes()
        writes.clear()
        sam.set_viewport_size({'width': 320, 'height': 748})
        sam.click('#me [data-act=appearance]')
        sam.select_option('[data-pref=scale]', '1.24')
        sam.click('#dismiss')
        find(sam, topic, search=True)
        expect(sam.locator('[data-act=ask-copy]')).to_have_count(0)
        for invalid in (other, reply_file, raw.replace(b'Thursday', b'Saturday')):
            choose(sam, invalid)
            expect(sam.locator('#problem')).to_be_visible()
            expect(sam.locator('#recover-file')).to_have_value('')
            expect(sam.locator('#sheet [data-act=confirm-recover]')).to_have_count(0)
            assert CHAT not in sam.locator('#sheet').inner_text()
        choose(sam, raw)
        expect(sam.locator('#sheet [data-act=confirm-recover]')).to_be_visible()
        expect(sam.locator('#recover-text')).not_to_be_visible()
        sam.get_by_text('Show signed text', exact=True).click()
        expect(sam.locator('#recover-text')).to_have_text(TOPIC)
        fits(sam)
        sam.keyboard.press('Escape')
        expect(sam.locator('#sheet')).to_be_hidden()
        assert not writes and not journal.read_bytes()
        print('PASS wrong signed post, modified file and cancelled review made no writes')

        # The draft and current consent belong to this one screen. An
        # explicit hide in Advanced view must invalidate a pending review.
        find(sam, topic)
        choose(sam, raw)
        expect(sam.locator('[data-act=confirm-recover]')).to_be_visible()
        advanced = sam.context.new_page()
        advanced.on('pageerror', lambda exc: errors.append(str(exc)))
        advanced.goto(urls[0].replace('/#', '/advanced.html#'))
        advanced.click('#my-feed')
        advanced.click('#feed-nav [data-view=expired]')
        card = advanced.locator('article.memory-card[data-id="'+topic['id']+'"]')
        card.locator('[data-memory=hide]').click()
        expect(card).to_contain_text('Restore to request a copy')
        expect(card.locator('[data-memory=recall]')).to_have_count(0)
        sam.bring_to_front()
        expect(sam.locator('#sheet')).to_be_hidden()
        expect(sam.locator('#recover-text')).to_have_count(0)
        assert not journal.read_bytes() and 'recover-post' not in writes
        advanced.bring_to_front()
        card.locator('[data-memory=restore]').click()
        expect(card.locator('[data-memory=recall]')).to_have_count(1)
        advanced.close()
        writes.clear()
        print('PASS hiding the topic cancelled file review and removed the unavailable Advanced action')
        second = sam.context.new_page()
        second.set_default_timeout(9000)
        second.on('pageerror', lambda exc: errors.append(str(exc)))
        second.goto(urls[0])
        find(second, topic)
        choose(second, raw)
        expect(second.locator('[data-act=confirm-recover]')).to_be_visible()
        sam.bring_to_front()
        find(sam, topic)
        choose(sam, raw)
        expect(sam.locator('#sheet [data-act=confirm-recover]')).to_contain_text('share with group')
        expect(sam.locator('#sheet-body')).to_contain_text(BOARD)
        assert not writes
        sam.press('#sheet [data-act=confirm-recover]', 'Enter')
        recovered(sam, topic)
        second.bring_to_front()
        recovered(second, topic)
        sam.bring_to_front()
        assert writes == ['recover-post'] and json.loads(journal.read_text(encoding='utf-8'))['event'] == topic
        print('PASS offline recovery restored the original once and updated a stale confirmation in another tab')

        expect(sam.locator('#messages')).not_to_contain_text(REPLY)
        sam.click('[data-act=back]')
        find(sam, reply)
        choose(sam, reply_file)
        expect(sam.locator('#sheet-body')).to_contain_text(reply['id'][:10])
        expect(sam.locator('#sheet-body')).to_contain_text('earlier posts')
        sam.press('#sheet [data-act=confirm-recover]', 'Enter')
        recovered(sam, reply)
        expect(sam.locator('.topic .response')).to_have_text(re.compile('.*patch kit.*', re.S))
        assert writes == ['recover-post', 'recover-post']
        print('PASS identified and restored a missing reply separately under the original topic')
        sam.click('[data-act=back]')
        find(sam, chat)
        expect(sam.locator('[data-act=ask-copy]')).to_have_count(0)
        second.bring_to_front()
        switch(second, 'Connected')
        second.close()
        sam.bring_to_front()
        sam.click('#sheet [data-act=ask-copy]')
        expect(sam.locator('#sheet [data-act=confirm-copy]')).to_be_visible()
        fits(sam)
        sam.keyboard.press('Escape')
        assert 'memory' not in writes
        find(sam, chat)
        sam.click('#sheet [data-act=ask-copy]')
        sam.press('#sheet [data-act=confirm-copy]', 'Enter')
        recovered(sam, chat)
        expect(sam.locator('#write')).to_have_value(DRAFT)
        assert writes.count('memory') == 1 and 'post' not in writes
        print('PASS a group request reached another holder with the author offline and the draft remained unsent')
        alice.context.close()
        sam.context.close()

    with demo(home, port) as urls:
        sam = open_tab(browser, urls[0], errors)
        expect(sam.locator('#messages article')).to_have_count(1)
        expect(sam.locator('#messages')).to_contain_text(CHAT)
        room(sam, topic['room'])
        expect(sam.locator('#messages .topic')).to_have_count(1)
        expect(sam.locator('#messages')).to_contain_text(TOPIC.splitlines()[0])
        assert [json.loads(line)['event'] for line in journal.read_text(encoding='utf-8').splitlines()] == [topic, reply, chat]
        assert not errors, errors
        sam.context.close()
        print('PASS all three signed originals persisted across restart without duplicate posts')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as home, sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        try:
            run(browser, home)
        finally:
            browser.close()
