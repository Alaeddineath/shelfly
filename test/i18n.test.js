'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../i18n.js');

const langs = Object.keys(I.LANGS);
const en = I.STRINGS.en;
const holes = (v) => (typeof v === 'object' ? Object.values(v).join(' ') : v).match(/\{\w+\}/g) || [];

test('every language has every string, with the same placeholders', () => {
  for (const lang of langs) {
    const table = I.STRINGS[lang];
    assert.deepEqual(Object.keys(table).sort(), Object.keys(en).sort(), lang);
    for (const key of Object.keys(en)) {
      assert.equal(typeof table[key], typeof en[key], `${lang}.${key}`);
      const want = new Set(holes(en[key]).filter((h) => h !== '{n}'));
      const got = new Set(holes(table[key]).filter((h) => h !== '{n}'));
      assert.deepEqual([...got].sort(), [...want].sort(), `${lang}.${key}`);
      if (typeof en[key] === 'object') assert.ok(table[key].other, `${lang}.${key} needs an "other" form`);
    }
  }
});

test('Arabic plurals cover every form the language uses', () => {
  for (const [key, v] of Object.entries(I.STRINGS.ar)) {
    if (typeof v !== 'object') continue;
    for (const form of ['zero', 'one', 'two', 'few', 'many', 'other']) assert.ok(v[form], `ar.${key}.${form}`);
  }
});

test('plural forms follow each language', () => {
  assert.equal(I.t('en', 'pagesN', { n: 1 }), '1 page');
  assert.equal(I.t('en', 'pagesN', { n: 12 }), '12 pages');
  assert.equal(I.t('fr', 'pagesLeftN', { n: 0 }), 'Encore 0 page');
  assert.equal(I.t('fr', 'booksN', { n: 2 }), '2 livres');
  assert.equal(I.t('ar', 'pagesN', { n: 2 }), 'صفحتان');
  assert.equal(I.t('ar', 'pagesN', { n: 5 }), '5 صفحات');
  assert.equal(I.t('ar', 'pagesN', { n: 11 }), '11 صفحة');
  assert.equal(I.t('ar', 'booksN', { n: 100 }), '100 كتاب');
});

test('missing keys fall back to English, then to the key itself', () => {
  assert.equal(I.t('xx', 'addBook'), 'Add a book');
  assert.equal(I.t('fr', 'no_such_key'), 'no_such_key');
  assert.equal(I.t('en', 'pageOf', { p: 3, t: 9 }), 'Page 3 of 9');
});
