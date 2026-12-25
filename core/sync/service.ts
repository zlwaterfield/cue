import type { LinkPage } from '../links'
import { isTextOnlyChange, type Repository } from '../repository'
import type { Item, SignInMethod, SyncResult, SyncState } from '../types'
import { errorMessage, OfflineError, SessionError, SyncEngine, SyncError, type EngineTiming, type SessionEnd, type SyncTransport } from './engine'
import { DELETE_FAILED, SIGN_IN_FAILED, SYNC_OFFLINE } from './status'
import type { Account, SessionStore, SupabaseSync, SyncConfig } from './supabase'

/**
 * Sync's lifecycle and the state the UI shows, on the Mac (in the main process), on the web
 * (in the storage worker) and on the iPhone (behind `apps/mobile/src/core/sync.ts`). Sync is off by default. Until someone signs in, this class
 * does nothing: the Supabase client isn't loaded and nothing touches the network. Cue on
 * one Mac works exactly the same either way.
 */

/** The sync server connection, as the service needs it (`SupabaseSync`, or a fake in tests). */
export type SyncClient = Pick<
  SupabaseSync,
  'sendCode' | 'verifyCode' | 'appleSignInUrl' | 'exchangeCode' | 'onSignedOut' | 'checkSession' | 'signOut' | 'deleteAccount' | 'listen' | 'unlisten'
> &
  SyncTransport &
  /** Only the iPhone uses these. */
  Partial<Pick<SupabaseSync, 'signInWithApple' | 'setForeground'>> &
  /** Only the web app uses this. */
  Partial<Pick<SupabaseSync, 'linkPage'>>

/** The browser coming back from Apple's page (`apps/desktop/src/main/sync/browserReturn.ts`). */
export interface BrowserReturn {
  /** Where the browser should come back to. */
  url: string
  /** The one-time code. Rejects with `SignInCancelled`, a timeout, or the server's refusal. */
  code: Promise<string>
  cancel(): void
}

/** Someone cancelled: no message to show. */
export class SignInCancelled extends Error {
  constructor() {
    super('Sign-in was cancelled.')
    this.name = 'SignInCancelled'
  }
}

export interface SyncServiceOptions {
  config: SyncConfig | null
  /** Where these notes are, as the messages say it: "on this Mac", "in this browser". */
  here: string
  /** Encrypts the stored session (the macOS Keychain via `safeStorage`). */
  cipher?: { encrypt(text: string): string; decrypt(text: string): string }
  /** Where the session is kept instead of the database (the iPhone's Keychain). */
  sessions?: SessionStore
  /** How soon edits go out, where the engine's own timing doesn't suit. */
  timing?: Partial<EngineTiming>
  onState: (state: SyncState) => void
  onRemoteChanges: (items: Item[]) => void
  /** Sign in with Apple in the browser: opens Apple's page, and waits for it to come back. */
  browser?: { open: (url: string) => Promise<void>; awaitReturn: () => Promise<BrowserReturn> }
  /**
   * Asked before the notes already here join an account they haven't synced with. False
   * gives up the sign-in, and nothing is uploaded. Without it, they always join.
   */
  confirmJoin?: (account: Account) => Promise<boolean>
  /** Overridable for tests. */
  connect?: (config: SyncConfig, store: SessionStore) => Promise<SyncClient>
}

interface Ended {
  email: string
  reason: SessionEnd
  method?: SignInMethod
}

const ACCOUNT = 'sync_account'
/** The account this database last synced with; switching accounts re-uploads everything. */
const SYNCED_WITH = 'sync_user'
const CURSOR = 'sync_cursor'
/** The first download of this account to this device hasn't finished, even across relaunches. */
const JOINING = 'sync_joining'
/** The session the server ended, kept so Settings can still offer to sign in again after a restart. */
const ENDED = 'sync_ended'
const SESSION_PREFIX = 'sync_session:'
/** Where supabase-js keeps the session (`storageKey`) and a pending PKCE verifier. */
const SESSION_KEYS = ['session', 'session-code-verifier']

