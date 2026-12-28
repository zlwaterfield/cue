import { describe, expect, it } from 'vitest'
import { codeLines, formatLine, lineKind, plainText, sourceOffset, splitPoint, toggleMark } from '@shared/formatting'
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
    expect(read('**See** https://e.com/user_')).toBe('See:b| https://e.com/user_'.replace(' https', ' |https') + '<https://e.com/user_>')
    expect(read('_see https://e.com/user_')).toBe('see :i|https://e.com/user:i<https://e.com/user>')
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
    expect(toggle('a **||**', '**')).toBe('a ||')
  })

  it('goes by the words when the marks are selected too', () => {
    expect(toggle('|**word**|', '**')).toBe('|word|')
    expect(toggle('|*word*|', '*')).toBe('|word|')
    expect(toggle('|***word***|', '**')).toBe('*|word|*')
    expect(toggle('|# Title|', '**')).toBe('# **|Title|**')
    expect(toggle('|[a](https://e.com)|', '**')).toBe('[**|a|**](https://e.com)')
    expect(toggle('|`x`|', '**')).toBe('**|`x`|**')
    expect(toggle('**|`x`|**', '**')).toBe('|`x`|')
  })

  it('takes part of a bold stretch out, and joins stretches into one', () => {
    expect(toggle('**|a|bc**', '**')).toBe('|a|**bc**')
    expect(toggle('**a|b|c**', '**')).toBe('**a**|b|**c**')
    expect(toggle('**one |two| three**', '**')).toBe('**one** |two| **three**')
    expect(toggle('|**a** b **c**|', '**')).toBe('**|a b c|**')
    expect(toggle('**a|b** c|', '**')).toBe('**|ab c|**')
  })

  it('steps out of bold at its end, and takes it off from inside', () => {
    expect(toggle('**abc||**', '**')).toBe('**abc**||')
    expect(toggle('***abc||***', '**')).toBe('***abc**||*')
    expect(toggle('**a||bc**', '**')).toBe('a||bc')
  })

  it('marks a link as a whole with what is beside it', () => {
    expect(toggle('|[map](https://e.com) and| docs', '**')).toBe('**[|map](https://e.com) and|** docs')
    expect(toggle('see |a [m|ap](https://e.com)', '**')).toBe('see **|a [map](https://e.com)|**')
    expect(toggle('**|[map](https://e.com) and|** docs', '**')).toBe('[|map](https://e.com) and| docs')
    expect(toggle('**[|map|](https://e.com) and** docs', '**')).toBe('[|map|](https://e.com) **and** docs')
  })

  it('marks all of another style it starts or ends in', () => {
    expect(toggle('__o|ne__ two|', '*')).toBe('*|__one__ two|*')
    expect(toggle('*a **b |c** d|*', '*')).toBe('*a* |**b c** d|')
  })

  it('keeps the other style on when one is stepped out of', () => {
    expect(toggle('***abc||***', '*')).toBe('***abc*||**')
    expect(toggle('**_abc||_**', '**')).toBe('_**abc**||_')
    expect(toggle('**~~abc||~~**', '**')).toBe('~~**abc**||~~')
    expect(formatLine('***abc* def**', 'text')?.runs.map((r) => [r.text, !!r.bold, !!r.italic])).toEqual([['abc', true, true], [' def', true, false]])
  })

  it('never leaves stray marks', () => {
    const samples = ['one two', '**one** two', 'a *b **c** d* e', '***x*** y', '# Big *day*', '`a b` c', '~~a **b**~~', 'see https://e.com/a_b_ ok', '[a *b*](https://e.com) c']
    for (const text of samples) {
      const shown = (s: string): string => formatLine(s, 'text')?.runs.map((r) => r.text).join('') ?? s
      for (const mark of ['**', '*'] as const) {
        for (let i = 0; i < text.length; i++) {
          for (let j = i + 1; j <= text.length; j++) {
            const on = toggleMark(text, i, j, mark)
            if (/[a-z]/.test(text.slice(i, j)) && !/https/.test(text)) expect(on.text, `${text} ${i}-${j} ${mark}`).not.toBe(text)
            expect(shown(on.text), `${text} ${i}-${j} ${mark}`).toBe(shown(text))
            const off = toggleMark(on.text, on.start, on.end, mark)
            expect(shown(off.text), `${text} ${i}-${j} ${mark} twice`).toBe(shown(text))
          }
        }
      }
    }
  })

  it('splits a line after its closing marks', () => {
    expect(splitPoint('**abc**', 5, 'text')).toEqual({ text: '**abc**', at: 7 })
    expect(splitPoint('a ***b***', 6, 'text')).toEqual({ text: 'a ***b***', at: 9 })
    expect(splitPoint('**ab** c', 4, 'text')).toEqual({ text: '**ab** c', at: 4 })
    expect(splitPoint('a ****', 4, 'text')).toEqual({ text: 'a ', at: 2 })
    expect(splitPoint('**[map](https://exam.com)**', 16, 'text').at).toBe(16)
    expect(splitPoint('**[map](https://exam.com)**', 25, 'text').at).toBe(27)
    expect(splitPoint('******', 3, 'text')).toEqual({ text: '******', at: 3 })
    expect(splitPoint('2 * 3', 3, 'text')).toEqual({ text: '2 * 3', at: 3 })
  })
})
