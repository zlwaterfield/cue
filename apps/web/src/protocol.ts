import type { LinkResults } from '@shared/linkList'
import type { LinkPreview } from '@shared/links'
import type { CueBridge, Item, SyncResult, SyncState } from '@shared/types'

/** What the page needs to know before it opens Cue. */
export interface AccountState {
  signedIn: boolean
  /** Someone chose to use Cue here without an account, and hasn't signed in since. */
  withoutAccount: boolean
  sync: SyncState
  /** Lines in this browser, whoever wrote them. Only counted for the sign-in page. */
  lines: number
}

/**
 * What the page and the worker say to each other: the browser's version of the Mac app's IPC
 * (`apps/desktop/src/preload/index.ts`).
 */

/** Edits written to localStorage as the page went away, in case the worker never got them. */
export interface Unsaved {
  id: string
  /** When, in epoch milliseconds. */
  at: number
  items: Item[]
  /** Older edits still on their way to the worker then, which it may have stored since. */
  sent: Item[]
}

/** The calls the worker answers. The rest of `CueBridge` belongs to the page. */
export interface WorkerApi
  extends Pick<CueBridge, 'loadDates' | 'saveItems' | 'search' | 'datesWithItems' | 'datesWithOpenTodos' | 'getSettings' | 'setSettings' | 'linkPreview'> {
  links(query: string, limit?: number): Promise<LinkResults>
  /** The whole Markdown tree in one zip, or null if nothing is written yet. */
  exportMarkdown(): Promise<{ zip: Uint8Array<ArrayBuffer>; count: number } | null>
  exportJSON(): Promise<string>
  /** Merge a backup file's text. What changed also comes as an `items` message. */
  importJSON(json: string): Promise<{ applied: number; skipped: number }>
  /** Save what an earlier page left behind, except where the stored line is newer. */
  recover(unsaved: Unsaved[]): Promise<void>

  account(): Promise<AccountState>
  /** Open straight into the editor from now on, until someone signs in. */
  useWithoutAccount(): Promise<void>
  /** Changes the server doesn't have, signed in or not. */
  unsent(): Promise<number>
  syncState(): Promise<SyncState>
  /** The first screen is up: carry on syncing if this browser was signed in. */
  startSync(): Promise<void>
  /** Back in front, or back online. */
  resumeSync(): Promise<void>
  /** Leaving: send what's waiting now rather than after the typing pause. */
  pushNow(): Promise<void>
  sendCode(email: string): Promise<SyncResult>
  verifyCode(email: string, code: string): Promise<SyncResult>
  startAppleSignIn(redirectTo: string): Promise<{ ok: true; url: string } | { ok: false; error: string }>
  finishAppleSignIn(code: string): Promise<SyncResult>
  /** Give up a sign-in the server hasn't answered yet. */
  cancelSignIn(): Promise<void>
  syncNow(): Promise<SyncResult>
  /** These two take the notes off this browser as well. */
  signOut(): Promise<void>
  deleteAccount(): Promise<SyncResult>
  /** The answer to a `join` message. */
  answerJoin(answer: JoinAnswer): Promise<void>
}

/** What to do with the notes already in this browser when it signs in to an account. */
export type JoinAnswer = 'add' | 'delete' | 'cancel'

export type Method = keyof WorkerApi

export interface Request {
  id: number
  method: Method
  args: unknown[]
}

export type Message =
  /** Another tab has the database. This one opens as soon as that tab closes. */
  | { type: 'waiting' }
  | { type: 'open' }
  /**
   * The database can't be opened here, or (`outdated`) not by this version of Cue.
   * `message` is for the console.
   */
  | { type: 'failed'; message: string; outdated: boolean }
  | { type: 'result'; id: number; value: unknown }
  | { type: 'error'; id: number; message: string }
  | { type: 'sync'; state: SyncState }
  /** Lines that changed on another device or came from a backup, already stored. */
  | { type: 'items'; items: Item[] }
  /** A link's page has been read, or couldn't be. */
  | { type: 'link'; url: string; preview: LinkPreview | null }
  /** Signing in to `email` with `lines` lines already here. Sign-in waits for `answerJoin`. */
  | { type: 'join'; email: string; lines: number }
