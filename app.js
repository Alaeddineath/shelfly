/* Shelfly app: renders the library, book pages and stats, and keeps everything in localStorage. */
(function () {
  'use strict';

  var C = window.ShelflyCore;
  var I = window.ShelflyI18n;
  var KEY = 'shelfly.data', PKEY = 'shelfly.prefs', TKEY = 'shelfly.timer';

  /* ---------- state ---------- */

  function readJSON(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key)); return v || fallback; } catch (e) { return fallback; }
  }

  var data = readJSON(KEY, null);
  if (!data || !Array.isArray(data.books)) data = C.emptyState();
  if (!Array.isArray(data.sessions)) data.sessions = [];
  if (typeof data.goal !== 'number') data.goal = 12;

  var prefs = readJSON(PKEY, {});
  var timer = readJSON(TKEY, null);
  var lang = prefs.lang || pickLang();
  var shelf = prefs.shelf || 'reading';
  var sort = prefs.sort || 'recent';
  var query = '';
  var statsYear = null;
  var undoFn = null, toastTimer = null, clockTimer = null;

  function pickLang() {
    var langs = (navigator.languages || [navigator.language || 'en']).map(function (l) { return String(l).slice(0, 2); });
    for (var i = 0; i < langs.length; i++) if (I.LANGS[langs[i]]) return langs[i];
    return 'en';
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); }
    catch (e) { toast(t('storageFull')); }
  }
  function savePrefs() {
    prefs.lang = lang; prefs.shelf = shelf; prefs.sort = sort;
    try { localStorage.setItem(PKEY, JSON.stringify(prefs)); } catch (e) {}
  }
  function saveTimer() {
    try { if (timer) localStorage.setItem(TKEY, JSON.stringify(timer)); else localStorage.removeItem(TKEY); } catch (e) {}
  }

  function snapshot() { return JSON.stringify(data); }
  function restore(snap) { data = JSON.parse(snap); save(); render(); }

  /* ---------- helpers ---------- */

  function t(key, params) { return I.t(lang, key, params); }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function today() { return C.iso(new Date()); }
  function locale() { return I.LANGS[lang].locale; }
  function num(n, digits) {
    return new Intl.NumberFormat(locale(), { maximumFractionDigits: digits || 0 }).format(n);
  }
  function date(s, opts) {
    var d = C.parseDay(s);
    return d ? new Intl.DateTimeFormat(locale(), opts || { day: 'numeric', month: 'short', year: 'numeric' }).format(d) : '';
  }
  function shortDate(s) {
    var opts = { weekday: 'short', day: 'numeric', month: 'short' };
    if (s.slice(0, 4) !== today().slice(0, 4)) opts.year = 'numeric';
    return date(s, opts);
  }
  function dayLabel(s) {
    var td = today();
    if (s === td) return t('today');
    if (s === C.addDays(td, -1)) return t('yesterday');
    return shortDate(s);
  }
  function duration(min) {
    if (min < 60) return t('minN', { n: min });
    var h = Math.floor(min / 60), m = min % 60;
    return m ? t('hMin', { h: num(h), m: num(m) }) : t('hoursN', { n: h });
  }
  function bookById(id) { return data.books.filter(function (b) { return b.id === id; })[0] || null; }
  function replaceBook(b) { data.books = data.books.map(function (x) { return x.id === b.id ? b : x; }); }
  function bookSessions(id) { return data.sessions.filter(function (s) { return s.bookId === id; }); }
  function lastRead(id) {
    var last = '';
    data.sessions.forEach(function (s) { if (s.bookId === id && s.date > last) last = s.date; });
    return last;
  }
  function byLabel(b) { return b.author ? t('byAuthor', { author: b.author }) : ''; }

  function cover(b, cls) {
    return '<div class="cover c-' + esc(b.cover) + (cls ? ' ' + cls : '') + '" aria-hidden="true">' +
      '<span class="cover-title">' + esc(b.title) + '</span>' +
      (b.author ? '<span class="cover-author">' + esc(b.author) + '</span>' : '') + '</div>';
  }

  function stars(n, cls) {
    var out = '';
    for (var i = 1; i <= 5; i++) out += '<span class="' + (i <= n ? 'on' : '') + '">★</span>';
    return '<span class="stars ' + (cls || '') + '" aria-label="' + esc(t('ratedN', { n: n })) + '">' + out + '</span>';
  }

  function ring(ratio, label, size) {
    var r = 42, c = 2 * Math.PI * r, off = c * (1 - Math.max(0, Math.min(1, ratio)));
    return '<svg class="ring" viewBox="0 0 100 100" width="' + (size || 120) + '" height="' + (size || 120) + '" aria-hidden="true">' +
      '<circle cx="50" cy="50" r="' + r + '" class="ring-bg"/>' +
      '<circle cx="50" cy="50" r="' + r + '" class="ring-fg" stroke-dasharray="' + c.toFixed(2) + '" stroke-dashoffset="' + off.toFixed(2) + '"/>' +
      '<text x="50" y="50" class="ring-text">' + esc(label) + '</text></svg>';
  }

  function forecastLine(b) {
    if (!b.pages) return t('addPagesHint');
    var f = C.forecast(b, data.sessions, today());
    if (!f) return t('noForecast');
    if (!f.days) return t('lastPage');
    return t('finishBy', { date: shortDate(f.date), n: f.days });
  }

  /* ---------- static text and chrome ---------- */

  function applyLang() {
    var L = I.LANGS[lang];
    document.documentElement.lang = lang;
    document.documentElement.dir = L.dir;
    $$('[data-i18n]').forEach(function (n) { n.textContent = t(n.dataset.i18n); });
    $$('[data-i18n-title]').forEach(function (n) { n.title = t(n.dataset.i18nTitle); });
    $$('[data-i18n-aria]').forEach(function (n) { n.setAttribute('aria-label', t(n.dataset.i18nAria)); });
    $$('[data-i18n-ph]').forEach(function (n) { n.placeholder = t(n.dataset.i18nPh); });
    $('#lang').innerHTML = Object.keys(I.LANGS).map(function (k) {
      return '<option value="' + k + '"' + (k === lang ? ' selected' : '') + '>' + I.LANGS[k].name + '</option>';
    }).join('');
    $('#f-status').innerHTML = C.STATUSES.map(function (s) { return '<option value="' + s + '">' + esc(t('shelf_' + s)) + '</option>'; }).join('');
    renderThemeSeg();
  }

  function currentTheme() { return prefs.theme === 'light' || prefs.theme === 'dark' ? prefs.theme : 'system'; }
  function setTheme(k) {
    prefs.theme = k;
    if (k === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = k;
    savePrefs();
    renderThemeSeg();
  }
  function renderThemeSeg() {
    $('#theme-seg').innerHTML = ['system', 'light', 'dark'].map(function (k) {
      return '<button type="button" role="radio" aria-checked="' + (currentTheme() === k) + '" data-theme-key="' + k + '">' + esc(t('theme_' + k)) + '</button>';
    }).join('');
  }

  /* ---------- routing ---------- */

  function route() {
    var h = location.hash.replace(/^#\/?/, '');
    if (h === 'stats') return { view: 'stats' };
    var m = /^book\/(.+)$/.exec(h);
    if (m) return { view: 'book', id: decodeURIComponent(m[1]) };
    return { view: 'library' };
  }

  function render() {
    var r = route();
    ['library', 'book', 'stats'].forEach(function (v) { $('#view-' + v).hidden = v !== r.view; });
    $('#nav-library').setAttribute('aria-current', r.view !== 'stats' ? 'page' : 'false');
    $('#nav-stats').setAttribute('aria-current', r.view === 'stats' ? 'page' : 'false');
    $('#add-btn').hidden = r.view !== 'library';
    if (r.view === 'stats') renderStats();
    else if (r.view === 'book') renderBook(r.id);
    else renderLibrary();
    renderTimer();
  }

  /* ---------- library ---------- */

  function renderLibrary() {
    var v = $('#view-library');
    if (!data.books.length) {
      v.innerHTML =
        '<div class="empty">' +
        '<svg class="empty-art" viewBox="0 0 200 140" aria-hidden="true">' +
        '<rect x="20" y="122" width="160" height="8" rx="4" class="shelf-line"/>' +
        '<rect x="40" y="40" width="26" height="82" rx="4" class="sp1"/><rect x="70" y="56" width="22" height="66" rx="4" class="sp2"/>' +
        '<rect x="96" y="30" width="28" height="92" rx="4" class="sp3"/><rect x="132" y="48" width="24" height="74" rx="4" class="sp4" transform="rotate(12 144 85)"/>' +
        '</svg>' +
        '<h1>' + esc(t('emptyTitle')) + '</h1><p>' + esc(t('emptyHint')) + '</p>' +
        '<div class="btn-row center">' +
        '<button class="btn primary" data-action="add">' + esc(t('addFirst')) + '</button>' +
        '<button class="btn" data-action="import-csv">' + esc(t('importCsv')) + '</button>' +
        '<button class="btn ghost" data-action="sample">' + esc(t('trySample')) + '</button></div></div>';
      return;
    }

    var td = today();
    var reading = data.books.filter(function (b) { return b.status === 'reading'; })
      .sort(function (a, b) { var la = lastRead(a.id) || a.startedAt, lb = lastRead(b.id) || b.startedAt; return la < lb ? 1 : la > lb ? -1 : 0; });
    var pagesToday = C.pagesByDay(data.sessions)[td] || 0;
    var st = C.streak(data.sessions, td);
    var year = +td.slice(0, 4);
    var g = C.goalStatus(data.books, data.goal, year, td);

    var html = '<div class="lib-head"><h1>' + esc(t('library')) + '</h1><div class="chips">' +
      '<span class="chip"><b>' + num(pagesToday) + '</b> ' + esc(t('pagesToday', { n: pagesToday })) + '</span>' +
      streakChip(st, pagesToday) +
      (g.goal ? '<a class="chip link" href="#/stats">' + esc(t('goalChip', { d: num(g.done), g: num(g.goal) })) + '</a>' : '') +
      '</div></div>';

    if (reading.length) {
      html += '<h2 class="sec-title">' + esc(t('currentlyReading')) + '</h2><div class="now-list">' +
        reading.map(nowCard).join('') + '</div>';
    }

    var c = C.counts(data.books);
    html += '<div class="shelf-bar"><div class="shelf-tabs" role="tablist" aria-label="' + esc(t('shelf')) + '">' +
      C.STATUSES.concat(['all']).map(function (s) {
        var n = s === 'all' ? data.books.length : c[s];
        return '<button role="tab" aria-selected="' + (shelf === s) + '" data-shelf="' + s + '">' +
          esc(t('shelf_' + s)) + ' <span class="count">' + num(n) + '</span></button>';
      }).join('') + '</div>' +
      '<div class="tools"><label class="search"><span class="sr">' + esc(t('search')) + '</span>' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' +
      '<input id="search" type="search" value="' + esc(query) + '" placeholder="' + esc(t('searchPh')) + '" autocomplete="off"></label>' +
      '<label class="sort"><span class="sr">' + esc(t('sortBy')) + '</span><select id="sort">' +
      C.SORTS.map(function (s) { return '<option value="' + s + '"' + (s === sort ? ' selected' : '') + '>' + esc(t('sort_' + s)) + '</option>'; }).join('') +
      '</select></label></div></div><div id="grid" class="grid"></div>';

    v.innerHTML = html;
    renderGrid();
  }

  /* The streak chip nudges gently when today's reading would keep or start a streak. */
  function streakChip(st, pagesToday) {
    if (!st.current) return '<span class="chip">' + esc(t('startStreak')) + '</span>';
    if (!pagesToday) return '<span class="chip warn">' + esc(t('keepStreak', { n: st.current })) + '</span>';
    return '<span class="chip hot">' + esc(t('streakN', { n: st.current })) + '</span>';
  }

  function nowCard(b) {
    var p = C.progress(b);
    return '<article class="now-card">' +
      '<a class="now-cover" href="#/book/' + encodeURIComponent(b.id) + '" tabindex="-1">' + cover(b) + '</a>' +
      '<div class="now-main">' +
      '<a class="now-title" href="#/book/' + encodeURIComponent(b.id) + '">' + esc(b.title) + '</a>' +
      (b.author ? '<div class="muted">' + esc(b.author) + '</div>' : '') +
      (b.pages ? '<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(p * 100) + '"><span style="width:' + (p * 100).toFixed(1) + '%"></span></div>' +
        '<div class="now-meta"><span>' + esc(t('pageOf', { p: num(b.page), t: num(b.pages) })) + '</span><span>' + num(Math.round(p * 100)) + '%</span></div>' : '') +
      '<p class="forecast">' + esc(forecastLine(b)) + '</p>' +
      '<div class="now-actions"><button class="btn small primary" data-action="log" data-id="' + esc(b.id) + '">' + esc(t('logPages')) + '</button>' +
      '<button class="btn small" data-action="timer" data-id="' + esc(b.id) + '">' + esc(t('startTimer')) + '</button></div>' +
      '</div></article>';
  }

  function renderGrid() {
    var grid = $('#grid');
    if (!grid) return;
    var list = shelf === 'all' ? data.books : data.books.filter(function (b) { return b.status === shelf; });
    list = C.sortBooks(C.search(list, query), sort);
    if (!list.length) {
      grid.innerHTML = '<p class="grid-empty">' + esc(query ? t('noMatch') : t('emptyShelf_' + shelf)) + '</p>';
      return;
    }
    grid.innerHTML = list.map(function (b) {
      var sub = '';
      if (b.status === 'reading' && b.pages) sub = '<div class="bar thin"><span style="width:' + (C.progress(b) * 100).toFixed(1) + '%"></span></div>';
      else if (b.status === 'done') sub = b.rating ? stars(b.rating, 'small') : '<span class="muted small">' + esc(date(b.finishedAt)) + '</span>';
      else if (b.pages) sub = '<span class="muted small">' + esc(t('pagesN', { n: b.pages })) + '</span>';
      return '<a class="tile" href="#/book/' + encodeURIComponent(b.id) + '">' + cover(b) +
        '<span class="tile-title">' + esc(b.title) + '</span>' +
        (b.author ? '<span class="tile-author">' + esc(b.author) + '</span>' : '') + sub + '</a>';
    }).join('');
  }

  /* ---------- book page ---------- */

  function renderBook(id) {
    var v = $('#view-book');
    var b = bookById(id);
    if (!b) {
      v.innerHTML = '<div class="empty"><h1>' + esc(t('notFound')) + '</h1><a class="btn" href="#/">' + esc(t('backToLibrary')) + '</a></div>';
      return;
    }
    var ss = bookSessions(id).sort(function (a, c) { return a.date < c.date ? 1 : a.date > c.date ? -1 : c.to - a.to; });
    var minutes = ss.reduce(function (s, x) { return s + (x.minutes || 0); }, 0);
    var p = C.progress(b);
    var bp = C.pace(ss, today(), 14);
    var timing = timer && timer.bookId === b.id;

    var html = '<a class="back" href="#/"><span aria-hidden="true" class="flip">←</span> ' + esc(t('library')) + '</a>' +
      '<div class="book-hero">' + cover(b, 'big') +
      '<div class="book-info"><h1>' + esc(b.title) + '</h1>' +
      (b.author ? '<p class="author">' + esc(byLabel(b)) + '</p>' : '') +
      '<div class="meta">' + (b.pages ? '<span>' + esc(t('pagesN', { n: b.pages })) + '</span>' : '') +
      '<span>' + esc(t('addedOn', { date: date(b.addedAt) })) + '</span></div>' +
      '<div class="hero-row"><label class="field inline"><span>' + esc(t('shelf')) + '</span><select id="book-shelf">' +
      C.STATUSES.map(function (s) { return '<option value="' + s + '"' + (s === b.status ? ' selected' : '') + '>' + esc(t('shelf_' + s)) + '</option>'; }).join('') +
      '</select></label>' +
      '<div class="rate" role="group" aria-label="' + esc(t('yourRating')) + '">' +
      [1, 2, 3, 4, 5].map(function (n) {
        return '<button type="button" class="star' + (n <= b.rating ? ' on' : '') + '" data-action="rate" data-n="' + n + '" aria-pressed="' + (n <= b.rating) + '" aria-label="' + esc(t('rateN', { n: n })) + '">★</button>';
      }).join('') + '</div></div>' +
      '<div class="btn-row"><button class="btn small" data-action="edit">' + esc(t('edit')) + '</button>' +
      (b.status !== 'done' ? '<button class="btn small" data-action="timer" data-id="' + esc(b.id) + '"' + (timing ? ' disabled' : '') + '>' + esc(timing ? t('timing') : t('startTimer')) + '</button>' : '') +
      '</div></div></div>';

    // Progress
    html += '<div class="cols"><section class="card progress-card"><h2>' + esc(t('progress')) + '</h2>';
    if (b.status === 'done') {
      html += '<div class="done-row">' + ring(1, '✓', 96) + '<div><p class="big-line">' + esc(t('finishedOnDate', { date: date(b.finishedAt) })) + '</p>' +
        (b.startedAt && b.finishedAt ? '<p class="muted">' + esc(t('tookDays', { n: Math.max(1, C.daysBetween(b.startedAt, b.finishedAt) + 1) })) + '</p>' : '') +
        (!b.rating ? '<p class="muted">' + esc(t('rateHint')) + '</p>' : '') + '</div></div>';
    } else {
      html += '<div class="progress-row">' + ring(p, b.pages ? num(Math.round(p * 100)) + '%' : num(b.page), 96) +
        '<div><p class="big-line">' + esc(b.pages ? t('pageOf', { p: num(b.page), t: num(b.pages) }) : t('onPage', { p: num(b.page) })) + '</p>' +
        (b.pages ? '<p class="muted">' + esc(t('pagesLeftN', { n: C.pagesLeft(b) })) + '</p>' : '') +
        '<p class="forecast">' + esc(b.status === 'reading' || !b.pages ? forecastLine(b) : t('startHint')) + '</p></div></div>' +
        '<form class="inline-log" id="inline-log"><label class="field inline"><span>' + esc(t('nowOnPage')) + '</span>' +
        '<input id="inline-page" type="number" inputmode="numeric" min="' + (b.page + 1) + '"' + (b.pages ? ' max="' + b.pages + '"' : '') + ' placeholder="' + (b.page + 10) + '"></label>' +
        '<button class="btn primary">' + esc(t('save')) + '</button>' +
        '<button type="button" class="btn ghost" data-action="log" data-id="' + esc(b.id) + '">' + esc(t('moreDetails')) + '</button></form>' +
        '<div class="quick">' + [5, 10, 25, 50].map(function (n) {
          return '<button type="button" class="pill" data-action="plus" data-n="' + n + '">+' + num(n) + '</button>';
        }).join('') +
        (b.pages ? '<button type="button" class="pill accent" data-action="finish">' + esc(t('markFinished')) + '</button>' : '') + '</div>';
    }
    html += '</section>';

    // Reading summary
    html += '<section class="card"><h2>' + esc(t('yourReading')) + '</h2><dl class="facts">' +
      fact(t('timeRead'), minutes ? duration(minutes) : '—') +
      fact(t('sessions'), num(ss.length)) +
      fact(t('bookPace'), bp ? t('perDay', { n: num(bp, 1) }) : '—') +
      fact(t('started'), b.startedAt ? date(b.startedAt) : '—') +
      (b.finishedAt ? fact(t('finished'), date(b.finishedAt)) : '') +
      '</dl></section></div>';

    // Sessions
    html += '<section class="card"><h2>' + esc(t('sessions')) + '</h2>';
    if (!ss.length) html += '<p class="muted">' + esc(t('noSessions')) + '</p>';
    else {
      html += '<ul class="sessions">' + ss.map(function (s) {
        return '<li><span class="s-day">' + esc(dayLabel(s.date)) + '</span>' +
          '<span class="s-pages"><b>' + esc(t('plusPages', { n: C.sessionPages(s) })) + '</b> <span class="muted">' +
          esc(t('fromTo', { a: num(s.from), b: num(s.to) })) + '</span></span>' +
          '<span class="s-min muted">' + (s.minutes ? esc(duration(s.minutes)) : '') + '</span>' +
          '<button class="icon-btn small" data-action="del-session" data-id="' + esc(s.id) + '" aria-label="' + esc(t('deleteSession')) + '" title="' + esc(t('deleteSession')) + '">' +
          '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></li>';
      }).join('') + '</ul>';
    }
    html += '</section>';

    // Notes
    html += '<section class="card"><h2>' + esc(t('notes')) + '</h2>' +
      '<form id="note-form" class="note-form"><label class="sr" for="note-text">' + esc(t('noteText')) + '</label>' +
      '<textarea id="note-text" rows="2" maxlength="4000" placeholder="' + esc(t('notePh')) + '"></textarea>' +
      '<div class="note-foot"><label class="field inline"><span>' + esc(t('page')) + '</span><input id="note-page" type="number" inputmode="numeric" min="0" value="' + (b.page || '') + '"></label>' +
      '<button class="btn primary small">' + esc(t('addNote')) + '</button></div></form>';
    if (b.notes.length) {
      html += '<ul class="notes">' + b.notes.map(function (n) {
        return '<li><blockquote>' + esc(n.text) + '</blockquote><div class="note-meta">' +
          (n.page ? '<span class="badge">' + esc(t('pShort', { p: num(n.page) })) + '</span>' : '') +
          '<span class="muted small">' + esc(date(n.at)) + '</span><span class="spacer"></span>' +
          '<button class="btn tiny ghost" data-action="copy-note" data-id="' + esc(n.id) + '">' + esc(t('copy')) + '</button>' +
          '<button class="btn tiny ghost danger" data-action="del-note" data-id="' + esc(n.id) + '">' + esc(t('remove')) + '</button></div></li>';
      }).join('') + '</ul>';
    } else html += '<p class="muted">' + esc(t('noNotes')) + '</p>';
    html += '</section>';

    v.innerHTML = html;
    v.dataset.id = b.id;
  }

  function fact(k, val) { return '<div><dt>' + esc(k) + '</dt><dd>' + esc(val) + '</dd></div>'; }

  /* ---------- stats ---------- */

  function renderStats() {
    var v = $('#view-stats');
    var td = today();
    var cur = +td.slice(0, 4);
    var ys = C.years(data.books, data.sessions, cur);
    if (!statsYear || ys.indexOf(statsYear) < 0) statsYear = cur;
    var y = C.yearStats(data.books, data.sessions, statsYear);
    var g = C.goalStatus(data.books, data.goal, statsYear, td);
    var st = C.streak(data.sessions, td);
    var isCur = statsYear === cur;
    var speed = C.speed(data.sessions.filter(function (s) { return s.date.slice(0, 4) === String(statsYear); }));

    var html = '<div class="stats-head"><h1>' + esc(t('stats')) + '</h1>' +
      '<label><span class="sr">' + esc(t('year')) + '</span><select id="year">' +
      ys.map(function (yy) { return '<option' + (yy === statsYear ? ' selected' : '') + ' value="' + yy + '">' + yy + '</option>'; }).join('') +
      '</select></label></div>';

    // Goal
    var status;
    if (!g.goal) status = t('noGoal');
    else if (g.met) status = t('goalMet');
    else if (statsYear > cur) status = t('goalFuture');
    else if (statsYear < cur) status = t('goalMissed', { n: g.left });
    else if (g.ahead >= 1) status = t('aheadN', { n: Math.floor(g.ahead) });
    else if (g.ahead <= -1) status = t('behindN', { n: Math.ceil(-g.ahead) });
    else status = t('onTrack');
    html += '<section class="card goal-card">' + ring(g.goal ? g.ratio : 0, g.goal ? num(g.done) + '/' + num(g.goal) : num(g.done), 128) +
      '<div class="goal-main"><h2>' + esc(t('goalTitle', { year: statsYear })) + '</h2>' +
      '<p class="big-line">' + esc(status) + '</p>' +
      (g.goal && !g.met && isCur && g.perMonth ? '<p class="muted">' + esc(t('perMonthNeeded', { n: num(g.perMonth, 1) })) + '</p>' : '') +
      '<label class="field inline goal-input"><span>' + esc(t('goalLabel')) + '</span><input id="goal" type="number" inputmode="numeric" min="0" max="1000" value="' + (data.goal || '') + '" placeholder="12"></label>' +
      '</div></section>';

    // Tiles
    html += '<div class="tiles">' +
      tile(num(y.books), t('booksFinished')) +
      tile(num(y.pages), t('pagesRead')) +
      tile(num(y.days), t('readingDays')) +
      (isCur ? tile(num(st.current), t('dayStreak'), t('bestN', { n: st.best })) : '') +
      (isCur ? tile(num(C.pace(data.sessions, td, 14), 1), t('pagesPerDay'), t('lastTwoWeeks')) : '') +
      tile(speed ? num(speed) : '—', t('pagesPerHour')) +
      tile(y.minutes ? duration(y.minutes) : '—', t('timeRead')) +
      '</div>';

    // Months chart
    html += '<section class="card"><h2>' + esc(t('pagesByMonth')) + '</h2>' + monthChart(y) + '</section>';

    // Finished books
    html += '<section class="card"><h2>' + esc(t('finishedInYear', { year: statsYear })) + '</h2>';
    if (y.finished.length) {
      html += '<p class="muted">' +
        [y.avgRating ? t('avgRating', { n: num(y.avgRating, 1) }) : '', y.longest ? t('longest', { title: y.longest.title, n: y.longest.pages }) : '']
          .filter(Boolean).map(esc).join(' · ') + '</p>' +
        '<div class="year-shelf">' + y.finished.map(function (b) {
          return '<a class="tile small" href="#/book/' + encodeURIComponent(b.id) + '">' + cover(b) +
            '<span class="tile-title">' + esc(b.title) + '</span>' + (b.rating ? stars(b.rating, 'small') : '') + '</a>';
        }).join('') + '</div>';
    } else html += '<p class="muted">' + esc(t('noneFinished')) + '</p>';
    html += '</section>';

    v.innerHTML = html;
  }

  function tile(value, label, sub) {
    return '<div class="stat"><b>' + esc(value) + '</b><span>' + esc(label) + '</span>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>';
  }

  function monthChart(y) {
    var max = Math.max.apply(null, y.months.concat([1]));
    var W = 600, H = 200, pad = 24, bw = (W - pad * 2) / 12;
    var fmt = new Intl.DateTimeFormat(locale(), { month: 'narrow' });
    var long = new Intl.DateTimeFormat(locale(), { month: 'long' });
    var bars = y.months.map(function (p, i) {
      var h = Math.round((H - 50) * p / max);
      var x = pad + i * bw + bw * 0.18, w = bw * 0.64, top = H - 28 - h;
      var d = new Date(2026, i, 1);
      return '<g><title>' + esc(long.format(d) + ': ' + t('pagesN', { n: p }) + (y.monthBooks[i] ? ', ' + t('booksN', { n: y.monthBooks[i] }) : '')) + '</title>' +
        '<rect x="' + x.toFixed(1) + '" y="' + top + '" width="' + w.toFixed(1) + '" height="' + Math.max(h, p ? 2 : 0) + '" rx="4" class="bar-rect"/>' +
        (y.monthBooks[i] ? '<circle cx="' + (x + w / 2).toFixed(1) + '" cy="' + (top - 10) + '" r="5" class="bar-dot"/>' : '') +
        '<text x="' + (x + w / 2).toFixed(1) + '" y="' + (H - 8) + '" class="bar-label">' + esc(fmt.format(d)) + '</text></g>';
    }).join('');
    return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(t('pagesByMonth')) + '">' +
      '<line x1="' + pad + '" x2="' + (W - pad) + '" y1="' + (H - 28) + '" y2="' + (H - 28) + '" class="axis"/>' + bars + '</svg>' +
      '<p class="legend muted small"><span class="dot"></span> ' + esc(t('dotLegend')) + '</p>';
  }

  /* ---------- timer ---------- */

  function renderTimer() {
    var bar = $('#timer-bar');
    var b = timer && bookById(timer.bookId);
    if (!b) {
      if (timer) { timer = null; saveTimer(); }
      bar.hidden = true;
      document.body.classList.remove('has-timer');
      clearInterval(clockTimer); clockTimer = null;
      return;
    }
    bar.hidden = false;
    document.body.classList.add('has-timer');
    $('#timer-title').textContent = b.title;
    tick();
    if (!clockTimer) clockTimer = setInterval(tick, 1000);
  }
  function tick() {
    if (!timer) return;
    var s = Math.max(0, Math.floor((Date.now() - timer.start) / 1000));
    var h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = s % 60;
    $('#timer-clock').textContent = (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (sec < 10 ? '0' : '') + sec;
  }
  function startTimer(id) {
    if (timer && timer.bookId !== id && !confirm(t('replaceTimer'))) return;
    timer = { bookId: id, start: Date.now() };
    saveTimer();
    render();
  }
  function stopTimer() {
    if (!timer) return;
    var id = timer.bookId;
    var minutes = Math.max(1, Math.round((Date.now() - timer.start) / 60000));
    timer = null; saveTimer(); renderTimer();
    openLog(id, minutes);
  }

  /* ---------- logging ---------- */

  var logId = null;

  function openLog(id, minutes) {
    var b = bookById(id);
    if (!b) return;
    logId = id;
    $('#log-book').textContent = b.title + (b.author ? ' · ' + b.author : '');
    var page = $('#l-page');
    page.min = b.page + 1;
    if (b.pages) page.max = b.pages; else page.removeAttribute('max');
    page.value = '';
    page.placeholder = String(b.page + 10);
    $('#l-minutes').value = minutes || '';
    $('#l-date').value = today();
    $('#l-date').max = today();
    $('#l-quick').innerHTML = [5, 10, 20, 50].map(function (n) { return '<button type="button" class="pill" data-plus="' + n + '">+' + num(n) + '</button>'; }).join('') +
      (b.pages ? '<button type="button" class="pill accent" data-plus="end">' + esc(t('lastPageBtn')) + '</button>' : '');
    updateLogPreview();
    $('#log-dialog').showModal();
    page.focus();
  }

  function updateLogPreview() {
    var b = bookById(logId);
    if (!b) return;
    var v = parseInt($('#l-page').value, 10);
    var out = '', bad = false;
    if (!isFinite(v)) out = t('currentlyOn', { p: num(b.page) });
    else if (v <= b.page) { out = t('pageAfter', { p: num(b.page) }); bad = true; }
    else if (b.pages && v > b.pages) { out = t('pageMax', { p: num(b.pages) }); bad = true; }
    else if (b.pages && v === b.pages) out = t('thatsTheEnd', { n: v - b.page });
    else out = t('plusPages', { n: v - b.page }) + (b.pages ? ' · ' + num(Math.round(v / b.pages * 100)) + '%' : '');
    var el = $('#l-preview');
    el.textContent = out;
    el.classList.toggle('bad', bad);
  }

  /* Apply a reading log, then handle finishing the book. */
  function commitLog(id, to, minutes, day) {
    var b = bookById(id);
    if (!b) return false;
    var before = snapshot();
    var r = C.logReading(b, to, minutes, day || today());
    if (!r) return false;
    data.sessions.push(r.session);
    var nb = r.book;
    if (r.finished) nb = C.setStatus(nb, 'done', day || today());
    replaceBook(nb);
    save();
    if (r.finished) {
      toast(t('finishedToast', { title: b.title }), function () { restore(before); });
      if (route().id !== id) location.hash = '#/book/' + encodeURIComponent(id);
      else render();
    } else {
      toast(t('loggedToast', { n: r.session.to - r.session.from }), function () { restore(before); });
      render();
    }
    return true;
  }

  /* ---------- book dialog ---------- */

  var editId = null, coverPicked = false;

  function openBookDialog(id) {
    var b = id ? bookById(id) : null;
    editId = b ? b.id : null;
    coverPicked = !!b;
    $('#book-dialog-title').textContent = b ? t('editBook') : t('addBook');
    $('#f-title').value = b ? b.title : '';
    $('#f-author').value = b ? b.author : '';
    $('#f-pages').value = b && b.pages ? b.pages : '';
    $('#f-status').value = b ? b.status : (shelf !== 'all' && shelf !== 'dropped' ? shelf : 'reading');
    $('#f-finished').value = b && b.finishedAt ? b.finishedAt : today();
    $('#f-finished').max = today();
    $('#book-delete').hidden = !b;
    $('#title-error').hidden = true;
    var current = b ? b.cover : C.coverFor('');
    $('#f-covers').innerHTML = C.COVERS.map(function (c) {
      return '<label class="swatch c-' + c + '"><input type="radio" name="cover" value="' + c + '"' + (c === current ? ' checked' : '') + '><span class="sr">' + esc(t('cover_' + c)) + '</span></label>';
    }).join('');
    syncBookForm();
    $('#book-dialog').showModal();
    $('#f-title').focus();
  }

  function syncBookForm() {
    var title = $('#f-title').value.trim();
    if (!coverPicked) {
      var auto = C.coverFor(title);
      var r = $('#f-covers input[value="' + auto + '"]');
      if (r) r.checked = true;
    }
    var picked = ($('#f-covers input:checked') || {}).value || 'teal';
    $('#cover-preview').innerHTML = cover({ title: title || t('titlePh'), author: $('#f-author').value.trim(), cover: picked });
    $('#f-finished-wrap').hidden = $('#f-status').value !== 'done';
  }

  function saveBookDialog() {
    var title = $('#f-title').value.trim();
    if (!title) { $('#title-error').hidden = false; $('#f-title').focus(); return false; }
    var fields = {
      title: title,
      author: $('#f-author').value,
      pages: $('#f-pages').value,
      cover: ($('#f-covers input:checked') || {}).value
    };
    var status = $('#f-status').value;
    var finished = $('#f-finished').value && $('#f-finished').value <= today() ? $('#f-finished').value : today();
    var before = snapshot();
    if (editId) {
      var old = bookById(editId);
      var nb = C.makeBook(Object.assign({}, old, fields, { page: Math.min(old.page, parseInt(fields.pages, 10) || old.page) }), today());
      if (status !== old.status) nb = C.setStatus(nb, status, status === 'done' ? finished : today());
      else if (status === 'done') nb.finishedAt = finished;
      replaceBook(nb);
      save();
      toast(t('savedBook'));
    } else {
      var b = C.makeBook(Object.assign(fields, { status: status, finishedAt: status === 'done' ? finished : '' }), today());
      if (status === 'done' && b.startedAt > b.finishedAt) b.startedAt = b.finishedAt;
      data.books.push(b);
      save();
      if (shelf !== 'all' && shelf !== status) { shelf = status; savePrefs(); }
      toast(t('addedBook', { title: b.title }), function () { restore(before); });
    }
    render();
    return true;
  }

  function deleteBook(id) {
    var b = bookById(id);
    if (!b) return;
    var before = snapshot();
    data.books = data.books.filter(function (x) { return x.id !== id; });
    data.sessions = data.sessions.filter(function (s) { return s.bookId !== id; });
    if (timer && timer.bookId === id) { timer = null; saveTimer(); }
    save();
    location.hash = '#/';
    render();
    toast(t('deletedBook', { title: b.title }), function () { restore(before); location.hash = '#/book/' + encodeURIComponent(id); });
  }

  /* ---------- sample books ---------- */

  function loadSample() {
    var td = today();
    var samples = [
      { title: 'Pride and Prejudice', author: 'Jane Austen', pages: 432, status: 'reading', read: [18, 22, 0, 31, 25, 12, 40, 28, 0, 19, 24] },
      { title: 'كليلة ودمنة', author: 'ابن المقفع', pages: 296, status: 'reading', read: [0, 15, 12, 0, 20, 0, 18] },
      { title: 'Le Petit Prince', author: 'Antoine de Saint-Exupéry', pages: 96, status: 'done', rating: 5, finished: 20 },
      { title: 'Moby-Dick', author: 'Herman Melville', pages: 635, status: 'want' },
      { title: 'Les Misérables', author: 'Victor Hugo', pages: 1463, status: 'want' },
      { title: 'The Count of Monte Cristo', author: 'Alexandre Dumas', pages: 1276, status: 'done', rating: 4, finished: 60 }
    ];
    samples.forEach(function (s) {
      var b = C.makeBook({ title: s.title, author: s.author, pages: s.pages, status: s.status, rating: s.rating || 0,
        addedAt: C.addDays(td, -90), finishedAt: s.finished ? C.addDays(td, -s.finished) : '',
        startedAt: s.finished ? C.addDays(td, -s.finished - 12) : (s.read ? C.addDays(td, -s.read.length) : '') }, td);
      if (s.read) {
        s.read.forEach(function (n, i) {
          if (!n) return;
          var r = C.logReading(b, b.page + n, Math.round(n * 1.9), C.addDays(td, -(s.read.length - 1 - i)));
          if (r) { data.sessions.push(r.session); b = r.book; }
        });
      }
      data.books.push(b);
    });
    shelf = 'reading';
    save(); savePrefs();
    render();
    toast(t('sampleLoaded'));
  }

  /* ---------- toast ---------- */

  function toast(msg, undo) {
    var el = $('#toast');
    $('#toast-text').textContent = msg;
    undoFn = undo || null;
    $('#toast-undo').hidden = !undo;
    el.hidden = false;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); el.hidden = true; undoFn = null; }, undo ? 6000 : 3000);
  }

  /* ---------- files ---------- */

  function download(name, text, type) {
    var url = URL.createObjectURL(new Blob([text], { type: type }));
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function readFile(input, cb) {
    var f = input.files && input.files[0];
    input.value = '';
    if (!f) return;
    var r = new FileReader();
    r.onload = function () { cb(String(r.result)); };
    r.readAsText(f);
  }

  function importCsvText(text) {
    var res = C.importCSV(text, today());
    if (!res) { toast(t('csvFailed')); return; }
    var before = snapshot();
    var m = C.mergeBooks(data.books, res.books);
    data.books = m.books;
    save();
    $('#settings-dialog').open && $('#settings-dialog').close();
    shelf = 'all'; savePrefs();
    location.hash = '#/';
    render();
    toast(t('importedN', { n: m.added }) + (m.skipped ? ' · ' + t('skippedN', { n: m.skipped }) : ''), m.added ? function () { restore(before); } : null);
  }

  /* ---------- events ---------- */

  document.addEventListener('click', function (e) {
    var a = e.target.closest('[data-action]');
    if (a) {
      var act = a.dataset.action, id = a.dataset.id;
      var bid = $('#view-book').dataset.id;
      if (act === 'add') openBookDialog(null);
      else if (act === 'sample') loadSample();
      else if (act === 'import-csv') $('#import-csv').click();
      else if (act === 'log') openLog(id);
      else if (act === 'timer') startTimer(id);
      else if (act === 'edit') openBookDialog(bid);
      else if (act === 'rate') {
        var b = bookById(bid), n = +a.dataset.n;
        b = Object.assign({}, b, { rating: b.rating === n ? 0 : n });
        replaceBook(b); save(); render();
        var star = $('[data-action="rate"][data-n="' + n + '"]');
        if (star) star.focus();
      } else if (act === 'plus') {
        var bk = bookById(bid);
        commitLog(bid, bk.page + (+a.dataset.n), 0);
      } else if (act === 'finish') {
        var bf = bookById(bid);
        commitLog(bid, bf.pages, 0);
      } else if (act === 'del-session') {
        var s = data.sessions.filter(function (x) { return x.id === id; })[0];
        if (!s) return;
        var before = snapshot();
        data.sessions = data.sessions.filter(function (x) { return x.id !== id; });
        var owner = bookById(s.bookId);
        if (owner) replaceBook(C.dropSession(owner, s));
        save(); render();
        toast(t('sessionDeleted'), function () { restore(before); });
      } else if (act === 'del-note') {
        var before2 = snapshot();
        var bn = bookById(bid);
        replaceBook(Object.assign({}, bn, { notes: bn.notes.filter(function (n) { return n.id !== id; }) }));
        save(); render();
        toast(t('noteDeleted'), function () { restore(before2); });
      } else if (act === 'copy-note') {
        var bc = bookById(bid);
        var note = bc.notes.filter(function (n) { return n.id === id; })[0];
        var text = '“' + note.text + '” — ' + bc.title + (bc.author ? ', ' + bc.author : '') + (note.page ? ', ' + t('pShort', { p: note.page }) : '');
        if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast(t('copied')); }, function () { toast(t('copyFailed')); });
        else toast(t('copyFailed'));
      }
      return;
    }
    var tab = e.target.closest('[data-shelf]');
    if (tab) {
      shelf = tab.dataset.shelf; savePrefs();
      $$('[data-shelf]').forEach(function (x) { x.setAttribute('aria-selected', x === tab); });
      renderGrid();
      return;
    }
    var th = e.target.closest('[data-theme-key]');
    if (th) setTheme(th.dataset.themeKey);
    var plus = e.target.closest('[data-plus]');
    if (plus) {
      var lb = bookById(logId);
      var page = $('#l-page');
      var base = parseInt(page.value, 10);
      if (!isFinite(base) || base < lb.page) base = lb.page;
      var nv = plus.dataset.plus === 'end' ? lb.pages : base + (+plus.dataset.plus);
      if (lb.pages) nv = Math.min(nv, lb.pages);
      page.value = nv;
      updateLogPreview();
    }
  });

  document.addEventListener('input', function (e) {
    if (e.target.id === 'search') { query = e.target.value; renderGrid(); }
    else if (e.target.id === 'l-page') updateLogPreview();
    else if (e.target.id === 'f-title' || e.target.id === 'f-author') { if (e.target.id === 'f-title') $('#title-error').hidden = true; syncBookForm(); }
  });

  document.addEventListener('change', function (e) {
    var id = e.target.id;
    if (id === 'sort') { sort = e.target.value; savePrefs(); renderGrid(); }
    else if (id === 'lang') { lang = e.target.value; savePrefs(); applyLang(); render(); }
    else if (id === 'year') { statsYear = +e.target.value; renderStats(); }
    else if (id === 'goal') { data.goal = Math.max(0, Math.min(1000, parseInt(e.target.value, 10) || 0)); save(); renderStats(); $('#goal').focus(); }
    else if (id === 'f-status') syncBookForm();
    else if (e.target.name === 'cover') { coverPicked = true; syncBookForm(); }
    else if (id === 'book-shelf') {
      var bid = $('#view-book').dataset.id, b = bookById(bid), before = snapshot();
      replaceBook(C.setStatus(b, e.target.value, today()));
      save(); render();
      toast(t('movedTo', { shelf: t('shelf_' + e.target.value) }), function () { restore(before); });
    }
    else if (id === 'import-csv') readFile(e.target, importCsvText);
    else if (id === 'import-file') readFile(e.target, function (text) {
      var d = C.importData(text, today());
      if (!d) { toast(t('importFailed')); return; }
      if (data.books.length && !confirm(t('replaceConfirm'))) return;
      var before = snapshot();
      data = d; save();
      $('#settings-dialog').close();
      location.hash = '#/';
      render();
      toast(t('restoredN', { n: d.books.length }), function () { restore(before); });
    });
  });

  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (f.id === 'inline-log') {
      e.preventDefault();
      var bid = $('#view-book').dataset.id;
      var v = parseInt($('#inline-page').value, 10);
      if (!isFinite(v) || !commitLog(bid, v, 0)) { toast(t('pageAfter', { p: num(bookById(bid).page) })); $('#inline-page').focus(); }
    } else if (f.id === 'note-form') {
      e.preventDefault();
      var nb = $('#view-book').dataset.id, b = bookById(nb);
      var text = $('#note-text').value;
      if (!text.trim()) { $('#note-text').focus(); return; }
      replaceBook(C.addNote(b, text, $('#note-page').value, today()));
      save(); render();
      toast(t('noteAdded'));
      $('#note-text').focus();
    }
  });

  $('#book-form').addEventListener('submit', function (e) {
    var sub = e.submitter;
    if (sub && sub.value === 'save') {
      if (!saveBookDialog()) e.preventDefault();
    }
  });
  $('#book-delete').addEventListener('click', function () {
    var id = editId;
    $('#book-dialog').close();
    deleteBook(id);
  });

  $('#log-form').addEventListener('submit', function (e) {
    var sub = e.submitter;
    if (!sub || sub.value !== 'save') return;
    var v = parseInt($('#l-page').value, 10);
    var day = $('#l-date').value && $('#l-date').value <= today() ? $('#l-date').value : today();
    if (!isFinite(v) || !commitLog(logId, v, $('#l-minutes').value, day)) {
      e.preventDefault();
      updateLogPreview();
      $('#l-preview').classList.add('bad');
      $('#l-page').focus();
    }
  });

  $('#add-btn').addEventListener('click', function () { openBookDialog(null); });
  $('#settings-btn').addEventListener('click', function () { $('#settings-dialog').showModal(); });
  $('#theme-btn').addEventListener('click', function () {
    var dark = document.documentElement.dataset.theme === 'dark' ||
      (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
    setTheme(dark ? 'light' : 'dark');
  });
  $('#timer-stop').addEventListener('click', stopTimer);
  $('#timer-cancel').addEventListener('click', function () {
    if (timer && Date.now() - timer.start > 60000 && !confirm(t('discardConfirm'))) return;
    timer = null; saveTimer(); render();
  });
  $('#toast-undo').addEventListener('click', function () {
    var fn = undoFn;
    $('#toast').hidden = true; undoFn = null;
    if (fn) { fn(); toast(t('undone')); }
  });
  $('#import-csv-btn').addEventListener('click', function () { $('#import-csv').click(); });
  $('#import-btn').addEventListener('click', function () { $('#import-file').click(); });
  $('#export-btn').addEventListener('click', function () {
    download('shelfly-backup-' + today() + '.json', C.exportData(data), 'application/json');
  });
  $('#erase-btn').addEventListener('click', function () {
    if (!confirm(t('eraseConfirm'))) return;
    data = C.emptyState(); timer = null; saveTimer(); save();
    try { localStorage.removeItem(PKEY); } catch (e) {}
    prefs = {}; shelf = 'reading'; sort = 'recent'; query = '';
    setTheme('system');
    $('#settings-dialog').close();
    location.hash = '#/';
    render();
    toast(t('erased'));
  });

  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || document.querySelector('dialog[open]')) return;
    if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openBookDialog(null); }
    else if (e.key === '/') {
      e.preventDefault();
      if (route().view !== 'library') { location.hash = '#/'; render(); }
      var s = $('#search'); if (s) s.focus();
    }
  });

  // Clicking the dark backdrop closes a dialog.
  $$('dialog').forEach(function (d) {
    d.addEventListener('click', function (e) { if (e.target === d) d.close(); });
  });

  // Another tab changed the data: pick it up.
  window.addEventListener('storage', function (e) {
    if (e.key === KEY) { var d = readJSON(KEY, null); if (d && Array.isArray(d.books)) { data = d; render(); } }
    if (e.key === TKEY) { timer = readJSON(TKEY, null); renderTimer(); }
  });

  window.addEventListener('hashchange', function () {
    render();
    window.scrollTo(0, 0);
    var h = $('main .view:not([hidden]) h1');
    if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  });

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').then(function () { $('#offline-note').hidden = false; }, function () {});
  }

  applyLang();
  render();
})();
