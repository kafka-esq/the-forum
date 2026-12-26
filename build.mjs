// Produces two standalone pages. Only the sandbox contains multiple local identities.
import { readFileSync as read, writeFileSync as write } from 'node:fs';
const file = path => read(new URL(path, import.meta.url),'utf8');
const governance = file('src/governance.mjs').replace(/^import .*from '\.\/core\.mjs';$/m,'').replace(/^export\s+/gm,'');
const memory = file('src/memory.mjs').replace(/^export\s+/gm,'');
const lab = file('Memory-Lab.html');
const engine = /\/\/ BEGIN MEMORY ENGINE[\s\S]*?\/\/ END MEMORY ENGINE/;
if (!engine.test(lab)) throw Error('Network lab is missing its shared engine.');
write(new URL('Memory-Lab.html',import.meta.url),
  lab.replace(engine, () => '// BEGIN MEMORY ENGINE\n'+memory+'// END MEMORY ENGINE'));
const shell = file('src/shell.html').replace('/*styles*/', () => file('src/styles.css'));
for(const demo of [false,true]) {
  const js = [
    'const DEMO = '+demo+';',
    ...(demo ? [file('src/core.mjs').replace(/^export\s+/gm,''), memory, governance, file('src/simulator.js')] : []),
    file('src/ui.js')
  ].join('\n');
  if(/<\/script/i.test(js)) throw Error('Unexpected script delimiter');
  write(new URL(demo ? 'Common-Room.html':'index.html',import.meta.url),shell.replace('/*logic*/',()=>js));
}
