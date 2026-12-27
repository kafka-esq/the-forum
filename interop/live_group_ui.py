"""Terminal consent prompts. The caller holds the profile lock throughout."""
from functools import partial
from pathlib import Path
import unicodedata

import live_group_files as files
import live_groups as groups
from pocket import Refuse, SPACE, display, label, load, require, save
from travel import group_name, public_card


STAGES = {'offer': 'Invitation', 'review': 'Review everyone', 'waiting': 'Waiting', 'active': 'Active'}
CONNECT = 'Choose Connect and sync shared groups'


def _profiles(row):
    return row[2] or [record['profile'] for record in row[1]['introductions']]


def _entries(store, peer, session=None):
    if peer is not None:
        if peer not in store.people:
            return
        pinned = dict(zip(('id', 'name', 'box', 'proof'), store.people[peer].peer[1:]))
    for row in store.data[6]:
        if row[1] is None:
            continue
        stage = groups.status(store, row)
        if session and session.sync.membership:
            if stage == 'active' or row[1]['creator'] not in (store.owner[1], peer):
                continue
            if not session.membership.available(row[1]['creator'], row[0]):
                continue
        if peer is not None:
            # A guest reviews an invitation with its organizer. A saved contact
            # with the same ID but different profile is a separate context.
            if stage != 'active' and row[1]['creator'] not in (store.owner[1], peer):
                continue
            if pinned not in _profiles(row):
                continue
        yield stage, row


def summary(store, peer=None, session=None):
    stages = [stage for stage, _ in _entries(store, peer, session)]
    parts = ['Manage groups']
    offers, reviews = stages.count('offer'), stages.count('review')
    if offers:
        parts.append(f'{offers} invitation' + ('s' if offers != 1 else ''))
    if reviews:
        parts.append(f'{reviews} to review')
    return ' · '.join(parts)


def _create(store, choose, guided):
    if len(store.people) < 2:
        print('Save two different contacts before starting a group.')
        return
    options = [(label(pair.peer), ident) for ident, pair in store.people.items()]
    try:
        first = choose('Choose the first guest', options)
        second = choose('Choose the other guest', [item for item in options if item[1] != first])
        kind = choose('Choose the format for everyone', [('Chat', 'chat'), ('Board', 'board')])
    except Refuse:
        return
    print('Both guests will see the title and your profile before deciding. Keep the title discreet.')
    name = unicodedata.normalize('NFC', input('Group title, up to 40 characters > ').strip(SPACE))
    try:
        group_name(name, 40)
    except Refuse:
        print('No group created. Use a short title with visible characters.')
        return
    print('New', kind, display(name))
    print('You organize and agree to join as', label(store.owner))
    for peer in (first, second):
        print('Guest', label(store.people[peer].peer))
    print('Each guest chooses whether to share their profile and then whether to join.')
    if input('Type create or press Enter to cancel > ').strip() == 'create':
        room = groups.create(store, [first, second], name, kind)
        if guided:
            print('Group saved here.')
            return room
        print('Saved here.', CONNECT, 'with each guest or reopen this group and type send for each invitation.')


def _path(prompt):
    text = input(prompt).strip()
    require(len(text.encode()) < 4000, 'Use a shorter filename.')
    return Path(text).expanduser() if text else None


def _open(store, guided):
    try:
        path = _path('Path to membership file, or Enter to cancel > ')
        if not path:
            return
        code = load(path, files.FILE_LIMIT)
    except (OSError, Refuse, ValueError, RuntimeError):
        if not guided:
            raise
        print('Could not read that membership file. Check the path and choose the file again.')
        return
    try:
        info = files.preview(store, code)
    except Refuse:
        if not guided:
            raise
        # A stale profile must abort the session. Only file selection can be retried.
        store.verify_current()
        print('Could not verify this membership file. Check the recipient, saved contact and group.')
        return
    print('From', label(store.people[info['from']].peer))
    print('Group', display(info['name']), info['format'], info['id'])
    if not info['changed']:
        print('Already up to date. Nothing changed.')
        return
    print('This saves membership information only. It cannot introduce you or approve a new join for you.')
    if input('Type save or press Enter to cancel > ').strip() == 'save':
        files.import_file(store, code)
        row = next(r for r in store.data[6] if r[0] == info['id'])
        state = row[1]
        if guided:
            if state['creator'] == store.owner[1] and len(state['introductions']) < 3:
                print('Introduction saved. Open the reply from the other guest when it arrives.')
            elif state['creator'] != store.owner[1] and groups.status(store, row) == 'active':
                print('Everyone has joined here. You can open Group only from the conversation list.')
            else:
                print('Membership information saved here.')
                return row[0]
        elif state['creator'] != store.owner[1]:
            print('Saved. Reopen Manage groups to review the next step.')
        elif groups.status(store, row) == 'active':
            print('Everyone has joined here. Reopen Manage groups and type send for each guest to share the final approvals.')
        elif len(state['introductions']) == 3:
            print('Everyone agreed to meet. Reopen Manage groups and type send for each guest still reviewing the roster.')
        else:
            print('Saved the introduction. Waiting for the other guest.')


