import { describe, expect, it } from 'vitest'
import { codeLines, formatLine, lineKind, plainText, sourceOffset, toggleMark } from '@shared/formatting'
import type { ItemType } from '@shared/types'

/** Runs as "text" or "text:styles", so a line's whole reading fits on one line. */
function read(text: string, type: ItemType = 'text'): string {
  const line = formatLine(text, type)
  if (!line) return 'as typed'
  // Every run is a piece of the source, exactly where it says it is.
  for (const run of line.runs) expect(text.slice(run.start, run.start + run.text.length)).toBe(run.text)
  const runs = line.runs.map((r) => {
    const styles = (['bold', 'italic', 'strike', 'code'] as const).filter((s) => r[s]).map((s) => s[0])
    return r.text + (styles.length ? `:${styles.join('')}` : '') + (r.href ? `<${r.href}>` : '')
  })
  return (line.kind === 'text' ? '' : `${line.kind}| `) + runs.join('|')
}

describe('Markdown in a line', () => {
  it('reads bold, italic, strikethrough and code', () => {
    expect(read('a **bold** b')).toBe('a |bold:b| b')
    expect(read('*it* and _it_')).toBe('it:i| and |it:i')
    expect(read('***both*** ~~gone~~ `x * y`')).toBe('both:bi| |gone:s| |x * y:c')
    expect(read('**bold *and italic* too**')).toBe('bold :b|and italic:bi| too:b')
    expect(read('__bold__')).toBe('bold:b')
    expect(read('**bold**', 'todo')).toBe('bold:b')
  })

  it('leaves ordinary writing alone', () => {
    const lines = ['2 * 3 * 4', 'snake_case_name', '__init__.py', '**open', 'a ~ b ~ c', 'about ~5~ people', '``', '[x](not a link)', '[] later', '\\*literal\\*', '#tag', '#', '# ', '>5 people', '--', 'C:\\_tmp', '']
    for (const line of lines) expect(read(line), line).toBe('as typed')
  })

  it('reads headings, quotes and dividers on plain lines only', () => {
    expect(read('# One')).toBe('h1| One')
    expect(read('## **Two**')).toBe('h2| Two:b')
    expect(read('##### Five')).toBe('h3| Five')
    expect(read('> said *so*')).toBe('quote| said |so:i')
    expect(read('---')).toBe('rule| ')
    expect(read('***')).toBe('rule| ')
    expect(read('# of guests', 'todo')).toBe('as typed')
    expect(lineKind('# of guests', 'bullet')).toBe('text')
  })

  it('reads links by their words, and only web links', () => {
    expect(read('see [the *guide*](https://a.com/x_(y)) now')).toBe('see |the <https://a.com/x_(y)>|guide:i<https://a.com/x_(y)>| now')
    expect(read('[x](javascript:alert(1))')).toBe('as typed')
    // An address is underlined on every line already, so alone it's nothing new.
    expect(read('see https://a.com/b_c_d')).toBe('as typed')
    expect(read('**https://a.com** b')).toBe('https://a.com:b<https://a.com>| b')
    expect(read('![alt](https://a.com/i.png)')).toBe('as typed')
  })

  it('finds the character that was clicked in the line as written', () => {
    const text = '## a **bold** `c`'
    const line = formatLine(text, 'text')!
    expect(text.slice(sourceOffset(line, text, 0))).toBe('a **bold** `c`')
    expect(text.slice(sourceOffset(line, text, 4))).toBe('ld** `c`')
    expect(text.slice(sourceOffset(line, text, 6))).toBe('** `c`')
    expect(sourceOffset(line, text, 8)).toBe(text.length)
    expect(sourceOffset(line, text, Infinity)).toBe(text.length)
  })

  it('stays quick on a line of nothing but marks', () => {
    const at = performance.now()
    for (const s of ['*a ', 'a* ', '_a*', '`a ', '[a']) formatLine(s.repeat(5000).slice(0, 10_000), 'text')
    expect(performance.now() - at).toBeLessThan(2000)
  })

  it('knows which lines are code', () => {
    const page = ['# a', '```sh', '# not a heading', '```', 'b', '```', 'never closed']
    expect(codeLines(page.map((_, i) => String(i)), (id) => page[Number(id)])).toEqual(['1', '2', '3'])
  })

  it('names a note without its marks', () => {
    expect(plainText('# Main **Title** ')).toBe('Main Title')
    expect(plainText('  Books ')).toBe('Books')
    expect(plainText('---')).toBe('---')
  })
})

describe('Bold and italic', () => {
  const toggle = (marked: string, mark: '**' | '*'): string => {
    const [a, b, c] = marked.split('|')
    const r = toggleMark(a + b + c, a.length, a.length + b.length, mark)
    return `${r.text.slice(0, r.start)}|${r.text.slice(r.start, r.end)}|${r.text.slice(r.end)}`
  }

  it('goes on, comes off, and leaves the other alone', () => {
    expect(toggle('a |word| b', '**')).toBe('a **|word|** b')
    expect(toggle('a **|word|** b', '**')).toBe('a |word| b')
    expect(toggle('**|word|**', '*')).toBe('***|word|***')
    expect(toggle('***|word|***', '*')).toBe('**|word|**')
    expect(toggle('a| word |b', '**')).toBe('a **|word|** b')
    expect(toggle('a ||', '**')).toBe('a **||**')
  })
})
