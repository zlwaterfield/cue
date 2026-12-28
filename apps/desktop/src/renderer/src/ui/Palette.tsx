import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '@shared-react/hooks'
import type { CommandGroup, CommandMeta } from '@shared/commands'
import { parseDateInput } from '@shared/dateParse'
import { isNotePage, notePages, noteTitle } from '../notes/model'
import { currentPage, linkNote, openNote } from '../notes/actions'
import { addDays, friendlyDate, namedMoveDays, nextWeekday, relativeLabel, shortDate, startOfWeek } from '@shared/dates'
import { findLinks } from '@shared/links'
import { matchRanges, searchTerms } from '@shared/text'
import type { ISODate, ItemType, SearchResult } from '@shared/types'
import { backend } from '../data/backend'
import { controller } from '../editor/controller'
import { commands, keycaps, keysOf } from '../editor/keys'
import { itemStore } from '../store/items'
import { syncState } from '../store/sync'
import { updateState } from '../store/updates'
import { ui, type Overlay } from '../store/ui'
import { fuzzyScore } from '../lib/fuzzy'
import { Calendar } from './Calendar'
import { commandIcon, icons } from './icons'

/**
 * ⌘K. One surface, four modes: commands (fuzzy), search (all notes), date
 * (natural-language "go to", ⌘J), and note (a starred note to link, from "Link a note…"
 * or "@" on an empty line). Everything is keyboard-driven; the mouse works too.
 * Move to (⇧⌘M) is its own window, in MoveTo.tsx; ⌘K still moves with "move to fri".
 */

interface Entry {
  key: string
  title: React.ReactNode
  hint?: string
  keys?: string[]
  icon?: React.ReactNode
  group?: string
  date?: ISODate
  run: () => void
}

type PaletteOverlay = Extract<NonNullable<Overlay>, { kind: 'palette' }>

const GROUP_ORDER: CommandGroup[] = ['Item', 'Move', 'Navigate', 'Notes', 'General', 'Edit', 'Data']

export function Palette() {
  const overlay = useStore(ui, (s) => s.overlay)
  if (!overlay || overlay.kind !== 'palette') return null
  return <PalettePanel key={overlay.mode} overlay={overlay} />
}

/** How far away a date is, unless its label already says so ("Today"). */
export function distance(date: ISODate, label: string, today: ISODate): string | undefined {
  const relative = relativeLabel(date, today)
  return relative === label.toLowerCase() ? undefined : relative
}

