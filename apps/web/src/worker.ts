import { collectLinks, filterLinks } from '@shared/linkList'
import { backupJSON, markdownFiles, parseBackup } from '@shared/portability'
import { Repository, sameContent } from '@shared/repository'
import { NewerDatabaseError } from '@shared/sqlite'
import { SyncService } from '@shared/sync/service'
import { SupabaseSync, type Account } from '@shared/sync/supabase'
import type { Item, SyncResult } from '@shared/types'
import { zip } from '@shared/zip'
import { openDatabases, type Databases } from './db'
import { WebLinks } from './links'
import type { JoinAnswer, Message, Request, WorkerApi } from './protocol'

/**
 * The worker: to the web app what the main process is to the Mac app. It owns the SQLite
 * database, runs the shared repository over it, and syncs it (`core/sync/service.ts`).
 */

/**
 * Storage calls answer synchronously, so they're handled in the order they were sent. Only
 * the account ones wait for anything.
 */
type Handlers = {
  [K in keyof WorkerApi]: WorkerApi[K] extends (...args: infer A) => Promise<infer R> ? (...args: A) => R | Promise<R> : never
}

const send = (message: Message): void => self.postMessage(message)

/** Set in the database's `meta` while Cue is used here without an account. */
const WITHOUT_ACCOUNT = 'without_account'

