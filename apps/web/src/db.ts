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

/** Opens Cue's database. The caller must be the only one with it open (see `worker.ts`). */
export async function openDatabase(): Promise<SqlDatabase> {
  const sqlite3 = await sqlite3InitModule()
  const pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'cue' })
  const db = new WebDatabase(new pool.OpfsSAHPoolDb('/cue.sqlite'))
  // WAL shares memory between connections, which OPFS can't do. With one connection holding
  // the file it isn't needed, and without this line `journal_mode = WAL` is quietly ignored.
  db.exec('PRAGMA locking_mode = EXCLUSIVE')
  db.exec(PRAGMAS)
  migrate(db)
  return db
}
