"""A separate Python client for browser conversations. See interop/live.md."""
import os
from pathlib import Path
import re
import secrets
import select
import sys
import time

from cryptography.exceptions import InvalidSignature, UnsupportedAlgorithm

import live_groups
import live_group_ui
from direct_wire import issue, read, comparison
from live_rtc import Channel
from live_store import create, install, now, unlocked
from live_sync import Sync
from mail import verify, wire
from pocket import CARD, Refuse, display, label, load, parse, require, signed_code, unpack
from travel import Group, PrivateParser, public_card, read_backup, recovery_key, validate


def invitation(text):
    """Accept a raw code or the local fragment of a link. Never follow a supplied URL."""
    require(type(text) is str and len(text) <= 34816)
    if text.startswith('https://') and '#join=' in text:
        text = text.partition('#join=')[2]
    require(text.startswith('CR2.') and len(text) <= 32768, 'Paste a complete live connection code.')
    return text


def code_input(first):
    text = input('Paste their reply > ' if first else 'Paste their invitation > ')
    if text == 'file':
        path = Path(input('Path to the connection file > ')).expanduser()
        return invitation(load(path, 34816).decode('utf-8').strip())
    require(len(text.encode()) < 4000,
            'This code may have been cut off. Type file at the next invitation prompt.')
    return invitation(text)


SAVED = 'Saved on this device. Delivery is unknown. No need to post again.'


class LinkLost(Refuse):
    """Only a failed transport operation can switch an open conversation offline."""
    def __init__(self, saved=None):
        self.saved = saved
        super().__init__(SAVED if saved is not None else 'Connection ended. Reopen to reconnect.')


def _transport(operation, *args):
    # Keep verification, protocol and profile I/O outside this boundary.
    try:
        result = operation(*args)
    except (Refuse, OSError):
        raise LinkLost() from None
    if result is False:
        raise LinkLost()
    return result


