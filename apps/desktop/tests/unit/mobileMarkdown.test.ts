import { afterEach, expect, it, vi } from 'vitest'
import { ItemStore } from '@shared/itemStore'
import { newItem } from './helpers'

// Exercise the phone's actual TextInput event handlers in the core suite without
// importing iOS, Metro or a native database into the desktop test environment.
vi.mock('../../../mobile/src/editor/layout', () => ({}))
vi.mock('../../../mobile/src/core/notes', () => ({}))
vi.mock('../../../mobile/src/core/ui', () => ({
  dismissToast: vi.fn(),
  ui: { get: () => ({ today: '2026-10-17', date: '2026-10-17' }), set: vi.fn() }
}))

const day = '2026-10-17'
const code = '```ts\n  const n = 1  \n\n- [x] literal\n```'

async function setup(initial = '') {
  vi.resetModules()
  vi.stubGlobal('requestAnimationFrame', () => 1)
  const store = new ItemStore({
    loadDates: async () => initial ? [newItem({ id: 'synced', type: 'text', text: initial })] : [],
    saveItems: async () => [],
    saveItemsSync: () => {}
  })
  await store.ensureLoaded([day])
  vi.doMock('../../../mobile/src/core/app', () => ({ itemStore: store }))
  // Keep the desktop typecheck independent of the separately installed phone app.
  const { editor } = await vi.importActual<{ editor: {
    ghostId(date: string): string
    onChangeText(id: string, date: string, text: string): void
    onSelection(id: string, caret: { start: number; end: number }): void
    onSubmit(id: string): void
    receiveShared(text: string[]): void
    format(id: string, marker: string): void
    indentBlock(id: string, outdent: boolean): void
    exitBlock(id: string): void
    undoAction(): void
    caretOf(id: string): { start: number; end: number }
  } }>('../../../mobile/src/editor/controller')
  const texts = () => store.outline(day).map(row => store.get(row.id)!.text)
  return { store, editor, texts }
}

afterEach(() => vi.unstubAllGlobals())

it('keeps a synced code block intact through typing, multiline paste and Return', async () => {
  const { store, editor, texts } = await setup(code)
  const typed = code.replace('1', '12')
  editor.onChangeText('synced', day, typed)
  expect(texts()).toEqual([typed])
  const pasted = typed.replace('12', '12\n  // comment')
  editor.onChangeText('synced', day, pasted)
  const at = pasted.indexOf('comment')
  editor.onSelection('synced', { start: at, end: at })
  editor.onSubmit('synced')
  expect(texts()).toEqual([pasted.replace('comment', '\n  comment')])
  expect(store.get('synced')?.type).toBe('text')
})

it('accepts mixed Markdown in the blank last row and from the share sheet', async () => {
  const { editor, texts } = await setup()
  editor.onChangeText(editor.ghostId(day), day, ('## Example\n' + code + '\n**after**').replaceAll('\n', '\r\n'))
  expect(texts()).toEqual(['## Example', code, '**after**'])
  editor.receiveShared([code])
  expect(texts()).toEqual(['## Example', code, '**after**', code])
})

it('pastes a single fence into an existing text row without flattening it', async () => {
  const { editor, texts } = await setup('Before')
  editor.onChangeText('synced', day, 'Before' + code)
  expect(texts()).toEqual(['Before', code])
})

it('formats selected text from the toolbar, retains the selection and undoes it', async () => {
  const { editor, texts } = await setup('Review this')
  editor.onSelection('synced', { start: 7, end: 11 })
  editor.format('synced', '**')
  expect(texts()).toEqual(['Review **this**'])
  expect(editor.caretOf('synced')).toEqual({ start: 9, end: 13 })
  editor.undoAction()
  expect(texts()).toEqual(['Review this'])
})

it('creates a code block from a blank row, indents its body and exits to prose', async () => {
  const { editor, texts } = await setup()
  const id = editor.ghostId(day)
  editor.format(id, '```')
  expect(texts()).toEqual(['```\n\n```'])
  expect(editor.caretOf(id)).toEqual({ start: 4, end: 4 })
  editor.onChangeText(id, day, '```\na\nb\n```')
  editor.onSelection(id, { start: 4, end: 7 })
  editor.indentBlock(id, false)
  expect(texts()).toEqual(['```\n  a\n  b\n```'])
  editor.indentBlock(id, true)
  editor.exitBlock(id)
  expect(texts()).toEqual(['```\na\nb\n```', ''])
})

it('leaves the closing Markdown marks on the previous line when pressing Return', async () => {
  const { editor, texts } = await setup('**Review**')
  editor.onSelection('synced', { start: 8, end: 8 })
  editor.onSubmit('synced')
  expect(texts()).toEqual(['**Review**', ''])
})
