'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../core.js');

const TODAY = '2026-12-20';
const sess = (bookId, date, from, to, minutes = 0) => ({ id: date + from, bookId, date, from, to, minutes });

test('a new book gets sensible defaults and a stable cover', () => {
  const b = C.makeBook({ title: '  Dune ', author: 'Frank Herbert', pages: '412', status: 'reading' }, TODAY);
  assert.equal(b.title, 'Dune');
  assert.equal(b.pages, 412);
  assert.equal(b.page, 0);
  assert.equal(b.startedAt, TODAY);
  assert.equal(b.finishedAt, '');
  assert.equal(b.cover, C.coverFor('Dune'));
  assert.ok(C.COVERS.includes(b.cover));
  const done = C.makeBook({ title: 'X', pages: 200, status: 'done' }, TODAY);
  assert.equal(done.page, 200);
  assert.equal(done.finishedAt, TODAY);
  assert.equal(C.makeBook({ title: 'Y', status: 'nonsense' }, TODAY).status, 'want');
});

test('initials skip leading articles', () => {
  assert.equal(C.initials('The Name of the Wind'), 'NO');
  assert.equal(C.initials('Le Petit Prince'), 'PP');
  assert.equal(C.initials('Dune'), 'D');
  assert.equal(C.initials(''), '?');
});

test('moving shelves keeps dates and pages consistent', () => {
  let b = C.makeBook({ title: 'A', pages: 300, status: 'want' }, '2026-01-01');
  b = C.setStatus(b, 'reading', '2026-02-01');
  assert.equal(b.startedAt, '2026-02-01');
  b = C.setStatus(b, 'done', '2026-03-01');
  assert.equal(b.finishedAt, '2026-03-01');
  assert.equal(b.page, 300);
  assert.equal(C.progress(b), 1);
  b = C.setStatus(b, 'reading', '2026-03-02');
  assert.equal(b.finishedAt, '');
  assert.equal(b.startedAt, '2026-02-01');
});

test('logging reading moves the bookmark forward only', () => {
  const b = C.makeBook({ title: 'A', pages: 100, page: 40, status: 'want' }, TODAY);
  assert.equal(C.logReading(b, 30, 10, TODAY), null);
  assert.equal(C.logReading(b, 40, 10, TODAY), null);
  const r = C.logReading(b, 70, 25, TODAY);
  assert.equal(r.session.from, 40);
  assert.equal(r.session.to, 70);
  assert.equal(r.book.page, 70);
  assert.equal(r.book.status, 'reading', 'logging a want-to-read book starts it');
  assert.equal(r.finished, false);
  const end = C.logReading(r.book, 999, 0, TODAY);
  assert.equal(end.book.page, 100, 'clamped to the page count');
  assert.equal(end.finished, true);
});

test('deleting the latest session moves the bookmark back', () => {
  const b = C.makeBook({ title: 'A', pages: 100, status: 'reading' }, TODAY);
  const r = C.logReading(b, 30, 0, TODAY);
  assert.equal(C.dropSession(r.book, r.session).page, 0);
  const r2 = C.logReading(r.book, 50, 0, TODAY);
  assert.equal(C.dropSession(r2.book, r.session).page, 50, 'an older session leaves the bookmark alone');
});

test('pace averages over the window, but not before the first session', () => {
  const s = [sess('a', '2026-12-19', 0, 30), sess('a', '2026-12-20', 30, 50)];
  assert.equal(C.pace(s, TODAY, 14), 25);
  const old = [sess('a', '2026-11-01', 0, 100), sess('a', '2026-12-20', 100, 128)];
  assert.equal(C.pace(old, TODAY, 14), 2);
  assert.equal(C.pace([], TODAY), 0);
});

test('speed is pages per hour from timed sessions only', () => {
  const s = [sess('a', TODAY, 0, 30, 60), sess('a', TODAY, 30, 60, 0), sess('a', TODAY, 60, 75, 30)];
  assert.equal(C.speed(s), 30);
  assert.equal(C.speed([sess('a', TODAY, 0, 3, 2)]), 0, 'too little time to tell');
});

