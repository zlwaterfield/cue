import type { LinkPage, LinkPreview } from './links'

/**
 * Which links' pages to read, and when. Previews are fetched once and kept on the device: a
 * cache, never synced or backed up. The app says where they're kept (`LinkPageStore`) and
 * how a page is read.
 *
 * A stored preview is handed out at once and refreshed in the background once it's old. A
 * page that couldn't be reached is tried again after a while; until then its line shows the
 * link's address.
 *
 * Each page also keeps what the Links list finds it by (`linkSearchText`): its title,
 * description and the start of its text. Links that no line has shown yet, such as one in
 * the middle of a sentence, are read for that in the background (`fill`), behind any
 * preview a line on screen is waiting for.
 */

const FRESH_FOR = 14 * 24 * 60 * 60_000
const RETRY_AFTER = 60 * 60_000
const FILL_RETRY_AFTER = 24 * 60 * 60_000
const AT_ONCE = 3

export interface StoredPage {
  preview: LinkPreview | null
  fetchedAt: number
  /** The page didn't answer last time. */
  failed: boolean
  /** What the Links list finds the page by; null until its page has been read for it. */
  search: string | null
}

export interface LinkPageStore {
  get(url: string): StoredPage | null
  set(url: string, page: StoredPage): void
}

/** The table both apps keep them in, each in a file of its own beside the notes. */
export const LINK_PAGES = {
  create: `CREATE TABLE previews (
    url TEXT PRIMARY KEY,
    preview TEXT,
    fetched_at INTEGER NOT NULL,
    failed INTEGER NOT NULL DEFAULT 0,
    search TEXT
  );`,
  read: 'SELECT preview, fetched_at, failed, search FROM previews WHERE url = ?',
  write: 'INSERT OR REPLACE INTO previews (url, preview, fetched_at, failed, search) VALUES (?, ?, ?, ?, ?)',
  searchable: 'SELECT url, search FROM previews WHERE search IS NOT NULL'
}

export interface LinkPageRow {
  preview: string | null
  fetched_at: number
  failed: number
  search: string | null
}

export function fromRow(row: LinkPageRow | null | undefined): StoredPage | null {
  if (!row) return null
  return { preview: row.preview ? (JSON.parse(row.preview) as LinkPreview) : null, fetchedAt: row.fetched_at, failed: !!row.failed, search: row.search }
}

/** What `LINK_PAGES.write` takes. */
export function toRow(url: string, page: StoredPage): [string, string | null, number, number, string | null] {
  return [url, page.preview ? JSON.stringify(page.preview) : null, page.fetchedAt, page.failed ? 1 : 0, page.search]
}

const readable = (url: string): boolean => /^https?:\/\//i.test(url) && url.length <= 2048

export class LinkPages {
  private queue: string[] = []
  private loading = new Set<string>()

  constructor(
    private readonly store: LinkPageStore,
    private readonly load: (url: string) => Promise<LinkPage>,
    /** A page has been read, or couldn't be: its preview as it is now. */
    private readonly onRead: (url: string, preview: LinkPreview | null) => void
  ) {}

  /** The stored preview for a link (null until its page has answered), fetching nothing. */
  peek(url: string): LinkPreview | null {
    return this.stored(url)?.preview ?? null
  }

  /** The stored preview for a link, fetching it if it's due. */
  get(url: string): LinkPreview | null {
    if (!readable(url)) return null
    const page = this.stored(url)
    // A page that didn't answer last time is tried again sooner, even if it has an older preview.
    if (!page || Date.now() - page.fetchedAt > (page.preview && !page.failed ? FRESH_FOR : RETRY_AFTER)) this.request(url, true)
    return page?.preview ?? null
  }

  /**
   * Read the pages of links the Links list can't find by their page yet: never fetched, or
   * kept from before it existed. A page that didn't answer is left for a day, so a dead
   * link isn't asked for every time. These go behind every preview a line is waiting for.
   */
  fill(urls: string[]): void {
    for (const url of urls) {
      if (!readable(url)) continue
      const page = this.stored(url)
      if (page && (page.search !== null || (page.failed && Date.now() - page.fetchedAt < FILL_RETRY_AFTER))) continue
      this.request(url, false)
    }
  }

  private stored(url: string): StoredPage | null {
    try {
      return this.store.get(url)
    } catch (error) {
      console.warn('Couldn’t read a link preview', error)
      return null
    }
  }

  /** A line on screen waiting for its preview goes first (`soon`); filling in for search, last. */
  private request(url: string, soon: boolean): void {
    if (this.loading.has(url)) return
    const queued = this.queue.indexOf(url)
    if (queued >= 0) {
      if (!soon) return
      this.queue.splice(queued, 1)
    }
    if (soon) this.queue.unshift(url)
    else this.queue.push(url)
    this.pump()
  }

  private pump(): void {
    while (this.loading.size < AT_ONCE && this.queue.length) {
      const url = this.queue.shift()!
      this.loading.add(url)
      void this.load(url)
        .catch(() => null)
        .then((page) => {
          this.loading.delete(url)
          this.save(url, page)
          this.pump()
        })
    }
  }

  private save(url: string, page: LinkPage | null): void {
    // A page that was reachable before and isn't right now keeps its preview, and what it's found by.
    const previous = page ? null : this.stored(url)
    const kept: StoredPage = {
      preview: page?.preview ?? previous?.preview ?? null,
      fetchedAt: Date.now(),
      failed: !page,
      search: page?.search ?? previous?.search ?? null
    }
    try {
      this.store.set(url, kept)
    } catch (error) {
      console.warn('Couldn’t store a link preview', error)
    }
    this.onRead(url, kept.preview)
  }
}
