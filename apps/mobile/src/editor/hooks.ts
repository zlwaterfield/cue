import { itemHooks, useStore } from '@shared-react/hooks'
import { diffDays } from '@shared/dates'
import type { ISODate } from '@shared/types'
import { itemStore, sync } from '../core/app'
import type { SyncStatus } from '../core/sync'
import { ui } from '../core/ui'

export const { useItem, useOutline, useCodeLines } = itemHooks(itemStore)

/**
 * A day's notes may still be on their way: the first download onto this phone hasn't
 * finished, and it brings today ± 7 days first.
 */
export function arriving(status: SyncStatus, date: ISODate, today: ISODate): boolean {
  return status.downloading && !(status.recent && Math.abs(diffDays(today, date)) <= 7)
}

export function useArriving(date: ISODate): boolean {
  const today = useStore(ui, (s) => s.today)
  return useStore(sync.state, (s) => arriving(s, date, today))
}
