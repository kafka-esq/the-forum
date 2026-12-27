"""Two private relay sites, two browsers and a volunteer with no saved contacts.

Run npm run build:web then python3 -Bu browser-tests/guest.py. No external
sites, WebRTC, shared browser state or preapproved connection.
"""
from contextlib import contextmanager
from importlib import import_module
import os
from pathlib import Path
from queue import Empty, Queue
import re
import sys
from subprocess import DEVNULL, PIPE, Popen
from tempfile import TemporaryDirectory
from threading import Thread
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

import groups
from client import fits, post
from meet import approve, cold, first, observe, ROOT, saved_events, service
import relay

ui = import_module('peer-help')
SHEET = ui.SHEET
USE = SHEET % 'guest-use'
TOPIC, REPLY = 'Plans for next month', 'Can we meet at the library again?'


def open_guest(page, ticket, card, from_file=False):
    ui.plus(page)
    first.enter(page, SHEET % 'receive')
    if from_file:
        page.set_input_files('#pick-code', {'name':'invitation.txt', 'mimeType':'text/plain',
                                             'buffer':(ticket+'\n').encode()})
    else:
        page.fill('#input-code', ticket)
        first.enter(page, '#paste button')
    expect(page.locator('#sheet-title')).to_have_text('Who do you want to reach?')
    expect(page.locator('.guest-chat')).to_have_count(1)
    expect(page.locator('.guest-chat .sub')).to_have_text(card[1])
    expect(page.locator('#guest-ticket, #guest-reply')).to_have_count(0)
    fits(page)
    first.enter(page, '.guest-chat')
    expect(page.locator('#guest-ticket')).to_be_visible()
    assert page.input_value('#guest-ticket') == ticket
    expect(page.locator('#guest-reply')).to_have_count(0)


@contextmanager
def volunteer(sites):
    # Comparisons can arrive in either order. Never log a private reply.
    lines = Queue()
    with Popen(['node', 'research/guest-host.mjs', *(s.rstrip('/') for s in sites)],
               cwd=ROOT, stdin=PIPE, stdout=PIPE, stderr=DEVNULL, text=True) as proc:
        def read():
            try:
                for line in proc.stdout:
                    match = re.fullmatch(r'((?:Invite|Compare) [12]|Carrying) (.+)', line.strip())
                    if match:
                        lines.put(match.groups())
            finally:
                lines.put(None)

        reader = Thread(target=read, daemon=True)
        reader.start()

        def receive(*labels):
            result = {}
            for _ in labels:
                try:
                    row = lines.get(timeout=20)
                except Empty:
                    raise TimeoutError('Volunteer did not respond in time.') from None
                assert row is not None, 'Volunteer exited early.'
                key, value = row
                assert key in labels and key not in result, 'Unexpected volunteer step.'
                result[key] = value
            return [result[k] for k in labels]

        def send(command):
            assert '\n' not in command and '\r' not in command
            print(command, file=proc.stdin, flush=True)

        try:
            yield send, receive
            assert proc.wait(timeout=10) == 0, 'Volunteer did not stop cleanly.'
        finally:
            if proc.poll() is None:
                proc.kill()
            reader.join(timeout=3)


