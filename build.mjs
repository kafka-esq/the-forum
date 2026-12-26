// Produces two standalone pages. Only the sandbox contains multiple local identities.
import { readFileSync as read, writeFileSync as write } from 'node:fs';
const file = path => read(new URL(path, import.meta.url),'utf8');
const shell = file('src/shell.html').replace('/*styles*/', () => file('src/styles.css'));
for(const demo of [false,true]) {
  const js = [
    'const DEMO = '+demo+';',
    ...(demo ? [file('src/core.mjs').replace(/^export\s+/gm,''), file('src/simulator.js')] : []),
    file('src/ui.js')
  ].join('\n');
  if(/<\/script/i.test(js)) throw Error('Unexpected script delimiter');
  write(new URL(demo ? 'Common-Room.html':'index.html',import.meta.url),shell.replace('/*logic*/',()=>js));
}
