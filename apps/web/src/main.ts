import './install'
import '@renderer/main'
import { itemStore } from '@renderer/store/items'

// The renderer saves the last edits on `beforeunload`, which phones don't reliably send.
window.addEventListener('pagehide', () => itemStore.persistence.flushSync())
