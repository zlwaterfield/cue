import { soleLink } from '../links'
import { parseMarkdownLines } from '../markdown'
import type { ISODate } from '../types'
import { addToLinks, insertLinesAfter } from './ops'
import type { Tx } from './tx'

/**
 * Something shared to Cue from another app, added to a day: a link becomes one line under
 * the day's Links bullet; text keeps its lines and list markers, as a paste does, at the end
 * of the day. The iPhone app adds shares this way when it comes to the screen, and so does
 * the sync server when the share sheet sends one straight there (`mcp/share.ts`).
 *
 * With `id` (the share's own, minted by the share sheet), the lines it makes get ids derived
 * from it, so a share that reaches the notes both ways, from the server and from the
 * app's inbox, ends up as one set of lines rather than two.
 *
 * A Links bullet it has to make gets the day's own id (`linksBulletId`), so links shared
 * at the same moment, each added where the other can't see it yet (two requests to the
 * server, or the server and the app), still land under one bullet. If that id is taken
 * (a bullet moved to another day, or renamed), the bullet's id comes from the share
 * instead. The draft must see that id wherever it is, or a moved bullet would be pulled
 * back.
 *
 * Returns the new lines' ids, the link's alone for a link. Empty if there was nothing to add.
 */
export function addShared(tx: Tx, date: ISODate, text: string, id?: string): string[] {
  const lines = parseMarkdownLines(text)
  if (!lines.length) return []
  // One extra for a Links bullet the link may need.
  const ids = id ? shareLineIds(id, lines.length + 1) : null
  const link = lines.length === 1 && soleLink(lines[0].text) ? lines[0] : null
  if (link) {
    const bullet = linksBulletId(date)
    return [addToLinks(tx, date, { ...link, id: ids?.[0] }, tx.get(bullet) ? ids?.[1] : bullet)]
  }
  return insertLinesAfter(
    tx,
    date,
    null,
    lines.map((line, i) => ({ ...line, id: ids?.[i] }))
  )
}

/** The id of the Links bullet a share makes on `date`: the same wherever it's made. */
export function linksBulletId(date: ISODate): string {
  return `00000000-0000-8000-8000-0000${date.replace(/-/g, '')}`
}

/** `count` ids for the lines of one share: its own id, then that id with 1, 2, … added to its last 48 bits. */
export function shareLineIds(id: string, count: number): string[] {
  const head = id.slice(0, 24)
  const tail = parseInt(id.slice(24), 16)
  return Array.from({ length: count }, (_, i) => head + ((tail + i) % 2 ** 48).toString(16).padStart(12, '0'))
}
