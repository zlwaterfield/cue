import { noteList, type KnownNotes } from '@shared-react/notes'
import { FIRST_NOTE, LAST_NOTE, SCRATCH } from '@shared/notes'
import { Store } from '@shared/store'
import type { ISODate } from '@shared/types'
import { itemStore, repo, sync } from './app'

/**
 * Notes on the iPhone: scratch and the few starred notes, one page at a time, where a day
 * would be. What a note is, and where its page is kept, is `shared/notes`; this is the list
 * of them the phone shows.
 */

export interface NotesState extends KnownNotes {
  /** The note last open, which the Notes tab opens again. */
  last: ISODate
}

const EMPTY: NotesState = { known: [], last: SCRATCH }

export const notes = new Store<NotesState>(EMPTY)

export const { remember, notePages, useNotePages, newNotePage, noteTitle, useNoteTitle, useLinkedNoteTitle } = noteList(itemStore, notes)

/** Find the starred notes stored on this phone, and have them on hand like the days around today. */
export function refreshNotes(): void {
  const { known } = notes.get()
  const stored = repo.datesWithItems(FIRST_NOTE, LAST_NOTE)
  const fresh = stored.filter((date) => !known.includes(date))
  if (!fresh.length && itemStore.isLoaded(SCRATCH)) return
  void itemStore.ensureLoaded([SCRATCH])
  if (fresh.length) void remember(fresh)
}

// Another account's notes are never this one's.
itemStore.onReset(() => notes.set(EMPTY))

// A note starred on the Mac arrives with a sync; look again once one finishes.
let syncing = false
sync.state.subscribe(() => {
  const now = sync.state.get().status === 'syncing'
  if (syncing && !now) refreshNotes()
  syncing = now
})
