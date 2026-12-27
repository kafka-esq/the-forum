"""Hand off signed public test replies between CI runners. No accounts or network.

Run 'emit ubuntu_chromium' etc. in each desktop job. The Linux 'collect' job
reads the five outputs as environment variables. Only synthetic posts cross
jobs. The roster here is a fixture, not a test of invitations or peer identity.
"""
import base64
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
SAMPLES = ('ubuntu_chromium', 'ubuntu_firefox', 'ubuntu_webkit', 'windows_chromium', 'macos_chromium')
# One signed topic, with its private key discarded. Replies share a timestamp.
TOPIC = dict(id='5S1yHA_C7IFoWdmTPCuU41VTRHw64psqdgGeJKPUKxc',
             room='vu1WnmSgAvuRbAwFwZ0qZW3T9ZChj7tXafHGrlB5mt0',
             author='wda-n_6YxJAUZQp3FdLl7LNKMLeHE0bQ9IQ9ZPnr65s',
             time=1735689600000, parent=None, content='Where should we meet?',
             signature='FTfAlnB_zT2yzjsqFVigfurd8zlGq7Ut-Yfj7-yDgZOG44cz8i4IZCK9sChbGf4y1wfjgz0iFPP8wpvxiI8pDQ')


def reply(sample):
    return dict(room=TOPIC['room'], parent=TOPIC['id'], time=TOPIC['time'] + 1,
                content=f'Au café ☕\n📍 {sample}')


def public(sample, post):
    if (post.keys() != TOPIC.keys() or any(post[k] != v for k, v in reply(sample).items())
            or any(not isinstance(post[k], str) for k in ('author', 'id', 'signature'))):
        raise ValueError(f'Unexpected public post for {sample}')
    return post


def emit(sample):
    from playwright.sync_api import sync_playwright

    host, engine = sample.split('_')
    if host != {'linux': 'ubuntu', 'darwin': 'macos', 'win32': 'windows'}[sys.platform]:
        raise ValueError('Wrong host for sample')
    origin = 'https://forum.invalid/'

    def local(route):
        if route.request.url == origin:
            route.fulfill(content_type='text/html', body='<!doctype html><title>Forum trial</title>')
        elif route.request.url == origin + 'core.mjs':
            route.fulfill(content_type='text/javascript', path=ROOT/'src/core.mjs')
        else:
            route.abort()

    executable = os.getenv('CHROMIUM') if sample == 'ubuntu_chromium' else None
    with sync_playwright() as playwright:
        browser = getattr(playwright, engine).launch(executable_path=executable)
        page = browser.new_page(service_workers='block')
        page.route('**/*', local)
        page.goto(origin)
        post = page.evaluate("""async ({room, content, parent, time}) => {
            const {newIdentity, signPost, verifyPost} = await import(location.origin + '/core.mjs');
            const message = await signPost(await newIdentity(), room, content, parent, time);
            return verifyPost(message);
        }""", reply(sample))
        browser.close()
    data = json.dumps(public(sample, post), ensure_ascii=False, separators=(',', ':')).encode()
    encoded = base64.urlsafe_b64encode(data).rstrip(b'=').decode('ascii')
    with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='ascii') as output:
        print(f'{sample}={encoded}', file=output)
    print('PASS signed a synthetic public reply in', sample)


def collect():
    sys.path.insert(0, str(ROOT/'interop'))
    from live_sync import Sync
    from mail import decode, wire
    from pocket import ordered_posts, parse, require, validate_post

    replies = []
    for sample in SAMPLES:
        value = os.environ.get(sample, '')
        require(0 < len(value) < 1024, f'Missing or oversized sample from {sample}')
        replies.append(public(sample, parse(decode(value))))
    members = {e['author'] for e in [TOPIC, *replies]}
    require(len(members) == len(SAMPLES) + 1, 'Expected independent test identities.')
    saved = []
    room = TOPIC['room']

    def commit(event):
        validate_post(event, [room], members)
        saved.append(event)

    link = Sync(TOPIC['id'], {room: []}, lambda frame: None, lambda: None, commit, scope=room)
    link.approve()
    link.receive(dict(type='READY', binding=TOPIC['id'], room=room))
    for event in [*replies, *reversed(replies), TOPIC, TOPIC]:
        link.receive(dict(type='EVENT', room=room, event=event))
    require(saved == [*replies, TOPIC], 'Python failed to retain each post exactly once.')
    expected = ordered_posts(saved)
    # Feed the JavaScript peer the opposite order, again with the topic last.
    subprocess.run(['node', '--input-type=module', '-e', CHECK], check=True, cwd=ROOT,
                   input=wire(dict(topic=TOPIC, replies=replies, expected=expected)))
    print('PASS Python and JavaScript verified five browser replies, ignored duplicates and agreed on order')
    print('PASS the late topic reunited all five replies in one thread')


CHECK = """
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPeer, newIdentity, conversationThreads } from './src/core.mjs';
const {topic, replies, expected} = JSON.parse(readFileSync(0, 'utf8'));
const identity = await newIdentity(), room = topic.room;
const members = [identity.id, ...expected.map(e => e.author)];
const peer = await createPeer({identity, rooms:[{id:room, members}], send:()=>{}});
for (const event of [...replies.toReversed(), ...replies, topic, topic])
  assert.ok(await peer.receive(event.author, {type:'EVENT', room, event}));
assert.deepEqual(peer.events(room), expected);
const threads = conversationThreads(room, peer.events(room));
assert.equal(threads.length, 1);
assert.deepEqual(threads[0].root, topic);
assert.deepEqual(threads[0].replies, expected.slice(1).map(event => ({event, depth:1})));
"""


if __name__ == '__main__':
    if sys.argv[1:] == ['collect']:
        collect()
    elif len(sys.argv) == 3 and sys.argv[1] == 'emit' and sys.argv[2] in SAMPLES:
        emit(sys.argv[2])
    else:
        sys.exit('Use collect or emit followed by one of ' + ', '.join(SAMPLES))
