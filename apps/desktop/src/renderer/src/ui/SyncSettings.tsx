import { useEffect, useRef, useState } from 'react'
import { useStore } from '@shared-react/hooks'
import { statusLine } from '@shared/sync/status'
import { PRIVACY_URL, TERMS_URL } from '@shared/terms'
import { isEmailAddress, NOT_AN_EMAIL } from '@shared/text'
import type { SyncResult, SyncState } from '@shared/types'
import { backend, here, isDesktop } from '../data/backend'
import { syncState } from '../store/sync'

/**
 * The Sync pane in Settings. Sync is off until you sign in, with Apple or with your email
 * and a six-digit code. The web app asks for an account before it opens (`apps/web`), so
 * there signing in here is for a session that ended, or for someone who chose to go without.
 * Builds without a sync server have no Sync category at all. The words are the iPhone's
 * (`shared/sync/status`), except that the web says "sign in", as its first page does.
 */
export function SyncSettings() {
  const state = useStore(syncState, (s) => s)
  if (!state.available) return null
  return state.email ? <SignedIn state={state} /> : <SignIn state={state} />
}

/** The time, updated every `ms`, so "Synced 2 min ago" stays true while Settings is open. */
function useNow(ms: number): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(timer)
  }, [ms])
  return now
}

function SignedIn({ state }: { state: SyncState }) {
  const now = useNow(15_000)
  const [busy, setBusy] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // A failed sync leaves the status Offline or paused, and the status line says why, so
  // Sync Now has nothing to add.
  const syncNow = async (): Promise<void> => {
    setBusy(true)
    await backend.sync.syncNow()
    setBusy(false)
  }
  const signOut = async (): Promise<void> => {
    setLeaving(true)
    await backend.sync.signOut()
    setLeaving(false)
  }
  const deleteAccount = async (): Promise<void> => {
    const result = await backend.sync.deleteAccount()
    setError(result && !result.ok ? result.error : null)
  }
  return (
    <>
      <div className="setting is-stacked">
        <div className="setting-split">
          <div>
            <div className="setting-label">
              On as <strong>{state.email}</strong>
            </div>
            <div className="setting-help">{statusLine(state, now)}</div>
            {error && <div className="setting-error">{error}</div>}
          </div>
          <button className="button" onClick={() => void syncNow()} disabled={busy || state.status === 'syncing'}>
            Sync Now
          </button>
        </div>
      </div>
      <div className="setting">
        <div>
          <div className="setting-label">{isDesktop ? 'Turn off sync' : 'Sign out'}</div>
          <div className="setting-help">
            {isDesktop
              ? `Every note stays ${here}. Turn sync back on any time.`
              : 'Takes your notes off this browser. They stay in your account and on your other devices.'}
          </div>
        </div>
        <button className="button is-quiet" onClick={() => void signOut()} disabled={leaving}>
          {isDesktop ? 'Turn Off Sync' : leaving ? 'Signing Out…' : 'Sign Out'}
        </button>
      </div>
      <div className="setting">
        <div>
          <div className="setting-label">Delete account</div>
          <div className="setting-help">
            Deletes your account and its notes from the sync server
            {isDesktop ? `. Notes ${here} stay here.` : ' and from this browser. Your other devices keep theirs.'}
          </div>
        </div>
        <button className="button is-quiet" onClick={() => void deleteAccount()}>
          Delete Account…
        </button>
      </div>
    </>
  )
}

const OFF: Step = { kind: 'off' }

export type Step = { kind: 'off' } | { kind: 'email' } | { kind: 'code'; email: string } | { kind: 'apple'; back: Step }

