"""Update an existing plan in a shared board without erasing its signed history.

Run after build:web. Two disposable Chromium profiles, real data channels,
one loopback host. Both browsers restart with the host shut down.
"""
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

from client import fits, post
import groups
import meet
from meet import cold, first


ORIGINAL = 'Dinner at six\nPlease bring a chair.'
REPLY = 'Topic update:\nDinner at eight'
SEVEN = 'Dinner at seven'
FINAL = 'Dinner at seven in the garden'
UPDATE = '#sheet [data-act=update-topic]'
SHORTCUT = '.topic > .topic-actions [data-act=update-topic]'
OPTIONS = '[data-act=post-actions]'


def hint(page, *, sends=False):
    shortcut = page.locator('#send-hint')
    expect(shortcut).to_be_visible()
    expect(shortcut).to_contain_text('Enter sends' if sends else 'Enter adds a line')
    expect(shortcut).to_be_in_viewport()


def chat_keys(wide, narrow):
    hint(wide, sends=True)
    hint(narrow)
    field = narrow.locator('#write')
    field.fill('Can I bring')
    field.press('Enter')
    expect(field).to_have_value('Can I bring\n')
    for page in wide, narrow:
        expect(page.locator('.bubble')).to_have_count(0)
    narrow.keyboard.insert_text('a friend?')
    field.press('Control+Enter')
    expect(field).to_have_value('')
    expect(wide.locator('.bubble')).to_have_text(['Can I bring\na friend?'])
    # A locator would silently resolve a replacement row after the reply.
    original = narrow.locator('#messages .post').element_handle()
    text = original.eval_on_selector('.bubble', 'el => el.innerText')
    wide.fill('#write', 'Of course.')
    wide.press('#write', 'Enter')
    for page in wide, narrow:
        expect(page.locator('.bubble')).to_have_text(['Can I bring\na friend?', 'Of course.'])
    assert original.evaluate('row => row.isConnected')
    assert original.eval_on_selector('.bubble', 'el => el.innerText') == text
    original.dispose()
    print('PASS the chat hints matched Enter on wide screens and Enter and Ctrl+Enter on narrow screens')


def connect(a, b, *, initial):
    # Avoid putting invitation URLs or comparison codes in a test log.
    try:
        if initial:
            first.enter(a, '#client [data-act=invite]:visible')
        else:
            first.enter(a, '#ribbon [data-act=more-ways]')
            first.enter(a, '#sheet [data-act=reconnect]')
        b.evaluate("code=>{location.hash='join='+code}", cold.invitation(a))
        if initial:
            expect(b.locator('#client h1')).to_contain_text(first.HOST)
            first.register(b, first.GUEST)
        return first.complete(a, b, initial)
    except Exception:
        raise AssertionError('The browsers could not approve their direct connection.') from None


def options(page, *, latest=False):
    target = page.locator('.topic .topic-update').last if latest else page.locator('.topic')
    menu = target.locator(OPTIONS).first
    expect(menu).to_have_accessible_name('Message options')
    menu.press('Enter')
    expect(page.locator('#sheet [data-message-preview]')).to_be_visible()


def begin_update(page, selector):
    expect(page.locator(selector)).to_have_accessible_name('Update topic')
    first.enter(page, selector)
    expect(page.locator('#write')).to_be_focused()
    expect(page.locator('#write')).to_have_value('')
    expect(page.locator('#replying b')).to_have_text('Updating topic')
    expect(page.locator('#deliver')).to_be_disabled()
    fits(page)


def draft(page):
    expect(page.locator('#write')).to_have_value(FINAL)
    expect(page.locator('#replying b')).to_have_text('Updating topic')
    expect(page.locator('#replying .cut')).to_have_text(ORIGINAL)


def plan(page, title):
    hint(page)
    expect(page.locator('.topic h3:visible')).to_have_text([title], timeout=12000)
    expect(page.locator('.topic')).to_have_count(1)
    reply = page.locator('.topic .response .body').filter(has_text=REPLY)
    expect(reply).to_be_visible()
    assert reply.inner_text() == REPLY
    if title == ORIGINAL.splitlines()[0]:
        expect(page.locator('.topic-update, .topic details.original')).to_have_count(0)
    else:
        latest = page.locator('.topic .topic-update')
        expect(latest.locator('.update-label')).to_have_text('Updated by the author')
        expect(latest.locator('h3')).to_have_text(title)
        if title == FINAL:
            expect(page.locator('.response .body').filter(has_text=SEVEN)).to_be_visible()
        history = page.locator('.topic details.original')
        expect(history).to_be_visible()
        assert not history.evaluate('element => element.open')
        history.locator('summary').press('Enter')
        expect(history).to_contain_text(ORIGINAL, use_inner_text=True)
        fits(page)
        history.locator('summary').press('Enter')
    fits(page)


