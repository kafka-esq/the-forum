"""A guest moves a three-person board through Python with the organizer offline.

Run after npm run build:web on POSIX with the dependencies in interop/pocket.md.
Only disposable local profiles. Disable Playwright tracing for key entry.
Optional paths: current website web/, protocol kit, older website web/ to restore.
"""
from copy import deepcopy
from functools import partial
from http.server import ThreadingHTTPServer
from importlib.util import module_from_spec, spec_from_file_location
import os
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory
from threading import Thread
from unittest.mock import patch

from playwright.sync_api import expect
import groups as g
from interop import download
import travel
from travel import cleared, cli, public_card, settings

restore_web = None
if __name__ == '__main__' and len(sys.argv) > 1:
    if len(sys.argv) != 4:
        sys.exit('Pass the website web/ directory, protocol kit and older website web/ directory together.')
    g.WEB, kit, restore_web = (Path(path).resolve(strict=True) for path in sys.argv[1:])
    travel.TRAVEL = kit/'interop'/'travel.py'
    for root in g.WEB, restore_web:
        assert (root/'index.html').is_file() and (root/'sw.js').is_file()
    assert all((travel.TRAVEL.parent/f).is_file() for f in ['travel.py', 'pocket.py', 'mail.py'])

# Open and re-seal synthetic fixtures in memory to exercise validation inside
# the encrypted file. All actual user operations go through the terminal or UI.
sys.path.insert(0, str(travel.TRAVEL.parent))
spec = spec_from_file_location('profile_file', travel.TRAVEL)
client = module_from_spec(spec)
spec.loader.exec_module(client)

ANOTHER = 'A different board with the same name.'
OLD = 'A board we left.'
OUT = 'I’ll send the cover by noon. ☀'
BACK = 'I can do the layout.'
PERSONAL = 'A private note from River.'
AFTER = 'I have the final copy.'


def export(page, path):
    settings(page)
    g.first.enter(page, '#sheet [data-act=travel-backup]')
    page.check('#travel-consent')
    g.first.enter(page, '#travel-create')
    key = page.locator('#travel-key').text_content().strip()
    page.check('#travel-saved')
    with page.expect_download() as record:
        g.first.enter(page, '#travel-download')
    record.value.save_as(path)
    page.click('#dismiss')
    cleared(page, key)
    return key


def read(path, key):
    with patch.object(client, 'recovery_key', return_value=bytes.fromhex(key)):
        return client.read_backup(path)[0]


def reject_changes(original, key, room, other, left, pending):
    data = read(original, key)
    path = original.with_name('invalid.forum')
    for damage in (
        lambda r: r[room][1]['introductions'].pop(),
        lambda r: r[room][1]['introductions'].__setitem__(0, r[other][1]['introductions'][0]),
        lambda r: r[room][1]['joins'].reverse(),
        lambda r: r[room][1].update(nonce=r[other][1]['nonce']),
        lambda r: r[room][3].append(r[other][3][0]),
        lambda r: r[room][3][0].update(content='Changed'),
        lambda r: r[pending][3].append(r[room][3][0]),
        lambda r: r[left][3].append(r[room][3][0]),
    ):
        changed = deepcopy(data)
        damage({r[0]: r for r in changed[6]})
        path.write_bytes(client.seal(changed, bytes.fromhex(key)))
        error = cli(path, key, 'show', rejected=True)
        assert all(text not in error for text in (g.TITLE, g.PRIVATE, g.TOPIC, g.NOTE, ANOTHER))
    print('PASS malformed introductions, membership, room binding and post histories refused before display')


