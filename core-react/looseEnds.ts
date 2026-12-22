import { useEffect, useMemo, useReducer, useState } from 'react'
import type { ItemStore } from '../core/itemStore'
import { collectLooseEnds, looseEndDays, looseEndsRange } from '../core/looseEnds'
import type { ISODate, Item } from '../core/types'

/**
 * What Today's "open from earlier days" list shows, kept up to date. `read` asks the
 * database which days have an open to-do. The rules are `core/looseEnds.ts`.
 */
export function looseEndHooks(itemStore: ItemStore, read: (from: ISODate, to: ISODate) => ISODate[] | Promise<ISODate[]>) {
  /** The to-dos themselves. `kept` are ones checked off here, which stay until Today is next opened. */
  function useLooseEnds(today: ISODate, enabled: boolean, kept: () => ReadonlySet<string>): Item[] {
    const dates = useOpenTodoDates(today, enabled, kept)
    const version = useDays(dates)
    // oxlint-disable-next-line react/exhaustive-deps -- `version` changes whenever one of the days does
    return useMemo(() => collectLooseEnds(itemStore, dates, kept()), [dates, version, kept])
  }

  /**
   * The earlier days that have an unfinished to-do, loaded into the store, plus the days of
   * those checked off here (`kept`). Asked again when the day changes, when edits here are
   * saved (a to-do moved back to an earlier day), and when another device or an import
   * changes things.
   */
  function useOpenTodoDates(today: ISODate, enabled: boolean, kept: () => ReadonlySet<string>): ISODate[] {
    const [dates, setDates] = useState<ISODate[]>([])
    useEffect(() => {
      if (!enabled) return
      let latest = 0
      const refresh = async (): Promise<void> => {
        const seq = ++latest
        await itemStore.persistence.settle()
        const { from, to } = looseEndsRange(today)
        const found = await read(from, to)
        await itemStore.ensureLoaded(found)
        // A later refresh started meanwhile; it has the newer answer.
        if (seq !== latest) return
        const next = looseEndDays(found, kept(), itemStore, today)
        setDates((prev) => (prev.length === next.length && prev.every((d, i) => d === next[i]) ? prev : next))
      }
      void refresh()
      const offSaved = itemStore.persistence.subscribe(() => {
        if (itemStore.persistence.status.state === 'saved') void refresh()
      })
      const offExternal = itemStore.onExternal(() => void refresh())
      const offReset = itemStore.onReset(() => void refresh())
      return () => {
        latest = -1
        offSaved()
        offExternal()
        offReset()
      }
    }, [today, enabled, kept])
    return dates
  }

  /**
   * A number that changes whenever anything on these days does. Days only announce lines
   * arriving, leaving and moving, so each line is watched too (checked off, retyped).
   */
  function useDays(dates: ISODate[]): number {
    const [version, bump] = useReducer((n: number) => n + 1, 0)
    useEffect(() => {
      const offs = dates.flatMap((date) => [
        itemStore.subscribeDate(date, bump),
        ...itemStore.outline(date).map((row) => itemStore.subscribeItem(row.id, bump))
      ])
      return () => offs.forEach((off) => off())
    }, [dates, version])
    return version
  }

  return { useLooseEnds }
}
