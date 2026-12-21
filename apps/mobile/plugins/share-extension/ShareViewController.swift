import Security
import UIKit
import UniformTypeIdentifiers

/**
 Cue in the share sheet. Sharing a link (or some text) adds it to today as a new line.

 The extension can't reach the notes on this device, so it first leaves what was shared in
 the app group's inbox, one small JSON file each, for Cue to add to today the next time it
 comes to the screen. With sync on, it then sends the share straight to the sync server
 (`Upload`), which adds it to today the way the app would, so it reaches the Mac now
 rather than whenever Cue is next opened here. Once the server has it, it comes back out
 of the inbox. The sheet is only a confirmation: no compose step, no buttons. It says
 "Added to Today" and goes.
 */
class ShareViewController: UIViewController {
  private let card = UIVisualEffectView(effect: UIBlurEffect(style: .systemThickMaterial))
  private var finished = false

  override init(nibName: String?, bundle: Bundle?) {
    super.init(nibName: nibName, bundle: bundle)
    // Over the app being shared from, not in a sheet.
    modalPresentationStyle = .overFullScreen
  }

  required init?(coder: NSCoder) {
    super.init(coder: coder)
    modalPresentationStyle = .overFullScreen
  }

  override func viewWillAppear(_ animated: Bool) {
    super.viewWillAppear(animated)
    // The views hosting this one are opaque; cleared, only the card shows, over the share
    // sheet, rather than an empty sheet around it.
    var ancestor = view.superview
    while let v = ancestor {
      v.backgroundColor = .clear
      ancestor = v.superview
    }
    view.window?.backgroundColor = .clear
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .clear
    card.alpha = 0
    Task { await receive() }
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
    finish()
  }

  private func receive() async {
    let items = (extensionContext?.inputItems as? [NSExtensionItem]) ?? []
    let providers = items.flatMap { $0.attachments ?? [] }
    var text: String?
    if let url = await firstWebURL(providers) {
      text = url.absoluteString
    } else if let shared = await firstText(providers) ?? items.compactMap({ $0.attributedContentText?.string }).first {
      text = shared.trimmingCharacters(in: .whitespacesAndNewlines)
    }
    guard let text, !text.isEmpty else {
      show(title: "Nothing to add", detail: "Cue can add links and text.", ok: false)
      return
    }
    do {
      let entry = try Inbox.add(text)
      show(title: "Added to Today", detail: Self.detail(for: text), ok: true)
      Upload.start(entry)
    } catch {
      show(title: "Couldn’t add to Cue", detail: "Open Cue and try again.", ok: false)
    }
  }

  private func firstWebURL(_ providers: [NSItemProvider]) async -> URL? {
    for provider in providers where provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
      if let url = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL,
         let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" {
        return url
      }
    }
    return nil
  }

  private func firstText(_ providers: [NSItemProvider]) async -> String? {
    for provider in providers where provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
      if let text = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String {
        return text
      }
    }
    return nil
  }

  /// The link's host, or the first line of the text.
  private static func detail(for text: String) -> String {
    if !text.contains(where: \.isWhitespace), let url = URL(string: text), let host = url.host {
      return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }
    return text.split(whereSeparator: \.isNewline).first.map(String.init) ?? text
  }

  /* ------------------------------------------------------------------ Card */

  private func show(title: String, detail: String, ok: Bool) {
    card.layer.cornerRadius = 18
    card.layer.cornerCurve = .continuous
    card.clipsToBounds = true
    card.translatesAutoresizingMaskIntoConstraints = false

    let icon = UIImageView(image: UIImage(systemName: ok ? "checkmark.circle.fill" : "exclamationmark.circle.fill"))
    icon.tintColor = .label
    icon.preferredSymbolConfiguration = UIImage.SymbolConfiguration(pointSize: 22, weight: .medium)
    icon.setContentHuggingPriority(.required, for: .horizontal)

    let heading = UILabel()
    heading.text = title
    heading.font = .systemFont(ofSize: 16, weight: .semibold)
    heading.textColor = .label

    let sub = UILabel()
    sub.text = detail
    sub.font = .systemFont(ofSize: 14)
    sub.textColor = .secondaryLabel
    sub.lineBreakMode = .byTruncatingTail

    let labels = UIStackView(arrangedSubviews: [heading, sub])
    labels.axis = .vertical
    labels.spacing = 2
    let row = UIStackView(arrangedSubviews: [icon, labels])
    row.alignment = .center
    row.spacing = 12
    row.translatesAutoresizingMaskIntoConstraints = false
    card.contentView.addSubview(row)
    view.addSubview(card)

    NSLayoutConstraint.activate([
      row.leadingAnchor.constraint(equalTo: card.contentView.leadingAnchor, constant: 18),
      row.trailingAnchor.constraint(equalTo: card.contentView.trailingAnchor, constant: -20),
      row.topAnchor.constraint(equalTo: card.contentView.topAnchor, constant: 14),
      row.bottomAnchor.constraint(equalTo: card.contentView.bottomAnchor, constant: -14),
      card.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      // A banner at the top, clear of the share sheet.
      card.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 8),
      card.widthAnchor.constraint(lessThanOrEqualTo: view.widthAnchor, constant: -48),
      card.widthAnchor.constraint(greaterThanOrEqualToConstant: 220)
    ])

    card.accessibilityLabel = "\(title). \(detail)"
    card.isAccessibilityElement = true
    UIAccessibility.post(notification: .announcement, argument: title)
    if ok { UINotificationFeedbackGenerator().notificationOccurred(.success) }

    card.transform = CGAffineTransform(translationX: 0, y: -16).scaledBy(x: 0.96, y: 0.96)
    UIView.animate(withDuration: 0.32, delay: 0, usingSpringWithDamping: 0.85, initialSpringVelocity: 0) {
      self.card.alpha = 1
      self.card.transform = .identity
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + (ok ? 1.1 : 2.0)) { self.finish() }
  }

  private func finish() {
    guard !finished else { return }
    finished = true
    UIView.animate(withDuration: 0.18, animations: {
      self.card.alpha = 0
      self.card.transform = CGAffineTransform(translationX: 0, y: -8)
    }, completion: { _ in
      self.extensionContext?.completeRequest(returningItems: nil)
    })
  }
}

