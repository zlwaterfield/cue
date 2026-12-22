import { collectLinks, filterLinks } from '@shared/linkList'
import { Repository } from '@shared/repository'
import type { Item } from '@shared/types'
import { openDatabase } from './db'
import type { Message, Request, StorageApi, Unsaved } from './protocol'

/**
 * The storage worker: to the web app what the main process is to the Mac app. It owns the
 * SQLite database and runs the shared repository over it.
 */

/** Each method answers synchronously, so requests are handled in the order they were sent. */
type Sync<T> = { [K in keyof T]: T[K] extends (...args: infer A) => Promise<infer R> ? (...args: A) => R : never }

const send = (message: Message): void => self.postMessage(message)

function serve(repo: Repository): Sync<StorageApi> {
  const save = (items: Item[]) => repo.saveItems(items).map(({ id, version }) => ({ id, version }))
  return {
    loadDates: (dates) => repo.loadDates(dates),
    saveItems: save,
    search: (query, limit) => repo.search(query, limit),
    datesWithItems: (from, to) => repo.datesWithItems(from, to),
    datesWithOpenTodos: (from, to) => repo.datesWithOpenTodos(from, to),
    getSettings: () => repo.getSettings(),
    setSettings: (patch) => repo.setSettings(patch),
    // No page previews in a browser (CORS), so links are found by the words around them.
    links: (query, limit = 200) => filterLinks(collectLinks(repo.linkLines()), query, () => undefined, limit),
    recover: (unsaved: Unsaved[]) => {
      for (const { at, items } of unsaved) save(items.filter((item) => (repo.get(item.id)?.updatedAt ?? 0) <= at))
    }
  }
}

const opening = open()

/** Holds the lock, and so the database, for as long as this worker lives. */
async function open(): Promise<Sync<StorageApi>> {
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
  return serve(new Repository(await openDatabase()))
}

opening.then(
  () => send({ type: 'open' }),
  (error) => send({ type: 'failed', message: String(error) })
)

self.onmessage = async ({ data: { id, method, args } }: MessageEvent<Request>) => {
  try {
    const api = await opening
    const value = (api[method] as (...args: unknown[]) => unknown)(...args)
    send({ type: 'result', id, value })
  } catch (error) {
    send({ type: 'error', id, message: error instanceof Error ? error.message : String(error) })
  }
}
