import { memo, useMemo, type ReactNode } from 'react'
import { Text } from 'react-native'
import { createLowlight } from 'lowlight'
import { languages } from '@shared/codeLanguages'
import { colors, useColors } from '../ui/theme'

const syntax = createLowlight(languages)
const palette: Record<string, [string, string]> = {
  keyword: ['#94509c', '#e2a6ed'], title: ['#245ea8', '#99c5ff'],
  string: ['#187151', '#91d9b3'], number: ['#99491b', '#ffbc8d']
}
const groups: Record<string, string> = {
  tag: 'keyword', literal: 'keyword', built_in: 'title', attr: 'title',
  regexp: 'string', type: 'number', name: 'title'
}
type Node = ReturnType<typeof syntax.highlight>['children'][number]

export default memo(function HighlightedCode({ language, code }: { language: string; code: string }) {
  const c = useColors()
  return useMemo(() => {
    if (!syntax.registered(language)) return code
    function render(node: Node, index: number): ReactNode {
      if (node.type === 'text') return node.value
      if (node.type !== 'element') return null
      const classes = node.properties.className
      const name = Array.isArray(classes) ? String(classes[0]).replace(/^hljs-/, '') : ''
      const color = palette[groups[name] ?? name]?.[c === colors.dark ? 1 : 0]
      const style = name === 'comment' ? { color: c.text2, fontStyle: 'italic' as const } : color ? { color } : undefined
      return <Text key={index} style={style}>{node.children.map(render)}</Text>
    }
    try {
      return syntax.highlight(language, code).children.map(render)
    } catch {
      // A grammar unsupported by the device must never prevent editing the source.
      return code
    }
  }, [code, language, c])
})
