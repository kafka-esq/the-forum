"""Two guests explicitly choose a site connection after WebRTC fails.

Build dist/web first. Only the initial introductions use WebRTC (loopback
fixture by default). No participant data, public hosts or preapproved links.
"""
import os
from unittest.mock import patch

from playwright.sync_api import expect

import groups
import meet
import relay
import together
from client import fits, post
from meet import cold, first

CONNECT = '#ribbon [data-act=group-connect]'
CHOOSE = '#sheet [data-act=group-together]'
STOP = '#sheet [data-act=group-disconnect]'
SECOND = ('A draft for the second board', 'Another draft for the second board')
LIVE = 'Can we bring the meeting forward?'
REPLY = 'How about noon?'
OFFLINE = 'I will share this later.'


def disable_direct(page, base):
    # Let the real hello reach the server. The first sender then finds no
    # WebRTC. Give the waiting recipient its normal 204 timeout immediately.
    page.evaluate("""() => {
      window.rtcAttempts = 0;
      window.RTCPeerConnection = class {
        constructor() { rtcAttempts++; throw Error('No direct route'); }
      };
    }""")
    attempts = 0

    def intercept(route):
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            route.continue_()
        else:
            route.fulfill(status=204)

    page.route(base+'meet', intercept)


def fail_direct(pages, seen, base):
    for page, name, requests in zip(pages, ('Mira', 'Ash'), seen):
        disable_direct(page, base)
        first.enter(page, CONNECT)
        first.enter(page, CHOOSE+f':has-text("{name}")')
        meet.preflight(page, requests)
        expect(page.locator(relay.VIA)).to_be_visible()
        expect(page.locator('#sheet')).to_contain_text(groups.TITLE)

    pages[0].wait_for_function('Date.now() % 300000 < 290000')
    for page in pages:
        first.enter(page, meet.MEET)
    for page in pages:
        expect(page.locator('#meet-problem')).to_be_visible(timeout=12000)
        expect(page.locator(relay.VIA)).to_be_visible()
        expect(page.locator(meet.MANUAL)).to_be_visible()
        expect(page.locator(meet.NO_CODES)).to_have_count(0)
        fits(page)
    assert sum(page.evaluate('rtcAttempts') for page in pages) == 1
    assert sorted(map(len, seen)) == [1, 2]
    for requests in seen:
        assert all(req.url == base+'meet' and req.method == 'POST' for req in requests)
        assert requests[0].response().status == 200
        requests.clear()
    print('PASS direct route unavailable after a real hello, no automatic relay or silent approval')


