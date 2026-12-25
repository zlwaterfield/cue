import { todayISO } from '@shared/dates'
import type { LinkPreview } from '@shared/links'
import type { CueBridge, Item, Settings, SyncResult, SyncState } from '@shared/types'
import { ask } from './ask'
import { chooseText, download } from './files'
import type { AccountState, Message, Method, Request, WorkerApi } from './protocol'
import { applyTheme } from './theme'
import { createUpdates } from './updates'
import { forgetUnsaved, keepUnsaved, readUnsaved } from './unsaved'

/**
 * `window.cue` in a browser. Storage and sync go to the worker; the rest is what a page can
 * do for itself.
 */
export interface WebBridge extends CueBridge {
  /** Send what's waiting to the server now: the page is being left. */
  pushNow(): void
  account(): Promise<AccountState>
  /** Open straight into the editor from now on, until someone signs in. */
  useWithoutAccount(): Promise<void>
  /** Back from Apple's page, with its code. */
  finishAppleSignIn(code: string): Promise<SyncResult>
}

export type StorageState = 'opening' | 'waiting' | 'open' | 'failed' | 'outdated'

type Reply = { resolve(value: unknown): void; reject(error: Error): void }

const ADD = 'Add Notes'
const DELETE = 'Delete Notes'
const DELETE_ACCOUNT = 'Delete Account'
const SIGN_OUT = 'Sign Out'