function serve({ notes: db, links: linksDb }: Databases): Handlers {
  const repo = new Repository(db)
  let answerJoin: (answer: JoinAnswer) => void = () => {}

  const countLines = (): number => repo.allItems().filter((item) => item.text.trim()).length

  /** Lines written before signing in may be anyone's, or only a try-out, so ask about them. */
  const confirmJoin = async ({ email }: Account): Promise<boolean> => {
    const lines = countLines()
    if (!lines) return true
    const answer = await new Promise<JoinAnswer>((resolve) => {
      answerJoin = resolve
      send({ type: 'join', email, lines })
    })
    if (answer === 'delete') {
      repo.forgetItems()
      links.forget()
    }
    return answer !== 'cancel'
  }

  const sync = new SyncService(repo, {
    config: __CUE_SUPABASE_URL__ && __CUE_SUPABASE_KEY__ ? { url: __CUE_SUPABASE_URL__, key: __CUE_SUPABASE_KEY__ } : null,
    here: 'in this browser',
    confirmJoin,
    // Part of this file, not a chunk loaded when it's first needed: by then a newer version
    // may have replaced it on the server.
    connect: async (config, store) => new SupabaseSync(config, store),
    onState: (state) => send({ type: 'sync', state }),
    onRemoteChanges: (items) => send({ type: 'items', items })
  })

  const links = new WebLinks(linksDb, {
    signedIn: () => sync.signedInAs() !== null,
    load: (url) => sync.linkPage(url),
    onPreview: (url, preview) => send({ type: 'link', url, preview })
  })

  /**
   * Have the server read, a while from now, the pages that links can't be found by yet, so
   * search finds them without the Links list ever being opened. Each is read once and kept.
   */
  let filling: ReturnType<typeof setTimeout> | undefined
  const fillSoon = (): void => {
    clearTimeout(filling)
    filling = setTimeout(() => links.fill(collectLinks(repo.linkLines()).map((l) => l.url)), FILL_AFTER)
  }

  /** Rewrite the file, so the account's session isn't left readable in it (see `forgetItems`). */
  const scrub = (): void => {
    db.exec('VACUUM; PRAGMA wal_checkpoint(TRUNCATE);')
    links.forget()
  }

  /** From here on this browser has an account, so signing out goes back to the sign-in page. */
  const signedIn = async (result: SyncResult | Promise<SyncResult>): Promise<SyncResult> => {
    if ((await result).ok) {
      repo.deleteMeta(WITHOUT_ACCOUNT)
      links.signedIn()
      fillSoon()
    }
    return result
  }

  return {
    loadDates: (dates) => repo.loadDates(dates),
    saveItems: (items) => sync.save(items).map(({ id, version }) => ({ id, version })),
    search: (query, limit) => repo.search(query, limit, links),
    datesWithItems: (from, to) => repo.datesWithItems(from, to),
    datesWithOpenTodos: (from, to) => repo.datesWithOpenTodos(from, to),
    getSettings: () => repo.getSettings(),
    setSettings: (patch) => repo.setSettings(patch),
    linkPreview: (url) => links.get(url),
    // Opening the list (an empty query) also has the server read the pages it can't find links by yet.
    links: (query, limit = 200) => {
      const all = collectLinks(repo.linkLines())
      if (!query.trim()) links.fill(all.map((l) => l.url))
      const found = links.searchText()
      return filterLinks(all, query, (url) => found.get(url), limit)
    },
    exportMarkdown: () => {
      const files = markdownFiles(repo.allItems())
      return files.length ? { zip: zip(files) as Uint8Array<ArrayBuffer>, count: files.length } : null
    },
    exportJSON: () => backupJSON(repo.deviceId, repo.allItems({ includeDeleted: true })),
    importJSON: (json) => {
      const { applied, skipped } = repo.applyRemote(parseBackup(json), { upload: true })
      if (applied.length) {
        send({ type: 'items', items: applied })
        sync.localChange()
      }
      return { applied: applied.length, skipped }
    },
    recover: (unsaved) => {
      for (const { at, items, sent } of unsaved) {
        const isNewer = (item: Item): boolean => {
          const stored = repo.get(item.id)
          if (!stored || stored.updatedAt <= at) return true
          // Stored since, but only what that page had sent before this.
          return sent.some((older) => older.id === item.id && sameContent(older, stored))
        }
        sync.save(items.filter(isNewer))
      }
    },

    account: () => {
      const signedIn = !!sync.signedInAs()
      const withoutAccount = !signedIn && repo.getMeta(WITHOUT_ACCOUNT) !== null
      const state = sync.state()
      // Counting reads every line, so only for the sign-in page: opening Cue shouldn't wait for it.
      return { signedIn, withoutAccount, sync: state, lines: state.available && !signedIn && !withoutAccount ? countLines() : 0 }
    },
    useWithoutAccount: async () => {
      // After an account was deleted elsewhere: its notes are this browser's own from now on.
      if (sync.state().needsSignIn) await sync.signOut()
      repo.setMeta(WITHOUT_ACCOUNT, '1')
    },
    unsent: () => repo.pendingCount(),
    syncState: () => sync.state(),
    startSync: () => {
      fillSoon()
      return sync.start()
    },
    resumeSync: () => sync.resume(),
    pushNow: () => (sync.hasUnsentChanges() ? sync.flush(PUSH_WAIT) : undefined),
    sendCode: (email) => sync.sendCode(email),
    verifyCode: (email, code) => signedIn(sync.verifyCode(email, code)),
    startAppleSignIn: (redirectTo) => sync.startAppleSignIn(redirectTo),
    finishAppleSignIn: (code) => signedIn(sync.finishAppleSignIn(code)),
    cancelSignIn: () => sync.cancelSignIn(),
    syncNow: () => sync.syncNow(),
    signOut: async () => {
      await sync.signOut({ removeNotes: true })
      scrub()
    },
    deleteAccount: async () => {
      const result = await sync.deleteAccount({ removeNotes: true })
      if (result.ok) scrub()
      return result
    },
    answerJoin: (answer) => answerJoin(answer)
  }
}

/** Long enough that reading pages never competes with opening Cue, as on the Mac. */
const FILL_AFTER = 30_000

/** Nothing waits on the answer to `pushNow`; the push itself has its own deadline. */
const PUSH_WAIT = 20_000

const opening = open()

/** Holds the lock, and so the database, for as long as this worker lives. */
async function open(): Promise<Handlers> {
  await new Promise<void>((acquired) => {
    const hold = (): Promise<never> => {
      acquired()
      return new Promise(() => {})
    }
    void navigator.locks.request('cue-storage', { ifAvailable: true }, (lock) => {
      if (lock) return hold()
      send({ type: 'waiting' })
      void navigator.locks.request('cue-storage', hold)
    })
  })
  return serve(await openDatabases())
}

opening.then(
  () => send({ type: 'open' }),
  (error) => send({ type: 'failed', message: String(error), outdated: error instanceof NewerDatabaseError })
)

self.onmessage = async ({ data: { id, method, args } }: MessageEvent<Request>) => {
  try {
    const api = await opening
    const value = await (api[method] as (...args: unknown[]) => unknown)(...args)
    send({ type: 'result', id, value })
  } catch (error) {
    send({ type: 'error', id, message: error instanceof Error ? error.message : String(error) })
  }
}
