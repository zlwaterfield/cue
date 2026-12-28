import type { ReadPages } from '@shared/linkList'
import { fromRow, LINK_PAGES, LinkPages, toRow, type LinkPageRow } from '@shared/linkPages'
import type { LinkPage, LinkPreview } from '@shared/links'
import type { SqlDatabase } from '@shared/sqlite'

/**
 * Previews for lines that are only a link, kept in this browser in their own file, apart from
 * the notes. When each page is read is `core/linkPages.ts`, as on the Mac. A browser can't
 * read another site's page, so the sync server does (`supabase/functions/preview`). That's
 * only for someone signed in, whose links it has already: without an account, nothing
 * written here leaves the browser, and links show their address.
 */

const SCHEMA = 1

export interface LinksOptions {
  signedIn: () => boolean
  load: (url: string) => Promise<LinkPage>
  onPreview: (url: string, preview: LinkPreview | null) => void
}

export class WebLinks implements ReadPages {
  private readonly pages: LinkPages
  /** Links on screen while signed out, to read once someone signs in. */
  private readonly waiting = new Set<string>()

  constructor(
    private readonly db: SqlDatabase,
    private readonly options: LinksOptions
  ) {
    const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number }
    // It's only a cache, so any other version of it starts over.
    if (version !== SCHEMA) db.exec(`BEGIN; DROP TABLE IF EXISTS previews; ${LINK_PAGES.create} PRAGMA user_version = ${SCHEMA}; COMMIT;`)
    this.pages = new LinkPages(
      {
        get: (url) => fromRow(db.prepare(LINK_PAGES.read).get(url) as LinkPageRow | undefined),
        set: (url, page) => {
          // An answer that arrives after signing out mustn't leave anything behind.
          if (options.signedIn()) db.prepare(LINK_PAGES.write).run(...toRow(url, page))
        }
      },
      options.load,
      options.onPreview
    )
  }

  /** The stored preview for a link (null until its page has answered), asking for it if it's due. */
  get(url: string): LinkPreview | null {
    if (this.options.signedIn()) return this.pages.get(url)
    this.waiting.add(url)
    return this.pages.peek(url)
  }

  /** Someone signed in: read the links that were waiting for it. */
  signedIn(): void {
    for (const url of this.waiting) {
      const preview = this.pages.get(url)
      if (preview) this.options.onPreview(url, preview)
    }
    this.waiting.clear()
  }

  /** Read the pages of links the Links list can't find by their page yet. */
  fill(urls: string[]): void {
    if (this.options.signedIn()) this.pages.fill(urls)
  }

  /** What each page that's been read is found by, by URL. */
  searchText(): Map<string, string> {
    return new Map((this.db.prepare(LINK_PAGES.searchable).all() as Array<{ url: string; search: string }>).map((r) => [r.url, r.search]))
  }

  /** A page's title, from its stored preview, fetching nothing. */
  title(url: string): string | null {
    return this.pages.peek(url)?.title ?? null
  }

  /** The notes are going from this browser, so their links go too, rewriting the file as for the notes. */
  forget(): void {
    this.waiting.clear()
    this.db.exec('DELETE FROM previews; VACUUM; PRAGMA wal_checkpoint(TRUNCATE);')
  }
}
