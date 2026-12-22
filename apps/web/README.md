# Cue in a browser

The Mac app's editor, storage and sync in a browser. It isn't launched yet: see what's missing,
below. Notes live in the browser, and sync with an email sign-in if the build has a sync server.

```sh
pnpm install
pnpm dev
pnpm test     # builds, then runs the tests (sync's are skipped without a server)
pnpm bench    # builds, then measures against the Mac's budgets

# Against a local Supabase (docs/SYNC.md):
CUE_SUPABASE_URL=http://127.0.0.1:54321 CUE_SUPABASE_KEY=<publishable key> pnpm test:sync
```

If Playwright's own browser can't be downloaded, set `CUE_CHROMIUM` to another Chromium.

## How it fits together

The Mac app's split, with a Web Worker as the main process. The editor is the Mac renderer
itself, imported from `apps/desktop/src/renderer`, and the repository is `core/`'s.

| File | What it is |
| --- | --- |
| `src/main.ts` | Installs the bridge, then runs the Mac renderer's own `main.tsx`. |
| `src/install.ts` | Sets `window.cue`, and says so when storage is busy or missing. |
| `src/bridge.ts` | `CueBridge` in a page: storage and sync go to the worker, the rest is browser APIs. |
| `src/worker.ts` | Holds the database (`Repository`) and syncs it (`core/sync/service.ts`). |
| `src/ask.ts` | The Mac's alerts, as a dialog. |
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

- Firefox hasn't been tried. Safari has only been tried by hand, before sync; it can clear a
  site's storage after a week of use without a visit to it, taking anything not synced.
- Sign in with Apple, export, import and link previews.
- The light and dark setting is saved but does nothing: the styles follow the system, and on
  the Mac it's Electron that overrides it.
- Shortcuts are always shown with ⌘, though Ctrl is what works on Windows and Linux. The browser
  keeps some for itself (⌘N, ⌘T, ⌘W).
- The title bar still leaves room for the Mac's window buttons.
- A page left open while a newer version upgrades the database needs to be told to reload.