def setup(host, ash, mira, base, folder):
    private, chat = g.setup(host, ash, mira, base)

    def board():
        for page in ash, mira:
            g.show_list(page)
        g.first.open_room(host, chat)
        room = g.create(host)
        g.join(host, ash, mira, room)
        return room

    left = board()
    g.post(mira, OLD)
    expect(ash.locator('.topic h3')).to_have_text(OLD, timeout=12000)
    (folder/'left.txt').write_text(g.package(mira, 'Ash'))
    g.click(ash, 'info', '#title')
    g.click(ash, 'group-leave', '#sheet')
    g.click(ash, 'group-leave-confirm', '#sheet')
    expect(ash.locator(g.first.ROOMS)).to_have_count(2)

    other = board()
    g.post(host, ANOTHER)
    expect(ash.locator('.topic h3')).to_have_text(ANOTHER, timeout=12000)
    room = board()
    g.post(ash, g.TOPIC)
    expect(mira.locator('.topic h3')).to_have_text(g.TOPIC, timeout=12000)
    g.reply(mira, g.TOPIC, g.NOTE)
    for page in host, ash:
        g.assert_reply(page, g.TOPIC, g.NOTE)
    parent = ash.locator('.response').get_attribute('id').removeprefix('post-')
    g.first.open_room(host, chat)
    pending = g.create(host)
    expect(ash.locator(g.PENDING)).to_have_attribute('data-key', pending, timeout=12000)

    for page in ash, mira, host:
        page.context.set_offline(True)
        page.reload()
        expect(page.locator(g.PENDING)).to_have_count(1)
    # A pair update is available too. It must never become a group post.
    g.first.open_room(host, private)
    g.post(host, PERSONAL)
    g.click(host, 'info', '#title')
    g.click(host, 'pack', '#sheet')
    download(host, folder/'private.txt')
    founder = folder/'founder.forum'
    founder_key = export(host, founder)
    host.context.close()
    assert g.TOPIC in cli(founder, founder_key, 'show')
    print('PASS organizer backup includes active groups and pending private invitation targets')
    return private, room, other, left, pending, parent


def restore(page, path, key, public, private, room, other, pending):
    g.first.enter(page, '[data-act=travel-restore]')
    page.set_input_files('#travel-file', path)
    page.fill('#travel-secret', key)
    g.first.enter(page, '#travel-review')
    expect(page.locator('#travel-summary')).to_contain_text('1 contact · 2 groups · 7 posts')
    expect(page.locator('#travel-summary')).to_contain_text('1 pending · 1 left or dismissed')
    cleared(page, key)
    page.check('#travel-confirm')
    g.first.enter(page, '#travel-install')
    expect(page.locator(g.first.ROOMS)).to_have_count(4)
    page.reload()
    expect(page.locator(g.PENDING)).to_have_attribute('data-key', pending)
    assert public_card(page) == public and g.first.counts(page) == [1, 1]
    g.first.open_room(page, private)
    expect(page.locator('#messages .bubble')).to_have_text([g.PRIVATE, PERSONAL])
    g.first.open_room(page, other)
    expect(page.locator('.topic h3')).to_have_text(ANOTHER)
    expect(page.locator('.response')).to_have_count(0)
    g.first.open_room(page, room)
    expect(page.locator('.topic h3')).to_have_text(g.TOPIC)
    expect(page.locator('.response .body')).to_have_text([g.NOTE, OUT, BACK])
    expect(page.locator('#messages')).not_to_contain_text(PERSONAL)
    g.isolated(page)
    page.locator('.response[data-depth="3"] [data-act=reply]').click()
    g.post(page, AFTER)
    print('PASS guest restored offline with original identity, one contact, private chat, both boards, pending invitation and departure')


