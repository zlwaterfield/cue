import { COMMANDS, shortcutKeys, type CommandMeta } from '@shared/commands'
import { isDesktop } from '../data/backend'

/** Keyboard shortcut matching against the shared command list. */

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform) || navigator.userAgent.includes('Mac')

/** The commands this app offers, with the shortcuts that reach it: a browser has fewer of both. */
export const commands: CommandMeta[] = isDesktop
  ? COMMANDS
  : COMMANDS.filter((c) => !c.macOnly).map((c) => (c.browserKeeps ? { ...c, shortcut: undefined } : c))

/** The keycaps to show for a shortcut. The Mac app's are always a Mac's. */
export const keycaps = (shortcut: string): string[] => shortcutKeys(shortcut, isDesktop || isMac)

/** A command's shortcut on one line, ⇧⌘C or Ctrl+Shift+C, or '' if it has none here. */
export function keysOf(id: string): string {
  const shortcut = commands.find((c) => c.id === id)?.shortcut
  return shortcut ? keycaps(shortcut).join(isDesktop || isMac ? '' : '+') : ''
}

/** A button's tooltip: what it does, then the command's shortcut. */
export const withKeys = (label: string, id: string): string => `${label}  ${keysOf(id)}`.trimEnd()

/** ⌘ on a Mac, Ctrl elsewhere. */
export const hasMod = (e: { metaKey: boolean; ctrlKey: boolean }): boolean => (isMac ? e.metaKey : e.ctrlKey)

interface Parsed {
  key: string
  mod: boolean
  shift: boolean
  alt: boolean
  ctrl: boolean
}

function parse(shortcut: string): Parsed {
  const parts = shortcut.split('+')
  const key = parts.pop()!
  return {
    key: key.length === 1 ? key.toLowerCase() : key,
    mod: parts.includes('Mod'),
    shift: parts.includes('Shift'),
    alt: parts.includes('Alt'),
    ctrl: parts.includes('Ctrl')
  }
}

const CODE_KEYS: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Slash: '/',
  Comma: ','
}

export function eventKey(e: KeyboardEvent | React.KeyboardEvent): string {
  if (e.key.length === 1) {
    // ⌥ changes the produced character on macOS; fall back to the physical key then.
    // Otherwise follow the layout, like native macOS shortcuts do.
    if (e.altKey) {
      if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3).toLowerCase()
      if (/^Digit\d$/.test(e.code)) return e.code.slice(5)
      if (e.code in CODE_KEYS) return CODE_KEYS[e.code]
    }
    if (/^Digit\d$/.test(e.code) && e.shiftKey) return e.code.slice(5)
    return e.key.toLowerCase()
  }
  return e.key
}

export function matches(e: KeyboardEvent | React.KeyboardEvent, shortcut: string): boolean {
  const p = parse(shortcut)
  const ctrl = isMac ? e.ctrlKey : false
  return eventKey(e) === p.key && hasMod(e) === p.mod && e.shiftKey === p.shift && e.altKey === p.alt && ctrl === p.ctrl
}

const BINDINGS = commands.filter((c) => c.shortcut).map((c) => ({ id: c.id, shortcut: c.shortcut! }))
// What Redo is everywhere but the Mac, as well as Ctrl+Shift+Z.
if (!isMac) BINDINGS.push({ id: 'edit.redo', shortcut: 'Mod+Y' })

/** The command bound to this key event, if any (⌘-based shortcuts only). */
export function commandFor(e: KeyboardEvent | React.KeyboardEvent): string | null {
  if (!hasMod(e)) return null
  for (const binding of BINDINGS) if (matches(e, binding.shortcut)) return binding.id
  return null
}
