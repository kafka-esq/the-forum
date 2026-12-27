"""Signed three-person group consent over an approved personal connection.

Rows use the encrypted browser profile format. Only store.save_group publishes
a change, and only after the new row has been committed.
"""
from copy import deepcopy
import secrets
import unicodedata

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey

from mail import decode, digest, encode, wire
from pocket import Refuse, SPACE, require
from travel import group_name, inspect_group, public_card


def _find(store, room):
    return next((row for row in store.data[6] if row[0] == room), None)


def _profiles(state):
    return {i['profile']['id']: i['profile'] for i in state['introductions']}


def status(store, row):
    state = row[1]
    if state is None:
        return 'left'
    me = store.owner[1]
    if me not in _profiles(state):
        return 'offer'
    if len(state['joins']) == 3:
        return 'active'
    if len(state['introductions']) == 3 and all(j['id'] != me for j in state['joins']):
        return 'review'
    return 'waiting'


def _introduce(store, state):
    body = ['common-room.pocket.introduce.v1', state['id'], state['creator'],
            state['name'], state['format'], store.owner[1:]]
    return dict(profile=dict(store.profile), signature=encode(store.signer.sign(wire(body))))


def _join(store, room):
    me = store.owner[1]
    return dict(id=me, signature=encode(store.signer.sign(wire(['common-room.pocket.join.v1', room, me]))))


def create(store, peers, name, kind):
    require(type(peers) is list and len(peers) == 2 and peers[0] != peers[1] and
            all(type(p) is str and p in store.people for p in peers), 'Choose two different saved contacts.')
    require(type(name) is str and kind in ('chat', 'board'), 'Choose a group title and chat or board.')
    name = unicodedata.normalize('NFC', name.strip(SPACE))
    group_name(name, 40)
    fields = sorted([store.owner[1:]] + [store.people[p].peer[1:] for p in peers])
    targets = [dict(zip(('id', 'name', 'box', 'proof'), card)) for card in fields]
    nonce, me = encode(secrets.token_bytes(32)), store.owner[1]
    room = digest(['common-room.pocket.group.v1', nonce, me, name, kind, fields])
    require(not _find(store, room) and room not in store.rooms)
    state = dict(id=room, creator=me, name=name, format=kind, nonce=nonce)
    state.update(introductions=[_introduce(store, state)], joins=[_join(store, room)])
    store.save_group([room, state, targets, []])
    return room


def decide(store, room, action):
    row = _find(store, room)
    require(row and row[1], 'Choose a current group.')
    phase = status(store, row)
    if action == 'leave':
        # Preserve a local dismissal marker, with no roster or history.
        store.save_group([room, None, None, []])
        return
    state = deepcopy(row[1])
    if phase == 'offer' and action == 'introduce':
        state['introductions'].append(_introduce(store, state))
        state['introductions'].sort(key=lambda i: i['profile']['id'])
    elif phase == 'review' and action == 'join':
        state['joins'].append(_join(store, room))
        state['joins'].sort(key=lambda j: j['id'])
    else:
        raise Refuse('Check the group and all three profiles before joining.')
    store.save_group([room, state, None, []])


def visible(store, room, peer_id):
    """Return a copy suitable for this saved recipient or send nothing."""
    row = _find(store, room)
    if not row or not row[1] or peer_id not in store.people:
        return None
    _, state, targets, _ = row
    me = store.owner[1]
    members = _profiles(state)
    if me not in members:
        return None
    profiles = targets or members.values()
    recipient = next((p for p in profiles if p['id'] == peer_id), None)
    if not recipient or public_card(recipient) != store.people[peer_id].peer:
        return None
    out = deepcopy(state)
    if len(out['introductions']) < 3:
        out['nonce'] = ''
        out['introductions'] = [i for i in out['introductions'] if i['profile']['id'] in (me, peer_id)]
    return out


def pending_update(store, sender, incoming):
    """Verify records and propose a replacement row without saving it."""
    room = incoming['id']
    decode(room, 32)
    row = _find(store, room)
    me, creator = store.owner[1], incoming['creator']
    founder = creator == me
    full = len(incoming['introductions']) == 3
    targets = None
    if row is None:
        require(not founder and sender == creator and len(incoming['introductions']) == 1)
        require(room not in store.rooms and len(store.data[6]) < 500)
        require(sum(1 for r in store.data[6] if r[1] and r[1]['creator'] == creator and
                    status(store, r) == 'offer') < 8)
    else:
        _, old, targets, _ = row
        require(old and all(old[k] == incoming[k] for k in ('creator', 'name', 'format')))
        if founder:
            # A partial reply omits the nonce. Supply our own for the local
            # verifier, which checks every signer against our private targets.
            if not full:
                require(len(incoming['introductions']) == 2 and incoming['nonce'] == '')
                incoming = dict(incoming, nonce=old['nonce'])
        else:
            # A previously issued offer can arrive late, including after a
            # guest has joined. Validate it below, then ignore the duplicate.
            if not full:
                require(sender == creator and len(incoming['introductions']) == 1)
            else:
                require(me in _profiles(old))
                require(len(old['introductions']) == 3 or sender == creator)

    # Check the complete received record independently of any stored signatures.
    # In particular, a valid local signature must never mask an invalid duplicate.
    box = X25519PrivateKey.from_private_bytes(store.secret)
    inspect_group([room, incoming, targets, []], store.owner, store.people, box)
    profiles = _profiles(incoming)
    require(sender in profiles)
    for ident, profile in profiles.items():
        if ident in store.people:
            require(public_card(profile) == store.people[ident].peer)
    if row is None:
        return [room, deepcopy(incoming), None, []]

    intros = {i['profile']['id']: i for i in old['introductions']}
    joins = {j['id']: j for j in old['joins']}
    for intro in incoming['introductions']:
        prior = intros.setdefault(intro['profile']['id'], intro)
        require(prior['profile'] == intro['profile'])
    for join in incoming['joins']:
        # A peer may have our signature from a newer copy of this profile.
        # Let the owner review the roster before restoring their own consent.
        if join['id'] != me:
            joins.setdefault(join['id'], join)
    if len(intros) == len(old['introductions']) and len(joins) == len(old['joins']):
        return None
    updated = dict(old, nonce=old['nonce'] or incoming['nonce'],
                   introductions=[intros[k] for k in sorted(intros)],
                   joins=[joins[k] for k in sorted(joins)])
    return [room, deepcopy(updated), targets, []]


def accept(store, peer_id, state):
    """An invalid offer or replay cannot interrupt the private conversation."""
    if type(peer_id) is not str or peer_id not in store.people or type(state) is not dict:
        return False
    try:
        updated = pending_update(store, peer_id, state)
    except (Refuse, InvalidSignature, ValueError, TypeError, KeyError):
        return False
    if not updated:
        return False
    store.save_group(updated)
    return True
