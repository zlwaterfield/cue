import { bridge } from './install'
import { boot } from '@renderer/boot'
import { itemStore } from '@renderer/store/items'
import { signIn } from './signIn'

/** Save what's on the page, then send it: messages to the worker are handled in order. */
function leaving(): void {
  void itemStore.persistence.flush()
  bridge.pushNow()
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') leaving()
})

// The renderer saves the last edits on `beforeunload`, which phones don't reliably send.
window.addEventListener('pagehide', () => itemStore.persistence.flushSync())

await signIn(bridge)
await boot()
