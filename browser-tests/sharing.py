"""Find an older post after a cold start. Check sharing using real encrypted files.

Run python3 -Bu browser-tests/sharing.py [website/web] with the same dependencies
as contact-link.py. No live links, external host, camera or personal profiles.
"""
from importlib import import_module
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright
from client import WEB, click, fits, post, room
import groups
from groups import first
from membership import add_second_browser, dismiss

contact = import_module('contact-link')
one = import_module('one-post')
cold = contact.cold
CHECK = '#list [data-act=check-sharing]'
LOCATE = '#sheet [data-act=locate-copy]'
IMPORT = '#sheet [data-act=import]'
KNOWN = 'I can bring a map.'
MISSING = 'Where should we meet?'
TOPIC = 'Which map should we use?'
LATEST = 'The final plan'
DRAFT = 'Call me before you go.'
BOARD_DRAFT = 'I have an earlier edition.'


def draft(page, text):
    page.fill('#write', text)
    expect(page.locator('#web-draft-status')).to_have_text('Draft saved here')


def prepare(a, b, url):
    for page, name in ((a, first.HOST), (b, first.GUEST)):
        page.goto(url)
        page.wait_for_function('navigator.serviceWorker.controller !== null')
        first.register(page, name)
    add_second_browser(a, b)
    groups.show_list(b)
    cold.enable_drafts(b)
    chat = b.locator(cold.CURRENT).get_attribute('data-key')
    first.open_room(b, chat)

    # River knows only Robin's first message. Their return file reports
    # that copy, then ten newer posts bury Robin's second message.
    contact.exchange(b, a, KNOWN)
    post(b, MISSING)
    for number in range(9):
        post(a, f'The second entrance is on the other side of the park. Detail {number+1}')
    contact.exchange(a, b, LATEST)
    expect(b.locator('.copy-state')).to_have_text(['Another copy reported', 'Saved here'])
    expect(a.locator('#messages')).not_to_contain_text(MISSING)
    missing = b.locator('.copy-state').last.get_attribute('data-copy-id')
    draft(b, DRAFT)
    room(b, 'Board')
    board = b.locator(cold.CURRENT).get_attribute('data-key')
    post(b, TOPIC)
    topic = b.locator('.copy-state').get_attribute('data-copy-id')
    draft(b, BOARD_DRAFT)
    assert chat and board and chat != board and missing and topic and missing != topic
    return chat, board, missing, topic, cold.public_ids(b)


def locate(page, destination, event, text, unfinished):
    groups.show_list(page)
    action = CHECK + f'[data-key="{destination}"]'
    expect(page.locator(first.ROOMS + f'[data-key="{destination}"]')).to_be_visible()
    assert page.locator(action).evaluate("el => !el.parentElement.closest('button')")
    expect(page.locator(action)).to_have_text('1 post · No copy reported')
    expect(page.locator(action)).to_have_accessible_name(
        '1 post · No copy reported · Check sharing in River' + (' · Board' if text == TOPIC else ''))
    contact.enlarged(page, action)
    first.enter(page, action)
    expect(page.get_by_role('dialog', name='Check sharing', exact=True)).to_be_visible()
    expect(page.locator(LOCATE)).to_have_count(1)
    expect(page.locator(LOCATE)).to_have_attribute('data-key', event)
    expect(page.locator(LOCATE)).to_contain_text(text)
    for other in (KNOWN, LATEST, TOPIC, MISSING, DRAFT, BOARD_DRAFT):
        if other != text:
            expect(page.locator('#sheet')).not_to_contain_text(other)
    contact.enlarged(page, LOCATE)
    first.enter(page, LOCATE)
    expect(page.locator('#sheet')).to_be_hidden()
    expect(page.locator(cold.CURRENT)).to_have_attribute('data-key', destination)
    article = page.locator('#post-'+event)
    expect(article).to_be_focused()
    expect(article).to_be_in_viewport()
    expect(article).to_contain_text(text)
    expect(page.locator('#write')).to_have_value(unfinished)
    fits(page)