def trial(host, ash, mira, base, *, restore_origin=None):
    fresh = host.context.browser.new_page(viewport={'width': 320, 'height': 790}, reduced_motion='reduce')
    errors = []
    fresh.on('pageerror', lambda e: errors.append(type(e).__name__))
    fresh.goto(restore_origin or base)
    fresh.wait_for_function('navigator.serviceWorker.controller !== null')
    fresh.context.set_offline(True)
    fresh.reload()
    with TemporaryDirectory() as tmp:
        folder = Path(tmp)
        private, room, other, left, pending, parent = setup(host, ash, mira, base, folder)
        public = public_card(ash)
        g.first.open_room(ash, room)
        original, edited, outgoing = folder/'guest.forum', folder/'edited.forum', folder/'from-ash.txt'
        key = export(ash, original)
        ash.context.close()
        frozen = original.read_bytes()
        shown = cli(original, key, 'show')
        assert f'Group: "{g.TITLE}" board {room}' in shown and g.PRIVATE in shown and ANOTHER in shown
        assert parent in shown and g.NOTE in shown
        assert all(t not in shown for t in (g.OTHER, g.DRAFT, PERSONAL, OLD))
        member = re.search(r'^Member: "Mira".* ([\w-]{43})$', shown, re.M)[1]
        owner = read(original, key)[3][0]['id']
        reject_changes(original, key, room, other, left, pending)

        for flags in ([], ['--member', owner], ['--member', other]):
            cli(original, key, 'reply', edited, '--to', parent, '--update', outgoing, *flags, rejected=True)
            assert not edited.exists() and not outgoing.exists()
        cli(original, key, 'reply', edited, '--to', parent, '--update', outgoing, '--member', member, reply=OUT)
        assert original.read_bytes() == frozen
        assert outgoing.read_bytes().startswith(b'CRG2.') and OUT.encode() not in outgoing.read_bytes()
        for count in (1, 0):
            g.show_list(mira)
            g.click(mira, 'new')
            g.first.enter(mira, '#sheet [data-act=receive]')
            mira.set_input_files('#pick-code', outgoing)
            expect(mira.locator('#sheet')).to_contain_text('contains 1 signed post.')
            expect(mira.locator('#sheet')).to_contain_text(f'{count} new here.')
            g.first.enter(mira, g.IMPORT)
            expect(mira.locator(g.CURRENT)).to_have_attribute('data-key', room)
            expect(mira.locator('.response .body')).to_have_text([g.NOTE, OUT])
            expect(mira.locator('.response[data-depth="2"]')).to_be_focused()
        g.isolated(mira)
        print('PASS Python shared one reply with the selected other guest. Browser accepted the file once in the correct board')

        g.first.enter(mira, '.response[data-depth="2"] [data-act=reply]')
        g.post(mira, BACK)
        incoming = folder/'from-mira.txt'
        g.click(mira, 'post-actions', '.response[data-depth="3"]')
        g.click(mira, 'share-post', '#sheet')
        mira.locator('#one-people button').filter(has_text='Ash').click()
        expect(mira.locator('#sheet-title')).to_have_text('Encrypted for Ash')
        expect(mira.locator('#one-post .one-message')).to_have_text(BACK)
        download(mira, incoming)
        full = folder/'all-from-mira.txt'
        full.write_text(g.package(mira, 'Ash'))
        wrong = folder/'for-river.txt'
        wrong.write_text(g.package(mira, 'River'))
        received, replay, final = folder/'received.forum', folder/'replay.forum', folder/'final.forum'
        pair = folder/'private.txt'
        for update, route in ((incoming, None), (incoming, other), (incoming, pending),
                              (wrong, room), (folder/'left.txt', left), (outgoing, room), (pair, room)):
            flags = ['--room', route] if route else []
            error = cli(edited, key, 'receive', received, '--from-file', update, *flags, rejected=True)
            assert not received.exists() and all(t not in error for t in (g.PRIVATE, g.NOTE, BACK, OLD, PERSONAL))
        for src, dst, update, route, added in ((edited, received, incoming, room, 1),
                                               (received, replay, incoming, room, 0),
                                               (replay, final, pair, None, 1)):
            flags = ['--room', route] if route else []
            result = cli(src, key, 'receive', dst, '--from-file', update, *flags)
            assert f'Added {added} post' in result
            assert dst.stat().st_mode & 0o077 == 0
        assert read(replay, key)[3:] == read(received, key)[3:]
        from_full = folder/'full.forum'
        cli(edited, key, 'receive', from_full, '--from-file', full, '--room', room)
        assert read(from_full, key)[3:] == read(received, key)[3:]
        print('PASS one signed browser reply and a separate full-board update produced the same Python history')
        assert original.read_bytes() == frozen
        print('PASS Python checked recipient, group and pair scope, declined a departed room and ignored replay')
        restore(fresh, final, key, public, private, room, other, pending)
        g.accept(mira, g.package(fresh, 'Mira'))
        expect(mira.locator('.response .body')).to_have_text([g.NOTE, OUT, BACK, AFTER])
        g.review(fresh, (folder/'left.txt').read_text())
        expect(fresh.locator('#problem')).to_be_visible()
        expect(fresh.locator(g.IMPORT)).to_have_count(0)
        assert g.first.counts(fresh) == g.first.counts(mira) == [1, 1] and not errors
        print('PASS restored guest sent a new nested reply without the founder and refused the departed board')


if __name__ == '__main__':
    os.environ.pop('PWDEBUG', None)
    os.environ.pop('DEBUG', None)
    if restore_web is None:
        g.run(trial)
    else:
        # A distinct origin keeps the previous installation and the new
        # offline app in different service worker scopes throughout the trial.
        handler = partial(g.Quiet, directory=str(restore_web))
        with ThreadingHTTPServer(('127.0.0.1', 0), handler) as web:
            Thread(target=web.serve_forever, daemon=True).start()
            try:
                g.run(partial(trial, restore_origin=f'http://127.0.0.1:{web.server_port}/'))
            finally:
                web.shutdown()
        print('PASS independent kit and website, previous website restore and return to the current client')
