"""Three people start a separate board from two approved WebRTC links.

Run after npm run build:web. No external services or participant data.
"""
from functools import partial
from http.server import ThreadingHTTPServer
from importlib import import_module
import os
from pathlib import Path
import re
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from client import WEB, Quiet, click, fits, post
from direct import launch_options, loopback_fixture


first = import_module('return')
CURRENT = first.ROOMS+'[aria-current=true]'
PENDING = '#list [data-act=group-review]'
INTRO = '#sheet [data-act=group-introduce]'
JOIN = '#sheet [data-act=group-join]'
IMPORT = '#sheet [data-act=group-import]'
TITLE = 'Field Notes'
PRIVATE = 'Only for Ash and River'
OTHER = 'Only for Mira and River'
DRAFT = 'Unfinished private draft'
TOPIC, NOTE = 'Can we move the print deadline to Friday?', 'Yes. I’ll send the final proofs Thursday.'
LATER, REPLY = 'What about next week?', 'Wednesday works.'


def pair(host, guest, base, add_third=False):
    # A second contact requires an independent exchange while the original
    # link remains open. The two guests never approve a pair with each other.
    if add_third:
        first.enter(host, '#title [data-act=info]')
        first.enter(host, '#sheet [data-act=group-new]')
        first.enter(host, '#sheet [data-act=group-invite]')
    else:
        click(host, 'new')
        first.enter(host, '#sheet [data-act=invite]')
    guest.goto(base+'#join='+host.locator('#outgoing').input_value())
    first.enter(guest, '#sheet [data-act=accept-direct]')
    answer = guest.locator('#outgoing').input_value()
    first.enter(host, '#sheet [data-act=receive]')
    host.fill('#input-code', answer)
    first.enter(host, '#paste button')
    first.enter(host, '#sheet [data-act=accept-direct]')
    for page in host, guest:
        expect(page.locator('#matching')).to_be_visible(timeout=12000)
    code = host.locator('#matching').inner_text().split()
    assert len(code) == 5 and code == guest.locator('#matching').inner_text().split()
    for page in host, guest:
        first.enter(page, '#sheet [data-act=approve]')
    if add_third:
        expect(host.locator('#group-form input:checked')).to_have_count(2, timeout=12000)
        expect(host.locator(PENDING)).to_have_count(0)
        host.keyboard.press('Escape')
    for page in host, guest:
        expect(page.locator('#sheet')).to_be_hidden(timeout=12000)
        expect(page.locator('#audience')).to_contain_text('Connected')
        fits(page)
    chat = host.locator(CURRENT).get_attribute('data-key')
    assert chat and chat == guest.locator(CURRENT).get_attribute('data-key')
    return chat


def show_list(page):
    if page.locator('#title [data-act=back]').is_visible():
        first.enter(page, '#title [data-act=back]')


def setup(host, ash, mira, base):
    for page, name in zip((host, ash, mira), ('River', 'Ash', 'Mira')):
        page.goto(base)
        page.wait_for_function('navigator.serviceWorker.controller !== null')
        first.register(page, name)
    private_chat = pair(host, ash, base)
    post(host, PRIVATE)
    expect(ash.locator('#messages')).to_contain_text(PRIVATE)
    ash.fill('#write', DRAFT)
    other_chat = pair(host, mira, base, add_third=True)
    assert other_chat != private_chat
    post(mira, OTHER)
    expect(host.locator('#messages')).to_contain_text(OTHER)
    assert first.counts(host) == [1, 2]
    for page in ash, mira:
        assert first.counts(page) == [1, 1]
        expect(page.locator(first.ROOMS)).to_have_count(2)
        show_list(page)
    print('PASS two independent live contacts and separate histories')
    return private_chat, other_chat


