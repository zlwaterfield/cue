import ExpoModulesCore
import UIKit

/**
 A few small things React Native can't do on its own:

 - Put the caret exactly where a line was tapped. Lines that aren't being edited don't
   take touches (so a long press can pick them up), so the tap is forwarded here and the
   text view becomes first responder with the caret at the closest character.
 - Say which character of a formatted line was tapped, for the same reason: the caret goes to
   that character in the line as written, which has more in it.
 - Keep running for a few seconds after Cue leaves the screen, so the last edits finish
   uploading before iOS suspends the app.
 - Read what was shared to Cue: the share extension leaves each share in the app group's
   inbox as a small JSON file, for the app to add to today.
 */
public class CueNativeModule: Module {
  private var backgroundTasks: [Int: UIBackgroundTaskIdentifier] = [:]
  private var nextTaskId = 1

  public func definition() -> ModuleDefinition {
    Name("CueNative")

    /// Focuses the text input inside `view` with the caret nearest to a point in window
    /// coordinates. Returns the caret's offset, or -1 if there's no text input there.
    AsyncFunction("focusAt") { (view: UIView, x: Double, y: Double) -> Int in
      guard let input = findTextInput(in: view) else { return -1 }
      let point = input.convert(CGPoint(x: x, y: y), from: nil)
      let position = input.closestPosition(to: point) ?? input.endOfDocument
      if !input.isFirstResponder {
        input.becomeFirstResponder()
      }
      input.selectedTextRange = input.textRange(from: position, to: position)
      return input.offset(from: input.beginningOfDocument, to: position)
    }.runOnQueue(.main)

    /// The number of characters before a point in window coordinates, in the `<Text>` `view`
    /// is, or -1 if it isn't one.
    AsyncFunction("characterAt") { (view: UIView, x: Double, y: Double) -> Int in
      // React Native lays its text out with TextKit but keeps the layout to itself, so this
      // does it again the same way (RCTTextLayoutManager).
      guard view.responds(to: NSSelectorFromString("attributedText")),
            let text = view.value(forKey: "attributedText") as? NSAttributedString
      else { return -1 }
      let container = NSTextContainer(size: CGSize(width: view.bounds.width, height: .greatestFiniteMagnitude))
      container.lineFragmentPadding = 0
      let layout = NSLayoutManager()
      layout.usesFontLeading = false
      layout.addTextContainer(container)
      let storage = NSTextStorage(attributedString: text)
      storage.addLayoutManager(layout)
      layout.ensureLayout(for: container)
      var past: CGFloat = 0
      let index = layout.characterIndex(
        for: view.convert(CGPoint(x: x, y: y), from: nil),
        in: container,
        fractionOfDistanceBetweenInsertionPoints: &past
      )
      // Whole characters: half an emoji isn't a place for the caret.
      guard index < text.length else { return text.length }
      let whole = (text.string as NSString).rangeOfComposedCharacterSequence(at: index)
      return past > 0.5 ? NSMaxRange(whole) : whole.location
    }.runOnQueue(.main)

    AsyncFunction("beginBackgroundTask") { () -> Int in
      let id = self.nextTaskId
      self.nextTaskId += 1
      var task = UIBackgroundTaskIdentifier.invalid
      task = UIApplication.shared.beginBackgroundTask(withName: "Cue sync") { [weak self] in
        UIApplication.shared.endBackgroundTask(task)
        self?.backgroundTasks[id] = nil
      }
      self.backgroundTasks[id] = task
      return id
    }.runOnQueue(.main)

    /// What's waiting in the share inbox, oldest first: `{ name, text, at }` each.
    Function("sharedInbox") { () -> [[String: Any]] in
      guard let inbox = inboxURL(),
            let names = try? FileManager.default.contentsOfDirectory(atPath: inbox.path)
      else { return [] }
      return names.filter { $0.hasSuffix(".json") }.sorted().compactMap { name in
        guard let data = try? Data(contentsOf: inbox.appendingPathComponent(name)),
              var entry = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              entry["text"] is String
        else { return nil }
        entry["name"] = name
        return entry
      }
    }

    /// Take shares out of the inbox once they're in the notes.
    Function("removeShared") { (names: [String]) in
      guard let inbox = inboxURL() else { return }
      for name in names where !name.contains("/") {
        try? FileManager.default.removeItem(at: inbox.appendingPathComponent(name))
      }
    }

    AsyncFunction("endBackgroundTask") { (id: Int) in
      if let task = self.backgroundTasks.removeValue(forKey: id) {
        UIApplication.shared.endBackgroundTask(task)
      }
    }.runOnQueue(.main)
  }
}

private func inboxURL() -> URL? {
  guard let group = Bundle.main.object(forInfoDictionaryKey: "CueAppGroup") as? String,
        let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
  else { return nil }
  return container.appendingPathComponent("Inbox", isDirectory: true)
}

private typealias TextInputView = UIView & UITextInput

private func findTextInput(in view: UIView) -> TextInputView? {
  if let input = view as? UITextView { return input }
  if let input = view as? UITextField { return input }
  for subview in view.subviews {
    if let input = findTextInput(in: subview) { return input }
  }
  return nil
}