/** The editor's markers, small: a checked box for done to-dos, nothing for text. */
export function TypeGlyph({ type, done }: { type: ItemType; done: boolean }) {
  if (type === 'todo')
    return (
      <span className={`glyph glyph-todo${done ? ' is-done' : ''}`} aria-label={done ? 'Completed to-do' : 'To-do'}>
        {done && (
          <svg viewBox="0 0 16 16" aria-hidden>
            <path d="M4.2 8.4l2.4 2.4 5.2-5.6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
    )
  if (type === 'bullet') return <span className="glyph glyph-bullet" aria-label="Bullet" />
  return <span className="glyph glyph-text" aria-label="Text" />
}

export function Highlight({ text, terms }: { text: string; terms: string[] }) {
  const ranges = matchRanges(text, terms)
  if (!ranges.length) return <>{text}</>
  const out: React.ReactNode[] = []
  let at = 0
  ranges.forEach(([a, b], i) => {
    if (a > at) out.push(text.slice(at, a))
    out.push(<mark key={i}>{text.slice(a, b)}</mark>)
    at = b
  })
  out.push(text.slice(at))
  return <>{out}</>
}

const SearchIcon = () => <>{icons.search}</>
const CalendarIcon = () => <>{icons.calendar}</>
const CommandIcon = () => <>{icons.next}</>

function PalettePanel({ overlay }: { overlay: PaletteOverlay }) {
  const today = useStore(ui, (s) => s.today)
  const settings = useStore(ui, (s) => s.settings)
  const [query, setQuery] = useState(overlay.query ?? '')
  const [index, setIndex] = useState(0)
  // Results remember their query, so a query still in flight never reads as "No matches".
  const [found, setFound] = useState<{ query: string; results: SearchResult[] }>({ query: '', results: [] })
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const hasTarget = useMemo(() => controller.targets().length > 0, [])
  // A note isn't linked from itself.
  const here = useMemo(() => currentPage(), [])
  const mode = overlay.mode

  useLayoutEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  // Search runs against the full database in the main process.
  useEffect(() => {
    if (mode !== 'search') return
    let cancelled = false
    const look = async (): Promise<void> => {
      // Search reads the database, so let just-made edits land first.
      await itemStore.persistence.settle()
      const q = query.trim()
      const results = q ? await backend.search(query, 60) : []
      if (!cancelled) {
        setFound({ query: q, results })
        setIndex(0)
      }
    }
    const timer = setTimeout(() => void look(), 30)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query, mode])

  const switchMode = (next: PaletteOverlay): void => {
    ui.set({ overlay: next })
  }

  const runCommand = (id: string): void => {
    if (id === 'go.date') return switchMode({ kind: 'palette', mode: 'date' })
    if (id === 'search.open') return switchMode({ kind: 'palette', mode: 'search', query: '' })
    controller.closeOverlay()
    controller.execute(id, 'palette')
  }

  const pickDate = (date: ISODate, action: 'go' | 'move'): void => {
    if (action === 'move') return controller.moveToPicked(date)
    controller.closeOverlay()
    void controller.navigate({ mode: 'day', date })
  }

  const entries: Entry[] = useMemo(() => {
    if (mode === 'search') {
      // Until this query's results arrive, the last query's stay up.
      const terms = searchTerms(found.query)
      return (query.trim() ? found.results : []).map((r) => ({
        key: r.id,
        icon: <TypeGlyph type={r.type} done={r.done} />,
        title: (
          <>
            <span className={r.type === 'todo' && r.done ? 'is-done-text' : undefined}>
              <Highlight text={r.text} terms={terms} />
            </span>
            {/* Found by a page it links to, which the line may not say anything about. */}
            {r.page?.title && (
              <span className="palette-sub">
                <Highlight text={r.page.title} terms={terms} />
              </span>
            )}
          </>
        ),
        // A line in a note says which note.
        hint: isNotePage(r.date) ? noteTitle(r.date) : friendlyDate(r.date, today),
        run: () => {
          const link = r.page && findLinks(r.text).find((l) => l.url === r.page!.url)
          const match = matchRanges(r.text, terms)[0] ?? (link ? [link.start, link.end] : [0, 0])
          ui.set({ overlay: null })
          // Prefer the live copy: it may have moved since the database was read.
          const date = itemStore.get(r.id)?.date ?? r.date
          void itemStore.ensureLoaded([date]).then(() => controller.openItem(r.id, itemStore.get(r.id)?.date ?? date, match))
        }
      }))
    }

    if (mode === 'note') {
      const q = query.trim()
      return notePages()
        .slice(1) // scratch is for what you'll throw away, not for linking to
        .filter((page) => page !== here)
        .map((page) => ({ page, score: q ? fuzzyScore(q, noteTitle(page)) : 0 }))
        .filter((n): n is { page: ISODate; score: number } => n.score !== null)
        .sort((a, b) => b.score - a.score)
        .map(({ page }) => ({ key: page, icon: icons.text, title: noteTitle(page), run: () => linkNote(page) }))
    }

    if (mode === 'date') {
      const parsed = parseDateInput(query, today, { weekStartsOn: settings.weekStartsOn, prefer: 'nearest' })
      const entry = (date: ISODate, label?: string): Entry => ({
        key: `${label ?? 'parsed'}:${date}`,
        date,
        icon: <CalendarIcon />,
        title: label ? (
          <>
            {label} <span className="muted">· {shortDate(date, today)}</span>
          </>
        ) : (
          shortDate(date, today)
        ),
        hint: distance(date, label ?? '', today),
        run: () => pickDate(date, 'go')
      })
      const quick = namedMoveDays(today, settings.weekStartsOn)
      quick.splice(2, 0, { label: 'Yesterday', date: addDays(today, -1) })
      const list: Entry[] = []
      if (parsed) list.push(entry(parsed))
      // Each date once ("Next weekday" is often "Next week").
      const listed = new Set([parsed])
      for (const { label, date } of quick) {
        if (listed.has(date)) continue
        if (query.trim() && fuzzyScore(query, label) === null) continue
        listed.add(date)
        list.push(entry(date, label))
      }
      return list
    }

    // Commands
    const syncAvailable = syncState.get().available
    const updatesAvailable = updateState.get().available
    const visible = commands.filter(
      (c) =>
        !c.paletteHidden &&
        (!c.needsItem || hasTarget) &&
        (!c.needsSync || syncAvailable) &&
        (!c.needsUpdates || updatesAvailable)
    )
    const tomorrow = addDays(today, 1)
    const hintFor = (id: string): string | undefined => {
      const targets = controller.targets()
      const from = targets.length ? itemStore.get(targets[0])?.date : undefined
      if (id === 'move.tomorrow' && from) return friendlyDate(from < tomorrow ? tomorrow : addDays(from, 1), today)
      if (id === 'move.nextWeekday') return friendlyDate(nextWeekday(today), today)
      if (id === 'move.nextWeek') return friendlyDate(addDays(startOfWeek(today, settings.weekStartsOn), 7), today)
      return undefined
    }
    const toEntry = (c: CommandMeta): Entry => ({
      key: c.id,
      icon: commandIcon(c.id),
      title: c.title,
      hint: hintFor(c.id),
      keys: c.shortcut ? keycaps(c.shortcut) : undefined,
      group: c.group,
      run: () => runCommand(c.id)
    })

    const q = query.trim()
    if (!q) {
      return GROUP_ORDER.flatMap((g) => visible.filter((c) => c.group === g)).map(toEntry)
    }

    const scored = visible
      .map((c) => {
        const title = fuzzyScore(q, c.title)
        const keywords = c.keywords ? fuzzyScore(q, c.keywords) : null
        const score = Math.max(title ?? -Infinity, keywords === null ? -Infinity : keywords - 200)
        return { c, score }
      })
      .filter((s) => s.score > -Infinity)
      .sort((a, b) => b.score - a.score)
      .map((s) => ({ ...toEntry(s.c), group: undefined }))

    const list: Entry[] = []
    const date = q.length >= 3 || /^[+\d]/.test(q) ? parseDateInput(q, today, { weekStartsOn: settings.weekStartsOn, prefer: 'nearest' }) : null
    if (date) {
      const go: Entry = {
        key: `go:${date}`,
        icon: <CalendarIcon />,
        title: `Go to ${friendlyDate(date, today)}`,
        hint: distance(date, friendlyDate(date, today), today),
        run: () => pickDate(date, 'go')
      }
      const future = parseDateInput(q, today, { weekStartsOn: settings.weekStartsOn, prefer: 'future' }) ?? date
      const move: Entry = {
        key: `move:${future}`,
        icon: <CalendarIcon />,
        title: `Move to ${friendlyDate(future, today)}`,
        hint: distance(future, friendlyDate(future, today), today),
        run: () => pickDate(future, 'move')
      }
      // "move to fri" moves; "go to fri" or just "fri" goes.
      if (!hasTarget) list.push(go)
      else if (/^(move|mv|defer|push)\b/i.test(q)) list.push(move, go)
      else list.push(go, move)
    }
    // A starred note opens by its name, the way "fri" opens Friday. "go to books" works too.
    const name = q.replace(/^(go to|goto|open)\s+/i, '')
    const named = notePages()
      .slice(1) // scratch has its own command
      .map((page) => ({ page, score: fuzzyScore(name, noteTitle(page)) }))
      .filter((n): n is { page: ISODate; score: number } => n.score !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
    for (const { page } of named) {
      list.push({
        key: `note:${page}`,
        icon: icons.text,
        title: `Go to ${noteTitle(page)}`,
        hint: 'Starred note',
        run: () => {
          ui.set({ overlay: null })
          openNote(page)
        }
      })
    }
    list.push(...scored)
    list.push({
      key: 'search',
      icon: <SearchIcon />,
      title: (
        <>
          Search for <span className="strong">“{q}”</span>
        </>
      ),
      run: () => switchMode({ kind: 'palette', mode: 'search', query: q })
    })
    return list
  }, [mode, query, found, today, settings.weekStartsOn, hasTarget, here])

  const clamped = Math.min(index, Math.max(0, entries.length - 1))

  useEffect(() => {
    listRef.current?.querySelector('.palette-item.is-active')?.scrollIntoView({ block: 'nearest' })
  }, [clamped, entries])

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    // Enter and arrows belong to the input method while composing.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    const down = e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')
    const up = e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')
    if (down || up) {
      e.preventDefault()
      if (!entries.length) return
      setIndex((clamped + (down ? 1 : -1) + entries.length) % entries.length)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      entries[clamped]?.run()
      return
    }
    if (e.key === 'Backspace' && query === '' && mode !== 'commands') {
      e.preventDefault()
      // Picking a note is a step in writing a line, so backing out goes back to the line.
      if (mode === 'note') controller.closeOverlay()
      else switchMode({ kind: 'palette', mode: 'commands' })
    }
  }

  const placeholder =
    mode === 'search'
      ? 'Search all notes'
      : mode === 'date'
        ? 'Go to… try “fri”, “next mon”, “oct 31”'
        : mode === 'note'
          ? 'Link a note…'
          : 'Type a command, a date, or search…'

  // "No matches" waits for this query's own results.
  const q = query.trim()
  const empty =
    mode === 'search'
      ? q
        ? found.query === q
          ? 'No matches'
          : null
        : 'Find anything you’ve written'
      : mode === 'date'
        ? 'Try “friday”, “in 3 days”, or “2026-10-31”'
        : mode === 'note'
          ? notePages().length > 1
            ? 'No matching notes'
            : `No starred notes yet. ${keysOf('notes.new') || '“New note”'} starts one.`
          : 'No matching commands'

  const highlightedDate = mode === 'date' ? (entries[clamped]?.date ?? null) : null
  let lastGroup: string | undefined

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && controller.closeOverlay()}>
      <div className={`palette is-${mode}`} role="dialog" aria-label="Command palette">
        <div className="palette-input">
          <span className="palette-mode">
            {mode === 'search' ? <SearchIcon /> : mode === 'date' ? <CalendarIcon /> : mode === 'note' ? icons.text : <CommandIcon />}
          </span>
          <input
            ref={inputRef}
            value={query}
            placeholder={placeholder}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => {
              setQuery(e.target.value)
              setIndex(0)
            }}
            onKeyDown={onKeyDown}
            aria-label={placeholder}
          />
        </div>
        <div className="palette-body">
          <div className="palette-list" ref={listRef} role="listbox">
            {entries.length === 0 && empty && <div className="palette-empty">{empty}</div>}
            {entries.map((entry, i) => {
              const header = entry.group && entry.group !== lastGroup ? entry.group : null
              lastGroup = entry.group
              return (
                <div key={entry.key}>
                  {header && <div className="palette-group">{header}</div>}
                  <div
                    className={`palette-item${i === clamped ? ' is-active' : ''}`}
                    role="option"
                    aria-selected={i === clamped}
                    onMouseMove={() => i !== clamped && setIndex(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => entry.run()}
                  >
                    <span className="palette-icon">{entry.icon}</span>
                    <span className="palette-title">{entry.title}</span>
                    {entry.hint && <span className="palette-hint">{entry.hint}</span>}
                    {entry.keys && (
                      <span className="keys">
                        {entry.keys.map((k, j) => (
                          <kbd key={j}>{k}</kbd>
                        ))}
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
          {mode === 'date' && (
            <Calendar
              selected={highlightedDate}
              today={today}
              weekStartsOn={settings.weekStartsOn}
              onPick={(date) => pickDate(date, 'go')}
            />
          )}
        </div>
      </div>
    </div>
  )
}
