import { describe, expect, it } from 'vitest'
import { EditorSession, type EditorView } from '@shared/editor/session'
import * as ops from '@shared/editor/ops'
import type { SelectionSnapshot } from '@shared/editor/undo'
import { ItemStore } from '@shared/itemStore'
import type { Item } from '@shared/types'
import { newItem } from './helpers'

const TODAY = '2026-10-17'
const TOMORROW = '2026-10-18'

/** An editor with no screen: it only remembers where its caret is and what its toast says. */
async function setup(...items: Item[]) {
  const store = new ItemStore({
    loadDates: async (dates) => items.filter((i) => dates.includes(i.date)),
    saveItems: async (saved) => saved.map(({ id }) => ({ id, version: '' })),
    saveItemsSync: () => {}
  })
  await store.ensureLoaded([TODAY])
  const screen = { caret: { kind: 'none' } as SelectionSnapshot, toast: null as { message: string; undo?: boolean } | null }
  const view: EditorView = {
    today: () => TODAY,
    snapshot: () => screen.caret,
    render: (write) => write(),
    land: (focus) => {
      if (focus) screen.caret = 'kind' in focus ? focus : { kind: 'text', id: focus.id, start: focus.start, end: focus.end ?? focus.start }
      return screen.caret
    },
    restore: (snapshot) => void (screen.caret = snapshot),
    showToast: (message, options) => void (screen.toast = { message, ...options }),
    dismissToast: () => void (screen.toast = null),
    offersUndo: () => !!screen.toast?.undo
  }
  const session = new EditorSession(store, view)
  const caretIn = (id: string, at: number): void => void (screen.caret = { kind: 'text', id, start: at, end: at })
  const type = (id: string, text: string): boolean => session.commit('Typing', (tx) => void tx.update(id, { text }), { coalesce: `text:${id}` })
  const texts = (date: string) => store.outline(date).map((row) => store.get(row.id)!.text)
  /** Another device's edit, once this one's own saves have landed. */
  const remote = async (item: Item) => {
    await store.persistence.settle()
    store.applyExternal([item])
  }
  return { store, screen, session, caretIn, type, texts, remote }
}

