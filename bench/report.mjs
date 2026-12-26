// Rebuild the comparison figure and check summary statistics using the raw runs.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const file = name => new URL(name,import.meta.url);
const load = name => [17,42,91].map(seed=>JSON.parse(readFileSync(file('results/'+name+'-'+seed+'.json'))));
const serial=load('serial'), slow=load('slow'), immediate=load('run');
const sum=(rows,fn)=>rows.reduce((total,item)=>total+fn(item),0);
const avg=(rows,fn)=>sum(rows,fn)/rows.length;
const fmt=value=>value.toLocaleString('en-US',{maximumFractionDigits:0});
for (const runs of [immediate,serial,slow]) {
  for (const r of runs) {
    assert.equal(r.count,3000);
    assert.equal(r.posts.length*(r.count-1),r.expected);
    assert.equal(r.received,r.expected);
    assert.equal(r.duplicateStores,0);
    assert.equal(r.readings.at(-1).received,r.received+r.posts.length);
    for (const cut of r.cuts) assert.equal(cut.reached,r.count/2);
  }
  console.log(runs[0].profile,'deliveries',sum(runs,r=>r.received),
    'events',sum(runs,r=>r.traffic.EVENT),'link opens',sum(runs,r=>r.traffic.opened));
  for (const phase of new Set(runs[0].posts.map(p=>p.phase))) {
    const posts=runs.flatMap(r=>r.posts).filter(p=>p.phase===phase);
    console.log(phase,sum(posts,p=>p.by5s)+'/'+sum(posts,p=>p.stayed),'online, within 5 s,',
      sum(posts,p=>p.by5sAll)+'/'+sum(posts,p=>p.eligible),'overall, within 5 s,',
      Math.max(...posts.map(p=>p.lastMs)),'ms worst,',Math.max(...posts.map(p=>p.afterRecoveryMs??0)),'ms after recovery');
  }
}
for (let i=0;i<slow.length;i++) {
  const input = r=>[r.seed,r.readings.map(t=>t.online),r.posts.map(p=>[p.s,p.phase,p.stayed])];
  assert.deepEqual(input(serial[i]),input(slow[i]));
}
const label=(x,y,s,size=16,colour='#27483f',weight=400,anchor='start')=>
  '<text x="'+x+'" y="'+y+'" fill="'+colour+'" font-size="'+size+'" font-weight="'+weight+'" text-anchor="'+anchor+'">'+s+'</text>';
const x=s=>98+(s-77)*48, y=links=>372-links*0.066;
let svg='<svg xmlns="http://www.w3.org/2000/svg" width="1010" height="470" viewBox="0 0 1010 470" font-family="Arial, sans-serif" role="img" aria-label="Live link counts during the half-network outage. Backup calls restore connections sooner."><rect width="1010" height="470" rx="15" fill="#f8f8f3"/>';
svg+=label(36,47,'How fast did the network reconnect?',28,'#163e35',700);
svg+=label(36,78,'1,500 of 3,000 peers online after the outage   ·   Mean active links across three matched runs',17);
for (const n of [0,1000,2000,3000,4000]) {
  svg+='<path d="M98 '+y(n)+' H962" stroke="#d8e1da"/>'+label(82,y(n)+6,fmt(n),15,'#48685f',400,'end');
}
for (let t=78; t<=94; t+=2) svg+=label(x(t),400,(t-78)+' s',15,'#48685f',400,'middle');
svg+='<path d="M146 118V372" stroke="#758982" stroke-dasharray="5 4"/>'+label(156,128,'Half offline',15);
for (const [data,color,name,at] of [[serial,'#995020','Wait for timeout',545],[slow,'#116953','Try a backup',276]]) {
  const coords=[];
  for(let t=77;t<=95;t++){
    const n=avg(data,r=>r.readings[t].links);
    coords.push(x(t)+','+y(n).toFixed(2));
    svg+='<circle r="3.5" cx="'+x(t)+'" cy="'+y(n)+'" fill="'+color+'"/>';
  }
  svg+='<polyline points="'+coords.join(' ')+'" fill="none" stroke="'+color+'" stroke-width="3.5" stroke-linejoin="round"/><path d="M'+at+' 443h28" stroke="'+color+'" stroke-width="4"/>'+label(at+40,449,name,17,color,700);
}
writeFileSync(file('propagation.svg'),svg+'</svg>\n');
