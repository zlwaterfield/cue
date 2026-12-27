import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { openDatabaseSync } from 'expo-sqlite'
import { collectLinks, filterLinks, type LinkResults } from '@shared/linkList'
import { fromRow, LINK_PAGES, LinkPages, toRow, type LinkPageRow, type StoredPage } from '@shared/linkPages'
import { fetchPage, type LinkPreview } from '@shared/links'
import type { SearchResult } from '@shared/types'
import { repo } from './app'

/**
 * Previews for lines that are only a link, kept on this phone in their own file. When each
 * page is read is `core/linkPages.ts`, as on the Mac.
 */

const db = openDatabaseSync('links.sqlite')
db.execSync(`CREATE TABLE IF NOT EXISTS previews (
  url TEXT PRIMARY KEY,
  preview TEXT,
  fetched_at INTEGER NOT NULL
)`)
if ((db.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0) < 1) {
  // Previews from before the Links list keep their icons; `fillLinks` reads their pages again.
  // The columns and the version commit together, so an upgrade cut short is simply done again.
  try {
    db.withTransactionSync(() => {
      db.execSync(`ALTER TABLE previews ADD COLUMN failed INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE previews ADD COLUMN search TEXT;
        PRAGMA user_version = 1;`)
    })
  } catch (error) {
    // It's only a cache: one that can't be brought up to date starts over.
    console.warn('Couldn’t update the link preview cache; starting it over', error)
    db.execSync(`DROP TABLE IF EXISTS previews;
      ${LINK_PAGES.create}
      PRAGMA user_version = 1;`)
  }
}
const read = db.prepareSync(LINK_PAGES.read)
const write = db.prepareSync(LINK_PAGES.write)
const searchable = db.prepareSync(LINK_PAGES.searchable)

/** Read on every render of a line, so kept at hand; and all there is, if the file can't be written. */
const memory = new Map<string, StoredPage | null>()
const listeners = new Map<string, Set<() => void>>()
/** Told whenever any page has been read, for a search that its words could now match. */
const readers = new Set<() => void>()

const pages = new LinkPages(
  {
    get(url) {
      if (memory.has(url)) return memory.get(url)!
      // Kept even if the read fails, so a broken file isn't asked again on every render.
      memory.set(url, null)
      const result = read.executeSync<LinkPageRow>([url])
      const page = fromRow(result.getFirstSync())
      result.resetSync()
      memory.set(url, page)
      return page
    },
    set(url, page) {
      memory.set(url, page)
      write.executeSync(toRow(url, page)).resetSync()
    }
  },
  (url) => fetchPage(url, fetch as never),
  (url) => {
    for (const listener of listeners.get(url) ?? []) listener()
    for (const reader of readers) reader()
  }
)

function subscribe(url: string, listener: () => void): () => void {
  let set = listeners.get(url)
  if (!set) listeners.set(url, (set = new Set()))
  set.add(listener)
  return () => {
    set.delete(listener)
    if (!set.size) listeners.delete(url)
  }
}

/** A link's preview, or null until (or unless) its page has one. */
export function useLinkPreview(url: string | null): LinkPreview | null {
  const sub = useCallback((listener: () => void) => (url ? subscribe(url, listener) : () => {}), [url])
  const preview = useSyncExternalStore(sub, () => (url ? pages.peek(url) : null))
  useEffect(() => {
    if (url) pages.get(url)
  }, [url])
  return preview
}

/** Call `listener` whenever a page has been read. Returns an unsubscribe function. */
export function onPageRead(listener: () => void): () => void {
  readers.add(listener)
  return () => readers.delete(listener)
}

/** What each page that's been read is found by, by URL. */
function searchText(): Map<string, string> {
  const found = new Map<string, string>()
  try {
    const result = searchable.executeSync<{ url: string; search: string }>([])
    for (const row of result.getAllSync()) found.set(row.url, row.search)
    result.resetSync()
  } catch (error) {
    console.warn('Couldn’t read what links are found by', error)
  }
  return found
}

/** Search every day, by its lines and by what the pages they link to say. */
export function searchNotes(query: string, limit: number): SearchResult[] {
  return repo.search(query, limit, { searchText, title: (url) => pages.peek(url)?.title ?? null })
}

/** The first `limit` links written, newest first, or of those matching `query`, and how many match. */
export function listLinks(query: string, limit = 200): LinkResults {
  const all = collectLinks(repo.linkLines())
  // Opening the list reads, in the background, the pages it can't find links by yet.
  if (!query.trim()) pages.fill(all.map((l) => l.url))
  const found = searchText()
  return filterLinks(all, query, (url) => found.get(url), limit)
}

/**
 * Links written on the Mac, or before the Links list, are read for it a while after
 * launch, so searching them works before the list is ever opened.
 */
setTimeout(() => pages.fill(collectLinks(repo.linkLines()).map((l) => l.url)), 30_000)