def create(host):
    # The ordinary pair view is the starting point. Backing out of the
    # preview must leave the pair and its private history untouched.
    for confirm in False, True:
        first.enter(host, '#title [data-act=info]')
        first.enter(host, '#sheet [data-act=group-new]')
        host.fill('#group-name', TITLE)
        host.select_option('#group-format', 'board')
        choices = host.locator('#group-form input[name=contact]')
        expect(choices).to_have_count(2)
        expect(host.locator('#group-form input[name=contact]:checked')).to_have_count(1)
        host.locator('#group-form input[name=contact]:not(:checked)').check()
        first.enter(host, '#group-form button[type=submit]')
        expect(host.locator('#sheet')).to_contain_text(TITLE)
        for name in ('Ash', 'Mira'):
            expect(host.locator('#sheet')).to_contain_text(name)
        fits(host)
        if not confirm:
            host.keyboard.press('Escape')
            expect(host.locator('#sheet')).to_be_hidden()
            expect(host.locator(PENDING)).to_have_count(0)
            expect(host.locator('#messages')).to_contain_text(OTHER)
    first.enter(host, '#sheet [data-act=group-create]')
    expect(host.locator(PENDING)).to_have_count(1)
    group_id = host.locator(PENDING).get_attribute('data-key')
    assert group_id
    host.click('#dismiss')
    return group_id


def join(host, ash, mira, group_id):
    active = first.ROOMS+'[data-key="'+group_id+'"]'
    for page, stranger in ((ash, 'Mira'), (mira, 'Ash')):
        expect(page.locator(PENDING)).to_have_attribute('data-key', group_id, timeout=12000)
        first.enter(page, PENDING)
        expect(page.locator(INTRO)).to_be_visible()
        expect(page.locator('#sheet')).to_contain_text(TITLE)
        expect(page.locator('#sheet')).to_contain_text('River')
        expect(page.locator('#sheet')).not_to_contain_text(stranger)
        expect(page.locator(JOIN)).to_have_count(0)
        expect(page.locator(active)).to_have_count(0)
        fits(page)
    first.enter(ash, INTRO)
    expect(ash.locator(INTRO)).to_have_count(0)
    expect(ash.locator('#sheet')).not_to_contain_text('Mira')
    expect(mira.locator('#sheet')).not_to_contain_text('Ash')
    first.enter(mira, INTRO)
    for page in ash, mira:
        expect(page.locator(JOIN)).to_be_visible(timeout=12000)
        for name in ('River', 'Ash', 'Mira'):
            expect(page.locator('#sheet')).to_contain_text(name)
        assert first.counts(page) == [1, 1]
        fits(page)
    first.enter(ash, JOIN)
    expect(ash.locator(JOIN)).to_have_count(0)
    for page in host, ash, mira:
        expect(page.locator(active)).to_have_count(0)
    first.enter(mira, JOIN)
    for page in host, ash, mira:
        expect(page.locator(active)).to_have_count(1, timeout=12000)
        expect(page.locator(PENDING)).to_have_count(0)
        if page.locator('#sheet').is_visible():
            page.click('#dismiss')
        first.open_room(page, group_id)
        expect(page.locator('#conversation-name')).to_contain_text(TITLE)
        expect(page.locator('#audience')).to_have_text('All 3 group members can read this')
        expect(page.locator('#write')).to_have_value('')
        expect(page.locator('#messages .topic')).to_have_count(0)
        fits(page)
    print('PASS consent before introductions, full roster before joining and no active board until everyone approves')


def reply(page, topic, content):
    target = page.locator('.topic').filter(has_text=topic)
    target.locator('[data-act=reply]').click()
    post(page, content)
    expect(target.locator('.response .body')).to_have_text(content)


def assert_reply(page, topic, content):
    target = page.locator('.topic').filter(has_text=topic)
    expect(target).to_have_count(1, timeout=12000)
    expect(target.locator('.response .body')).to_have_text(content, timeout=12000)


def isolated(page):
    for content in (PRIVATE, OTHER, DRAFT):
        expect(page.locator('#messages')).not_to_contain_text(content)
    fits(page)


def package(page, recipient):
    first.enter(page, '#title [data-act=info]')
    choice = page.locator('#sheet [data-act=group-pack]').filter(has_text=recipient)
    expect(choice).to_have_count(1)
    choice.click()
    text = page.locator('#outgoing').input_value()
    assert text.startswith('CRG2.')
    assert all(content not in text for content in (TOPIC, NOTE, LATER, REPLY, PRIVATE, OTHER, DRAFT))
    fits(page)
    page.click('#dismiss')
    return text


