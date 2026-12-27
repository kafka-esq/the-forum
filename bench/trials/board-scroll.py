"""Compare board layout and reading position on synthetic discussions.

Pass one trusted volunteer checkout. Run with Playwright and Chromium.
No server, service worker, personal profile or changes to the client files.
"""
from importlib import import_module
import os
from pathlib import Path
from statistics import median
import sys

from playwright.sync_api import sync_playwright

if not __debug__ or len(sys.argv) != 2:
    raise SystemExit('Run with assertions enabled and one trusted trial checkout.')
root = Path(sys.argv[1]).resolve(strict=True)
sys.path.insert(0, str(root / 'browser-tests'))
harness = import_module('long-history').HARNESS
style = '#messages>.topic{content-visibility:auto;contain-intrinsic-block-size:auto 33rem}'
probe = r"""
window.observeBoard=async()=>{
  const tick=()=>new Promise(requestAnimationFrame);
  const log=document.getElementById('log');
  function middle() {
    const b=log.getBoundingClientRect();
    const found=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
    return found?.closest('.topic')?.id || null;
  }
  const scrolls=[];
  for(const percent of [5,20,45,90,75,12,30,56,77,97,99,10,88,70,44,11,0]){
    log.scrollTop=Math.round((log.scrollHeight-log.clientHeight)*(percent/100));
    await tick();
    const first=middle();
    await tick();await tick();await tick();
    scrolls.push([first,middle()]);
  }
  const jumps=[];
  for(const id of [3,1650,842,1901,17,1705,724,1999,102,1501,987,0]){
    showThread('board','board-'+id);
    await tick();await tick();await tick();
    const item=document.getElementById('post-board-'+id);
    const line=item.querySelector(':scope > .row,:scope > .topic-update')||item;
    const a=line.getBoundingClientRect(), b=log.getBoundingClientRect();
    const visible=a.height>1 && a.top<b.bottom && a.bottom>b.top;
    jumps.push(visible && document.activeElement===item);
  }
  return {scrolls,jumps};
};
"""


def run(browser, html, width, size, defer):
    page = browser.new_page(viewport={'width':width, 'height':844}, offline=True,
                            timezone_id='UTC', locale='en-US', service_workers='block')
    errors = []
    try:
        page.route('**/*', lambda route: route.abort())
        page.on('pageerror', lambda exc: errors.append(type(exc).__name__))
        page.set_content(html)
        page.wait_for_function('!!window.testUI', timeout=5000)
        page.evaluate("n=>document.documentElement.style.fontSize=n+'%'", size)
        if defer:
            page.add_style_tag(content=style)
        page.evaluate('testUI.setup(2000)')
        metrics = page.evaluate("testUI.once('switch-board')")
        checks = page.evaluate('observeBoard()')
        assert not errors and metrics['shown'] == 2000
        scrolls = checks['scrolls']
        assert len(scrolls) == 17 and len(checks['jumps']) == 12
        return (metrics['layout'], sum(a != b for a, b in scrolls),
                sum(None in pair for pair in scrolls), sum(checks['jumps']))
    finally:
        page.close()


def main():
    text = (root / 'Common-Room-Client.html').read_text()
    assert text.count('handle(boot);') == 1
    text = text.replace('handle(boot);', harness + '\n' + probe)
    with sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv('CHROMIUM')) as browser:
        print('Chromium', browser.version, 'offline practice board, 2,000 posts')
        for width, size in ((390,100), (320,175)):
            rows = {False:[], True:[]}
            for trial in range(4):
                for defer in ((True,False) if trial % 2 else (False,True)):
                    rows[defer].append(run(browser, text, width, size, defer))
            for defer, values in rows.items():
                layout, moves, empty, focused = zip(*values)
                print(width, size, 'deferred' if defer else 'original',
                      'median layout ms', round(median(layout), 1),
                      'changed center', sum(moves), '/ 68',
                      'no center topic in either sample', sum(empty),
                      'focused and visible', sum(focused), '/ 48')


if __name__ == '__main__':
    main()
