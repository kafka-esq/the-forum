// Offline discovery. The organizer signs one snapshot, then has no special role.
// Public peer cards from v0.2 carry a proof of key ownership only. A new signed
// card also binds the name, endpoint and monotonically increasing revision.
import { createPrivateKey, createPublicKey, sign, verify, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { join } from 'node:path';
import { newIdentity, relayDecode } from './core.mjs';
import { loadKeys, verifyCard } from './private.mjs';

const INVITE = 'common-room.invite.v1';
const encode = x => Buffer.from(JSON.stringify(x));
const fields = ['id','name','host','port','box','proof'];
const cardData = card => fields.map(key => card[key]);
const cardBody = card => encode(['common-room.address.v1', ...cardData(card), card.revision]);
const inviteBody = ({organizer,cards}) => encode([INVITE, organizer,
  cards.map(card => [...cardData(card), card.revision, card.signature])]);

function exact(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value,key));
}
function signature(identity, bytes) {
  const key = createPrivateKey({key:relayDecode(identity.secret),format:'der',type:'pkcs8'});
  return sign(null,bytes,key).toString('base64url');
}
function valid(id, bytes, proof) {
  const key = createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:id},format:'jwk'});
  return verify(null,bytes,key,relayDecode(proof,64));
}
function privateHost(host) {
  if (typeof host !== 'string' || !isIPv4(host)) return false;
  const [a,b] = host.split('.').map(Number);
  return a===127 || a===10 || (a===172 && b>=16 && b<=31) || (a===192 && b===168) ||
    (a===169 && b===254) || (a===100 && b>=64 && b<=127);
}
export function publicCard(card) {
  return Object.fromEntries(fields.map(key => [key,card[key]]));
}
export function checkCard(card) {
  const signed = exact(card,[...fields,'revision','signature']);
  if (!signed && !exact(card,fields)) throw Error('Expected a Common Room public card.');
  relayDecode(card.id,32);
  checkEndpoint(card);
  verifyCard(card);
  if (!signed) return publicCard(card);
  if (!Number.isSafeInteger(card.revision) || card.revision<1 || !valid(card.id,cardBody(card),card.signature))
    throw Error('Cannot verify the signed address.');
  return {...publicCard(card),revision:card.revision,signature:card.signature};
}
export function checkEndpoint({name,host,port}) {
  if (!Number.isInteger(port) || port<1 || port>65535) throw Error('Choose a valid TCP port.');
  if (!privateHost(host)) throw Error('Provide a private, link-local or loopback IPv4 address.');
  if (typeof name !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,31}$/u.test(name))
    throw Error('Use a 1–32 character name with letters, numbers, spaces, hyphens or underscores.');
}
function signedCard(input) {
  const card = checkCard(input);
  if (!card.signature) throw Error('Supply a signed .address.json card. Repeat init on the owner’s device.');
  return card;
}
// Match the browser's contact-label comparison before admitting a new group.
// Never rewrite a signed card, or lock an existing roster out of its history.
function checkPinnedRoster(cards) {
  if (!Array.isArray(cards) || cards.length<2) throw Error('Supply at least one other peer card.');
  for (const field of [p => p.id, p => p.box ?? p.id, p => p.name.toLowerCase(), p => p.host + ':' + p.port]) {
    if (new Set(cards.map(field)).size !== cards.length) throw Error('Each peer needs distinct keys, name and address/port.');
  }
}
export function checkRoster(cards) {
  checkPinnedRoster(cards);
  const labels=cards.map(p=>p.name.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase());
  if (new Set(labels).size!==cards.length)
    throw Error('Choose distinct names. Two names look the same after spacing and letter normalization.');
}
function verifyInvitation(input) {
  if (!exact(input,['type','organizer','cards','signature']) || input.type!==INVITE ||
      !Array.isArray(input.cards) || !input.cards.length || input.organizer!==input.cards[0]?.id)
    throw Error('Expected a signed Common Room invitation.');
  const cards = input.cards.map(signedCard);
  checkRoster(cards);
  const invite = {type:INVITE,organizer:cards[0].id,cards,signature:input.signature};
  if (!valid(invite.organizer,inviteBody(invite),invite.signature))
    throw Error('Cannot verify the organizer’s signature.');
  return invite;
}

function read(file) {
  try { return JSON.parse(readFileSync(file,'utf8')); }
  catch { throw Error('Cannot read local profile. Restore your device backup.'); }
}
export function save(file, data, exclusive = false) {
  const options = {flag:'wx',mode:0o600,flush:true};
  const bytes = JSON.stringify(data,null,2)+'\n';
  if (exclusive) return writeFileSync(file,bytes,options);
  const temp = file+'.'+randomUUID()+'.new';
  try {
    writeFileSync(temp,bytes,options);
    renameSync(temp,file);
  } finally { rmSync(temp,{force:true}); }
}
const stored = ['events.jsonl','governance.jsonl','mail.enc','memory.enc','spaces.json'];
export async function loadDevice(dir) {
  mkdirSync(dir,{recursive:true,mode:0o700});
  const path = join(dir,'identity.json');
  if (!existsSync(path)) {
    if (['private-keys.json','contacts.json','card.json',...stored].some(file => existsSync(join(dir,file))))
      throw Error('Identity missing. Restore the key file from your own backup.');
    save(path,await newIdentity(),true);
  }
  const identity = read(path);
  try { return {dir,identity,keys:loadKeys(dir,identity)}; }
  catch (error) {
    if (error instanceof SyntaxError) throw Error('Cannot read private keys. Restore your device backup.');
    throw error;
  }
}