class Session:
    """No contact creation or message exchange before both approvals."""

    def __init__(self, store, channel, expected=None, scope='', notify=lambda event: None, *,
                 groups=False, membership=False):
        require(type(groups) is bool and type(membership) is bool and not (groups and membership))
        require(not (groups or membership) or (not scope and expected in store.people),
                'Choose a saved contact to exchange group invitations.')
        self.share_groups = groups
        self.membership = live_groups.RelayMembership(store, expected) if membership else None
        self.group_notice = lambda room: None
        self.store, self.channel = store, channel
        self.expected, self.scope, self.notify = expected, scope, notify
        self.pending = self.sync = self.contact = None
        self.closed = False

    def close(self, *, quit=False):
        if self.closed:
            return
        self.closed = True
        end = self.sync.end_frame() if quit and self.sync else None
        if end:
            self.channel.close(end)
        else:
            self.channel.close()

    def offer(self):
        require(not self.closed and not self.pending and not self.sync and not self.membership)
        self.pending = issue(self.store.profile, self.store.signer,
                             self.channel.describe(), scope=self.scope)
        return self.pending['code']

    def respond(self, code, review):
        require(not self.closed and not self.sync and not self.membership)
        remote = read(invitation(code), self.pending, self.scope)
        profile = remote['profile']
        contact = self.store.contact(profile, self.expected, self.scope)
        # Review the sender before setting any remote description.
        require(review(public_card(profile)), 'Connection cancelled.')
        require(remote['expires'] > now(), 'The invitation expired.')
        if self.pending:
            self.channel.accept(remote['sdp'])
            answer = remote
        else:
            answer = issue(self.store.profile, self.store.signer, self.channel.describe(remote['sdp']),
                           offer=remote, scope=self.scope)
        self.binding, self.expires = answer['digest'], answer['expires']
        self._prepare(contact, profile)
        if not self.pending:
            return answer['code']

    def relay(self):
        """Open the chosen route only for an existing contact or active group."""
        require(self.expected and not self.closed and not self.pending and not self.sync and not self.share_groups,
                'Choose an existing conversation first.')
        if self.scope:
            group = self.store.rooms.get(self.scope)
            require(isinstance(group, Group) and self.expected in group.members,
                    'Choose a member of this active group.')
            peer = group.members[self.expected]
        else:
            require(self.expected in self.store.people, 'Choose a saved contact.')
            peer = self.store.people[self.expected].peer
        profile = dict(zip(('id', 'name', 'box', 'proof'), peer[1:]))
        contact = self.store.contact(profile, self.expected, self.scope)
        self.expires = now() + 900_000
        try:
            self.binding = self.channel.start(self.store.owner, peer, self.store.secret, self.scope)
            self._prepare(contact, profile, paged=True)
        except BaseException:
            self.close()
            raise

    def _prepare(self, contact, profile, paged=False):
        self.contact = contact
        allowed = [self.scope] if self.scope else contact.rooms.values()
        rooms = {r: [e for e in contact.posts if e['room'] == r] for r in allowed}

        def attach():
            self.store.contact(profile, self.expected, self.scope)
            self.store.attach(contact, profile)

        def receive(event):
            if event['room'] in rooms:
                if self.store.add(contact, event):
                    self.notify(event)
            else:
                group = self.store.rooms.get(event['room'])
                require(self.sync.groups and isinstance(group, Group) and
                        group.members.get(contact.other) == contact.peer)
                if self.store.add(group, event):
                    self.group_notice(group.room)

        consent = {}
        if self.share_groups:
            consent = dict(group_states=self._visible_groups, on_group=self._accept_group)
        elif self.membership:
            consent = dict(membership=True, group_states=self.membership.states,
                           on_group=lambda state: self.membership.receive(state, self.group_notice))
        self.sync = Sync(self.binding, rooms, lambda frame: _transport(self.channel.send, wire(frame).decode()),
                         attach, receive, self.scope, paged=paged, **consent)

    def _visible_groups(self, selected):
        self.store.verify_current()
        for room, _, _, posts in self.store.data[6]:
            if selected is None or room == selected:
                state = live_groups.visible(self.store, room, self.expected)
                if state:
                    yield state, posts if isinstance(self.store.rooms.get(room), Group) else None

    def _accept_group(self, state):
        if live_groups.accept(self.store, self.expected, state):
            self.group_notice(state['id'])
            return True
        return False

    def decide(self, room, action):
        require(not self.closed and self.sync and self.sync.active and (self.sync.groups or self.sync.membership))
        if self.sync.membership:
            require(self.membership.available(self.expected, room),
                    'This connection has handled eight invitations. Reconnect or use a membership file.')
        require(action in ('introduce', 'join') and any(
            row[0] == room and row[1] and row[1]['creator'] == self.expected for row in self.store.data[6]))
        live_groups.decide(self.store, room, action)
        self.sync.changed(room, joined=action == 'join')
        self.group_notice(room)

    def compare(self):
        require(not self.closed and self.sync)
        deadline = time.monotonic() + 45
        while not self.channel.opened():
            require(self.expires > now() and time.monotonic() < deadline,
                    'No connection. Check your private Wi-Fi and try again.')
            time.sleep(0.04)
        require(self.expires > now(), 'The invitation expired.')
        return comparison(self.binding)

    def approve(self, text):
        require(not self.closed and self.sync and self.channel.opened())
        if text.strip().upper() != comparison(self.binding) or self.expires <= now():
            self.close()
            raise Refuse('The codes did not match or expired. Start over.')
        # Drain anything that arrived before local approval under that policy.
        self.poll()
        self.sync.approve()

    def poll(self):
        require(not self.closed and self.sync)
        try:
            if not self.sync.active:
                require(self.expires > now(), 'The connection request expired.')
            pending = _transport(self.channel.poll)
            if pending and (self.share_groups or self.membership):
                self.store.verify_current()
            for raw in pending:
                require(isinstance(raw, str) and len(raw.encode()) <= 49152)
                if self.sync.receive(parse(raw.encode())) == 'END':
                    raise LinkLost()
            self.sync.tick()
        except Exception:
            self.close()
            raise

    def post(self, room, content, parent=None):
        require(not self.closed and self.sync and self.sync.active)
        try:
            event = self.store.write(self.contact, room, content, parent)
        except Exception:
            # A failed commit can leave uncommitted changes in memory.
            self.close()
            raise
        try:
            self.sync.publish(event)
        except LinkLost:
            self.close()
            raise LinkLost(event) from None
        except Exception:
            self.close()
            raise Refuse(SAVED + ' Sync stopped. Reopen this profile to continue.') from None
        return event