test('forecast uses the book pace, then the overall pace', () => {
  const book = C.makeBook({ id: 'b', title: 'B', pages: 300, page: 100, status: 'reading' }, TODAY);
  const own = [sess('b', '2026-12-18', 40, 60), sess('b', '2026-12-19', 60, 80), sess('b', '2026-12-20', 80, 100)];
  const f = C.forecast(book, own, TODAY);
  assert.equal(f.pace, 20);
  assert.equal(f.days, 10);
  assert.equal(f.date, '2026-12-30');
  const other = [sess('z', '2026-12-20', 0, 50)];
  assert.equal(C.forecast(book, other, TODAY).days, 4);
  assert.equal(C.forecast(book, [], TODAY), null);
  assert.equal(C.forecast(Object.assign({}, book, { status: 'want' }), own, TODAY), null);
});

test('streak survives until the end of today, and remembers the best run', () => {
  const s = [
    sess('a', '2026-12-01', 0, 5), sess('a', '2026-12-02', 5, 9), sess('a', '2026-12-03', 9, 12), sess('a', '2026-12-04', 12, 20),
    sess('a', '2026-12-18', 20, 30), sess('a', '2026-12-19', 30, 40)
  ];
  assert.deepEqual(C.streak(s, TODAY), { current: 2, best: 4 });
  assert.equal(C.streak(s, '2026-12-21').current, 0);
});

test('goal status compares with an even pace through the year', () => {
  const books = [];
  for (let i = 0; i < 6; i++) books.push(C.makeBook({ title: 'T' + i, status: 'done', finishedAt: '2026-0' + (i + 1) + '-10' }, TODAY));
  books.push(C.makeBook({ title: 'old', status: 'done', finishedAt: '2025-05-01' }, TODAY));
  const g = C.goalStatus(books, 12, 2026, '2026-07-02');
  assert.equal(g.done, 6);
  assert.equal(g.left, 6);
  assert.equal(g.ratio, 0.5);
  assert.ok(Math.abs(g.ahead) < 0.1, 'halfway through the year, halfway there');
  assert.equal(C.goalStatus(books, 12, 2026, '2026-02-01').ahead > 4, true);
  assert.equal(C.goalStatus(books, 5, 2026, TODAY).met, true);
  assert.equal(C.goalStatus(books, 12, 2027, TODAY).ahead, 0, 'a future year has not started');
});

test('year stats add up pages, months and ratings', () => {
  const books = [
    C.makeBook({ id: 'a', title: 'A', pages: 300, status: 'done', rating: 4, finishedAt: '2026-03-05' }, TODAY),
    C.makeBook({ id: 'b', title: 'B', pages: 500, status: 'done', rating: 5, finishedAt: '2026-03-20' }, TODAY),
    C.makeBook({ id: 'c', title: 'C', pages: 100, status: 'done', finishedAt: '2025-12-31' }, TODAY)
  ];
  const s = [sess('a', '2026-03-01', 0, 120, 60), sess('b', '2026-04-02', 0, 80, 30), sess('c', '2025-12-30', 0, 100)];
  const y = C.yearStats(books, s, 2026);
  assert.equal(y.books, 2);
  assert.equal(y.pages, 200);
  assert.equal(y.minutes, 90);
  assert.equal(y.days, 2);
  assert.equal(y.months[2], 120);
  assert.equal(y.months[3], 80);
  assert.equal(y.monthBooks[2], 2);
  assert.equal(y.avgRating, 4.5);
  assert.equal(y.longest.title, 'B');
  assert.deepEqual(C.years(books, s, 2026), [2026, 2025]);
});

test('search ignores case, accents and Arabic vowel marks', () => {
  const books = [
    C.makeBook({ title: "L'Étranger", author: 'Albert Camus' }, TODAY),
    C.makeBook({ title: 'مَوسم الهجرة إلى الشمال', author: 'الطيب صالح' }, TODAY),
    C.makeBook({ title: 'Dune', author: 'Frank Herbert' }, TODAY)
  ];
  assert.equal(C.search(books, 'etranger camus').length, 1);
  assert.equal(C.search(books, 'موسم').length, 1);
  assert.equal(C.search(books, '  ').length, 3);
  assert.deepEqual(C.sortBooks(books, 'title').map((b) => b.title)[0], 'Dune');
});

