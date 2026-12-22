import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { CueBridge } from '@shared/types'
import { INTERACTIVE, SAVE_SYNC, type Broadcasts, type Calls } from '../ipc'

/** The only surface the renderer has to the system: typed, narrow, no Node access. */

function call<C extends keyof Calls>(channel: C, ...args: Parameters<Calls[C]>): ReturnType<Calls[C]> {
  return ipcRenderer.invoke(channel, ...args) as ReturnType<Calls[C]>
}

function subscribe<C extends keyof Broadcasts>(channel: C, callback: (payload: Broadcasts[C]) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: Broadcasts[C]): void => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const bridge: CueBridge = {
  platform: process.platform,
  loadDates: (dates) => call('items:load', dates),
  saveItems: (items) => call('items:save', items),
  saveItemsSync: (items) => {
    ipcRenderer.sendSync(SAVE_SYNC, items)
  },
  search: (query, limit) => call('items:search', query, limit),
  datesWithItems: (from, to) => call('items:dates', from, to),
  datesWithOpenTodos: (from, to) => call('items:openTodoDates', from, to),
  getSettings: () => call('settings:get'),
  setSettings: (patch) => call('settings:set', patch),
  exportMarkdown: () => call('export:markdown'),
  exportJSON: () => call('export:json'),
  importJSON: () => call('import:json'),
  revealDataFolder: () => call('app:revealData'),
  clipboardWrite: (text) => call('clipboard:write', text),
  clipboardRead: () => call('clipboard:read'),
  openExternal: (url) => call('shell:openExternal', url),
  linkPreview: (url) => call('links:preview', url),
  onLinkPreview: (callback) => subscribe('links:preview', callback),
  links: (query, limit) => call('links:list', query, limit),
  markInteractive: () => ipcRenderer.send(INTERACTIVE),
  onCommand: (callback) => subscribe('command', callback),
  onItemsChanged: (callback) => subscribe('items:changed', callback),
  sync: {
    getState: () => call('sync:state'),
    onState: (callback) => subscribe('sync:state', callback),
    sendCode: (email) => call('sync:sendCode', email),
    verifyCode: (email, code) => call('sync:verifyCode', email, code),
    signInWithApple: () => call('sync:signInWithApple'),
    cancelSignIn: () => void call('sync:cancelSignIn'),
    syncNow: () => call('sync:now'),
    signOut: () => call('sync:signOut'),
    deleteAccount: () => call('sync:deleteAccount')
  },
  updates: {
    getState: () => call('updates:state'),
    onState: (callback) => subscribe('updates:state', callback),
    check: () => call('updates:check'),
    install: () => void call('updates:install')
  }
}

contextBridge.exposeInMainWorld('cue', bridge)
