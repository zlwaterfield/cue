import { describe, expect, it } from 'vitest'
import { COMMANDS, shortcutKeys } from '@shared/commands'

describe('shortcutKeys', () => {
  it('writes keys as a Mac does, in its order', () => {
    expect(shortcutKeys('Mod+Alt+Backspace')).toEqual(['⌥', '⌘', '⌫'])
    expect(shortcutKeys('Mod+Shift+M')).toEqual(['⇧', '⌘', 'M'])
    expect(shortcutKeys('Escape')).toEqual(['esc'])
  })

  it('spells them out for Windows and Linux', () => {
    expect(shortcutKeys('Mod+Alt+Backspace', false)).toEqual(['Ctrl', 'Alt', 'Backspace'])
    expect(shortcutKeys('Mod+Shift+M', false)).toEqual(['Ctrl', 'Shift', 'M'])
    expect(shortcutKeys('Alt+ArrowUp', false)).toEqual(['Alt', '↑'])
    expect(shortcutKeys('Escape', false)).toEqual(['Esc'])
    for (const { shortcut } of COMMANDS) if (shortcut) expect(shortcutKeys(shortcut, false).join('')).not.toMatch(/[⌘⇧⌥⌃⌫⌦↩⇥]/)
  })
})