test('notes stay in page order', () => {
  let b = C.makeBook({ title: 'A' }, TODAY);
  b = C.addNote(b, 'late', 200, TODAY);
  b = C.addNote(b, 'early', 12, TODAY);
  b = C.addNote(b, '   ', 3, TODAY);
  assert.deepEqual(b.notes.map((n) => n.text), ['early', 'late']);
});

test('CSV parser handles quotes, commas and line breaks', () => {
  const rows = C.parseCSV('\uFEFFa,b,c\r\n"x, y","he said ""hi""","two\nlines"\n\n1,2,3');
  assert.deepEqual(rows, [['a', 'b', 'c'], ['x, y', 'he said "hi"', 'two\nlines'], ['1', '2', '3']]);
});

test('imports a Goodreads export', () => {
  const csv = [
    'Book Id,Title,Author,Author l-f,ISBN,My Rating,Number of Pages,Date Read,Date Added,Exclusive Shelf',
    '1,"Dune (Dune, #1)",Frank Herbert,"Herbert, Frank","=""0441013597""",5,658,2026/03/14,2026/01/02,read',
    '2,The Hobbit,J.R.R. Tolkien,"Tolkien, J.R.R.",,0,310,,2026/11/01,currently-reading',
    '3,Circe,Madeline Miller,"Miller, Madeline",,0,,,2026/12/01,to-read'
  ].join('\n');
  const r = C.importCSV(csv, TODAY);
  assert.equal(r.format, 'goodreads');
  assert.equal(r.books.length, 3);
  const [dune, hobbit, circe] = r.books;
  assert.equal(dune.title, 'Dune');
  assert.equal(dune.status, 'done');
  assert.equal(dune.finishedAt, '2026-03-14');
  assert.equal(dune.rating, 5);
  assert.equal(dune.pages, 658);
  assert.equal(hobbit.status, 'reading');
  assert.equal(hobbit.startedAt, '2026-11-01');
  assert.equal(circe.status, 'want');
  assert.equal(circe.pages, 0);
});

test('imports a StoryGraph export and rejects other files', () => {
  const csv = 'Title,Authors,Read Status,Star Rating,Last Date Read\nPiranesi,"Susanna Clarke, Someone",read,4.25,2026/05/02\nBig,X,did-not-finish,,';
  const r = C.importCSV(csv, TODAY);
  assert.equal(r.format, 'storygraph');
  assert.equal(r.books[0].author, 'Susanna Clarke');
  assert.equal(r.books[0].rating, 4);
  assert.equal(r.books[1].status, 'dropped');
  assert.equal(C.importCSV('name,price\napple,3', TODAY), null);
  assert.equal(C.importCSV('', TODAY), null);
});

test('merging an import skips books already on the shelf', () => {
  const mine = [C.makeBook({ title: 'Dune', author: 'Frank Herbert' }, TODAY)];
  const incoming = [C.makeBook({ title: 'dune', author: 'Frank  Herbert' }, TODAY), C.makeBook({ title: 'Circe' }, TODAY)];
  const m = C.mergeBooks(mine, incoming);
  assert.equal(m.added, 1);
  assert.equal(m.skipped, 1);
  assert.equal(m.books.length, 2);
});

test('backups round-trip and drop broken entries', () => {
  const state = C.emptyState();
  state.books.push(C.makeBook({ id: 'a', title: 'A', pages: 100, status: 'reading', page: 20 }, TODAY));
  state.sessions.push(sess('a', TODAY, 0, 20, 15), sess('ghost', TODAY, 0, 5), { bookId: 'a', date: 'bad', from: 0, to: 1 });
  state.goal = 20;
  const back = C.importData(C.exportData(state), TODAY);
  assert.equal(back.books.length, 1);
  assert.equal(back.books[0].page, 20);
  assert.equal(back.sessions.length, 1);
  assert.equal(back.goal, 20);
  assert.equal(C.importData('{"app":"other","books":[]}', TODAY), null);
  assert.equal(C.importData('not json', TODAY), null);
});
