'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('the service worker caches every file the page loads', () => {
  const sw = read('sw.js');
  const files = JSON.parse(/var FILES = (\[[^\]]+\])/.exec(sw)[1].replace(/'/g, '"'));
  const html = read('index.html');
  const local = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]);
  for (const f of local) assert.ok(files.includes(f), f + ' is not cached');
  for (const f of files) if (f !== './') assert.ok(fs.existsSync(path.join(root, f)), f + ' does not exist');
});

test('the manifest points at icons that exist', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.short_name, 'Shelfly');
  for (const icon of m.icons) assert.ok(fs.existsSync(path.join(root, icon.src)), icon.src);
});
