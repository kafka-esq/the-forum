"""Terminal consent prompts. The caller holds the profile lock throughout."""
import unicodedata

import live_groups as groups
from pocket import Refuse, SPACE, display, label
from travel import group_name, public_card


STAGES = {'offer': 'Invitation', 'review': 'Review everyone', 'waiting': 'Waiting', 'active': 'Active'}
CONNECT = 'Choose Connect and sync shared groups'


def _profiles(row):
    return row[2] or [record['profile'] for record in row[1]['introductions']]


def _entries(store, peer):
    if peer is not None:
        if peer not in store.people:
            return
        pinned = dict(zip(('id', 'name', 'box', 'proof'), store.people[peer].peer[1:]))
    for row in store.data[6]:
        if row[1] is None:
            continue
        stage = groups.status(store, row)
        if peer is not None:
            # A guest reviews an invitation with its organizer. A saved contact
            # with the same ID but different profile is a separate context.
            if stage != 'active' and row[1]['creator'] not in (store.owner[1], peer):
                continue
            if pinned not in _profiles(row):
                continue
        yield stage, row


def summary(store, peer=None):
    stages = [stage for stage, _ in _entries(store, peer)]
    parts = ['Manage groups']
    offers, reviews = stages.count('offer'), stages.count('review')
    if offers:
        parts.append(f'{offers} invitation' + ('s' if offers != 1 else ''))
    if reviews:
        parts.append(f'{reviews} to review')
    return ' · '.join(parts)


def _create(store, choose):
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
        groups.create(store, [first, second], name, kind)
        print('Saved here.', CONNECT, 'with each guest to exchange invitations and decisions.')


def menu(store, choose, session=None):
    """Review one group. A cancelled menu must not end a live conversation."""
    peer = session.contact.other if session is not None else None
    order = tuple(STAGES)
    entries = sorted(_entries(store, peer), key=lambda item: order.index(item[0]))
    options = [(f"{STAGES[stage]} · {display(row[1]['name'])} · {row[1]['format']} · {row[0][:8]}",
                (stage, row)) for stage, row in entries]
    if session is None:
        options.append(('Start a group', None))
    if not options:
        print('No groups or invitations with this contact yet.')
        return
    try:
        selected = choose('Manage groups', options)
    except Refuse:
        return
    if selected is None:
        return _create(store, choose)

    stage, row = selected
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
        if session is None:
            print(CONNECT, 'with each guest.' if state['creator'] == store.owner[1] else 'with the organizer.')
    else:
        print('Open Group only from the conversation list to read and write here.')

    if session is None:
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
    if action in ('leave', 'dismiss'):
        groups.decide(store, room, 'leave')
        print('Removed from this profile.')
    elif session is None:
        groups.decide(store, room, action)
        print('Saved here.', CONNECT, 'with the organizer to share your decision.')
    else:
        session.decide(room, action)
        print('Saved your introduction.' if action == 'introduce' else 'Saved your decision to join.')
