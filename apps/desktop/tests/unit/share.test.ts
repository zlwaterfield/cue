import { beforeEach, describe, expect, it } from 'vitest'
import { addShared, shareLineIds } from '@shared/editor/share'
import { Tx } from '@shared/editor/tx'
import { formatVersion } from '@shared/hlc'
import { isUUID } from '@shared/ids'
import { source, type Notes } from '@shared/mcp/notes'
import { BadShare, parseShared, saveShare } from '@shared/mcp/share'
import { buildOutline } from '@shared/outline'
import type { ISODate, Item } from '@shared/types'
import { newItem } from './helpers'

const DAY = '2026-12-14'
const SHARE = '0199e3a4-5b2c-7d10-8a3f-00000000000a'

/** The sync server's rules in memory: live reads, and a write lands only if its version is newer. */
class MemoryNotes implements Notes {
  rows = new Map<string, Item>()
  pushes: Item[][] = []

  constructor(items: Item[] = []) {
    for (const item of items) this.rows.set(item.id, item)
  }
  private live(): Item[] {
    return [...this.rows.values()].filter((i) => !i.deleted)
  }
  async itemsOn(dates: ISODate[]) {
    return this.live().filter((i) => dates.includes(i.date))
  }
  async items(ids: string[]) {
    return this.live().filter((i) => ids.includes(i.id))
  }
  async todos() {
    return []
  }
  async search() {
    return []
  }
  async push(items: Item[]) {
    this.pushes.push(items)
    for (const item of items) {
      const stored = this.rows.get(item.id)
      if (!stored || item.version > stored.version) this.rows.set(item.id, item)
    }
  }
}

/** A day as Markdown-ish lines, in outline order. */
function page(items: Item[], date = DAY): string[] {
  const byId = new Map(items.map((i) => [i.id, i]))
  return buildOutline(items.filter((i) => i.date === date && !i.deleted)).map((row) => {
    const item = byId.get(row.id)!
    const marker = item.type === 'todo' ? (item.done ? '[x] ' : '[ ] ') : item.type === 'bullet' ? '- ' : ''
    return '  '.repeat(row.depth) + marker + item.text
  })
}

function draft(items: Item[]): Tx {
  return new Tx(source(items))
}

function after(tx: Tx, items: Item[]): Item[] {
  const byId = new Map(items.map((i) => [i.id, i]))
  for (const { after } of tx.netChanges()) byId.set(after.id, after)
  return [...byId.values()]
}

const ver = (wall: number): string => formatVersion(wall, 0, 'device1')

describe('Adding a share to a day', () => {
  const day = (): Item[] => [newItem({ date: DAY, type: 'text', text: 'Morning', position: 'a0' })]

  it('puts a link under a new Links bullet, with ids from the share', () => {
    const items = day()
    const tx = draft(items)
    const created = addShared(tx, DAY, 'https://example.com/post', SHARE)
    expect(created).toEqual([SHARE])
    const result = after(tx, items)
    expect(page(result)).toEqual(['Morning', '- Links', '  https://example.com/post'])
    const heading = result.find((i) => i.text === 'Links')!
    expect(heading.id).toBe(shareLineIds(SHARE, 2)[1])
    expect(result.find((i) => i.id === SHARE)!.parentId).toBe(heading.id)
  })

  it('adds text at the end of the day, line by line, each with its own id from the share', () => {
    const items = day()
    const tx = draft(items)
    const created = addShared(tx, DAY, '- [ ] Read this\n  - later\nA thought', SHARE)
    expect(created).toEqual(shareLineIds(SHARE, 3))
    expect(page(after(tx, items))).toEqual(['Morning', '[ ] Read this', '  - later', 'A thought'])
  })

  it('makes the same lines wherever it’s added, so adding it twice leaves one copy', () => {
    // The server adds it, and an app that hasn't heard yet adds it from its inbox.
    const items = day()
    const server = draft(items)
    const app = draft(items)
    addShared(server, DAY, 'https://example.com/post', SHARE)
    addShared(app, DAY, 'https://example.com/post', SHARE)
    const ids = (tx: Tx) => tx.netChanges().map(({ after }) => after.id).sort()
    expect(ids(app)).toEqual(ids(server))
  })

  it('mints fresh ids without a share id, and adds nothing for empty text', () => {
    const items = day()
    const tx = draft(items)
    const [id] = addShared(tx, DAY, 'https://example.com')
    expect(isUUID(id)).toBe(true)
    expect(id).not.toBe(SHARE)
    expect(addShared(draft(items), DAY, '  \n ', SHARE)).toEqual([])
  })

  it('derives valid ids, wrapping within the last 48 bits', () => {
    expect(shareLineIds(SHARE, 3)).toEqual([SHARE, SHARE.slice(0, -1) + 'b', SHARE.slice(0, -1) + 'c'])
    const last = '0199e3a4-5b2c-7d10-8a3f-ffffffffffff'
    expect(shareLineIds(last, 2)).toEqual([last, '0199e3a4-5b2c-7d10-8a3f-000000000000'])
    expect(shareLineIds(last, 2).every(isUUID)).toBe(true)
  })
})

