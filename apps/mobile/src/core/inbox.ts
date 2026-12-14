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
 * isn't added again.
 */

let receiving = false

export async function receiveShared(): Promise<void> {
  if (receiving) return
  const { today } = ui.get()
  // During the first download onto this phone, today waits for its notes (and so do shares).
  if (arriving(sync.state.get(), today, today)) return
  const entries = sharedInbox()
  if (!entries.length) return
  receiving = true
  try {
    await itemStore.ensureLoaded([today])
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
