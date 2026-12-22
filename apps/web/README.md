# Cue in a browser

A spike, to find out whether a browser can store notes as safely and as fast as the Mac app.
It can, in Chromium. It isn't a product yet: there's no sync, and notes live only in the
browser you write them in.

```sh
pnpm install
pnpm dev
pnpm test     # builds, then runs tests/storage.spec.ts
pnpm bench    # builds, then measures against the Mac's budgets
```

If Playwright's own browser can't be downloaded, set `CUE_CHROMIUM` to another Chromium.

## How it fits together

The Mac app's split, with a Web Worker as the main process. The editor is the Mac renderer
itself, imported from `apps/desktop/src/renderer`, and the repository is `core/`'s.

| File | What it is |
| --- | --- |
| `src/main.ts` | Installs the bridge, then runs the Mac renderer's own `main.tsx`. |
| `src/install.ts` | Sets `window.cue`, and says so when storage is busy or missing. |
| `src/bridge.ts` | `CueBridge` in a page: storage goes to the worker, the rest is browser APIs. |
| `src/worker.ts` | Holds the database and answers with `Repository`. |
| `src/db.ts` | SQLite's WebAssembly build as a `SqlDatabase`, stored in OPFS. |
| `src/unsaved.ts` | The last edits as the page closes. |

## What it found

- **The shared schema, migrations and `PRAGMAS` work as they are,** WAL and `synchronous=FULL`
  included, once the connection takes `locking_mode = EXCLUSIVE`. Without that, SQLite quietly
  falls back to a rollback journal.
- **The last edits need a second place to go.** A page can't wait for a worker as it closes, and
  without `unsaved.ts` typing and then reloading loses lines. With it, closing the tab,
  reloading, navigating away and quitting the browser all keep them. Killing the browser loses
  at most the 40 ms the Mac app would.
- **One tab at a time.** The database can only be open once. A second tab says so, and opens by
  itself when the first one closes.
- **It's as fast as the Mac app** on the same machine, with five years of notes. Measure in a
  profile on disk: in a private window OPFS is much slower.

## What's missing

- Safari and Firefox haven't been tried. Safari is the one to worry about: it can clear a
  site's storage after a week of use without a visit to it.
- Sync, sign-in, export, import and link previews.
- The light and dark setting is saved but does nothing: the styles follow the system, and on
  the Mac it's Electron that overrides it.
- Shortcuts are always shown with ⌘, though Ctrl is what works on Windows and Linux. The browser
  keeps some for itself (⌘N, ⌘T, ⌘W).
- The title bar still leaves room for the Mac's window buttons, and Settings says "this Mac".
- A page left open while a newer version upgrades the database needs to be told to reload.
