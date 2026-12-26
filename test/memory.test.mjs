import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemory, DAY } from '../src/memory.mjs';

function make() {
  let day = 0;
  const now = () => day * DAY;
  const m = createMemory({me:'me',now});
  function push(id, author='Alex', parent=null, room='gear', time=now(), legacy=false) {
    const event = { id, author, parent, room, time, content:'Text of ' + id };
    m.track(event,now(),legacy);
    return event;
  }
  function at(d) {
    day = d;
    m.drop(m.expiring());
    return m.view();
  }
  return {m,push,at,now};
}

test('impressions and clicks on the same day cannot renew a thread', () => {
  const {m,push,at} = make();
  push('view'); push('click'); push('return'); push('future','Alex',null,'gear',999*DAY);
  for (let i=0; i<50; i++) {
    m.view();
    for (const id of ['click','return']) m.act({id,action:'open'});
  }
  at(1);
  m.act({id:'return',action:'open'});
  assert.equal(at(7).expired.length,2);
  assert.equal(at(14).feed.length,1);
  assert(m.has('return'));
  assert.equal(at(22).feed.length,0);
  assert(!JSON.stringify(m.checkpoint()).includes('Text of'));
});

test('old history, own replies and their ancestors survive, unrelated branches expire', () => {
  const {m,push,at} = make();
  push('root'); push('child','Bob','root'); push('sibling','Cara','root');
  push('mine','me','child'); push('legacy','Alex',null,'gear',0,true);
  push('other'); push('cross','me','other','runs');
  assert.deepEqual(at(90).expired.map(t=>t.id),['other']);
  assert(!m.has('sibling'));
  for (const id of ['legacy','mine','child','root','cross']) assert(m.has(id));
});

test('a save made on an orphan applies to the whole thread when its parent arrives', () => {
  const {m,push,at} = make();
  push('child','Bob','root');
  m.act({action:'save',id:'child'});
  push('root'); push('sibling','Cara','root');
  assert.equal(at(90).saved[0].id,'root');
  assert(m.has('sibling'));
  m.act({action:'unsave',id:'root'});
  assert.equal(at(91).feed.length,0);
});

test('trust and hiding affect only one reader, in one space, and both are reversible', () => {
  const {m,push,at} = make();
  const friend = push('a');
  push('b','Alex',null,'runs');
  at(0.1); push('c','Bob');
  const before = m.view();
  assert.equal(before.feed[0].id,'c');
  const other = createMemory({me:'someone'});
  other.track(friend);
  m.act({action:'trust',id:'a'});
  assert.equal(m.view().feed[0].id,'a');
  assert.deepEqual(m.view().feed.filter(c=>c.trusted).map(c=>c.id),['a']);
  assert(!other.view().feed[0].trusted);
  m.act({action:'hide',id:'a'});
  push('d','Dan','a');
  assert(!m.view().feed.some(c=>c.id==='a'));
  assert(m.has('a'));
  m.act({action:'restore',id:'d'});
  m.act({action:'untrust',room:'gear',author:'Alex'});
  assert(!m.view().feed.find(c=>c.id==='a').trusted);
  assert.throws(()=>m.act({id:'unknown',action:'save'}));
  assert.throws(()=>m.act({id:'a',action:'vote'}));
});

test('an unfamiliar recent conversation gets a discovery slot and one prolific author cannot multiply the reply bonus', () => {
  const {m,push} = make();
  for (let i=0;i<7;i++) push('friend'+i);
  m.act({action:'trust',id:'friend0'});
  push('new','Newcomer');
  assert.equal(m.view().feed[4].id,'new');
  for (let i=0;i<40;i++) push('chat'+i,'Bob','friend0');
  push('reply1','Bob','friend1');
  push('reply2','Cara','friend1');
  assert.equal(m.view().feed[0].id,'friend1');
});

test('a later reply or save repairs missing context on a subsequent sync, even after restart', () => {
  const {m,push,at,now} = make();
  push('root'); push('second','Cara','root');
  at(8);
  assert(!m.wants('root'));
  assert.deepEqual(m.act({id:'root',action:'recall'}),['root','second']);
  assert(m.wants('root'));
  at(9); assert(!m.wants('root'));
  const reply = push('bump','Bob','root');
  assert.deepEqual(m.context('bump'),['root']);
  at(10);
  const copy = createMemory({me:'me',initial:JSON.parse(JSON.stringify(m.checkpoint())),now});
  copy.track(reply,9*DAY);
  assert(copy.wants('root'));
  assert(!copy.wants('second'));
  copy.act({action:'save',id:'bump'});
  at(11); assert(copy.wants('second'));
  assert.throws(()=>createMemory({me:'someone',initial:m.checkpoint()}));
});

