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
// Four stars are ⌘B with nothing typed yet, not a divider.
const RULE_RE = /^(?:-{3,}|\*{3}|\*{5,}|_{3,})\s*$/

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
  const { nodes: runs } = inline(text, from, text.length)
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

interface Edit {
  text: string
  start: number
  end: number
}

/**
 * Bold or italic, on or off, for the selection. It goes by what the line shows: off if all
 * the selected words have the style already, however much of the marks around them is
 * selected too, and on for all of them otherwise. With nothing selected, it's for what's
 * typed next, or, inside words with the style, takes it off them.
 */
export function toggleMark(text: string, start: number, end: number, mark: Mark, type: ItemType = 'text'): Edit {
  const style = mark === '**' ? 'bold' : 'italic'
  const size = mark.length
  const { nodes, spans, links } = read(text, type)
  const mine = spans.filter((s) => s.style === style)
  const shown = Array.from<Node | undefined>({ length: text.length })
  for (const node of nodes) shown.fill(node, node.start, node.start + node.text.length)
  const hidden = (from: number, to: number): boolean => !shown.slice(from, to).some(Boolean)

  if (start === end) {
    const at = start
    const before = /\**$/.exec(text.slice(0, at))![0].length
    const after = /^\**/.exec(text.slice(at))![0].length
    const span = mine.find((s) => at >= s.from && at <= s.to)
    if (span) {
      // At the end of the words, the marks are stepped over: what's typed next goes without.
      if (hidden(at, span.to) && at > span.from) {
        // Other styles just inside it carry on, so its marks go inside theirs: "***a|***"
        // out of italic is "***a*|**", and "**_a|_**" out of bold is "_**a**|_".
        const inner = spans.filter((s) => s !== span && s.from >= span.from && s.to >= at && s.to <= span.to && hidden(span.from, s.from))
        const from = Math.max(span.from, ...inner.map((s) => s.from))
        const to = Math.min(span.to, ...inner.map((s) => s.to))
        const [open, close] = [text.slice(span.from - size, span.from), text.slice(span.to, span.to + size)]
        const swapped = text.slice(0, span.from - size) + text.slice(span.from, from) + open + text.slice(from, to) + close + text.slice(to, span.to) + text.slice(span.to + size)
        if (words(read(swapped, type).nodes) === words(nodes)) return { text: swapped, start: to + size, end: to + size }
        return { text, start: span.to + size, end: span.to + size }
      }
      const off = splice(text, [cut(span.from - size, size), cut(span.to, size)])
      return { text: off, start: at - size, end: at - size }
    }
    // Pressed twice, with nothing typed between.
    const empty = mark === '**' ? Math.min(before, after) >= 2 : before % 2 === 1 && after % 2 === 1
    if (empty) return { text: text.slice(0, at - size) + text.slice(at + size), start: at - size, end: at - size }
    return { text: text.slice(0, at) + mark + mark + text.slice(at), start: at + size, end: at + size }
  }

  const asIs = { text, start, end }
  // Marks hug the words ("**word **" isn't bold), inside any marks that are already there.
  const skip = (i: number): boolean => /\s/.test(text[i]) || (nodes.length > 0 && !shown[i])
  while (start < end && skip(start)) start++
  while (end > start && skip(end - 1)) end--
  if (start === end) return asIs
  // Inside backticks a star is only a star, so code is marked as a whole.
  const ticks = (node: Node): number => /`*$/.exec(text.slice(0, node.start))![0].length
  const first = shown[start]
  const last = shown[end - 1]
  if (first?.code) start = first.start - ticks(first)
  if (last?.code) end = last.start + last.text.length + ticks(last)

  const chosen = { start, end }
  // Marks can't go from inside a link or another style to outside it, so then all of it is marked.
  const units = [...links, ...spans.filter((s) => s.style !== style).map((s) => outside(s))]
  for (let settled = false; !settled; ) {
    settled = true
    for (const { from, to } of units) {
      if (start >= to || end <= from || (start <= from && end >= to)) continue
      const around = mine.some((s) => s.from <= from && s.to >= to)
      if (!around && start >= from && end <= to) continue
      start = Math.min(start, from)
      end = Math.max(end, to)
      settled = false
    }
  }

  const touched = mine.filter((s) => s.from < end && s.to > start)
  let on = false
  for (let i = start; i < end && !on; i++) on = !!shown[i] && !/\s/.test(text[i]) && !shown[i]![style]

  const edits: Splice[] = []
  if (on) {
    // One pair around everything, in place of any inside it.
    for (const s of touched) {
      edits.push(cut(s.from - size, size), cut(s.to, size))
      start = Math.min(start, s.from)
      end = Math.max(end, s.to)
    }
    edits.push({ at: start, remove: 0, insert: mark }, { at: end, remove: 0, insert: mark })
  } else {
    // What's left of each pair on either side of the selection keeps its own.
    for (const s of touched) {
      const left = s.from + text.slice(s.from, Math.max(start, s.from)).trimEnd().length
      const right = s.to - text.slice(Math.min(end, s.to), s.to).trimStart().length
      if (hidden(s.from, left)) edits.push(cut(s.from - size, size))
      else edits.push({ at: left, remove: 0, insert: mark })
      if (hidden(right, s.to)) edits.push(cut(s.to, size))
      else edits.push({ at: right, remove: 0, insert: mark })
    }
  }
  const next = splice(text, edits)
  // Some places can't be marked. Better nothing than stray stars.
  if (words(read(next, type).nodes) !== words(nodes)) return asIs
  // The same words stay selected, and any marked with them: move with whatever changed before.
  if (hidden(start, chosen.start)) start = chosen.start
  if (hidden(chosen.end, end)) end = chosen.end
  const moved = (at: number, inclusive: boolean): number =>
    edits.reduce((to, e) => (e.at < at || (inclusive && e.at === at) ? to + e.insert.length - e.remove : to), at)
  return { text: next, start: moved(start, true), end: moved(end, false) }
}

/**
 * Where Return splits a line: with only closing marks left after the caret, after them, so
 * the words before keep their style and the marks don't start the next line. Marks with
 * nothing between them yet (⌘B, then Return) are dropped. Not for lines of code.
 */
export function splitPoint(text: string, at: number, type: ItemType): { text: string; at: number } {
  const before = /(?<!\*)\*{1,3}$/.exec(text.slice(0, at))?.[0]
  if (before && text.slice(at) === before && blockOf(text, type).kind !== 'rule') return { text: text.slice(0, at - before.length), at: at - before.length }
  const { nodes, spans, links } = read(text, type)
  // In a link's address, the rest of it is still to come.
  if (links.some((l) => at > l.label && at < l.to)) return { text, at }
  const closes = spans.some((s) => s.to >= at) && !nodes.some((n) => n.start + n.text.length > at)
  return { text, at: closes ? text.length : at }
}

/** A line's text without what makes it a heading or a quote, its other marks kept. */
export function lineBody(text: string, type: ItemType): string {
  return text.slice(blockOf(text, type).from)
}

interface Splice {
  at: number
  remove: number
  insert: string
}

const cut = (at: number, remove: number): Splice => ({ at, remove, insert: '' })

function splice(text: string, edits: Splice[]): string {
  for (const { at, remove, insert } of [...edits].sort((a, b) => b.at - a.at)) text = text.slice(0, at) + insert + text.slice(at + remove)
  return text
}

const words = (nodes: Node[]): string => nodes.map((n) => n.text).join('')

/* ------------------------------------------------------------------- Parsing */

/** What a pair of marks is around: its words are from `from` to `to`, the marks just outside. */
interface Span {
  style: 'bold' | 'italic' | 'strike'
  from: number
  to: number
}

/** A pair with its marks. */
function outside({ style, from, to }: Span): { from: number; to: number } {
  const size = style === 'italic' ? 1 : 2
  return { from: from - size, to: to + size }
}

interface Parsed {
  nodes: Node[]
  spans: Span[]
  /** Where each `[words](address)` is, and where its words end. */
  links: Array<{ from: number; label: number; to: number }>
}

function read(text: string, type: ItemType): Parsed {
  const { kind, from } = blockOf(text, type)
  return kind === 'rule' || text.length > MAX_LENGTH ? { nodes: [], spans: [], links: [] } : inline(text, from, text.length)
}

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

function inline(text: string, from: number, to: number, link?: string): Parsed {
  const nodes: Node[] = []
  const spans: Span[] = []
  const named: Parsed['links'] = []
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
      const inside = inline(text, label, label + m[1].length, m[2])
      spans.push(...inside.spans)
      named.push({ from: i, label: label + m[1].length, to: i + m[0].length })
      push(i, i + m[0].length, ...inside.nodes.map((n) => ({ ...n, href: m![2] })))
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
        let address = text.slice(i, found.end)
        for (let mark; (mark = /(\*|_|~)\1*$/.exec(address)) && nodes.some((n) => n.delim?.opens && n.delim.ch === mark![1]); ) address = address.slice(0, mark.index)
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
  spans.push(...emphasize(nodes))
  return { nodes: joined(nodes), spans, links: named }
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
function emphasize(nodes: Node[]): Span[] {
  const spans: Span[] = []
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
      spans.push({ style: ch === '~' ? 'strike' : used === 2 ? 'bold' : 'italic', from: opener.start + opener.text.length, to: closer.start })
      opener.text = opener.text.slice(used)
      closer.text = closer.text.slice(used)
      closer.start += used
    }
  }
  return spans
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