describe('The share endpoint', () => {
  let notes: MemoryNotes
  let links: Item

  beforeEach(() => {
    links = newItem({ date: DAY, type: 'bullet', text: 'Links', position: 'a0', version: ver(1000) })
    const old = newItem({ date: DAY, type: 'text', text: 'https://old.com', parentId: links.id, position: 'a0', version: ver(1000) })
    notes = new MemoryNotes([links, old])
  })

  it('adds a link under the day’s Links bullet on the server, in one push', async () => {
    expect(await saveShare(notes, parseShared({ date: DAY, text: 'https://example.com/new', id: SHARE }))).toBe(1)
    expect(notes.pushes).toHaveLength(1)
    expect(page([...notes.rows.values()])).toEqual(['- Links', '  https://old.com', '  https://example.com/new'])
    expect(notes.rows.get(SHARE)!.version > ver(1000)).toBe(true)
  })

  it('keeps one line when the same share arrives again', async () => {
    await saveShare(notes, parseShared({ date: DAY, text: '- note', id: SHARE }))
    // Nothing has changed since: nothing to push.
    expect(await saveShare(notes, parseShared({ date: DAY, text: '- note', id: SHARE }))).toBe(0)
    expect(notes.pushes).toHaveLength(1)

    // A line written after it since: the repeat moves it to the end, stamped newer than
    // the stored version even though that came from a clock that runs ahead.
    const ahead = ver(Date.now() + 60_000)
    notes.rows.set(SHARE, { ...notes.rows.get(SHARE)!, version: ahead })
    const later = newItem({ date: DAY, type: 'text', text: 'Later', position: 'a5', version: ver(2000) })
    notes.rows.set(later.id, later)
    expect(await saveShare(notes, parseShared({ date: DAY, text: '- note', id: SHARE }))).toBe(1)
    expect(page([...notes.rows.values()])).toEqual(['- Links', '  https://old.com', 'Later', '- note'])
    expect(notes.rows.get(SHARE)!.version > ahead).toBe(true)
  })

  it('refuses what it can’t add, so the share waits for the app', () => {
    const bad = (body: unknown) => () => parseShared(body)
    expect(bad({ date: '12/14/2026', text: 'x' })).toThrow(BadShare)
    expect(bad({ date: DAY, text: '   ' })).toThrow(BadShare)
    expect(bad({ date: DAY, text: 'x', id: SHARE.toUpperCase() })).toThrow(BadShare)
    expect(bad({ date: DAY, text: Array.from({ length: 501 }, (_, i) => `line ${i}`).join('\n') })).toThrow(BadShare)
    expect(bad(null)).toThrow(BadShare)
    expect(parseShared({ date: DAY, text: 'https://example.com' })).toEqual({ date: DAY, text: 'https://example.com' })
  })
})
