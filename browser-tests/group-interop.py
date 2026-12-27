"""Two disposable Python guests and the actual browser group implementation.

Run from the checkout with the same dependencies as browser-tests/interop.py.
Only the test transport is simulated. The browser and Python own separate
profiles, independently sign the consent records and exchange encrypted files.
"""
import ctypes as c
from http.server import ThreadingHTTPServer
import importlib.util
import os
from pathlib import Path
import secrets
import sys
from tempfile import TemporaryDirectory
from threading import Thread
import time

from playwright.sync_api import sync_playwright
from direct import launch_options, rejected
from pocket import Handler

interop = Path(__file__).resolve().parents[1] / 'interop'
sys.path.insert(0, str(interop))
from mail import decode, digest, encode, sodium, verify, wire

spec = importlib.util.spec_from_file_location('file_client', interop / 'pocket.py')
client = importlib.util.module_from_spec(spec)
spec.loader.exec_module(client)
TITLE = 'Édition 📰'
DOMAIN = 'common-room.pocket.group-update.v1'


def fields(p):
    return [p[k] for k in ('id', 'name', 'box', 'proof')]


def intro(room, host, person):
    return ['common-room.pocket.introduce.v1', room, host, TITLE, 'board', fields(person)]


def join(room, signer):
    return ['common-room.pocket.join.v1', room, signer]


