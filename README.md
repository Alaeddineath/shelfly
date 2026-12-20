<p align="center"><img src="docs/banner.svg" alt="Shelfly: log your pages, know when you'll finish" width="100%"></p>

# Shelfly

A reading tracker that tells you when you'll finish. Each time you read, note the page you reached. Shelfly works out your pace and tells you the day you'll reach the last page, keeps the lines you loved with their page numbers, and shows whether you're on track for your goal this year.

No account, no server, no tracking. Your books stay in your browser and it works offline.

## Features

- **Finish dates.** "At your pace, done by Wed 30 Dec." The forecast uses this book's own pace once you've read it on three different days, and your overall pace from the last two weeks before that. A new reader isn't averaged down by days before they started.
- **Logging in two taps.** Type the page you're on, or tap +5, +10, +25 or +50. Add the minutes and the day if you like, or say "I finished it". Logging a book from Want to read starts it for you, and reaching the last page moves it to Finished.
- **Reading timer.** Start it from a book, put the phone down, and stop it when you're done: the log opens with the minutes filled in. The timer survives a reload.
- **Shelves.** Reading, Want to read, Finished and Set aside, with search (accents and Arabic vowel marks don't matter) and sorting by recent, title, author, progress or rating.
- **Covers without the internet.** Each book gets a drawn cover with its title and author in one of eight colours, picked from the title or chosen by you.
- **Notes and quotes.** Keep a line or a thought with its page. They stay in page order, and Copy gives you the quote with the title, author and page.
- **Yearly goal.** A ring for books finished against your goal, whether you're ahead or behind an even pace through the year, and how many a month you need to get there.
- **Stats by year.** Books finished, pages read, days with reading, your streak and best streak, pages a day, pages an hour (from timed sessions), time spent, pages by month with a dot for each month you finished a book, and your finished books with their ratings.
- **Bring your books.** Import the CSV you export from Goodreads or StoryGraph. Shelves, ratings, page counts and finish dates come across, series tags are trimmed from titles, and books you already have are skipped.
- **Undo.** Deleting a session, a note or a book, moving a shelf, logging pages and importing can all be undone from the message that appears.
- **Three languages.** English, French and Arabic, with right-to-left layout and proper plural forms (Arabic has six).
- **Light and dark.** Follows your device, or pick one.
- **Offline and installable.** A service worker caches the app; add it to your home screen and it opens like an app.
- **Backup.** Save everything to a JSON file and restore it on another device.

Want to look around first? On the empty shelf, tap **Try with sample books**.

## Keyboard

| Key | Action |
| --- | --- |
| N | Add a book |
| / | Search the library |
| Esc | Close a panel |

## Run it

It's plain HTML, CSS and JavaScript with no build step and no dependencies.

```bash
git clone https://github.com/Alaeddineath/shelfly.git
cd shelfly
python3 -m http.server 8000
```

Then open http://localhost:8000. You can also open `index.html` straight from disk; only the offline install needs a web server.

To put it online, turn on GitHub Pages for the `main` branch in the repository settings.

## Tests

```bash
npm test
```

The tests use Node's built-in test runner (Node 18 or newer) and cover new books and shelf moves, logging (forward only, clamped to the page count, finishing), undoing a session, pace over a window, reading speed, finish forecasts, streaks, the yearly goal against an even pace, yearly stats, search with accents and Arabic, note order, the CSV parser (quotes, commas, line breaks), Goodreads and StoryGraph imports, merging without duplicates, backups, the offline file list, and the translations (every key in every language, matching placeholders, Arabic plural forms, every string the page uses).

## Files

| File | What it does |
| --- | --- |
| `core.js` | Books, sessions, pace, forecasts, streaks, goals, stats, CSV import and backups. Pure functions, no DOM. |
| `i18n.js` | English, French and Arabic text. |
| `app.js` | The interface. |
| `styles.css` | Layout, covers, themes and the print layout. |
| `sw.js` | Service worker for offline use. |

## How the numbers work

- **Pace** is pages read in the last 14 days divided by 14, or by the days since your first log if that's more recent.
- **Finish date** is today plus the pages left divided by the pace, rounded up.
- **On track** compares books finished with your goal times the share of the year gone by.
- **Pages an hour** only counts sessions where you recorded the minutes.
- **Streak** counts days in a row with reading, and keeps going until the end of today.

## Privacy

Shelfly stores your books, sessions and notes in your browser's local storage. Nothing is sent anywhere. Use **Settings → Save a backup** to keep a copy or move it to another device.

## License

MIT