def choose(title, options, *, retry=False):
    while True:
        print(title)
        for i, (name, _) in enumerate(options, 1):
            print(f'{i}. {name}')
        answer = input('Number or Enter to cancel > ').strip()
        if answer.isdecimal() and len(answer) <= 5 and 1 <= int(answer) <= len(options):
            return options[int(answer)-1][1]
        if not retry or not answer:
            raise Refuse('Cancelled.')
        print('Choose a number from the list or press Enter to cancel.')


def pick(store):
    options = [('Meet a new person', None)]
    for pair in store.people.values():
        options.append(('Chat and board with ' + label(pair.peer), pair))
    for group in store.rooms.values():
        if isinstance(group, Group):
            options.append(('Group only · ' + group.title(), group))
    options.append(('Exchange contact cards', 'cards'))
    options.append((live_group_ui.summary(store), 'manage'))
    return choose('Choose a conversation', options)


def review_card(store, text, *, include_saved=False):
    """Check a signed card locally. The link is never opened or used as a relay."""
    invalid = 'Paste a complete contact card or HTTPS card link.'
    require(type(text) is str and text.isascii() and 5 < len(text) < 4000, invalid)
    if text.startswith('https://'):
        from live_relay import site_origin
        page, marker, text = text.partition('#join=')
        host, _, path = page.removeprefix('https://').partition('/')
        require(marker and re.fullmatch(r'[\w.~/-]*', path) and '//' not in '/' + path
                and not any(part in ('.', '..') for part in path.split('/')), invalid)
        try:
            site_origin('https://' + host)
        except Refuse:
            raise Refuse(invalid) from None
    require(re.fullmatch(r'CRC2\.[\w-]+', text), invalid)
    card, signature = unpack(text.encode(), b'CRC2.', CARD)
    verify(card, card[1], signature)
    remote = dict(zip(('id', 'name', 'box', 'proof'), card[1:]))
    # A matching ID alone never selects an existing conversation.
    expected = card[1] if include_saved and card[1] in store.people else None
    contact = store.contact(remote, expected=expected)
    return contact, remote


def exchange_cards(store):
    store.verify_current()
    print('Send this signed contact card privately. It includes your name and public keys.')
    print(signed_code(b'CRC2.', store.owner, store.signer).decode('ascii'))
    print('Your comparison code', label(store.owner))
    print('You can paste a card code or an HTTPS contact link. Both are checked offline.')
    text = input('Paste their contact card, or Enter to finish > ').strip(' ')
    if not text:
        return None
    contact, remote = review_card(store, text, include_saved=True)
    if contact.other in store.people:
        print('This matches your saved contact', label(contact.peer))
        if input('Type open to choose how to continue, or Enter to cancel > ').strip(' ') != 'open':
            return None
        store.verify_current()
        return contact
    if any(p.peer[2].casefold() == remote['name'].casefold() for p in store.people.values()):
        print('Same name, different identity. Existing conversations will stay separate.')
    print('Check directly with', label(contact.peer))
    print('Ask them to read their own code to you by a trusted call or in person.')
    entered = input('Enter the five groups from their card, or Enter to cancel > ')
    require(entered.strip().upper() == comparison(contact.other),
            'Codes differ or approval was cancelled. Nothing saved.')
    store.attach(contact, remote)
    print('Saved contact', label(contact.peer))
    print('Ask them to check and save your card too. Nothing has been sent.')
    return contact


