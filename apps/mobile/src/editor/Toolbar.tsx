import { useRef, useState } from 'react'
import { Keyboard, Pressable, StyleSheet, View } from 'react-native'
import { KeyboardStickyView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { SymbolView, type SFSymbol } from 'expo-symbols'
import { isNotePage } from '@shared/notes'
import { useStore } from '../core/store'
import { ui } from '../core/ui'
import { useColors } from '../ui/theme'
import { editor } from './controller'
import { useItem } from './hooks'

const BAR_HEIGHT = 46
const BAR_GAP = 6
/** Room the bar takes above the keyboard; the page and the toast keep clear of it. */
export const TOOLBAR_SPACE = BAR_HEIGHT + BAR_GAP

/**
 * The bar floating above the keyboard while writing. Line types are one tap each: ☐ makes
 * the line a to-do and • a bullet, and tapping the lit one turns it back into plain text.
 * Then indent, undo, and "move to another day".
 */
export function Toolbar() {
  const c = useColors()
  const insets = useSafeAreaInsets()
  // Focus passes through nothing for a moment when it moves between lines; the bar keeps
  // showing the line it had rather than flickering.
  const current = useStore(ui, (s) => s.focusedId)
  const last = useRef(current)
  if (current) last.current = current
  const focused = last.current
  const item = useItem(focused ?? '')
  const daily = useStore(ui, s => !isNotePage(s.date))
  const [formatting, setFormatting] = useState(false)
  const block = item?.text.includes('\n')
  const type = item?.type ?? 'text'
  // Only for a line that's still there: one deleted on another device takes the bar with it.
  const live = !!current && (!!item || editor.isGhost(current))

  return (
    // Rides on top of the keyboard, following it as it opens, closes, and is dragged away.
    <KeyboardStickyView style={styles.sticky} offset={{ closed: -insets.bottom, opened: 0 }} pointerEvents="box-none">
      {live && (
        <View style={[styles.bar, { borderColor: c.line, backgroundColor: c.bgElevated }]}>
          {daily && !block && (
            <Tool id="format" icon="textformat" label="Markdown formatting" active={formatting} onPress={() => setFormatting(!formatting)} />
          )}
          {block ? (
            <>
              <Tool id="outdent-code" icon="decrease.indent" label="Outdent code" onPress={() => editor.indentBlock(current, true)} />
              <Tool id="indent-code" icon="increase.indent" label="Indent code" onPress={() => editor.indentBlock(current, false)} />
              <Tool id="exit-code" icon="arrow.turn.down.left" label="New line after code block" onPress={() => editor.exitBlock(current)} />
            </>
          ) : daily && formatting ? (
            <>
              <Tool id="bold" icon="bold" label="Bold" onPress={() => editor.format(current, '**')} />
              <Tool id="italic" icon="italic" label="Italic" onPress={() => editor.format(current, '*')} />
              <Tool id="strike" icon="strikethrough" label="Strikethrough" onPress={() => editor.format(current, '~~')} />
              <Tool id="inline" icon="chevron.left.forwardslash.chevron.right" label="Inline code" onPress={() => editor.format(current, '`')} />
              <Tool id="block" icon="curlybraces" label="Code block" onPress={() => editor.format(current, '```')} />
            </>
          ) : (
            <>
              <Tool id="todo" icon="checkmark.square" label="To-do" active={type === 'todo'} onPress={() => focused && editor.toggleType(focused, 'todo')} />
              <Tool id="bullet" icon="list.bullet" label="Bullet" active={type === 'bullet'} onPress={() => focused && editor.toggleType(focused, 'bullet')} />
              <View style={[styles.divider, { backgroundColor: c.line }]} />
              <Tool id="outdent" icon="decrease.indent" label="Outdent" onPress={() => focused && editor.outdent(focused)} />
              <Tool id="indent" icon="increase.indent" label="Indent" onPress={() => focused && editor.indent(focused)} />
              <View style={[styles.divider, { backgroundColor: c.line }]} />
            </>
          )}
          <Tool id="undo" icon="arrow.uturn.backward" label="Undo" onPress={() => editor.undoAction()} />
          {(!daily || !formatting || block) && (
              <Tool
                id="move"
                icon="calendar"
                label="Move to another day"
                disabled={!item}
                onPress={() => item && router.push({ pathname: '/move', params: { id: item.id } })}
              />
          )}
          <View style={styles.spacer} />
          <Tool id="hide" icon="keyboard.chevron.compact.down" label="Hide keyboard" onPress={() => Keyboard.dismiss()} />
        </View>
      )}
    </KeyboardStickyView>
  )
}

function Tool({
  id,
  icon,
  label,
  active,
  disabled,
  onPress
}: {
  id: string
  icon: SFSymbol
  label: string
  active?: boolean
  disabled?: boolean
  onPress: () => void
}) {
  const c = useColors()
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active, disabled: !!disabled }}
      hitSlop={4}
      testID={`tool-${id}`}
      style={({ pressed }) => [
        styles.tool,
        active && { backgroundColor: c.accent },
        pressed && !active && { backgroundColor: c.bgHover }
      ]}
    >
      <SymbolView name={icon} size={19} weight="medium" tintColor={active ? c.onAccent : disabled ? c.text3 : c.text} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  sticky: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0
  },
  bar: {
    height: BAR_HEIGHT,
    marginHorizontal: 8,
    marginBottom: BAR_GAP,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 5,
    gap: 2,
    borderRadius: BAR_HEIGHT / 2,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 }
  },
  tool: {
    flexShrink: 1,
    width: 40,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center'
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    height: 20,
    marginHorizontal: 4
  },
  spacer: {
    flex: 1
  }
})
