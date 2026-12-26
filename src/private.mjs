// The signing key identifies the device. Its box key is separate and pinned by
// the same public card. NaCl handles authenticated encryption and key generation.
import nacl from 'tweetnacl';
import {
  createHash, createPrivateKey, createPublicKey, diffieHellman,
  generateKeyPairSync, randomBytes, sign, verify
} from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const WEEK = 7 * 86400_000;
const encode = bytes => Buffer.from(bytes).toString('base64url');
const bytes = value => Buffer.from(JSON.stringify(value));
const hash = value => createHash('sha256').update(bytes(value)).digest('base64url');
const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
function decode(s, size) {
  if (typeof s !== 'string' || s.length > 8100) throw Error('Invalid private data encoding.');
  const b = Buffer.from(s, 'base64url');
  if ((size != null && b.length !== size) || encode(b) !== s) throw Error('Invalid private data.');
  return b;
}
function ed(id) {
  decode(id, 32);
  return createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: id }, format: 'jwk' });
}
function signingKey(identity) {
  const key = createPrivateKey({key: decode(identity.secret), format: 'der', type: 'pkcs8'});
  if (key.asymmetricKeyType !== 'ed25519' || createPublicKey(key).export({format:'jwk'}).x !== identity.id)
    throw Error('Wrong signing identity.');
  return key;
}
const signed = (key, body) => encode(sign(null, bytes(body), key));
function check(key, body, signature) {
  if (!key || !verify(null, bytes(body), key, decode(signature, 64))) throw Error('Invalid signature on private data.');
}
const validationKey = generateKeyPairSync('x25519').privateKey;
function boxPublic(x) {
  const raw = decode(x, 32);
  // Use the native provider to validate public inputs before using NaCl box.
  const publicKey = createPublicKey({key:{ kty:'OKP', crv:'X25519', x }, format:'jwk'});
  diffieHellman({ privateKey: validationKey, publicKey }).fill(0);
  return raw;
}

export function loadKeys(dir, identity) {
  const file = join(dir,'private-keys.json');
  if (!existsSync(file)) {
    if (existsSync(join(dir,'mail.enc')) || existsSync(join(dir,'memory.enc')) ||
        (existsSync(join(dir,'card.json')) && JSON.parse(readFileSync(join(dir,'card.json'))).box))
      throw Error('Missing private keys. Restore this device from your backup.');
    const keys = { id:identity.id, secret:encode(nacl.box.keyPair().secretKey), archive:encode(randomBytes(32)) };
    writeFileSync(file, JSON.stringify(keys), { mode:0o600, flag:'wx', flush:true });
  }
  const keys = JSON.parse(readFileSync(file));
  if (keys.id !== identity.id) throw Error('Mismatched private keys.');
  decode(keys.archive,32);
  const box = encode(nacl.box.keyPair.fromSecretKey(decode(keys.secret,32)).publicKey);
  const proof = signed(signingKey(identity), ['common-room.box.v1',identity.id,box]);
  return { ...keys, box, proof };
}
export function verifyCard({id,box,proof}) {
  if (!box || !proof) throw Error('A v0.2 public card is required. Run init again on each device and exchange the new cards.');
  check(ed(id), ['common-room.box.v1',id,box], proof);
  boxPublic(box);
}
export function groupId(roster) {
  return hash(['common-room.group.v2',roster.map(p => [p.id,p.box]).sort(([a],[b])=>a<b?-1:1)]);
}
function exact(obj, fields) {
  if (!obj || typeof obj !== 'object' || Object.keys(obj).length !== fields.length ||
      !fields.every(key => Object.hasOwn(obj,key))) throw Error('Invalid private data fields.');
}
function validText(content) {
  if (typeof content !== 'string' || content.length > 2000 || !content.trim() || !content.isWellFormed())
    throw Error('Enter 1 to 2000 characters of text.');
}