def target(store, contact, via_site=False, *, groups=False):
    if contact is None:
        role = choose('Who starts?', [('I will send the invitation', True), ('I have their invitation', False)])
        return None, '', role
    if isinstance(contact, Group):
        peer = choose('Choose one member. Only this group will sync.',
                      [(label(card), ident) for ident, card in contact.members.items() if ident != store.owner[1]])
        room = contact.room
    else:
        peer, room = contact.other, ''
    if groups:
        print('The other terminal chooses Connect and sync shared groups. A browser uses Connect together and text.')
    elif not via_site:
        print('Both choose Connect together in the same conversation. Use QR or text and open the text option.')
    return peer, room, store.owner[1] < peer


def exchange(session, first):
    print('Codes include your name and local network details. Share privately. Keep this terminal open.')
    if first:
        print('Send this invitation privately')
        print(session.offer())
    def review(card):
        print('Check this person', label(card))
        if not session.expected and any(p.peer[2].casefold() == card[2].casefold()
                                        for p in session.store.people.values()):
            print('Same name as a saved contact, different identity. Check their keys independently.')
        return input('Type connect to continue, or Enter to cancel > ').strip() == 'connect'
    print('For a long code, type file and open the file they shared.')
    result = session.respond(code_input(first), review)
    if result:
        print('Send this reply privately')
        print(result)
    confirm(session)


def confirm(session, via_site=False):
    print('Compare all five groups directly with the other person.')
    if session.share_groups:
        print('Sync your chat, board, group invitations and posts in groups you share with this person.')
    elif session.membership:
        print('Sync chat, board and pending group invitations and decisions with this contact. No group posts.')
    else:
        print('Only this group will sync.' if session.scope else 'Your chat and board will sync.')
    print(session.compare())
    prompt = 'Enter the five groups they read back, or press Enter to cancel > '
    if via_site:
        print(prompt, end='', flush=True)
        while not select.select([sys.stdin], [], [], 0.2)[0]:
            session.poll()
        text = input()
    else:
        text = input(prompt)
    session.approve(text)
    print('Waiting for both approvals. Press Ctrl+C to stop.')
    while not session.sync.active:
        require(now() < session.expires, 'The invitation expired.')
        session.poll()
        time.sleep(0.04)


def site_conversation(store, expected, scope, *, membership=False):
    from live_relay import Relay
    print('Use a private site you already trust. Never enter a personal invitation or key.')
    channel = Relay(input('Private site origin > '))
    print('Selected site', channel.origin)
    print('The site sees both network addresses, timing and traffic volume. It forwards encrypted messages.')
    if membership:
        print('Your chat and board will sync. If both agree, exchange pending group invitations and decisions '
              'with this contact for this connection only. No group posts.')
    else:
        print('Only this group will sync.' if scope else 'Your chat and board will sync.')
    require(input('Type connect to continue, or Enter to cancel > ').strip() == 'connect', 'Cancelled.')
    route = 'Connect via this site with group invitations' if membership else 'Connect via this site'
    print(f'Ask the other person to choose {route} now. Press Ctrl+C to cancel.', flush=True)
    session = Session(store, channel, expected, scope, membership=membership)
    try:
        session.relay()
        confirm(session, via_site=True)
        print('Via this site', channel.origin)
        conversation(store, session.contact, session)
    finally:
        session.close()


