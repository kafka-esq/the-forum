"""A browser organizer and two Python terminal guests on an opt-in loopback relay.

Use python3 -Bu browser-tests/relay-membership-interop.py [website/web protocol-kit].
Each guest runs the ordinary terminal program. No group fixtures, WebRTC or
membership files are used. All comparison material stays out of diagnostics.
"""
from contextlib import closing, contextmanager
from importlib import import_module
import os
from pathlib import Path
import re
import secrets
import sys
from tempfile import TemporaryDirectory
import traceback
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

from client import fits, post
import groups
import meet
from meet import cold, first
from membership import dismiss, pending
import relay
import together

trial = import_module('relay-interop')
term = import_module('relay-terminal')
import live
import live_relay
import live_store
import travel

OPTION = '#relay-membership'
CHECK = 'A private message after the group opened.'
RESPONSE = 'Still here in the chat.'
FALLBACK = 'Just our conversation for now.'


def setup(web, base, folder):
    web.goto(base)
    web.wait_for_function('navigator.serviceWorker.controller !== null')
    first.register(web, 'River')
    card, comparison = relay.card(web)
    people, chats = [], []
    for name, message in (('Ash', groups.PRIVATE), ('Mira', groups.OTHER)):
        guest = trial.temporary(name)
        contact, profile = live.review_card(guest, card)
        assert live.comparison(contact.other) == comparison
        guest.attach(contact, profile)
        path, key = folder / name, secrets.token_bytes(32)
        live_store.install(path, guest.data, key)
        people.append((trial.root, path, key.hex(), name, 'River'))
        chats.append(contact.rooms['chat'])
        groups.review(web, live.signed_code(b'CRC2.', guest.owner, guest.signer).decode())
        assert web.locator('#sheet .pair-code').inner_text() == live.comparison(guest.owner[1])
        first.enter(web, '#sheet [data-act=add-card]')
        expect(web.locator('#sheet-title')).to_have_text('Contact saved')
        first.enter(web, '#sheet [data-act=close]')
        first.open_room(web, chats[-1])
        post(web, message)
    room = groups.create(web)
    return people, chats, room


@contextmanager
def reopen(person):
    _, path, key, *_ = person
    with patch.object(travel, 'recovery_key', return_value=bytes.fromhex(key)), live_store.unlocked(path) as store:
        yield store


def connect(web, base, screen, person, chat, *, opt_in=True, previous=None):
    until, send = screen
    archive = person[1] / 'profile.crb'
    before = archive.read_bytes()
    send('5')
    until('Private site origin > ')
    send(base[:-1])
    warning = until(term.CONFIRM)
    assert 'both network addresses' in warning and 'No group posts' in warning
    assert 'for this connection only' in warning
    first.open_room(web, chat)
    first.enter(web, together.START)
    expect(web.locator(OPTION)).to_have_count(0)
    web.wait_for_function('Date.now() % 300000 < 292000')
    with web.expect_request(base + 'relay'):
        first.enter(web, relay.VIA)
    send('connect')
    expect(web.locator('#matching')).to_be_visible(timeout=16000)
    code = ' '.join(web.locator('#matching').inner_text().split())
    prompt = until(term.APPROVE)
    assert 'No group posts' in prompt
    challenge, = re.findall(r'[A-F0-9]{4}(?: [A-F0-9]{4}){4}', prompt)
    assert previous != code == challenge
    option = web.locator(OPTION)
    expect(option).not_to_be_checked()
    if opt_in:
        option.check()
    fits(web)
    first.enter(web, trial.APPROVE)
    expect(web.locator('#pair-wait')).to_be_visible()
    assert archive.read_bytes() == before
    send(code)
    header = until(term.COMMANDS)
    assert 'Connected.' in header
    expect(web.locator('#sheet')).to_be_hidden(timeout=12000)
    expect(web.locator('#audience')).to_contain_text('Via this site')
    return code, header


def decide(screen, action, header='', stranger=None):
    until, send = screen
    intro = action == 'introduce'
    notice = '1 invitation' if intro else '1 to review'
    if notice not in header:
        until(notice)
    send('/groups')
    options = until(term.NUMBER)
    assert groups.TITLE in options and ('1. Invitation' if intro else '1. Review everyone') in options
    send('1')
    details = until(f'Type {action}, or press Enter to go back > ')
    assert '"River"' in details
    if intro:
        assert stranger and stranger not in details and stranger not in options
    else:
        assert '"Ash"' in details and '"Mira"' in details
    send(action)
    until('Saved your introduction.' if intro else 'Saved your decision to join.')


