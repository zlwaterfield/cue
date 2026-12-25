import { useEffect, useState, useSyncExternalStore } from 'react'
import { useStore } from '@shared-react/hooks'
import { MONTHS, parts } from '@shared/dates'
import { indicator, INDICATOR_DELAY, statusLine } from '@shared/sync/status'
import { isDesktop } from '../data/backend'
import { controller } from '../editor/controller'
import { keysOf, withKeys } from '../editor/keys'
import { itemStore } from '../store/items'
import { syncState } from '../store/sync'
import { dismissToast, ui } from '../store/ui'
import { Chevron } from './Calendar'

/** Quiet top bar: day navigation on the left, view switch and search on the right. */
export function Header() {
  const view = useStore(ui, (s) => s.view)
  const today = useStore(ui, (s) => s.today)

  // A day's own heading names it; the bar gives the month, like the calendar.
  let title: React.ReactNode
  if (view.mode === 'week') title = 'This week'
  else if (view.mode === 'notes') title = 'Notes'
  else {
    const { year, month } = parts(view.date)
    title = (
      <>
        {MONTHS[month - 1]} <span className="view-title-year">{year}</span>
      </>
    )
  }

  const keep = (e: React.MouseEvent): void => e.preventDefault()
  const isToday = view.mode === 'day' && view.date === today
  const [back, forward] = view.mode === 'notes' ? ['Previous note', 'Next note'] : ['Previous day', 'Next day']

  return (
    <header className={`titlebar${isDesktop ? '' : ' is-web'}`}>
      <div className="titlebar-left">
        <button className="icon-btn" onMouseDown={keep} onClick={() => controller.execute('go.prevDay')} title={withKeys(back, 'go.prevDay')} aria-label={back}>
          <Chevron dir="left" />
        </button>
        <button className="icon-btn" onMouseDown={keep} onClick={() => controller.execute('go.nextDay')} title={withKeys(forward, 'go.nextDay')} aria-label={forward}>
          <Chevron dir="right" />
        </button>
        <button className="view-title" onMouseDown={keep} onClick={() => controller.execute('go.date')} title={withKeys('Go to date', 'go.date')}>
          {title}
        </button>
      </div>
      <div className="titlebar-right">
        <div className="segmented is-small" role="tablist">
          <button role="tab" aria-selected={isToday} className={isToday ? 'is-active' : ''} onMouseDown={keep} onClick={() => controller.execute('go.today')} title={withKeys('Today', 'go.today')}>
            Today
          </button>
          <button role="tab" aria-selected={view.mode === 'week'} className={view.mode === 'week' ? 'is-active' : ''} onMouseDown={keep} onClick={() => controller.execute('go.week')} title={withKeys('This week', 'go.week')}>
            Week
          </button>
          {/* Scratch and the starred notes: the third place, beside Today and Week. */}
          <button role="tab" aria-selected={view.mode === 'notes'} className={view.mode === 'notes' ? 'is-active' : ''} onMouseDown={keep} onClick={() => controller.execute('go.notes')} title={withKeys('Notes', 'go.notes')}>
            Notes
          </button>
        </div>
        <SyncIndicator />
        <button className="icon-btn" onMouseDown={keep} onClick={() => controller.execute('search.open')} title={withKeys('Search', 'search.open')} aria-label="Search">
          <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
            <circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <path d="M10.4 10.4L14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
        <button className="kbd-btn" onMouseDown={keep} onClick={() => controller.execute('palette.open')} title="Command palette">
          {keysOf('palette.open')}
        </button>
      </div>
    </header>
  )
}

/** True once `active` has held for `ms`; false again the moment it stops. */
function useHeld(active: boolean, ms: number): boolean {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (!active) return
    const timer = setTimeout(() => setHeld(true), ms)
    return () => {
      clearTimeout(timer)
      setHeld(false)
    }
  }, [active, ms])
  return active && held
}

/**
 * Sync stays out of sight while it works, and for anyone who never turned it on. This
 * shows only when it can't: offline, paused, or signed out by the server. A long sync (the
 * first one) fades in "Syncing…"; a quick one (every push while typing) never takes space
 * in the title bar. The words are the iPhone header's (`shared/sync/status`).
 */
function SyncIndicator() {
  const sync = useStore(syncState, (s) => s)
  const shown = indicator(sync)
  const held = useHeld(!!shown?.delayed, INDICATOR_DELAY)
  if (!shown || (shown.delayed && !held)) return null
  return (
    <button
      className={`sync-status${shown.delayed ? ' is-delayed' : ' is-attention'}`}
      onMouseDown={(e) => e.preventDefault()}
      // Straight to Sync: that pane is where the reason and the way out are.
      onClick={() => controller.openOverlay({ kind: 'settings', category: 'Sync' })}
      title={statusLine(sync, Date.now())}
      // Narrow windows show only the dot.
      aria-label={shown.label}
    >
      {shown.label}
    </button>
  )
}

/**
 * On the web without an account, the notes are only in a browser that may delete them. That's
 * said for as long as it's so, with the way out. An account whose session ended has its own
 * notice in the title bar, and builds without a sync server have no account to offer.
 */
export function NoAccountNotice() {
  const isShown = useStore(syncState, (s) => !isDesktop && s.available && !s.email && !s.needsSignIn)
  if (!isShown) return null
  return (
    <div className="no-account" role="note">
      <strong>Your notes might not be saved.</strong> They’re only in this browser, which can delete them.{' '}
      <button onMouseDown={(e) => e.preventDefault()} onClick={() => controller.openOverlay({ kind: 'settings', category: 'Sync' })}>
        Sign In to Keep Them…
      </button>
    </div>
  )
}

export function ToastView() {
  const toast = useStore(ui, (s) => s.toast)
  if (!toast) return null
  return (
    <div className="toast" role="status" key={toast.id}>
      <span>{toast.message}</span>
      {toast.undo && (
        <button
          className="toast-action"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => controller.undoToast()}
        >
          Undo <kbd>{keysOf('edit.undo')}</kbd>
        </button>
      )}
      {toast.action && (
        <button
          className="toast-action"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            dismissToast()
            toast.action!.run()
          }}
        >
          {toast.action.label}
        </button>
      )}
    </div>
  )
}

/** Appears only if saving is failing — normally Cue never shows save state. */
export function SaveStatus() {
  const status = useSyncExternalStore(
    (l) => itemStore.persistence.subscribe(l),
    () => itemStore.persistence.status
  )
  if (status.state !== 'error') return null
  return (
    <div className="save-error" role="alert" title={status.message}>
      Couldn’t save — retrying…
    </div>
  )
}