export function createBridge(onState: (state: StorageState) => void): WebBridge {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'cue-storage' })
  const replies = new Map<number, Reply>()
  let lastId = 0
  let isOpen = false
  const syncListeners = new Set<(state: SyncState) => void>()
  const itemListeners = new Set<(items: Item[]) => void>()
  const linkListeners = new Set<(page: { url: string; preview: LinkPreview | null }) => void>()
  /** Lines that arrived before the editor was listening. */
  const early: Item[] = []
  /** Saves the worker hasn't answered yet. */
  const saving = new Set<Item[]>()
  /** The editor is up, and showing lines. */
  let started = false
  /** Signing in deleted the lines that were here. */
  let deleted = false
  /** While the notes are being taken off this browser: settles as whether they went. */
  let leaving: Promise<boolean> | null = null
  /** Counts Sign in with Apple attempts, so a cancelled one doesn't leave the page. */
  let appleAttempt = 0
  let opened!: () => void
  /** Never settles if the database can't be opened: the page says so instead of starting. */
  const ready = new Promise<void>((resolve) => (opened = resolve))

  const post = <T>(method: Method, args: unknown[]): Promise<T> =>
    new Promise((resolve, reject) => {
      const id = ++lastId
      replies.set(id, { resolve: resolve as Reply['resolve'], reject })
      worker.postMessage({ id, method, args } satisfies Request)
    })

  const fail = (message: string, outdated = false): void => {
    console.error('Cue couldn’t open its storage:', message)
    onState(outdated ? 'outdated' : 'failed')
  }

  /** Runs before anything is read, so the first page shown already has the recovered edits. */
  const start = async (): Promise<void> => {
    const unsaved = readUnsaved()
    if (unsaved.length) {
      await post('recover', [unsaved])
      forgetUnsaved(unsaved)
    }
    isOpen = true
    onState('open')
    opened()
  }

  const askToJoin = async (email: string, lines: number): Promise<void> => {
    const answer = await ask(
      'Add this browser’s notes to your account?',
      `There ${lines === 1 ? 'is 1 line' : `are ${lines} lines`} in this browser already. Add ${lines === 1 ? 'it' : 'them'} to the notes in ${email}, or delete ${lines === 1 ? 'it' : 'them'} for good.`,
      ['Cancel', DELETE, ADD]
    )
    deleted = answer === DELETE
    void post('answerJoin', [answer === ADD ? 'add' : deleted ? 'delete' : 'cancel'])
  }

  worker.onmessage = ({ data }: MessageEvent<Message>) => {
    if (data.type === 'waiting') onState('waiting')
    else if (data.type === 'failed') fail(data.message, data.outdated)
    else if (data.type === 'open') start().catch((error) => fail(String(error)))
    else if (data.type === 'sync') for (const listener of syncListeners) listener(data.state)
    else if (data.type === 'link') for (const listener of linkListeners) listener({ url: data.url, preview: data.preview })
    else if (data.type === 'items') {
      if (!itemListeners.size) early.push(...data.items)
      for (const listener of itemListeners) listener(data.items)
    } else if (data.type === 'join') void askToJoin(data.email, data.lines)
    else {
      const reply = replies.get(data.id)
      replies.delete(data.id)
      if (data.type === 'result') reply?.resolve(data.value)
      else reply?.reject(new Error(data.message))
    }
  }
  // The worker's script didn't load or run at all.
  worker.onerror = (event) => {
    if (!isOpen) fail(event.message)
  }

  // Once open, requests are posted in the same turn they're made. Waiting on `ready` even
  // then would let `saveItemsSync` overtake an earlier save and be overwritten by it.
  const call =
    <M extends Method>(method: M) =>
    (...args: Parameters<WorkerApi[M]>): ReturnType<WorkerApi[M]> =>
      (isOpen ? post(method, args) : ready.then(() => post(method, args))) as ReturnType<WorkerApi[M]>

  const saveItems = call('saveItems')

  /** Settings are read as the app starts, and come back from every change. */
  const themed = async (settings: Promise<Settings>): Promise<Settings> => {
    applyTheme((await settings).theme)
    return settings
  }
  const failed = (error: unknown) => ({ ok: false as const, error: error instanceof Error ? error.message : String(error) })
  const never = (): (() => void) => () => {}
  const listen =
    <T>(listeners: Set<(value: T) => void>) =>
    (listener: (value: T) => void): (() => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }

  /**
   * Take the notes off this browser with `remove`, then start again from the sign-in page.
   * Edits made meanwhile wait, since one saved after the notes went would stay behind. They
   * go with the notes, or are saved if `remove` fails.
   */
  const leave = async <T>(remove: () => Promise<T>, went: (result: T) => boolean): Promise<T> => {
    const removing = remove()
    leaving = removing.then(went, () => false)
    if (await leaving) location.reload()
    else leaving = null
    return removing
  }

  /** Whether to go ahead and sign out, having asked if it would lose anything. */
  const maySignOut = async (): Promise<boolean> => {
    await call('pushNow')()
    const [{ needsSignIn, previousEmail }, unsent] = await Promise.all([call('syncState')(), call('unsent')()])
    const orphaned = needsSignIn && !previousEmail
    if (!orphaned && !unsent) return true
    const detail = orphaned
      ? 'Your account was deleted, so these notes are no longer on the sync server. Signing out removes them from this browser. To keep a copy, export them first under Your data.'
      : `${unsent === 1 ? '1 change hasn’t' : `${unsent} changes haven’t`} reached the sync server, and signing out now loses ${unsent === 1 ? 'it' : 'them'}.`
    return (await ask(orphaned ? 'Remove your notes from this browser?' : 'Sign out before everything has synced?', detail, ['Cancel', SIGN_OUT])) === SIGN_OUT
  }

  // Hints from the server don't reach a sleeping computer or a frozen tab, so catch up.
  const resume = call('resumeSync')
  window.addEventListener('focus', () => void resume())
  window.addEventListener('online', () => void resume())
  // Phones can come back to a page without giving it focus.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void resume()
  })

  return {
    platform: 'web',
    pushNow: () => void call('pushNow')(),
    account: call('account'),
    useWithoutAccount: call('useWithoutAccount'),
    finishAppleSignIn: call('finishAppleSignIn'),
    loadDates: call('loadDates'),
    saveItems: async (items) => {
      if (leaving && (await leaving)) return []
      saving.add(items)
      return saveItems(items).finally(() => saving.delete(items))
    },
    saveItemsSync: (items) => {
      if (leaving) return
      const saved = keepUnsaved(items, [...saving].flat())
      post('saveItems', [items]).then(saved, (error) => console.error('Final save failed', error))
    },
    search: call('search'),
    datesWithItems: call('datesWithItems'),
    datesWithOpenTodos: call('datesWithOpenTodos'),
    getSettings: () => themed(call('getSettings')()),
    setSettings: (patch) => themed(call('setSettings')(patch)),
    exportMarkdown: async () => {
      try {
        const tree = await call('exportMarkdown')()
        if (!tree) return { ok: false, error: 'Nothing to export yet' }
        download(`Cue Export ${todayISO()}.zip`, tree.zip, 'application/zip')
        return { ok: true, count: tree.count }
      } catch (error) {
        return failed(error)
      }
    },
    exportJSON: async () => {
      try {
        download(`Cue Backup ${todayISO()}.json`, await call('exportJSON')(), 'application/json')
        return { ok: true }
      } catch (error) {
        return failed(error)
      }
    },
    importJSON: async () => {
      try {
        const json = await chooseText('.json,application/json')
        return json === null || (leaving && (await leaving)) ? { ok: false } : { ok: true, ...(await call('importJSON')(json)) }
      } catch (error) {
        return failed(error)
      }
    },
    revealDataFolder: async () => {},
    clipboardWrite: (text) => navigator.clipboard.writeText(text),
    clipboardRead: () => navigator.clipboard.readText(),
    openExternal: async (url) => {
      if (/^(https?|mailto):/i.test(url)) window.open(url, '_blank', 'noopener')
    },
    linkPreview: call('linkPreview'),
    onLinkPreview: listen(linkListeners),
    links: call('links'),
    markInteractive: () => {
      started = true
      void call('startSync')()
    },
    onCommand: never,
    onItemsChanged: (listener) => {
      const stop = listen(itemListeners)(listener)
      if (early.length) listener(early.splice(0))
      return stop
    },
    sync: {
      getState: call('syncState'),
      onState: listen(syncListeners),
      sendCode: call('sendCode'),
      verifyCode: async (email, code) => {
        deleted = false
        const showing = started
        const result = await call('verifyCode')(email, code)
        // The editor still holds the deleted lines, and Undo could bring them back.
        if (deleted && showing) location.reload()
        return result
      },
      // Apple's page takes this one's place, and comes back to it with a code (`signIn.tsx`).
      signInWithApple: async () => {
        const attempt = ++appleAttempt
        const result = await call('startAppleSignIn')(`${location.origin}/`)
        if (attempt !== appleAttempt) return { ok: false, error: '' }
        if (!result.ok) return result
        location.assign(result.url)
        return new Promise(() => {})
      },
      cancelSignIn: () => {
        appleAttempt += 1
        void call('cancelSignIn')()
        window.stop()
      },
      syncNow: call('syncNow'),
      signOut: async () => {
        if (!(await maySignOut())) return
        await leave(call('signOut'), () => true)
      },
      deleteAccount: async () => {
        const answer = await ask(
          'Delete your sync account?',
          'Your notes are deleted from the sync server and from this browser. Your other devices stop syncing, and keep the notes they have.',
          ['Cancel', DELETE_ACCOUNT]
        )
        if (answer !== DELETE_ACCOUNT) return null
        return leave(call('deleteAccount'), (result) => result.ok)
      }
    },
    updates: createUpdates()
  }
}
