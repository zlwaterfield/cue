import { SYNC_OFF, UPDATES_OFF, type CueBridge } from '@shared/types'
import type { Message, Method, Request, StorageApi } from './protocol'
import { forgetUnsaved, keepUnsaved, readUnsaved } from './unsaved'

/**
 * `window.cue` in a browser. Storage goes to the worker; the rest is what a page can do for
 * itself. Sync, updates, export and link previews aren't here yet.
 */

export type StorageState = 'opening' | 'waiting' | 'open' | 'failed'

type Reply = { resolve(value: unknown): void; reject(error: Error): void }

export function createBridge(onState: (state: StorageState) => void): CueBridge {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'cue-storage' })
  const replies = new Map<number, Reply>()
  let lastId = 0
  let isOpen = false
  let opened!: () => void
  /** Never settles if the database can't be opened: the page says so instead of starting. */
  const ready = new Promise<void>((resolve) => (opened = resolve))

  const post = <T>(method: Method, args: unknown[]): Promise<T> =>
    new Promise((resolve, reject) => {
      const id = ++lastId
      replies.set(id, { resolve: resolve as Reply['resolve'], reject })
      worker.postMessage({ id, method, args } satisfies Request)
    })

  const fail = (message: string): void => {
    console.error('Cue couldn’t open its storage:', message)
    onState('failed')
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

  worker.onmessage = ({ data }: MessageEvent<Message>) => {
    if (data.type === 'waiting') onState('waiting')
    else if (data.type === 'failed') fail(data.message)
    else if (data.type === 'open') start().catch((error) => fail(String(error)))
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
    (...args: Parameters<StorageApi[M]>): ReturnType<StorageApi[M]> =>
      (isOpen ? post(method, args) : ready.then(() => post(method, args))) as ReturnType<StorageApi[M]>

  const later = async () => ({ ok: false as const, error: 'This isn’t in the web version yet.' })
  const never = (): (() => void) => () => {}

  return {
    platform: 'web',
    loadDates: call('loadDates'),
    saveItems: call('saveItems'),
    saveItemsSync: (items) => {
      const saved = keepUnsaved(items)
      post('saveItems', [items]).then(saved, (error) => console.error('Final save failed', error))
    },
    search: call('search'),
    datesWithItems: call('datesWithItems'),
    datesWithOpenTodos: call('datesWithOpenTodos'),
    getSettings: call('getSettings'),
    setSettings: call('setSettings'),
    exportMarkdown: later,
    exportJSON: later,
    importJSON: later,
    revealDataFolder: async () => {},
    clipboardWrite: (text) => navigator.clipboard.writeText(text),
    clipboardRead: () => navigator.clipboard.readText(),
    openExternal: async (url) => {
      if (/^(https?|mailto):/i.test(url)) window.open(url, '_blank', 'noopener')
    },
    linkPreview: async () => null,
    onLinkPreview: never,
    links: call('links'),
    markInteractive: () => {},
    onCommand: never,
    onItemsChanged: never,
    sync: {
      getState: async () => SYNC_OFF,
      onState: never,
      sendCode: later,
      verifyCode: later,
      signInWithApple: later,
      cancelSignIn: () => {},
      syncNow: later,
      signOut: async () => {},
      deleteAccount: async () => null
    },
    updates: { getState: async () => UPDATES_OFF, onState: never, check: async () => UPDATES_OFF, install: () => {} }
  }
}
