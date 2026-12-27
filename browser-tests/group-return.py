"""Return to one of two groups with the same people and title.

Run after npm run build:web. Exercise WebRTC, keyboard controls, QR images
and text codes using only fictional profiles on a local test server.
"""
from playwright.sync_api import expect

from groups import (CURRENT, PRIVATE, TOPIC, assert_reply, create, first, fits,
                    isolated, join, post, reply, run, setup, show_list)
from resume import COPIED, ROUTES, SAVED
from together import QR, SCAN, paste, scan


CONNECT = '#ribbon [data-act=group-connect]'
CHOOSE = '#sheet [data-act=group-together]'
STOP = '#sheet [data-act=group-disconnect]'
PERSONAL = 'Please keep this between us.'
DRAFT = 'My unfinished group reply'
LATER = 'Where are we meeting next week?'
PLACE = 'At the library.'
NOTE = 'I can review the proof.'
EXTRA = 'The second draft is ready.'
OTHER = 'Only for the second board'
DELAYED = 'I will bring the index.'


def sharing(room):
    return f'#list [data-act=check-sharing][data-key="{room}"]'


def opening(left, right):
    # Both sides choose the other by name inside the *current* room.
    for page, name in (left, right):
        first.enter(page, CONNECT)
        first.enter(page, CHOOSE+f':has-text("{name}")')
        expect(page.locator(SCAN)).to_be_visible()
        expect(page.locator('#sheet')).to_contain_text(page.locator('#conversation-name').inner_text())
        fits(page)
    a, b = left[0], right[0]
    assert a.locator(QR).is_visible() != b.locator(QR).is_visible()
    return (a, b) if a.locator(QR).is_visible() else (b, a)


def confirm(left, right, room, check, images=False):
    sender, reader = opening(left, right)
    for src, dest in ((sender, reader), (reader, sender)):
        if images:
            scan(src, dest)
        else:
            paste(dest, src.locator('#outgoing').input_value())
    for page in sender, reader:
        expect(page.locator('#matching')).to_be_visible(timeout=12000)
        expect(page.locator('#sheet')).to_contain_text(page.locator('#conversation-name').inner_text())
        fits(page)
    code = sender.locator('#matching').inner_text().split()
    assert len(code) == 5 and code == reader.locator('#matching').inner_text().split()
    check()
    first.enter(sender, '#sheet [data-act=approve]')
    expect(reader.locator('#matching')).to_be_visible()
    check()
    first.enter(reader, '#sheet [data-act=approve]')
    for page in sender, reader:
        expect(page.locator('#sheet')).to_be_hidden(timeout=12000)
        expect(page.locator(CURRENT)).to_have_attribute('data-key', room)
        expect(page.locator('#write')).to_be_visible()
        fits(page)


def recover(ash, mira, group):
    # On the guests' only live route, the latest connection belongs to
    # this board. The rejected cross-board attempt may also have made one.
    counts = {}
    for page in ash, mira:
        counts[page] = page.evaluate('room=>{outage.scope=room;return outage.count()}', group)
        page.evaluate("outage.route('iceConnectionState','disconnected')")
        expect(page.locator(CONNECT)).to_contain_text('Reconnecting…')
    reply(mira, 'See you there.', DELAYED)
    report = mira.locator('.response').filter(has_text=DELAYED).locator('.copy-state')
    expect(report).to_have_text(SAVED)
    expect(ash.locator('#messages')).not_to_contain_text(DELAYED)
    expect(ash.locator('#write')).to_have_value(DRAFT)
    for page in ash, mira:
        page.evaluate("outage.route('iceConnectionState','connected')")
    assert_reply(ash, 'See you there.', DELAYED)
    expect(report).to_have_text(COPIED, timeout=12000)
    expect(ash.locator('#write')).to_have_value(DRAFT)
    expect(ash.locator('#replying')).to_contain_text(TOPIC)
    for page in ash, mira:
        expect(page.locator(CONNECT)).to_contain_text('1 connected')
        expect(page.locator(CURRENT)).to_have_attribute('data-key', group)
        expect(page.locator('#sheet')).to_be_hidden()
        expect(page.locator('#messages')).not_to_contain_text(DRAFT)
        assert page.evaluate('outage.count()') == counts[page]
        assert page.evaluate('outage.requests>0 && !outage.outOfScope')
        isolated(page)
    print('PASS a group-only outage recovered one saved post, reported its copy and kept the reply draft private')