def run(pw, folder, base):
    with trial.browser(pw, folder, base) as (web, seen):
        people, chats, room = setup(web, base, folder)
        river, *guests = cold.public_ids(web)
        assert len(guests) == 2 and not seen
        private = [river, *guests, *chats, room, groups.TITLE, groups.OTHER, groups.PRIVATE,
                   groups.TOPIC, groups.NOTE, CHECK, RESPONSE, FALLBACK, '"introductions"']
        with term.terminal(people[0]) as screen:
            previous, header = connect(web, base, screen, people[0], chats[0], opt_in=False)
            assert 'only your private chat and board' in header
            screen[1]('/chat ' + FALLBACK)
            expect(web.locator('.bubble').last).to_have_text(FALLBACK, timeout=12000)
            screen[1]('/quit')
            expect(web.locator(together.START)).to_be_visible(timeout=3000)
            expect(web.locator('.bubble').last).to_have_text(FALLBACK)
            assert cold.public_ids(web) == [river, *guests]
        relay.inspect(seen, base, private)
    with reopen(people[0]) as ash:
        assert not ash.data[6] and list(ash.people) == [river]
        assert any(e['content'] == FALLBACK for e in ash.people[river].posts)
    print('PASS terminal-only opt-in kept the invitation private and /quit left browser history ready to reconnect')

    with trial.browser(pw, folder, base) as (web, seen), term.terminal(people[0]) as ash, term.terminal(people[1]) as mira:
        web.goto(base)
        _, a = connect(web, base, ash, people[0], chats[0], previous=previous)
        _, b = connect(web, base, mira, people[1], chats[1])
        assert 'only your private chat and board' not in a + b
        decide(ash, 'introduce', a, 'Mira')
        decide(mira, 'introduce', b, 'Ash')
        decide(ash, 'join')
        pending(web)
        expect(web.locator('#group-panel')).to_contain_text('2 of 3 have joined', timeout=12000)
        active = web.locator(first.ROOMS + f'[data-key="{room}"]')
        expect(active).to_have_count(0)
        decide(mira, 'join')
        expect(active).to_have_count(1, timeout=12000)
        dismiss(web)
        first.open_room(web, room)
        post(web, groups.TOPIC)
        # These round trips follow the final membership state and board post.
        # Reopen each encrypted terminal profile below to check actual storage.
        for screen, chat in zip((ash, mira), chats):
            first.open_room(web, chat)
            post(web, CHECK)
            assert groups.TOPIC not in screen[0]('"' + CHECK + '"')
            screen[1]('/chat ' + RESPONSE)
            expect(web.locator('.bubble').last).to_have_text(RESPONSE, timeout=12000)
            screen[1]('/quit')
        relay.inspect(seen, base, private)
    for person, own, other in ((people[0], groups.PRIVATE, groups.OTHER), (people[1], groups.OTHER, groups.PRIVATE)):
        with reopen(person) as guest:
            assert list(guest.people) == [river] and not guest.rooms[room].posts
            assert len(guest.data[6]) == 1 and len(guest.rooms[room].members) == 3
            contents = [e['content'] for e in guest.people[river].posts]
            assert contents.count(own) == 1 and other not in contents and groups.TOPIC not in contents
            assert contents.count(CHECK) == contents.count(RESPONSE) == 1
    print('PASS browser and two terminal guests joined via /groups without files or a private-link group post')

    with trial.browser(pw, folder, base) as (web, seen), reopen(people[0]) as guest:
        web.goto(base)
        first.open_room(web, room)
        with closing(live.Session(guest, live_relay.Relay(base[:-1]), river, room)) as session:
            code = trial.compare(web, seen, session, base)
            expect(web.locator(OPTION)).to_have_count(0)
            session.approve(code)
            first.enter(web, trial.APPROVE)
            trial.finish(web, session)
            trial.pump(session, lambda: len(session.contact.posts) == 1)
            original, = session.contact.posts
            assert original['content'] == groups.TOPIC
            session.post(room, groups.NOTE, original['id'])
            trial.pump(session, lambda: web.locator('.response .body').count())
            groups.assert_reply(web, groups.TOPIC, groups.NOTE)
            assert meet.saved_events(web, room)[1] == 2
            relay.inspect(seen, base, private)
    print('PASS fresh group-only approval exchanged the original topic and one terminal reply')


if __name__ == '__main__':
    if not __debug__:
        sys.exit('Run with assertions enabled.')
    try:
        with patch.dict(os.environ, FORUM_RELAY='1'), meet.service() as base, sync_playwright() as pw:
            with TemporaryDirectory() as folder:
                run(pw, Path(folder), base)
    except Exception as error:
        # Never put terminal transcripts, codes, key material or page text into CI.
        frames = traceback.extract_tb(error.__traceback__)
        lines = [str(f.lineno) for f in frames if f.filename == __file__]
        sys.exit(f'FAIL {type(error).__name__} at lines {", ".join(lines)}')
