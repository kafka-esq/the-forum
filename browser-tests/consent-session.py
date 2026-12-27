"""Offline setup in nine visits, with no overlapping terminal processes.
Run python3 -B browser-tests/consent-session.py [extracted-protocol-kit].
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
    stores = {name: Store(create(name), lambda _: None) for name in names}
    for name, store in stores.items():
        for other in (names[1:] if name == 'Host' else names[:1]):
            profile = stores[other].profile
            store.attach(store.contact(profile), profile)
        install(people[name][0], store.data, people[name][1])

    visits = 0

    def visit(name, *steps):
        nonlocal visits
        visits += 1
        text = terminal.drive(kit, people[name], *steps, (NUMBER, ''), action='groups')
        assert text.count('Recovery key: ') == 1 and 'Enter to finish' in text
        assert text.count('both public IDs') == text.count('New membership file path')
        return text

    def send(file, guest=None):
        steps = [(BACK, 'send')]
        if guest:
            steps.append((NUMBER, f'"{guest}"'))
        return [*steps, ('Type confirm or press Enter to cancel > ', 'confirm'),
                ('New membership file path, or Enter to cancel > ', str(folder / file))]

    def receive(file, *, save=True):
        path = folder / file
        assert path.read_bytes().startswith(b'CRJ2.')
        steps = [(NUMBER, 'Open membership file'), ('Path to membership file, or Enter to cancel > ', str(path))]
        if save:
            steps.append(('Type save or press Enter to cancel > ', 'save'))
        return steps

    host = visit('Host', (NUMBER, 'Start a group'), (NUMBER, '"Ash"'), (NUMBER, '"Lee"'),
                 (NUMBER, 'Board'), ('40 characters > ', 'Tuesday'), ('Enter to cancel > ', 'create'),
                 *send('Ash.offer', 'Ash'), (NUMBER, 'Waiting'), *send('Lee.offer', 'Lee'))
    assert host.count('Nothing was sent automatically') == 2
    for guest, other in (('Ash', 'Lee'), ('Lee', 'Ash')):
        # Send a literal invalid number, then try a missing file and the other guest's file.
        retry = [('or Enter to cancel > ', '999'), (NUMBER, 'Open membership file'),
                 ('Path to membership file, or Enter to cancel > ', str(folder / 'missing')),
                 *receive(other + '.offer', save=False)]
        # Cancelling must leave the offer pending. Select it again without unlocking.
        text = visit(guest, *retry, *receive(guest + '.offer'), (BACK, ''), (NUMBER, 'Invitation'),
                     (BACK, 'introduce'), *send(guest + '.intro'))
        assert 'Choose a number from the list' in text and 'Could not read' in text and 'Could not verify' in text
        assert text.count('Type save or press Enter') == 1
        assert '"Host"' in text and f'"{other}"' not in text
        assert text.count('Introduce yourself as') == 2 and 'Check everyone above' not in text
    print('PASS menu typo, missing file and wrong recipient recovered without unlocking again')
    print('PASS both invitations in one visit, cancelled introductions and no early disclosure')

    first = visit('Host', *receive('Ash.intro'), *receive('Lee.intro'), *send('Ash.roster', 'Ash'))
    assert 'wait for their reply' in first
    ash = visit('Ash', *receive('Ash.roster'), (BACK, ''), (NUMBER, 'Review everyone'),
                (BACK, 'join'), *send('Ash.join'))
    assert ash.count('Check everyone above') == 2 and 'This group is active here' not in ash
    second = visit('Host', *receive('Ash.join'), *send('Lee.roster', 'Lee'))
    assert 'Share the updated roster with "Lee"' in second
    lee = visit('Lee', *receive('Lee.roster'), (BACK, 'join'), *send('Lee.join'))
    assert 'This group is active here' in lee
    assert all(f'"{name}"' in text for name in names for text in (ash, lee))
    print('PASS cancelled join, full roster review and first approval included in the second roster')

    host = visit('Host', *receive('Lee.join'), *send('Ash.final', 'Ash'))
    assert 'Only guests still waiting' in host
    ash = visit('Ash', *receive('Ash.final'), *receive('Ash.offer', save=False), (NUMBER, 'Active'), (BACK, ''))
    assert 'Already up to date. Nothing changed.' in ash

    rooms = set()
    for name, (path, key) in people.items():
        with patch('travel.recovery_key', return_value=key), unlocked(path) as owner:
            row, = owner.data[6]
            rooms.add(row[0])
            assert row[0] in owner.rooms and not owner.posts
            assert owner.data[4] == stores[name].data[4]
            assert row[1]['name'] == 'Tuesday' and row[1]['format'] == 'board'
    assert len(rooms) == 1 and visits == 9 and sum(p.is_file() for p in folder.iterdir()) == 9
    print('PASS 9 terminal launches, 9 files, old offer ignored, same active board after restart with no new contacts')


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) > 2:
        sys.exit('Use python3 -B browser-tests/consent-session.py [protocol-kit]')
    try:
        with TemporaryDirectory() as tmp:
            run(Path(sys.argv[1]).resolve() if len(sys.argv) == 2 else terminal.ROOT, Path(tmp))
    except Exception as error:
        frames = [str(f.lineno) for f in traceback.extract_tb(error.__traceback__) if f.filename == __file__]
        sys.exit(f'FAIL {type(error).__name__} at lines {", ".join(frames)}')
