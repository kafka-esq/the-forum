// Installable browser peer and optional sandbox. A static host has no peer API.
import { browserFiles, writeShell } from '../build.mjs';
import { mkdirSync, copyFileSync } from 'node:fs';
const out = new URL('../dist/web/',import.meta.url);
mkdirSync(out,{recursive:true});
for (const name of browserFiles)
  copyFileSync(new URL('../'+(name==='index.html'?'Common-Room-Client.html':name),import.meta.url),new URL(name,out));
writeShell(out,'browser',browserFiles);
console.log('Browser peer ready in dist/web/. Serve over HTTPS or loopback.');
