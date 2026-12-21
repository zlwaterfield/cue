import { isISODate } from '../dates.ts'
import { addShared, linksBulletId } from '../editor/share.ts'
import { Tx } from '../editor/tx.ts'
import { isUUID } from '../ids.ts'
import { parseMarkdownLines } from '../markdown.ts'
import type { ISODate } from '../types.ts'
import { commit, source, type Notes } from './notes.ts'

/**
 * What the iPhone and iPad share sheet sends the sync server: a link or some text shared
 * to Cue, for the end of the day it was shared on. It's added the way the app adds a share
 * (`editor/share.ts`), then pushed like any device's edit, so Cue on the Mac shows it
 * within moments, without Cue on the phone being opened. See docs/SYNC.md.
 */
export interface Shared {
  /** The day it was shared, in the sharer's calendar. */
  date: ISODate
  text: string
  /** The share's own id, minted by the share sheet: its lines' ids derive from it. */
  id?: string
}

/** A share this endpoint won't take. The share sheet leaves it for the app instead. */
export class BadShare extends Error {}

const MAX_TEXT = 100_000
/** `sync_push` takes 1,000 records at most. */
const MAX_LINES = 500

export function parseShared(body: unknown): Shared {
  const { date, text, id } = (body ?? {}) as Record<string, unknown>
  if (!isISODate(date)) throw new BadShare('`date` must be a date like 2026-10-21.')
  if (typeof text !== 'string' || !text.trim()) throw new BadShare('`text` is empty.')
  if (text.length > MAX_TEXT) throw new BadShare('`text` is too long.')
  if (parseMarkdownLines(text).length > MAX_LINES) throw new BadShare(`Share at most ${MAX_LINES} lines at a time.`)
  if (id !== undefined && !isUUID(id)) throw new BadShare('`id` must be a lowercase UUID.')
  return { date, text, ...(id !== undefined ? { id } : {}) }
}

/**
 * Add a share to its day on the sync server. Returns how many lines it made, a Links
 * bullet included.
 *
 * A share the account already has is left as it is, wherever it is now and even if it
 * was deleted: the app may have added it from its inbox while this request was on its
 * way, and the person may have worked on it since.
 */
export async function saveShare(notes: Notes, shared: Shared): Promise<number> {
  const bullet = linksBulletId(shared.date)
  const known = await notes.itemsIncludingDeleted(shared.id ? [shared.id, bullet] : [bullet])
  if (known.some((item) => item.id === shared.id)) return 0
  // The day, and the day's Links bullet id wherever it is, so a moved bullet isn't pulled back.
  const elsewhere = known.filter((item) => item.id === bullet && !item.deleted && item.date !== shared.date)
  const tx = new Tx(source([...(await notes.itemsOn([shared.date])), ...elsewhere]))
  addShared(tx, shared.date, shared.text, shared.id)
  return commit(notes, tx)
}