def check_return(a, b, root, chat, board):
    # Give River just the missing chat post. Neither exporting it nor
    # opening it on River's side tells Robin anything about its delivery.
    groups.review(a, one.saved(b, MISSING))
    first.enter(a, IMPORT)
    expect(a.locator('#messages')).to_contain_text(MISSING)
    expect(a.locator('#messages')).not_to_contain_text(DRAFT)
    first.enter(a, '#title [data-act=info]')
    first.enter(a, '#sheet [data-act=pack]')
    with a.expect_download() as download:
        first.enter(a, '#sheet [data-act=download]')
    path = root/'return.txt'
    download.value.save_as(path)
    assert path.read_bytes().startswith(b'CRP2.')
    dismiss(a)
    groups.show_list(b)
    chat_check = b.locator(CHECK + f'[data-key="{chat}"]')
    first.enter(b, CHECK + f'[data-key="{chat}"]')
    choice = b.locator(LOCATE)
    expect(choice).to_contain_text(MISSING)
    choice.focus()
    expect(choice).to_be_focused()

    # Keep the selected result open as a different tab first previews,
    # cancels and then approves the same file using this browser profile.
    with b.context.new_page() as second:
        response = second.goto(b.url)
        assert response and response.from_service_worker
        for save in False, True:
            click(second, 'new')
            first.enter(second, '#sheet [data-act=receive]')
            second.set_input_files('#pick-code', path)
            expect(second.locator(IMPORT)).to_be_visible()
            expect(second.locator(CHECK)).to_have_count(2)
            expect(chat_check).to_have_count(1)
            expect(choice).to_be_focused()
            if save:
                first.enter(second, IMPORT)
                expect(second.locator('#sheet')).to_be_hidden()
                expect(b.locator('#sharing-status')).to_have_text('No posts waiting for a copy report.')
                expect(choice).to_have_count(0)
            else:
                dismiss(second)
                expect(second.locator(CHECK)).to_have_count(2)
                expect(choice).to_contain_text(MISSING)

    # This file adds zero new posts. It still supplies evidence for the chat.
    expect(b.locator('#sheet-title')).to_be_focused()
    expect(b.locator('#sheet-title')).to_be_in_viewport()
    expect(b.locator('#sheet')).not_to_contain_text(MISSING)
    expect(chat_check).to_have_count(0)
    first.enter(b, '#sharing [data-act=close]')
    expect(b.locator('#write')).to_be_hidden()
    first.open_room(b, chat)
    expect(b.locator('#messages .bubble').filter(has_text=MISSING)).to_have_count(1)
    expect(b.locator('.copy-state')).to_have_text(['Another copy reported']*2)
    expect(b.locator('#write')).to_have_value(DRAFT)
    b.reload()
    expect(b.locator(CHECK)).to_have_count(1)
    expect(b.locator(CHECK)).to_have_attribute('data-key', board)
    first.open_room(b, board)
    expect(b.locator('#write')).to_have_value(BOARD_DRAFT)
    expect(b.locator('.copy-state')).to_have_text('Saved here')


def check_controls(page, room_id):
    expect(page.locator(cold.CURRENT)).to_have_attribute('data-key', room_id)
    host = import_module('relay-host')
    for scale in ['100%', '124%', '200%']:
        page.evaluate('size => document.documentElement.style.fontSize=size', scale)
        host.round_controls(page)
        fits(page)
    groups.show_list(page)
    first.enter(page, '#me [data-act=appearance]')
    swatches = page.locator('#sheet .swatch, #sheet .swatch span')
    expect(swatches).to_have_count(10)
    assert swatches.evaluate_all("""rows => rows.every(b => {
        const {width, height} = b.getBoundingClientRect();
        return width === height && width > 0;
    })""")
    fits(page)
    dismiss(page)
    print('PASS round controls at 320px with 100%, 124% and 200% text and all five colour swatches')


def check_pages(b, board):
    # The original topic comes first. The last two are behind Show more.
    for number in range(11):
        post(b, f'Next topic {number+1}')
    text = '<b>Which café?</b> ' + '🌍' * 120
    post(b, text)
    post(b, 'Last topic')
    groups.show_list(b)
    action = CHECK + f'[data-key="{board}"]'
    expect(b.locator(action)).to_have_text('14 posts · No copy reported')
    first.enter(b, action)
    expect(b.locator(LOCATE)).to_have_count(12)
    more = '#sharing [data-act=more-copies]'
    first.enter(b, more)
    expect(b.locator(LOCATE)).to_have_count(14)
    expect(b.locator(more)).to_be_hidden()
    target = b.locator(LOCATE).nth(12)
    expect(target).to_be_focused()
    expect(target).to_be_in_viewport()
    expect(target.locator('bdi')).to_have_text(text[:112] + '…')
    expect(target.locator('bdi b')).to_have_count(0)
    event = target.get_attribute('data-key')
    fits(b)
    b.keyboard.press('Enter')
    expect(b.locator('#post-'+event)).to_be_focused()
    expect(b.locator('#post-'+event)).to_contain_text(text)


def test(engine, root, web):
    with contact.site(web, root) as (url, pin), contact.profiles(engine, root, pin) as (a, b):
        chat, board, missing, topic, ids = prepare(a, b, url)

    with contact.profiles(engine, root) as (a, b):
        for page in a, b:
            response = page.goto(url)
            assert response and response.ok and response.from_service_worker
            expect(page.locator(first.ROOMS)).to_have_count(2)
        assert cold.public_ids(b) == ids and cold.public_ids(a) == ids[::-1]
        assert b.viewport_size['width'] == 320
        expect(b.locator(CHECK)).to_have_count(2)
        first.open_room(b, chat)
        expect(b.locator('#post-'+missing)).not_to_be_in_viewport()
        check_controls(b, chat)
        locate(b, board, topic, TOPIC, BOARD_DRAFT)
        locate(b, chat, missing, MISSING, DRAFT)
        print('PASS cold return, 320px at 200% text, room-specific post focus and separate drafts')
        check_return(a, b, root, chat, board)
        print('PASS second-tab preview kept selection, duplicate-only return cleared just the chat and restored focus')
        check_pages(b, board)
        print('PASS 14 topics, keyboard pagination and plain Unicode excerpts')


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) > 2:
        sys.exit('Use python3 -Bu browser-tests/sharing.py [website/web]')
    web = Path(sys.argv[1]).resolve() if len(sys.argv) == 2 else WEB
    assert (web/'index.html').is_file()
    with TemporaryDirectory() as temp, sync_playwright() as pw:
        test(pw.chromium, Path(temp), web)
