import assert from 'node:assert/strict';
import test from 'node:test';
import {newIdentity,signPost,createPeer} from '../src/core.mjs';
import {recordLimit,readRecord,writeRecord} from '../src/record.mjs';

const bytes=value=>new TextEncoder().encode(value);
test('a single signed record retains a reply reference without the parent text, names or credentials',async()=>{
  const signer=await newIdentity();
  const root=await signPost(signer,'runs','Leave this context behind');
  const child=await signPost(signer,'runs','Étoile\nAnother line 🌙',root.id);
  const text=await writeRecord(child);
  assert(!text.includes(signer.secret)&&!text.includes(root.content));
  assert.deepEqual(JSON.parse(text),{format:'the-forum.record.v1',event:child});
  for(const input of [text,text.replaceAll('\n','\r\n'),JSON.stringify(JSON.parse(text))]){
    const event=await readRecord(bytes(input));
    assert.deepEqual(event,child);
    assert(Object.isFrozen(event));
  }
  const long=await signPost(signer,'r'.repeat(256),'\u0001'.repeat(2000));
  const file=bytes(await writeRecord(long));
  assert(file.length<=recordLimit);
  assert.deepEqual(await readRecord(file),long);
});

test('the checker refuses changed text, ambiguous display fields, invalid files and unrelated exports',async()=>{
  const author=await newIdentity();
  const event=await signPost(author,'runs','Private test phrase');
  const text=await writeRecord(event);
  await assert.rejects(writeRecord({...event,name:'someone'}));
  const invalid=[
    bytes(text.replace('Private test phrase','Wrong text')),
    bytes(text.replace('"room":','"room": "unrelated",\n    "room":')),
    bytes(text.replace('"id":','"name": "Alice", "id":')),
    bytes(text.replace('"event":','"reporter": "Alice", "event":')),
    bytes(text.replace('record.v1','record.v9')),
    bytes(text.replace(event.signature,(event.signature[0]==='a'?'b':'a')+event.signature.slice(1))),
    bytes(JSON.stringify({format:'common-room.posts.v1',author:author.id,events:[event]})),
    bytes(JSON.stringify({format:'the-forum.record.v1',event:null})),
    bytes(text+text),bytes('{"content":"Private test phrase"}'),bytes(''),
    new Uint8Array([255,254]),new Uint8Array(recordLimit+1)
  ];
  for(const file of invalid)await assert.rejects(readRecord(file),error=>
    !error.message.includes('Private test phrase')&&/verify|16 KiB/.test(error.message));
});

test('a valid record by an unrelated key does not confer group membership or alter history',async()=>{
  const [owner,member,visitor]=await Promise.all([newIdentity(),newIdentity(),newIdentity()]);
  const room='runs';
  const group=await createPeer({identity:owner,rooms:[{id:room,members:[owner.id,member.id]}],send(){}});
  const input=await writeRecord(await signPost(visitor,room,'Visitor'));
  const event=await readRecord(bytes(input));
  assert.equal(event.author,visitor.id);
  assert.deepEqual(group.events(),[]);
  assert.equal(await group.receive(member.id,{type:'EVENT',room,event}),false);
  assert.deepEqual(group.events(),[]);
});