// Only a verified local v0.1 roster can lack a box. Its original signing
// keys and names must still match every replacement public card.
const sameMember = (a,b) => a.id===b.id && a.name===b.name && (!b.box || a.box===b.box);
const sameAddress = (a,b) => a.host===b.host && a.port===b.port;
function unchanged(pinned, contacts) {
  if (!pinned.length) return;
  const byId = new Map(contacts.map(card => [card.id,card]));
  if (pinned.length!==contacts.length || pinned.some(p => {
    const card = byId.get(p.id);
    return !card || !sameMember(card,p);
  })) throw Error('This device already belongs to a different group. Keep its original contacts.');
  if (pinned.some(p => !sameAddress(p,byId.get(p.id))))
    throw Error('An address changed. Use the address command with the owner’s new signed card.');
}

export function createSetup(home) {
  const dir = join(home,'device');
  const me = join(dir,'card.json'), friends = join(dir,'contacts.json');
  function current() {
    function storedCard(card) {
      if (exact(card,fields.slice(0,4)) && !existsSync(join(dir,'mail.enc')) && !existsSync(join(dir,'memory.enc'))) {
        relayDecode(card.id,32);
        checkEndpoint(card);
        return card;
      }
      return checkCard(card);
    }
    const self = existsSync(me) ? storedCard(read(me)) : null;
    let contacts = [];
    if (existsSync(friends)) {
      if (!self) throw Error('Local card missing. Restore your device backup.');
      contacts = read(friends).map(storedCard);
      checkPinnedRoster([self,...contacts]);
    } else if (stored.some(file => existsSync(join(dir,file)))) {
      throw Error('Contact list missing. Restore your device backup.');
    }
    return {self,contacts};
  }
  async function deviceFor(self) {
    if (!self) throw Error('Initialize your device first.');
    const device = await loadDevice(dir);
    if (self.id !== device.identity.id || (self.box && self.box !== device.keys.box))
      throw Error('The device identity does not match its public card.');
    return device;
  }
  async function init(name, host, port) {
    checkEndpoint({name,host,port});
    const {self,contacts} = current();
    if (self && self.name!==name) throw Error('This data directory already belongs to another participant.');
    const {identity,keys} = self ? await deviceFor(self) : await loadDevice(dir);
    const card = checkCard({id:identity.id,name,host,port,box:keys.box,proof:keys.proof});
    if (contacts.length) checkPinnedRoster([card,...contacts]);
    const revision = (self?.revision ?? 0)+1;
    if (!Number.isSafeInteger(revision)) throw Error('Cannot issue a new address revision.');
    const signed = {...card,revision,signature:signature(identity,cardBody({...card,revision}))};
    save(me,signed,!self);
    return signed;
  }
  async function invite(otherCards) {
    const {self,contacts} = current();
    const {identity} = await deviceFor(self);
    if (!Array.isArray(otherCards)) throw Error('Choose your contacts’ signed cards.');
    const others = otherCards.map(signedCard);
    const cards = [signedCard(self),...others];
    checkRoster(cards);
    unchanged(contacts,others);
    const data = {type:INVITE,organizer:self.id,cards};
    return {...data,signature:signature(identity,inviteBody(data))};
  }
  function inspect(input) {
    const data = verifyInvitation(input);
    const {self,contacts} = current();
    if (self) {
      const own = data.cards.find(card => sameMember(card,self));
      if (!own) throw Error('This invitation does not include your local card.');
      if (!sameAddress(own,self)) throw Error('The invitation lists a different address for this device.');
      unchanged(contacts,data.cards.filter(card => card!==own));
    }
    return data;
  }
  async function joinGroup(input, organizerKey) {
    const data = inspect(input);
    if (organizerKey!==data.organizer) throw Error('Confirm the full organizer public key through a separate channel.');
    const {self,contacts} = current();
    await deviceFor(self);
    // A repeated join is harmless. Never replace a pin, including a newer
    // address revision, with a previously distributed invitation.
    if (!self.signature) throw Error('Repeat init to sign your card before joining.');
    if (!contacts.length || contacts.some(c => !c.box))
      save(friends,data.cards.filter(card => card.id!==self.id),!contacts.length);
    return data.cards;
  }
  async function address(input) {
    const card = signedCard(input);
    const {self,contacts} = current();
    const index = contacts.findIndex(p => p.box && sameMember(p,card));
    if (index<0) throw Error('Expected a pinned contact with matching keys and name.');
    if (card.revision<=(contacts[index].revision ?? 0)) throw Error('This address revision is stale or already applied.');
    contacts[index] = card;
    checkPinnedRoster([self,...contacts]);
    save(friends,contacts);
    return card;
  }
  async function start(cards = []) {
    const {self,contacts} = current();
    const device = await deviceFor(self);
    const others = cards.length ? cards.map(checkCard) : contacts;
    const roster = [self,...others];
    if (roster.some(p => !p.box)) throw Error('Upgrade v0.1 by repeating init and supplying every new public card.');
    if (contacts.length) checkPinnedRoster(roster);
    else checkRoster(roster);
    unchanged(contacts,others);
    if (!contacts.length || contacts.some(c => !c.box)) save(friends,others,!contacts.length);
    return {device,roster};
  }
  return {current,init,invite,inspect,join:joinGroup,address,start};
}
