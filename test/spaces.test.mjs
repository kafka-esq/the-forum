import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPeer, newIdentity } from '../src/core.mjs';
import { createSpaces } from '../src/spaces.mjs';

async function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'common-room-spaces-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const identities = await Promise.all([newIdentity(), newIdentity(), newIdentity()]);
  const roster = identities.map(({ id }) => ({ id }));
  const devices = identities.map((identity, i) => {
    const dir = join(root, String(i));
    mkdirSync(dir);
    return { dir, identity, roster: i === 1 ? [...roster].reverse() : roster };
  });
  return { devices, ids: roster.map(p => p.id), spaces: devices.map(createSpaces) };
}

test('the creator fixes the format across restarts and differently ordered rosters', async t => {
  const { devices, spaces: [sam, alice] } = await fixture(t);
  assert.deepEqual(sam.rooms.map(r => [r.name, r.format]), [['runs','chat'], ['gear','board']]);
  const board = sam.create('  Cafe\u0301  ', 'board');
  assert.equal(board.name, 'Café');
  assert.equal(board.creator, devices[0].identity.id);
  assert.equal(sam.create('Café', 'board'), null);
  assert.deepEqual(alice.accept(JSON.parse(JSON.stringify(board))), board);
  assert.equal(alice.accept(board), null);
  const chat = alice.create('Check in', 'chat');
  assert.deepEqual(sam.accept(chat), chat);
  assert.deepEqual(sam.rooms, alice.rooms);
  assert.deepEqual(createSpaces(devices[1]).rooms, sam.rooms);
  assert.throws(() => { alice.rooms[2].format = 'chat'; });
  assert.throws(() => sam.create('Café', 'forum'));
  for (const name of ['   ', 'two\nlines', 'x'.repeat(41), false]) assert.throws(() => sam.create(name, 'chat'));
});

test('altered declarations, creator substitutions and unrelated rosters are rejected', async t => {
  const { ids, devices, spaces: [sam, alice] } = await fixture(t);
  const board = sam.create('Road trips', 'board');
  const bytes = JSON.stringify(['common-room.space.v1', [...ids].sort(), ids[0], board.name, 'chat']);
  const id = createHash('sha256').update(bytes).digest('base64url');
  for (const patch of [
    { format: 'chat' }, { format: 'chat', id }, { name: 'Wrong' }, { creator: ids[1] },
    { members: [] }, { signature: 'A'.repeat(86) }, { id: 'gear' }
  ]) assert.throws(() => alice.accept({ ...board, ...patch }));
  const pair = createSpaces({ ...devices[2], roster: [devices[2].roster[0], devices[2].roster[2]] });
  assert.throws(() => pair.accept(board));
  assert.deepEqual(alice.descriptors(), []);
  const file = join(devices[0].dir, 'spaces.json');
  const stored = JSON.parse(readFileSync(file, 'utf8'));
  stored[0].format = 'chat';
  writeFileSync(file, JSON.stringify(stored));
  assert.throws(() => createSpaces(devices[0]));
});

test('a peer can learn a board and sync its thread through a relay after the creator leaves', async t => {
  const { devices, ids, spaces } = await fixture(t);
  const links = new Set([0, 1]), frames = [];
  const peers = await Promise.all(devices.map(({ identity }, i) => createPeer({
    identity, rooms: spaces[i].rooms, now: () => 1000 + i, send(to, frame) {
      const j = ids.indexOf(to);
      if (links.has(i) && links.has(j)) frames.push([i, j, frame]);
    }
  })));
  function install(i, record) {
    const room = spaces[i].rooms.find(r => r.id === record.id);
    peers[i].addRoom(room);
  }
  async function drain() {
    while (frames.length) {
      const [from, to, frame] = frames.shift();
      assert.equal(await peers[to].receive(ids[from], frame), true);
    }
  }
  const board = spaces[0].create('Planning', 'board');
  install(0, board);
  install(1, spaces[1].accept(board));
  const root = await peers[0].post(board.id, 'First topic');
  await drain();
  links.delete(0);
  const reply = await peers[1].post(board.id, 'First reply', root.id);
  links.add(2);
  await assert.rejects(peers[2].post(board.id, 'Unknown room'));
  install(2, spaces[2].accept(spaces[1].descriptors()[0]));
  assert.throws(() => peers[2].addRoom(spaces[2].rooms.at(-1)));
  assert.throws(() => peers[2].addRoom({ id: 'subset', members: ids.slice(1) }));
  await peers[1].sync(ids[2], board.id);
  assert.deepEqual(frames.map(([, , frame]) => frame.room), [board.id]);
  await drain();
  assert.equal(spaces[2].rooms.at(-1).format, 'board');
  assert.deepEqual(peers[2].events(board.id), [root, reply]);
  const restart = await createPeer({
    identity: devices[2].identity, rooms: createSpaces(devices[2]).rooms,
    send: assert.fail, initial: peers[2].events()
  });
  assert.deepEqual(restart.events(board.id), [root, reply]);
});
