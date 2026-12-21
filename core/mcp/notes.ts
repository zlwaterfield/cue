import type { ItemSource, Tx } from '../editor/tx.ts'
import { HybridLogicalClock } from '../hlc.ts'
import type { ISODate, Item } from '../types.ts'

/**
 * What the MCP tools and the share sheet's endpoint read and write: one person's notes on
 * the sync server. Reads see live lines only. Writes go through `sync_push`, like any
 * device, so every signed-in Mac and iPhone picks them up within moments.
 */
export interface Notes {
  itemsOn(dates: ISODate[]): Promise<Item[]>
  items(ids: string[]): Promise<Item[]>
  /** Like `items`, but deleted lines too. */
  itemsIncludingDeleted(ids: string[]): Promise<Item[]>
  todos(from: ISODate, to: ISODate, includeDone: boolean): Promise<Item[]>
  search(terms: string[], limit: number): Promise<Item[]>
  push(items: Item[]): Promise<void>
}

/** The token was refused (expired, revoked, or not a Cue session): sign in again. */
export class Unauthorized extends Error {}

const COLUMNS =
  'id,date,parentId:parent_id,position,type,text,done,createdAt:created_at,updatedAt:updated_at,deleted,version'
/** Supabase's default page size: a query never returns more rows than this. */
const MAX_ROWS = 1000

/**
 * `Notes` over Supabase's REST API with the person's own access token, so row-level
 * security decides what's visible exactly as it does for the apps.
 */
export class SupabaseNotes implements Notes {
  constructor(
    private readonly url: string,
    private readonly key: string,
    private readonly token: string,
    private readonly fetcher: typeof fetch = fetch
  ) {}

  /** Whole days, however long: edits place lines among all of a day's lines. */
  async itemsOn(dates: ISODate[]): Promise<Item[]> {
    const rows = new Map<string, Item>()
    for (let offset = 0; ; offset += MAX_ROWS) {
      const page = await this.select(`date=in.(${dates.join(',')})&order=id&offset=${offset}`)
      for (const item of page) rows.set(item.id, item)
      if (page.length < MAX_ROWS) return [...rows.values()]
    }
  }

  items(ids: string[]): Promise<Item[]> {
    return this.select(`id=in.(${ids.join(',')})`)
  }

  async itemsIncludingDeleted(ids: string[]): Promise<Item[]> {
    return (await this.request(`items?select=${COLUMNS}&id=in.(${ids.join(',')})&limit=${MAX_ROWS}`)) as Item[]
  }

  todos(from: ISODate, to: ISODate, includeDone: boolean): Promise<Item[]> {
    const done = includeDone ? '' : '&done=is.false'
    return this.select(`type=eq.todo&date=gte.${from}&date=lte.${to}${done}&order=date,position,id`)
  }

  search(terms: string[], limit: number): Promise<Item[]> {
    // Quoted, so commas and parentheses in a term are literal. LIKE's own wildcards are
    // stripped rather than escaped through two layers of quoting.
    const quote = (term: string): string => `"*${term.replace(/[\\"%_*]/g, '')}*"`
    const all = terms.map((t) => `text.ilike.${quote(t)}`).join(',')
    return this.select(`and=(${encodeURIComponent(all)})&order=date.desc,position,id`, limit)
  }

  async push(items: Item[]): Promise<void> {
    await this.request('rpc/sync_push', { method: 'POST', body: JSON.stringify({ records: items }) })
  }

  private async select(filter: string, limit = MAX_ROWS): Promise<Item[]> {
    const rows = await this.request(`items?select=${COLUMNS}&deleted=is.false&${filter}&limit=${limit}`)
    return rows as Item[]
  }

  private async request(path: string, init: RequestInit = {}): Promise<unknown> {
    const response = await this.fetcher(`${this.url}/rest/v1/${path}`, {
      ...init,
      headers: { apikey: this.key, authorization: `Bearer ${this.token}`, 'content-type': 'application/json' }
    })
    if (response.status === 401) throw new Unauthorized()
    if (!response.ok) {
      console.error(`Supabase ${response.status}: ${await response.text()}`)
      throw new Error('Cue couldn’t reach your notes. Try again in a moment.')
    }
    return response.json()
  }
}

/** An unexpired access token for a signed-in person. Its signature is checked by the database. */
export function looksValid(token: string): boolean {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return payload.role === 'authenticated' && typeof payload.exp === 'number' && payload.exp * 1000 > Date.now()
  } catch {
    return false
  }
}

/* ------------------------------------------------------------------- Writing */

/** This server's clock. Each instance is its own "device", with its own node id. */
const clock = new HybridLogicalClock(crypto.randomUUID().replace(/-/g, '').slice(0, 13))

/** What a draft (`Tx`) reads from: the days just read from the server. */
export function source(items: Item[]): ItemSource {
  const byId = new Map(items.map((i) => [i.id, i]))
  return { get: (id) => byId.get(id), itemsOn: (date) => items.filter((i) => i.date === date) }
}

/**
 * Stamp and upload a draft's changes. Each version is made newer than the stored one
 * (`observe`), so the server accepts the edit even if some device's clock runs ahead.
 */
export async function commit(notes: Notes, tx: Tx): Promise<number> {
  const now = Date.now()
  const records = tx.netChanges().map(({ before, after }) => {
    clock.observe(before?.version)
    return { ...after, updatedAt: now, version: clock.now() }
  })
  if (records.length) await notes.push(records)
  return records.length
}
