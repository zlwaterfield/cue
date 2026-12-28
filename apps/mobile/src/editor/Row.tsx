import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { Linking, StyleSheet, TextInput, View, type Text, type TextInputInstance } from 'react-native'
import { GestureDetector, GestureStateManager, State, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler'
import Animated, { useAnimatedReaction, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import { useStore } from '@shared-react/hooks'
import { diffDays } from '@shared/dates'
import { formatLine, lineKind, sourceOffset, type FormattedLine } from '@shared/formatting'
import { soleLink } from '@shared/links'
import { isNotePage, SCRATCH, soleNote } from '@shared/notes'
import type { ISODate } from '@shared/types'
import { characterAt, focusAt } from '../../modules/cue-native'
import { itemStore } from '../core/app'
import { showToast, ui } from '../core/ui'
import { usePaneWidth } from '../ui/pane'
import { colors, metrics, useColors } from '../ui/theme'
import { editor } from './controller'
import { beginDrag, drag, dragTop, resetDrag, scrollStateOf, updateDrag } from './drag'
import { FormattedText, kindStyles } from './FormattedText'
import { useItem } from './hooks'
import { LinkIcon, LinkLine, NoteIcon, NoteLine } from './LinkLine'
import { Marker } from './Marker'
import { swipe, SWIPE_ACT, SWIPE_HOME, swipeDeleteDistance, type SwipeKind } from './Swipe'

const LIFT_DELAY = 340
/**
 * On the line being edited, a finger that rests this long before it moves is reaching for
 * the caret or the loupe, so it doesn't swipe. The loupe takes about half a second; a
 * swipe starts moving at once, however slowly it goes on.
 */
const CARET_HOLD = 250
/** How far a finger can drift from where it landed and still be resting. */
const REST_SLOP = 4
/** Where a line not in its day's layout waits, out of sight. */
const HIDDEN = -10_000

function placeholderFor(date: ISODate, today: ISODate): string {
  if (isNotePage(date)) return date === SCRATCH ? 'Start typing…' : 'Name this note'
  const delta = diffDays(today, date)
  if (delta === 0) return 'Start typing…'
  if (delta > 0) return 'Nothing planned'
  return 'Nothing written'
}

const haptic = (kind: 'lift' | 'tick' | 'threshold' | 'delete'): void => {
  if (kind === 'lift' || kind === 'delete') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
  else if (kind === 'threshold') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
  else void Haptics.selectionAsync()
}

const LINE_ACTIONS = [
  { name: 'tomorrow', label: 'Move to tomorrow' },
  { name: 'move', label: 'Move to another day' },
  { name: 'indent', label: 'Indent' },
  { name: 'outdent', label: 'Outdent' },
  { name: 'delete', label: 'Delete' }
]
const ACCESSIBILITY_ACTIONS = {
  todo: [{ name: 'advance', label: 'Complete' }, { name: 'bullet', label: 'Make a bullet' }, ...LINE_ACTIONS],
  done: [{ name: 'advance', label: 'Reopen' }, ...LINE_ACTIONS],
  other: [{ name: 'advance', label: 'Make a to-do' }, ...LINE_ACTIONS]
}
const EDIT_ACTION = { name: 'edit', label: 'Edit' }
const LINK_ACTIONS = [{ name: 'open', label: 'Open link' }, { name: 'edit', label: 'Edit link' }]
const NOTE_ACTIONS = [{ name: 'open', label: 'Open note' }, { name: 'edit', label: 'Edit link' }]

function onAccessibilityAction(id: string, action: string): void {
  const text = itemStore.get(id)?.text ?? ''
  const link = soleLink(text)
  const note = soleNote(text)
  if (action === 'open' && link) void openLink(link)
  else if (action === 'open' && note) editor.openLinkedNote(note)
  else if (action === 'edit') editor.focus(id, itemStore.get(id)?.text.length ?? 0)
  else if (action === 'advance') editor.advance(id)
  else if (action === 'bullet') editor.toggleType(id, 'bullet')
  else if (action === 'tomorrow') void editor.moveToTomorrow(id)
  else if (action === 'move') router.push({ pathname: '/move', params: { id } })
  else if (action === 'indent') editor.indent(id)
  else if (action === 'outdent') editor.outdent(id)
  else if (action === 'delete') editor.remove(id)
}

/** Links open where iOS sends them: a post in X, a video in YouTube, anything else in Safari. */
export function openLink(url: string): Promise<void> {
  return Linking.openURL(url).catch(() => showToast('Couldn’t open that link'))
}

// Worklets can only call back into JavaScript through plain module-level functions.
const lifted = (): void => ui.set({ dragging: true })
const advance = (id: string): void => editor.advance(id)
// A line swiped away stays off-screen until it has actually left the page; then the
// shared offset resets, so Undo brings it back in place.
const settleSwipe = (): void => {
  swipe.x.value = 0
  swipe.leaving.value = 0
  swipe.id.value = ''
}
const remove = (id: string): void => {
  editor.remove(id)
  settleSwipe()
}
const toTomorrow = (id: string): void => void editor.moveToTomorrow(id).then(settleSwipe)
const dropped = (date: ISODate, id: string, index: number, depth: number): void => {
  // The new layout is in place before the drag ends, so every line, the dropped one
  // included, eases straight into it.
  editor.drop(date, id, index, depth)
  editor.layout(date).settle()
  resetDrag()
  ui.set({ dragging: false })
}

/**
 * One line of a day: the hanging marker and a plain-text input, positioned by the day's
 * layout. Lines not being edited don't take touches themselves. A tap is forwarded so
 * the caret lands where the finger did, which leaves long press free to lift the line
 * and horizontal swipes free for actions.
 *
 *  - tap the text: edit there            - tap a bullet: make it a to-do
 *  - tap a box: complete / reopen        - long press: lift, then drag (sideways nests)
 *  - swipe right: to-do, then done       - swipe left: tomorrow; further: delete
 *
 * The line being edited swipes too, as long as nothing in it is selected and the finger
 * moves at once: a finger that rests first, or a selection's handles, belong to the text.
 *
 * A line that is only a link shows its page instead (`LinkLine`) while it isn't being
 * edited, and one that links to a note shows the note (`NoteLine`). Tapping the page (or
 * its icon) opens it; tapping the space beside it edits the link. A line with Markdown in
 * it shows formatted (`FormattedText`) until it's edited.
 */
export const Row = memo(function Row({
  id,
  date,
  depth,
  empty,
  code,
  title
}: {
  id: string
  date: ISODate
  depth: number
  empty?: boolean
  /** Between ``` fences, where Markdown is only text. */
  code?: boolean
  /** A starred note's first line, which is its name: set as the page's title. */
  title?: boolean
}) {
  const item = useItem(id)
  const c = useColors()
  const focused = useStore(ui, (s) => s.focusedId === id)
  const today = useStore(ui, (s) => s.today)
  const width = usePaneWidth()
  const scrollState = scrollStateOf(date)
  const layout = editor.layout(date)
  const geometry = layout.geometry
  const input = useRef<TextInputInstance | null>(null)
  const ghost = !item
  const done = item?.type === 'todo' && item.done
  const flash = useStore(ui, (s) => (s.flash?.id === id ? s.flash.at : 0))
  const kind: SwipeKind = item?.type !== 'todo' ? 0 : done ? 2 : 1
  const link = item && !focused ? soleLink(item.text) : null
  const note = item && !focused ? soleNote(item.text) : null
  // A plain line has no marker, so its link's icon hangs in the marker column.
  const hangingLink = link && item?.type === 'text' ? link : null
  const hangingNote = note && item?.type === 'text' ? note : null
  const linkWidth = useRef(0)

  const setRef = useCallback(
    (el: TextInputInstance | null) => {
      if (input.current && input.current !== el) editor.unregister(id, input.current)
      input.current = el
      if (el) editor.register(id, el)
    },
    [id]
  )

  // React Native measures a text input with the text it had before an edit that wasn't
  // typed into it (Return in the middle of a paragraph, Undo, an edit from another device),
  // so the row would keep its old height. Typing measures fine. After such an edit the
  // input is laid out once more, straight away, which measures the new text.
  const text = item?.text ?? ''
  const type = item?.type ?? 'text'
  const formatted = useMemo(() => (focused || code || link || note ? null : formatLine(text, type)), [focused, code, link, note, text, type])
  const shown = useRef<ComponentRef<typeof Text>>(null)
  const lineStyle = kindStyles[code ? 'text' : lineKind(text, type)]
  const isTitle = !!title && type === 'text'
  const typed = useRef(text)
  const [remeasure, setRemeasure] = useState(false)
  useLayoutEffect(() => {
    if (text === typed.current) return
    typed.current = text
    setRemeasure((r) => !r)
  }, [text])

  /* ------------------------------------------------------------ Position */

  // Each line keeps its own offsets and animates only when its own target changes, so a
  // wrap, a Return or a drag frame moves the lines that move and leaves the rest alone.
  const y = useSharedValue(layout.frameOf(id)?.top ?? HIDDEN)
  // A line new to the page (Return, a paste, another device) shows once the UI thread has
  // placed it, in the same frame as the lines it pushes down. Shown as it mounts, it would
  // cover the line below until they move.
  const placed = useSharedValue(!layout.open)
  const lift = useSharedValue(0)
  const x = useSharedValue(0)
  const sx = useSharedValue(0)

  useAnimatedReaction(
    () => {
      const g = geometry.value
      const index = g.index[id]
      const d = drag.value
      const swiped = swipe.id.value === id
      const swipeX = swiped ? swipe.x.value : 0
      if (index === undefined) return { top: HIDDEN, lifted: false, liftX: 0, ms: 0, swiped, swipeX }
      if (d.active && d.date === date) {
        const at = dragTop(d, g, index)!
        return { top: at.top, lifted: at.lifted, liftX: at.x, ms: 160, swiped, swipeX }
      }
      return { top: g.tops[index], lifted: false, liftX: 0, ms: g.animate ? 200 : 0, swiped, swipeX }
    },
    (next, prev) => {
      if (!prev) placed.value = true
      if (next.top !== prev?.top) {
        // A lifted line follows the finger; a line arriving or leaving doesn't fly in.
        const jump = !prev || next.lifted || !next.ms || next.top === HIDDEN || prev.top === HIDDEN
        y.value = jump ? next.top : withTiming(next.top, { duration: next.ms })
      }
      if (next.lifted !== (prev?.lifted ?? false)) lift.value = withTiming(next.lifted ? 1 : 0, { duration: next.lifted ? 120 : 160 })
      if (next.liftX !== (prev?.liftX ?? 0)) x.value = next.lifted ? withSpring(next.liftX, { damping: 22, stiffness: 320 }) : withTiming(next.liftX, { duration: 160 })
      // Swiping slides the whole line over the page's swipe underlay; when another line
      // takes the swipe, this one eases home.
      if (next.swipeX !== (prev?.swipeX ?? 0)) sx.value = next.swiped || !prev?.swiped ? next.swipeX : withTiming(0, { duration: 160 })
    }
  )

  // In dark, a lifted line takes the raised surface and a deeper shadow to stand off the page.
  const raised = c.bgElevated
  const page = c.bg
  const shadow = c === colors.dark ? 0.5 : 0.16
  const position = useAnimatedStyle(() => ({
    opacity: y.value === HIDDEN || !placed.value ? 0 : 1,
    zIndex: lift.value > 0 ? 10 : 0,
    backgroundColor: lift.value > 0 ? raised : page,
    shadowOpacity: shadow * lift.value,
    transform: [{ translateY: y.value }, { translateX: lift.value > 0 ? x.value : sx.value }, { scale: 1 + 0.02 * lift.value }]
  }))

  /* --------------------------------------------------------------- Drag */

  const liftStart = (e: { absoluteY: number }): void => {
    'worklet'
    if (beginDrag(date, id, geometry.value, e.absoluteY, scrollState.value.y)) {
      scheduleOnRN(haptic, 'lift')
      scheduleOnRN(lifted)
    }
  }
  const liftMove = (e: { translationX: number; translationY: number; absoluteY: number }): void => {
    'worklet'
    if (drag.value.id !== id) return
    if (updateDrag(e.translationX, e.translationY, e.absoluteY, scrollState.value.y)) scheduleOnRN(haptic, 'tick')
  }
  const liftEnd = (): void => {
    'worklet'
    const d = drag.value
    if (!d.active || d.id !== id || d.dropping) return
    // The line stays where it was let go until the drop is committed; then everything
    // settles into the new layout together.
    drag.value = { ...d, dropping: true }
    scheduleOnRN(dropped, date, id, d.index, d.depth)
  }
  const markerLift = usePanGesture({
    activateAfterLongPress: LIFT_DELAY,
    enabled: !ghost,
    onActivate: liftStart,
    onUpdate: liftMove,
    onFinalize: liftEnd
  })
  // The line being edited lifts only by its marker: a long press on its text belongs to
  // the caret and the loupe. A finger already moving sideways is a swipe, however slowly
  // it started: the lift gives way after 8 pt sideways (a long press alone allows 10).
  const bodyLift = usePanGesture({
    activateAfterLongPress: LIFT_DELAY,
    failOffsetX: [-8, 8],
    enabled: !ghost && !focused,
    onActivate: liftStart,
    onUpdate: liftMove,
    onFinalize: liftEnd
  })

  /* -------------------------------------------------------------- Swipe */

  const deleteAt = swipeDeleteDistance(width)
  // The line being edited swipes too, but leaves the text view what is its own: a
  // selection's handles, and a finger that rests before it moves (the caret, the loupe).
  const [selecting, setSelecting] = useState(false)
  const press = useSharedValue({ at: 0, x: 0, y: 0, moved: false })
  const swipeGesture = usePanGesture({
    enabled: !ghost && !(focused && selecting),
    activeOffsetX: [-14, 14],
    failOffsetY: [-12, 12],
    onTouchesDown: (e) => {
      'worklet'
      const t = e.allTouches[0]
      if (e.allTouches.length === 1 && t) press.value = { at: Date.now(), x: t.absoluteX, y: t.absoluteY, moved: false }
    },
    onTouchesMove: (e) => {
      'worklet'
      // BEGAN: the finger is down but hasn't swiped yet. The touch arrives before the
      // swipe checks its offsets, so failing here comes first. Once the finger has left
      // where it landed, it's moving, and the swipe is its own however slow.
      const p = press.value
      const t = e.allTouches[0]
      if (!focused || p.moved || e.state !== State.BEGAN || !t) return
      if (Date.now() - p.at > CARET_HOLD) GestureStateManager.fail(e.handlerTag)
      else if ((t.absoluteX - p.x) ** 2 + (t.absoluteY - p.y) ** 2 > REST_SLOP ** 2) press.value = { ...p, moved: true }
    },
    onActivate: () => {
      'worklet'
      swipe.id.value = id
      swipe.kind.value = kind
      swipe.leaving.value = 0
      swipe.x.value = 0
    },
    onUpdate: (e) => {
      'worklet'
      if (swipe.id.value !== id) return
      const x = e.translationX
      // Resist beyond the furthest action so the line never flies off under the finger.
      const limit = x > 0 ? SWIPE_ACT * 1.6 : deleteAt * 1.15
      const next = Math.abs(x) <= limit ? x : Math.sign(x) * (limit + (Math.abs(x) - limit) * 0.25)
      const was = swipe.x.value
      const crossed = (t: number) => (Math.abs(was) < t) !== (Math.abs(next) < t)
      if (next < 0 && crossed(deleteAt)) scheduleOnRN(haptic, 'delete')
      else if (crossed(SWIPE_ACT)) scheduleOnRN(haptic, 'threshold')
      swipe.x.value = next
    },
    onDeactivate: () => {
      'worklet'
      if (swipe.id.value !== id) return
      const x = swipe.x.value
      if (x >= SWIPE_ACT) {
        scheduleOnRN(advance, id)
        swipe.x.value = withSpring(0, SWIPE_HOME)
      } else if (x <= -deleteAt) {
        swipe.leaving.value = 2
        swipe.x.value = withTiming(-width, { duration: 160 }, () => scheduleOnRN(remove, id))
      } else if (x <= -SWIPE_ACT) {
        swipe.leaving.value = 1
        swipe.x.value = withTiming(-width, { duration: 160 }, () => scheduleOnRN(toTomorrow, id))
      } else {
        swipe.x.value = withSpring(0, SWIPE_HOME)
      }
    }
  })


  /* --------------------------------------------------------------- Taps */

  const bodyTap = useTapGesture({
    enabled: !focused,
    runOnJS: true,
    onActivate: (e) => {
      if (ghost) {
        editor.focus(id, 0)
        return
      }
      if (link || note) {
        // The page opens; the space beside it (or under a short title) edits the link.
        if (e.x > linkWidth.current + 8) editor.focus(id, item?.text.length ?? 0)
        else if (link) void openLink(link)
        else if (note) editor.openLinkedNote(note)
        return
      }
      const fallback = (): void => editor.focus(id, item?.text.length ?? 0)
      if (formatted) {
        // The tap is on the line as it reads; the caret goes to the same character as written.
        void characterAt(shown.current, e.absoluteX, e.absoluteY).then((count) => {
          if (count >= 0) editor.focus(id, sourceOffset(formatted, text, count))
          else fallback()
        }, fallback)
        return
      }
      void focusAt(input.current, e.absoluteX, e.absoluteY).then((offset) => {
        if (offset >= 0) editor.onSelection(id, { start: offset, end: offset })
        else fallback()
      }, fallback)
    }
  })
  const markerTap = useTapGesture({
    runOnJS: true,
    onActivate: () => {
      if (ghost) editor.focus(id, 0)
      else if (hangingLink) void openLink(hangingLink)
      else if (hangingNote) editor.openLinkedNote(hangingNote)
      else editor.tapMarker(id)
    }
  })

  const markerGesture = useCompetingGestures(markerLift, markerTap)
  const bodyGesture = useCompetingGestures(bodyLift, swipeGesture, bodyTap)

  // For end-to-end tests: depth, type and text, e.g. "1/todo-done:Book flights".
  const testID = ghost ? `new-line-${date}` : `${depth}/${item.type}${done ? '-done' : ''}:${item.text}`
  const label = ghost ? 'New line' : item.type === 'todo' ? (done ? 'Completed to-do' : 'To-do') : item.type === 'bullet' ? 'Bullet' : 'Text'
  // What the marker, swipes and drag do, for VoiceOver's actions rotor.
  const actions = ghost ? undefined : [...(link ? LINK_ACTIONS : note ? NOTE_ACTIONS : []), ...ACCESSIBILITY_ACTIONS[item.type === 'todo' ? (done ? 'done' : 'todo') : 'other']]

  return (
    <Animated.View
      style={[styles.row, position]}
      onLayout={(e) => {
        const height = e.nativeEvent.layout.height
        layout.measure(id, height)
        // A line that wraps as it's typed stays clear of the keyboard and the toolbar on it
        // (iOS only keeps the caret above the keyboard), once the new layout is in.
        if (focused && height < scrollState.value.viewportHeight / 2) requestAnimationFrame(() => editor.scroller?.reveal(date, id))
      }}
    >
      <View style={[styles.line, { paddingLeft: metrics.gutter + depth * metrics.indent }]}>
        {flash ? <Glow at={flash} /> : null}
        {/* The whole marker column takes the tap, the gutter to its left included. */}
        <GestureDetector gesture={markerGesture}>
          <View style={styles.markerHit} collapsable={false}>
            {hangingLink ? (
              <LinkIcon url={hangingLink} done={!!done} />
            ) : hangingNote ? (
              <NoteIcon done={!!done} />
            ) : (
              <Marker type={item?.type ?? 'text'} done={!!done} />
            )}
          </View>
        </GestureDetector>
        <GestureDetector gesture={bodyGesture}>
          {/* A line that isn't being edited takes touches as a whole ("box-only"), so they come
              to this row's gestures: tap, lift, swipe. The tap is passed on with the caret
              where it landed. The line being edited takes its own touches, so the caret,
              selection and loupe work as usual; only a swipe, once it starts, takes them
              back. (Its input stays interactive either way, which it must be to take focus.) */}
          <View style={styles.body} collapsable={false} pointerEvents={focused ? 'auto' : 'box-only'}>
            <TextInput
              ref={setRef}
              value={text}
              onChangeText={(value) => {
                typed.current = value
                editor.onChangeText(id, date, value)
              }}
              onSelectionChange={(e) => {
                const { selection } = e.nativeEvent
                setSelecting(selection.start !== selection.end)
                editor.onSelection(id, selection)
              }}
              onSubmitEditing={() => editor.onSubmit(id)}
              onKeyPress={(e) => {
                if (e.nativeEvent.key === 'Backspace') editor.onBackspace(id, date)
              }}
              onFocus={() => editor.onFocus(id)}
              onBlur={() => editor.onBlur(id)}
              multiline
              scrollEnabled={false}
              submitBehavior="submit"
              placeholder={ghost && (empty || focused) ? (empty ? placeholderFor(date, today) : 'Start typing…') : undefined}
              placeholderTextColor={c.text3}
              selectionColor={c.accent}
              autoCapitalize="sentences"
              style={[
                styles.text,
                lineStyle,
                { borderColor: c.lineStrong },
                isTitle && styles.title,
                { color: done ? c.text3 : c.text },
                done && styles.done,
                remeasure && styles.remeasure,
                (link || note || formatted) && styles.behind
              ]}
              // VoiceOver's order goes by this (DayPage): the line it can see has it.
              nativeID={formatted ? undefined : `line-${id}`}
              testID={testID}
              accessibilityLabel={label}
              accessibilityActions={actions}
              onAccessibilityAction={(e) => onAccessibilityAction(id, e.nativeEvent.actionName)}
            />
            {formatted ? (
              // The input behind is hidden from VoiceOver too, so this stands in for it.
              <View
                accessible
                nativeID={`line-${id}`}
                testID={testID}
                // A double tap edits the line, as on its text input.
                onAccessibilityTap={() => onAccessibilityAction(id, 'edit')}
                accessibilityLabel={spoken(label, formatted)}
                accessibilityRole={/^h\d$/.test(formatted.kind) ? 'header' : undefined}
                accessibilityActions={[EDIT_ACTION, ...(actions ?? [])]}
                onAccessibilityAction={(e) => onAccessibilityAction(id, e.nativeEvent.actionName)}
              >
                <FormattedText ref={shown} line={formatted} done={!!done} title={isTitle} />
              </View>
            ) : null}
            {link ? <LinkLine url={link} done={!!done} icon={!hangingLink} onWidth={(w) => (linkWidth.current = w)} /> : null}
            {note ? <NoteLine note={note} done={!!done} icon={!hangingNote} onWidth={(w) => (linkWidth.current = w)} /> : null}
          </View>
        </GestureDetector>
      </View>
    </Animated.View>
  )
})

/** What VoiceOver says for a formatted line: what it is, unless it's only text, then its words. */
function spoken(label: string, line: FormattedLine): string {
  const words = line.kind === 'rule' ? 'Divider' : line.runs.map((run) => run.text).join('')
  return label === 'Text' ? words : `${label}, ${words}`
}

/** A line opened from search lights up briefly. */
function Glow({ at }: { at: number }) {
  const c = useColors()
  const glow = useSharedValue(1)
  useEffect(() => {
    glow.value = 1
    glow.value = withDelay(700, withTiming(0, { duration: 900 }))
  }, [at, glow])
  const style = useAnimatedStyle(() => ({ opacity: glow.value }))
  return <Animated.View style={[styles.glow, { backgroundColor: c.accentSoft }, style]} pointerEvents="none" />
}

const styles = StyleSheet.create({
  row: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 14,
    shadowOpacity: 0
  },
  line: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingRight: metrics.gutter
  },
  glow: {
    ...StyleSheet.absoluteFill,
    marginHorizontal: metrics.gutter - 8,
    borderRadius: 8
  },
  markerHit: {
    width: metrics.gutter + metrics.marker,
    marginLeft: -metrics.gutter,
    paddingLeft: metrics.gutter
  },
  body: {
    flex: 1,
    minWidth: 0
  },
  text: {
    fontSize: metrics.fontSize,
    lineHeight: metrics.lineHeight,
    paddingTop: metrics.rowPadding,
    paddingBottom: metrics.rowPadding,
    paddingLeft: 0,
    paddingRight: 0,
    margin: 0
  },
  // The size of a day's title (DayPage), on a line that can still be edited.
  title: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700'
  },
  done: {
    textDecorationLine: 'line-through'
  },
  // A link line shows its page; the link's text input waits behind it, out of the layout,
  // ready to be edited.
  behind: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    opacity: 0
  },
  // Changes nothing on screen; a changed style is what makes React Native lay it out again.
  remeasure: {
    maxHeight: 100_000
  }
})