/** Pull when coming back to the app if the last sync is older than this. */
const STALE_AFTER = 60_000
/** Ask the auth server about a refused session at most this often. */
const CHECK_EVERY = 30_000
/**
 * On launch and coming back, ask whether the session still stands, at most this often.
 * Pulls succeed for a deleted account (there's just nothing new), so a Mac that only
 * reads would otherwise keep saying "Synced just now".
 */
const VERIFY_EVERY = 30 * 60_000

const NO_SERVER = 'Sync isn’t available in this build.'

const endedMessage = (reason: SessionEnd, here: string): string =>
  reason === 'expired'
    ? 'Your sync session ended. Sign in again to keep syncing.'
    : `Your account was deleted on another device. Notes ${here} stay here.`

export class SyncService {
  private client: Promise<SyncClient> | null = null
  private engine: SyncEngine | null = null
  private started = false
  private account: Account | null = null
  private message: string | null = null
  private ended: Ended | null
  private checkedAt = 0
  private verifiedAt = 0
  private shownPending = 0
  /** Sign in with Apple, while it waits for the browser. */
  private browserSignIn: BrowserReturn | null = null
  /** Sign-ins that can make a session (a code, or Apple), numbered as they start. */
  private signInsStarted = 0
  /** Every sign-in numbered up to this was cancelled (`cancelSignIn`): its late answer is ignored. */
  private cancelledThrough = 0
  /** A cancelled sign-in forgetting its session. The next sign-in waits for it, so it can't forget that one's. */
  private forgetting: Promise<void> = Promise.resolve()
  /** The first download hasn't finished: this engine's first sync completes it. */
  private joining = false
  private recent = false
  /** Whether the app is on screen, where that matters (`setForeground`). */
  private foreground: boolean | null = null
  private readonly sessions: SessionStore
  /** Resolves once an engine has started (`begin`). */
  private readonly engineStarted: Promise<void>
  private markEngineStarted: () => void = () => {}

  constructor(
    private readonly repo: Repository,
    private readonly options: SyncServiceOptions
  ) {
    this.ended = this.readEnded()
    this.sessions = options.sessions ?? this.metaSessions()
    this.engineStarted = new Promise((resolve) => (this.markEngineStarted = resolve))
  }

  /** The account this device is signed in to, known before `start` has loaded anything. */
  signedInAs(): string | null {
    return (this.account ?? this.readAccount())?.email ?? null
  }

  /** Resume syncing if this device was signed in. Call once the first screen is up. */
  async start(): Promise<void> {
    if (this.started) return
    this.started = true
    const stored = this.readAccount()
    if (!stored) {
      // Signed out, or a sign-in was abandoned part-way: keep no session for it.
      for (const key of SESSION_KEYS) this.sessions.remove(key)
      return
    }
    if (!this.options.config) return
    try {
      await this.begin(stored)
      this.verifySession()
    } catch (error) {
      console.error('Sync failed to start', error)
    }
  }

  state(): SyncState {
    const engine = this.engine
    const ended = this.options.config && !this.account ? this.ended : null
    return {
      available: !!this.options.config,
      server: this.options.config?.url ?? null,
      email: this.account?.email ?? null,
      status: engine ? engine.status : 'off',
      lastSyncedAt: engine?.lastSyncedAt ?? null,
      pending: this.account ? this.repo.pendingCount() : 0,
      message: ended ? endedMessage(ended.reason, this.options.here) : this.message,
      needsSignIn: !!ended,
      // A deleted account can't be signed back in to; turning sync on starts afresh.
      previousEmail: ended?.reason === 'expired' ? ended.email : null,
      previousMethod: ended?.reason === 'expired' ? (ended.method ?? 'email') : null
    }
  }

