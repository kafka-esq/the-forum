"""Offline trial of interrupted three-person consent, for source or an extracted kit.

Run python3 -B bench/group-consent.py [--kit PATH] [--groups 1000] [--workers 4].
Each group uses fresh keys. A deterministic schedule varies which peer is
reachable, loses or repeats records, and reopens committed profile data in memory.
This measures the consent implementation, not physical devices or throughput.
"""
from argparse import ArgumentParser
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from random import Random
import sys


def configure(kit):
    sys.path.insert(0, str(kit / 'interop'))


def trial(index):
    from live_groups import accept, create, decide, status, visible
    from live_store import Store, create as identity
    from mail import wire
    from pocket import parse

    rng = Random(index)
    counts = Counter()
    # A committed snapshot is the sole input to a restart. Run the normal
    # validator on reopening. Disk durability is covered by the terminal tests.
    def profile(data):
        return Store(data, lambda record: snapshots.__setitem__(record[3][0]['id'], wire(record)))

    snapshots = {}
    people = [profile(identity(name)) for name in ('Pat', 'Lee', 'Lee')]
    ids = [person.owner[1] for person in people]
    for a, b in ((0, 1), (0, 2), (1, 0), (2, 0)):
        person, remote = people[a], people[b].profile
        person.attach(person.contact(remote), remote)
    room = create(people[0], ids[1:], 'Weekend', ('board', 'chat')[index % 2])
    # Every tenth group declines at each of two stages. Another tenth
    # first reaches full agreement, posts, then one guest leaves.
    stop = {0: 'offer', 1: 'review', 2: 'active'}.get(index % 10)
    victim = rng.choice((1, 2))
    introduced, joined = set(), set()
    seen = {}
    departed = False

    def phase(person):
        return status(person, person.data[6][0]) if person.data[6] else 'unseen'

    def restart(i):
        people[i] = profile(parse(snapshots[ids[i]]))
        counts['profile_reopens'] += 1

    for turn in range(1, 65):
        # Random outages, then a dependable window to distinguish a lost
        # approval from a guest who has simply never been reachable.
        guest = rng.choice((1, 2)) if turn <= 48 else 1 + turn % 2
        for a, b in ((0, guest), (guest, 0)):
            packet = visible(people[a], room, ids[b])
            if packet is None:
                continue
            if len(introduced) < 2:
                assert not packet['nonce'] and ids[3 - guest].encode() not in wire(packet)
            if turn <= 48 and rng.random() < 0.30:
                counts['records_dropped'] += 1
                continue
            recipient = people[b]
            accept(recipient, ids[a], packet)
            counts['records_delivered'] += 1
            # Replay the oldest delivered record in this direction.
            first = seen.setdefault((a, b), packet)
            assert not accept(recipient, ids[a], first)
            counts['replays_ignored'] += 1
            if b and phase(recipient) in ('offer', 'review'):
                stage = phase(recipient)
                if b == victim and stage == stop:
                    decide(recipient, room, 'leave')
                    departed = True
                elif stage == 'offer':
                    decide(recipient, room, 'introduce')
                    introduced.add(b)
                else:
                    assert len(introduced) == 2
                    decide(recipient, room, 'join')
                    joined.add(b)
            if rng.random() < 0.40:
                restart(b)
            if len(joined) < 2:
                assert all(room not in p.rooms for p in people)
        if departed or all(room in p.rooms for p in people):
            break
    else:
        raise AssertionError(f'No convergence after the recovery window in trial {index}')

    if stop == 'active':
        target = people[victim]
        target.write(target.rooms[room], room, 'Saved locally')
        decide(target, room, 'leave')
        departed = True
    if departed:
        assert stop is not None
        restart(victim)
        target = people[victim]
        packet = visible(people[0], room, ids[victim])
        assert packet and not accept(target, ids[0], packet)
        assert target.data[6] == [[room, None, None, []]] and not target.posts
        assert room not in target.rooms
        counts['left_after_join' if stop == 'active' else 'declined_at_' + stop] += 1
    else:
        assert stop is None
        counts['retained'] += 1
    for i, person in enumerate(people):
        assert set(person.people) == (set(ids[1:]) if not i else {ids[0]})
        assert person.data[5] == []
    counts['over_48_turns'] = int(turn > 48)
    return counts, turn


if __name__ == '__main__':
    args = ArgumentParser(description=__doc__)
    args.add_argument('--kit', type=Path, default=Path(__file__).resolve().parents[1])
    args.add_argument('--groups', type=int, default=1000)
    args.add_argument('--workers', type=int, default=4)
    options = args.parse_args()
    if not __debug__ or options.groups < 1 or options.workers < 1:
        args.error('Enable assertions and use positive counts.')
    total = Counter()
    longest = 0
    with ProcessPoolExecutor(options.workers, initializer=configure, initargs=(options.kit.resolve(),)) as pool:
        for result, turns in pool.map(trial, range(options.groups), chunksize=5):
            total.update(result)
            longest = max(longest, turns)
    print('PASS', options.groups, 'groups,', options.groups * 3, 'profiles')
    print('Longest sequence of organizer and guest turns', longest)
    print(dict(sorted(total.items())))
