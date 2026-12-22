import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { SIGN_IN_FAILED } from '@shared/sync/status'
import type { SyncResult, ThemePreference } from '@shared/types'
import { Lockup } from '@renderer/ui/Sheets'
import { Agreement, AppleButton, useSignIn } from '@renderer/ui/SyncSettings'
import '@renderer/styles/app.css'
import type { WebBridge } from './bridge'
import type { AccountState } from './protocol'
import './signIn.css'

/**
 * The page before the editor. A browser may clear a site's storage on its own, so on the web
 * Cue needs an account to keep notes in; a build without a sync server goes straight in.
 */

/** Resolves once someone is signed in: at once, on any visit but the first. */
export async function signIn(bridge: WebBridge): Promise<void> {
  const returned = backFromApple()
  const account = await bridge.account()
  if (account.signedIn || !account.sync.available) return
  // The exchange starts before the page is drawn, which only shows how it's going.
  const finishing = returned && (returned.code ? bridge.finishAppleSignIn(returned.code) : Promise.resolve(returned.failure))
  const root = createRoot(document.getElementById('root')!)
  await new Promise<void>((resolve) => {
    bridge.sync.onState((state) => state.email && resolve())
    flushSync(() => root.render(<SignInPage bridge={bridge} account={account} finishing={finishing} />))
  })
  root.unmount()
}

/** What Apple's page came back with, taken out of the address so a reload doesn't try it again. */
function backFromApple(): { code: string | null; failure: SyncResult } | null {
  const query = new URLSearchParams(location.search)
  const code = query.get('code')
  const failure = query.get('error_code') ?? query.get('error')
  if (!code && !failure) return null
  history.replaceState(null, '', location.pathname)
  // Closing Apple's page or choosing Cancel there comes back as access denied: nothing to explain.
  const cancelled = /denied|cancel/i.test(`${failure} ${query.get('error')}`)
  return { code: failure ? null : code, failure: { ok: false, error: cancelled ? '' : SIGN_IN_FAILED } }
}

function SignInPage({ bridge, account, finishing }: { bridge: WebBridge; account: AccountState; finishing: Promise<SyncResult> | null }) {
  const { sync, lines } = account
  const form = useSignIn({ kind: 'email' }, sync.previousEmail ?? '')
  const { step, busy, error } = form
  const [isFinishing, setFinishing] = useState(!!finishing)
  useEffect(() => {
    void finishing?.then((result) => {
      if (result.ok) return
      setFinishing(false)
      form.setError(result.error || null)
    })
  }, [])

  return (
    <main className="sign-in">
      <Lockup theme={(document.documentElement.dataset.theme ?? 'system') as ThemePreference} />
      <p className="about-tagline">Every day is a page.</p>

      {isFinishing || step.kind === 'apple' ? (
        <>
          <p className="sign-in-help" role="status">
            {isFinishing ? 'Signing you in…' : 'Taking you to Apple to sign in…'}
          </p>
          {!isFinishing && (
            <button className="button is-quiet" onClick={form.cancelApple}>
              Cancel
            </button>
          )}
        </>
      ) : step.kind === 'code' ? (
        <>
          <p className="sign-in-help">Enter the code we sent to {step.email}.</p>
          <form onSubmit={form.verify} noValidate>
            <input
              className="field is-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              autoFocus
              maxLength={12}
              value={form.code}
              onChange={(e) => form.setCode(e.target.value)}
              aria-label="Sign-in code"
            />
            <button className="button" type="submit" disabled={!!busy || !form.code.trim()}>
              {busy === 'verify' ? 'Checking…' : 'Sign In'}
            </button>
          </form>
          <Problem error={error} />
          <div className="button-row">
            <button className="button is-quiet" onClick={() => form.sendCode(step.email)} disabled={!!busy}>
              {busy === 'send' ? 'Sending…' : 'Send a New Code'}
            </button>
            <button className="button is-quiet" onClick={() => form.go({ kind: 'email' })}>
              Use a Different Email
            </button>
          </div>
        </>
      ) : (
        <>
          {sync.needsSignIn && <p className="sign-in-help setting-notice">{sync.message}</p>}
          <AppleButton onClick={form.signInWithApple} disabled={!!busy} />
          <div className="sign-in-or">or</div>
          <form onSubmit={form.submitEmail} noValidate>
            <input
              className="field"
              type="email"
              placeholder="you@example.com"
              autoComplete="email"
              autoFocus
              spellCheck={false}
              value={form.email}
              onChange={(e) => form.setEmail(e.target.value)}
              aria-label="Email"
            />
            <button className="button" type="submit" disabled={!!busy || !form.email.trim()}>
              {busy ? 'Sending…' : 'Continue with Email'}
            </button>
          </form>
          <Problem error={error} />
          <p className="sign-in-help">
            We’ll email you a six-digit code, and make an account if you’re new. On a Mac or iPhone already? Use the account shown there under Settings ▸ Sync.
          </p>
          {/* A session that ended only needs signing in to again; the rest have nowhere else to go. */}
          {lines > 0 && !sync.previousEmail && <LinesHere bridge={bridge} lines={lines} />}
          <Agreement />
        </>
      )}
      <a className="sign-in-about" href="https://www.usecue.today/">
        What is Cue?
      </a>
    </main>
  )
}

function Problem({ error }: { error: string | null }) {
  return error ? (
    <p className="setting-error" role="alert">
      {error}
    </p>
  ) : null
}

/** Notes from before an account was needed, or whose account is gone. */
function LinesHere({ bridge, lines }: { bridge: WebBridge; lines: number }) {
  return (
    <p className="sign-in-help">
      {lines === 1 ? 'There’s 1 line' : `There are ${lines} lines`} in this browser. Sign in to add {lines === 1 ? 'it' : 'them'} to your account, or{' '}
      <button className="sign-in-link" onClick={() => void bridge.exportMarkdown()}>
        download a copy
      </button>
      .
    </p>
  )
}