def exercise(page, root):
    host = page.evaluate("p.register('River')")
    organizer = host['id']
    guests = [client.Profile(root / name, name) for name in ('Ash', 'Mira')]
    roster = {organizer: host}
    for guest in guests:
        profile = dict(zip(('id', 'name', 'box', 'proof'), guest.card[1:], strict=True))
        roster[guest.me] = profile
        page.evaluate("""async person=>{
            await p.add(person);
            window.groups ??= {};
            await p.attachSaved(person.id,person,frame=>{
                if(frame.type==='GROUP')groups[person.id]=structuredClone(frame.state);
                return true;
            },true);
        }""", profile)
    ids = [g.me for g in guests]
    room = page.evaluate("a=>p.newGroup(a[0],a[1],'board')", [ids, TITLE])
    ordered = [roster[ident] for ident in sorted(roster)]

    def receive(guest, state):
        assert page.evaluate("""a=>p.receive(a[0],{type:'GROUP',state:a[1]})""", [guest.me, state])

    for guest in guests:
        offer = page.evaluate('id=>groups[id]', guest.me)
        assert (offer['id'], offer['creator'], offer['name'], offer['format'], offer['nonce']) == (
            room, organizer, TITLE, 'board', '')
        assert [x['profile'] for x in offer['introductions']] == [host]
        verify(intro(room, organizer, host), organizer, offer['introductions'][0]['signature'])
        assert [j['id'] for j in offer['joins']] == [organizer]
        verify(join(room, organizer), organizer, offer['joins'][0]['signature'])
        person = roster[guest.me]
        sig = guest.signer.sign(wire(intro(room, organizer, person)))
        offer['introductions'].append(dict(profile=person, signature=encode(sig)))
        offer['introductions'].sort(key=lambda x: x['profile']['id'])
        receive(guest, offer)

    for guest in guests:
        complete = page.evaluate('id=>groups[id]', guest.me)
        assert [x['profile'] for x in complete['introductions']] == ordered
        decode(complete['nonce'], 32)
        assert room == digest(['common-room.pocket.group.v1', complete['nonce'], organizer,
                               TITLE, 'board', [fields(p) for p in ordered]])
        for record in complete['introductions']:
            p = record['profile']
            verify(['common-room.box.v1', p['id'], p['box']], p['id'], p['proof'])
            verify(intro(room, organizer, p), p['id'], record['signature'])
        for record in complete['joins']:
            assert record['id'] in roster
            verify(join(room, record['id']), record['id'], record['signature'])
        sig = guest.signer.sign(wire(join(room, guest.me)))
        complete['joins'].append(dict(id=guest.me, signature=encode(sig)))
        complete['joins'].sort(key=lambda j: j['id'])
        receive(guest, complete)
    assert page.evaluate("p.groups()[0].status") == 'active'
    print('PASS two Python guests independently verified the browser roster and joined a board')

    expected = [page.evaluate("id=>p.postGroup(id,'Qui peut vérifier les crédits ?')", room)]
    public = decode(host['box'], 32)
    for guest, text in zip(guests, ('Je peux.', 'Merci !')):
        data = page.evaluate('a=>p.packGroup(...a)', [room, guest.me]).encode()
        body, sig = client.unpack(data, b'CRG2.', DOMAIN)
        assert body[:3] == [DOMAIN, organizer, guest.me]
        verify(body, organizer, sig)
        cipher = decode(body[4])
        plain = c.create_string_buffer(len(cipher)-16)
        assert sodium.crypto_box_open_easy(plain, cipher, len(cipher), decode(body[3], 24),
                                           public, guest.secret) == 0
        domain, sender, recipient, group, events = client.parse(plain.raw)
        assert [domain, sender, recipient, group] == [DOMAIN, organizer, guest.me, room]
        assert events == expected
        for event in events:
            assert event['room'] == room and event['author'] in roster
            signed = ['relay.post.v1', room, event['author'], event['time'], event['parent'], event['content']]
            assert digest(signed) == event['id']
            verify(signed, event['author'], event['signature'])

        at = max(time.time_ns() // 1_000_000, events[-1]['time']+1)
        parent = events[0]['id']
        signed = ['relay.post.v1', room, guest.me, at, parent, text]
        expected.append(dict(room=room, author=guest.me, time=at, parent=parent, content=text,
                             id=digest(signed), signature=encode(guest.signer.sign(wire(signed)))))
        clear = wire([DOMAIN, guest.me, organizer, room, expected])
        nonce = secrets.token_bytes(24)
        encrypted = c.create_string_buffer(len(clear)+16)
        assert sodium.crypto_box_easy(encrypted, clear, len(clear), nonce, public, guest.secret) == 0
        packet = [DOMAIN, guest.me, organizer, encode(nonce), encode(encrypted.raw)]
        code = client.signed_code(b'CRG2.', packet, guest.signer).decode('ascii')
        assert page.evaluate('s=>p.unpackGroup(s)', code)['missing'] == 1
        for added in (1, 0):
            assert page.evaluate('s=>p.importGroup(s)', code)['added'] == added
    page.reload()
    page.wait_for_function('window.ready')
    assert page.evaluate('id=>p.groupEvents(id)', room) == expected
    print('PASS four browser/Python group files, two replies, three authors, replay and reload')

    # Fill one real update to the event limit. Its author can be offline
    # when the organizer passes one earlier signed reply to the other guest.
    writer, reader = guests
    batch = [expected[0]]
    for n in range(1999):
        at = expected[-1]['time'] + n + 1
        signed = ['relay.post.v1', room, writer.me, at, expected[0]['id'], f'Proof {n}']
        batch.append(dict(room=room, author=writer.me, time=at, parent=signed[4], content=signed[5],
                          id=digest(signed), signature=encode(writer.signer.sign(wire(signed)))))
    plain = wire([DOMAIN, writer.me, organizer, room, batch])
    nonce = secrets.token_bytes(24)
    cipher = c.create_string_buffer(len(plain)+16)
    assert sodium.crypto_box_easy(cipher, plain, len(plain), nonce, public, writer.secret) == 0
    body = [DOMAIN, writer.me, organizer, encode(nonce), encode(cipher.raw)]
    big = client.signed_code(b'CRG2.', body, writer.signer).decode('ascii')
    assert page.evaluate('s=>p.importGroup(s)', big)['added'] == 1999
    assert page.evaluate('r=>p.groupEvents(r).length', room) == 2002
    rejected(page, 'p.packGroup(...arg)', [room, reader.me], 'Too many posts')
    selected = batch[7]
    result = page.evaluate('a=>p.packPost(...a)', [room, selected['id'], reader.me])
    path = root / 'one.txt'
    path.write_bytes(result.encode('ascii'))
    sender, events = client.open_update(path, reader.me, {organizer: public}, reader.secret, room)
    assert sender == organizer and events == [selected] and len(result) < len(big) // 500
    print('PASS one earlier signed reply sent from 2,002 posts, preserving its author and parent ID')


if __name__ == '__main__':
    with TemporaryDirectory() as tmp, ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=launch_options)
        try:
            page = browser.new_page()
            page.goto('http://127.0.0.1:'+str(server.server_port))
            page.wait_for_function('window.ready')
            exercise(page, Path(tmp))
        finally:
            browser.close()
            server.shutdown()
