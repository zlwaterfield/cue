import { findLinks } from './links'
import type { ItemType } from './types'

/**
 * Markdown inside a line: what a line that isn't being edited looks like. A line's text is
 * always the Markdown as written, so storage, sync, copy and export don't know about any of
 * this; only the editors do, which show the marks again while the caret is on the line.
 *
 * Every run remembers where in the text it came from, so a click on the formatted line can
 * put the caret at the same character in the source.
 *
 * It's the everyday part of Markdown: headings, quotes and dividers on a plain line, and
 * bold, italic, strikethrough, inline code and links on any. Anything else stays as typed.
 */

export type LineKind = 'text' | 'h1' | 'h2' | 'h3' | 'quote' | 'rule'

export interface RunStyle {
  bold?: boolean
  italic?: boolean
  strike?: boolean
  code?: boolean
  href?: string
}

export interface Run extends RunStyle {
  text: string
  /** Where `text` starts in the line as written. It runs on from there unbroken. */
  start: number
}

export interface FormattedLine {
  kind: LineKind
  runs: Run[]
}

/** Longer lines are shown as typed: parsing one on every change would be felt. */
const MAX_LENGTH = 10_000

const HEADING_RE = /^(#{1,6})[ \t]+(?=\S)/
const QUOTE_RE = /^>[ \t]+(?=\S)/
const RULE_RE = /^(?:-{3,}|\*{3,}|_{3,})\s*$/

/** What a whole line is, and where its content starts. Only a plain line is more than text. */
function blockOf(text: string, type: ItemType): { kind: LineKind; from: number } {
  if (type !== 'text') return { kind: 'text', from: 0 }
  const heading = HEADING_RE.exec(text)
  if (heading) return { kind: (['h1', 'h2', 'h3'] as const)[Math.min(heading[1].length, 3) - 1], from: heading[0].length }
  const quote = QUOTE_RE.exec(text)
  if (quote) return { kind: 'quote', from: quote[0].length }
  return { kind: RULE_RE.test(text) ? 'rule' : 'text', from: 0 }
}

export function lineKind(text: string, type: ItemType): LineKind {
  return blockOf(text, type).kind
}

/** The line as it reads, or null if that's just how it's written. */
export function formatLine(text: string, type: ItemType): FormattedLine | null {
  if (text.length > MAX_LENGTH) return null
  const { kind, from } = blockOf(text, type)
  if (kind === 'rule') return { kind, runs: [] }
  if (kind === 'text' && !/[*_~`[]/.test(text)) return null
  const runs = inline(text, from, text.length)
  const styled = runs.some((r) => r.bold || r.italic || r.strike || r.code || (r.href && !r.bare))
  if (kind === 'text' && !styled) return null
  return { kind, runs: runs.map(({ bare: _bare, ...run }) => run) }
}

/** A line's words without its marks, for where it's used as a name. */
export function plainText(text: string): string {
  const line = formatLine(text, 'text')
  return (line?.runs.map((r) => r.text).join('') || text).trim()
}

/** Where in the line as written the `count`th shown character is. */
export function sourceOffset(line: FormattedLine, text: string, count: number): number {
  let left = count
  for (const run of line.runs) {
    if (left < run.text.length || (left === run.text.length && run !== line.runs[line.runs.length - 1])) return run.start + left
    left -= run.text.length
  }
  // The end of the line, past any closing marks.
  return text.length
}

/**
 * The lines from a ``` to the ``` that closes it, both included. They're code, where a `#` or
 * a `*` isn't Markdown, so they're shown as typed. A fence that never closes changes nothing.
 */
export function codeLines(ids: string[], textOf: (id: string) => string): string[] {
  const out: string[] = []
  let open = -1
  ids.forEach((id, i) => {
    const text = textOf(id)
    if (!text.startsWith('```')) return
    if (open === -1) {
      if (!text.slice(3).includes('`')) open = i
    } else if (/^```\s*$/.test(text)) {
      out.push(...ids.slice(open, i + 1))
      open = -1
    }
  })
  return out
}

export type Mark = '**' | '*'

/** Put marks around the selection, or take them off if they're there. */
export function toggleMark(text: string, start: number, end: number, mark: Mark): { text: string; start: number; end: number } {
  // Marks hug the words: "**word **" isn't bold.
  while (start < end && /\s/.test(text[start])) start++
  while (end > start && /\s/.test(text[end - 1])) end--
  const before = /\**$/.exec(text.slice(0, start))![0].length
  const after = /^\**/.exec(text.slice(end))![0].length
  // One star is italic, two bold, three both.
  const marked = mark === '**' ? Math.min(before, after) >= 2 : before % 2 === 1 && after % 2 === 1
  const size = mark.length
  if (marked) return { text: text.slice(0, start - size) + text.slice(start, end) + text.slice(end + size), start: start - size, end: end - size }
  return { text: text.slice(0, start) + mark + text.slice(start, end) + mark + text.slice(end), start: start + size, end: end + size }
}

/* ------------------------------------------------------------------- Parsing */

interface Node extends Run {
  /** A link written as its address, which every line already shows as one. */
  bare?: boolean
  /** A run of `*`, `_` or `~~` that may yet turn out to be a mark. */
  delim?: { ch: string; size: number; opens: boolean; closes: boolean }
}

const CODE_RE = /(`+)(?!`)([\s\S]*?[^`])\1(?!`)/y
const LINK_RE = /\[((?:\\.|[^\\[\]])+)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)(?:\s+"[^"]*")?\)/iy
const ESCAPE_RE = /\\[*_~`[\]#>]/y
const DELIM_RE = /\*+|_+|~+/y
const SPACE_RE = /^$|\s/
const PUNCTUATION_RE = /[\p{P}\p{S}]/u

function at(re: RegExp, text: string, index: number): RegExpExecArray | null {
  re.lastIndex = index
  return re.exec(text)
}

function inline(text: string, from: number, to: number, link?: string): Node[] {
  const nodes: Node[] = []
  const links = link ? [] : findLinks(text)
  let literal = from
  const push = (end: number, next: number, ...found: Node[]): void => {
    if (end > literal) nodes.push({ text: text.slice(literal, end), start: literal })
    nodes.push(...found)
    literal = next
  }
  let i = from
  while (i < to) {
    let m: RegExpExecArray | null = null
    const ch = text[i]
    if (ch === '`') {
      m = at(CODE_RE, text, i)
      if (m && i + m[0].length <= to) push(i, i + m[0].length, { text: m[2], start: i + m[1].length, code: true })
      else {
        // Marks with nothing to close them are only characters, all of them.
        while (i < to && text[i] === '`') i++
        continue
      }
    } else if (ch === '\\' && (m = at(ESCAPE_RE, text, i)) && i + 2 <= to) {
      push(i, i + 1)
      i += 2
      continue
    } else if (ch === '!' && text[i + 1] === '[' && (m = at(LINK_RE, text, i + 1))) {
      // An image. Lines don't show pictures, so it stays as typed.
      i += m[0].length + 1
      continue
    } else if (ch === '[' && !link && (m = at(LINK_RE, text, i))) {
      const label = i + 1
      push(i, i + m[0].length, ...inline(text, label, label + m[1].length, m[2]).map((n) => ({ ...n, href: m![2] })))
    } else if (ch === '*' || ch === '_' || ch === '~') {
      m = at(DELIM_RE, text, i)!
      const size = Math.min(m[0].length, to - i)
      if (ch !== '~' || size === 2) push(i, i + size, { text: m[0].slice(0, size), start: i, delim: { ch, size, ...sides(text, i, size, ch, from, to) } })
      i += size
      continue
    } else {
      const found = links.find((l) => l.start === i)
      if (found) {
        // A mark right after an address closes something; it isn't part of it.
        const address = text.slice(i, found.end).replace(/[*_~`]+$/, '')
        push(i, i + address.length, { text: address, start: i, href: found.url.slice(0, found.url.length - (found.end - i - address.length)), bare: true })
        i += address.length
        continue
      }
      i++
      continue
    }
    i += m![0].length
  }
  push(to, to)
  return joined(emphasize(nodes))
}

/** Whether marks can open or close here: they sit against a word on the inside. */
function sides(text: string, start: number, size: number, ch: string, from: number, to: number): { opens: boolean; closes: boolean } {
  const before = start > from ? text[start - 1] : ''
  const after = start + size < to ? text[start + size] : ''
  const spaceBefore = SPACE_RE.test(before)
  const spaceAfter = SPACE_RE.test(after)
  const markBefore = PUNCTUATION_RE.test(before)
  const markAfter = PUNCTUATION_RE.test(after)
  const left = !spaceAfter && (!markAfter || spaceBefore || markBefore)
  const right = !spaceBefore && (!markBefore || spaceAfter || markAfter)
  // snake_case and __init__.py aren't emphasis (CommonMark would have the second in bold).
  if (ch === '_' && /^\.\w/.test(text.slice(start + size, start + size + 2))) return { opens: false, closes: false }
  if (ch === '_') return { opens: left && (!right || markBefore), closes: right && (!left || markAfter) }
  return { opens: left, closes: right }
}

/** Pair the marks up, CommonMark's way: each closing run with the nearest that opens. */
function emphasize(nodes: Node[]): Node[] {
  for (let c = 0; c < nodes.length; c++) {
    const closer = nodes[c]
    while (closer.delim?.closes && closer.text) {
      const { ch, size, opens } = closer.delim
      let o = c - 1
      for (; o >= 0; o--) {
        const d = nodes[o].delim
        if (!d || d.ch !== ch || !d.opens || !nodes[o].text) continue
        const clash = (d.closes || opens) && (d.size + size) % 3 === 0 && (d.size % 3 !== 0 || size % 3 !== 0)
        if (ch === '~' || !clash) break
      }
      if (o < 0) break
      const opener = nodes[o]
      const used = opener.text.length >= 2 && closer.text.length >= 2 ? 2 : 1
      const style: RunStyle = ch === '~' ? { strike: true } : used === 2 ? { bold: true } : { italic: true }
      for (let i = o + 1; i < c; i++) {
        Object.assign(nodes[i], style)
        delete nodes[i].delim
      }
      opener.text = opener.text.slice(used)
      closer.text = closer.text.slice(used)
      closer.start += used
    }
  }
  return nodes
}

const STYLES = ['bold', 'italic', 'strike', 'code', 'href', 'bare'] as const

/** Drop used-up marks, and join what reads the same and is written side by side. */
function joined(nodes: Node[]): Node[] {
  const out: Node[] = []
  for (const { delim: _, ...node } of nodes) {
    if (!node.text) continue
    const last = out[out.length - 1]
    if (last && last.start + last.text.length === node.start && STYLES.every((s) => last[s] === node[s])) last.text += node.text
    else out.push(node)
  }
  return out
}
