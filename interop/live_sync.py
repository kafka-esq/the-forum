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

    def __init__(self, binding, rooms, send, on_attach, on_event, scope=''):
        self._binding = _identifier(binding)
        require(type(scope) is str and 1 <= len(rooms) <= 2)
        if scope:
            require(len(rooms) == 1 and scope in rooms, "Select only the approved group.")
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
        self._next_reply = 0
        self._pending = {}
        self._waiting = OrderedDict()

    def _emit(self, frame):
        require(self._send(frame) is not False, "The connection could not send the update.")

    def _same_link(self, frame):
        room_ok = frame.get('room') == self._scope if self._scope else 'room' not in frame
        return room_ok and frame.get('binding') == self._binding

    @_action
    def approve(self):
        if self._local:
            return
        # Personal links never advertise group support. A separate group link
        # carries only the selected group's signed posts.
        ready = dict(type='READY', binding=self._binding, resume=1)
        if self._scope:
            ready['room'] = self._scope
        self._emit(ready)
        self._local = True
        self._attach()

    def _attach(self):
        if not self.active and self._local and self._remote:
            require(self._on_attach() is not False, 'Could not attach this connection.')
            self.active = True
            self._inventory()

    def _inventory(self):
        for room, history in self._rooms.items():
            ids = list(history)
            for start in range(0, len(ids) or 1, PAGE):
                self._emit(dict(type='HAVE', room=room, ids=ids[start:start + PAGE]))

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

    @_action
    def tick(self):
        if not self.active:
            return
        now = monotonic()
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
                self._resume = type(frame.get('resume')) in (int, float) and frame['resume'] == 1
                self._attach()
            return
        require(self.active, "Wait for both approvals.")
        if kind == 'RESYNC':
            if self._resume and self._same_link(frame):
                self._trailing = True
                self.tick()
            return

        room = frame.get('room')
        require(type(room) is str and room in self._rooms, "This conversation is outside the link.")
        if kind == 'EVENT':
            require(frame.keys() == {'type', 'room', 'event'})
            self._store(room, frame['event'], incoming=True)
            return
        require(kind in ('HAVE', 'WANT') and frame.keys() == {'type', 'room', 'ids'})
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