  /**
   * How far the first download of this account to this device has got. `recent`: today ± 7
   * days have already arrived.
   */
  download(): { downloading: boolean; recent: boolean } {
    return { downloading: !!this.engine && !this.engine.lastSyncedAt && this.joining, recent: this.recent }
  }

  /* ----------------------------------------------------------- Triggers */

  /**
   * Store edits from the editor. With sync on, anything but typing (a new line, a move, a
   * toggle, a delete) goes to the server right away rather than after the typing pause.
   */
  save(items: Item[]): Item[] {
    const soon =
      !!this.engine &&
      items.some((item) => {
        const existing = typeof item?.id === 'string' ? this.repo.get(item.id) : null
        return !existing || !isTextOnlyChange(existing, item)
      })
    const saved = this.repo.saveItems(items)
    if (saved.length) this.localChange({ soon })
    return saved
  }

  /** A local edit was saved. `soon` for anything but typing, which goes without the typing pause. */
  localChange(options?: { soon?: boolean }): void {
    const engine = this.engine
    if (!engine) return
    engine.localChange(options)
    // Nothing goes out while offline or paused, so keep the waiting count current.
    if ((engine.status === 'offline' || engine.status === 'error') && this.repo.pendingCount() !== this.shownPending) this.emit()
  }

  /**
   * Cue came back to the front, the Mac woke up, or the browser came back online. With
   * `missed`, hints can't have arrived meanwhile (a suspended iPhone app), so pull however
   * recent the last sync is.
   */
  resume({ missed = false } = {}): void {
    const engine = this.engine
    if (!engine) return
    const stale = missed || !engine.lastSyncedAt || Date.now() - engine.lastSyncedAt > STALE_AFTER
    if (stale || engine.status === 'offline' || engine.status === 'error') void engine.sync().catch(() => {})
    if (stale) this.verifySession()
  }

  /** Signed in, online as far as we know, and holding changes the server doesn't have. */
  hasUnsentChanges(): boolean {
    return !!this.engine && this.engine.status !== 'offline' && this.repo.pendingCount() > 0
  }

