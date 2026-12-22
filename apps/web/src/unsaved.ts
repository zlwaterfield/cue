import type { Item } from '@shared/types'
import type { Unsaved } from './protocol'

/**
 * The last edits before the page goes away. The Mac app saves them with a synchronous call to
 * the main process; a page can't wait for a worker, and the worker may be stopped before it
 * gets to them. localStorage is synchronous, so they're written there too, and saved the next
 * time Cue opens unless the worker confirms them first.
 */

const PREFIX = 'cue:unsaved:'

/**
 * `sent` is what the worker hasn't confirmed yet. Returns the function to call once the edits
 * are in the database.
 */
export function keepUnsaved(items: Item[], sent: Item[]): () => void {
  const id = PREFIX + crypto.randomUUID()
  try {
    localStorage.setItem(id, JSON.stringify({ at: Date.now(), items, sent } satisfies Omit<Unsaved, 'id'>))
  } catch (error) {
    // Full, or turned off. The worker has still been sent them.
    console.error('Couldn’t keep the last edits', error)
  }
  return () => localStorage.removeItem(id)
}

/** What earlier pages left, oldest first. */
export function readUnsaved(): Unsaved[] {
  const out: Unsaved[] = []
  for (const id of Object.keys(localStorage)) {
    if (!id.startsWith(PREFIX)) continue
    try {
      const { at, items, sent = [] } = JSON.parse(localStorage.getItem(id)!) as Omit<Unsaved, 'id' | 'sent'> & { sent?: Item[] }
      out.push({ id, at, items, sent })
    } catch {
      localStorage.removeItem(id)
    }
  }
  return out.sort((a, b) => a.at - b.at)
}

export function forgetUnsaved(unsaved: Unsaved[]): void {
  for (const { id } of unsaved) localStorage.removeItem(id)
}
