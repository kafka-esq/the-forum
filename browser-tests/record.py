"""Check a single group post locally in two clients. Optional Linux executable."""
import base64
import json
import os
from pathlib import Path
import tempfile

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from playwright.sync_api import sync_playwright, expect

from desktop import demo, local_ports, open_tab, room, send

ROOT = Path(__file__).resolve().parent.parent
MESSAGE = 'Use the east ramp.\n<sample> déjà vu \u202e end'


def choose(page, raw):
    page.set_input_files('#record-file', {'name': 'Post.json', 'mimeType': 'application/json', 'buffer': raw})


def check(page, raw, group):
    choose(page, raw)
    expect(page.locator('#record-valid')).to_be_focused()
    expect(page.locator('#record-text')).not_to_be_visible()
    if group:
        expect(page.locator('#record-result')).to_contain_text('current group history')
    else:
        expect(page.locator('#record-result')).to_contain_text('cannot establish')
    page.get_by_text('Show signed text', exact=True).click()
    expect(page.locator('#record-text')).to_have_text(MESSAGE.replace('\u202e', '⟦U+202E⟧'))
    assert page.locator('#record-text sample').count() == 0
    page.get_by_text('Post details', exact=True).click()
    assert page.locator('#sheet').evaluate('el=>el.scrollWidth<=el.clientWidth')
    page.keyboard.press('Escape')
    expect(page.locator('#record-result')).to_have_count(0)


def run(browser, root):
    errors = []
    with demo(root, local_ports()) as urls:
        first, second = [open_tab(browser, url, errors) for url in urls[:2]]
        for page in (first, second):
            room(page, 'runs')
        send(first, MESSAGE)
        expect(second.locator('#messages')).to_contain_text('Use the east ramp.')
        second.click('#messages [data-act=post-actions]')
        second.click('[data-act=record]')
        with second.expect_download() as item:
            second.click('[data-act=record-download]')
        raw = item.value.path().read_bytes()
        event = json.loads(raw)['event']
        body = ['relay.post.v1', event['room'], event['author'], event['time'], event['parent'], event['content']]
        signing_key = Ed25519PublicKey.from_public_bytes(base64.urlsafe_b64decode(event['author'] + '=='))
        signing_key.verify(base64.urlsafe_b64decode(event['signature'] + '=='),
                           json.dumps(body, ensure_ascii=False, separators=(',', ':')).encode())
        assert event['content'] == MESSAGE
        # Native sharing is simulated. The stub receives one file only on
        # explicit confirmation, and never invokes an external application.
        second.evaluate("""()=>{
            window.shared = [];
            window.tryShare = 'cancel';
            Object.defineProperty(navigator,'canShare',{value:({files})=>
              files.length===1&&files[0].type==='application/json'&&files[0].name==='The-Forum-Post.json'});
            Object.defineProperty(navigator,'share',{value:async data=>{
              if (Object.keys(data).length!==1||!navigator.canShare(data))throw Error();
              if (window.tryShare==='cancel')throw new DOMException('Cancelled','AbortError');
              if (window.tryShare==='fail')throw Error();
              window.shared.push(await data.files[0].text());
            }});
        }""")
        second.click('#messages [data-act=post-actions]')
        second.click('[data-act=record]')
        share = second.locator('[data-act=record-share]')
        expect(share).to_be_visible()
        assert second.evaluate('shared') == []
        share.press('Enter')
        expect(second.locator('#problem')).to_be_hidden()
        expect(second.locator('[data-act=record-download]')).to_be_visible()
        second.evaluate('window.tryShare="fail"')
        share.click()
        expect(second.locator('#problem')).to_be_visible()
        assert second.evaluate('shared') == []
        second.evaluate('window.tryShare="accept"')
        share.click()
        expect(second.locator('#sheet')).to_be_hidden()
        assert second.evaluate('shared') == [raw.decode()]
        print('PASS simulated file sharing, cancellation, failure and explicit single-file success')
        second.click('#me [aria-label=Settings]')
        second.click('[data-act=check-record]')
        check(second, raw, True)
        print('PASS signed post checked independently in Python and the original group')
        for page in (first, second):
            page.context.close()
    # Start an unrelated profile with no running computer or network.
    ctx = browser.new_context(offline=True, viewport={'width': 320, 'height': 746})
    page = ctx.new_page()
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.goto((ROOT/'Common-Room-Client.html').as_uri())
    expect(page.locator('#nickname')).to_be_visible()
    requests = []
    page.on('request', lambda req: requests.append(req.resource_type))
    before = page.evaluate('JSON.stringify([localStorage,sessionStorage])')
    page.locator('[data-act=check-record]').press('Enter')
    expect(page.locator('#record-file')).to_be_focused()
    assert page.locator('#sheet').evaluate('el=>el.scrollWidth<=el.clientWidth')
    for bad in [raw.replace(b'ramp', b'gate'), raw.replace(b'"event":', b'"name":"Mira","event":'),
                raw + raw, b'not a post', bytes(16385)]:
        choose(page, bad)
        expect(page.locator('#problem')).to_be_visible()
        expect(page.locator('#record-file')).to_have_value('')
        expect(page.locator('#record-result')).to_have_count(0)
        assert 'east' not in page.locator('#sheet').inner_text()
    check(page, raw, False)
    assert before == page.evaluate('JSON.stringify([localStorage,sessionStorage])')
    assert page.locator('#nickname').is_visible()
    assert not requests and not errors, 'Unexpected request or script error during review'
    ctx.close()
    print('PASS offline file review before signup, no network requests, no browser storage changes, rejected edits and ambiguous files')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as root, sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        try:
            run(browser, root)
        finally:
            browser.close()
