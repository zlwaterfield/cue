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

export function indentCode(text: string, start: number, end: number, shift: boolean): Edit {
  const line = text.lastIndexOf('\n', start - 1) + 1
  if (!shift && start === end) return { text: text.slice(0, start) + '  ' + text.slice(end), start: start + 2, end: start + 2 }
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
