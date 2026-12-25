import { startTransition, useEffect, useState } from 'react'
import { useStore } from '@shared-react/hooks'
import { weekViewDates } from '@shared/dates'
import type { ISODate } from '@shared/types'
import { controller } from './editor/controller'
import { DaySection } from './editor/DaySection'
import { itemStore } from './store/items'
import { ui } from './store/ui'
import { Header, NoAccountNotice, SaveStatus, ToastView } from './ui/Chrome'
import { LinksPanel } from './ui/Links'
import { MovePanel } from './ui/MoveTo'
import { Palette } from './ui/Palette'
import { AboutSheet, SettingsSheet, ShortcutsSheet } from './ui/Sheets'
import { NoteStrip } from './notes/NoteStrip'

/** The least a day's head and one of its lines take up (`.day`, `.row` in app.css). */
const MIN_HEAD = 50
const MIN_LINE = 27

/** The first of `dates` that are sure to fill the window. */
function fillingWindow(dates: ISODate[]): ISODate[] {
  let height = 0
  const count = dates.findIndex((date) => (height += MIN_HEAD + MIN_LINE * (itemStore.outline(date).length + 1)) >= window.innerHeight)
  return count === -1 ? dates : dates.slice(0, count + 1)
}

/**
 * False for the first frame only. Cue opens on the days in sight, ready to type in, and draws
 * the ones below the window straight after.
 */
function useOpened(): boolean {
  const [opened, setOpened] = useState(false)
  useEffect(() => {
    const open = (): void => startTransition(() => setOpened(true))
    let after: ReturnType<typeof setTimeout> | undefined
    const frame = requestAnimationFrame(() => (after = setTimeout(open)))
    // A window that isn't showing yet has no frames.
    const hidden = setTimeout(open, 100)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(after)
      clearTimeout(hidden)
    }
  }, [])
  return opened
}

export function App() {
  const view = useStore(ui, (s) => s.view)
  const today = useStore(ui, (s) => s.today)
  const weekStartsOn = useStore(ui, (s) => s.settings.weekStartsOn)
  const opened = useOpened()
  const all = view.mode === 'week' ? weekViewDates(today, weekStartsOn) : [view.date]
  const dates = opened ? all : fillingWindow(all)

  // Clicking empty space never steals the caret; it just ends a block selection.
  const onBackgroundMouseDown = (e: React.MouseEvent): void => {
    const target = e.target as HTMLElement
    if (target.closest('.row, button, input, a, .day-title')) return
    e.preventDefault()
    if (ui.get().selection.kind === 'blocks') controller.restoreFocusToText()
  }

  return (
    <div className="app">
      <NoAccountNotice />
      <Header />
      <main
        className="scroller"
        onMouseDown={onBackgroundMouseDown}
        onScroll={(e) => document.querySelector('.titlebar')?.classList.toggle('is-scrolled', e.currentTarget.scrollTop > 4)}
      >
        <div className={`column is-${view.mode}`}>
          {view.mode === 'notes' && <NoteStrip current={view.date} />}
          {dates.map((date) => (
            <DaySection key={date} date={date} today={today} variant={view.mode === 'week' ? 'week' : 'day'} />
          ))}
        </div>
      </main>
      <div className="focus-sink" tabIndex={-1} ref={(el) => void (controller.sink = el)} aria-hidden />
      <Palette />
      <LinksPanel />
      <MovePanel />
      <ShortcutsSheet />
      <SettingsSheet />
      <AboutSheet />
      <ToastView />
      <SaveStatus />
    </div>
  )
}
