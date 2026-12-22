import type { LinkResults } from '@shared/linkList'
import type { CueBridge, Item } from '@shared/types'

/**
 * What the page and the storage worker say to each other: the browser's version of the Mac
 * app's IPC (`apps/desktop/src/preload/index.ts`).
 */

/** Edits written to localStorage as the page went away, in case the worker never got them. */
export interface Unsaved {
  id: string
  /** When, in epoch milliseconds. */
  at: number
  items: Item[]
}

/** The calls the worker answers. The rest of `CueBridge` belongs to the page. */
export interface StorageApi
  extends Pick<CueBridge, 'loadDates' | 'saveItems' | 'search' | 'datesWithItems' | 'datesWithOpenTodos' | 'getSettings' | 'setSettings'> {
  links(query: string, limit?: number): Promise<LinkResults>
  /** Save what an earlier page left behind, except where the stored line is newer. */
  recover(unsaved: Unsaved[]): Promise<void>
}

export type Method = keyof StorageApi

export interface Request {
  id: number
  method: Method
  args: unknown[]
}

export type Message =
  /** Another tab has the database. This one opens as soon as that tab closes. */
  | { type: 'waiting' }
  | { type: 'open' }
  /** The database can't be opened here. `message` is the browser's own, for the console. */
  | { type: 'failed'; message: string }
  | { type: 'result'; id: number; value: unknown }
  | { type: 'error'; id: number; message: string }
