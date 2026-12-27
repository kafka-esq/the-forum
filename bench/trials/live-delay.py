"""Time a live chat between two disposable 2.22.4 Chromium profiles.

Both test profiles grant one small post to each other in the experiment.
This measures the number of exchanges saved under that assumption.
There is no negotiation in this fixture. Never use this as a client.
"""
from importlib import import_module
from pathlib import Path
from shutil import copytree
import sys
from tempfile import TemporaryDirectory
from time import monotonic
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

if not __debug__ or len(sys.argv) > 2:
    raise SystemExit('Use python3 -Bu bench/trials/live-delay.py [DELAY_MS]')
delay = int(sys.argv[1]) if len(sys.argv) == 2 else 450
assert 0 <= delay <= 1000
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'browser-tests'))
import meet
import relay
from client import WEB, post
from meet import cold, first

live = import_module('first-live')


def change(source, before, after):
    assert source.count(before) == 1, 'The fixture changed. Review the experiment.'
    return source.replace(before, after)


def one_post(html):
    # Only the posting tab may use its one test allowance. A journal load,
    # imported file, other tab, board post or different author cannot use it.
    html = change(html, 'async function refresh(){', 'async function refresh(trialPost){')
    html = change(html, 'if(added)broadcast();\n    try{await refresh();}',
                  'if(added)broadcast();\n    try{await refresh(localPost);}')
    return change(html,
        "try{links.get(row.peer)?.emit({type:'HAVE',room:event.room,ids:[event.id]});}catch{}",
        """try{
          const link=links.get(row.peer);
          if(link?.inventory && link===trialLink && trialPost?.id===event.id &&
             event.author===own.id && event.room===entry.pair.chat.id &&
             encode(event).length<=2048){
            trialLink=null;
            performance.mark('trial-used');
            link.emit({type:'EVENT',room:event.room,event});
          }else{
            if(trialPost?.id===event.id)performance.mark('trial-ordinary');
            link?.emit({type:'HAVE',room:event.room,ids:[event.id]});
          }
        }catch{}""")


def exercise(browser, folder, early):
    web = folder / 'web'
    copytree(WEB, web)
    index = web / 'index.html'
    if early:
        html = one_post(index.read_text(encoding='utf-8'))
        # The temporary clients are the only callers. Neither test allowance
        # exists until both approvals and the initial sync have completed.
        html = change(html, 'const pendingPosts=new Set();',
                      'const pendingPosts=new Set();let trialLink=null;'
                      'window.addEventListener("trial-grant",()=>{'
                      'if(links.size!==1)throw Error();trialLink=[...links.values()][0];'
                      '},{once:true});')
        index.write_text(html, encoding='utf-8')
    proxy = change(live.PROXY, '}, (req,res)=>{', '}, async (req,res)=>{')
    proxy = change(proxy, '  const upstream=request',
                   "  if(req.method==='POST')await new Promise(r=>setTimeout(r," + str(delay) + "));"
                   "if(req.destroyed||res.destroyed)return;const upstream=request")
    with (patch.object(live, 'WEB', web), patch.object(live, 'PROXY', proxy),
          live.site(folder) as (base, pin), live.cards.profiles(browser, folder, pin) as (a, b)):
        seen = [meet.observe(page, base) for page in (a, b)]
        a.goto(base)
        a.wait_for_function('navigator.serviceWorker.controller !== null')
        first.register(a, first.HOST)
        invite, code = live.link(a, base, '#layout')
        first.welcome(b, base, invite.split('#join=')[1])
        first.register(b, first.GUEST)
        live.cards.approve(b, code)
        reply, other = live.link(b, base, '#sheet')
        a.goto(reply)
        live.cards.approve(a, other)
        room = a.locator(cold.CURRENT).get_attribute('data-key')
        assert room and b.locator(cold.CURRENT).get_attribute('data-key') == room
        assert not any(seen)
        a.wait_for_function('Date.now() % 300000 < 292000')
        for page in a, b:
            first.enter(page, live.LIVE)
        meet.approve(a, b, room, None, lambda: None)
        a.wait_for_timeout(2000 + 4 * delay)
        if early:
            for page in a, b:
                page.evaluate('window.dispatchEvent(new Event("trial-grant"))')
        start = tuple(map(len, seen))
        sent = monotonic()
        post(a, relay.OPENING)
        expect(b.locator('.bubble')).to_have_text(relay.OPENING, timeout=15000)
        shown = monotonic()
        post(b, relay.ANSWER)
        expect(a.locator('.bubble')).to_have_text([relay.OPENING, relay.ANSWER], timeout=15000)
        answered = monotonic()
        for page, requests in zip((a, b), seen):
            expect(page.locator('#messages .copy-state')).to_have_text('Another copy reported', timeout=15000)
            assert meet.saved_events(page, room) == [2, 0]
            if early:
                assert page.evaluate('performance.getEntriesByName("trial-used").length') == 1
            relay.inspect(requests, base, [*cold.public_ids(page), room, invite, reply])
        counts = tuple(len(requests) - count for requests, count in zip(seen, start))
        if early:
            # The next post must go back to announcing the ID and waiting for
            # a request. Check storage and both reports again outside timing.
            post(a, relay.PLAN)
            expect(b.locator('.bubble')).to_have_text(
                [relay.OPENING, relay.ANSWER, relay.PLAN], timeout=15000)
            expect(a.locator('#messages .copy-state')).to_have_text(
                ['Another copy reported'] * 2, timeout=15000)
            assert a.evaluate('performance.getEntriesByName("trial-used").length') == 1
            assert a.evaluate('performance.getEntriesByName("trial-ordinary").length') == 1
            assert all(meet.saved_events(p, room) == [3, 0] for p in (a, b))
        print('PASS', 'one allowance' if early else 'regular', 'POSTs', counts,
              f'first {shown-sent:.2f}s reply {answered-shown:.2f}s both {answered-sent:.2f}s')


with sync_playwright() as pw:
    for variant in (False, True, True, False):
        with TemporaryDirectory() as root:
            exercise(pw.chromium, Path(root), variant)
