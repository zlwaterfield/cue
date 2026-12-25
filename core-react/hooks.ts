import { useCallback, useSyncExternalStore } from 'react'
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

  return { useItem, useOutline }
}
