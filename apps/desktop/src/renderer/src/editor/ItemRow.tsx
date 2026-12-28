import { memo, useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import type { ISODate } from '@shared/types'
import { controller } from './controller'
import { getOffsets, setOffsets } from './dom'
import { updateLinks } from './highlights'
import { useIsEditing, useIsSelected, useItem, useSelectionDepth } from './hooks'
import { FormattedText } from './FormattedText'
import { LinkLine, NoteLine } from './LinkLine'
import { formatLine, lineKind } from '@shared/formatting'
import { soleLink } from '@shared/links'
import { soleNote } from '@shared/notes'
import * as ops from '@shared/editor/ops'
import { beginItemDrag, beginTextPointer } from './pointer'

/**
 * One line of a day: drag handle, marker (bullet / checkbox), and a plain-text
 * editable. The editable's text is owned by the DOM while typing and only written
 * from the store when it changes elsewhere (undo, paste, sync).
 *
 * A line that is only a link shows its page instead (`LinkLine`) while it isn't being
 * edited, and one that links to a note shows the note (`NoteLine`); the editable waits
 * behind, out of the layout, for the caret to arrive. So does the editable of a line with
 * Markdown in it, which shows formatted (`FormattedText`) until it's edited.
 */
export const ItemRow = memo(function ItemRow({
  id,
  depth,
  date,
  code
}: {
  id: string
  depth: number
  date: ISODate
  /** Between ``` fences, where Markdown is only text. */
  code: boolean
}) {
  const item = useItem(id)
  const selected = useIsSelected(id)
  const bandDepth = useSelectionDepth(id, date)
  const editing = useIsEditing(id)
  const ref = useRef<HTMLDivElement | null>(null)

  const setRef = useCallback(
    (el: HTMLDivElement | null) => {
      if (ref.current && ref.current !== el) controller.unregister(id, ref.current)
      ref.current = el
      if (el) controller.register(id, el)
    },
    [id]
  )

  const text = item?.text ?? ''
  useLayoutEffect(() => {
    const el = ref.current
    if (el && !controller.composing && el.textContent !== text) {
      // Changed elsewhere (undo, paste, another device). Keep the caret in place.
      const caret = el === document.activeElement ? getOffsets(el) : null
      el.textContent = text
      if (caret) setOffsets(el, caret.start, caret.end)
    }
    updateLinks(id, el)
  }, [id, text])

  useLayoutEffect(() => () => updateLinks(id, null), [id])

  const type = item?.type ?? 'text'
  const formatted = useMemo(() => (editing || code ? null : formatLine(text, type)), [editing, code, text, type])

  if (!item) return null

  const toggle = (e: React.MouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    controller.commit('Complete', (tx) => void ops.toggleDone(tx, [id]), { keepSelection: true })
  }

  const classes = ['row', `is-${item.type}`]
  if (item.type === 'todo' && item.done) classes.push('is-done')
  if (selected) classes.push('is-selected')
  if (!text) classes.push('is-empty')
  const link = editing ? null : soleLink(text)
  const note = editing ? null : soleNote(text)
  if (link || note) classes.push('is-link')
  else if (formatted) classes.push('is-formatted')
  // A heading keeps its size while it's edited, so the page doesn't move under the caret.
  const kind = code ? 'text' : lineKind(text, type)
  if (kind !== 'text') classes.push(`is-${kind}`)

  const style = { '--depth': depth, ...(bandDepth !== null && { '--sel-depth': bandDepth }) } as React.CSSProperties

  return (
    <div className={classes.join(' ')} style={style} data-row-id={id} data-date={date}>
      <span className="handle" onPointerDown={(e) => beginItemDrag(e, id)} aria-hidden title="Drag to move" />
      {/* A to-do's whole marker cell (24 × 30) toggles it, not just the 16 px box. */}
      <span
        className="marker"
        aria-hidden={item.type !== 'todo'}
        onMouseDown={item.type === 'todo' ? (e) => e.preventDefault() : undefined}
        onClick={item.type === 'todo' ? toggle : undefined}
      >
        {item.type === 'todo' ? (
          <button className="checkbox" role="checkbox" aria-checked={item.done} aria-label={item.done ? 'Reopen' : 'Complete'} tabIndex={-1}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
              <path d="M4.2 8.4l2.4 2.4 5.2-5.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        ) : item.type === 'bullet' ? (
          <span className="dot" />
        ) : null}
      </span>
      <div
        ref={setRef}
        className="text"
        contentEditable="plaintext-only"
        suppressContentEditableWarning
        spellCheck
        role="textbox"
        aria-label={item.type === 'todo' ? (item.done ? 'Completed to-do' : 'To-do') : item.type === 'bullet' ? 'Bullet' : 'Text'}
        data-editable-id={id}
        onKeyDown={(e) => controller.onItemKeyDown(e, id)}
        onInput={(e) => controller.onItemInput(id, e.currentTarget)}
        onPaste={(e) => controller.onItemPaste(e, id)}
        onFocus={() => controller.onEditableFocus(id)}
        onBlur={() => controller.onEditableBlur()}
        onMouseDown={(e) => beginTextPointer(e, id, date)}
        onCompositionStart={() => controller.onCompositionStart()}
        onCompositionEnd={(e) => controller.onCompositionEnd(id, e.currentTarget)}
      />
      {formatted && !link && !note ? <FormattedText id={id} date={date} text={text} line={formatted} /> : null}
      {link ? <LinkLine id={id} date={date} url={link} /> : null}
      {note ? <NoteLine id={id} date={date} note={note} /> : null}
    </div>
  )
})
