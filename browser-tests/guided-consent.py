"""Nine sequential membership files. The last guest already has every signature."""
from importlib import import_module
from pathlib import Path

from playwright.sync_api import expect
from client import fits, post
import groups
from groups import first

consent = import_module('consent-files')
NEXT = '#group-panel [data-act=group-next]'


def invitation(host, action, peer, name):
    first.enter(host, action + f'[data-key="{peer}"]')
    expect(host.locator('#sheet-title')).to_contain_text(name)
    fits(host)
    code = host.locator('#outgoing').input_value().encode('ascii')
    body, _ = consent.unpack(code, b'CRJ2.', consent.DOMAIN)
    assert body[1:3] == [consent.ids(host)[0], peer]
    return code


def sequential(mira, host, base, path, folder, attempts):
    # Use the 320px touch viewport for the organizer and keyboard controls
    # throughout. The other browser is a guest. Neither can open live links.
    river = consent.begin(host, 'River', base, attempts)
    guest = consent.begin(mira, 'Mira', base, attempts)
    with consent.unlocked(path) as ash:
        terminal = ash.owner[1]
        consent.mixed.cards(host, ash)
        post(host, groups.PRIVATE)
    consent.add_second_browser(host, mira)
    post(host, groups.OTHER)
    room = groups.create(host)
    consent.pending(host)

    # Preparing a second envelope must not send or download the first.
    downloads = []

    def record_download(item):
        downloads.append(item)

    host.on('download', record_download)
    offer = invitation(host, consent.SEND, terminal, 'Ash')
    expect(host.locator(NEXT)).to_contain_text('Prepare for Mira')
    second = invitation(host, NEXT, guest, 'Mira')
    assert not downloads
    host.remove_listener('download', record_download)
    consent.dismiss(host)
    with consent.unlocked(path) as ash:
        consent.files.import_file(ash, offer)
        assert consent.mixed.status(ash, room) == 'offer'
        consent.live_groups.decide(ash, room, 'introduce')
        intro = consent.files.pack(ash, room, river)
    consent.read(host, intro)
    consent.read(mira, second)
    expect(mira.locator(groups.JOIN)).to_have_count(0)
    first.enter(mira, groups.INTRO)
    consent.read(host, consent.share(mira, river, folder))

    # Ash joins before River prepares Mira's list. That list carries Ash's
    # signature, so Mira must still choose to join and return her own decision.
    roster = consent.share(host, terminal, folder)
    with consent.unlocked(path) as ash:
        consent.files.import_file(ash, roster)
        assert consent.mixed.status(ash, room) == 'review'
        consent.live_groups.decide(ash, room, 'join')
        assert room not in ash.rooms
        decision = consent.files.pack(ash, room, river)
    consent.read(host, decision)
    expect(host.locator(consent.SEND)).to_have_count(1)
    expect(host.locator(consent.SEND)).to_have_attribute('data-key', guest)
    consent.read(mira, consent.share(host, guest, folder))
    consent.review_people(mira)
    first.enter(mira, groups.JOIN)
    expect(mira.locator('#group-files[open]')).to_be_visible()
    complete = consent.share(mira, river, folder)
    consent.read(host, complete)

    panel = host.locator('#group-files[open]')
    expect(panel).to_contain_text('already included all three decisions')
    expect(host.locator(consent.SEND + ':visible')).to_have_count(1)
    expect(host.locator(consent.SEND + ':visible')).to_have_attribute('data-key', terminal)
    again = host.locator('#group-resend [data-act=group-consent]')
    expect(again).to_have_attribute('data-key', guest)
    expect(again).to_be_hidden()
    host.locator('#group-resend summary').first.click()
    expect(again).to_be_visible()
    fits(host)
    host.locator('#group-resend summary').first.click()
    first.enter(host, consent.SEND + f'[data-key="{terminal}"]')
    final = host.locator('#outgoing').input_value().encode('ascii')
    expect(host.locator(NEXT)).to_have_count(0)
    consent.dismiss(host)
    with consent.unlocked(path) as ash:
        assert consent.files.import_file(ash, final)['changed']

    members = {river, terminal, guest}
    with consent.unlocked(path) as ash:
        assert consent.mixed.status(ash, room) == 'active'
        assert {j['id'] for j in consent.mixed.state(ash, room)['joins']} == members
    for page, resend in ((host, 'Send another copy of the final agreement'),
                         (mira, 'Send another copy of my decision')):
        consent.reload(page)
        consent.members(page, room)
        expect(page.locator('#group-files:not([open]) > summary')).to_have_text(resend)
        assert members.issubset(page.locator('.group-roster .code').all_text_contents())
        fits(page)

    # This hint applies to one import. There are no durable delivery receipts.
    host.locator('#group-files summary').first.click()
    expect(host.locator(consent.SEND + ':visible')).to_have_count(2)
    expect(host.locator('#group-resend')).to_have_count(0)
    consent.dismiss(host)
    consent.repeat(host, complete)
    print('PASS nine membership files, explicit guest review, one final recipient and resends after reload')


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Run with assertions enabled.')
    assert Path(consent.files.__file__).parent == consent.mixed.trial.root/'interop'
    groups.run(lambda *args: consent.exercise(sequential, 'Ash', *args))
