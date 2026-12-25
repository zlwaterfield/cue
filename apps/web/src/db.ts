import sqlite3InitModule, { type Database, type PreparedStatement, type SqlValue as WasmValue } from '@sqlite.org/sqlite-wasm'
import { migrate, PRAGMAS, type SqlDatabase, type SqlStatement, type SqlValue } from '@shared/sqlite'

/**
 * SQLite in a browser: the official WebAssembly build, storing to the origin private file
 * system (OPFS) through its `opfs-sahpool` VFS. That one is synchronous, like `node:sqlite`,
 * but only inside a dedicated worker, and needs no cross-origin isolation headers. The
 * schema, migrations and durability settings are the shared ones (`core/sqlite.ts`).
 */

class Statement implements SqlStatement {
  constructor(private readonly statement: PreparedStatement) {}

  // Every call ends with a reset: a statement left mid-read would hold its snapshot open.

  run(...params: SqlValue[]): unknown {
    try {
      return this.bind(params).step()
    } finally {
      this.statement.reset()
    }
  }

  get(...params: SqlValue[]): unknown {
    try {
      const statement = this.bind(params)
      return statement.step() ? statement.get({}) : undefined
    } finally {
      this.statement.reset()
    }
  }

  all(...params: SqlValue[]): unknown[] {
    try {
      const statement = this.bind(params)
      const rows: unknown[] = []
      while (statement.step()) rows.push(statement.get({}))
      return rows
    } finally {
      this.statement.reset()
    }
  }

  /** SQLite's wrapper throws when asked to bind nothing to a statement with no parameters. */
  private bind(params: SqlValue[]): PreparedStatement {
    return params.length ? this.statement.bind(params as WasmValue[]) : this.statement
  }
}

class WebDatabase implements SqlDatabase {
  /** Nothing frees a statement here, and the repository's queries come in few shapes: compile each once. */
  private readonly cache = new Map<string, Statement>()

  constructor(private readonly db: Database) {}

  exec(sql: string): void {
    this.db.exec(sql)
  }

  prepare(sql: string): SqlStatement {
    let statement = this.cache.get(sql)
    if (!statement) this.cache.set(sql, (statement = new Statement(this.db.prepare(sql))))
    return statement
  }
}

/** Files the pool can hold: two databases, each with its WAL, and room for SQLite's own. */
const FILES = 8

export interface Databases {
  notes: SqlDatabase
  /** The link preview cache, in a file of its own. */
  links: SqlDatabase
}

/** Opens Cue's databases. The caller must be the only one with them open (see `worker.ts`). */
export async function openDatabases(): Promise<Databases> {
  const sqlite3 = await sqlite3InitModule()
  const pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'cue', initialCapacity: FILES })
  const db = new WebDatabase(new pool.OpfsSAHPoolDb('/cue.sqlite'))
  // WAL shares memory between connections, which OPFS can't do. With one connection holding
  // the file it isn't needed, and without this line `journal_mode = WAL` is quietly ignored.
  db.exec('PRAGMA locking_mode = EXCLUSIVE')
  db.exec(PRAGMAS)
  migrate(db)
  let links: WebDatabase
  try {
    // A browser from before the cache made a smaller pool.
    await pool.reserveMinimumCapacity(FILES)
    links = new WebDatabase(new pool.OpfsSAHPoolDb('/links.sqlite'))
    links.exec('PRAGMA locking_mode = EXCLUSIVE; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;')
  } catch (error) {
    // Never keeps the notes from opening: previews last as long as the page.
    console.error('Couldn’t open the link preview cache', error)
    links = new WebDatabase(new sqlite3.oo1.DB(':memory:'))
  }
  return { notes: db, links }
}