def trial(host, ash, mira, base):
    earlier, other = groups.setup(host, ash, mira, base)
    room = groups.create(host)
    groups.join(host, ash, mira, room)
    post(host, together.TOPIC)
    pages = ash, mira
    for page in pages:
        expect(page.locator('.topic h3')).to_have_text(together.TOPIC)
        groups.show_list(page)
    first.open_room(host, other)
    second = groups.create(host)
    assert second != room
    groups.join(host, ash, mira, second)
    host.context.close()

    ids = [cold.public_ids(page) for page in pages]
    seen = [meet.observe(page, base) for page in pages]
    for page, draft in zip(pages, SECOND):
        post(page, draft)
        first.open_room(page, room)
    post(ash, together.LATER)
    groups.reply(mira, together.TOPIC, together.NOTE)
    before = [meet.saved_events(page, room) for page in pages]
    assert before == [[1, 2], [1, 2]]

    def separate():
        together.still_separate(ash, mira)
        assert [meet.saved_events(page, room) for page in pages] == before

    fail_direct(pages, seen, base)
    separate()
    ash.wait_for_function('Date.now() % 300000 < 290000')
    with ash.expect_request(base+'relay'):
        first.enter(ash, relay.VIA)
    expect(ash.locator('#relay-wait')).to_be_visible()
    assert not seen[1]
    separate()
    first.enter(mira, relay.VIA)
    for page in pages:
        expect(page.locator('#matching')).to_be_visible(timeout=12000)
        expect(page.locator('#sheet')).to_contain_text('Via this site')
        expect(page.locator('#sheet')).to_contain_text(groups.TITLE)
    meet.approve(ash, mira, room, None, separate)
    for page in pages:
        expect(page.locator('#audience')).to_contain_text('Via this site')
        expect(page.locator('#audience')).to_contain_text('All 3 group members')
        expect(page.locator('.topic h3')).to_have_count(2, timeout=12000)
        groups.assert_reply(page, together.TOPIC, together.NOTE)
        assert meet.saved_events(page, room) == [1, 3]
    print('PASS separate offline edits held through one approval, then delivered only to the selected board')

    post(mira, LIVE)
    expect(ash.locator('#messages')).to_contain_text(LIVE, timeout=12000)
    groups.reply(ash, LIVE, REPLY)
    groups.assert_reply(mira, LIVE, REPLY)
    private = [room, second, earlier, other, groups.PRIVATE, groups.OTHER, groups.TITLE,
               together.TOPIC, together.NOTE, together.LATER, LIVE, REPLY, *SECOND, *ids[0], *ids[1]]
    for page, requests, keys, draft, chat, text in zip(pages, seen, ids, SECOND, (earlier, other),
                                                        (groups.PRIVATE, groups.OTHER)):
        assert cold.public_ids(page) == keys
        assert first.counts(page) == [1, 1]
        assert meet.saved_events(page, room) == [1, 5]
        assert meet.saved_events(page, second) == [1, 1]
        expect(page.locator(first.ROOMS)).to_have_count(4)
        groups.isolated(page)
        first.open_room(page, second)
        expect(page.locator('.topic h3')).to_have_text(draft)
        expect(page.locator('#audience')).not_to_contain_text('Via this site')
        first.open_room(page, chat)
        expect(page.locator('#messages .bubble')).to_have_text(text)
        first.open_room(page, room)
        expect(page.locator('#audience')).to_contain_text('Via this site')
        relay.inspect(requests, base, private)
    assert sum(page.evaluate('rtcAttempts') for page in pages) == 1
    print('PASS live guest replies, second board with identical title and private contacts stayed separate')

    first.enter(ash, CONNECT)
    expect(ash.locator(STOP)).to_contain_text('Via this site')
    first.enter(ash, STOP)
    expect(mira.locator('#audience')).to_have_text('All 3 group members can read this', timeout=3000)
    expect(ash.locator(STOP)).to_have_count(0)
    first.enter(ash, '#dismiss')
    expect(ash.locator('#audience')).not_to_contain_text('Via this site')
    for page, requests in zip(pages, seen):
        assert meet.saved_events(page, room) == [1, 5] and meet.saved_events(page, second) == [1, 1]
        groups.assert_reply(page, LIVE, REPLY)
        relay.inspect(requests, base, private)
    print('PASS one group disconnect freed both guests without removing either board or its replies')
    first.enter(mira, '#title [data-act=info]')
    first.enter(mira, '#sheet [data-act=group-leave]')
    first.enter(mira, '#sheet [data-act=group-leave-confirm]')
    expect(mira.locator(first.ROOMS)).to_have_count(3)
    count = list(map(len, seen))
    post(ash, OFFLINE)
    for page, keys in zip(pages, ids):
        page.reload()
        expect(page.locator('#layout')).to_be_visible()
        assert cold.public_ids(page) == keys
    first.open_room(ash, room)
    expect(ash.locator('#messages')).to_contain_text(OFFLINE)
    expect(ash.locator(CONNECT)).to_be_visible()
    expect(mira.locator(first.ROOMS+f'[data-key="{room}"]')).to_have_count(0)
    first.open_room(mira, second)
    expect(mira.locator('.topic h3')).to_have_text(SECOND[1])
    assert list(map(len, seen)) == count
    print('PASS disconnect and local departure survived reload without new requests')


if __name__ == '__main__':
    with patch.dict(os.environ, FORUM_RELAY='1'), meet.service() as base:
        groups.run(lambda host, ash, mira, _: trial(host, ash, mira, base))