/// The app group's inbox, which Cue empties into the day when it comes to the screen.
enum Inbox {
  struct Unavailable: Error {}

  struct Entry {
    /// The inbox file it's in.
    let name: String
    let text: String
    /// The share's own id. Its first line gets it, whether the app or the server adds it,
    /// so a share that gets there both ways is still one line.
    let id: String
    /// The day it was shared, in this device's calendar, as the app counts days.
    let date: String
  }

  static func add(_ text: String) throws -> Entry {
    let inbox = try folder()
    try FileManager.default.createDirectory(at: inbox, withIntermediateDirectories: true)
    let now = Date()
    let ms = Int(now.timeIntervalSince1970 * 1000)
    let id = uuidv7(ms)
    let entry: [String: Any] = ["text": text, "at": ms, "id": id]
    let data = try JSONSerialization.data(withJSONObject: entry)
    let name = "\(ms)-\(id).json"
    try data.write(to: inbox.appendingPathComponent(name), options: .atomic)
    return Entry(name: name, text: text, id: id, date: localDate(now))
  }

  /// Take a share back out once the sync server has it.
  static func remove(_ name: String) {
    guard let inbox = try? folder() else { return }
    try? FileManager.default.removeItem(at: inbox.appendingPathComponent(name))
  }

  private static func folder() throws -> URL {
    guard let group = Bundle.main.object(forInfoDictionaryKey: "CueAppGroup") as? String,
          let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    else { throw Unavailable() }
    return container.appendingPathComponent("Inbox", isDirectory: true)
  }

  /// A lowercase UUIDv7, like the app's own ids (`core/ids.ts`).
  private static func uuidv7(_ ms: Int) -> String {
    var bytes = (0..<16).map { _ in UInt8.random(in: 0...255) }
    for i in 0..<6 { bytes[i] = UInt8(truncatingIfNeeded: ms >> (8 * (5 - i))) }
    bytes[6] = 0x70 | (bytes[6] & 0x0f)
    bytes[8] = 0x80 | (bytes[8] & 0x3f)
    let hex = Array(bytes.map { String(format: "%02x", $0) }.joined())
    return [0..<8, 8..<12, 12..<16, 16..<20, 20..<32].map { String(hex[$0]) }.joined(separator: "-")
  }

  /// YYYY-MM-DD in this device's time zone, as the app's `todayISO` counts days.
  private static func localDate(_ date: Date) -> String {
    let day = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day], from: date)
    return String(format: "%04ld-%02ld-%02ld", day.year ?? 0, day.month ?? 0, day.day ?? 0)
  }
}

/**
 With sync on, a share also goes straight to the sync server's `share` function
 (`supabase/functions/share`), signed in as the app is. The server adds it to its day the
 way the app would and pushes it like any device's edit, so the Mac shows it within
 moments. Then the share comes back out of the inbox.

 Anything else (sync off, no connection, a server without the function, a session the
 server refuses) leaves the share in the inbox for the app, which is how sharing always
 worked. The upload carries on for a little while after the sheet has gone
 (`performExpiringActivity`), and is dropped if iOS wants the time back.
 */