def review(page, code):
    show_list(page)
    click(page, 'new')
    first.enter(page, '#sheet [data-act=receive]')
    page.fill('#input-code', code)
    first.enter(page, '#paste button')
    fits(page)


def accept(page, code):
    review(page, code)
    expect(page.locator('#sheet')).to_contain_text(TITLE)
    first.enter(page, IMPORT)
    expect(page.locator('#sheet')).to_be_hidden()
    expect(page.locator('#conversation-name')).to_contain_text(TITLE)


def check(host, ash, mira, base):
    private_chat, other_chat = setup(host, ash, mira, base)
    group_id = create(host)
    assert group_id not in (private_chat, other_chat)
    join(host, ash, mira, group_id)
    post(ash, TOPIC)
    expect(mira.locator('.topic h3')).to_have_text(TOPIC, timeout=12000)
    reply(mira, TOPIC, NOTE)
    for page in host, ash, mira:
        assert_reply(page, TOPIC, NOTE)
        isolated(page)
    if os.getenv('FORUM_GROUP_SCREENSHOT') == '1':
        before = host.viewport_size
        host.set_viewport_size({'width': 390, 'height': 812})
        host.locator('#conversation-name').click()
        expect(host.locator('#sheet')).to_be_hidden()
        expect(host.locator('#toast')).to_be_hidden()
        fits(host)
        visible = host.locator('body').inner_text()
        assert all(value not in visible for value in (PRIVATE, OTHER, DRAFT))
        assert not re.search(r'CR[PGC]?2\.|https?://|#join=|[\w-]{43}', visible)
        path = Path(__file__).resolve().parents[1]/'docs'/'images'/'group-board.png'
        host.screenshot(path=str(path), animations='disabled', caret='hide')
        host.set_viewport_size(before)
    # Switching into a group did not post a draft or combine the histories.
    for page, chat, content in ((ash, private_chat, PRIVATE), (mira, other_chat, OTHER)):
        first.open_room(page, chat)
        expect(page.locator('#messages .bubble')).to_have_text(content)
        expect(page.locator('#write')).to_have_value(DRAFT if page == ash else '')
        first.open_room(page, group_id)
        expect(page.locator('#write')).to_have_value('')
    print('PASS signed topic and reply crossed two live links, private drafts and chats stayed separate')

    host.context.close()
    for page in ash, mira:
        page.context.set_offline(True)
        page.reload()
        first.open_room(page, group_id)
        assert_reply(page, TOPIC, NOTE)
    post(ash, LATER)
    outgoing = package(ash, 'Mira')
    review(ash, outgoing)
    expect(ash.locator('#problem')).to_be_visible()
    expect(ash.locator(IMPORT)).to_have_count(0)
    ash.click('#dismiss')
    review(mira, outgoing)
    expect(mira.locator(IMPORT)).to_be_visible()
    mira.keyboard.press('Escape')
    expect(mira.locator('#sheet')).to_be_hidden()
    first.open_room(mira, group_id)
    expect(mira.locator('.topic h3')).to_have_count(1)
    for _ in range(2):
        accept(mira, outgoing)
        expect(mira.locator('.topic h3')).to_have_count(2)
    reply(mira, LATER, REPLY)
    incoming = package(mira, 'Ash')
    for _ in range(2):
        accept(ash, incoming)
        assert_reply(ash, LATER, REPLY)
    for page, forbidden in ((ash, OTHER), (mira, PRIVATE)):
        page.reload()
        first.open_room(page, group_id)
        expect(page.locator('.topic h3')).to_have_count(2)
        assert_reply(page, TOPIC, NOTE)
        assert_reply(page, LATER, REPLY)
        isolated(page)
        assert first.counts(page) == [1, 1]
        expect(page.locator(first.ROOMS)).to_have_count(3)
        show_list(page)
        page.fill('#search', NOTE)
        result = page.locator('#list .search-result')
        expect(result).to_have_count(1)
        expect(result).to_contain_text(TITLE)
        expect(result).to_contain_text('Mira')
        page.fill('#search', forbidden)
        expect(result).to_have_count(0)
        page.fill('#search', '')
        fits(page)
    print('PASS founder closed, wrong recipient rejected, canceled review, offline handoff in both directions, replay and restart')

    # Leaving is a local choice. Neither a private contact nor the other
    # person's copy disappears. The old group file cannot bring it back.
    first.open_room(ash, group_id)
    ash.fill('#write', 'Unfinished group note')
    first.enter(ash, '#title [data-act=info]')
    first.enter(ash, '#sheet [data-act=group-leave]')
    fits(ash)
    first.enter(ash, '#sheet [data-act=group-review]')
    expect(ash.locator('#sheet [data-act=group-leave-confirm]')).to_have_count(0)
    first.enter(ash, '#sheet [data-act=group-leave]')
    first.enter(ash, '#sheet [data-act=group-leave-confirm]')
    expect(ash.locator('#sheet')).to_be_hidden()
    expect(ash.locator(first.ROOMS)).to_have_count(2)
    first.open_room(ash, private_chat)
    expect(ash.locator('#messages .bubble')).to_have_text(PRIVATE)
    expect(ash.locator('#write')).to_have_value('')
    ash.reload()
    expect(ash.locator(first.ROOMS)).to_have_count(2)
    expect(ash.locator(PENDING)).to_have_count(0)
    show_list(ash)
    ash.fill('#search', NOTE)
    expect(ash.locator('#list .search-result')).to_have_count(0)
    ash.fill('#search', '')
    review(ash, incoming)
    expect(ash.locator('#problem')).to_be_visible()
    expect(ash.locator(IMPORT)).to_have_count(0)
    ash.click('#dismiss')
    assert first.counts(ash) == [1, 1]
    expect(ash.locator(first.ROOMS)).to_have_count(2)
    first.open_room(mira, group_id)
    assert_reply(mira, LATER, REPLY)
    print('PASS room-scoped authors in search, canceled then confirmed local exit, no draft leak or silent rejoin')