describe('EditorSession', () => {
  it('commits an edit as one step, and undo and redo put the caret back with it', async () => {
    const [a, b] = [newItem({ text: 'one' }), newItem({ text: 'two' })]
    const { session, screen, texts, caretIn } = await setup(a, b)
    caretIn(b.id, 1)
    const removed = session.commit('Delete', (tx) => {
      ops.remove(tx, [b.id])
      return { id: a.id, start: 3 }
    })
    expect(removed).toBe(true)
    expect(texts(TODAY)).toEqual(['one'])
    expect(screen.caret).toMatchObject({ id: a.id, start: 3 })
    session.undoAction()
    expect(texts(TODAY)).toEqual(['one', 'two'])
    expect(screen.caret).toMatchObject({ id: b.id, start: 1 })
    session.redoAction()
    expect(texts(TODAY)).toEqual(['one'])
    expect(screen.caret).toMatchObject({ id: a.id, start: 3 })
  })

  it('records nothing for an edit that changes nothing, though it may move the caret', async () => {
    const a = newItem()
    const { session, screen } = await setup(a)
    let writes = 0
    const onWrite = () => void writes++
    expect(session.commit('Indent', () => null, { onWrite })).toBe(false)
    expect(session.commit('New line', () => ({ id: a.id, start: 2 }), { onWrite })).toBe(false)
    expect(screen.caret).toMatchObject({ id: a.id, start: 2 })
    expect(session.undo.canUndo).toBe(false)
    expect(writes).toBe(0)
  })

  it('keeps the caret where it was when asked to', async () => {
    const a = newItem({ type: 'todo' })
    const { session, screen, caretIn } = await setup(a)
    caretIn(a.id, 2)
    session.commit(
      'Complete',
      (tx) => {
        ops.toggleDone(tx, [a.id])
        return { id: a.id, start: 0 }
      },
      { keepSelection: true }
    )
    expect(screen.caret).toMatchObject({ start: 2 })
  })

  it('the toast’s Undo undoes only what it announced', async () => {
    const [a, b] = [newItem({ text: 'one' }), newItem({ text: 'two' })]
    const { session, screen, texts, type } = await setup(a, b)
    const remove = () => {
      session.commit('Delete', (tx) => void ops.remove(tx, [b.id]))
      session.announce('Deleted')
    }
    remove()
    expect(screen.toast).toEqual({ message: 'Deleted', undo: true })
    session.undoToast()
    expect(texts(TODAY)).toEqual(['one', 'two'])
    expect(screen.toast).toBeNull()

    // A newer edit takes the offer away, and a late press on it undoes nothing.
    remove()
    type(a.id, 'one!')
    expect(screen.toast).toBeNull()
    session.undoToast()
    expect(texts(TODAY)).toEqual(['one!'])
  })

  it('says so when another device already changed what undo would take back', async () => {
    const a = newItem({ text: 'one' })
    const { store, session, screen, type, remote } = await setup(a)
    type(a.id, 'mine')
    await remote({ ...store.get(a.id)!, text: 'theirs', version: '1' })
    session.undoAction()
    expect(store.get(a.id)!.text).toBe('theirs')
    expect(screen.toast?.message).toBe('Already changed on another device')
  })

  it('formats Markdown typed at the start of a line, once the caret is past the marker', async () => {
    const cases: Array<[Item['type'], string, number, Partial<Item> | null]> = [
      ['text', '- milk', 2, { type: 'bullet', text: 'milk' }],
      ['text', '* ', 2, { type: 'bullet', text: '' }],
      ['text', '[] milk', 3, { type: 'todo', done: false, text: 'milk' }],
      ['text', '- [ ] milk', 6, { type: 'todo', done: false, text: 'milk' }],
      ['bullet', '[x] milk', 4, { type: 'todo', done: true, text: 'milk' }],
      // Typing further along, or a marker that means nothing here.
      ['text', '- milk', 6, null],
      ['bullet', '- milk', 2, null],
      ['todo', '[ ] milk', 4, null]
    ]
    for (const [type, text, caret, expected] of cases) {
      const a = newItem({ type, text })
      const { store, session, screen } = await setup(a)
      expect(session.autoformat(a.id, caret), text).toBe(expected ? text.slice(0, caret) : null)
      expect(store.get(a.id)).toMatchObject(expected ?? { type, text })
      if (!expected) continue
      expect(screen.caret).toMatchObject({ id: a.id, start: 0 })
      // Undo gives back what was typed.
      session.undoAction()
      expect(store.get(a.id)).toMatchObject({ type, text })
    }
  })

  it('leaves the caret to a text field that keeps its own', async () => {
    const a = newItem({ type: 'text', text: '- ' })
    const { session, screen, caretIn } = await setup(a)
    caretIn(a.id, 2)
    expect(session.autoformat(a.id, 2, { place: false })).toBe('- ')
    expect(screen.caret).toMatchObject({ start: 2 })
  })

  it('moves lines to another day, naming it, with Undo', async () => {
    const [a, b] = [newItem({ text: 'one' }), newItem({ text: 'two' })]
    const child = newItem({ text: 'child', parentId: a.id })
    const { store, session, screen, texts, caretIn } = await setup(a, b, child)
    caretIn(a.id, 0)
    expect(await session.moveToDate([a.id], TOMORROW, () => ({ id: b.id, start: 0 }))).toBe(true)
    expect(texts(TODAY)).toEqual(['two'])
    expect(texts(TOMORROW)).toEqual(['one', 'child'])
    expect(screen).toMatchObject({ caret: { id: b.id }, toast: { message: 'Moved to tomorrow', undo: true } })
    session.undoToast()
    expect(texts(TODAY)).toEqual(['one', 'child', 'two'])
    expect(screen.caret).toMatchObject({ id: a.id })

    expect(await session.moveToDate([a.id], TODAY, () => null)).toBe(false)
    expect(screen.toast?.message).toBe('Already on Today')
    expect(await session.moveToDate([], TOMORROW, () => null)).toBe(false)
    expect(store.get(a.id)!.date).toBe(TODAY)
  })

  it('drops lines another device deleted while the day loaded', async () => {
    const a = newItem()
    const { store, session, screen } = await setup(a)
    const moving = session.moveToDate([a.id], TOMORROW, () => null)
    store.applyExternal([{ ...a, deleted: true, version: '1' }])
    expect(await moving).toBe(false)
    expect(screen.toast).toBeNull()
  })

  it('pulls earlier to-dos to the end of today', async () => {
    const earlier = [newItem({ date: '2026-10-15', type: 'todo', text: 'a' }), newItem({ date: '2026-10-16', type: 'todo', text: 'b' })]
    const { store, session, screen, texts } = await setup(newItem({ text: 'here' }), ...earlier)
    await store.ensureLoaded(['2026-10-15', '2026-10-16'])
    expect(await session.pullToToday(earlier.map((i) => i.id))).toBe(true)
    expect(texts(TODAY)).toEqual(['here', 'a', 'b'])
    expect(screen.toast).toEqual({ message: 'Moved 2 to-dos to today', undo: true })
  })

  it('says what another device did to the line being edited, and can bring a deleted one back', async () => {
    const a = newItem({ text: 'one' })
    const { store, session, screen, texts, remote } = await setup(a)
    const caret: SelectionSnapshot = { kind: 'text', id: a.id, start: 2, end: 2 }
    session.goneElsewhere({ ...a, date: '2026-10-16' }, caret, { kind: 'none' })
    expect(screen.toast).toEqual({ message: 'Moved to yesterday on another device' })

    const deleted = { ...a, deleted: true, version: '1' }
    await remote(deleted)
    session.goneElsewhere(deleted, caret, { kind: 'none' })
    expect(texts(TODAY)).toEqual([])
    expect(screen.toast).toEqual({ message: 'Deleted on another device', undo: true })
    session.undoToast()
    expect(texts(TODAY)).toEqual(['one'])
    expect(screen.caret).toEqual(caret)
    expect(store.get(a.id)!.deleted).toBe(false)
  })

  it('forgets everything when the notes leave the device', async () => {
    const a = newItem({ text: 'one' })
    const { session, texts, type } = await setup(a)
    type(a.id, 'two')
    session.announce('Changed')
    session.clear()
    session.undoToast()
    session.undoAction()
    expect(texts(TODAY)).toEqual(['two'])
  })
})
