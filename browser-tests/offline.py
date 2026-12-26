from pathlib import Path
from playwright.sync_api import sync_playwright,expect
import tempfile,subprocess,os,re,sys
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as p:
 d=Path(tmp)
 exe=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else None
 def launch():
  cmd=[str(exe),'demo'] if exe else ['node','peer.mjs','demo']
  s=subprocess.Popen(cmd,env={**os.environ,'RELAY_HOME':tmp,'RELAY_WEB_PORT':'15358','RELAY_PEER_PORT':'15363'},stdout=subprocess.PIPE,text=True)
  urls=[]
  while len(urls)<3:
   line=s.stdout.readline()
   if not line: raise RuntimeError('Peer stopped')
   if m:=re.search(r'http://\S+',line):urls.append(m[0])
  return s,urls
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM'))
 server,urls=launch()
 errors=[]
 def tab(url):
  t=b.new_context(viewport={'width':1280,'height':800}).new_page()
  t.set_default_timeout(5000)
  t.on('pageerror',lambda x:errors.append(str(x)))
  t.goto(url.replace('/#','/advanced.html#') if '#' in url else url+'advanced.html');t.locator('#unlock-peer').wait_for()
  return t
 try:
  s=tab(urls[0].split('#')[0])
  s.click('#unlock-peer');s.fill('#terminal-link',urls[1]);s.click('#unlock-now')
  expect(s.locator('#terminal-link')).to_be_visible()
  s.fill('#terminal-link',urls[0]);s.click('#unlock-now')
  expect(s.locator('#my-feed')).to_be_visible()
  print('PASS unlock from installed bare shortcut, reject other origins')
  s.evaluate('navigator.serviceWorker.ready.then(x=>true)')
  s.wait_for_function("navigator.serviceWorker.controller!==null")
  paths=s.evaluate("async()=>{const [c]=await caches.keys();return (await (await caches.open(c)).keys()).map(r=>new URL(r.url).pathname)}")
  assert len(paths)==10 and all('api' not in x for x in paths),paths
  print('PASS exactly ten shell assets',paths)
  cdp=s.context.new_cdp_session(s)
  cdp.send('Page.enable')
  man=cdp.send('Page.getAppManifest')
  assert not man.get('errors'),man.get('errors')
  print('Chromium installability',cdp.send('Page.getInstallabilityErrors'))

  assert s.evaluate('!localStorage.length')
  s.click('#about');s.check('#keep-offline');s.fill('#message','Public text');s.click('#send')
  expect(s.locator('.post')).to_contain_text('Public text')
  # Seed a v0.6 draft array and one newer row from an interrupted upgrade.
  s.evaluate('''() => {
    const base='common-room-public-v1';
    const copy=base+':'+localStorage.getItem(base);
    const post=JSON.parse(localStorage.getItem(copy)).events[0];
    localStorage.setItem(copy+':drafts',JSON.stringify([
      {id:'runs',content:'Older reply',parent:post.id},
      {id:'gear',content:'Old board text',parent:null}
    ]));
    localStorage.setItem(copy+':drafts:gear',JSON.stringify({content:'Newer board text',parent:null}));
  }''')
  s.reload()
  expect(s.locator('#message')).to_have_value('Older reply')
  expect(s.locator('#replying')).to_contain_text('Public text')
  assert s.evaluate('!Object.keys(localStorage).some(k=>k.endsWith(":drafts"))')
  s.click('#cancel')
  other=s.context.new_page();other.on('pageerror',lambda x:errors.append(str(x)))
  other.goto(urls[0].replace('/#','/advanced.html#'))
  other.click('[data-room=gear]')
  expect(other.locator('#message')).to_have_value('Newer board text')
  print('PASS previous draft and reply target recovered without replacing newer room draft')
  s.fill('#message','Draft A')
  other.fill('#message','Draft B')
  s.reload()
  expect(s.locator('#message')).to_have_value('Draft A')
  s.click('[data-room=gear]');expect(s.locator('#message')).to_have_value('Draft B')
  other.fill('#message','Live board edit')
  expect(s.locator('#message')).to_have_value('Live board edit')
  other.fill('#message','Draft B')
  expect(s.locator('#message')).to_have_value('Draft B')
  other.close()
  print('PASS separate tabs preserve both rooms across reload and reflect shared edits')
  s.get_by_role('button',name='Private message Alice').click()
  s.fill('#dm-message','DM only');s.click('#dm-send');expect(s.locator('.dm-post')).to_have_count(1)
  s.fill('#dm-message','DM secret draft')
  s.wait_for_timeout(950)
  data=s.evaluate('JSON.stringify(localStorage)')
  assert all(v not in data for v in ['trust','private','DM only','DM secret draft','log','via',urls[0].split('#key=')[1]])
  assert 'Public text' in data and 'Draft A' in data and 'Draft B' in data
  print('PASS cache excludes DM, DM draft, access token, private settings')
  server.terminate();server.wait(timeout=5)
  expect(s.locator('#loading')).to_contain_text('Private conversation paused')
  expect(s.locator('#message')).to_be_hidden()
  assert 'DM only' not in s.content()
  s.get_by_role('button',name='Read saved group rooms').click()
  expect(s.locator('#offline')).to_contain_text('Offline copy')
  expect(s.locator('#my-feed')).to_be_hidden()
  assert 'DM only' not in s.content()
  s.reload();expect(s.locator('#offline')).to_contain_text('Offline copy')
  expect(s.locator('.post')).to_contain_text('Public text')
  expect(s.locator('#message')).to_have_value('Draft A')
  expect(s.locator('#send')).to_be_disabled()
  s.fill('#message','Offline draft')
  s.click('[data-room=gear]');expect(s.locator('#message')).to_have_value('Draft B')
  s.reload();expect(s.locator('#message')).to_have_value('Offline draft')
  lab=s.context.new_page();lab.goto(urls[0].split('#')[0]+'Memory-Lab.html')
  lab.wait_for_selector('#map .peer');assert lab.locator('#map .peer').count()>30; lab.close()
  print('PASS offline reload despite server stopped, cached post, restored draft per room, no stale DM')
  gov=s.context.new_page();gov.goto(urls[0].split('#')[0]+'Governance-Lab.html')
  gov.wait_for_selector('#slider');gov.click('#more');gov.click('#recall');gov.close()
  server,urls=launch()
  expect(s.locator('#offline')).to_be_hidden()
  expect(s.locator('#message')).to_be_hidden()
  s.goto(urls[0].replace('/#','/advanced.html#'))
  expect(s.locator('#message')).to_have_value('Offline draft')
  expect(s.locator('#send')).to_be_enabled()
  expect(s.locator('.post')).to_have_count(1)
  second=s.context.new_page();second.goto(urls[0].replace('/#','/advanced.html#'));second.locator('#message').wait_for()
  second.on('pageerror',lambda x:errors.append(str(x)))
  expect(second.locator('#message')).to_have_value('Offline draft')
  s.click('#send')
  expect(s.locator('.post')).to_have_count(2)
  expect(second.locator('#message')).to_have_value('')
  second.click('[data-room=gear]')
  expect(second.locator('#message')).to_have_value('Draft B')
  print('PASS reauthorization and explicit send clear only the sent draft across tabs')
  second.click('[data-room=runs]')
  s.click('#about');s.uncheck('#keep-offline')
  second.fill('#message','Another tab')
  second.click('#send')
  second.wait_for_timeout(950)
  assert s.evaluate('!localStorage.length')
  assert not errors,errors
  print('PASS opt-out clears all public cached data')
 finally:
  b.close()
  server.terminate();server.wait(timeout=5)
