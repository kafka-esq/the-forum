"""One recipient, one three-person group's consent state, no posts."""
from cryptography.exceptions import InvalidSignature

from live_groups import pending_update, visible
from pocket import Refuse, pack_box, require, unpack_box


PREFIX = b'CRJ2.'
DOMAIN = 'common-room.pocket.group-consent.v1'
LIMIT = 16384
FILE_LIMIT = LIMIT + 128


def _route(state, sender, recipient):
    """Only the organizer may invite. A guest can send their own decision."""
    if state['creator'] == sender:
        return
    require(state['creator'] == recipient)
    if len(state['introductions']) == 3:
        require(any(j['id'] == sender for j in state['joins']),
                'Review all three profiles before sharing your decision.')


def pack(store, room, peer_id):
    store.verify_current()
    state = visible(store, room, peer_id)
    require(state, 'Choose a current invitation or decision and its saved contact.')
    sender = store.owner[1]
    _route(state, sender, peer_id)
    code = pack_box(PREFIX, DOMAIN, sender, peer_id, store.people[peer_id].public,
                    store.signer, store.secret, [state])
    require(len(code) <= LIMIT, 'Use a direct connection for this group.')
    return code


def _read(store, code):
    store.verify_current()
    require(type(code) is bytes and len(code) <= FILE_LIMIT and code.isascii() and len(code.strip()) <= LIMIT,
            'Choose a small membership file.')
    recipient = store.owner[1]
    contacts = {ident: pair.public for ident, pair in store.people.items()}
    try:
        sender, fields = unpack_box(code, PREFIX, DOMAIN, recipient, contacts, store.secret, strict=True)
        require(len(fields) == 1 and type(fields[0]) is dict)
        state = fields[0]
        _route(state, sender, recipient)
        update = pending_update(store, sender, state)
    except (Refuse, InvalidSignature, ValueError, TypeError, KeyError, RecursionError):
        raise Refuse('Check this membership file, saved contact and current invitation.') from None
    return {'id': state['id'], 'name': state['name'], 'format': state['format'],
            'from': sender, 'changed': update is not None}, update


def preview(store, code):
    """Verify a membership file without committing or approving anything."""
    return _read(store, code)[0]


def import_file(store, code):
    """Recheck the original bytes and the current profile before applying."""
    summary, update = _read(store, code)
    if update is not None:
        store.save_group(update)
    return summary
