"""One authenticated, ordered browser link. No WebRTC, signing or file I/O here.

The owner supplies only the selected, verified rooms. Process one action at a
time. The transport bounds JSON input to 48 KiB, queues outgoing frames and
closes on any exception. Never reuse this object across connections.
"""
from collections import OrderedDict
from functools import wraps
from time import monotonic

from cryptography.exceptions import InvalidSignature

from mail import decode
from pocket import Refuse, require


PAGE = 128
MAX_PAGE = 2**53 - 1
IN_FLIGHT = 16
WAITING = 16384
TIMEOUT = 20
COOLDOWN = 5


def _identifier(value):
    require(type(value) is str and len(value) == 43, "Invalid live identifier.")
    try:
        decode(value, 32)
    except ValueError:
        raise Refuse("Invalid live identifier.") from None
    return value


def _action(method):
    # Stop after a bad frame or failed commit, even if a caller catches it.
    @wraps(method)
    def run(self, *args, **kwargs):
        require(not self._closed, "This connection ended.")
        try:
            return method(self, *args, **kwargs)
        except Exception:
            self._closed = True
            self.active = False
            raise
    return run


class Sync:
    """send(frame) queues a frame. on_attach() rechecks and commits consent.
    on_event(post) verifies membership, signatures and durable storage before
    returning. The callbacks must raise on failure. Call tick() periodically.
    """

    def __init__(self, binding, rooms, send, on_attach, on_event, scope='', paged=False,
                 group_states=None, on_group=None, *, membership=False):
        self._binding = _identifier(binding)
        require(type(scope) is str and 1 <= len(rooms) <= 2)
        require(type(paged) is bool)
        if scope:
            require(len(rooms) == 1 and scope in rooms, "Select only the approved group.")
        # Direct groups can carry posts. A separate relay option carries
        # signed membership decisions only, never a third inventory.
        require(type(membership) is bool)
        require((not membership and group_states is None and on_group is None) or
                (not scope and paged == membership and callable(group_states) and callable(on_group)))
        self._group_states, self._on_group = group_states, on_group
        self._offer_membership = membership
        self._peer_membership = self.membership = self.groups = False
        self._scope = scope
        self._rooms = {}
        for room, events in rooms.items():
            history = self._rooms[_identifier(room)] = {}
            for post in events:
                require(post['room'] == room and post['id'] not in history)
                history[_identifier(post['id'])] = dict(post)
        self._send, self._on_attach, self._on_event = send, on_attach, on_event
        self.active = self._closed = self._local = self._remote = False
        self._resume = self._trailing = False
        self._next_reply = self._next_request = 0
        self._need_inventory = False
        self._pending = {}
        self._waiting = OrderedDict()
        # A site link has one inventory page in flight in each direction.
        # Live post announcements share the link but carry no page number.
        self._paged = paged
        self._end = False
        self._sending = self._sent_room = self._credit = None
        self._sent_page = self._received_page = 0
        self._again = False

    def _emit(self, frame):
        require(self._send(frame) is not False, "The connection could not send the update.")

    def _same_link(self, frame):
        room_ok = frame.get('room') == self._scope if self._scope else 'room' not in frame
        return room_ok and frame.get('binding') == self._binding

    @_action
    def approve(self):
        if self._local:
            return
        ready = dict(type='READY', binding=self._binding, resume=1)
        if self._paged:
            ready['end'] = 1
        if self._scope:
            ready['room'] = self._scope
        elif self._offer_membership:
            ready['membership'] = 1
        elif self._group_states:
            ready['groups'] = 1
        self._emit(ready)
        self._local = True
        self._attach()

    def end_frame(self):
        if self.active and self._end:
            frame = dict(type='END', binding=self._binding)
            if self._scope:
                frame['room'] = self._scope
            return frame

    def _attach(self):
        if not self.active and self._local and self._remote:
            require(self._on_attach() is not False, 'Could not attach this connection.')
            self.membership = self._offer_membership and self._peer_membership
            self.active = True
            self._inventory()

    def _announce(self, selected=None):
        # The owner returns only consent records visible to this exact peer.
        # None means no inventory, even when this person has been introduced.
        for state, posts in self._group_states(selected):
            room = _identifier(state['id'])
            require(selected is None or room == selected)
            self._emit(dict(type='GROUP', state=state))
            if self.groups and posts is not None and room not in self._rooms:
                self._rooms[room] = {p['id']: dict(p) for p in posts}
                if selected is not None:
                    for frame in self._pages(room):
                        self._emit(frame)

    @_action
    def changed(self, room, *, joined=False):
        require(self.active and (self.groups or self.membership))
        self._announce(_identifier(room))
        if self.groups and joined and room in self._rooms and self._resume:
            # An older backup may have needed fresh consent when this peer
            # already sent its inventory. Ask once the local decision is durable.
            self._need_inventory = True
            self.tick()

    def _pages(self, selected=None):
        # Snapshot one room at a time. New posts can arrive between NEXTs.
        for room, history in self._rooms.items():
            if selected is not None and selected != room:
                continue
            ids = list(history)
            for start in range(0, len(ids) or 1, PAGE):
                yield dict(type='HAVE', room=room, ids=ids[start:start + PAGE])

    def _inventory(self):
        if self.groups or self.membership:
            self._announce()
        if not self._paged:
            for frame in self._pages():
                self._emit(frame)
        elif self._sending is not None:
            self._again = True
        else:
            self._sending = self._pages()
            self._advance()

    def _advance(self):
        frame = next(self._sending, None)
        if frame is None:
            self._sending = self._sent_room = None
            if self._again:
                self._again = False
                self._inventory()
            return
        require(self._sent_page < MAX_PAGE, 'Reconnect to resume this inventory.')
        self._sent_page += 1
        self._sent_room = frame['room']
        self._emit(dict(frame, page=self._sent_page))

    def _pump(self, retry=False):
        now = monotonic()
        requests = {}
        for token, expiry in list(self._pending.items()):
            if now >= expiry:
                del self._pending[token]
            elif retry:
                # A link interruption may have swallowed earlier requests.
                # Repeated RESYNC must never postpone the original deadlines.
                room, key = token
                requests.setdefault(room, []).append(key)
        while self._waiting and len(self._pending) < IN_FLIGHT:
            token, _ = self._waiting.popitem(last=False)
            room, key = token
            self._pending[token] = now + TIMEOUT
            requests.setdefault(room, []).append(key)
        for room, ids in requests.items():
            self._emit(dict(type='WANT', room=room, ids=ids))
        # A credit permits another page. Timed-out requests may be retried
        # at the next reconciliation, so this never attests to delivery.
        if self._credit and not self._pending and not self._waiting:
            self._emit(self._credit)
            self._credit = None

    @_action
    def tick(self):
        if not self.active:
            return
        now = monotonic()
        if self._need_inventory and now >= self._next_request:
            self._next_request = now + COOLDOWN
            self._need_inventory = False
            self._emit(dict(type='RESYNC', binding=self._binding))
        retry = self._trailing and now >= self._next_reply
        if retry:
            self._next_reply = now + COOLDOWN
            self._trailing = False
            self._inventory()
        self._pump(retry)

    @_action
    def receive(self, frame):
        require(type(frame) is dict and type(frame.get('type')) is str, "Invalid live frame.")
        kind = frame['type']
        if kind == 'READY':
            require(self._same_link(frame), "This approval belongs to a different connection.")
            if not self._remote:
                self._remote = True
                self._peer_membership = type(frame.get('membership')) in (int, float) and frame['membership'] == 1
                self.groups = (not self._paged and self._group_states is not None and
                               type(frame.get('groups')) in (int, float) and frame['groups'] == 1)
                self._resume = type(frame.get('resume')) in (int, float) and frame['resume'] == 1
                self._end = self._paged and type(frame.get('end')) in (int, float) and frame['end'] == 1
                self._attach()
            return
        require(self.active, "Wait for both approvals.")
        if kind == 'END':
            require(frame == self.end_frame(), 'Invalid end of connection.')
            self.active = False
            self._closed = True
            return 'END'
        if kind == 'RESYNC':
            if self._resume and self._same_link(frame):
                self._trailing = True
                self.tick()
            return

        if kind == 'GROUP':
            require((self.groups or self.membership) and frame.keys() == {'type', 'state'}
                    and type(frame['state']) is dict)
            if self._on_group(frame['state']):
                self.changed(frame['state']['id'])
            return
        room = frame.get('room')
        if self.groups and type(room) is str and room not in self._rooms and kind in ('HAVE', 'WANT', 'EVENT'):
            # The sender can still hold a group that we have declined or left.
            # Never acknowledge its posts or interrupt the private conversation.
            return
        require(type(room) is str and room in self._rooms, "This conversation is outside the link.")
        if kind == 'EVENT':
            require(frame.keys() == {'type', 'room', 'event'})
            self._store(room, frame['event'], incoming=True)
            return
        fields = {'type', 'room', 'ids'}
        if 'page' in frame:
            page = frame['page']
            require(self._paged and type(page) is int and 1 <= page <= MAX_PAGE,
                    'Invalid inventory page.')
            if kind == 'NEXT':
                require(frame.keys() == {'type', 'room', 'page'})
                # A stale or mismatched credit cannot advance this snapshot.
                if self._sent_room == room and self._sent_page == page:
                    self._advance()
                return
            require(kind == 'HAVE' and self._credit is None and page == self._received_page + 1,
                    'Inventory out of order. Reconnect to try again.')
            fields.add('page')
        require(kind in ('HAVE', 'WANT') and frame.keys() == fields)
        require(type(frame['ids']) is list and len(frame['ids']) <= PAGE)
        ids = dict.fromkeys(_identifier(key) for key in frame['ids'])
        history = self._rooms[room]
        if kind == 'WANT':
            for key in ids:
                if key in history:
                    self._emit(dict(type='EVENT', room=room, event=dict(history[key])))
            return

        self._pump()
        for key in ids:
            if len(self._waiting) >= WAITING:
                break
            token = room, key
            if key not in history and token not in self._pending:
                self._waiting[token] = None
        if 'page' in frame:
            self._received_page = page
            self._credit = dict(type='NEXT', room=room, page=page)
        self._pump()

    @_action
    def publish(self, event):
        """Announce a locally verified, committed event."""
        require(self.active and type(event) is dict and type(event.get('room')) is str)
        require(event['room'] in self._rooms, "This conversation is outside the link.")
        self._store(event['room'], event, incoming=False)

    def _store(self, room, event, incoming):
        require(type(event) is dict and event.get('room') == room)
        key = _identifier(event.get('id'))
        history = self._rooms[room]
        if key in history:
            require(history[key] == event and type(event.get('time')) is int,
                    "A repeated post has changed.")
            return
        # Unsolicited signed posts are valid too. Never announce or serve an
        # incoming record until the owner's validator and write both succeed.
        if incoming:
            try:
                require(self._on_event(dict(event)) is not False, "The post could not be saved.")
            except (ValueError, TypeError, KeyError, InvalidSignature):
                raise Refuse("This post could not be verified.") from None
        history[key] = dict(event)
        self._waiting.pop((room, key), None)
        self._pending.pop((room, key), None)
        self._emit(dict(type='HAVE', room=room, ids=[key]))
        self._pump()
