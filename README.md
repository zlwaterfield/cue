<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/readme/readme-header-dark.svg">
  <img alt="cue — Every day is a page. Start typing." src="brand/readme/readme-header-light.svg" width="100%">
</picture>

<p align="center">
  <strong>Daily notes and to-dos for Mac, iPhone and the web.</strong><br>
  Fast, quiet and keyboard-first.
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/week-dark.png">
  <img src="docs/images/week-light.png" alt="Cue's week view: today's notes, to-dos and nested bullets, with tomorrow below">
</picture>

Every day in Cue is a page of text, bullets and to-dos. Open the app and start typing into
today. There are no projects, tags or priorities: just days, and what you wrote on them.
Beside the days sit one scratch page and a few notes you keep; Cue isn't a notebook.

- **The day is the only folder.** Things belong to dates. What didn't get done moves to
  tomorrow with ⌘D.
- **Keyboard first, mouse friendly.** Every action has a shortcut and lives in ⌘K.
- **Fast and safe, or it isn't done.** Nothing waits on a save, and speed is measured
  against budgets (see [Performance](#performance)).

## Features

**Writing.** Text, bullets and to-dos, nested as deep as you like. Markdown shortcuts as you
type (`- `, `[] `, `[x] `), and pasted Markdown lists become real nested items.
Headings, quotes, dividers, **bold** (⌘B), *italic* (⌘I), ~~strikethrough~~, `code` and links show
formatted until you edit the line, which shows its Markdown again. ⌘-click opens a link.

**Organizing.** A week view with today on top, a day view for any date, and ⌘[ / ⌘] to step
between them. Reorder with ⌥↑/⌥↓ or drag and drop, even onto another day. Move anything to
tomorrow (⌘D) or any date (⇧⌘M, which offers the day you picked last first), and select several
lines to act on them together.

<p align="center">
  <img src="docs/images/move-to-date.png" alt="Move to, opened with ⇧⌘M: the to-do being moved at the top, &quot;fri&quot; read as the coming Friday, and a calendar alongside with today ringed and Friday picked" width="80%">
</p>

**Notes.** For what doesn't belong to a day: one scratch page to paste and edit something you'll
probably throw away, and a few notes you star to keep and add to over time. They sit beside
Today and Week (⌘4), one page at a time, and are pages like any day, with the same lines and
shortcuts. ⌘E opens scratch from anywhere and takes you back to the line you left; ⇧⌘N starts
a note, and its first line is its name. Type @ on an empty line to link a note from a day: the
line shows the note's name, opens it with a click, and can be a to-do like any other. This is for
a handful of notes, not a notebook.

<p align="center">
  <img src="docs/images/notes.png" alt="Notes, beside Today and Week: a starred note called Books to read, with Scratch and Gift ideas named above it" width="49%">
  <img src="docs/images/notes-scratch.png" alt="Scratch, holding a draft email, with Copy and Clear beside its title" width="49%">
</p>

**Finding.** ⌘K searches every command, understands dates ("move to fri", "go to oct 31") and
opens a starred note by its name.
⌘F searches every day you've written, ignoring case and accents, and finds a line by what a page
it links to says. ⌘L lists every link you've
written or shared, newest first, and finds one by what its page says (its title, description and
the start of its text) as well as by the words around it.

<p align="center">
  <img src="docs/images/command-palette.png" alt="The ⌘K command palette understanding &quot;move to fri&quot; as a date" width="49%">
  <img src="docs/images/search.png" alt="⌘F search across days, with matches highlighted and each result's date" width="49%">
</p>

**Reliability.** Saves as you type, with undo and redo for everything. Edits survive a crash
(the tests `kill -9` the app to check), a daily snapshot is kept for 14 days, and both apps
export to Markdown or JSON at any time.

**Sync.** Optional on the Mac and iPhone, and off by default. Sign in with Apple, or with your email and
a six-digit code, and edits reach your other devices about a second after you stop typing. It works
offline and never interrupts typing.

**Assistants.** With sync on, connect Claude, ChatGPT or another assistant over MCP to read
your days, add to-dos, check them off and move them, from wherever you're chatting. Nothing it
can call deletes anything. See [usecue.today/assistants](https://www.usecue.today/assistants)
and [docs/MCP.md](docs/MCP.md).

**Web.** The Mac app's editor in a browser, at [app.usecue.today](https://app.usecue.today/). Sign in to keep
your notes: without an account they're only in that browser, which can delete them.

**iPhone.** The same core as the Mac, built for touch: tap a bullet to make it a to-do, tap a
box to check it, swipe to complete or send to tomorrow, and long-press to drag. Like the
Mac, it needs no account; turn on sync to share notes with your Mac. Share a link from any app to add it to today, and a line
that's only a link shows its page. The link button lists every link, like ⌘L on the Mac, and
the Notes tab opens scratch and your starred notes. See [apps/mobile/README.md](apps/mobile/README.md).

**Feel.** One calm column in monochrome graphite, system typography, and light and dark
appearance. The caret is the brand: it holds still while you type and rests after ten idle
seconds.

## Keyboard

| Action | Shortcut |
| --- | --- |
| Command palette | ⌘K |
| Search | ⌘F |
| Links | ⌘L |
| Today · Tomorrow · This week · Notes | ⌘1 · ⌘2 · ⌘3 · ⌘4 |
| Previous / next day (or note) | ⌘[ · ⌘] |
| Scratch, and back | ⌘E |
| New note | ⇧⌘N |
| Clear scratch, or delete the open note | ⌥⌘⌫ |
| Copy the whole page | ⇧⌘C |
| Go to date | ⌘J |
| New item | ⌘N, or just start typing |
| Complete / reopen | ⌘↩ |
| Toggle bullet ↔ to-do | ⇧⌘↩ |
| Indent / outdent | Tab · ⇧Tab |
| Move up / down | ⌥↑ · ⌥↓ |
| Move to tomorrow | ⌘D |
| Move to date | ⇧⌘M |
| Delete item | ⇧⌘⌫ |
| Select lines | Esc, then ⇧↑ / ⇧↓ (⌘A twice for the whole day) |
| Undo / redo | ⌘Z · ⇧⌘Z |
| Every shortcut | ⌘/ |

<p align="center">
  <img src="docs/images/shortcuts.png" alt="The ⌘/ keyboard shortcuts sheet" width="80%">
</p>

## Performance

Every number comes from `pnpm bench`, which drives the real packaged Mac app, and each has a
budget it must stay under.

| Measure | Result | Budget |
| --- | --- | --- |
| Launch → ready to type (5 years of notes) | 240 ms | ≤ 400 ms |
| Keystroke → frame rendered | 1.5 ms · p95 3.7 ms | ≤ 12 ms |
| Enter → new line rendered | 2.0 ms · p95 5.4 ms | ≤ 16 ms |
| ⌘↩ → to-do toggled | 7.6 ms · p95 11 ms | ≤ 16 ms |
| ⌘[ → previous day rendered | 10 ms · p95 13 ms | ≤ 50 ms |
| Search 36,543 items | 0.5 ms · p95 6.6 ms | ≤ 50 ms |
| Memory, idle after launch | 108 MB | |
| Download (.dmg) | 122 MB | |

<sub>Apple M4 Pro, macOS 26.6, packaged arm64 build on a 120 Hz display. Budgets apply to the
p95. `pnpm bench` prints the full table, including indent, reorder, storage and bundle size.</sub>

It's fast because a keystroke re-renders exactly one line, writes happen in the background
within 40 ms, and only the days on screen are loaded. Cue runs on Electron because Chromium's
text editing is the most reliable base for an editor like this. The cost is a bigger download
and more memory than a native app, and the budgets keep the rest honest.

```sh
pnpm package
pnpm bench            # prints the table
pnpm bench --check    # exits non-zero if anything misses its budget
```

## Getting started

Download Cue from [usecue.today/download](https://www.usecue.today/download): the Mac app for
Apple silicon, signed and notarized, and the iPhone app on the App Store. Both are free and work
offline with no account. On any other computer, open the [web app](https://app.usecue.today/). Syncing
them together needs an account (Sign in with Apple, or an emailed code), and that’s free as well.

The Mac app keeps itself up to date: it downloads a new version in the background and
installs it the next time you quit, or straight away from Settings ▸ About. Check for
Updates… is in the Cue menu and in ⌘K.

### Build it yourself

Build Cue from source on an Apple silicon Mac with Node 24+ and pnpm:

```sh
git clone https://github.com/zlwaterfield/cue.git
cd cue
pnpm install:all   # the Mac, web and iPhone apps, each with its own lockfile
pnpm dev           # run the Mac app with hot reload
pnpm package       # or build apps/desktop/release/mac-arm64/Cue.app
```

Development builds run as "Cue Dev" and keep their data separate from the packaged app, so
working on Cue can't touch your notes.

For the iPhone app, see [apps/mobile/README.md](apps/mobile/README.md). It needs Xcode 26 and a sync
server: your own Supabase project, set up as in [docs/SYNC.md](docs/SYNC.md).

## Your data

- On the Mac, everything lives in one SQLite file at
  `~/Library/Application Support/Cue/cue.sqlite`, with daily snapshots in `Backups/`.
- No telemetry, analytics or tracking. Without sync, the only server Cue talks to is GitHub,
  when the Mac app asks every few hours whether there's a newer version. That request carries
  nothing about you or your notes, and builds from source never make it.
- With sync on, your notes are also stored on the sync server (Cue's, or your own if you
  build it yourself). Turning sync off keeps every note on your Mac, and you can delete the
  account from Settings.
- File ▸ Export as Markdown writes one file per day, and one per note in a `Notes` folder;
  Export JSON Backup writes everything.
  On the iPhone, Settings → Your notes shares the same two: the Markdown as a zip, the
  backup as the file the Mac imports.
- The hosted service's [Privacy Policy](https://www.usecue.today/privacy) and
  [Terms](https://www.usecue.today/terms) are short and in plain words.

## How it's built

- **Mac:** Electron, React 19 and TypeScript. Storage is SQLite through Node's built-in
  `node:sqlite`, owned by the main process.
- **iPhone:** Expo and React Native.
- **Shared core:** both apps share [`core`](core): the data model, storage, sync engine and
  every editing operation.
- **The folders:** `apps/desktop` (Mac) and `apps/mobile` (iPhone) are the two apps, each
  installed and built on its own; `apps/web` is Cue in a browser, at
  [app.usecue.today](https://app.usecue.today/); `core` is
  what they share; `site` is usecue.today;
  `supabase` is the sync server and the MCP endpoint.
- **Sync:** an optional Supabase backend (Postgres, Auth, Realtime), newest edit wins per
  item.

More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/SYNC.md](docs/SYNC.md),
[docs/MCP.md](docs/MCP.md) and [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md). The brand kit lives
in [brand](brand).

## Roadmap

There isn't a big one, on purpose. Cue is meant to stay small, so most of the work goes into
making what's already here faster and more dependable. Nothing below is promised to a date.

**Before the stable 1.0:** a stable storage format with tested migrations.

**Not planned:** projects, tags, priorities, folders or a notebook for notes, reminders,
recurring tasks, attachments, collaboration, AI built into the app and dashboards.

## Contributing

Issues and pull requests are welcome. For anything bigger than a fix, open an issue first.

```sh
pnpm test         # unit tests
pnpm test:e2e     # end-to-end tests against the real app
pnpm test:sync    # sync and MCP against a local Supabase (see docs/SYNC.md)
pnpm typecheck
pnpm lint
pnpm bench        # performance against the budgets
```

A few rules keep Cue the way it is:

- **Every action is a command** in `core/commands.ts`, so it gets a shortcut, a palette
  entry and a menu item together.
- **Performance is a requirement.** If a change touches typing, navigation, search or
  startup, run `pnpm bench`.
- **Data safety comes first.** Reads and writes go through the repository, migrations only
  append, and anything that could lose data needs a test.
- **Less, but better.** Make the daily page better without adding fields, panels or settings.

## License

The code is [MIT](LICENSE) © 2026 Zach Waterfield.

The Cue name, logo and app icon ([brand](brand)) aren't covered by the MIT license.
You're welcome to use them to refer to Cue, but not for your own app or in a way that suggests
endorsement. If you distribute a modified version, give it a different name and icon.
