import { linksBulletId } from '@shared/editor/share'
import { removeShared, sharedInbox } from '../../modules/cue-native'
import { editor } from '../editor/controller'
import { arriving } from '../editor/hooks'
import { itemStore, repo, sync } from './app'
import { ui } from './ui'

/**
 * Links and text shared to Cue from other apps. The share extension can't reach the notes
 * on the phone, so it leaves each share in the app group's inbox. With sync on, it also
 * sends the share straight to the sync server, and takes it back out of the inbox once
 * the server has it; the line then arrives here like any other device's.
 *
 * What's left in the inbox (sync off, or the server couldn't be reached) is added to
 * today when Cue comes to the screen, and taken out of the inbox once it's stored. A share
 * whose lines are already here (the server got it, but the extension never heard back)
 * isn't added again: with sync on, Cue first catches up with the server, briefly, so it
 * knows, and doesn't bring back a line deleted or changed on the Mac meanwhile.
 */

/** How long a share waits for the server before it's added anyway (offline, it's what's here). */
const CATCH_UP_WAIT = 3000
/** Catch up at most this often: a share that can't be added stays in the inbox for the next try. */
const CATCH_UP_EVERY = 30_000

let receiving = false
let caughtUpAt = 0

export async function receiveShared(): Promise<void> {
  if (receiving) return
  const { today } = ui.get()
  // During the first download onto this phone, today waits for its notes (and so do shares).
  if (arriving(sync.state.get(), today, today)) return
  const entries = sharedInbox()
  if (!entries.length) return
  receiving = true
  try {
    if (entries.some((entry) => entry.id) && Date.now() - caughtUpAt > CATCH_UP_EVERY) {
      caughtUpAt = Date.now()
      await sync.catchUp(CATCH_UP_WAIT)
    }
    // The day's Links bullet id may be on another day (moved there): load that day too, so
    // the editor sees it and doesn't pull it back (`addShared`).
    const bullet = repo.get(linksBulletId(today))
    await itemStore.ensureLoaded(bullet && !bullet.deleted && bullet.date !== today ? [today, bullet.date] : [today])
    // A share's first line has the share's id. Deleted since counts as here.
    editor.receiveShared(entries.filter((entry) => !entry.id || !repo.get(entry.id)))
    await itemStore.persistence.settle()
    removeShared(entries.map((entry) => entry.name))
  } catch (error) {
    console.warn('Couldn’t add what was shared', error)
  } finally {
    receiving = false
  }
}
