import { readFileSync,writeFileSync } from 'node:fs';
const {samples} = JSON.parse(readFileSync(new URL('results/memory-42.json',import.meta.url)));
const x = day => 73+day*13.4;
const y = n => 360-n*0.082;
const series = (key,color) => `<polyline fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" points="${samples.map(s=>[x(s.day),y(s[key])].join(',')).join(' ')}"/>`+
  samples.map(s=>`<circle cx="${x(s.day)}" cy="${y(s[key])}" r="4" fill="${color}" stroke="#fff"/>`).join('');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 936 425" role="img" aria-labelledby="name">
<title id="name">Stored copies of two threads over sixty days, seed 42</title>
<rect width="936" height="425" rx="13" fill="#f7f7f0"/>
<g font-family="system-ui,sans-serif" font-size="14" fill="#193e37">
<text x="30" y="39" font-size="22" font-weight="650">How many devices still have the thread?</text>
<text x="30" y="65">3,000 simulated people · seed 42 · measured at the dots</text>
<circle cx="663" cy="37" r="5" fill="#137661"/><text x="675" y="42">Festival</text>
<circle cx="766" cy="37" r="5" fill="#aa5014"/><text x="778" y="42">Saved guide</text>
${[0,500,1000,1500,2000,2500,3000].map(n=>`<path d="M73 ${y(n)}H877" stroke="#dce3dc"/><text x="59" y="${y(n)+5}" text-anchor="end">${n.toLocaleString('en-US')}</text>`).join('')}
${[0,7,14,21,28,35,42,49,56,60].map(d=>`<text x="${x(d)}" y="384" text-anchor="middle">${d}</text>`).join('')}
<text x="475" y="410" text-anchor="middle">Day</text>
<path d="M542 108V360" stroke="#608579" stroke-dasharray="4,5"/>
<text x="527" y="142" text-anchor="end" font-weight="600">A new reply</text>
<text x="527" y="161" text-anchor="end">Day 35</text>
${series('guide','#aa5014')}${series('festival','#137661')}
<text x="523" y="300" text-anchor="end">522</text><text x="622" y="105" text-anchor="middle">2,986</text>
<text x="891" y="322" fill="#94430b">501</text><text x="891" y="358" fill="#137661">66</text>
</g></svg>`;
writeFileSync(new URL('memory.svg',import.meta.url),svg+'\n');
