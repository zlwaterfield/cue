import { useCallback, useLayoutEffect, useRef } from 'react'
import { useStore } from '@shared-react/hooks'
import { looseEndHooks } from '@shared-react/looseEnds'
import { shortDate } from '@shared/dates'
import { looseEndsLabel } from '@shared/looseEnds'
import type { ISODate } from '@shared/types'
import { backend } from '../data/backend'
import { itemStore } from '../store/items'
import { ui } from '../store/ui'
import { refreshCaret } from './caret'
import { controller } from './controller'

const { useLooseEnds } = looseEndHooks(itemStore, (from, to) => backend.datesWithOpenTodos(from, to))

/** Clicks here never take the caret out of the page. */
const keepCaret = (e: React.MouseEvent): void => e.preventDefault()

/**
 * The top of Today: one quiet line, "3 open from earlier days", that unfolds into those
 * to-dos. They stay on their own days; checking one off or moving it here is the same
 * edit as on its page. A to-do checked off here stays in the list, crossed out, until
 * Today is next opened, so the list doesn't jump under the pointer.
 */
export function LooseEnds({ today }: { today: ISODate }) {
  const enabled = useStore(ui, (s) => s.settings.looseEnds)
  const open = useStore(ui, (s) => s.looseEndsOpen)
  // Checked off here this session; forgotten when the day changes.
  const finished = useRef({ today, ids: new Set<string>() })
  if (finished.current.today !== today) finished.current = { today, ids: new Set() }
  const kept = useCallback(() => finished.current.ids, [])
  const items = useLooseEnds(today, enabled, kept)

  const openIds = items.filter((i) => !i.done).map((i) => i.id)

  const shown = enabled && items.length > 0
  // Opening, closing, or arriving moves the page under the caret.
  useLayoutEffect(() => refreshCaret(), [shown, open, items.length])

  if (!shown) return null

  const count = openIds.length
  const label = looseEndsLabel(count)
  const toggle = (id: string): void => {
    finished.current.ids.add(id)
    controller.toggleDoneElsewhere(id)
  }

  return (
    <div className={`loose-ends${open ? ' is-open' : ''}`}>
      <div className="loose-head">
        <button
          className="loose-toggle"
          aria-expanded={open}
          onMouseDown={keepCaret}
          onClick={() => ui.set({ looseEndsOpen: !open })}
        >
          <svg className="loose-chevron" viewBox="0 0 10 10" width="10" height="10" aria-hidden>
            <path d="M3.5 2l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>{label}</span>
        </button>
        {open && count > 1 && (
          <button className="loose-all" onMouseDown={keepCaret} onClick={() => void controller.pullToToday(openIds)}>
            Move all to today
          </button>
        )}
      </div>
      {open && (
        <ul className="loose-list" aria-label="Open to-dos from earlier days">
          {items.map((item) => (
            <li key={item.id} className={`loose-row${item.done ? ' is-done' : ''}`} data-loose-id={item.id}>
              <span className="loose-marker" onMouseDown={keepCaret} onClick={() => toggle(item.id)}>
                <button className="checkbox" role="checkbox" aria-checked={item.done} aria-label={item.done ? 'Reopen' : 'Complete'} tabIndex={-1}>
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
                    <path d="M4.2 8.4l2.4 2.4 5.2-5.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              </span>
              <button
                className="loose-text"
                title={`Open ${shortDate(item.date, today)}`}
                onMouseDown={keepCaret}
                onClick={() => void controller.navigate({ mode: 'day', date: item.date }, { focus: { id: item.id, start: item.text.length } })}
              >
                {item.text}
              </button>
              {!item.done && (
                <button className="loose-move" onMouseDown={keepCaret} onClick={() => void controller.pullToToday([item.id])}>
                  Move to today
                </button>
              )}
              <span className="loose-date">{shortDate(item.date, today)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
