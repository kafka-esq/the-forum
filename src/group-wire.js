// An introduction permits sharing one profile with the proposed group.
// Only a separate signature after seeing the complete roster means "join".
function createGroupWire({sign}){
  const utf8=new TextEncoder();
  const bytes=value=>utf8.encode(JSON.stringify(value));
  const fields=p=>[p.id,p.name,p.box,p.proof];
  const same=(a,b)=>a.id===b.id&&a.name===b.name&&a.box===b.box&&a.proof===b.proof;
  const roomId=(s,targets)=>postDigest(bytes([
    'common-room.pocket.group.v1',s.nonce,s.creator,s.name,s.format,targets.map(fields)
  ]));
  const introduction=(s,p)=>bytes(['common-room.pocket.introduce.v1',s.id,s.creator,s.name,s.format,fields(p)]);
  const approval=(s,id)=>bytes(['common-room.pocket.join.v1',s.id,id]);
  const invalid=()=>Error('This group invitation is incomplete or has changed.');
  function exact(value,keys){
    if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||
       !keys.every(k=>Object.hasOwn(value,k)))throw invalid();
    return value;
  }
  function list(values,min,max){
    if(!Array.isArray(values)||values.length<min||values.length>max)throw invalid();
    return values;
  }
  function label(text,size){
    if(typeof text!=='string'||!text||text.length>size*2||text!==text.trim().normalize('NFC')||
       [...text].length>size||/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(text))throw invalid();
    return text;
  }
  function title(name,format){
    if(format!=='chat'&&format!=='board')throw Error('Choose chat or board.');
    try{return label(name,40);}
    catch{throw Error('Choose a group name of 1 to 40 characters on one line.');}
  }
  function copyProfile(value){
    const {id,name,box,proof}=exact(value,['id','name','box','proof']);
    label(name,64);
    relayDecode(id,32);relayDecode(proof,64);
    // Accept only canonical public keys so alternate byte encodings cannot
    // count as different recipients. TweetNaCl-generated keys have this form.
    const u=relayDecode(box,32);
    if(u[31]>127||(u[31]===127&&u[0]>=237&&u.subarray(1,31).every(b=>b===255)))throw invalid();
    return {id,name,box,proof};
  }
  function roster(profiles){
    const boxes=new Set();
    let last='';
    for(const p of profiles){
      if(p.id<=last||boxes.has(p.box))throw Error('Use different profiles and keys for each group member.');
      last=p.id;boxes.add(p.box);
    }
  }
  async function checkProfiles(profiles){
    roster(profiles);
    const keys=new Map();
    // Test for an unusable box key without needing the local identity secret.
    const probe=nacl.randomBytes(32);
    try{
      for(const p of profiles){
        const {key}=await directWire.checkProfile(p);
        const shared=nacl.scalarMult(probe,relayDecode(p.box,32));
        const valid=shared.some(b=>b!==0);
        shared.fill(0);
        if(!valid)throw Error('Invalid group member key.');
        keys.set(p.id,key);
      }
    }finally{probe.fill(0);}
    return keys;
  }
  async function verify(key,signature,data){
    if(!key||!await relayCrypto().verify('Ed25519',key,relayDecode(signature,64),data))
      throw Error('A group signature does not match. Ask for another copy.');
    return signature;
  }
  async function signed(key,data){
    return verify(key,await sign(data),data);
  }
  async function create(me,others,name,format){
    const creator=copyProfile(me);
    const targets=[creator,...Array.from(list(others,2,2),copyProfile)].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
    const state={id:'',creator:creator.id,name:title(typeof name==='string'?name.trim().normalize('NFC'):name,format),
      format,nonce:relayEncode(nacl.randomBytes(32)),introductions:[],joins:[]};
    const keys=await checkProfiles(targets);
    const key=keys.get(creator.id);
    state.id=await roomId(state,targets);
    state.introductions.push({profile:creator,signature:await signed(key,introduction(state,creator))});
    state.joins.push({id:creator.id,signature:await signed(key,approval(state,creator.id))});
    return {state,targets};
  }
  async function inspect(value,targets){
    // Snapshot all fields before the first await. Never retain aliases to a
    // caller's mutable input across signature or room verification.
    const {id,creator,name,format,nonce,introductions,joins}=exact(value,
      ['id','creator','name','format','nonce','introductions','joins']);
    relayDecode(id,32);relayDecode(creator,32);title(name,format);
    const state={id,creator,name,format,nonce,
      introductions:Array.from(list(introductions,1,3),entry=>{
        const {profile,signature}=exact(entry,['profile','signature']);
        relayDecode(signature,64);
        return {profile:copyProfile(profile),signature};
      }),
      joins:Array.from(list(joins,1,3),entry=>{
        const {id,signature}=exact(entry,['id','signature']);
        relayDecode(id,32);relayDecode(signature,64);
        return {id,signature};
      })};
    const introduced=state.introductions.map(entry=>entry.profile);
    roster(introduced);
    if(!introduced.some(p=>p.id===creator)||!state.joins.some(j=>j.id===creator))throw invalid();
    const complete=introduced.length===3;
    if(!complete&&state.joins.length!==1)throw invalid();
    // Only the founder can validate a partial commitment with their private
    // target list. Invitations and replies omit the nonce until all consent.
    const local=targets!==undefined;
    const profiles=local?Array.from(list(targets,3,3),copyProfile):introduced;
    if(local&&!introduced.every(p=>profiles.some(candidate=>same(candidate,p))))throw invalid();
    if(complete||local){
      relayDecode(nonce,32);
      if(await roomId(state,profiles)!==id)throw invalid();
    }else if(nonce!=='')throw invalid();
    const keys=await checkProfiles(profiles);
    for(const {profile,signature} of state.introductions)
      await verify(keys.get(profile.id),signature,introduction(state,profile));
    let last='';
    for(const join of state.joins){
      if(join.id<=last)throw invalid();
      last=join.id;
      await verify(keys.get(join.id),join.signature,approval(state,join.id));
    }
    return state;
  }
  async function introduce(value,me){
    const profile=copyProfile(me);
    const state=await inspect(value);
    if(state.introductions.length!==1)throw invalid();
    const creator=state.introductions[0].profile;
    if(profile.id===creator.id||profile.box===creator.box)throw invalid();
    const keys=await checkProfiles([profile]);
    return {profile,signature:await signed(keys.get(profile.id),introduction(state,profile))};
  }
  async function join(value,me){
    const profile=copyProfile(me);
    const state=await inspect(value);
    if(state.introductions.length!==3||!state.introductions.some(entry=>same(entry.profile,profile)))
      throw Error('Check the complete list of people before joining.');
    if(state.joins.some(j=>j.id===profile.id))throw Error('This profile already joined.');
    const {key}=await directWire.checkProfile(profile);
    return {id:profile.id,signature:await signed(key,approval(state,profile.id))};
  }
  return Object.freeze({create,inspect,introduce,join});
}
