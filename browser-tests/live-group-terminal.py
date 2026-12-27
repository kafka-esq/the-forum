"""Disposable offline terminal processes. Only consent records move via the fixture.
Run python3 -B browser-tests/live-group-terminal.py [extracted-protocol-kit].
"""
from contextlib import contextmanager
import os
from pathlib import Path
import pty
import re
import secrets
import select
import subprocess
import sys
from tempfile import TemporaryDirectory
import termios
from time import monotonic
import traceback
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
NUMBER = 'Number or Enter to cancel > '
BACK = 'or press Enter to go back > '


def drive(kit, person, *steps, action='open'):
    folder, key = person
    master, slave = pty.openpty()
    try:
        with subprocess.Popen([sys.executable, '-Bu', 'interop/live.py', action, folder], cwd=kit,
                              stdin=slave, stdout=slave, stderr=slave, start_new_session=True,
                              env=dict(os.environ, PYTHONUTF8='1')) as child:
            try:
                output = b''
                for prompt, answer in (('Recovery key: ', key.hex()), *steps):
                    end = monotonic() + 10
                    part = b''
                    while prompt.encode() not in part:
                        if monotonic() > end or len(part) > 65536:
                            raise TimeoutError
                        if select.select([master], [], [], 0.2)[0]:
                            part += os.read(master, 8192)
                        elif child.poll() is not None:
                            raise RuntimeError('Unexpected terminal exit')
                    output += part
                    if prompt == 'Recovery key: ':
                        assert not termios.tcgetattr(slave)[3] & termios.ECHO
                    if prompt == NUMBER and answer:
                        number, = re.findall(rb'(?m)^(\d+)\. ' + re.escape(answer.encode()), part)
                        answer = number.decode()
                    raw = (answer + '\n').encode()
                    assert os.write(master, raw) == len(raw)
                assert child.wait(timeout=10) == 0
                assert key.hex().encode() not in output
                return output.decode()
            finally:
                if child.poll() is None:
                    child.kill()
    finally:
        os.close(master)
        os.close(slave)


def run(kit, folder):
    sys.path.insert(0, str(kit / 'interop'))
    import live_groups as groups
    from live_store import Store, create, install, unlocked
    host, ash, lee = [(folder / name, secrets.token_bytes(32)) for name in ('Host', 'Ash', 'Lee')]
    stores = {p: Store(create(p[0].name), lambda _: None) for p in (host, ash, lee)}
    for person, store in stores.items():
        for other in ((ash, lee) if person == host else (host,)):
            profile = stores[other].profile
            store.attach(store.contact(profile), profile)
        install(person[0], store.data, person[1])

    @contextmanager
    def reopen(person):
        with patch('travel.recovery_key', return_value=person[1]), unlocked(person[0]) as store:
            yield store

    def transfer(sender, recipient, changed=True):
        with reopen(sender) as source, reopen(recipient) as target:
            state = groups.visible(source, room, target.owner[1])
            assert state and groups.accept(target, source.owner[1], state) is changed

    manage = (NUMBER, 'Manage groups')
    drive(kit, host, manage, (NUMBER, 'Start a group'), (NUMBER, '"Ash"'), (NUMBER, '"Lee"'),
          (NUMBER, 'Board'), ('40 characters > ', 'Evening plans'), ('Enter to cancel > ', 'create'))
    with reopen(host) as organizer:
        room = organizer.data[6][0][0]
    archive = ash[0] / 'profile.crb'
    for guest in ash, lee:
        transfer(host, guest)
        if guest == ash:
            before = archive.read_bytes()
            drive(kit, ash, manage, (NUMBER, 'Invitation'), (BACK, 'join'))
            assert before == archive.read_bytes()
        text = drive(kit, guest, manage, (NUMBER, 'Invitation'), (BACK, 'introduce'))
        assert '"Host"' in text and ('"Lee"' if guest == ash else '"Ash"') not in text
        transfer(guest, host)
    print('PASS separate terminal processes created a board and approved introductions without an early join')

    for guest in ash, lee:
        transfer(host, guest)
        with reopen(guest) as pending:
            assert room not in pending.rooms
        text = drive(kit, guest, manage, (NUMBER, 'Review everyone'), (BACK, 'join'))
        assert all(name in text for name in ('"Host"', '"Ash"', '"Lee"'))
        transfer(guest, host)
    transfer(host, ash)
    drive(kit, ash, (NUMBER, 'Group only'), (NUMBER, 'Work offline'),
          ('/history   /quit', '/post Tea at seven'), ('"Tea at seven"', '/quit'))
    with reopen(ash) as active:
        assert len(active.people) == len(active.rooms[room].posts) == 1 and not active.data[5]
    print('PASS full roster, separate joins and an offline group post after restart')

    before = archive.read_bytes()
    drive(kit, ash, manage, (NUMBER, 'Active'), (BACK, ''))
    assert before == archive.read_bytes()
    drive(kit, ash, manage, (NUMBER, 'Active'), (BACK, 'leave'))
    transfer(host, ash, changed=False)
    with reopen(ash) as left:
        assert not left.posts and len(left.people) == 1 and left.data[6] == [[room, None, None, []]]
    print('PASS cancelled departure, local leave, restart and rejection of repeated membership')


if __name__ == '__main__':
    if not __debug__ or len(sys.argv) > 2:
        sys.exit('Use python3 -B browser-tests/live-group-terminal.py [protocol-kit]')
    try:
        with TemporaryDirectory() as tmp:
            run(Path(sys.argv[1]).resolve() if len(sys.argv) == 2 else ROOT, Path(tmp))
    except Exception as error:
        # Avoid logging terminal input, codes or credentials on failure.
        lines = [str(f.lineno) for f in traceback.extract_tb(error.__traceback__) if f.filename == __file__]
        sys.exit(f'FAIL {type(error).__name__} at lines {", ".join(lines)}')
