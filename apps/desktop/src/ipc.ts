import type { CueBridge, Item, SyncState, UpdateState } from '@shared/types'

/**
 * What the window and the main process say to each other, by channel. The preload script
 * calls these and the main process answers them, both checked against this one list, so a
 * channel can't be renamed, forgotten or given the wrong arguments on one side only.
 */

/** Calls the window waits for an answer to. */
export interface Calls {
  'items:load': CueBridge['loadDates']
  'items:save': CueBridge['saveItems']
  'items:search': CueBridge['search']
  'items:dates': CueBridge['datesWithItems']
  'items:openTodoDates': CueBridge['datesWithOpenTodos']
  'settings:get': CueBridge['getSettings']
  'settings:set': CueBridge['setSettings']
  'export:markdown': CueBridge['exportMarkdown']
  'export:json': CueBridge['exportJSON']
  'import:json': CueBridge['importJSON']
  'app:revealData': CueBridge['revealDataFolder']
  'clipboard:write': CueBridge['clipboardWrite']
  'clipboard:read': CueBridge['clipboardRead']
  'shell:openExternal': CueBridge['openExternal']
  'links:preview': CueBridge['linkPreview']
  'links:list': CueBridge['links']
  'sync:state': CueBridge['sync']['getState']
  'sync:sendCode': CueBridge['sync']['sendCode']
  'sync:verifyCode': CueBridge['sync']['verifyCode']
  'sync:signInWithApple': CueBridge['sync']['signInWithApple']
  'sync:cancelSignIn': () => Promise<void>
  'sync:now': CueBridge['sync']['syncNow']
  'sync:signOut': CueBridge['sync']['signOut']
  'sync:deleteAccount': CueBridge['sync']['deleteAccount']
  'updates:state': CueBridge['updates']['getState']
  'updates:check': CueBridge['updates']['check']
  'updates:install': () => Promise<void>
}

/** The main process's side of `Calls`: the same arguments, answered at once or later. */
export type CallHandlers = {
  [C in keyof Calls]: (...args: Parameters<Calls[C]>) => Awaited<ReturnType<Calls[C]>> | ReturnType<Calls[C]>
}

/** What the main process tells every window. */
export interface Broadcasts {
  'items:changed': Item[]
  'links:preview': Parameters<Parameters<CueBridge['onLinkPreview']>[0]>[0]
  'sync:state': SyncState
  'updates:state': UpdateState
  /** A command's id, from the menu. */
  command: string
}

/** The save that blocks the window while it closes. */
export const SAVE_SYNC = 'items:saveSync'
/** The first screen is ready for typing. Nothing answers. */
export const INTERACTIVE = 'app:interactive'
