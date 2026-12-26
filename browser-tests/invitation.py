from pathlib import Path
from playwright.sync_api import sync_playwright,expect
import os,sys,subprocess,tempfile,re,json,hashlib,base64
from urllib.parse import parse_qs,urlsplit

def comparison(invitation):
 fields=['id','name','host','port','box','proof','revision','signature']
 cards=[[c[key] for key in fields] for c in invitation['cards']]
 data=[invitation['type'],invitation['organizer'],cards,invitation['signature']]
 encoded=json.dumps(data,ensure_ascii=False,separators=(',',':')).encode()
 return hashlib.sha256(encoded).hexdigest()[:20].upper()

def fits(t):
 assert t.evaluate('document.body.scrollWidth <= window.innerWidth')
 assert t.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
 assert t.locator('#view').evaluate('v=>v.scrollWidth <= v.clientWidth')

def images(t):
 t.bring_to_front()
 t.click('#show-code')
 canvas=t.locator('#handoff canvas')
 expect(canvas).to_be_visible()
 expect(canvas).to_have_attribute('data-total',re.compile('^[1-9][0-9]*$'))
 count=int(canvas.get_attribute('data-total'))
 assert 1<=count<=12
 result=[]
 for i in range(count):
  raw=canvas.evaluate("c=>c.toDataURL('image/png').split(',')[1]")
  result.append(base64.b64decode(raw,validate=True))
  assert len(result[-1])>100
  if i+1<count:
   t.click('#handoff-next')
   t.wait_for_function("prev=>document.querySelector('#handoff canvas')?.toDataURL('image/png').split(',')[1]!==prev",arg=raw)
 assert len(set(result))==count
 assert t.locator('#handoff').evaluate('d=>d.scrollWidth<=d.clientWidth')
 t.click('#handoff-close')
 expect(t.locator('#handoff')).not_to_be_visible()
 return result

def scan(t,button,frames):
 t.bring_to_front()
 t.click(button)
 for i,data in enumerate(frames):
  picker=t.locator('#handoff-file')
  expect(picker).to_be_enabled()
  picker.set_input_files({'name':'code-'+str(i)+'.png','mimeType':'image/png','buffer':data})
  if i+1<len(frames):
   t.wait_for_function("()=>document.querySelector('#handoff-file')?.value===''")
 expect(t.locator('#handoff')).not_to_be_visible(timeout=12000)

def email(t,card=None):
 t.bring_to_front()
 t.click('#email')
 expect(t.locator('#handoff')).to_be_visible()
 if card:
  link=t.locator('#handoff-email')
  expect(link).to_be_visible()
  address=urlsplit(link.get_attribute('href'))
  assert address.scheme=='mailto' and not address.path
  body=parse_qs(address.query)['body'][0]
  assert card['id'] in body and card['signature'] in body
  assert all(value not in body for value in ['secret','#key=','#setup=','identity','archive'])
 assert t.locator('#handoff').evaluate('d=>d.scrollWidth<=d.clientWidth')
 t.click('#handoff-close')

