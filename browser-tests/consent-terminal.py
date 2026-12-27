"""Three separate terminals exchanging membership files offline.
Run python3 -B browser-tests/consent-terminal.py [extracted-protocol-kit].
"""
from importlib import import_module
from pathlib import Path
import secrets
import sys
from tempfile import TemporaryDirectory
import traceback
from unittest.mock import patch

terminal = import_module('live-group-terminal')
NUMBER, BACK = terminal.NUMBER, terminal.BACK


def run(kit, folder):
    sys.path.insert(0, str(kit / 'interop'))
    from live_store import Store, create, install, unlocked

    names = ('Host', 'Ash', 'Lee')
    people = {name: (folder / name, secrets.token_bytes(32)) for name in names}
    # Begin with separate saved contacts. All membership choices happen
    # inside the real terminal and no two processes are open together.
    stores = {name: Store(create(name), lambda _: None) for name in names}
    for name, store in stores.items():
        for other in (names[1:] if name == 'Host' else names[:1]):
            profile = stores[other].profile
            store.attach(store.contact(profile), profile)
        install(people[name][0], store.data, people[name][1])
    sessions = 0

    def manage(name, *steps):
        nonlocal sessions
        sessions += 1
        return terminal.drive(kit, people[name], (NUMBER, 'Manage groups'), *steps)

    def carry(sender, recipient, stage, duplicate=False):
        path = folder / f'membership-{sessions}.txt'
        actions = [(NUMBER, stage), (BACK, 'send')]
        if sender == 'Host':
            actions.append((NUMBER, f'"{recipient}"'))
        text = manage(sender, *actions, ('Type confirm or press Enter to cancel > ', 'confirm'),
                      ('New membership file path, or Enter to cancel > ', str(path)))
        assert 'both public IDs' in text and path.read_bytes().startswith(b'CRJ2.')
        steps = [(NUMBER, 'Open membership file'), ('Path to membership file, or Enter to cancel > ', str(path))]
        if duplicate:
            profile = people[recipient][0] / 'profile.crb'
            before = profile.read_bytes()
            manage(recipient, *steps)
            assert before == profile.read_bytes()
        else:
            review = manage(recipient, *steps, ('Type save or press Enter to cancel > ', 'save'))
            assert f'"{sender}"' in review and '"Tuesday"' in review

    manage('Host', (NUMBER, 'Start a group'), (NUMBER, '"Ash"'), (NUMBER, '"Lee"'),
           (NUMBER, 'Chat'), ('40 characters > ', 'Tuesday'), ('Enter to cancel > ', 'create'))
    for guest, other in (('Ash', 'Lee'), ('Lee', 'Ash')):
        carry('Host', guest, 'Waiting')
        offer = manage(guest, (NUMBER, 'Invitation'), (BACK, 'introduce'))
        assert f'"{other}"' not in offer
        carry(guest, 'Host', 'Waiting')
    print('PASS separate invitations and decisions without disclosing the other guest early')

    for guest in names[1:]:
        carry('Host', guest, 'Waiting')
        roster = manage(guest, (NUMBER, 'Review everyone'), (BACK, 'join'))
        assert all(f'"{name}"' in roster for name in names)
        # Lee receives Ash's approval with the roster, so Lee is active
        # locally before the organizer receives Lee's final decision.
        carry(guest, 'Host', 'Active' if guest == 'Lee' else 'Waiting')
    carry('Host', 'Ash', 'Active')
    carry('Host', 'Lee', 'Active', duplicate=True)

    rooms = set()
    for name, (path, key) in people.items():
        with patch('travel.recovery_key', return_value=key), unlocked(path) as owner:
            room = owner.data[6][0][0]
            rooms.add(room)
            assert room in owner.rooms and not owner.posts
            assert len(owner.people) == (2 if name == 'Host' else 1)
    assert len(rooms) == 1 and sessions == 25
    print('PASS 25 terminal launches, 10 membership files, same active group, no extra contacts or posts')


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) > 2:
        sys.exit('Use python3 -B browser-tests/consent-terminal.py [protocol-kit]')
    try:
        with TemporaryDirectory() as tmp:
            run(Path(sys.argv[1]).resolve() if len(sys.argv) == 2 else terminal.ROOT, Path(tmp))
    except Exception as error:
        frames = [str(f.lineno) for f in traceback.extract_tb(error.__traceback__) if f.filename == __file__]
        sys.exit(f'FAIL {type(error).__name__} at lines {", ".join(frames)}')
