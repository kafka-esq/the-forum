"""Run after node packaging/build-web.mjs. Exercise interrupted shell upgrades
in Chromium on one unchanged origin. Fixtures are served entirely from memory."""
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
import os
from pathlib import Path
import re
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
STAMP = re.compile(r"^const release = '([^']+)';\nconst files = (\[.*\]);$", re.M)


def shells(folder, variant):
    worker = (folder / 'sw.js').read_text()
    release, raw = STAMP.search(worker).groups()
    names = [s[2:] for s in json.loads(raw) if s != './']
    template = STAMP.sub('/* generated shell */', worker)
    copies = []
    for marker in ('', 'B'):
        page = {name: (folder / name).read_bytes() for name in names}
        if marker:
            page['index.html'] = page['index.html'].replace(b'</title>', b' B</title>', 1)
        manifest = [[name, sha256(page[name]).hexdigest()] for name in names]
        checksum = sha256(json.dumps([template, manifest], ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()
        key = variant + '-' + checksum
        if not marker:
            assert key == release, 'Stale shell. Run node packaging/build-web.mjs.'
        page['sw.js'] = worker.replace(release, key).encode()
        page[''] = page['index.html']
        copies.append((page, key))
    assert copies[0][1] != copies[1][1]
    return copies


class App(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        try:
            self.serve_asset()
        except (BrokenPipeError, ConnectionResetError):
            # A rejected addAll batch can cancel its remaining in-flight requests.
            pass

    def serve_asset(self):
        scope, _, name = urlsplit(self.path).path.lstrip('/').partition('/')
        files, broken = self.server.sites.get(scope, ({}, False))
        if name not in files:
            return self.send_error(404)
        if broken and name == 'icon-512.png':
            return self.send_error(503)
        self.send_response(200)
        self.send_header('Content-Type', mimetypes.guess_type(name or 'index.html')[0] or 'application/octet-stream')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(files[name])))
        self.end_headers()
        self.wfile.write(files[name])


UPDATE = """async () => {
    const r = await navigator.serviceWorker.getRegistration();
    const result = new Promise(resolve => {
      const timer = setTimeout(() => resolve('timeout'), 12000);
      r.addEventListener('updatefound', () => {
        const worker = r.installing;
        function check(){
          if (worker.state==='redundant' || worker.state==='activated') {
            clearTimeout(timer);
            resolve(worker.state);
          }
        }
        worker.addEventListener('statechange',check);
        check();
      }, {once:true});
    });
    await r.update();
    return result;
}"""


def case(server, ctx, folder, variant):
    (a, old), (b, new) = shells(folder, variant)
    server.sites[variant] = (a, False)
    url = 'http://127.0.0.1:%d/%s/' % (server.server_port, variant)
    prefix = 'common-room-shell:' + url + ':'
    page = ctx.new_page()
    page.set_default_timeout(12000)
    page.goto(url)
    page.wait_for_function("navigator.serviceWorker.controller?.state==='activated'")
    title = page.title()
    other = 'other-' + variant
    page.evaluate("""async name=>{
        await (await caches.open(name)).put('./sentinel',new Response('survives'));
        await new Promise((resolve,reject)=>{
          const q=indexedDB.open(name);
          q.onupgradeneeded=()=>q.result.createObjectStore('settings').put('kept','id');
          q.onsuccess=()=>{q.result.close();resolve()};
          q.onerror=()=>reject(q.error);
        });
    }""", other)
    original = set(page.evaluate('caches.keys()'))
    assert prefix + old in original

    server.sites[variant] = (b, True)
    assert page.evaluate(UPDATE) == 'redundant'
    assert prefix + old in page.evaluate('caches.keys()')
    ctx.set_offline(True)
    page.reload()
    assert page.title() == title
    page.wait_for_selector('#unlock-peer' if variant == 'desktop' else '#nickname')
    ctx.set_offline(False)
    server.sites[variant] = (b, False)
    assert page.evaluate(UPDATE) == 'activated'
    page.wait_for_function("""async()=>{
      const r=await navigator.serviceWorker.getRegistration();
      return r.active?.state==='activated' && navigator.serviceWorker.controller===r.active;
    }""")
    assert set(page.evaluate('caches.keys()')) == original - {prefix + old} | {prefix + new}
    ctx.set_offline(True)
    page.reload()
    assert page.title() == title + ' B'
    page.wait_for_selector('#unlock-peer' if variant == 'desktop' else '#nickname')
    assert page.evaluate("""async name=>{
      if(await (await (await caches.open(name)).match('./sentinel')).text()!=='survives')return false;
      return new Promise(resolve=>{
        const q=indexedDB.open(name);
        q.onupgradeneeded=()=>resolve(false);
        q.onsuccess=()=>{
          const read=q.result.transaction('settings').objectStore('settings').get('id');
          read.onsuccess=()=>{q.result.close();resolve(read.result==='kept')};
        };
      });
    }""", other)
    ctx.set_offline(False)
    page.close()
    print('PASS', variant, 'rejected incomplete release, kept prior offline UI, retried successfully and preserved unrelated storage')


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), App) as server, sync_playwright() as p:
        server.sites = {}
        Thread(target=server.serve_forever, daemon=True).start()
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        try:
            context = browser.new_context()
            case(server, context, ROOT, 'desktop')
            case(server, context, ROOT / 'dist' / 'web', 'browser')
        finally:
            browser.close()
            server.shutdown()
