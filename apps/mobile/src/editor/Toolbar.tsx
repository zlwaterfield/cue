import { useRef } from 'react'
import { Keyboard, Pressable, StyleSheet, View } from 'react-native'
import { KeyboardStickyView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { SymbolView, type SFSymbol } from 'expo-symbols'
import { ui } from '../core/ui'
import { useColors } from '../ui/theme'
import { editor } from './controller'
import { useStore } from '@shared-react/hooks'
import { useItem } from './hooks'

const BAR_HEIGHT = 46
const BAR_GAP = 6
/** Room the bar takes above the keyboard; the page and the toast keep clear of it. */
export const TOOLBAR_SPACE = BAR_HEIGHT + BAR_GAP

/**
 * The bar floating above the keyboard while writing. Line types are one tap each: ☐ makes
 * the line a to-do and • a bullet, and tapping the lit one turns it back into plain text.
 * Then indent, undo, "move to another day", and "link a note".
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
  const type = item?.type ?? 'text'
  // Only for a line that's still there: one deleted on another device takes the bar with it.
  const live = !!current && (!!item || editor.isGhost(current))

  return (
    // Rides on top of the keyboard, following it as it opens, closes, and is dragged away.
    <KeyboardStickyView style={styles.sticky} offset={{ closed: -insets.bottom, opened: 0 }} pointerEvents="box-none">
      {live && (
        <View style={[styles.bar, { borderColor: c.line, backgroundColor: c.bgElevated }]}>
          <Tool id="todo" icon="checkmark.square" label="To-do" active={type === 'todo'} onPress={() => focused && editor.toggleType(focused, 'todo')} />
          <Tool id="bullet" icon="list.bullet" label="Bullet" active={type === 'bullet'} onPress={() => focused && editor.toggleType(focused, 'bullet')} />
          <View style={[styles.divider, { backgroundColor: c.line }]} />
          <Tool id="outdent" icon="decrease.indent" label="Outdent" onPress={() => focused && editor.outdent(focused)} />
          <Tool id="indent" icon="increase.indent" label="Indent" onPress={() => focused && editor.indent(focused)} />
          <View style={[styles.divider, { backgroundColor: c.line }]} />
          <Tool id="undo" icon="arrow.uturn.backward" label="Undo" onPress={() => editor.undoAction()} />
          <Tool
            id="move"
            icon="calendar"
            label="Move to another day"
            disabled={!item}
            onPress={() => item && router.push({ pathname: '/move', params: { id: item.id } })}
          />
          <Tool
            id="link-note"
            icon="doc.text"
            label="Link a note"
            onPress={() => focused && router.push({ pathname: '/link-note', params: { id: focused } })}
          />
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
  // The row narrows its buttons a little rather than overflow a 375-point screen.
  tool: {
    width: 40,
    minWidth: 34,
    flexShrink: 1,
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
