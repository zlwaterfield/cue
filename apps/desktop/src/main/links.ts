import { DatabaseSync } from 'node:sqlite'
import { fromRow, LINK_PAGES, LinkPages, toRow, type LinkPageRow } from '@shared/linkPages'
import type { ReadPages } from '@shared/linkList'
import { fetchPageWithIcon } from '@shared/linkIcon'
import type { LinkPreview } from '@shared/links'

/**
 * Previews for lines that are only a link, kept on this Mac in their own file, apart from
 * the notes. When each page is read is `core/linkPages.ts`. The page's icon is stored with
 * its preview, so a preview draws at once, offline too, and the window never loads anything
 * from the web itself.
 */

const SCHEMA = 2

type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export class LinkPreviews implements ReadPages {
  private db: DatabaseSync
  private searchable
  private pages: LinkPages

  constructor(
    file: string,
    fetch: Fetch,
    onPreview: (url: string, preview: LinkPreview | null) => void
  ) {
    try {
      this.db = new DatabaseSync(file)
    } catch (error) {
      console.error('Couldn’t open the link preview cache', error)
      this.db = new DatabaseSync(':memory:')
    }
    try {
      this.migrate()
    } catch (error) {
      // Not even starting over worked (a locked or broken file): previews last this session.
      console.error('Couldn’t use the link preview cache', error)
      this.db = new DatabaseSync(':memory:')
      this.migrate()
    }
    const read = this.db.prepare(LINK_PAGES.read)
    const write = this.db.prepare(LINK_PAGES.write)
    this.searchable = this.db.prepare(LINK_PAGES.searchable)
    this.pages = new LinkPages(
      {
        get: (url) => fromRow(read.get(url) as unknown as LinkPageRow | undefined),
        set: (url, page) => void write.run(...toRow(url, page))
      },
      (url) => fetchPageWithIcon(url, fetch),
      onPreview
    )
  }

  /**
   * Bring the file up to this version. Each step and its version number commit together, so
   * a Cue that stops part-way through finds the file as it was. A file that still can't be
   * read this way is only a cache, so it starts over.
   */
  private migrate(): void {
    const step = (sql: string): void => {
      this.db.exec('BEGIN IMMEDIATE')
      try {
        this.db.exec(`${sql} PRAGMA user_version = ${SCHEMA};`)
        this.db.exec('COMMIT')
      } catch (error) {
        this.db.exec('ROLLBACK')
        throw error
      }
    }
    const version = (this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
    if (version === SCHEMA) return
    try {
      // Previews from before the Links list keep their icons; `fill` reads their pages again for search.
      if (version === 1) step('ALTER TABLE previews ADD COLUMN search TEXT;')
      else step(`DROP TABLE IF EXISTS previews; ${LINK_PAGES.create}`)
    } catch (error) {
      console.error('Couldn’t update the link preview cache; starting it over', error)
      step(`DROP TABLE IF EXISTS previews; ${LINK_PAGES.create}`)
    }
  }

  /** The stored preview for a link (null until its page has answered), fetching it if it's due. */
  get(url: string): LinkPreview | null {
    return this.pages.get(url)
  }

  /** Read the pages of links the Links list can't find by their page yet. */
  fill(urls: string[]): void {
    this.pages.fill(urls)
  }

  /** What each page that's been read is found by, by URL. */
  searchText(): Map<string, string> {
    try {
      return new Map((this.searchable.all() as Array<{ url: string; search: string }>).map((r) => [r.url, r.search]))
    } catch (error) {
      console.warn('Couldn’t read what links are found by', error)
      return new Map()
    }
  }

  /** A page's title, from its stored preview, fetching nothing. */
  title(url: string): string | null {
    return this.pages.peek(url)?.title ?? null
  }

  close(): void {
    try {
      this.db.close()
    } catch {
      // already closed
    }
  }
}
