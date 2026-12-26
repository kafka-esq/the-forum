// The published Markdown table doubles as the review checklist.
// Read the checkout directly so this also works in an extracted portable build.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const doc = new URL('../docs/components.md', import.meta.url);
const content = readFileSync(doc, 'utf8');
const links = line => Array.from(line.matchAll(/\]\(([^)]+)\)/g), m => m[1]);

function sources(dir = '') {
  const files = [];
  for (const entry of readdirSync(join(root, dir), {withFileTypes:true})) {
    const path = dir ? dir + '/' + entry.name : entry.name;
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    if (entry.isDirectory()) {
      if (dir || ['src','board','packaging'].includes(path)) files.push(...sources(path));
    } else if (/\.(?:[cm]?[jt]sx?|py|webmanifest)$/.test(path) ||
               (dir && /\.(?:html|css|sh|cmd|command|json)$/.test(path))) {
      files.push(path);
    }
  }
  return files;
}

test('each component has a reference, a local check and a documented limit', () => {
  const files = new Set(sources());
  const covered = new Set();
  for (const line of content.split('\n')) {
    if (!line.startsWith('| [')) continue;
    const cells = line.split('|').slice(1,-1).map(s => s.trim());
    assert.equal(cells.length, 4, line);
    const [source, lesson, checks, limit] = cells;
    for (const href of links(source)) {
      const file = href.replace(/^\.\.\//, '');
      assert.ok(files.has(file), 'Unknown source in component map: '+file);
      covered.add(file);
    }
    assert.match(lesson, /\]\(https:\/\/[^)]+\).+\w/, source);
    assert.ok(links(checks).some(href =>
      href === 'reader.md' || /^\.\.\/(test|browser-tests|interop|bench|packaging)\/.+\.(mjs|py)$/.test(href)
    ), 'Missing local check for '+source);
    assert.ok(limit, 'Missing limitation for '+source);
  }
  const missing = [...files].filter(file => !covered.has(file)).sort();
  assert.deepEqual(missing, [], 'Add unlisted sources to docs/components.md: '+missing.join(', '));
});

test('component map links resolve to local files without fetching upstream sites', () => {
  for (const href of links(content)) {
    if (href.startsWith('https://')) continue;
    const file = fileURLToPath(new URL(href, doc));
    assert.ok(file.startsWith(root) && statSync(file).isFile(), href);
  }
});
