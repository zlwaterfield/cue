import { memo, type ComponentRef, type Ref } from 'react'
import { StyleSheet, Text, View, type TextStyle } from 'react-native'
import type { FormattedLine, LineKind, Run } from '@shared/formatting'
import { metrics, useColors } from '../ui/theme'

/**
 * A line with Markdown in it, as it reads. The line's text input waits behind it (`Row`);
 * tapping the line edits it, marks and all.
 */
export const FormattedText = memo(function FormattedText({
  ref,
  line,
  done,
  title
}: {
  /** The text itself, for finding the character under a tap. */
  ref: Ref<ComponentRef<typeof Text>>
  line: FormattedLine
  done: boolean
  title: boolean
}) {
  const c = useColors()
  if (line.kind === 'rule') {
    return (
      <View style={styles.rule} testID="formatted-rule">
        <View style={{ height: 1, backgroundColor: c.lineStrong }} />
      </View>
    )
  }
  const quote = line.kind === 'quote'
  const color = done ? c.text3 : quote ? c.text2 : c.text
  return (
    <View style={[styles.line, quote && [kindStyles.quote, { borderColor: c.lineStrong }]]}>
      <Text ref={ref} style={[styles.text, !quote && kindStyles[line.kind], title && styles.title, { color }, done && styles.strike]} testID={`formatted-${line.kind}`}>
        {line.runs.map((run) => (
          <Text key={run.start} style={[run.bold && styles.bold, run.italic && styles.italic, run.code && [styles.code, { backgroundColor: c.bgSubtle }], decoration(run, done)]}>
            {run.text}
          </Text>
        ))}
      </Text>
    </View>
  )
})

/** Underline and strikethrough are one style, so a struck-out link needs both at once. */
function decoration(run: Run, done: boolean) {
  const strike = run.strike || done
  if (run.href) return strike ? styles.struckLink : styles.link
  return strike ? styles.strike : null
}

/** A line's own type: also on its input, so a heading keeps its size while it's edited. */
export const kindStyles = StyleSheet.create({
  text: {},
  rule: {},
  h1: { fontSize: 26, lineHeight: 34, fontWeight: '700' },
  h2: { fontSize: 22, lineHeight: 30, fontWeight: '600' },
  h3: { fontSize: 19, lineHeight: 26, fontWeight: '600' },
  quote: { borderLeftWidth: 2, paddingLeft: 12 }
} satisfies Record<LineKind, TextStyle>)

const styles = StyleSheet.create({
  line: { paddingVertical: metrics.rowPadding },
  text: { fontSize: metrics.fontSize, lineHeight: metrics.lineHeight },
  // As in Row: a starred note's first line is its title, whatever it's marked as.
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700' },
  rule: { height: metrics.rowHeight, justifyContent: 'center' },
  bold: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  code: { fontFamily: 'Menlo', fontSize: 15 },
  link: { textDecorationLine: 'underline' },
  strike: { textDecorationLine: 'line-through' },
  struckLink: { textDecorationLine: 'underline line-through' }
})