def conversation(store, contact, session=None):
    group = isinstance(contact, Group)
    rooms = {contact.kind: contact.room} if group else contact.rooms
    board = rooms.get('board')
    print('Group only · '+contact.title() if group else 'Chat and board with '+label(contact.peer))
    numbers = {}

    def show(event):
        author = event['author']
        card = store.owner if author == store.owner[1] else contact.members[author] if group else contact.peer
        sender = 'You' if card is store.owner else label(card)
        kind = 'Board' if event['room'] == board else 'Chat'
        parent = event['parent']
        target = '' if parent is None else ' reply to '+str(numbers.get(parent, 'earlier post'))
        print(f"#{numbers[event['id']]} {kind}{target} · {sender} · {display(event['content'])}", flush=True)

    def incoming(event):
        numbers[event['id']] = len(numbers) + 1
        show(event)

    def offline(saved):
        nonlocal session, shared
        if saved:
            print(SAVED)
        if shared:
            print('Reopen this profile to manage groups.')
        session, shared = None, False
        print('Connection ended. You can keep writing offline. Type /quit and reopen to reconnect.', flush=True)

    numbers.update((e['id'], i) for i, e in enumerate(contact.posts, 1))
    for event in contact.posts:
        show(event)
    shared = session and (session.sync.groups or session.sync.membership)
    if session:
        session.notify = incoming
        if shared:
            # Keep the contents, authors and reply numbers of group posts out
            # of this pair's transcript, even during a large initial transfer.
            seen = {}
            def notice(room):
                row = next(r for r in store.data[6] if r[0] == room)
                stage = live_groups.status(store, row)
                if seen.get(room) != stage:
                    seen[room] = stage
                    summary = live_group_ui.summary(store, contact.other, session)
                    print('Group update ·', summary, '· type /groups', flush=True)
                    if session.sync.membership and stage == 'active':
                        print('Everyone has joined. Reopen the conversation list and choose Group only '
                              'to read or post.', flush=True)
            session.group_notice = notice
            print(live_group_ui.summary(store, contact.other, session), '· type /groups')
        elif session.share_groups or session.membership:
            print('This connection supports only your private chat and board.')
    print('Connected. Keep both clients open.' if session else 'Offline. Messages stay here until a later connection.')
    if 'chat' in rooms:
        print('/chat message')
    if board:
        print('/post topic')
    print('/reply number message   /history   /quit', flush=True)
    posted = False
    while True:
        if session:
            try:
                session.poll()
            except LinkLost:
                # Even a successful announcement is no guarantee of delivery.
                offline(posted)
                continue
            if not select.select([sys.stdin], [], [], 0.08)[0]:
                continue
        line = sys.stdin.readline(8192)
        if not line or line == '/quit\n':
            if session and line:
                session.close(quit=True)
            return
        require(line.endswith('\n'), 'Incomplete line. Reopen this profile to continue.')
        if len(line.encode()) >= 4000:
            print('That line may have been cut off. Please send a shorter message.')
            continue
        command, _, text = line[:-1].partition(' ')
        if command == '/groups' and shared:
            live_group_ui.menu(store, choose, session)
            continue
        if command == '/history':
            for event in contact.posts:
                show(event)
            continue
        parent = None
        if command == '/reply':
            index, _, text = text.partition(' ')
            if len(index) <= 6 and index.isdecimal() and 1 <= int(index) <= len(contact.posts):
                event = contact.posts[int(index)-1]
                room, parent = event['room'], event['id']
            else:
                print('Use the number next to a post in this conversation.')
                continue
        elif command in ('/chat', '/post') and ('chat' if command == '/chat' else 'board') in rooms:
            room = rooms['chat' if command == '/chat' else 'board']
        else:
            print('Use a command above. To see earlier posts type /history.')
            continue
        if not text.strip() or len(text.encode('utf-16-le')) > 4000:
            print('Use a short nonblank message.')
            continue
        if not session:
            incoming(store.write(contact, room, text, parent))
            continue
        try:
            event = session.post(room, text, parent)
        except LinkLost as error:
            if error.saved is None:
                raise
            incoming(error.saved)
            offline(True)
        else:
            incoming(event)
            posted = True


def launch(pw):
    # A new blank browser supplies WebRTC only. Never navigate to a website.
    # Do not use a persistent profile or disable the Chromium sandbox.
    return pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), chromium_sandbox=True)


