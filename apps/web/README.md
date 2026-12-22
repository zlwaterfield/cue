# Cue in a browser

The Mac app's editor, storage and sync in a browser. It isn't launched yet: see
[going live](#going-live). It opens on a sign-in page, then works from the browser's own copy of
your notes, and syncs. Without a sync server, a build has no sign-in and keeps
notes in the browser only, which is how most of the tests run.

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
| `src/main.ts` | Installs the bridge, waits for a sign-in, then runs the Mac renderer's `boot`. |
| `src/install.ts` | Sets `window.cue`, and says so when storage is busy, missing or newer than the page. |
| `src/signIn.tsx`, `src/signIn.css` | The sign-in page, and coming back from Apple's. |
| `src/bridge.ts` | `CueBridge` in a page: storage and sync go to the worker, the rest is browser APIs. |
| `src/worker.ts` | Holds the database (`Repository`) and syncs it (`core/sync/service.ts`). |
| `src/updates.ts` | Notices a newer version of the site (`version.json`) and offers to reload. |
| `src/ask.ts` | The Mac's alerts, as a dialog. |
| `src/files.ts` | The Mac's save and open panels, as a download and a file picker. |
| `src/theme.ts`, `public/theme.js` | The light or dark setting. The second runs before anything is drawn. |
| `src/db.ts` | SQLite's WebAssembly build as a `SqlDatabase`, stored in OPFS. |
| `src/unsaved.ts` | The last edits as the page closes. |

## Where it differs from the Mac

- **Keys** are shown as on the keyboard in use: ⌘ on a Mac, Ctrl elsewhere (`editor/keys.ts` in
  the renderer). Browsers keep ⌘N and ⇧⌘N for their own windows, so Create item and New note have
  no shortcut here (`browserKeeps` in `core/commands.ts`). Cue does take over others the browser
  would let go of, such as ⌘L, ⌘D and ⌘1.
- **Export** downloads: Markdown as one zip, as on the iPhone, and the same JSON backup.
- **No daily snapshots** and no data folder to show (`macOnly`).
- **Offline,** an open page keeps working and syncs when the connection is back. Opening or
  reloading Cue needs one: there's no service worker to serve the page itself.
- **No link previews.** A page can't read another site to preview it.
- **Signing out** removes the notes from the browser. More on accounts here in
  [SYNC.md](../../docs/SYNC.md#web).
- **Updates** are a reload. An open page looks for a new version hourly and when you come back to
  it. If a newer version has upgraded the database since, the old page asks to be reloaded.
- **Its version** is the Mac app's, with the commit it was built from.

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

## Browsers

The tests run in Chromium. Firefox 162 passed the same visit by hand-driven script: signing in,
typing, reloading, a second tab, copy and paste, export, signing out and back in. Safari's engine
(WebKitGTK 2.52) passed the parts that don't need storage to last, which that build can't do, so
check saving and reloading in Safari itself. Safari can also clear a site's storage after a week
of use without a visit to it; the account has the notes.

At phone width everything fits and works, but the editor is made for a keyboard.

## Going live

1. **Supabase → Auth → URL Configuration → Redirect URLs:** add `https://app.usecue.today/`, or
   Sign in with Apple can't come back.
2. **Vercel → `cue-web` → Environment Variables:** set `CUE_SUPABASE_URL` and `CUE_SUPABASE_KEY`
   for Production. A build on Vercel fails without them. The server is also named in
   `vercel.json`, whose policy is all the worker may connect to.
3. **Merge to `main`,** then deploy it to production. The project's root directory is `apps/web`,
   with files outside it included.
4. **Vercel → Domains:** add `app.usecue.today`, and the DNS record it asks for.
5. Sign in there with an emailed code and with Apple, in Safari too.
6. Link to it from the site, and update the top-level README.
