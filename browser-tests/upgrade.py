"""Run with the paths of the old and new Linux executables, in that order."""
import tempfile,subprocess,os,re,json,sys,time
from urllib.request import Request,urlopen
from pathlib import Path
from contextlib import contextmanager
with tempfile.TemporaryDirectory() as tmp:
 @contextmanager
 def peers(exe):
  server=subprocess.Popen([str(Path(exe).resolve()),'demo'],cwd=tmp,env={**os.environ,'RELAY_HOME':tmp,'RELAY_WEB_PORT':'17029','RELAY_PEER_PORT':'17045'},stdout=subprocess.PIPE,text=True)
  try:
   links=[]
   while len(links)<3:
    line=server.stdout.readline()
    if not line: raise RuntimeError('demo stopped')
    if m:=re.search(r'(http://127.0.0.1:\d+)/#key=(\S+)',line):links.append(m.groups())
   def api(i,route='state',body=None):
    origin,key=links[i]
    headers={'content-type':'application/json','origin':origin,'authorization':'Bearer '+key}
    req=Request(origin+'/api/'+route,json.dumps(body).encode() if body else None,headers)
    with urlopen(req,timeout=5) as res: return json.load(res)
   def wait(i,check):
    for _ in range(160):
     s=api(i)
     if check(s):return s
     time.sleep(.05)
    raise Exception('Timeout')
   wait(0,lambda s:len(s['neighbours'])==2)
   yield api,wait
  finally:server.terminate();server.wait(timeout=10)
 with peers(sys.argv[1]) as (call,wait):
  ids=[call(i)['me'] for i in range(3)]
  room=call(0,'rooms',dict(name='Before the upgrade',format='board'))['id']
  call(0,'post',dict(room=room,content='Keep our trail guide.'))
  root=wait(1,lambda s:len(s['events'])==1)['events'][0]
  for a in ['save','trust']:call(1,'memory',dict(id=root['id'],action=a))
  call(1,'dm',dict(to=ids[0],content='An existing encrypted conversation.'))
  wait(0,lambda s:len(s['private']['messages'])==1)
  wait(1,lambda s:s['private']['messages'][0]['status']=='delivered')
  call(2,'online',dict(online=False))
  call(0,'dm',dict(to=ids[2],content='Queued across an upgrade.'))
  wait(0,lambda s:s['private']['messages'][0]['status']=='stored' or s['private']['messages'][-1]['status']=='stored')
  wait(1,lambda s:s['private']['mailbox']['count']==1)
 with peers(sys.argv[2]) as (call,wait):
  assert ids==[call(i)['me'] for i in range(3)]
  assert call(1)['events'][0]==root and call(1)['memory']['saved'][0]['trusted']
  assert any(m['content']=='An existing encrypted conversation.' for m in call(1)['private']['messages'])
  wait(2,lambda s:any(m['content']=='Queued across an upgrade.' for m in s['private']['messages']))
  wait(1,lambda s:s['private']['mailbox']['count']==0)
  assert call(1)['governance']==[]
  charter=call(0,'governance',dict(action='create',name='A new community',model='council',leaders=ids[:2]))
  wait(2,lambda s:s['governance'] and s['governance'][0]['id']==charter['id'])
  print('PASS migration using extracted executables. Identity, board posts, trust, save, DM history, pending mailbox delivery and cleanup, then a new charter.')