def install_profile(folder, data, key):
    try:
        install(folder, data, key)
    except FileExistsError:
        raise Refuse('Choose a new folder. Existing profiles stay untouched.') from None
    except OSError:
        if os.path.lexists(folder / 'profile.crb'):
            raise Refuse('Could not confirm the save. Keep the key and reopen this profile before retrying.') from None
        raise Refuse('Could not create the profile. Check available space and permissions, '
                     'then try again in an unused folder.') from None


def run(args):
    require(sys.stdin.isatty() and sys.stdout.isatty(), 'Use a private interactive terminal.')
    if args.action in ('init','import') and os.path.lexists(args.folder):
        raise Refuse('Choose a new folder. Existing profiles stay untouched.')
    if args.action == 'init':
        data, key = create(input('Choose a nickname > ')), secrets.token_bytes(32)
        print('Save this recovery key separately. It unlocks all conversations and your identity.')
        print(key.hex(' ', 4).upper())
        require(recovery_key() == key, 'Key did not match. Nothing was created.')
        install_profile(args.folder, data, key)
        print('Profile created. Clear terminal scrollback and keep the key private.')
        return
    if args.action == 'import':
        data, key = read_backup(args.backup)
        print('Importing', label(validate(data)[0]))
        require(input('Close the original client. Type import to keep only one active copy > ') == 'import',
                'Cancelled.')
        install_profile(args.folder, data, key)
        print('Imported. Keep the original backup private.')
        return
    with unlocked(args.folder) as store:
        print('Signed in as', label(store.owner))
        if args.action == 'groups':
            return live_group_ui.menu(store, choose, guided=True)
        contact = pick(store)
        if contact == 'manage':
            return live_group_ui.menu(store, choose)
        if contact == 'cards':
            contact = exchange_cards(store)
            if contact is None:
                return
        routes = [('Connect together', 'direct'), ('Work offline', 'offline'),
                  ('Connect via this site', 'site')]
        if contact and not isinstance(contact, Group):
            routes.append(('Connect and sync shared groups', 'groups'))
            routes.append(('Connect via this site with group invitations', 'membership'))
        route = choose('How would you like to continue?', routes) if contact else 'direct'
        if route == 'offline':
            return conversation(store, contact)
        site = route in ('site', 'membership')
        expected, scope, first = target(store, contact, via_site=site, groups=route == 'groups')
        if site:
            return site_conversation(store, expected, scope, membership=route == 'membership')
        from playwright.sync_api import sync_playwright
        with sync_playwright() as pw, launch(pw) as browser:
            page = browser.new_page()
            session = Session(store, Channel(page), expected, scope, groups=route == 'groups')
            try:
                exchange(session, first)
                conversation(store, session.contact, session)
            finally:
                session.close()


def main():
    parser = PrivateParser(description='Independent terminal client for Forum browser conversations.')
    sub = parser.add_subparsers(required=True, dest='action')
    for action, help_text in (('init', 'Create a profile'), ('import', 'Restore a profile from backup'),
                              ('open', 'Open a conversation or manage a group'),
                              ('groups', 'Manage group membership files offline')):
        task = sub.add_parser(action, help=help_text)
        task.add_argument('folder', type=Path)
        if action == 'import':
            task.add_argument('backup', type=Path)
    try:
        run(parser.parse_args())
    except (KeyboardInterrupt, EOFError):
        sys.exit('Closed.')
    except Refuse as error:
        sys.exit(str(error))
    except (InvalidSignature, UnsupportedAlgorithm, ValueError, RecursionError,
            KeyError, IndexError, AttributeError, TypeError, OverflowError):
        sys.exit('Could not verify the selected profile, code or post.')
    except OSError:
        sys.exit('Check the private folder, available space and file permissions. Reopen to check saved changes.')
    except ImportError:
        sys.exit('Install the client dependencies listed in interop/live.md.')
    except Exception:
        # Browser errors can include connection details or private data.
        sys.exit('Could not continue. Check Chromium and the private network, then reopen to check saved changes.')


if __name__ == '__main__':
    main()
