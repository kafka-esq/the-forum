import test from 'node:test';
import assert from 'node:assert/strict';
import { topicUpdate, topicUpdatePrefix, conversationThreads, newIdentity, signPost, verifyPost } from '../src/core.mjs';

const room = 'discussion';
const reply = (event, depth) => ({ event, depth });
const topic = (root, last = root.time, replies = [], missingParent = null) =>
  ({ root, missingParent, last, replies });

test('a missing signed parent can arrive last and reunite a branch despite clock skew', async () => {
  const [a, b, c] = await Promise.all([newIdentity(), newIdentity(), newIdentity()]);
  const root = await signPost(a, room, 'What changed?', null, 100);
  const parent = await signPost(b, room, 'The deadline moved.', root.id, 20);
  const sibling = await signPost(c, room, 'The venue too.', root.id, 30);
  const child = await signPost(a, room, 'To Friday?', parent.id, 300);
  const leaf = await signPost(b, room, 'Yes.', child.id, 25);
  const other = await signPost(c, room, 'Next meeting', null, 200);

  const partial = Object.freeze([leaf, other, sibling, child, root]);
  const before = conversationThreads(room, partial);
  assert.deepEqual(before, [
    topic(child, 300, [reply(leaf, 1)], parent.id),
    topic(other),
    topic(root, 100, [reply(sibling, 1)])
  ]);
  assert.equal(before[0].root, child);
  assert.equal(before[0].root.parent, parent.id);

  const after = conversationThreads(room, Object.freeze([...partial, parent]));
  assert.deepEqual(after, [
    topic(root, 300, [reply(parent, 1), reply(child, 2), reply(leaf, 3), reply(sibling, 1)]),
    topic(other)
  ]);
  assert.equal(after[0].replies[1].event, child);
  assert.deepEqual(await verifyPost(after[0].replies[1].event), child);
  assert.equal(before[0].missingParent, parent.id);
});

test('a signed reference cannot join two rooms or change the other room’s activity', async () => {
  const author = await newIdentity();
  const privatePost = await signPost(author, 'private', 'Private details', null, 10);
  const orphan = await signPost(author, room, 'Public reply', privatePost.id, 50);
  const child = await signPost(author, room, 'Follow-up', orphan.id, 60);
  const events = [child, privatePost, orphan];
  assert.deepEqual(conversationThreads(room, events), [
    topic(orphan, 60, [reply(child, 1)], privatePost.id)
  ]);
  assert.deepEqual(conversationThreads('private', events), [topic(privatePost)]);
  assert.deepEqual(conversationThreads('empty', events), []);
});

test('only the author can update the title, using a direct signed reply on the same board', async () => {
  const [a,b] = await Promise.all([newIdentity(),newIdentity()]);
  const root = await signPost(a,room,'Supper at six',null,10);
  const plain = await signPost(a,room,'Is seven all right?',root.id,15);
  const change = topicUpdatePrefix+'Supper at seven';
  const others = [
    plain,
    await signPost(b,room,change,root.id,30),
    await signPost(a,'elsewhere',change,root.id,31),
    await signPost(a,room,change,plain.id,32),
    await signPost(a,room,'I wrote\n'+change,root.id,33)
  ].map(event=>reply(event,1));
  assert.equal(topicUpdate(root,others),null);
  assert.equal(topicUpdate(plain,others),null);
  const update = await signPost(a,room,change,root.id,20);
  assert.equal(topicUpdate(root,[...others,reply(update,1)]),update);
  assert.deepEqual(await verifyPost(root),root);
  assert.deepEqual(await verifyPost(update),update);
  assert.equal(root.content,'Supper at six');
});

test('board updates converge on timestamp then ID after reordering and replay', async () => {
  const author = await newIdentity();
  const root = await signPost(author,room,'The plan',null,10);
  const edits = await Promise.all(['One','Two','Three'].map((text,i)=>
    signPost(author,room,topicUpdatePrefix+text,root.id,i===0?15:20)));
  const expected = edits[1].id>edits[2].id?edits[1]:edits[2];
  for (const rows of [edits,edits.slice().reverse(),[edits[2],...edits,edits[0]]]) {
    assert.equal(topicUpdate(root,rows.map(event=>reply(event,1))),expected);
  }
});

// These fixtures exercise ordering and traversal after signature verification.
const post = (id, parent = null, time = 0) => Object.freeze({ room, id, parent, time });

test('every arrival order and replay agrees on tied activity, sibling order and branch depth', () => {
  const root = post('Z', null, 1), other = post('a', null, 9);
  const first = post('Y', root.id, 5), second = post('b', root.id, 5);
  const early = post('z', root.id, 4), nested = post('c', first.id, 9);
  const expected = [
    topic(root, 9, [reply(early, 1), reply(first, 1), reply(nested, 2), reply(second, 1)]),
    topic(other)
  ];

  // Insert each post into every possible slot, covering all 720 permutations.
  let orders = [[]];
  for (const event of [root, other, first, second, early, nested]) {
    orders = orders.flatMap(order => Array.from({ length: order.length + 1 },
      (_, i) => order.toSpliced(i, 0, event)));
  }
  for (const order of orders) {
    const replay = Object.freeze([...order, { ...root }, { ...first }]);
    assert.deepEqual(conversationThreads(room, replay), expected);
  }
});

test('a disconnected cycle cannot hide behind a valid topic', () => {
  const root = post('root');
  assert.throws(() => conversationThreads(room, [root, post('self', 'self')]));
  assert.throws(() => conversationThreads(room, [
    root, post('a', 'b'), post('b', 'c'), post('c', 'a'), post('d', 'b')
  ]));
  assert.deepEqual(conversationThreads(room, [root, { ...post('a', 'a'), room: 'other' }]), [topic(root)]);
});

test('a 40,000-post chain arriving leaf first needs no recursion or depth cap', () => {
  const chain = Array.from({ length: 40_000 }, (_, i) =>
    post(String(i), i === 0 ? null : String(i - 1), i));
  const threads = conversationThreads(room, Object.freeze(chain.toReversed()));
  assert.equal(threads.length, 1);
  const [thread] = threads;
  assert.equal(thread.root, chain[0]);
  assert.equal(thread.missingParent, null);
  assert.equal(thread.last, chain.length - 1);
  assert.equal(thread.replies.length, chain.length - 1);
  assert.ok(thread.replies.every(({ event, depth }, i) => depth === i + 1 && event === chain[i + 1]));
});