def run(exercise=check):
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(WEB))) as web, sync_playwright() as pw:
        Thread(target=web.serve_forever, daemon=True).start()
        native = bool(os.getenv('NATIVE_LAN'))
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=[] if native else launch_options)
        pages, errors = [], []
        try:
            for width in (1180, 320, 900):
                ctx = browser.new_context(viewport={'width': width, 'height': 820}, is_mobile=width == 320,
                                          has_touch=width == 320, reduced_motion='reduce')
                if not native:
                    ctx.add_init_script(loopback_fixture)
                page = ctx.new_page()
                page.set_default_timeout(12000)
                page.on('pageerror', lambda e: errors.append(type(e).__name__))
                pages.append(page)
            exercise(*pages, f'http://127.0.0.1:{web.server_port}/')
            assert not errors, errors
        finally:
            browser.close()
            web.shutdown()


def after_organizer_leaves(host, ash, mira, base):
    earlier, other = setup(host, ash, mira, base)
    group = create(host)
    join(host, ash, mira, group)
    post(host, 'Photo credits')
    for page in ash, mira:
        expect(page.locator('.topic h3')).to_have_text('Photo credits', timeout=12000)
    host.context.close()
    post(ash, 'Print deadline')
    reply(mira, 'Photo credits', 'Checked.')
    show_list(ash)
    new = pair(ash, mira, base)
    assert len({earlier, other, group, new}) == 4
    for page in ash, mira:
        expect(page.locator('#messages .bubble')).to_have_count(0)
        first.open_room(page, group)
        expect(page.locator('.topic h3')).to_have_count(2, timeout=12000)
        assert_reply(page, 'Photo credits', 'Checked.')
        isolated(page)
    reply(mira, 'Print deadline', 'Friday.')
    for page in ash, mira:
        assert_reply(page, 'Print deadline', 'Friday.')
        page.reload()
        first.open_room(page, group)
        assert_reply(page, 'Print deadline', 'Friday.')
    print('PASS separate consent to a new live link after organizer closed, independent edits merged, live reply and reopen')


if __name__ == '__main__':
    run()
    run(after_organizer_leaves)