def trial(pw, root):
    with meet.service() as base, cold.pair(pw, root, False) as (a, b):
        for page in a, b:
            page.goto(base)
            page.wait_for_function('navigator.serviceWorker.controller !== null')
        first.register(a, first.HOST)
        expect(a.get_by_role('button', name='Conversation details', exact=True)).to_be_hidden()
        code = connect(a, b, initial=True)
        chat_keys(a, b)
        identities = cold.public_ids(a)
        board = a.locator(first.ROOMS+'[aria-current=false]').get_attribute('data-key')
        assert board
        for page in a, b:
            first.open_room(page, board)
            hint(page)
        title, body = ORIGINAL.splitlines()
        a.fill('#write', title)
        a.press('#write', 'Enter')
        a.keyboard.insert_text(body)
        expect(a.locator('#write')).to_have_value(ORIGINAL)
        first.enter(a, '#deliver')
        expect(a.locator('#write')).to_have_value('')
        expect(b.locator('.topic h3')).to_have_text('Dinner at six', timeout=12000)
        expect(b.locator(SHORTCUT)).to_have_count(0)
        options(b)
        expect(b.locator(UPDATE)).to_have_count(0)
        original = b.locator('#sheet [data-message-preview]').get_attribute('data-message-preview')
        assert original
        first.enter(b, '#dismiss')
        groups.reply(b, 'Dinner at six', REPLY)
        for page in a, b:
            plan(page, 'Dinner at six')
        preview = a.locator(cold.CURRENT+' .sub')
        expect(preview).to_be_visible()
        expect(preview).to_contain_text(REPLY)
        assert first.GUEST in preview.inner_text().partition('Topic update:')[0]
        print('PASS a reply using the update prefix kept its author in the preview and could not retitle the plan')

        cold.enable_drafts(a)
        begin_update(a, SHORTCUT)
        post(a, SEVEN)
        for page in a, b:
            plan(page, SEVEN)
        print('PASS the author changed the visible plan on both screens and kept the original and reply')

        options(a, latest=True)
        begin_update(a, UPDATE)
        a.fill('#write', FINAL)
        expect(a.locator('#web-draft-status')).to_have_text('Draft saved here')
        a.context.set_offline(True)
        a.reload()
        first.open_room(a, board)
        draft(a)
        plan(a, SEVEN)
        expect(b.locator('#messages')).not_to_contain_text(FINAL)

    with cold.pair(pw, root, True) as (a, b):
        cold.relaunch(a, base, identities, board)
        cold.relaunch(b, base, identities[::-1], board)
        draft(a)
        first.enter(a, '#deliver')
        expect(a.locator('#write')).to_have_value('')
        plan(a, FINAL)
        plan(b, SEVEN)
        # Inspect only the displayed signed event's relationship to the
        # original. No key material or comparison code leaves the browser.
        options(a, latest=True)
        assert a.locator('#sheet pre.code').evaluate(
            '(el, id) => JSON.parse(el.textContent).parent === id', original)
        first.enter(a, '#dismiss')
        print('PASS the second update kept its original parent through offline reload and full restart')
        for page in a, b:
            page.context.set_offline(False)
        assert connect(a, b, initial=False) != code
        for page in a, b:
            plan(page, FINAL)
            assert meet.saved_events(page, board) == [6, 0]  # Two chats and four board posts.

    with cold.pair(pw, root, True) as (a, b):
        for page, ids in ((a, identities), (b, identities[::-1])):
            cold.relaunch(page, base, ids, board)
            plan(page, FINAL)
            expect(page.locator('#write')).to_have_value('')
            expect(page.locator('#replying')).to_be_hidden()
        print('PASS both copies reopened offline with the latest plan, preserved history and no leftover draft')


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) > 2:
        sys.exit('Use python3 -Bu browser-tests/topic-update.py [website/web]')
    if sys.argv[1:]:
        meet.WEB = Path(sys.argv[1]).resolve(strict=True)
        if (meet.WEB.parent/'src/meet-server.mjs').is_file():
            meet.ROOT = meet.WEB.parent
    with TemporaryDirectory() as folder, sync_playwright() as driver:
        trial(driver, Path(folder))
