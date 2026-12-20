/* Shelfly core: books, reading sessions, pace, forecasts, goals and imports.
   Pure functions with no DOM, so they run in the browser and in Node tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ShelflyCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STATUSES = ['reading', 'want', 'done', 'dropped'];
  var COVERS = ['teal', 'plum', 'ochre', 'navy', 'rose', 'forest', 'slate', 'rust'];
  var SORTS = ['recent', 'title', 'author', 'progress', 'rating'];
  var DAY = 86400000;

  /* ---------- dates (local calendar days as YYYY-MM-DD) ---------- */

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseDay(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }
  function addDays(s, n) { var d = parseDay(s); d.setDate(d.getDate() + n); return iso(d); }
  function daysBetween(a, b) { return Math.round((parseDay(b) - parseDay(a)) / DAY); }
  function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function dayOfYear(s) { var d = parseDay(s); return daysBetween(d.getFullYear() + '-01-01', s) + 1; }

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  function toInt(v, min, max) {
    var n = Math.round(Number(v));
    if (!isFinite(n)) n = min;
    return Math.min(max, Math.max(min, n));
  }

  /* ---------- books ---------- */

  function hash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function coverFor(title) { return COVERS[hash(String(title || '').trim().toLowerCase()) % COVERS.length]; }

  function initials(title) {
    var words = String(title || '').replace(/^(the|a|an|le|la|les|l'|un|une)\s+/i, '').split(/\s+/).filter(Boolean);
    if (!words.length) return '?';
    return (words[0][0] + (words[1] ? words[1][0] : '')).toUpperCase();
  }

  function makeBook(f, today) {
    f = f || {};
    var status = STATUSES.indexOf(f.status) >= 0 ? f.status : 'want';
    var pages = toInt(f.pages || 0, 0, 20000);
    var book = {
      id: f.id || uid(),
      title: String(f.title || '').trim(),
      author: String(f.author || '').trim(),
      pages: pages,
      page: toInt(f.page || 0, 0, pages || 20000),
      status: status,
      cover: COVERS.indexOf(f.cover) >= 0 ? f.cover : coverFor(f.title),
      rating: toInt(f.rating || 0, 0, 5),
      addedAt: f.addedAt || today,
      startedAt: f.startedAt || (status === 'reading' || status === 'done' ? today : ''),
      finishedAt: f.finishedAt || (status === 'done' ? today : ''),
      notes: Array.isArray(f.notes) ? f.notes.slice() : []
    };
    if (status === 'done' && book.pages) book.page = book.pages;
    return book;
  }

  /* Move a book to another shelf, keeping dates and pages consistent. */
  function setStatus(book, status, today) {
    var b = Object.assign({}, book, { status: status });
    if ((status === 'reading' || status === 'done') && !b.startedAt) b.startedAt = today;
    if (status === 'done') { b.finishedAt = b.finishedAt || today; if (b.pages) b.page = b.pages; }
    else b.finishedAt = '';
    if (status === 'want') b.startedAt = '';
    return b;
  }

  function progress(book) {
    if (book.status === 'done') return 1;
    if (!book.pages) return 0;
    return Math.min(1, book.page / book.pages);
  }

  function pagesLeft(book) { return book.pages ? Math.max(0, book.pages - book.page) : 0; }

  /* ---------- sessions ---------- */

  /* Record that the reader reached page `to`. Returns the session and the updated book,
     or null when nothing moved forward. */
  function logReading(book, to, minutes, date) {
    var max = book.pages || 20000;
    var target = toInt(to, 0, max);
    if (target <= book.page) return null;
    var session = { id: uid(), bookId: book.id, date: date, from: book.page, to: target, minutes: toInt(minutes || 0, 0, 1440) };
    var b = Object.assign({}, book, { page: target });
    if (b.status === 'want' || b.status === 'dropped') { b.status = 'reading'; b.startedAt = b.startedAt || date; }
    return { session: session, book: b, finished: !!book.pages && target >= book.pages };
  }

  function sessionPages(s) { return Math.max(0, s.to - s.from); }

  /* Undo the bookmark move of a deleted session, if it was the latest one for the book. */
  function dropSession(book, session) {
    if (book.page !== session.to || book.status === 'done') return book;
    return Object.assign({}, book, { page: session.from });
  }

  /* Pages read per day, as { 'YYYY-MM-DD': pages }. */
  function pagesByDay(sessions) {
    var map = {};
    sessions.forEach(function (s) { map[s.date] = (map[s.date] || 0) + sessionPages(s); });
    return map;
  }

  /* Average pages per day over the last `window` days, counting from the first day the
     reader logged anything if that is more recent, so a new reader isn't diluted. */
  function pace(sessions, today, window) {
    window = window || 14;
    var start = addDays(today, -(window - 1));
    var first = null, total = 0;
    sessions.forEach(function (s) {
      if (s.date > today) return;
      if (!first || s.date < first) first = s.date;
      if (s.date >= start) total += sessionPages(s);
    });
    if (!first || !total) return 0;
    var from = first > start ? first : start;
    return total / (daysBetween(from, today) + 1);
  }

  /* Pages per hour, from sessions where the reader recorded the time. */
  function speed(sessions) {
    var pages = 0, minutes = 0;
    sessions.forEach(function (s) { if (s.minutes > 0) { pages += sessionPages(s); minutes += s.minutes; } });
    return minutes >= 5 ? pages / (minutes / 60) : 0;
  }

  /* When will this book be finished at the current pace?
     Uses the book's own pace once it has a few days of history, otherwise the overall pace. */
  function forecast(book, sessions, today) {
    var left = pagesLeft(book);
    if (book.status !== 'reading' || !book.pages) return null;
    if (!left) return { days: 0, date: today, pace: 0 };
    var own = sessions.filter(function (s) { return s.bookId === book.id; });
    var days = {};
    own.forEach(function (s) { days[s.date] = 1; });
    var p = Object.keys(days).length >= 3 ? pace(own, today, 14) : 0;
    if (!p) p = pace(sessions, today, 14);
    if (!p) return null;
    var d = Math.ceil(left / p);
    return { days: d, date: addDays(today, d), pace: p };
  }

  /* Consecutive days with reading, ending today (or yesterday, so the streak survives
     until the end of today). */
  function streak(sessions, today) {
    var map = pagesByDay(sessions);
    var day = map[today] ? today : addDays(today, -1);
    var n = 0;
    while (map[day]) { n++; day = addDays(day, -1); }
    var best = 0, run = 0, prev = null;
    Object.keys(map).filter(function (k) { return map[k] > 0; }).sort().forEach(function (k) {
      run = prev && daysBetween(prev, k) === 1 ? run + 1 : 1;
      if (run > best) best = run;
      prev = k;
    });
    return { current: n, best: best };
  }

  /* ---------- goals and yearly stats ---------- */

  function finishedIn(books, year) {
    var y = String(year);
    return books.filter(function (b) { return b.status === 'done' && b.finishedAt && b.finishedAt.slice(0, 4) === y; });
  }

  /* Where the reader stands against a yearly goal of `goal` books.
     `ahead` is positive when ahead of an even pace through the year. */
  function goalStatus(books, goal, year, today) {
    var done = finishedIn(books, year).length;
    if (!goal) return { goal: 0, done: done };
    var total = isLeap(year) ? 366 : 365;
    var ty = +today.slice(0, 4);
    var elapsed = ty < year ? 0 : ty > year ? total : dayOfYear(today);
    var expected = goal * elapsed / total;
    var left = Math.max(0, goal - done);
    var daysLeft = total - elapsed;
    return {
      goal: goal,
      done: done,
      left: left,
      ratio: Math.min(1, done / goal),
      expected: expected,
      ahead: Math.round((done - expected) * 10) / 10,
      met: done >= goal,
      perMonth: left && daysLeft ? Math.round(left / (daysLeft / (total / 12)) * 10) / 10 : 0
    };
  }

  function yearStats(books, sessions, year) {
    var y = String(year);
    var months = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    var monthBooks = months.slice();
    var pages = 0, minutes = 0, days = {};
    sessions.forEach(function (s) {
      if (s.date.slice(0, 4) !== y) return;
      var p = sessionPages(s);
      months[+s.date.slice(5, 7) - 1] += p;
      pages += p; minutes += s.minutes || 0;
      if (p) days[s.date] = 1;
    });
    var done = finishedIn(books, year);
    done.forEach(function (b) { monthBooks[+b.finishedAt.slice(5, 7) - 1]++; });
    var rated = done.filter(function (b) { return b.rating; });
    var longest = done.reduce(function (a, b) { return !a || b.pages > a.pages ? b : a; }, null);
    return {
      books: done.length,
      pages: pages,
      minutes: minutes,
      days: Object.keys(days).length,
      months: months,
      monthBooks: monthBooks,
      avgRating: rated.length ? Math.round(rated.reduce(function (s, b) { return s + b.rating; }, 0) / rated.length * 10) / 10 : 0,
      longest: longest && longest.pages ? longest : null,
      finished: done.slice().sort(function (a, b) { return a.finishedAt < b.finishedAt ? -1 : 1; })
    };
  }

  /* Years that have any finished book or session, newest first, always including `current`. */
  function years(books, sessions, current) {
    var set = {};
    set[current] = 1;
    books.forEach(function (b) { if (b.finishedAt) set[b.finishedAt.slice(0, 4)] = 1; });
    sessions.forEach(function (s) { set[s.date.slice(0, 4)] = 1; });
    return Object.keys(set).map(Number).sort(function (a, b) { return b - a; });
  }

  /* ---------- library views ---------- */

  function normal(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[\u064B-\u0652]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }

  function search(books, q) {
    var words = normal(q).split(' ').filter(Boolean);
    if (!words.length) return books;
    return books.filter(function (b) {
      var hay = normal(b.title + ' ' + b.author);
      return words.every(function (w) { return hay.indexOf(w) >= 0; });
    });
  }

  function sortBooks(books, by) {
    var list = books.slice();
    var cmp = {
      title: function (a, b) { return normal(a.title).localeCompare(normal(b.title)); },
      author: function (a, b) { return normal(a.author).localeCompare(normal(b.author)) || normal(a.title).localeCompare(normal(b.title)); },
      progress: function (a, b) { return progress(b) - progress(a); },
      rating: function (a, b) { return b.rating - a.rating || normal(a.title).localeCompare(normal(b.title)); },
      recent: function (a, b) {
        var ka = a.finishedAt || a.startedAt || a.addedAt || '', kb = b.finishedAt || b.startedAt || b.addedAt || '';
        return ka < kb ? 1 : ka > kb ? -1 : 0;
      }
    }[by] || null;
    if (cmp) list.sort(cmp);
    return list;
  }

  function counts(books) {
    var c = { reading: 0, want: 0, done: 0, dropped: 0 };
    books.forEach(function (b) { c[b.status]++; });
    return c;
  }

  /* ---------- notes and quotes ---------- */

  function addNote(book, text, page, date) {
    text = String(text || '').trim();
    if (!text) return book;
    var note = { id: uid(), text: text, page: page ? toInt(page, 0, 20000) : 0, at: date };
    var notes = book.notes.concat([note]).sort(function (a, b) { return (a.page || 0) - (b.page || 0); });
    return Object.assign({}, book, { notes: notes });
  }

  /* ---------- CSV import (Goodreads and StoryGraph exports) ---------- */

  function parseCSV(text) {
    text = String(text || '').replace(/^\uFEFF/, '');
    var rows = [], row = [], field = '', i = 0, q = false;
    while (i < text.length) {
      var c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.length > 1 || row[0] !== '') rows.push(row);
        row = [];
      } else field += c;
      i++;
    }
    if (field !== '' || row.length) { row.push(field); if (row.length > 1 || row[0] !== '') rows.push(row); }
    return rows;
  }

  function csvDate(v) {
    var m = /(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/.exec(v || '');
    return m ? m[1] + '-' + pad(+m[2]) + '-' + pad(+m[3]) : '';
  }

  /* Goodreads titles carry the series, like "Dune (Dune, #1)": keep just the title. */
  function cleanTitle(t) { return String(t || '').replace(/\s*\(([^()]*#\d+[^()]*)\)\s*$/, '').trim(); }

  var SHELF = {
    'read': 'done', 'currently-reading': 'reading', 'to-read': 'want',
    'did-not-finish': 'dropped', 'dnf': 'dropped', 'abandoned': 'dropped'
  };

  /* Returns { books, format } or null when the file isn't a known export. */
  function importCSV(text, today) {
    var rows = parseCSV(text);
    if (rows.length < 2) return null;
    var head = rows[0].map(function (h) { return h.trim().toLowerCase(); });
    var col = function () {
      for (var i = 0; i < arguments.length; i++) { var k = head.indexOf(arguments[i]); if (k >= 0) return k; }
      return -1;
    };
    var cTitle = col('title');
    if (cTitle < 0) return null;
    var goodreads = head.indexOf('exclusive shelf') >= 0;
    var storygraph = head.indexOf('read status') >= 0;
    if (!goodreads && !storygraph) return null;
    var cAuthor = col('author', 'authors');
    var cPages = col('number of pages', 'pages');
    var cRating = col('my rating', 'star rating');
    var cShelf = col('exclusive shelf', 'read status');
    var cRead = col('date read', 'last date read');
    var cAdded = col('date added');
    var books = [];
    rows.slice(1).forEach(function (r) {
      var title = cleanTitle(r[cTitle]);
      if (!title) return;
      var status = SHELF[String(r[cShelf] || '').trim().toLowerCase()] || 'want';
      var read = csvDate(r[cRead]);
      var added = csvDate(r[cAdded]) || today;
      var author = String(cAuthor >= 0 ? r[cAuthor] || '' : '').split(',')[0].trim();
      books.push(makeBook({
        title: title, author: author,
        pages: cPages >= 0 ? parseInt(r[cPages], 10) || 0 : 0,
        rating: cRating >= 0 ? Math.round(parseFloat(r[cRating]) || 0) : 0,
        status: status,
        addedAt: added,
        startedAt: status === 'reading' || status === 'done' ? (read || added) : '',
        finishedAt: status === 'done' ? (read || added) : ''
      }, today));
    });
    return { books: books, format: goodreads ? 'goodreads' : 'storygraph' };
  }

  function bookKey(b) { return normal(b.title) + '|' + normal(b.author); }

  /* Add imported books that aren't already in the library. */
  function mergeBooks(existing, incoming) {
    var seen = {};
    existing.forEach(function (b) { seen[bookKey(b)] = 1; });
    var added = [];
    incoming.forEach(function (b) {
      var k = bookKey(b);
      if (seen[k]) return;
      seen[k] = 1;
      added.push(b);
    });
    return { books: existing.concat(added), added: added.length, skipped: incoming.length - added.length };
  }

  /* ---------- backup ---------- */

  function emptyState() { return { version: 1, books: [], sessions: [], goal: 12 }; }

  function exportData(state) {
    return JSON.stringify({ app: 'shelfly', version: 1, books: state.books, sessions: state.sessions, goal: state.goal }, null, 2);
  }

  function importData(text, today) {
    var d;
    try { d = JSON.parse(text); } catch (e) { return null; }
    if (!d || d.app !== 'shelfly' || !Array.isArray(d.books)) return null;
    var books = d.books.filter(function (b) { return b && b.title; }).map(function (b) { return makeBook(b, today); });
    var ids = {};
    books.forEach(function (b) { ids[b.id] = 1; });
    var sessions = (Array.isArray(d.sessions) ? d.sessions : []).filter(function (s) {
      return s && ids[s.bookId] && parseDay(s.date) && typeof s.from === 'number' && typeof s.to === 'number';
    });
    return { version: 1, books: books, sessions: sessions, goal: toInt(d.goal || 0, 0, 1000) };
  }

  return {
    STATUSES: STATUSES, COVERS: COVERS, SORTS: SORTS,
    iso: iso, parseDay: parseDay, addDays: addDays, daysBetween: daysBetween, dayOfYear: dayOfYear, uid: uid,
    coverFor: coverFor, initials: initials, makeBook: makeBook, setStatus: setStatus,
    progress: progress, pagesLeft: pagesLeft,
    logReading: logReading, sessionPages: sessionPages, dropSession: dropSession, pagesByDay: pagesByDay,
    pace: pace, speed: speed, forecast: forecast, streak: streak,
    finishedIn: finishedIn, goalStatus: goalStatus, yearStats: yearStats, years: years,
    normal: normal, search: search, sortBooks: sortBooks, counts: counts, addNote: addNote,
    parseCSV: parseCSV, importCSV: importCSV, mergeBooks: mergeBooks,
    emptyState: emptyState, exportData: exportData, importData: importData
  };
});
