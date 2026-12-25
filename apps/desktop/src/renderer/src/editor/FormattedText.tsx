import { memo } from 'react'
import { sourceOffset, type FormattedLine, type Run } from '@shared/formatting'
import type { ISODate } from '@shared/types'
import { backend } from '../data/backend'
import { controller } from './controller'
import { offsetWithin, rangeFromPoint } from './dom'
import { hasMod } from './keys'
import { beginTextPointer, extendFrom } from './pointer'

/**
 * A line with Markdown in it, as it reads. Clicking it edits the line, with the caret at the
 * character that was clicked; ⌘-clicking a link opens it, as on any line.
 */
export const FormattedText = memo(function FormattedText({ id, date, text, line }: { id: string; date: ISODate; text: string; line: FormattedLine }) {
  const onMouseDown = (e: React.MouseEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    const link = hasMod(e) ? (e.target as Element).closest('a') : null
    if (link) {
      e.preventDefault()
      void backend.openExternal(link.href)
      return
    }
    beginTextPointer(e, id, date)
    if (e.defaultPrevented) return
    // The line under the pointer is about to be swapped for its editable, so the browser
    // can't place the caret or carry on a selection itself.
    e.preventDefault()
    const el = e.currentTarget
    const hit = rangeFromPoint(e.clientX, e.clientY)
    const count = hit && el.contains(hit.node) ? offsetWithin(el, hit.node, hit.offset) : Infinity
    const at = sourceOffset(line, text, count)
    controller.focusText(id, at)
    extendFrom(id, at)
  }

  return (
    <div className="formatted" onMouseDown={onMouseDown} onClick={(e) => e.preventDefault()}>
      {line.kind === 'rule' ? <hr /> : line.runs.map((run) => <Words key={run.start} run={run} />)}
    </div>
  )
})

function Words({ run }: { run: Run }) {
  const classes = (['bold', 'italic', 'strike', 'code'] as const).filter((style) => run[style]).map((style) => `f-${style}`)
  const className = classes.join(' ') || undefined
  if (!run.href) return <span className={className}>{run.text}</span>
  return (
    <a className={className} href={run.href} title={run.href} draggable={false} tabIndex={-1}>
      {run.text}
    </a>
  )
}
