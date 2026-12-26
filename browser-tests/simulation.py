from pathlib import Path
import shutil,tempfile,time
from playwright.sync_api import sync_playwright,expect
import os,subprocess
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as p:
 d=Path(tmp)
 import sys
 uri=Path(sys.argv[1] if len(sys.argv)>1 else 'Common-Room.html').resolve().as_uri()
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM'))
 errors=[]
 t=b.new_page(viewport={'width':1300,'height':810})
 t.set_default_timeout(4500)
 t.on("pageerror",lambda e: (errors.append(e), print(e)))
 try:
  t.goto(uri)
  t.click('#governance');t.click('#create-community')
  t.fill('#community-name-input','Trail club');t.click('#community-submit')
  t.locator('#propose-change').wait_for()
  expect(t.locator('.gov-title')).to_contain_text('Representative democracy')
  t.click('#propose-change');t.fill('#proposal-value','Saturday only.');t.click('#proposal-submit')
  t.locator('.gov-message').wait_for()
  t.get_by_role('button',name='View as Alice').click()
  t.click('[data-vote=yes]');t.click('#confirm-vote');expect(t.locator('.ballot')).to_have_attribute('data-status','passed')
  t.click('#community-room');expect(t.locator('#community-notice')).to_contain_text('Saturday only.')
  t.click('#community-notice');expect(t.locator('.gov-title')).to_contain_text('Voter')
  t.click('#propose-change');t.select_option('#proposal-type','leadership')
  t.select_option('#leader-select',label='Alice');t.click('#proposal-submit')
  t.locator('[data-status=open]').wait_for()
  t.get_by_role('button',name='View as Bob').click()
  t.click('[data-vote=yes]'); t.click('#confirm-vote')
  expect(t.locator('.gov-summary')).to_contain_text('Leader · Alice')
  t.click('#propose-change');t.select_option('#proposal-type','model');t.select_option('#proposal-value','council')
  t.locator('[name=leaders]').first.check()
  for box in t.locator('[name=leaders]').all():box.check()
  t.click('#proposal-submit')
  t.locator('[data-status=open]').wait_for()
  t.get_by_role('button',name='View as Sam').click()
  t.click('[data-vote=yes]');t.click('#confirm-vote');expect(t.locator('.gov-title')).to_contain_text('Council')
  t.click('#create-community')
  t.fill('#community-name-input','Second');t.select_option('#community-model','direct')
  expect(t.locator('#voter-summary')).to_contain_text('2 of 3')
  assert t.locator('[name=voters]').count()==0
  t.click('#community-submit');expect(t.locator('.gov-title')).to_contain_text('Direct democracy')
  print('PASS representative founding, notice, leadership election, model switch, all voters included')
  for w in [320,375,413,690,736,875,1110,1500]:
   t.set_viewport_size({'width':w,'height':800})
   t.wait_for_timeout(70)
   for selector in ['body','#app','#feed','#space-nav','.gov-panel']:
    assert t.locator(selector).evaluate('e=>e.clientWidth>=e.scrollWidth-1'),(selector,w)
   t.click('#create-community')
   t.select_option('#community-model','council')
   for selector in ['#modal','#modbody','#governance-form']:
    assert t.locator(selector).evaluate('e=>e.clientWidth>=e.scrollWidth-1'),(selector,w)
   t.keyboard.press('Escape')
  t.get_by_role('button',name='View as Alice').click()
  t.click('#create-community');t.select_option('#community-model','founder')
  t.fill('#community-name-input','Control');t.click('#community-submit');expect(t.locator('.gov-title')).to_contain_text('Founder-led')
  t.click('#my-feed');t.click('#governance');expect(t.locator('.gov-title')).to_contain_text('Founder-led')
  assert not errors,errors
  print('PASS responsive at 8 widths. No errors.')
 finally:
  b.close()
