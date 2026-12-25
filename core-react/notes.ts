import { useCallback, useSyncExternalStore } from 'react'
import type { ItemStore } from '../core/itemStore'
import * as shared from '../core/notes'
import { SCRATCH } from '../core/notes'
import type { Store } from '../core/store'
import type { ISODate } from '../core/types'
import { useStore } from './hooks'

/**
 * The list of notes an app shows: scratch and the few starred notes, and their names. What a
 * note is, and where its page is kept, is `core/notes.ts`. Finding the stored ones is the
 * app's own, since each reaches its database differently; it hands them to `remember`.
 */

export interface KnownNotes {
  /** Every starred note's page: the stored ones, and ones starred or synced in since. */
  known: ISODate[]
}

export function noteList(itemStore: ItemStore, notes: Pick<Store<KnownNotes>, 'get' | 'set' | 'subscribe'>) {
  /** Have these pages' lines on hand, then list them. */
  async function remember(dates: ISODate[]): Promise<void> {
    await itemStore.ensureLoaded(dates)
    notes.set((state) => ({ known: [...new Set([...state.known, ...dates])] }))
  }

  let pages: ISODate[] = [SCRATCH]

  /** Scratch, then the starred notes, newest first. */
  function notePages(): ISODate[] {
    const next = shared.notePages(itemStore, notes.get().known)
    // The same array while nothing changed, for `useSyncExternalStore`.
    if (next.join() !== pages.join()) pages = next
    return pages
  }

  /** The notes there are to switch between, following every star and delete. */
  function useNotePages(): ISODate[] {
    const known = useStore(notes, (s) => s.known)
    const subscribe = useCallback(
      (listener: () => void) => {
        const offs = known.map((date) => itemStore.subscribeDate(date, listener))
        return () => offs.forEach((off) => off())
      },
      [known]
    )
    return useSyncExternalStore(subscribe, notePages)
  }

  /** A page for a new starred note. */
  async function newNotePage(): Promise<ISODate> {
    const date = shared.newNotePage(notes.get().known)
    await remember([date])
    return date
  }

  function noteTitle(date: ISODate): string {
    return shared.noteTitle(itemStore, date)
  }

  /** A note's name, following edits to its first line. */
  function useNoteTitle(date: ISODate): string {
    return useSyncExternalStore(useNoteSubscription(date), () => noteTitle(date))
  }

  /** A linked note's name, or null once it has gone. */
  function useLinkedNoteTitle(date: ISODate): string | null {
    return useSyncExternalStore(useNoteSubscription(date), () => shared.linkedNoteTitle(itemStore, date))
  }

  /** Hears a note's page and its first line, which is its name. */
  function useNoteSubscription(date: ISODate): (listener: () => void) => () => void {
    return useCallback(
      (listener: () => void) => {
        let offItem = (): void => {}
        const watch = (): void => {
          offItem()
          const first = itemStore.outline(date)[0]
          offItem = first ? itemStore.subscribeItem(first.id, listener) : () => {}
        }
        watch()
        const offDate = itemStore.subscribeDate(date, () => {
          watch()
          listener()
        })
        return () => {
          offDate()
          offItem()
        }
      },
      [date]
    )
  }

  return { remember, notePages, useNotePages, newNotePage, noteTitle, useNoteTitle, useLinkedNoteTitle }
}