  /** Push what's pending, waiting at most `timeout` ms. Used when quitting. */
  async flush(timeout: number): Promise<void> {
    if (!this.engine) return
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      this.engine.flush().catch(() => {}),
      new Promise((resolve) => (timer = setTimeout(resolve, timeout)))
    ])
    clearTimeout(timer)
  }

  /**
   * Bring this device up to date with the server, waiting at most `ms`, before acting on
   * something the server may already have. Resolves either way: offline, or with sync
   * off, what's here is all there is to go on.
   */
  async catchUp(ms: number): Promise<void> {
    if (!this.signedInAs()) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const waited = new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))
    const synced = this.engineStarted.then(() => this.engine?.sync()).catch(() => {})
    await Promise.race([synced, waited])
    clearTimeout(timer)
  }

  /** The app came on or off screen, where the session can only be kept fresh while it's on. */
  setForeground(foreground: boolean): void {
    this.foreground = foreground
    void this.loaded().then((client) => client?.setForeground?.(foreground))
  }

  /** A link's page as the server reads it, for the web app. Waits for `start` or a sign-in. */
  async linkPage(url: string): Promise<LinkPage> {
    await this.engineStarted
    const client = await this.loaded()
    if (!client?.linkPage || !this.account) throw new SyncError('Sync is off.')
    return client.linkPage(url)
  }

  async syncNow(): Promise<SyncResult> {
    const engine = this.engine
    if (!engine) return { ok: false, error: 'Sync is off.' }
    try {
      await engine.sync()
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof OfflineError ? SYNC_OFFLINE : errorMessage(error) }
    }
  }

  /* ------------------------------------------------------------- Account */

  async sendCode(email: string): Promise<SyncResult> {
    return attempt(async () => {
      const client = await this.connect()
      await client.sendCode(email.trim())
    }, SIGN_IN_FAILED)
  }

  async verifyCode(email: string, code: string): Promise<SyncResult> {
    const current = ++this.signInsStarted
    return attempt(async () => {
      const client = await this.connect()
      await this.forgetting
      await this.finishSignIn(current, await client.verifyCode(email.trim(), code.replace(/\s+/g, '')))
    }, SIGN_IN_FAILED)
  }

  /**
   * Sign in with Apple: Apple's page opens in the browser, which comes back to this Mac
   * with a one-time code, and sync starts. Cancelled (`cancelSignIn`, or Cancel on Apple's
   * page), it resolves with an empty error: there's nothing to explain.
   */
  async signInWithApple(): Promise<SyncResult> {
    this.cancelSignIn()
    const current = ++this.signInsStarted
    let pending: BrowserReturn | null = null
    try {
      return await attempt(async () => {
        const browser = this.options.browser
        if (!browser) throw new SyncError('Sign in with Apple isn’t available here.')
        // Listen first, so Cancel works from the very start.
        pending = this.browserSignIn = await browser.awaitReturn()
        const client = await this.connect()
        await this.forgetting
        await browser.open(await client.appleSignInUrl(pending.url))
        await this.finishSignIn(current, await client.exchangeCode(await pending.code))
      }, SIGN_IN_FAILED)
    } finally {
      const done = pending as BrowserReturn | null
      done?.cancel()
      if (this.browserSignIn === done) this.browserSignIn = null
    }
  }

  /**
   * Sign in with Apple through the system's own sheet (iPhone). `ask` shows it, and resolves
   * with Apple's identity token and the nonce whose hash Apple was given. It rejects with
   * `SignInCancelled`, or with a `SyncError` that says what went wrong.
   */
  async signInWithAppleSheet(ask: () => Promise<{ token: string; nonce: string }>): Promise<SyncResult> {
    if (!this.options.config) return { ok: false, error: NO_SERVER }
    const current = ++this.signInsStarted
    return attempt(async () => {
      const { token, nonce } = await ask()
      const client = await this.connect()
      if (!client.signInWithApple) throw new SyncError('Sign in with Apple isn’t available here.')
      await this.forgetting
      await this.finishSignIn(current, await client.signInWithApple(token, nonce))
    }, SIGN_IN_FAILED)
  }

  /**
   * Give up signing in, whichever way: an answer still on its way (from the browser, or from
   * the server) mustn't turn sync on.
   */
  cancelSignIn(): void {
    this.cancelledThrough = this.signInsStarted
    this.browserSignIn?.cancel()
  }

  /**
   * Sign in with Apple where the page itself has to leave for it (the web app). Resolves
   * with the address to go to; Apple's answer comes back to `redirectTo`, with a one-time
   * code for `finishAppleSignIn`.
   */
  async startAppleSignIn(redirectTo: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
    try {
      const client = await this.connect()
      return { ok: true, url: await client.appleSignInUrl(redirectTo) }
    } catch (error) {
      return { ok: false, error: errorMessage(error, SIGN_IN_FAILED) }
    }
  }

  async finishAppleSignIn(code: string): Promise<SyncResult> {
    const current = ++this.signInsStarted
    return attempt(async () => {
      const client = await this.connect()
      await this.forgetting
      await this.finishSignIn(current, await client.exchangeCode(code))
    }, SIGN_IN_FAILED)
  }

  /**
   * Stop syncing on this device. Local notes are untouched and keep working, unless
   * `removeNotes` takes them off this device too (the web app, whose browser may be
   * shared). Any the server doesn't have are then gone: check `pendingCount` first.
   */
  async signOut({ removeNotes = false } = {}): Promise<void> {
    // Settings shows Off at once; a request still in flight finishes (or times out) after.
    const ending = this.end({ forget: true })
    this.message = null
    this.setEnded(null)
    this.emit()
    await ending
    if (removeNotes) {
      this.repo.forgetItems()
      // Signing in again, to any account, downloads it from the start.
      this.repo.deleteMeta(SYNCED_WITH)
      this.repo.deleteMeta(CURSOR)
      this.repo.deleteMeta(JOINING)
    }
    await this.forgetSession()
  }

  async deleteAccount(options?: { removeNotes?: boolean }): Promise<SyncResult> {
    const client = await this.loaded()
    if (!client || !this.account) return { ok: false, error: 'Sync is off.' }
    const result = await attempt(() => client.deleteAccount(), DELETE_FAILED)
    if (!result.ok) return result
    this.repo.deleteMeta(SYNCED_WITH)
    this.repo.deleteMeta(CURSOR)
    this.repo.deleteMeta(JOINING)
    await this.signOut(options)
    return result
  }

  /* ------------------------------------------------------------ Internals */

  /** Turn sync on with the account the server just signed in, unless sign-in was cancelled meanwhile. */
  private async finishSignIn(current: number, account: Account): Promise<void> {
    if (current > this.cancelledThrough) return this.signedIn(account)
    // Forget the session the server just made; nothing was queued or uploaded. Unless a
    // newer sign-in has started since, or finished: the client's session is that one's now.
    if (current === this.signInsStarted && !this.account) {
      this.forgetting = this.forgetSession()
      await this.forgetting
    }
    throw new SignInCancelled()
  }

  /** Drop the session the client holds. */
  private async forgetSession(): Promise<void> {
    await (await this.loaded())?.signOut().catch((error) => console.error('Sign out failed', error))
  }

  private async signedIn(account: Account): Promise<void> {
    if (this.repo.getMeta(SYNCED_WITH) !== account.id) {
      if (this.options.confirmJoin && !(await this.options.confirmJoin(account))) {
        // Forget the session the server just made.
        await this.forgetSession()
        throw new SignInCancelled()
      }
      // First sync for this database with this account: upload everything it has.
      this.repo.queueAll()
      this.repo.setMeta(CURSOR, '0')
      this.repo.setMeta(JOINING, '1')
      this.repo.setMeta(SYNCED_WITH, account.id)
    }
    this.message = null
    await this.begin(account)
  }

  private async begin(account: Account): Promise<void> {
    // Signing in before `start` leaves it nothing to resume.
    this.started = true
    await this.end()
    const client = await this.connect()
    this.repo.setMeta(ACCOUNT, JSON.stringify(account))
    this.account = account
    this.setEnded(null)
    // The cursor moves on with every page, so a download cut short by a relaunch is
    // remembered in meta. Today ± 7 days were stored before the cursor first moved.
    const cursor = this.repo.getMeta(CURSOR)
    this.joining = cursor === '0' || this.repo.getMeta(JOINING) === '1'
    this.recent = cursor !== '0'
    const engine = new SyncEngine(
      this.repo,
      client,
      {
        onRemoteChanges: (items) => this.options.onRemoteChanges(items),
        onRecentReady: () => {
          if (this.engine !== engine) return
          this.recent = true
          this.emit()
        },
        onStatus: (_status, error) => {
          if (this.engine !== engine) return
          if (this.joining && engine.lastSyncedAt) {
            this.joining = false
            this.repo.deleteMeta(JOINING)
          }
          this.message = error && !(error instanceof OfflineError) ? errorMessage(error) : null
          this.emit()
          if (error instanceof SessionError) this.checkSession(client, error.reason)
        }
      },
      this.options.timing
    )
    this.engine = engine
    this.markEngineStarted()
    if (this.foreground !== null) client.setForeground?.(this.foreground)
    void client.listen(account, (seq) => engine.remoteChange(seq), (live) => engine.setLive(live)).catch((error) => {
      console.error('Sync hints unavailable', error)
      engine.setLive(false)
    })
    engine.start()
    this.emit()
  }

  /** Stop syncing. With `forget`, this device no longer counts as signed in. */
  private async end(options: { forget?: boolean } = {}): Promise<void> {
    const engine = this.engine
    this.engine = null
    this.account = null
    if (options.forget) this.repo.deleteMeta(ACCOUNT)
    // Stop first: from here on, a request still in flight can't write anything.
    const stopping = engine?.stop()
    ;(await this.loaded())?.unlisten()
    await stopping
  }

  /**
   * The server refused the session. Ask the auth server, at most every `CHECK_EVERY`;
   * if the session is over, the client signs out and `onSignedOut` ends sync.
   */
  private checkSession(client: SyncClient, reason: SessionEnd): void {
    if (Date.now() - this.checkedAt < CHECK_EVERY) return
    this.checkedAt = Date.now()
    void client.checkSession(reason).catch((error) => console.error('Couldn’t check the sync session', error))
  }

  /** Ask the auth server whether the session still stands, at most every `VERIFY_EVERY`. */
  private verifySession(): void {
    if (!this.engine || Date.now() - this.verifiedAt < VERIFY_EVERY) return
    this.verifiedAt = Date.now()
    void this.loaded()
      .then((client) => client?.checkSession('expired'))
      .catch((error) => console.error('Couldn’t check the sync session', error))
  }

  /** Load the Supabase client on first use (once, however many calls race to it). */
  private connect(): Promise<SyncClient> {
    const config = this.options.config
    if (!config) return Promise.reject(new SyncError(NO_SERVER))
    const connect = this.options.connect ?? (async (c, s) => new (await import('./supabase')).SupabaseSync(c, s))
    if (!this.client) {
      this.client = connect(config, this.sessions).then((client) => {
        // The server ended the session: it expired or was revoked, or the account was
        // deleted elsewhere. Sync stops, every note stays, and Settings offers to sign in again.
        client.onSignedOut((reason) => {
          const account = this.account
          if (!account) return
          this.setEnded({ email: account.email, reason, method: account.method })
          void this.end({ forget: true })
          this.emit()
        })
        return client
      })
      this.client.catch(() => (this.client = null))
    }
    return this.client
  }

  /** The client, if it has been loaded. */
  private async loaded(): Promise<SyncClient | null> {
    return (await this.client?.catch(() => null)) ?? null
  }

  /** The session in the database's meta, encrypted if there's a cipher. */
  private metaSessions(): SessionStore {
    const cipher = this.options.cipher
    return {
      get: (key) => {
        const value = this.repo.getMeta(SESSION_PREFIX + key)
        if (value === null || !cipher) return value
        try {
          return cipher.decrypt(value)
        } catch {
          return null
        }
      },
      set: (key, value) => this.repo.setMeta(SESSION_PREFIX + key, cipher ? cipher.encrypt(value) : value),
      remove: (key) => this.repo.deleteMeta(SESSION_PREFIX + key)
    }
  }

  private readAccount(): Account | null {
    try {
      const value = JSON.parse(this.repo.getMeta(ACCOUNT) ?? 'null') as Account | null
      return value && typeof value.id === 'string' && typeof value.email === 'string' ? value : null
    } catch {
      return null
    }
  }

  private readEnded(): Ended | null {
    try {
      const value = JSON.parse(this.repo.getMeta(ENDED) ?? 'null') as Ended | null
      return value && typeof value.email === 'string' && (value.reason === 'expired' || value.reason === 'deleted') ? value : null
    } catch {
      return null
    }
  }

  private setEnded(ended: Ended | null): void {
    if (!ended && !this.ended) return
    this.ended = ended
    if (ended) this.repo.setMeta(ENDED, JSON.stringify(ended))
    else this.repo.deleteMeta(ENDED)
  }

  private emit(): void {
    const state = this.state()
    this.shownPending = state.pending
    this.options.onState(state)
  }
}

/** Run an account action. Failures come back in words, never as raw server text; a cancelled sign-in, with none. */
async function attempt(fn: () => Promise<void>, fallback?: string): Promise<SyncResult> {
  try {
    await fn()
    return { ok: true }
  } catch (error) {
    if (error instanceof SignInCancelled) return { ok: false, error: '' }
    return { ok: false, error: errorMessage(error, fallback) }
  }
}
