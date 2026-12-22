import { createBridge, type StorageState } from './bridge'

/**
 * Puts the browser's bridge where the renderer looks for the Mac's. This has to run before
 * any of the renderer does, so it's a module of its own, imported first.
 */

const NOTICES: Partial<Record<StorageState, string>> = {
  waiting: 'Cue is open in another tab. Close that one and Cue opens here.',
  failed: 'Cue couldn’t open its storage here. Private windows and older browsers may not allow it.'
}

const notice = document.createElement('p')
notice.setAttribute('role', 'status')
notice.style.cssText = 'position: fixed; inset: 0; display: grid; place-content: center; margin: 0; padding: 24px; text-align: center; color: var(--text-2)'

// The renderer draws nothing until storage answers, so until then this is all there is.
export const bridge = createBridge((state) => {
  const text = NOTICES[state]
  notice.textContent = text ?? ''
  if (text) document.body.append(notice)
  else notice.remove()
})
window.cue = bridge
