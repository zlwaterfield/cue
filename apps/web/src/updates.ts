import { UPDATES_OFF, type UpdateBridge, type UpdateState } from '@shared/types'

/**
 * A page can stay open for weeks, so this notices when the site has a newer version than the
 * one it's running, and Cue offers to reload. `version.json` is written by each build
 * (vite.config.mts), and holds the version that build shows in Settings.
 */

/** Look when the page is come back to, at most this often, and otherwise once an hour. */
const LOOK_EVERY = 10 * 60_000
const HOUR = 60 * 60_000

export function createUpdates(): UpdateBridge {
  const listeners = new Set<(state: UpdateState) => void>()
  let state: UpdateState = { ...UPDATES_OFF, available: import.meta.env.PROD }
  let lookedAt = Date.now()

  const set = (next: Partial<UpdateState>): UpdateState => {
    state = { ...state, message: null, ...next }
    for (const listener of listeners) listener(state)
    return state
  }

  const look = async (): Promise<void> => {
    if (!state.available || state.status === 'ready') return
    lookedAt = Date.now()
    const response = await fetch('/version.json', { cache: 'no-store' })
    if (!response.ok) throw new Error(`version.json: ${response.status}`)
    const { version } = (await response.json()) as { version: string }
    if (version !== __APP_VERSION__) set({ status: 'ready', version })
  }
  // Offline, or a deployment on its way: the next look will do.
  const lookQuietly = (): void => void look().catch(() => {})

  const back = (): void => {
    if (document.visibilityState === 'visible' && Date.now() - lookedAt > LOOK_EVERY) lookQuietly()
  }
  document.addEventListener('visibilitychange', back)
  window.addEventListener('focus', back)
  setInterval(lookQuietly, HOUR)

  return {
    getState: async () => state,
    onState: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    check: async () => {
      try {
        await look()
        return state
      } catch {
        return set({ status: 'error', message: 'Couldn’t check for updates. Check your connection.' })
      }
    },
    install: () => location.reload()
  }
}
