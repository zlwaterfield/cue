import { noteList, type KnownNotes } from '@shared-react/notes'
import { FIRST_NOTE, LAST_NOTE, notePagesOf, SCRATCH } from '@shared/notes'
import { Store } from '@shared/store'
import type { ISODate, Item } from '@shared/types'
import { backend } from '../data/backend'
import { itemStore } from '../store/items'
import type { View } from '../store/ui'

/**
 * Notes on the Mac: scratch and the few starred notes, one page at a time, beside Today and
 * Week. What a note is, and where its page is kept, is `core/notes.ts`; this is the list of
 * them the window shows.
 */

export { isNotePage, SCRATCH } from '@shared/notes'

export interface NotesState extends KnownNotes {
  /** Where ⌘E came from, to go back to. */
  back: View | null
  /** The note last open, which ⌘4 opens again. */
  last: ISODate
}

export const notes = new Store<NotesState>({ known: [], back: null, last: SCRATCH })

/** Load scratch and every starred note, so they're on hand like the week is. */
export async function loadNotes(): Promise<void> {
  const known = await backend.datesWithItems(FIRST_NOTE, LAST_NOTE)
  await itemStore.ensureLoaded([SCRATCH, ...known])
  notes.set({ known })
  backend.onItemsChanged((items) => void notice(items))
}

/** A note starred on another device arrives as lines on a page this window hasn't seen. */
async function notice(items: Item[]): Promise<void> {
  const fresh = notePagesOf(items).filter((date) => !notes.get().known.includes(date))
  if (fresh.length) await remember(fresh)
}

export const { remember, notePages, useNotePages, newNotePage, noteTitle, useNoteTitle, useLinkedNoteTitle } = noteList(itemStore, notes)
