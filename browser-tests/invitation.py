from pathlib import Path
from playwright.sync_api import sync_playwright,expect
import os,sys,subprocess,tempfile,re
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as p:
 base=Path(tmp); ps=[];tabs=[];urls=[];cards=[];errors=[]
 accounts=['Elm','Fox','Jay']
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM'))
 def save(t,selector):
  with t.expect_download() as result:t.click(selector)
  file=base/result.value.suggested_filename
  result.value.save_as(file)
  assert all(word not in file.read_text() for word in ['secret','identity','archive'])
  return file
 try:
  for i,name in enumerate(accounts):
   args=[str(Path(sys.argv[1]).resolve())] if len(sys.argv)>1 else ['node','peer.mjs']
   proc=subprocess.Popen([*args,'setup'],stdout=subprocess.PIPE,env={**os.environ,'RELAY_HOME':str(base/name),'RELAY_WEB_PORT':str(28291+i),'RELAY_PEER_PORT':str(28296+i)},text=True)
   ps.append(proc)
   assert 'Set up' in proc.stdout.readline()
   url=proc.stdout.readline().strip()
   t=b.new_context(viewport={'width':[1220,390,320][i],'height':810}).new_page()
   t.set_default_timeout(12000)
   t.on('pageerror',lambda x:errors.append(str(x)))
   t.goto(url);tabs.append(t)
   t.fill('#name',name);t.select_option('#host','127.0.0.1')
   t.click('#create button')
   cards.append(save(t,'#card'))
   assert t.evaluate('document.body.scrollWidth <= window.innerWidth')
   urls.append(t.locator('#fingerprint').inner_text())
   assert len(urls[i])==43
   print(name,'ready')
  root=tabs[0]
  root.click('#organize summary');root.set_input_files('#cards',cards[1:]);root.click('#make button')
  invite=save(root,'#save')
  for i,t in enumerate(tabs):
   if i:
    t.set_input_files('#invitation',invite)
    t.click('#read button')
    t.fill('#organizer',urls[1]);t.check('#confirm');t.click('#join button')
    expect(t.locator('#error')).to_contain_text('organizer')
    t.fill('#organizer',urls[0])
   assert t.evaluate('document.body.scrollWidth <= window.innerWidth')
   t.check('#confirm');t.click('#join button');t.wait_for_selector('#open')
  root.click('#network summary')
  root.select_option('#new-host','127.0.0.1')
  root.check('#move-ok');root.click('#move button')
  revised=save(root,'#save-new');root.click('#back')
  for t in tabs[1:]:
   t.click('#update summary');t.set_input_files('#new-card',revised)
   t.click('#read-address button');t.check('#address-ok')
   assert t.evaluate('document.body.scrollWidth <= window.innerWidth')
   t.click('#accept-address button')
   expect(t.locator('#view')).to_contain_text('Saved Elm')
  print('PASS reissue and review of an updated signed address')
  for t in tabs:
   t.click('#open');t.wait_for_selector('#message')
   for name in ['General','Bulletin board']:expect(t.locator('#rooms')).to_contain_text(name)
  print('PASS signed cards, invitation, wrong organizer, approved roster and switch to live UI')
  root.fill('#message','Trail report');root.click('#send')
  for t in tabs:expect(t.locator('#feed')).to_contain_text('Trail report')
  root.get_by_role('button',name='Private message Fox').click()
  root.fill('#dm-message','private note');root.click('#dm-send')
  contact=tabs[1].get_by_role('button',name='Private message Elm')
  expect(contact.locator('.badge')).to_contain_text('1')
  tabs[1].reload()
  expect(contact.locator('.badge')).to_contain_text('1')
  contact.click()
  expect(contact.locator('.badge')).to_have_count(0)
  tabs[1].reload()
  contact.wait_for()
  expect(contact.locator('.badge')).to_have_count(0)
  contact.click()
  expect(tabs[1].locator('#feed')).to_contain_text('private note')
  assert 'private note' not in tabs[2].content()
  print('PASS three live peers and direct mail')
  fox=tabs[1]
  fox.click('#private-label')
  fox.click('#pause-submit')
  expect(fox.locator('#private-label')).to_contain_text('Resume')
  root.fill('#dm-message','held until resumed')
  root.click('#dm-send')
  expect(root.locator('.dm-post')).to_have_count(2)
  fox.wait_for_timeout(1450)
  expect(fox.locator('.dm-post')).to_have_count(1)
  fox.click('#private-label')
  fox.click('#pause-submit')
  expect(fox.locator('#feed')).to_contain_text('held until resumed',timeout=14500)
  fox.click('[data-room=runs]')
  fox.click('[data-details]')
  fox.click('[data-memory=mute]')
  expect(fox.locator('#feed')).not_to_contain_text('Trail report')
  fox.reload()
  fox.wait_for_selector('#my-feed')
  expect(fox.locator('#feed')).not_to_contain_text('Trail report')
  expect(tabs[2].locator('#feed')).to_contain_text('Trail report')
  fox.click('#my-feed')
  fox.click('[data-view=muted]')
  fox.click('[data-memory=unmute]')
  fox.click('[data-room=runs]')
  expect(fox.locator('#feed')).to_contain_text('Trail report')
  print('PASS private pause, delivery on resume, persistent local mute and unmute')
  root.click('#governance');root.click('#create-community');root.fill('#community-name-input','The park')
  expect(root.locator('#voter-summary')).to_contain_text('2 of 3')
  assert root.locator('[name="voters"]').count()==0
  root.click('#community-submit');root.wait_for_selector('#propose-change')
  for t in tabs[1:]:expect(t.locator('#rooms')).to_contain_text('The park')
  ps[0].terminate();ps[0].wait(timeout=5)
  t=tabs[1]
  t.click('#governance');t.click('#propose-change');t.select_option('#proposal-type','leadership');t.select_option('#leader-select',label='Fox');t.click('#proposal-submit')
  v=tabs[2];v.click('#governance');v.click('[data-vote=yes]');v.click('#confirm-vote')
  for t in tabs[1:]:expect(t.locator('.gov-summary')).to_contain_text('Leader · Fox')
  print('PASS independent member recall while founder stopped')
  assert not errors,errors
 finally:
  b.close()
  for proc in ps:
   proc.terminate();proc.wait(timeout=5)