def cards_after_invitation(users, tickets, seen):
    def review(page, ticket, *, new=False):
        if new:
            first.enter(page, '#client [data-act=paste-invite]')
        else:
            ui.plus(page)
            first.enter(page, SHEET % 'receive')
        page.fill('#input-code', ticket)
        first.enter(page, '#paste button')
        title = 'Start with your name' if new else 'Exchange cards with your friend'
        expect(page.locator('#sheet-title')).to_have_text(title)
        expect(page.locator('#sheet-title')).to_be_focused()
        expect(page.locator('#guest-step')).to_contain_text('helper doesn’t need either card')
        expect(page.locator('#input-code, #guest-ticket, #guest-reply, .guest-chat')).to_have_count(0)
        assert ticket not in page.locator('#sheet-body').inner_text()
        fits(page)

    cards = []
    for page, ticket, name in zip(users, tickets, ('Ash', 'Mira')):
        page.fill('#nickname', name)
        review(page, ticket, new=True)
        assert first.counts(page) == [0, 0]
        first.enter(page, SHEET % 'guest-name')
        expect(page.locator('#nickname')).to_be_focused()
        expect(page.locator('#nickname')).to_have_value(name)
        expect(page.locator('#register button')).to_contain_text('Continue to cards')
        first.register(page, name)
        expect(page.locator('#sheet-title')).to_have_text('Exchange cards with your friend')
        expect(page.locator('#sheet-title')).to_be_focused()
        expect(page.locator('#guest-ticket, #guest-reply, #input-code')).to_have_count(0)
        assert ticket not in page.locator('#sheet').inner_text()
        if page == users[1]:
            # A fresh ordinary card screen must forget this choice.
            first.enter(page, SHEET % 'close')
            ui.card(page)
            assert page.locator('#sheet').get_attribute('data-guest-cards') is None
            review(page, ticket)
        assert first.counts(page) == [1, 0]
        first.enter(page, SHEET % 'card')
        expect(page.locator('#sheet-title')).to_have_text('My contact card')
        code = page.input_value('#outgoing')
        assert code.startswith('CRC2.')
        cards.append((code, page.inner_text('#sheet .pair-code')))
        expect(page.locator(SHEET % 'card-link')).to_have_count(0)
        fits(page)
    rooms = []
    for page, ticket, (code, check) in zip(users, tickets, reversed(cards)):
        first.enter(page, SHEET % 'receive')
        expect(page.locator('#input-code')).to_have_value('')
        page.fill('#input-code', code)
        first.enter(page, '#paste button')
        expect(page.locator(SHEET % 'add-card')).to_be_visible()
        assert page.inner_text('#sheet .pair-code') == check
        assert first.counts(page) == [1, 0]
        first.enter(page, SHEET % 'add-card')
        expect(page.locator('#sheet-title')).to_have_text('Contact saved')
        expect(page.locator('#sheet')).not_to_contain_text('Wi-Fi')
        fits(page)
        expect(page.locator(SHEET % 'first-live')).to_have_count(0)
        expect(page.locator(SHEET % 'receive')).to_have_text('Open helper invitation')
        if page == users[1]:
            first.enter(page, SHEET % 'card')
            expect(page.locator('#sheet-title')).to_have_text('My contact card')
            expect(page.locator(SHEET % 'first-live')).to_have_count(0)
            expect(page.locator(SHEET % 'receive')).to_have_text('Open helper invitation')
        first.enter(page, SHEET % 'receive')
        expect(page.locator('#input-code')).to_have_value('')
        page.fill('#input-code', ticket)
        first.enter(page, '#paste button')
        expect(page.locator('.guest-chat')).to_have_count(1)
        expect(page.locator('#guest-reply')).to_have_count(0)
        first.enter(page, SHEET % 'close')
        expect(page.locator(ui.OFF)).to_be_visible()
        assert first.counts(page) == [1, 1]
        rooms.append(page.locator(groups.CURRENT).get_attribute('data-key'))
    assert rooms[0] and rooms[0] == rooms[1]
    # The only saved friend might be someone else. Never preselect them.
    page = users[0]
    ui.plus(page)
    first.enter(page, SHEET % 'receive')
    page.fill('#input-code', tickets[0])
    first.enter(page, '#paste button')
    expect(page.locator('.guest-chat')).to_have_count(1)
    first.enter(page, SHEET % 'guest-cards')
    expect(page.locator('#sheet-title')).to_have_text('Exchange cards with your friend')
    first.enter(page, SHEET % 'close')
    expect(page.locator('#guest-step')).to_have_count(0)
    # On a narrow screen the plus menu was opened from the list.
    # Return to the saved chat explicitly before trying to post.
    first.open_room(page, rooms[0])
    assert all(first.counts(p) == [1, 1] for p in users)
    assert not any(seen), 'Opening a ticket or exchanging contact cards contacted a relay.'
    print('PASS invitation before profile, two local cards, missing friend, no relay or saved helper')
    return cards, rooms[0]


def check(users, sites):
    ash, mira = users
    seen = []
    for page, site in zip(users, sites):
        page.add_init_script("""{
            window.rtcAttempts = 0;
            window.RTCPeerConnection = window.webkitRTCPeerConnection = class {
                constructor() { window.rtcAttempts++; throw Error('WebRTC disabled'); }
            };
        }""")
        seen.append(observe(page, site))
        page.goto(site)
        page.wait_for_function('navigator.serviceWorker.controller !== null')
    with volunteer(sites) as (send, receive):
        tickets = receive('Invite 1', 'Invite 2')
        cards, room = cards_after_invitation(users, tickets, seen)
        exchange(users, sites, seen, cards, room, tickets, send, receive)


