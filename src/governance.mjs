// A public, signed decision log. Neither network position nor the feed is an
// input. A replica with the same set of records derives the same history.
import { relayCrypto, relayDecode, relayEncode } from './core.mjs';

const govEncoder = new TextEncoder();
const govBytes = value => govEncoder.encode(JSON.stringify(value));
const govHash = async bytes => relayEncode(await relayCrypto().digest('SHA-256', bytes));
const govRosters = new WeakMap();
const govModels = ['representative','direct','council','founder'];
const govId = id => typeof id === 'string' && /^[\w-]{43}$/.test(id);
const govMajority = n => Math.floor(n / 2) + 1;
const govOrder = (a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

function govRequire(ok,message='Invalid government record.') {
  if (!ok) throw Error(message);
}
function govText(value,limit,allowEmpty=false) {
  govRequire(typeof value==='string' && value===value.normalize('NFC').trim() &&
    (allowEmpty || value.length>0) && [...value].length<=limit &&
    !/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(value),'Use a single line of up to '+limit+' characters.');
  return value;
}
async function govRoster(members) {
  if (govRosters.has(members)) return govRosters.get(members);
  const sorted = Object.freeze([...members].sort());
  const pinned = new Set(sorted);
  govRequire(sorted.length && pinned.size===sorted.length,'Invalid roster.');
  for (const id of sorted) relayDecode(id,32);
  const scope = await govHash(govBytes(['common-room.voters.v1',sorted]));
  const roster = {sorted,pinned,scope,keys:new Map()};
  if (Object.isFrozen(members)) govRosters.set(members,roster);
  return roster;
}
function govList(list,allowed) {
  govRequire(Array.isArray(list) && list.length<=allowed.size,'Choose distinct members from this group.');
  const copy=[...list];
  govRequire(copy.every((id,i)=>allowed.has(id) && (!i || copy[i-1]<id)),
    'Choose distinct members from this group.');
  return Object.freeze(copy);
}
function govSlate(model,list,eligible) {
  govRequire(govModels.includes(model),'Unknown government model.');
  govList(list,eligible);
  govRequire(model==='direct' ? list.length===0 : model==='council' ?
    list.length>=Math.min(2,eligible.size) : list.length===1,'Choose the right number of eligible leaders.');
}
function govNormalize(r,pinned,restoring=false) {
  const {action,author} = r;
  govRequire(pinned.has(author),'Not in this group.');
  if (action==='create') {
    const {name,format,model} = r;
    govRequire(['chat','board'].includes(format),'Choose chat or board.');
    const voters = govList(r.voters,pinned), leaders = govList(r.leaders,pinned);
    // Distinct, sorted IDs from the pinned set with equal length are exactly
    // the full roster. Only a verified local v0.5 journal may be narrower.
    govRequire(restoring || voters.length===pinned.size,'Every pinned member must start with a vote.');
    const eligible = new Set(voters);
    govRequire(eligible.has(author),'Founder must be a voter.');
    govSlate(model,leaders,eligible);
    govRequire(model!=='founder' || leaders[0]===author,'The founder starts in office.');
    return {action,author,name:govText(name,40),format,model,voters,leaders};
  }
  if (action==='vote') {
    govRequire(govId(r.proposal) && typeof r.yes==='boolean','Choose a proposal and a vote.');
    return {action,author,proposal:r.proposal,yes:r.yes};
  }
  const {community,base,type} = r;
  govRequire(govId(community));
  if (action==='apply') return {action,author,community};
  govRequire(action==='propose' && (govId(base) ||
    (typeof base==='string' && /^retry\.[\w-]{43}\.[\w-]{43}$/.test(base))));
  const root = {action,author,community,base,type};
  if (r.attempt!==undefined) {
    govRequire(Number.isSafeInteger(r.attempt) && r.attempt>0);
    root.attempt=r.attempt;
  }
  if (type==='notice') return {...root,value:govText(r.value,240,true)};
  if (type==='leadership') return {...root,value:govList(r.value,pinned)};
  if (type==='model' && govModels.includes(r.value))
    return {...root,value:r.value,leaders:govList(r.leaders,pinned)};
  govRequire(type==='admit' && pinned.has(r.value),'Unknown proposal or candidate.');
  return {...root,value:r.value};
}
function govPayload(scope,fields) {
  // Fields have been reconstructed above in a fixed order, including lists.
  return govBytes(['common-room.governance.v1',scope,fields]);
}

function govValidProposal(p,state,eligible,applications) {
  govRequire(eligible.has(p.author),'Only a voter may propose a change.');
  if (p.type==='leadership') {
    govRequire(state.model!=='direct','Direct democracy has no officers.');
    govSlate(state.model,p.value,eligible);
  }
  if (p.type==='model') govSlate(p.value,p.leaders,eligible);
  if (p.type==='admit') govRequire(!eligible.has(p.value) && applications.has(p.value),
    'The prospective voter must apply first.');
}

function govTally(p,state,eligible,ballots) {
  const choices = new Map([[p.author,true]]);
  for (const b of ballots ?? []) {
    if (!eligible.has(b.author)) continue;
    // Conflicting signed choices spoil that key's vote. The denominator stays fixed.
    if (choices.has(b.author) && choices.get(b.author)!==b.yes) choices.set(b.author,null);
    else choices.set(b.author,b.yes);
  }
  const approvals=[], objections=[], spoiled=[];
  for (const [id,choice] of choices) (choice===null ? spoiled : choice ? approvals : objections).push(id);
  approvals.sort(); objections.sort(); spoiled.sort();
  const yes=approvals.length, no=objections.length, needed=govMajority(eligible.size);
  const status=yes>=needed ? 'passed' : eligible.size-no-spoiled.length<needed ? 'rejected' : 'open';
  const provisional = status==='open' && p.type==='notice' && !state.lockedNotice &&
    state.leaders.filter(id=>choices.get(id)===true).length>=govMajority(state.leaders.length);
  return {...p,yes,no,needed,status,provisional,approvals,objections,spoiled,voters:state.voters,electorateSize:eligible.size};
}

function govSubject(p) {
  return JSON.stringify([p.author,p.type,p.value,p.leaders]);
}

function govResolve(charter,rounds,ballots,applications) {
  const {id,name,format,author:founder,model,leaders,voters} = charter;
  const state = {id,name,format,founder,model,leaders,voters,revision:id,
    notice:'',lockedNotice:false,proposals:[],applicants:[]};
  const visited = new Set();
  while (!visited.has(state.revision)) {
    visited.add(state.revision);
    const eligible = new Set(state.voters);
    const motions = [], retries = new Map();
    const ordered=[...(rounds.get(state.revision) ?? [])].sort((a,b)=>(a.attempt??0)-(b.attempt??0));
    for (const proposal of ordered) {
      if (proposal.community!==id) continue;
      try { govValidProposal(proposal,state,eligible,applications); }
      catch { continue; }
      const subject=govSubject(proposal);
      if ((proposal.attempt??0)!==(retries.get(subject)??0)) continue;
      const motion=govTally(proposal,state,eligible,ballots.get(proposal.id));
      motions.push(motion);
      if (motion.status==='rejected') retries.set(subject,(proposal.attempt??0)+1);
    }
    motions.sort(govOrder);
    for (const motion of motions) state.proposals.push(motion);
    const winners = motions.filter(m=>m.status==='passed');
    if (!winners.length) {
      const provisional = motions.filter(m=>m.provisional);
      if (provisional.length===1) state.notice=provisional[0].value;
      else for (const p of provisional) p.provisional=false; // No arbitrary tie-break for competing notices.
      state.applicants=[...applications].filter(a=>!eligible.has(a)).sort();
      break;
    }
    for (const p of motions) {
      if (p.status==='open') p.status='superseded';
      p.provisional=false;
    }
    if (winners.length>1) {
      // Never choose an officeholder using network timing or the lowest ID.
      for (const p of winners) p.status='contested';
      state.revision='retry.'+winners[0].id+'.'+winners[1].id;
      continue;
    }
    const winner=winners[0];
    state.revision=winner.id;
    if (winner.type==='admit') state.voters=Object.freeze([...state.voters,winner.value].sort());
    if (winner.type==='notice') {
      state.notice=winner.value;
      state.lockedNotice=true;
    }
    if (winner.type==='model' || winner.type==='leadership') {
      const model=winner.type==='model'?winner.value:state.model;
      const slate=winner.type==='model'?winner.leaders:winner.value;
      // Reaffirming the same government is not a mandate to erase a notice.
      if (state.model!==model || state.leaders.length!==slate.length ||
          slate.some((id,i)=>id!==state.leaders[i])) state.lockedNotice=false;
      state.model=model;
      state.leaders=slate;
    }
  }
  return state;
}

export async function createGovernance({identity,members,initial=[],onRecord=()=>{}}) {
  const {sorted,pinned,scope,keys} = await govRoster(members);
  const api = relayCrypto(), me = identity.id;
  govRequire(pinned.has(me),'Identity outside this group.');
  const secret = await api.importKey('pkcs8',relayDecode(identity.secret),'Ed25519',false,['sign']);
  const records=new Map(),charters=new Map(),rounds=new Map(),ballots=new Map(),applications=new Map();
  let cached, serial=Promise.resolve();
  function insert(map,id,record) {
    if (!map.has(id)) map.set(id,[]);
    map.get(id).push(record);
  }
  function install(record,notify) {
    const {id,action,community,author} = record;
    if (records.has(id)) return false;
    if (notify) onRecord(record);
    records.set(id,record);
    if (action==='create') charters.set(id,record);
    else if (action==='propose') insert(rounds,record.base,record);
    else if (action==='vote') insert(ballots,record.proposal,record);
    else {
      if (!applications.has(community)) applications.set(community,new Set());
      applications.get(community).add(author);
    }
    cached=undefined;
    return true;
  }
  // This option is private to startup. A wire record, local command or
  // caller-supplied timestamp cannot grant itself the migration exception.
  async function ingest(input,{restoring=false}={}) {
    let record;
    try {
      if (!input || !govId(input.id) || records.has(input.id)) return false;
      const {id,signature}=input;
      const fields=govNormalize(input,pinned,restoring);
      record=Object.freeze({id,...fields,signature});
      govRequire(Object.keys(input).length===Object.keys(record).length &&
        Object.keys(record).every(k=>Object.hasOwn(input,k)));
      const bytes=govPayload(scope,fields);
      if (bytes.length>480000 || id!==await govHash(bytes)) return false;
      if (!keys.has(fields.author)) keys.set(fields.author,
        await api.importKey('raw',relayDecode(fields.author,32),'Ed25519',false,['verify']));
      if (!await api.verify('Ed25519',keys.get(fields.author),relayDecode(signature,64),bytes)) return false;
    } catch { return false; }
    return install(record,!restoring);
  }
  for (const input of initial) govRequire(await ingest(input,{restoring:true}),'Cannot verify the stored community log.');
  function view() {
    if (cached) return cached;
    cached=[...charters.values()].sort(govOrder).map(c=>{
      const state=govResolve(c,rounds,ballots,applications.get(c.id)??new Set());
      state.legacyRestricted=c.voters.length!==pinned.size;
      for (const p of state.proposals) {
        p.mine=p.approvals.includes(me) ? true : p.objections.includes(me) ? false : null;
        Object.freeze(p.approvals); Object.freeze(p.objections); Object.freeze(p.spoiled); Object.freeze(p);
      }
      Object.freeze(state.applicants); Object.freeze(state.proposals);
      return Object.freeze(state);
    });
    return Object.freeze(cached);
  }
  const sortedList = ids => { govRequire(Array.isArray(ids),'Choose a list of voters.'); return [...ids].sort(); };
  function fieldsFor(cmd) {
    const {action}=cmd;
    if (action==='create') {
      const model=cmd.model??'representative';
      return govNormalize({action,author:me,name:cmd.name?.trim().normalize('NFC'),format:cmd.format??'board',
        model,voters:sortedList(cmd.voters??sorted),leaders:sortedList(cmd.leaders??(model==='direct'?[]:[me]))},pinned);
    }
    if (action==='vote') {
      const p=view().flatMap(c=>c.proposals).find(m=>m.id===cmd.proposal);
      govRequire(p && p.status==='open','This vote is closed or unknown.');
      govRequire(p.voters.includes(me),'You are outside this electorate.');
      govRequire(p.mine===null && !p.spoiled.includes(me),'You have already voted.');
      return govNormalize({action,author:me,proposal:p.id,yes:cmd.yes},pinned);
    }
    const c=view().find(c=>c.id===cmd.community);
    govRequire(c,'Unknown community.');
    if (action==='apply') {
      govRequire(!c.voters.includes(me),'You already have a vote.');
      return {action,author:me,community:c.id};
    }
    govRequire(action==='propose','Unknown community action.');
    if (cmd.base!=null) govRequire(cmd.base===c.revision,'The rules changed. Review the new proposal.');
    const fields=govNormalize({action,author:me,community:c.id,base:c.revision,type:cmd.type,
      value:cmd.type==='leadership'?sortedList(cmd.value):cmd.type==='notice'?cmd.value?.trim().normalize('NFC'):cmd.value,
      leaders:cmd.type==='model'?sortedList(cmd.leaders??(cmd.value==='direct'?[]:[me])):undefined},pinned);
    govValidProposal(fields,c,new Set(c.voters),new Set(c.applicants));
    const subject=govSubject(fields);
    const attempt=c.proposals.filter(m=>m.base===c.revision && m.status==='rejected' && govSubject(m)===subject).length;
    if (attempt) return govNormalize({...fields,attempt},pinned);
    return fields;
  }
  async function actOnce(cmd) {
    const fields = fieldsFor(cmd), bytes=govPayload(scope,fields);
    govRequire(bytes.length<=480000,'This charter is too large for a transport frame.');
    const id=await govHash(bytes);
    const signature=relayEncode(await api.sign('Ed25519',secret,bytes));
    // A concurrent incoming record can close a vote while we sign.
    govRequire(JSON.stringify(fields)===JSON.stringify(fieldsFor(cmd)),'Decision changed. Review and retry.');
    const record=Object.freeze({id,...fields,signature});
    govRequire(await ingest(record),'Duplicate or invalid community action.');
    return record;
  }
  function act(cmd) {
    const input=structuredClone(cmd);
    const result=serial.then(()=>actOnce(input));
    serial=result.catch(()=>{});
    return result;
  }
  return {act,accept:record=>ingest(record),view,records:()=>[...records.values()],
    has:id=>records.has(id),get:id=>records.get(id)};
}