/** Signing in, step by step, from `first`. Settings and the web app's first page each lay it out. */
export function useSignIn(first: Step, knownEmail = '') {
  const [step, setStep] = useState(first)
  const [email, setEmail] = useState(knownEmail)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState<'send' | 'verify' | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Only the latest request may move the steps; one that was left behind answers late.
  const request = useRef(0)
  // The same for Sign in with Apple.
  const attempt = useRef(0)

  const go = (next: Step): void => {
    setStep(next)
    setError(null)
  }

  const run = async (kind: 'send' | 'verify', action: () => Promise<SyncResult>, onSuccess?: () => void): Promise<void> => {
    if (busy) return
    const current = ++request.current
    setBusy(kind)
    setError(null)
    const result = await action()
    if (request.current !== current) return
    setBusy(null)
    if (result.ok) onSuccess?.()
    else if (result.error) setError(result.error)
    // Cancelled, and the code is used up: start over.
    else go(first)
  }

  /** Go to another step without waiting: a code still being checked mustn't sign in after that. */
  const leave = (next: Step): void => {
    request.current += 1
    if (busy === 'verify') backend.sync.cancelSignIn()
    setBusy(null)
    go(next)
  }

  const sendCode = (address: string): void => {
    void run(
      'send',
      () => backend.sync.sendCode(address),
      () => {
        setCode('')
        go({ kind: 'code', email: address })
      }
    )
  }

  /** Apple's page opens in the browser; Cue waits here until it comes back. */
  const signInWithApple = (): void => {
    if (busy || step.kind === 'apple') return
    const current = ++attempt.current
    go({ kind: 'apple', back: step })
    void backend.sync.signInWithApple().then((result) => {
      // Signed in, the account shows in place of this row.
      if (result.ok || attempt.current !== current) return
      setStep(step)
      setError(result.error || null)
    })
  }

  const cancelApple = (): void => {
    if (step.kind !== 'apple') return
    attempt.current += 1
    backend.sync.cancelSignIn()
    go(step.back)
  }

  const submitEmail = (e: React.FormEvent): void => {
    e.preventDefault()
    const address = email.trim()
    if (!address) return
    if (isEmailAddress(address)) sendCode(address)
    else setError(NOT_AN_EMAIL)
  }

  const verify = (e: React.FormEvent): void => {
    e.preventDefault()
    if (step.kind !== 'code' || !code.trim()) return
    void run('verify', () => backend.sync.verifyCode(step.email, code))
  }

  return { step, go, leave, email, setEmail, code, setCode, busy, error, setError, sendCode, submitEmail, verify, signInWithApple, cancelApple }
}

/**
 * Off, then Sign in with Apple or your email, then (for email) the code. If the server
 * ended the session, Off says so and offers to sign in again the same way (or, for a
 * deleted account, to turn sync on afresh).
 */
