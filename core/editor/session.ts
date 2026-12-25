import { dayInSentence, friendlyDate } from '../dates'
import type { ItemStore } from '../itemStore'
import { movedToTodayLabel } from '../looseEnds'
import type { ISODate, Item, ItemType } from '../types'
import * as ops from './ops'
import { Tx } from './tx'
import { revert, UndoManager, type SelectionSnapshot, type UndoEntry } from './undo'

/**
 * What every editor does with an edit, whatever it's shown on: run it as one undoable step,
 * undo and redo it, offer Undo in a toast for exactly the action it names, turn typed
 * Markdown into formatting, move lines to another day, and say what another device did to
 * the line being edited. Focus, keys, gestures and rendering are the app's own, reached
 * through `EditorView`.
 */

/** Where an edit leaves the caret: in a line, on a selection, or wherever it was. */
export type EditFocus = ops.CaretFocus | SelectionSnapshot | null | void

export interface EditorView {
  today(): ISODate
  /** The caret or selection as it is now. */
  snapshot(): SelectionSnapshot
  /** Run `write`, which stores an edit, and have the lines on screen before returning if the caret needs them there. */
  render(write: () => void): void
  /** Put the caret where an edit leaves it (nothing: leave it be). Returns the selection to come back to on redo. */
  land(focus: EditFocus, before: SelectionSnapshot): SelectionSnapshot
  /** Go back to where the caret was, after an undo or redo, if that line is still there. */
  restore(snapshot: SelectionSnapshot): void
  showToast(message: string, options?: { undo?: boolean }): void
  dismissToast(): void
  /** A toast offering Undo is showing. */
  offersUndo(): boolean
}

export interface CommitOptions {
  /** Edits in a row with the same key become one undo step. */
  coalesce?: string
  /** Where the caret was, if not where it is now. */
  before?: SelectionSnapshot
  /** Leave the caret or selection as it was, whatever the edit returns. */
  keepSelection?: boolean
  /** Called just before a change is stored (to animate it, say). */
  onWrite?: () => void
}

/** Markdown typed at the start of a line, by what the line is now: the marker, what it makes, and whether that's done. */
const AUTOFORMAT: Record<ItemType, Array<[RegExp, ItemType, boolean]>> = {
  text: [
    [/^(?:- ?)?\[ ?\] /, 'todo', false],
    [/^(?:- ?)?\[[xX]\] /, 'todo', true],
    [/^[-*•] /, 'bullet', false]
  ],
  bullet: [
    [/^\[ ?\] /, 'todo', false],
    [/^\[[xX]\] /, 'todo', true]
  ],
  todo: []
}

export class EditorSession {
  readonly undo = new UndoManager()
  /** What the toast on screen offers to undo. */
  private announced: UndoEntry | undefined

  constructor(
    private readonly store: ItemStore,
    private readonly view: EditorView
  ) {}

  /** Forget all history, when the notes it refers to leave the device. */
  clear(): void {
    this.undo.clear()
    this.announced = undefined
  }

  /** Run an edit as one undoable step: stage it in a draft, store it, then place the caret. */
  commit(label: string, fn: (tx: Tx) => EditFocus, options: CommitOptions = {}): boolean {
    const before = options.before ?? this.view.snapshot()
    const tx = new Tx(this.store)
    const result = fn(tx)
    const changes = tx.netChanges()
    if (!changes.length && !result) return false
    this.view.render(() => {
      if (!changes.length) return
      options.onWrite?.()
      this.store.commit(changes.map((c) => c.after))
    })
    const after = this.view.land(options.keepSelection ? before : result, before)
    if (!changes.length) return false
    if (this.view.offersUndo()) this.view.dismissToast()
    this.undo.record({ label, changes, selectionBefore: before, selectionAfter: after, coalesceKey: options.coalesce, at: Date.now() })
    return true
  }

  /* ================================================================ Undo */

  undoAction(): void {
    const entry = this.undo.popUndo()
    if (!entry) return
    this.view.dismissToast()
    this.replay(entry, 'undo')
  }