test('muting follows the reader and space across restarts without erasing saves or votes',()=>{
  const {m,push,now}=make();
  push('root');push('chat','Alex',null,'runs');
  m.act({action:'save',id:'root'});
  m.act({action:'trust',id:'root'});
  assert.throws(()=>m.act({action:'mute',id:'unknown'}));
  m.act({action:'mute',id:'root'});
  push('next');
  assert.deepEqual(m.view().feed.map(c=>c.id),['chat']);
  assert(m.has('root') && m.has('next'));
  const restart=createMemory({me:'me',now,initial:JSON.parse(JSON.stringify(m.checkpoint()))});
  assert.deepEqual(restart.view().muted,[{room:'gear',author:'Alex'}]);
  restart.track({id:'root',author:'Alex',parent:null,room:'gear',time:0,content:'original'});
  assert.deepEqual(restart.view().saved,[]);
  assert.throws(()=>restart.act({action:'unmute',room:'runs',author:'Alex'}));
  restart.act({action:'unmute',room:'gear',author:'Alex'});
  assert.equal(restart.view().saved[0].content,'original');
  assert(restart.view().feed[0].trusted);
});

test('muted replies cannot bump a thread or inflate activity, but stay available when unmuted',()=>{
  const {m,push,at,now}=make();
  const first=push('older');
  at(1);
  const next=push('newer','Cara');
  at(2);
  const reply=push('reply','Bob',first.id);
  assert.equal(m.view().feed[0].id,first.id);
  m.act({action:'mute',id:reply.id});
  const check=memory=>{
    const feed=memory.view().feed;
    assert.deepEqual(feed.map(c=>c.id),[next.id,first.id]);
    assert.equal(feed[1].last,first.time);
    assert.equal(feed[1].replies,0);
    assert.equal(feed[1].reason,'Recent activity');
    assert(memory.has(reply.id));
  };
  check(m);
  const again=push('again','Bob',first.id);
  check(m);
  const restart=createMemory({me:'me',now,initial:structuredClone(m.checkpoint())});
  for(const event of [reply,again,next,first]) restart.track(event,event.time);
  check(restart);
  restart.act({action:'unmute',room:'gear',author:'Bob'});
  const restored=restart.view().feed[0];
  assert.equal(restored.id,first.id);
  assert.equal(restored.replies,2);
  assert.equal(restored.reason,'Recent replies');
});

test('the missing reply list respects a late parent, hidden thread and each muted author',()=>{
  const {m,push,at}=make();
  push('reply','Julian','topic');
  at(8);
  assert.equal(m.view().expired[0].reply,true);
  assert.deepEqual(m.missingReplies(),[]);
  push('topic','June');
  push('sibling','Sid','topic');
  at(16);
  assert.equal(m.view().expired.length,1);
  assert.deepEqual(m.missingReplies().map(e=>e.id),['reply','sibling']);
  assert(m.visibleEntry('reply'));
  assert(!JSON.stringify(m.missingReplies()).includes('Text of'));
  function blocked() {
    assert.deepEqual(m.missingReplies(),[]);
    assert.throws(()=>m.visibleEntry('reply'));
    assert.throws(()=>m.act({action:'recall',id:'reply'}));
    assert(!m.wants('reply'));
  }
  m.act({action:'hide',id:'topic'});
  blocked();
  m.act({action:'restore',id:'topic'});
  m.act({action:'mute',id:'topic'});
  blocked();
  m.act({action:'unmute',room:'gear',author:'June'});
  m.act({action:'mute',id:'reply'});
  assert.deepEqual(m.missingReplies().map(e=>e.id),['sibling']);
  assert.throws(()=>m.visibleEntry('reply'));
  assert.deepEqual(new Set(m.act({action:'recall',id:'topic'})),new Set(['topic','sibling']));
  assert(!m.wants('reply'));
  m.act({action:'unmute',room:'gear',author:'Julian'});
  assert(m.act({action:'recall',id:'reply'}).includes('reply'));
});