function SignIn({ state }: { state: SyncState }) {
  const { step, go, leave, email, setEmail, code, setCode, busy, error, sendCode, submitEmail, verify, signInWithApple, cancelApple } = useSignIn(OFF)
  const previous = state.previousEmail
  // The label says where the sign-in has got to; the rail already says "Sync".
  let label: string
  let help: React.ReactNode
  if (step.kind === 'code') {
    label = 'Check your email'
    help = `Enter the code we sent to ${step.email}.`
  } else if (step.kind === 'apple') {
    label = isDesktop ? 'Continue in your browser' : 'Continuing with Apple'
    help = isDesktop ? 'Finish signing in with Apple in your browser.' : 'Taking you to Apple to sign in.'
  } else if (step.kind === 'email') {
    label = isDesktop ? 'Turn on sync' : 'Sign in'
    help = 'Continue with Apple, or enter your email and we’ll send a six-digit code.'
  } else if (state.needsSignIn) {
    label = 'Sync has stopped'
    help = <span className="setting-notice">{state.message}</span>
  } else {
    label = isDesktop ? 'Sync is off' : 'You’re not signed in'
    help = isDesktop
      ? `Your notes are stored only ${here}. Turn on sync to keep them on your other devices too.`
      : 'Your notes might not be saved. They’re only in this browser, which can delete them: Safari and iPhone browsers after a week without opening Cue, and any browser if space runs low or you clear its data. Sign in to keep them, and to have them on your other devices.'
  }

  return (
    <div className="setting is-stacked">
      <div className="setting-split">
        <div>
          <div className="setting-label">{label}</div>
          <div className="setting-help">{help}</div>
          {error && <div className="setting-error">{error}</div>}
        </div>
        {step.kind === 'off' && (
          <div className="setting-actions">
            {state.needsSignIn && (
              <button className="button is-quiet" onClick={() => void backend.sync.signOut()}>
                {isDesktop ? 'Not Now' : 'Sign Out'}
              </button>
            )}
            {previous ? (
              <button
                className="button"
                onClick={() => (state.previousMethod === 'apple' ? signInWithApple() : sendCode(previous))}
                disabled={!!busy}
              >
                {busy ? 'Sending…' : 'Sign In Again…'}
              </button>
            ) : (
              <button className="button" onClick={() => go({ kind: 'email' })}>
                {isDesktop ? 'Turn On Sync…' : 'Sign In…'}
              </button>
            )}
          </div>
        )}
        {step.kind === 'apple' && (
          <div className="setting-actions">
            <button className="button" onClick={cancelApple}>
              Cancel
            </button>
          </div>
        )}
      </div>
      {/* "Sign In Again…" skips the email step, so it needs the notice too. */}
      {step.kind === 'off' && previous && <Agreement />}
      {step.kind === 'email' && (
        <>
          <div className="button-row">
            <AppleButton onClick={signInWithApple} disabled={!!busy} />
          </div>
          <form className="inline-form" onSubmit={submitEmail} noValidate>
            <input
              className="field"
              type="email"
              placeholder="you@example.com"
              autoComplete="email"
              autoFocus
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-label="Email"
            />
            <button className="button" type="submit" disabled={!!busy || !email.trim()}>
              {busy ? 'Sending…' : 'Send Code'}
            </button>
            <button className="button is-quiet" type="button" onClick={() => leave({ kind: 'off' })}>
              Cancel
            </button>
          </form>
          <Agreement />
        </>
      )}
      {step.kind === 'code' && (
        <>
          <form className="inline-form" onSubmit={verify} noValidate>
            <input
              className="field is-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              autoFocus
              maxLength={12}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              aria-label="Sign-in code"
            />
            <button className="button" type="submit" disabled={!!busy || !code.trim()}>
              {busy === 'verify' ? 'Checking…' : isDesktop ? 'Turn On Sync' : 'Sign In'}
            </button>
          </form>
          <div className="button-row">
            <button className="button is-quiet" onClick={() => sendCode(step.email)} disabled={!!busy}>
              {busy === 'send' ? 'Sending…' : 'Send a New Code'}
            </button>
            <button className="button is-quiet" onClick={() => leave({ kind: 'email' })}>
              Use a Different Email
            </button>
          </div>
        </>
      )}
    </div>
  )
}

/** Wherever a sign-in starts. Signing in records it (`SupabaseSync.acceptTerms`); links open in the browser. */
export function Agreement() {
  return (
    <div className="setting-legal">
      By continuing, you agree to Cue’s{' '}
      <a href={TERMS_URL} target="_blank" rel="noreferrer">
        Terms
      </a>{' '}
      and{' '}
      <a href={PRIVACY_URL} target="_blank" rel="noreferrer">
        Privacy Policy
      </a>
      .
    </div>
  )
}

/** Apple's button: black on light, white on dark, with the Apple logo (Human Interface Guidelines). */
export function AppleButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button className="button is-apple" type="button" onClick={onClick} disabled={disabled}>
      <svg width="11" height="13" viewBox="0 0 814 1000" aria-hidden>
        <path
          fill="currentColor"
          d="M788.1 340.9c-5.8 4.5-108.2 62.2-108.2 190.5 0 148.4 130.3 200.9 134.2 202.2-.6 3.2-20.7 71.9-68.7 141.9-42.8 61.6-87.5 123.1-155.5 123.1s-85.5-39.5-164-39.5c-76.5 0-103.7 40.8-165.9 40.8s-105.6-57-155.5-127C46.7 790.7 0 663 0 541.8c0-194.4 126.4-297.5 250.8-297.5 66.1 0 121.2 43.4 162.7 43.4 39.5 0 101.1-46 176.3-46 28.5 0 130.9 2.6 198.3 99.2zm-234-181.5c31.1-36.9 53.1-88.1 53.1-139.3 0-7.1-.6-14.3-1.9-20.1-50.6 1.9-110.8 33.7-147.1 75.8-28.5 32.4-55.1 83.6-55.1 135.5 0 7.8 1.3 15.6 1.9 18.1 3.2.6 8.4 1.3 13.6 1.3 45.4 0 102.5-30.4 135.5-71.3z"
        />
      </svg>
      Continue with Apple
    </button>
  )
}
