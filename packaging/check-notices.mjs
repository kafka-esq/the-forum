// Run on a freshly extracted beta after verifying the file checksums.
// Compare against the checkout used for the build, including its dependencies.
import { deepStrictEqual, ok, strictEqual } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const [, , kind, path, ...extra] = process.argv;
ok(path && !extra.length && ['portable', 'website', 'protocol', 'linux'].includes(kind),
  'Use node packaging/check-notices.mjs portable|website|protocol|linux EXTRACTED_DIRECTORY');
const source = name => readFileSync(join(root, name), 'utf8');
const target = name => readFileSync(join(path, name), 'utf8');
const checked = new Set(target('SHA256SUMS').trimEnd().split('\n').map(line => line.slice(66)));
function copy(name, original) {
  ok(checked.has(name), 'Missing checksum for ' + name);
  const value = target(name);
  ok(value.trim().length > 0 && value === original, 'Missing or different notice in ' + name);
}
copy('RIGHTS.txt', source('packaging/RIGHTS.txt'));
copy('PROTOCOL-FILES.json', source('packaging/protocol-kit.json'));
ok(target('START-HERE.txt').includes('RIGHTS.txt'), 'Missing notice pointer');
const proposed = JSON.parse(target('PROTOCOL-FILES.json'));
deepStrictEqual(proposed, [...new Set(proposed)].sort());
if (kind === 'protocol') {
  const expected = [...proposed, 'PROTOCOL-FILES.json', 'RIGHTS.txt', 'START-HERE.txt'];
  deepStrictEqual([...checked].sort(), expected.sort());
  const files = readdirSync(path, {recursive:true, withFileTypes:true})
    .filter(entry => !entry.isDirectory()).map(entry => {
      ok(entry.isFile(), 'Only regular files allowed in the protocol kit');
      const absolute = resolve(entry.parentPath, entry.name);
      return absolute.slice(resolve(path).length + 1).replaceAll('\\', '/');
    });
  deepStrictEqual(files.sort(), [...expected, 'SHA256SUMS'].sort());
  for (const name of proposed) {
    if (!name.endsWith('.md')) ok(target(name) === source(name), 'Source differs in ' + name);
  }
} else {
  const packages = JSON.parse(source('package-lock.json')).packages;
  const terms = {jsqr:'Apache-2.0', 'qrcode-generator':'MIT', tweetnacl:'Unlicense'};
  for (const [name, license] of Object.entries(terms)) {
    const installed = JSON.parse(source('node_modules/' + name + '/package.json'));
    const locked = packages['node_modules/' + name];
    strictEqual(installed.version, locked.version);
    strictEqual(locked.license, license);
    ok(target('RIGHTS.txt').includes(locked.version), 'Missing dependency version for ' + name);
  }
  const qr = source('docs/qr-notices.md');
  const nacl = source('node_modules/tweetnacl/LICENSE');
  copy('docs/qr-notices.md', qr);
  if (kind === 'portable') {
    for (const file of ['node_modules/jsqr/LICENSE', 'node_modules/tweetnacl/LICENSE']) {
      copy(file, source(file));
    }
  } else copy('TWEETNACL-LICENSE.txt', nacl);
  const client = target(kind === 'website' ? 'web/index.html' : 'Common-Room-Client.html');
  ok(client.includes(qr.trim()) && client.includes(nacl.trim()), 'Missing browser notice');
  if (kind === 'linux') {
    copy('NODE-LICENSE.txt', readFileSync(resolve(process.execPath, '../../LICENSE'), 'utf8'));
  }
}
console.log('PASS', kind, 'notice files, checked contents and proposed protocol inventory', proposed.length);
