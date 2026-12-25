import { describe, expect, it } from 'vitest'
import { fold, foldWithMap, isEmailAddress, matchRanges, searchTerms } from '@shared/text'

describe('isEmailAddress', () => {
  it('accepts anything that could be an address', () => {
    for (const text of ['me@example.com', ' me@example.com ', 'first.last+cue@mail.example.co.uk']) expect(isEmailAddress(text)).toBe(true)
  })

  it('catches what can’t be, without asking the server', () => {
    const invalid = ['', 'me', 'not-an-email', 'me@example', 'a@b', '@example.com', 'me@.com', 'me@example.', 'me @example.com', 'me@exa mple.com', 'me@@example.com']
    for (const text of invalid) expect(isEmailAddress(text)).toBe(false)
  })
})

describe('fold', () => {
  it('gives plain text, which skips the character map, the same answer as the map does', () => {
    for (const text of ['', 'Plan Q3 REVIEW', '[x] a_b @{Z}`', 'tab\there\nand\x7f']) expect(fold(text)).toBe(foldWithMap(text).folded)
  })

  it('still ignores accents and case', () => {
    expect(fold('Café ÉCLAIR')).toBe('cafe eclair')
  })
})

describe('matchRanges', () => {
  const matches = (text: string, query: string): string[] => matchRanges(text, searchTerms(query)).map(([from, to]) => text.slice(from, to))

  it('finds each match, up to the end of the line, with or without accents', () => {
    expect(matches('Call the Cafe, then CALL', 'call cafe')).toEqual(['Call', 'Cafe', 'CALL'])
    expect(matches('Call the Café, then CALL', 'call cafe')).toEqual(['Call', 'Café', 'CALL'])
  })

  it('stays in place after a character that folds to a different length', () => {
    expect(matches('İstanbul 🛫 trip', 'trip')).toEqual(['trip'])
  })
})
