import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { codeLines } from '../core/formatting'
import type { ItemStore } from '../core/itemStore'
import type { Row } from '../core/outline'
import type { Store } from '../core/store'
import type { ISODate, Item } from '../core/types'

/** Part of a store; re-renders only when that part changes, so select something stable. */
export function useStore<T, S>(store: Pick<Store<T>, 'get' | 'subscribe'>, selector: (state: T) => S): S {
  return useSyncExternalStore(store.subscribe, () => selector(store.get()))
}

/** Hooks that read an app's item store. */
export function itemHooks(itemStore: ItemStore) {
  /** One item; re-renders only when that item changes. */
  function useItem(id: string): Item | undefined {
    const subscribe = useCallback((listener: () => void) => itemStore.subscribeItem(id, listener), [id])
    return useSyncExternalStore(subscribe, () => itemStore.get(id))
  }

  /** A day's outline; re-renders when its structure changes. */
  function useOutline(date: ISODate): Row[] {
    const subscribe = useCallback((listener: () => void) => itemStore.subscribeDate(date, listener), [date])
    return useSyncExternalStore(subscribe, () => itemStore.outline(date))
  }

  /** The lines between ``` fences (`codeLines`), following edits to any of these lines. */
  function useCodeLines(rows: Row[]): Set<string> {
    const subscribe = useCallback(
      (listener: () => void) => {
        const offs = rows.map((row) => itemStore.subscribeItem(row.id, listener))
        return () => offs.forEach((off) => off())
      },
      [rows]
    )
    const ids = useMemo(() => rows.map((row) => row.id), [rows])
    // One string, so it compares equal while nothing changed.
    const found = useSyncExternalStore(subscribe, () => codeLines(ids, (id) => itemStore.get(id)?.text ?? '').join())
    return useMemo(() => new Set(found ? found.split(',') : []), [found])
  }

  return { useItem, useOutline, useCodeLines }
}
