import { expect, it, vi } from 'vitest'
import { noteList, type KnownNotes } from '@shared-react/notes'
import { ItemStore } from '@shared/itemStore'
import { SCRATCH } from '@shared/notes'
import { Store } from '@shared/store'
import { newItem } from './helpers'

it('a store tells its listeners only when something changed', () => {
  const store = new Store({ a: 1, b: 'x' })
  const listener = vi.fn()
  const off = store.subscribe(listener)
  const before = store.get()
  store.set({ a: 1 })
  expect(listener).not.toHaveBeenCalled()
  expect(store.get()).toBe(before)
  store.set((state) => ({ a: state.a + 1 }))
  expect(listener).toHaveBeenCalledTimes(1)
  expect(store.get()).toEqual({ a: 2, b: 'x' })
  off()
  store.set({ b: 'y' })
  expect(listener).toHaveBeenCalledTimes(1)
})

it('the list of notes follows pages as they turn up, and stays the same array until then', async () => {
  const note = newItem({ date: '1000-01-05', text: 'Groceries' })
  const items = new ItemStore({ loadDates: async (dates) => [note].filter((i) => dates.includes(i.date)), saveItems: async () => [], saveItemsSync: () => {} })
  const notes = new Store<KnownNotes>({ known: [] })
  const list = noteList(items, notes)
  expect(list.notePages()).toEqual([SCRATCH])
  await list.remember([note.date])
  await list.remember([note.date])
  expect(notes.get().known).toEqual([note.date])
  expect(list.notePages()).toEqual([SCRATCH, note.date])
  expect(list.notePages()).toBe(list.notePages())
  expect(list.noteTitle(note.date)).toBe('Groceries')

  // A new one has a page of its own at once, and is listed once something is on it.
  const fresh = await list.newNotePage()
  expect(notes.get().known).toEqual([note.date, fresh])
  expect(list.notePages()).toEqual([SCRATCH, note.date])
})