def check(host, ash, mira, base):
    private, other_chat = setup(host, ash, mira, base)
    group = create(host)
    join(host, ash, mira, group)
    post(host, TOPIC)
    for page in ash, mira:
        expect(page.locator('.topic h3')).to_have_text(TOPIC, timeout=12000)
        show_list(page)
    first.open_room(host, other_chat)
    second = create(host)
    assert second != group
    join(host, ash, mira, second)

    # Drop the original live links. The cached app remembers the chosen
    # board even on a narrow device that initially shows the room list.
    for page in host, ash, mira:
        page.context.set_offline(True)
        page.reload()
        expect(page.locator(CURRENT)).to_have_attribute('data-key', second)
        first.open_room(page, second)
    post(ash, EXTRA)
    post(mira, OTHER)
    first.open_room(host, private)
    post(host, PERSONAL)
    for page in host, ash, mira:
        first.open_room(page, group)
        expect(page.locator('.topic h3')).to_have_text(TOPIC)
    post(ash, LATER)
    reply(mira, TOPIC, NOTE)
    for page in host, ash, mira:
        page.context.set_offline(False)
    for page in ash, mira:
        page.evaluate(ROUTES)

    # Both boards have the same title. Checking one must not connect
    # the guests or include the other board, a private message or a draft.
    ash.fill('#write', DRAFT)
    label = ash.locator('#conversation-name').inner_text()
    show_list(ash)
    expect(ash.locator(sharing(second))).to_be_visible()
    first.enter(ash, sharing(group))
    expect(ash.locator('#sharing-room')).to_contain_text(label)
    expect(ash.locator('#sharing-help')).to_contain_text('The third person may still need it')
    expect(ash.locator('#sharing-posts bdi')).to_have_text([LATER])
    for text in (EXTRA, PRIVATE, DRAFT):
        expect(ash.locator('#sharing')).not_to_contain_text(text)
    first.enter(ash, '#sharing [data-act=locate-copy]')
    expect(ash.locator(CURRENT)).to_have_attribute('data-key', group)
    expect(ash.locator('#write')).to_have_value(DRAFT)
    ash.fill('#write', '')
    assert ash.evaluate('outage.count()') == 0

    def separate():
        expect(host.locator('#messages')).not_to_contain_text(LATER)
        expect(ash.locator('.topic h3')).to_have_count(2)
        expect(ash.locator(sharing(group))).to_have_count(1)
        assert first.counts(host) == [1, 2] and first.counts(ash) == [1, 1]

    confirm((host, 'Ash'), (ash, 'River'), group, separate)
    expect(host.locator('#messages')).to_contain_text(LATER, timeout=12000)
    expect(ash.locator(sharing(group))).to_have_count(0, timeout=12000)
    expect(ash.locator(sharing(second))).to_have_count(1)
    expect(host.locator(sharing(private))).to_have_count(1)
    expect(mira.locator('#messages')).not_to_contain_text(LATER)
    assert mira.evaluate('outage.count()') == 0
    print('PASS one group copy cleared its marker while the third member still lacked the post')
    first.open_room(host, second)
    expect(host.locator('.topic')).to_have_count(0)
    first.open_room(ash, private)
    expect(ash.locator('#messages .bubble')).to_have_text(PRIVATE)
    expect(ash.locator('#messages')).not_to_contain_text(PERSONAL)
    first.open_room(ash, group)
    # A fresh reply is also a barrier after the earlier inventories.
    reply(ash, LATER, PLACE)
    first.open_room(host, group)
    assert_reply(host, LATER, PLACE)
    first.open_room(host, second)
    expect(host.locator('.topic')).to_have_count(0)
    first.open_room(host, group)
    first.enter(host, CONNECT)
    expect(host.locator(STOP)).to_contain_text('Ash')
    first.enter(ash, '#title [data-act=info]')
    first.enter(ash, STOP)
    expect(ash.locator(STOP)).to_have_count(0)
    expect(host.locator(CHOOSE).filter(has_text='Ash')).to_be_visible(timeout=12000)
    host.context.close()
    if ash.locator('#sheet').is_visible():
        ash.keyboard.press('Escape')
    first.open_room(ash, private)
    expect(ash.locator('#messages .bubble')).to_have_text(PRIVATE)
    print('PASS a group-only meeting between saved contacts left the pair chat and other board offline')

    # Both guests are already members of both boards. Same names and keys
    # alone must not admit the code from the other board.
    for page in ash, mira:
        page.evaluate('outage.requests=0')
    first.open_room(ash, second)
    guests = ((ash, 'Mira'), (mira, 'Ash'))
    sender, reader = opening(*guests)
    paste(reader, sender.locator('#outgoing').input_value())
    expect(reader.locator('#problem')).to_be_visible()
    expect(reader.locator(QR)).to_have_count(0)
    for page in ash, mira:
        page.keyboard.press('Escape')
        expect(page.locator('#sheet')).to_be_hidden()
    print('PASS same-title cross-group code refused, cancellation left both profiles usable')

    first.open_room(ash, group)
    ash.locator('.topic').filter(has_text=TOPIC).locator('[data-act=reply]').press('Enter')
    ash.fill('#write', DRAFT)

    def guests_separate():
        expect(ash.locator('#messages')).not_to_contain_text(NOTE)
        expect(mira.locator('#messages')).not_to_contain_text(LATER)
        for page in ash, mira:
            assert first.counts(page) == [1, 1]
            expect(page.locator(first.ROOMS)).to_have_count(4)

    confirm(*guests, group, guests_separate, images=True)
    for page in ash, mira:
        assert_reply(page, TOPIC, NOTE)
        assert_reply(page, LATER, PLACE)
        expect(page.locator('.topic')).to_have_count(2)
        expect(page.locator('#messages')).not_to_contain_text(DRAFT)
        isolated(page)
    expect(ash.locator('#write')).to_have_value(DRAFT)
    expect(ash.locator('#replying')).to_contain_text(TOPIC)
    post(mira, 'See you there.')
    expect(ash.locator('.topic h3')).to_have_count(3, timeout=12000)
    expect(ash.locator('#write')).to_have_value(DRAFT)
    recover(ash, mira, group)
    for page, only in ((ash, EXTRA), (mira, OTHER)):
        first.open_room(page, second)
        expect(page.locator('.topic h3')).to_have_text(only)
        first.open_room(page, group)
        page.reload()
        expect(page.locator(CURRENT)).to_have_attribute('data-key', group)
        first.open_room(page, group)
        assert first.counts(page) == [1, 1]
        expect(page.locator(first.ROOMS)).to_have_count(4)
        expect(page.locator('.topic h3')).to_have_count(3)
        assert_reply(page, 'See you there.', DELAYED)
        if page is mira:
            expect(page.locator('.response').filter(has_text=DELAYED).locator('.copy-state')).to_have_text(COPIED)
        assert_reply(page, TOPIC, NOTE)
        assert_reply(page, LATER, PLACE)
        isolated(page)
    print('PASS guests synced one board via QR without the organizer, kept a draft and gained no private contacts')


if __name__ == '__main__':
    run(check)
