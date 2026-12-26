// Process-local permissions for a single desktop peer. The HTTPS handler
// must keep local() on the host's control route. A comparison code is for
// humans only. Each transition consumes a separate, opaque credential.
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const invitationLife = 2 * 60_000;
const sessionLife = 12 * 60 * 60_000;
const secret = () => randomBytes(32).toString('base64url');
const digest = value => createHash('sha256').update(value).digest();
const matches = (value, expected) => typeof value === 'string' && value.length === 43 &&
  /^[\w-]+$/.test(value) && timingSafeEqual(digest(value), expected);
const unavailable = () => Error('This link is invalid or no longer available. Ask for a new link.');

function fields(body, extra) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      !Object.hasOwn(body,'action') || Object.keys(body).length !== (extra ? 2 : 1) ||
      (extra && !Object.hasOwn(body,extra))) throw Error('Invalid link request.');
}

export function createLinks({origin, now = Date.now, limit = Infinity}) {
  const url = typeof origin === 'string' && URL.canParse(origin) && new URL(origin);
  if (!url || url.protocol !== 'https:' ||
      (origin !== url.origin && origin !== 'https://'+url.hostname+':443') ||
      typeof now !== 'function') throw Error('Expected a private HTTPS origin and clock.');

  if (limit !== Infinity && (!Number.isSafeInteger(limit) || limit < 0))
    throw Error('Choose a nonnegative whole number for the linked session limit.');
  // Only approved, claimed sessions count. The desktop itself never occupies
  // a remote slot. Local denial, revocation and sign-out always remain usable.
  const sessions = new Map();
  function requireCapacity() {
    if (sessions.size >= limit) throw Error('Linked session limit reached. End a session before linking another device.');
  }
  let invitation, previous = 0;
  function sweep() {
    const time = now();
    const valid = Number.isSafeInteger(time) && time >= 0 && time <= Number.MAX_SAFE_INTEGER - sessionLife;
    // Never extend an open grant across an observed clock rollback.
    if (!valid || time < previous) {
      invitation = undefined;
      sessions.clear();
      if (!valid) throw Error('Check the clock on this device.');
    }
    previous = time;
    if (invitation && time >= invitation.expires) invitation = undefined;
    for (const [id,session] of sessions) if (time >= session.expires) sessions.delete(id);
    return time;
  }
  const summary = ({id,code,expires}) => ({id,code,expires});

  function local(body) {
    const time = sweep();
    switch (body?.action) {
      case 'list':
        fields(body);
        return {
          pending: invitation?.state === 'pending' ? summary(invitation) : null,
          ...(invitation?.state==='approved'?{approved:summary(invitation)}:{}),
          sessions: Array.from(sessions.values(), summary)
        };
      case 'invite': {
        fields(body);
        requireCapacity();
        const ticket = secret(), expires = time + invitationLife;
        invitation = {state:'open', expected:digest(ticket), expires};
        return {url:origin+'/#link='+ticket, expires};
      }
      case 'cancel':
        fields(body);
        invitation = undefined;
        break;
      case 'approve':
      case 'deny':
        fields(body,'id');
        if (invitation?.state !== 'pending' || body.id !== invitation.id) throw unavailable();
        if (body.action === 'approve') {
          requireCapacity();
          invitation.state = 'approved';
        } else invitation = undefined;
        break;
      case 'revoke':
        fields(body,'id');
        if (invitation?.state==='approved' && invitation.id===body.id) invitation=undefined;
        else if (!sessions.delete(body.id)) throw unavailable();
        break;
      default: throw Error('Invalid link request.');
    }
    return {ok:true};
  }

  function remote(body) {
    const time = sweep();
    if (body?.action === 'request') {
      fields(body,'ticket');
      if (invitation?.state !== 'open' || !matches(body.ticket,invitation.expected)) throw unavailable();
      const proof = secret(), code = String(randomInt(1_000_000)).padStart(6,'0');
      const {expires} = invitation;
      invitation = {state:'pending', expected:digest(proof), id:randomBytes(16).toString('base64url'), code, expires};
      return {proof,code,expires};
    }
    if (body?.action !== 'claim') throw Error('Invalid link request.');
    fields(body,'proof');
    if (!invitation || invitation.state === 'open' || !matches(body.proof,invitation.expected)) throw unavailable();
    if (invitation.state === 'pending') return {waiting:true};
    requireCapacity();
    const token = secret(), expires = time + sessionLife;
    const {id,code} = invitation;
    sessions.set(id,{id,code,expires,expected:digest(token)});
    invitation = undefined;
    return {token,expires};
  }

  function sessionFor(header) {
    sweep();
    if (typeof header !== 'string' || header.length !== 50) return;
    if (!/^Bearer [\w-]{43}$/.test(header)) return;
    const presented = digest(header.slice(7));
    for (const session of sessions.values()) if (timingSafeEqual(presented,session.expected)) return session;
  }

  return {
    local, remote,
    authorized: header => !!sessionFor(header),
    revokeSelf(header) {
      const session = sessionFor(header);
      if (!session) throw unavailable();
      sessions.delete(session.id);
      return {ok:true};
    }
  };
}