def _send(store, row, choose):
    room, state, targets, _ = row
    if targets:
        options = [(label(public_card(p)), p['id']) for p in targets if p['id'] != store.owner[1]]
        try:
            peer = choose('Choose one guest for this file', options)
        except Refuse:
            return
    else:
        peer = state['creator']
    print('Encrypted for', label(store.people[peer].peer))
    print('Includes membership information only. Anyone with the file can see both public IDs.')
    if input('Type confirm or press Enter to cancel > ').strip() != 'confirm':
        return
    path = _path('New membership file path, or Enter to cancel > ')
    if not path:
        return
    try:
        save(path, files.pack(store, room, peer))
    except FileExistsError:
        print('That name is already in use. No file replaced.')
        return
    print('Saved. Share the file privately with this person. Nothing was sent automatically.')


def _options(store, session):
    peer = session.contact.other if session is not None else None
    order = tuple(STAGES)
    entries = sorted(_entries(store, peer, session), key=lambda item: order.index(item[0]))
    options = [(f"{STAGES[stage]} · {display(row[1]['name'])} · {row[1]['format']} · {row[0][:8]}",
                row[0]) for stage, row in entries]
    if session is None:
        options.append(('Start a group', None))
        options.append(('Open membership file', 'open'))
    return options


def menu(store, choose, session=None, *, guided=False):
    """Stay open only for the dedicated offline setup command."""
    require(not guided or session is None)
    if guided:
        choose = partial(choose, retry=True)
        print('Offline group setup. This profile stays unlocked until you finish.')
        print('Press Enter at Manage groups to close. Each confirmed change is saved as you go.')
    while True:
        if guided:
            store.verify_current()
        options = _options(store, session)
        if not options:
            print('No groups or invitations with this contact yet.')
            return
        try:
            room = choose('Manage groups · Enter to finish' if guided else 'Manage groups', options)
        except Refuse:
            return
        if room == 'open':
            room = _open(store, guided)
        elif room is None:
            room = _create(store, choose, guided)

        while room:
            # Each saved choice replaces the row, including the set of valid next actions.
            row = next(r for r in store.data[6] if r[0] == room)
            room = _review(store, row, choose, session, guided)
        if not guided:
            return


def _next_file(row, stage):
    _, state, targets, _ = row
    if not targets:
        print('If the organizer still needs your reply, save a file for them.')
    elif len(state['introductions']) == 1:
        print('Save a separate invitation for each guest. Select this group again for another file.')
    elif len(state['introductions']) == 2:
        print('One guest has replied. You can resend the other invitation if needed.')
    elif stage == 'active':
        print('Only guests still waiting need a final file. Check with them first.')
    elif len(state['joins']) == 1:
        print('Send the roster to either guest. To save a transfer, wait for their reply before sending to the other.')
    else:
        joined = {item['id'] for item in state['joins']}
        pending = next(person for person in targets if person['id'] not in joined)
        print('Share the updated roster with', label(public_card(pending)))


def _review(store, row, choose, session, guided):
    stage = groups.status(store, row)
    room, state, _, posts = row
    print('Group', display(state['name']), state['format'], room)
    for person in _profiles(row):
        role = 'Organizer' if person['id'] == state['creator'] else 'Guest'
        print(role, '(you)' if person['id'] == store.owner[1] else '·', label(public_card(person)))

    actions = []
    if stage == 'offer':
        print('Introduce yourself as', label(store.owner))
        print('The organizer can share your name and public keys with one guest whose identity is still hidden.')
        print('You will see everyone before deciding whether to join.')
        actions.append('introduce')
    elif stage == 'review':
        print('Check everyone above. Joining lets all three members read and forward group posts.')
        print('Joining adds no personal contacts. Everyone must agree before posting.')
        actions.append('join')
    elif stage == 'waiting':
        print('Waiting for everyone to agree. No posts can be exchanged yet.')
        if session is None and not guided:
            print(CONNECT, 'with each guest.' if state['creator'] == store.owner[1] else 'with the organizer.')
    else:
        print('Open Group only from the conversation list to read and write here.')

    if session is None:
        if stage in ('waiting', 'active'):
            if guided:
                _next_file(row, stage)
            print('Type send to save an encrypted membership file. No posts are included.')
            actions.append('send')
        verb = 'leave' if stage == 'active' else 'dismiss'
        if posts:
            noun = 'post' if len(posts) == 1 else 'posts'
            print(f'Leaving deletes {len(posts)} group {noun} from this profile.')
        print(f'Choosing {verb} removes this group here and blocks the same invitation from returning.')
        print('Others keep their copies and any approvals you shared. No notice is sent.')
        actions.append(verb)
    if not actions:
        return

    action = input('Type ' + ' or '.join(actions) + ', or press Enter to go back > ').strip()
    if action not in actions:
        return
    if action == 'send':
        return _send(store, row, choose)
    if action in ('leave', 'dismiss'):
        groups.decide(store, room, 'leave')
        print('Removed from this profile.')
    elif session is None:
        groups.decide(store, room, action)
        if room in store.rooms:
            print('This group is active here. The organizer still needs your decision.')
        if guided:
            print('Saved your introduction.' if action == 'introduce' else 'Saved your decision to join.')
            return room
        print('Saved here.', CONNECT, 'with the organizer or reopen Manage groups and type send for this group.')
    else:
        session.decide(room, action)
        print('Saved your introduction.' if action == 'introduce' else 'Saved your decision to join.')
