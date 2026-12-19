import { lazy, Suspense, type ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View, type GestureResponderEvent, type TextStyle } from 'react-native'
import { setStringAsync } from 'expo-clipboard'
import type { Preview } from '@shared/markdownPreview'
import { showToast } from '../core/ui'
import { metrics, useColors } from '../ui/theme'

const Highlight = lazy(() => import('./HighlightedCode'))

async function copyCode(code: string): Promise<void> {
  try {
    await setStringAsync(code)
    showToast('Code copied')
  } catch {
    showToast('Couldn’t copy code')
  }
}

type Props = {
  view: Preview
  done: boolean
  edit: (event: GestureResponderEvent) => void
  open: (url: string) => void
}

/** Native text spans inherit the surrounding emphasis. No WebView or HTML. */
export function MarkdownLine({ view, done, edit, open }: Props) {
  const c = useColors()
  const ink = { color: done ? c.text3 : c.text }
  if (view.code !== undefined) {
    const { code, language } = view
    return (
      <View style={[styles.block, { backgroundColor: c.bgSubtle }]} testID="markdown-code">
        <View style={styles.bar}>
          <Text numberOfLines={1} style={[styles.language, { color: c.text2 }]}>{language || 'code'}</Text>
          <Pressable accessibilityRole="button" hitSlop={6} onPress={() => void copyCode(code)}>
            <Text style={[styles.copy, { color: c.text2 }]}>Copy code</Text>
          </Pressable>
        </View>
        <Pressable onPress={edit} accessibilityHint="Edit code block">
          <Text style={[styles.code, ink, done && styles.done]}>
            <Suspense fallback={code}>
              {language && code.length <= 20000 ? <Highlight language={language} code={code} /> : code}
            </Suspense>
          </Text>
        </Pressable>
      </View>
    )
  }
  if (!view.tokens) {
    return (
      <Pressable accessibilityLabel="Edit divider" onPress={edit} style={styles.rule}>
        <View style={{ backgroundColor: c.lineStrong, height: 1 }} />
      </Pressable>
    )
  }

  const runs: ReactNode[] = []
  const emphasis: Record<string, TextStyle> = { strong_open: styles.bold, em_open: styles.italic, s_open: styles.done, link_open: styles.link }
  const stack: TextStyle[] = []
  let href: string | undefined
  for (const token of view.tokens) {
    if (token.nesting === 1) {
      if (token.type === 'link_open') href = token.attrGet('href') ?? undefined
      stack.push(emphasis[token.type])
    } else if (token.nesting === -1) {
      stack.pop()
      if (token.type === 'link_close') href = undefined
    } else if (token.content) {
      const url = href
      const inline = token.type === 'code_inline'
      runs.push(
        <Text key={runs.length} style={[...stack, inline && styles.inline, inline && { backgroundColor: c.bgSubtle }]}
          accessibilityRole={url ? 'link' : undefined}
          onPress={url ? e => { e.stopPropagation(); open(url) } : undefined}>
          {token.content}
        </Text>
      )
    }
  }
  const quote = view.kind === 'quote'
  const heading = view.kind === 'h1' || view.kind === 'h2' || view.kind === 'h3' ? styles[view.kind] : null
  return (
    <View style={quote && [styles.quote, { borderColor: c.lineStrong }]}>
      <Text onPress={edit} testID={'markdown-' + view.kind} accessibilityHint="Edit Markdown"
        accessibilityRole={heading ? 'header' : undefined}
        style={[styles.text, ink, heading, quote && !done && { color: c.text2 }, done && styles.done]}>
        {runs}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  text: { fontSize: metrics.fontSize, lineHeight: metrics.lineHeight, paddingVertical: metrics.rowPadding, minHeight: metrics.rowHeight },
  bold: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  done: { textDecorationLine: 'line-through' },
  link: { textDecorationLine: 'underline' },
  inline: { fontFamily: 'Menlo', fontSize: 15 },
  h1: { fontSize: 26, lineHeight: 34, fontWeight: '700', letterSpacing: -0.5 },
  h2: { fontSize: 22, lineHeight: 30, fontWeight: '600', letterSpacing: -0.3 },
  h3: { fontSize: 19, lineHeight: 26, fontWeight: '600' },
  quote: { borderLeftWidth: 3, paddingLeft: 12, marginVertical: 3 },
  rule: { height: metrics.rowHeight, justifyContent: 'center' },
  block: { borderRadius: 10, marginVertical: 4, paddingHorizontal: 12, paddingBottom: 10 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 },
  language: { flexShrink: 1, fontSize: 12, fontFamily: 'Menlo' },
  copy: { fontSize: 13, fontWeight: '500', paddingLeft: 10, paddingVertical: 7 },
  code: { fontFamily: 'Menlo', fontSize: 14, lineHeight: 21, minHeight: 21 }
})
