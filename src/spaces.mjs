// A declaration fixes both the identity of the creator and the conversation
// format. Any peer with a copy can carry it forward while the creator is away.
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function decode(value, size) {
  if (typeof value !== 'string' || value.length !== Math.ceil(size * 4 / 3))
    throw Error('Invalid room key or signature.');
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length !== size || bytes.toString('base64url') !== value)
    throw Error('Invalid room key or signature.');
  return bytes;
}

function cleanName(name) {
  if (typeof name !== 'string') throw Error('Choose a room name.');
  const clean = name.trim().normalize('NFC');
  if (!clean || [...clean].length > 40 || /[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(clean))
    throw Error('Use 1 to 40 characters on one line for the room name.');
  return clean;
}

export function createSpaces({ dir, identity, roster, independent = false }) {
  const file = join(dir, 'spaces.json');
  const members = Object.freeze(roster.map(p => p.id).sort());
  if (members.length < 2 || new Set(members).size !== members.length ||
      !members.includes(identity.id)) throw Error('Invalid room roster.');
  const keys = new Map(members.map(id => {
    decode(id, 32);
    return [id, createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: id } })];
  }));
  const key = createPrivateKey({
    key: Buffer.from(identity.secret, 'base64url'), format: 'der', type: 'pkcs8'
  });
  if (!createPublicKey(key).equals(keys.get(identity.id))) throw Error('Room identity mismatch.');

  const saved = new Map();
  const rooms = [
    Object.freeze({ id: 'runs', name: independent ? 'General' : 'runs', format: 'chat', creator: null, members }),
    Object.freeze({ id: 'gear', name: independent ? 'Bulletin board' : 'gear', format: 'board', creator: null, members })
  ];
  const descriptors = () => [...saved.values()];

  function body({ creator, name, format }) {
    if (!keys.has(creator) || cleanName(name) !== name || !['chat', 'board'].includes(format))
      throw Error('Invalid room declaration.');
    return Buffer.from(JSON.stringify(['common-room.space.v1', members, creator, name, format]));
  }
  const digest = bytes => createHash('sha256').update(bytes).digest('base64url');

  function install(record, persist) {
    const { id, name, format, creator, signature } = record;
    const descriptor = Object.freeze({ id, name, format, creator, signature });
    if (Object.keys(record).length !== 5 || !Object.keys(descriptor).every(k => Object.hasOwn(record, k)))
      throw Error('Unexpected room fields.');
    const bytes = body(descriptor);
    if (id !== digest(bytes) || !verify(null, bytes, keys.get(creator), decode(signature, 64)))
      throw Error('Invalid room ID or signature.');
    if (saved.has(id)) return null;
    if (persist) {
      // Commit before the first local message can refer to this room.
      const data = JSON.stringify([...saved.values(), descriptor]) + '\n';
      writeFileSync(file + '.new', data, { mode: 0o600, flush: true });
      renameSync(file + '.new', file);
    }
    saved.set(id, descriptor);
    rooms.push(Object.freeze({ id, name, format, creator, members }));
    return descriptor;
  }

  if (existsSync(file)) {
    const records = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(records)) throw Error('Invalid room history.');
    for (const record of records) install(record, false);
  }

  function create(name, format) {
    const fields = { creator: identity.id, name: cleanName(name), format };
    const bytes = body(fields);
    return install({ ...fields, id: digest(bytes), signature: sign(null, bytes, key).toString('base64url') }, true);
  }
  return { rooms, descriptors, create, accept: record => install(record, true) };
}