def copy(t):
 t.bring_to_front()
 t.click('#copy')
 expect(t.locator('#alert')).to_contain_text('copied')
 return t.evaluate('navigator.clipboard.readText()')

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
   t=b.new_context(viewport={'width':[1220,390,320][i],'height':810},permissions=['clipboard-read','clipboard-write']).new_page()
   t.set_default_timeout(12000)
   t.on('pageerror',lambda x:errors.append(str(x)))
   t.goto(url);tabs.append(t)
   t.wait_for_selector('#name');fits(t)
   t.click('#example summary');fits(t);t.click('#example summary')
   t.fill('#name',name)
   if not t.locator('#host').is_visible():t.click('#net-options summary')
   t.select_option('#host','127.0.0.1')
   expect(t.locator('#warning')).to_be_visible()
   t.click('#create button')
   t.wait_for_selector('#member');fits(t)
   t.click('#member')
   cards.append(save(t,'#card'))
   fits(t)
   t.click('#view details summary')
   urls.append(t.locator('#fingerprint').inner_text())
   assert len(urls[i])==43
   print(name,'ready')
  root=tabs[0]
  firstcard=copy(tabs[1])
  assert json.loads(firstcard.split('\n',1)[1])==json.loads(cards[1].read_text())
  assert all(term not in firstcard for term in ['identity','secret','#setup=','#key=','archive'])
  email(tabs[2],json.loads(cards[2].read_text()))
  card_images=images(tabs[2])
  root.click('#back');root.click('#organize')
  root.fill('#card-text',firstcard);root.click('#add')
  expect(root.locator('#card-list')).to_contain_text('Fox')
  root.fill('#card-text',firstcard);root.click('#add')
  expect(root.locator('#error')).to_contain_text('already')
  root.fill('#card-text','')
  root.set_input_files('#cards',cards[2])
  expect(root.locator('#card-list')).to_contain_text('Jay')
  root.click('button[aria-label="Remove Jay"]')
  expect(root.locator('#card-list li')).to_have_count(1)
  scan(root,'#scan-card',card_images)
  expect(root.locator('#card-list li')).to_have_count(2)
  expect(root.locator('#card-list')).to_contain_text('Jay')
  root.click('#prepare')
  invite=save(root,'#save')
  signed=json.loads(invite.read_text())
  fingerprint=comparison(signed)
  invite_images=images(root)
  email(root)
  scan(tabs[2],'#scan-invite',card_images)
  expect(tabs[2].locator('#error')).to_contain_text('group invitation')
  assert not tabs[2].locator('#join-now').count()
  scan(tabs[2],'#scan-invite',invite_images)
  expect(tabs[2].locator('#join-now')).to_be_disabled()
  assert ''.join(tabs[2].locator('#group-code').inner_text().split())==fingerprint
  fits(tabs[2])
  tabs[2].click('#back')
  print('PASS card QR,',len(invite_images),'invitation QR image(s), wrong type rejected, no auto-join, private email draft')
  pasted=copy(root)
  assert json.loads(pasted.split('\n',1)[1])==signed
  for i,t in enumerate(tabs):
   if i==1:
    t.set_input_files('#invitation',invite)
    t.click('#read button.main')
   elif i==2:
    t.fill('#invite-text',pasted.replace('"name":"Fox"','"name":"Finch"'))
    t.click('#read button.main')
    expect(t.locator('#error')).to_contain_text('verify')
    t.fill('#invite-text',pasted)
    t.click('#read button.main')
   t.wait_for_selector('#group-code')
   assert ''.join(t.locator('#group-code').inner_text().split())==fingerprint
   expect(t.locator('#join-now')).to_be_disabled()
   expect(t.locator('.person')).to_have_count(3)
   fits(t)
  print('PASS same group code computed independently, signed paste/file exchange, tamper rejection, explicit consent')
  for i,t in enumerate(tabs):
   if i==1:
    t.click('#verify summary')
    t.fill('#organizer',urls[1]);t.check('#confirm');t.click('#join-now')
    expect(t.locator('#error')).to_contain_text('organizer')
    t.fill('#organizer',urls[0])
    expect(t.locator('#join-now')).to_be_disabled()
   fits(t)
   t.check('#confirm');t.click('#join-now');t.wait_for_selector('#open');fits(t)
  root.click('#network summary')
  root.select_option('#new-host','127.0.0.1')
  root.check('#move-ok');root.click('#move button')
  revised=save(root,'#save-new')
  revised_images=images(root)
  root.click('#back')
  for i,t in enumerate(tabs[1:]):
   t.click('#update summary')
   if i:
    scan(t,'#scan-update',revised_images)
   else:
    t.set_input_files('#new-card',revised)
    t.click('#read-address button.main')
   expect(t.locator('#address-ok')).not_to_be_checked()
   t.check('#address-ok')
   assert t.evaluate('document.body.scrollWidth <= window.innerWidth')
   t.click('#accept-address button')
   expect(t.locator('#view')).to_contain_text('Saved Elm')
  print('PASS reissue and review of an updated signed address')
  assert not errors,errors
  if os.getenv('COMMON_ROOM_SETUP_ONLY')=='1':sys.exit(0)
  for t in tabs:
   t.click('#open');t.wait_for_selector('#advanced')
   t.locator('#advanced').evaluate('(a)=>a.click()');t.wait_for_selector('#message')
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