  redoAction(): void {
    const entry = this.undo.popRedo()
    if (entry) this.replay(entry, 'redo')
  }

  /** Reverse (or redo) only what the entry changed, leaving newer edits from other devices alone. */
  private replay(entry: UndoEntry, direction: 'undo' | 'redo'): void {
    const records = revert(entry.changes, direction, this.store)
    if (!records.length) {
      this.view.showToast('Already changed on another device')
      return
    }
    this.view.render(() => void this.store.commit(records))
    this.view.restore(direction === 'undo' ? entry.selectionBefore : entry.selectionAfter)
  }

  /** Announce the action just committed, with Undo for exactly that action. */
  announce(message: string): void {
    this.view.showToast(message, { undo: true })
    this.announced = this.undo.top()
  }

  /** The toast's Undo button: only undoes the action it announced. */
  undoToast(): void {
    this.view.dismissToast()
    if (this.announced && this.undo.top() === this.announced) this.undoAction()
    this.announced = undefined
  }

  /* ============================================================== Typing */

  /**
   * Format a line whose Markdown marker was just finished, with the caret right after it:
   * "- " makes a bullet, "[ ] " a to-do. Its own undo step, so undo gives back what was
   * typed. Returns the marker taken off. `place` puts the caret at the start of the line.
   */
  autoformat(id: string, caret: number, { place = true } = {}): string | null {
    const item = this.store.get(id)
    if (!item) return null
    for (const [pattern, type, done] of AUTOFORMAT[item.type]) {
      const marker = pattern.exec(item.text)?.[0]
      if (marker?.length !== caret) continue
      this.undo.seal()
      this.commit(type === 'todo' ? 'Format as to-do' : 'Format as bullet', (tx) => {
        tx.update(id, { type, done, text: item.text.slice(marker.length) })
        return place ? { id, start: 0 } : null
      })
      return marker
    }
    return null
  }

  /* ============================================================== Moving */

  /**
   * Move lines, with what's under them, to another day. `focusAfter` says where the caret
   * goes once they've left theirs; it's asked just before they do.
   */
  async moveToDate(ids: string[], date: ISODate, focusAfter: (ids: string[]) => EditFocus): Promise<boolean> {
    const source = ids.length ? this.store.get(ids[0])?.date : undefined
    if (!source) return false
    const today = this.view.today()
    if (source === date) {
      this.view.showToast(`Already on ${friendlyDate(date, today)}`)
      return false
    }
    const before = this.view.snapshot()
    await this.store.ensureLoaded([date])
    // Some may have gone while that day loaded.
    const live = ids.filter((id) => this.store.get(id))
    if (!live.length) return false
    const focus = focusAfter(live)
    const moved = this.commit('Move', (tx) => (ops.moveToDate(tx, live, date).length ? focus : null), { before })
    if (moved) this.announce(`Moved to ${dayInSentence(date, today)}`)
    return moved
  }

  /** Move earlier to-dos, with what's under them, to the end of today. */
  async pullToToday(ids: string[], options: CommitOptions = {}): Promise<boolean> {
    const today = this.view.today()
    await this.store.ensureLoaded([today])
    const live = ids.filter((id) => this.store.get(id))
    const moved = this.commit('Move', (tx) => void ops.moveToDate(tx, live, today), options)
    if (moved) this.announce(movedToTodayLabel(live.length))
    return moved
  }

  /* ======================================================= Other devices */

  /**
   * The line being edited was deleted, or moved off screen, on another device: say so. A
   * deletion can be undone, which brings the line back everywhere: a newer write wins.
   * `before` is where the caret was, and `after` where it has gone.
   */
  goneElsewhere(record: Item, before: SelectionSnapshot, after: SelectionSnapshot): void {
    if (!record.deleted) {
      this.view.showToast(`Moved to ${dayInSentence(record.date, this.view.today())} on another device`)
      return
    }
    this.undo.record({
      label: 'Delete',
      changes: [{ before: { ...record, deleted: false }, after: record }],
      selectionBefore: before,
      selectionAfter: after,
      at: Date.now()
    })
    this.announce('Deleted on another device')
  }
}
