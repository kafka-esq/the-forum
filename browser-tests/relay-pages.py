"""Optional long relay trial. Build dist/web first.

Use two private browser profiles and the loopback service. Generate the
backlog by submitting the real composer while Chromium is offline.
"""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

import meet
import relay
from client import post
from meet import first

BACKLOG = [f'Offline screening note {n:03d}' for n in range(1, 261)]
REPLY = 'All the screening notes arrived. Shall we meet at seven?'


def history(page, texts):
    bubbles = page.locator('#messages .bubble')
    expect(bubbles).to_have_count(len(texts), timeout=120000)
    expect(bubbles).to_have_text(texts)


def trial(pw, folder, base):
    with relay.profiles(pw, folder, base) as (a, b, seen):
        chat, board, _, public = relay.start(a, b, seen, base)
        texts = [relay.OPENING, *BACKLOG]
        a.context.set_offline(True)
        for text in BACKLOG:
            post(a, text)
        a.reload()
        first.open_room(a, chat)
        history(a, texts)
        expect(b.locator('#messages .bubble')).to_have_count(0)
        assert meet.saved_events(a, chat) == [len(texts), 0]
        assert meet.saved_events(b, chat) == [1, 0]  # The reader's separate board topic.
        assert not any(seen)
        a.context.set_offline(False)
        print('PASS 260 UI posts written offline and restored alongside the opening message')

        relay.connect(a, b, seen, base, chat, [len(texts), 1])
        history(b, texts)
        print('PASS all 261 chat messages arrived once in order after mutual approval')

        post(b, REPLY)
        expect(a.locator('#messages .bubble').last).to_have_text(REPLY, timeout=12000)
        for page, requests in zip((a, b), seen):
            history(page, [*texts, REPLY])
            first.open_room(page, board)
            expect(page.locator('.topic h3')).to_have_text(relay.TOPIC, timeout=12000)
            assert meet.saved_events(page, chat) == [len(texts)+2, 0]
            relay.inspect(requests, base, [chat, board, *public, 'Offline screening note', REPLY])
        print('PASS live reverse reply and separate board topic saved by both peers')


if __name__ == '__main__':
    with patch.dict(os.environ, FORUM_RELAY='1'), meet.service() as base:
        with TemporaryDirectory() as folder, sync_playwright() as pw:
            trial(pw, Path(folder), base)
