import { createBridge, type StorageState } from './bridge'

/**
 * Puts the browser's bridge where the renderer looks for the Mac's. This has to run before
 * any of the renderer does, so it's a module of its own, imported first.
 */

const NOTICES: Partial<Record<StorageState, string>> = {
  waiting: 'Cue is open in another tab. Close that one and Cue opens here.',
  outdated: 'There’s a newer version of Cue than the one this page opened.',
  failed: 'Cue couldn’t open its storage here. Private windows and older browsers may not allow it.'
}

const notice = document.createElement('div')
notice.setAttribute('role', 'status')
notice.style.cssText = 'position: fixed; inset: 0; display: grid; place-content: center; justify-items: center; gap: 14px; padding: 24px; text-align: center; color: var(--text-2)'

const reload = document.createElement('button')
reload.className = 'button'
reload.textContent = 'Reload'
reload.onclick = () => location.reload()

// The renderer draws nothing until storage answers, so until then this is all there is.
export const bridge = createBridge((state) => {
  const text = NOTICES[state]
  notice.replaceChildren(text ?? '', ...(state === 'outdated' ? [reload] : []))
  if (text) document.body.append(notice)
  else notice.remove()
})
window.cue = bridge
