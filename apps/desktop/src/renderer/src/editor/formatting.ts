import { fenceStart } from '@shared/markdown'

export interface Edit {
  text: string
  start: number
  end: number
}

export function wrap(text: string, start: number, end: number, marker: string): Edit {
  const size = marker.length
  const remove = start >= size && text.slice(start - size, start) === marker && text.startsWith(marker, end)
  const left = remove ? text.slice(0, start - size) : text.slice(0, start) + marker
  const right = remove ? text.slice(end + size) : marker + text.slice(end)
  return { text: left + text.slice(start, end) + right, start: left.length, end: left.length + end - start }
}

export function codeEdit(text: string, start: number, end: number, key: string, shift: boolean): Edit | null {
  const insert = (value: string, caret = start + value.length) =>
    ({ text: text.slice(0, start) + value + text.slice(end), start: caret, end: caret })
  if (key === 'Enter' && start === text.length && fenceStart.test(text)) {
    return insert('\n\n```', start + 1)
  }
  if (!text.includes('\n')) return null
  const line = text.lastIndexOf('\n', start - 1) + 1
  if (key === 'Enter') {
    // Return on the closing fence creates a regular row below the block.
    if (start === text.length && text.slice(line).trim() === '```') return null
    return insert('\n' + text.slice(line, start).match(/^[ \t]*/)![0])
  }
  if (key !== 'Tab') return null
  if (!shift && start === end) return insert('  ')
  const tail = text.indexOf('\n', Math.max(start, end - 1))
  const limit = tail < 0 ? text.length : tail
  const lines = text.slice(line, limit).split('\n')
  const changed = lines.map(row => shift ? row.replace(/^(?: {1,2}|\t)/, '') : '  ' + row)
  const body = changed.join('\n')
  const nextStart = Math.max(line, start + changed[0].length - lines[0].length)
  return {
    text: text.slice(0, line) + body + text.slice(limit),
    start: nextStart,
    end: Math.max(nextStart, end + body.length - (limit - line))
  }
}
