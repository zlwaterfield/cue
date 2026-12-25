import { AppState, type AppStateStatus } from 'react-native'
import * as AppleAuthentication from 'expo-apple-authentication'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import type { ItemStore } from '@shared/itemStore'
import type { Repository } from '@shared/repository'
import { SyncError } from '@shared/sync/engine'
import { SignInCancelled, SyncService } from '@shared/sync/service'
import { SIGN_IN_FAILED } from '@shared/sync/status'
import { SupabaseSync, type SessionStore, type SyncConfig } from '@shared/sync/supabase'
import { SYNC_OFF, type Item, type SyncResult, type SyncState } from '@shared/types'
import { backgroundTask } from '../../modules/cue-native'
import { Store } from '@shared/store'

/**
 * Sync on iPhone, as on the Mac: off by default, and Cue works the same either way. Until
 * someone turns it on, the Supabase client isn't created and nothing touches the network.
 * Turning it on uploads the notes already on this phone to the account; turning it off
 * stops syncing, and every note stays here.
 *
 * Signing in and out, the protocol and the merge rules are the Mac's own (`SyncService`).
 * What's here is what differs: the Keychain, Apple's sheet, and the lifecycle. iOS suspends
 * apps soon after they leave the screen, so edits are pushed the moment a line is done or
 * the app goes to the background, and everything is pulled again the moment it comes back.
 */

/** The Mac's `SyncState`, plus the first download onto this phone. */
export interface SyncStatus extends SyncState {
  /** The first download of this account to this phone hasn't finished yet. */
  downloading: boolean
  /** During that download: today ± 7 days have already arrived. */
  recent: boolean
}

/** Faster than the Mac's 600 ms / 3 s: a phone is put down mid-thought. */
const TIMING = { debounce: 450, maxWait: 2000 }
/** iOS gives an app about this long after it leaves the screen. */
const SUSPEND_WAIT = 20_000

/** The Supabase session lives in the Keychain, readable only on this device. */
function keychainSessionStore(): SessionStore {
  const options = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }
  const removed = new Set<string>()
  const name = (key: string): string => `cue.${key.replace(/[^\w.-]/g, '_')}`
  return {
    get: (key) => (removed.has(key) ? null : SecureStore.getItem(name(key), options)),
    set: (key, value) => {
      removed.delete(key)
      SecureStore.setItem(name(key), value, options)
    },
    remove: (key) => {
      removed.add(key)
      void SecureStore.deleteItemAsync(name(key), options)
    }
  }
}

export class MobileSync {
  readonly state = new Store<SyncStatus>({ ...SYNC_OFF, downloading: false, recent: false })
  private readonly service: SyncService
  private appState = (AppState.currentState ?? 'active') as AppStateStatus
  /** Signed in, and waiting for the first screen before talking to the server. */
  private launching = false

  constructor(
    private readonly repo: Repository,
    private readonly store: ItemStore,
    config: SyncConfig | null
  ) {
    this.service = new SyncService(repo, {
      config,
      here: 'on this iPhone',
      sessions: keychainSessionStore(),
      timing: TIMING,
      connect: async (config, sessions) => new SupabaseSync(config, sessions),
      onState: () => this.emit(),
      onRemoteChanges: (items) => store.applyExternal(items)
    })
  }

  /** Resume syncing if this phone was signed in. */
  start(): void {
    AppState.addEventListener('change', (next) => this.onAppState(next))
    this.service.setForeground(this.appState === 'active')
    this.launching = this.service.state().available && !!this.service.signedInAs()
    this.emit()
    if (!this.launching) {
      // Signed out, or a fresh install: the Keychain can outlive the app, so this forgets
      // any session left there without loading the client.
      void this.service.start()
      return
    }
    // The notes are already on the phone; start talking to the server once the first
    // screen is up.
    requestAnimationFrame(() =>
      setTimeout(() => {
        if (!this.launching) return
        void this.service.start().finally(() => {
          this.launching = false
          this.emit()
        })
      }, 0)
    )
  }

  /* ------------------------------------------------------------ Triggers */

  /** Store edits. Anything but typing (a new line, a move, a toggle) syncs without the typing pause. */
  save(items: Item[]): Item[] {
    return this.service.save(items)
  }

  /** A line is finished (the keyboard went away, or focus moved on): send it now. */
  flushSoon(): void {
    void this.push()
  }

  /** Bring this phone up to date with the server, waiting at most `ms` (`SyncService.catchUp`). */
  catchUp(ms: number): Promise<void> {
    return this.service.catchUp(ms)
  }

  /** Offline, this fails with "Offline. Changes will sync when you’re back online." */
  syncNow(): Promise<SyncResult> {
    return this.service.syncNow()
  }

  private onAppState(next: AppStateStatus): void {
    const previous = this.appState
    this.appState = next
    if (next === 'active') {
      this.service.setForeground(true)
      // Hints sent while suspended were missed, and the socket is reconnecting: pull now.
      if (previous !== 'active') this.service.resume({ missed: true })
      return
    }
    if (previous === 'active') void this.pushBeforeSuspend()
    if (next === 'background') this.service.setForeground(false)
  }

  /** Store and upload the last edits while iOS still gives us time. */
  private async pushBeforeSuspend(): Promise<void> {
    const release = await backgroundTask()
    try {
      await this.push()
    } finally {
      release()
    }
  }

  private async push(): Promise<void> {
    await this.store.persistence.settle()
    if (this.repo.pendingCount() > 0) await this.service.flush(SUSPEND_WAIT)
  }

  /* ------------------------------------------------------------- Account */

  sendCode(email: string): Promise<SyncResult> {
    return this.service.sendCode(email)
  }

  verifyCode(email: string, code: string): Promise<SyncResult> {
    return this.service.verifyCode(email, code)
  }

  /** Sign in with Apple. Cancelled, it resolves with an empty error: there's nothing to explain. */
  signInWithApple(): Promise<SyncResult> {
    return this.service.signInWithAppleSheet(askApple)
  }

  /** Sign-in was closed: an answer still on its way mustn't turn sync on. */
  cancelSignIn(): void {
    this.service.cancelSignIn()
  }

  /** Stop syncing on this phone. Every note stays here and keeps working. */
  signOut(): Promise<void> {
    this.launching = false
    return this.service.signOut()
  }

  deleteAccount(): Promise<SyncResult> {
    return this.service.deleteAccount()
  }

  private emit(): void {
    const state = this.service.state()
    // Signed in, though the engine only starts once the first screen is up.
    const starting = this.launching && !state.email
    this.state.set({
      ...state,
      ...(starting && { email: this.service.signedInAs(), status: 'idle' as const, pending: this.repo.pendingCount() }),
      ...this.service.download()
    })
  }
}

/**
 * Apple's system sheet, for the identity token the sync server checks. Apple gets only a
 * hash of the nonce, so a token can't be replayed.
 */
async function askApple(): Promise<{ token: string; nonce: string }> {
  const nonce = Crypto.randomUUID()
  try {
    const { identityToken } = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce)
    })
    if (identityToken) return { token: identityToken, nonce }
  } catch (error) {
    const code = (error as { code?: string }).code
    if (code === 'ERR_REQUEST_CANCELED') throw new SignInCancelled()
    console.warn('Sign in with Apple failed', error)
    // Most often there's no Apple Account on the phone, and its prompt was closed.
    if (code === 'ERR_REQUEST_UNKNOWN') throw new SyncError('Sign in with Apple didn’t finish. Check that this iPhone is signed in to an Apple Account, or use your email.')
  }
  throw new SyncError(SIGN_IN_FAILED)
}