def exchange(users, sites, seen, cards, room, tickets, send, receive):
    ash, mira = users
    ids = cold.public_ids(ash)
    assert len(ids) == 2 and cold.public_ids(mira) == ids[::-1]

    def saved_friends(count):
        for page, expected in zip(users, (ids, ids[::-1])):
            assert cold.public_ids(page) == expected, 'Unexpected saved contact.'
            expect(page.locator(first.ROOMS)).to_have_count(2)
            assert saved_events(page, room) == [count, 0], 'Unexpected journal entry.'

    def separate():
        saved_friends(1)
        for i, page in enumerate(users):
            expect(page.locator('#messages .bubble')).to_have_text([ui.OFFLINE[i]])
            expect(page.locator('#write')).to_have_value(ui.DRAFTS[i])

    def blocked():
        separate()
        for page in users:
            expect(page.locator('#guest-number')).to_be_hidden()
            expect(page.locator('#matching')).to_be_hidden()
            expect(page.locator(USE)).to_be_hidden()

    for i, page in enumerate(users):
        post(page, ui.OFFLINE[i])
        page.fill('#write', ui.DRAFTS[i])
    # Cancelling a separate offer cannot affect the original tickets.
    with volunteer(sites) as (cancel, invites):
        ticket, _ = invites('Invite 1', 'Invite 2')
        assert ticket not in tickets
        ui.plus(ash)
        first.enter(ash, SHEET % 'receive')
        for code, hint in ((ticket+'!', 'full guest invitation'), ('FGR1.', 'reply for the helper')):
            ash.fill('#input-code', code)
            first.enter(ash, '#paste button')
            expect(ash.locator('#problem')).to_contain_text(hint)
            assert code not in ash.inner_text('#problem')
            expect(ash.locator('.guest-chat')).to_have_count(0)
        ash.keyboard.press('Escape')
        expect(ash.locator('#input-code')).to_have_value('')
        open_guest(ash, ticket, cards[1], from_file=True)
        first.enter(ash, SHEET % 'guest-prepare')
        expect(ash.locator('#guest-reply')).to_be_visible()
        first.enter(ash, SHEET % 'close')
        expect(ash.locator('#guest-step, #guest-reply')).to_have_count(0)
        blocked()
        assert not any(seen)
        print('PASS generic invitation picker stays local, rejects bad tickets and clears cancelled replies')
        first.enter(ash, '#ribbon [data-act=more-ways]')
        first.enter(ash, SHEET % 'guest-open')
        ash.fill('#guest-ticket', ticket[:-2]+'!!')
        first.enter(ash, SHEET % 'guest-prepare')
        expect(ash.locator('#problem')).to_contain_text('full guest invitation')
        ash.fill('#guest-ticket', ticket)
        first.enter(ash, SHEET % 'guest-prepare')
        expect(ash.locator('#guest-reply')).to_be_visible()
        ash.context.set_offline(True)
        try:
            expect(ash.locator('#sheet-title')).to_have_text('Guest connection ended')
            expect(ash.locator(SHEET % 'guest-start')).to_be_hidden()
        finally:
            ash.context.set_offline(False)
        first.enter(ash, SHEET % 'close')
        blocked()
        assert not any(seen)
        cancel('stop')
    print('PASS a damaged ticket and going offline leave no stale Connect action')
    assert tickets[0] != tickets[1]
    replies = []
    for page, ticket in zip(users, tickets):
        if page == mira:
            open_guest(page, ticket, cards[0])
        else:
            first.enter(page, '#ribbon [data-act=more-ways]')
            first.enter(page, SHEET % 'guest-open')
            page.fill('#guest-ticket', ticket)
        first.enter(page, SHEET % 'guest-prepare')
        reply = page.locator('#guest-reply')
        expect(reply).to_be_visible()
        assert reply.evaluate('el => el.readOnly')
        expect(page.locator('#guest-step')).to_contain_text('Mira' if page == ash else 'Ash')
        expect(page.locator('#guest-step')).to_contain_text(page.url.rstrip('/'))
        replies.append(reply.input_value())
        fits(page)
    assert all(replies) and replies[0] != replies[1]
    blocked()
    assert not any(seen), 'Preparing a reply must not contact either relay.'
    print('PASS saved only each other, prepared guest replies without contacting a relay')

    for i, page in enumerate(users):
        assert not seen[i], 'Unexpected request before explicit Start.'
        first.enter(page, SHEET % 'guest-start')
        send(f'{i+1} {replies[i]}')
    comparisons = receive('Compare 1', 'Compare 2')
    for page, code in zip(users, comparisons):
        expect(page.locator('#guest-code')).to_be_visible(timeout=15000)
        assert len(code.split()) == 5 and page.locator('#guest-code').inner_text().split() == code.split()
        fits(page)
    blocked()
    send('carry')
    first.enter(ash, SHEET % 'guest-approve')
    blocked()
    first.enter(mira, SHEET % 'guest-approve')
    number, = receive('Carrying')
    assert re.fullmatch(r'[0-9]{6}', number)
    for page in users:
        expect(page.locator('#guest-number')).to_be_visible(timeout=15000)
        assert ''.join(page.locator('#guest-number').inner_text().split()) == number
        expect(page.locator(USE)).to_be_enabled()
    separate()
    print('PASS both volunteer comparisons, no usable offer after a single approval')

    first.enter(ash, USE)
    expect(mira.locator(USE)).to_be_visible()
    separate()
    first.enter(mira, USE)
    code = approve(ash, mira, room, None, separate)
    assert all(code != comparison.split() for comparison in comparisons)
    for i, page in enumerate(users):
        expect(page.locator('#messages')).to_contain_text(ui.OFFLINE[1-i], timeout=15000)
        expect(page.locator('#write')).to_have_value(ui.DRAFTS[i])
    saved_friends(2)
    ui.exchange(ash, mira, ui.CARRY)
    saved_friends(4)
    board = ash.locator(first.ROOMS+'[aria-current=false]').get_attribute('data-key')
    for page in users:
        first.open_room(page, board)
    post(mira, TOPIC)
    expect(ash.locator('.topic h3')).to_have_text(TOPIC, timeout=12000)
    groups.reply(ash, TOPIC, REPLY)
    groups.assert_reply(mira, TOPIC, REPLY)
    saved_friends(6)
    for page in users:
        first.open_room(page, room)
    print('PASS separate friend approval before offline catch-up, two-way chat and board replies')

    send('stop')
    for page in users:
        expect(page.locator(ui.OFF)).to_be_visible(timeout=15000)
        expect(page.locator(USE)).to_be_hidden()
        expect(page.locator(ui.ROUTE)).to_be_hidden()
        expect(page.locator('#messages .bubble')).to_have_count(4)
        fits(page)
    saved_friends(6)

    print('PASS original invitations carried the first conversation after a second helper stopped')
    for page, requests, site in zip(users, seen, sites):
        assert page.evaluate('window.rtcAttempts') == 0
        relay.inspect(requests, site, (*ids, room, board, *tickets, *replies, *ui.PRIVATE, TOPIC, REPLY))
    print('PASS volunteer stopped, no saved helper, unexpected addresses or WebRTC attempts')


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Enable Python assertions for this test.')
    with patch.dict(os.environ, FORUM_RELAY='1', NATIVE_LAN='1'), \
            service() as left, service() as right, TemporaryDirectory() as folder, \
            sync_playwright() as pw:
        assert left != right
        if sys.argv[1:] == ['--mixed']:
            with pw.firefox.launch() as firefox, pw.webkit.launch() as webkit:
                errors = []
                pages = [b.new_page(viewport={'width':w, 'height':825}, reduced_motion='reduce')
                         for b, w in ((firefox, 1100), (webkit, 375))]
                for page in pages:
                    page.on('pageerror', lambda e: errors.append(type(e).__name__))
                check(pages, (left, right))
                assert not errors, 'A script failed during the mixed browser session.'
                print('PASS Firefox and WebKit through separate sites')
        else:
            assert not sys.argv[1:]
            with cold.pair(pw, Path(folder), False) as pages:
                pages[0].set_viewport_size({'width':390, 'height':810})
                pages[1].set_viewport_size({'width':320, 'height':568})
                pages[1].add_init_script("""document.addEventListener('DOMContentLoaded', () => {
                    document.documentElement.style.fontSize='200%';
                })""")
                check(pages, (left, right))