enum Upload {
  private static let http: URLSession = {
    let config = URLSessionConfiguration.ephemeral
    config.timeoutIntervalForRequest = 10
    config.timeoutIntervalForResource = 20
    return URLSession(configuration: config)
  }()

  static func start(_ entry: Inbox.Entry) {
    guard let server = Server.current else { return }
    let done = DispatchSemaphore(value: 0)
    let task = Task.detached {
      if await Upload.send(entry, to: server) { Inbox.remove(entry.name) }
      done.signal()
    }
    ProcessInfo.processInfo.performExpiringActivity(withReason: "Adding a share to Cue") { expired in
      if expired {
        task.cancel()
      } else {
        _ = done.wait(timeout: .now() + 25)
      }
    }
  }

  private static func send(_ entry: Inbox.Entry, to server: Server) async -> Bool {
    do {
      guard let token = try await Session.accessToken(server, http: http) else { return false }
      var request = server.request("functions/v1/share", token: token)
      request.httpBody = try JSONSerialization.data(withJSONObject: ["date": entry.date, "text": entry.text, "id": entry.id])
      let (_, response) = try await http.data(for: request)
      return (response as? HTTPURLResponse)?.statusCode == 200
    } catch {
      return false
    }
  }
}

/// The sync server this build talks to, from the extension's Info.plist. None in a build without sync.
struct Server {
  let url: String
  let key: String

  static var current: Server? {
    guard let url = Bundle.main.object(forInfoDictionaryKey: "CueSyncURL") as? String, URL(string: url)?.host != nil,
          let key = Bundle.main.object(forInfoDictionaryKey: "CueSyncKey") as? String, !key.isEmpty
    else { return nil }
    return Server(url: url.hasSuffix("/") ? String(url.dropLast()) : url, key: key)
  }

  func request(_ path: String, token: String?) -> URLRequest {
    var request = URLRequest(url: URL(string: "\(url)/\(path)")!)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue(key, forHTTPHeaderField: "apikey")
    if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
    return request
  }
}

/**
 The app's sync session: supabase-js's, which expo-secure-store keeps in the Keychain under
 the app's own access group. This extension shares that group (`keychain-access-groups`,
 set by the config plugin), so it reads the same item. No session means sync is off here.

 An access token about to expire is refreshed, and the new session written back, as a
 second browser tab would: supabase-js reads the stored session before every refresh,
 and drops its own result if the stored one changed meanwhile, so the app carries on
 from whichever refresh came first. A refused refresh doesn't sign anyone out; that's
 left to the app.
 */
enum Session {
  private static let item: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    // expo-secure-store's service for items that don't need Face ID, and the key
    // `keychainSessionStore` in src/core/sync.ts stores the session under.
    kSecAttrService as String: "app:no-auth",
    kSecAttrAccount as String: Data("cue.session".utf8)
  ]
  /// supabase-js refreshes this long before expiry (`EXPIRY_MARGIN_MS`).
  private static let margin: TimeInterval = 90

  static func accessToken(_ server: Server, http: URLSession) async throws -> String? {
    guard let stored = read(),
          let access = stored["access_token"] as? String,
          let refresh = stored["refresh_token"] as? String
    else { return nil }
    let expiresAt = (stored["expires_at"] as? NSNumber)?.doubleValue ?? 0
    if expiresAt - Date().timeIntervalSince1970 > margin { return access }

    var request = server.request("auth/v1/token?grant_type=refresh_token", token: nil)
    request.httpBody = try JSONSerialization.data(withJSONObject: ["refresh_token": refresh])
    let (data, response) = try await http.data(for: request)
    guard (response as? HTTPURLResponse)?.statusCode == 200,
          var session = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
          let fresh = session["access_token"] as? String,
          session["refresh_token"] is String
    else { return nil }
    if session["expires_at"] == nil, let expiresIn = (session["expires_in"] as? NSNumber)?.doubleValue {
      session["expires_at"] = Int(Date().timeIntervalSince1970 + expiresIn)
    }
    // Unless the app refreshed it meanwhile: then the app's session stands, and this token still works.
    if (read()?["refresh_token"] as? String) == refresh { write(session) }
    return fresh
  }

  private static func read() -> [String: Any]? {
    var query = item
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    query[kSecReturnData as String] = true
    var result: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
    return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
  }

  private static func write(_ session: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: session) else { return }
    SecItemUpdate(item as CFDictionary, [kSecValueData as String: data] as CFDictionary)
  }
}