export function privateCodec({identity,keys,roster}) {
  const me = identity.id, key = signingKey(identity), group = groupId(roster);
  const members = new Map(roster.map(p => {
    verifyCard(p);
    return [p.id,{ed:ed(p.id), box:decode(p.box,32)}];
  }));
  const secret = decode(keys.secret,32);
  if (keys.id !== me || !members.get(me)?.box.equals(nacl.box.keyPair.fromSecretKey(secret).publicKey))
    throw Error('Wrong local encryption key.');
  const body = e => ['common-room.dm.v1',group,e.from,e.to,e.time,e.ephemeral,e.nonce,e.cipher];
  const received = e => ['common-room.received.v1',group,e.from,e.to,e.time,e.id];
  const settings = p => ['common-room.policy.v1',group,p.owner,p.version,p.enabled,p.approved,p.copies];
  function parties(e) {
    if (!members.has(e.from) || !members.has(e.to) || e.to === e.from ||
        !Number.isSafeInteger(e.time) || e.time < 0) throw Error('Invalid private message metadata.');
  }
  function verifyEnvelope(e) {
    exact(e,['id','from','to','time','ephemeral','nonce','cipher','signature']);
    parties(e);
    decode(e.nonce,24);
    if (decode(e.cipher).length < 17 || e.id !== hash(body(e))) throw Error('Invalid private message.');
    check(members.get(e.from).ed,body(e),e.signature);
    boxPublic(e.ephemeral);
  }
  return {
    verifyEnvelope,
    seal(to, content, time) {
      validText(content);
      const e = {from:me,to,time};
      parties(e);
      const ephemeral = nacl.box.keyPair(), nonce = randomBytes(nacl.box.nonceLength);
      e.ephemeral = encode(ephemeral.publicKey);
      e.nonce = encode(nonce);
      try { e.cipher = encode(nacl.box(Buffer.from(content),nonce,members.get(to).box,ephemeral.secretKey)); }
      finally { ephemeral.secretKey.fill(0); }
      e.id = hash(body(e));
      e.signature = signed(key,body(e));
      return e;
    },
    open(e) {
      verifyEnvelope(e);
      if (e.to !== me) throw Error('Wrong recipient.');
      const plain = nacl.box.open(decode(e.cipher),decode(e.nonce,24),boxPublic(e.ephemeral),secret);
      if (!plain) throw Error('Could not authenticate message.');
      const content = text.decode(plain);
      validText(content);
      return content;
    },
    receipt(e) {
      if (e.to !== me) throw Error('Wrong recipient.');
      const {id,from,to,time} = e;
      return {id,from,to,time,signature:signed(key,received(e))};
    },
    verifyReceipt(r) {
      exact(r,['id','from','to','time','signature']);
      parties(r);
      decode(r.id,32);
      check(members.get(r.to).ed,received(r),r.signature);
    },
    policy(version, enabled, approved, copies = 3) {
      const p = {owner:me,version,enabled,approved,copies};
      return {...p,signature:signed(key,settings(p))};
    },
    verifyPolicy(p) {
      exact(p,['owner','version','enabled','approved','copies','signature']);
      if (!Number.isSafeInteger(p.copies) || p.copies < 1 || !Number.isSafeInteger(p.version) || p.version < 1 || typeof p.enabled !== 'boolean' ||
          !Array.isArray(p.approved) || p.approved.length >= members.size ||
          new Set(p.approved).size !== p.approved.length ||
          p.approved.some(id => id === p.owner || !members.has(id))) throw Error('Invalid mailbox settings.');
      check(members.get(p.owner)?.ed,settings(p),p.signature);
    }
  };
}

// Local messages and relay state share an authenticated snapshot. Its key is
// stored on this device. A copy of the complete device directory can open it.
export function archive(dir, keys, roster, purpose = 'mail') {
  if (!['mail','memory'].includes(purpose)) throw Error('Unknown archive purpose.');
  const file = join(dir,purpose+'.enc'), key = decode(keys.archive,32);
  const group = (purpose === 'mail' ? '' : 'memory/') + groupId(roster);
  return {
    read() {
      if (!existsSync(file)) return null;
      const buf = readFileSync(file);
      const plain = nacl.secretbox.open(buf.subarray(24),buf.subarray(0,24),key);
      if (!plain) throw Error(purpose === 'mail' ? 'Cannot open the private message archive. Restore a valid backup.' :
        'Cannot open local memory. Restore a valid backup.');
      const data = JSON.parse(text.decode(plain));
      if (data.group !== group) throw Error('Private archive belongs to another group.');
      return data.state;
    },
    write(state) {
      const nonce = randomBytes(24);
      const ciphertext = nacl.secretbox(bytes({group,state}),nonce,key);
      const temp = file+'.new';
      writeFileSync(temp, Buffer.concat([nonce,ciphertext]), {mode:0o600,flush:true});
      renameSync(temp,file);
    }
  };
}
