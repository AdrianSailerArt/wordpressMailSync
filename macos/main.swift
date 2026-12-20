// Bühnenpost für macOS: eigenes Fenster, Menüleiste und Mitteilungen um den mitgelieferten Server herum.
// Der Server (server/mac.ts) läuft als Unterprozess und endet mit der App.

import AppKit
import ServiceManagement
import UserNotifications
import WebKit

// MARK: - Server

struct ServerMessage: Decodable {
    let type: String
    var url: String?
    var reason: String?
    var message: String?
    var title: String?
    var body: String?
    var tag: String?
}

/// Startet den Server und liest seine Nachrichten (eine JSON-Zeile hinter „@<token> “); alles andere ist Protokoll.
@MainActor
final class Server {
    let token = UUID().uuidString
    let dataDir: URL
    var onMessage: (ServerMessage) -> Void = { _ in }
    /// unerwartetes Ende, nicht beim Beenden der App
    var onExit: () -> Void = {}

    private var process: Process?
    private var input: Pipe?
    private var buffer = Data()

    init(dataDir: URL) { self.dataDir = dataDir }

    var logFile: URL { dataDir.appendingPathComponent("server.log") }
    var hasData: Bool { FileManager.default.fileExists(atPath: dataDir.appendingPathComponent("pressbot.sqlite").path) }

    func start(importFrom: String?) throws {
        let fm = FileManager.default
        try fm.createDirectory(at: dataDir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        // Protokoll nicht endlos wachsen lassen
        let size = (try? fm.attributesOfItem(atPath: logFile.path)[.size] as? Int) ?? 0
        if size > 5_000_000 { try? fm.removeItem(at: logFile) }
        if !fm.fileExists(atPath: logFile.path) { fm.createFile(atPath: logFile.path, contents: nil, attributes: [.posixPermissions: 0o600]) }
        let log = try FileHandle(forWritingTo: logFile)
        try log.seekToEnd()

        let process = Process()
        process.executableURL = Bundle.main.url(forAuxiliaryExecutable: "buehnenpost-server")
        process.currentDirectoryURL = Bundle.main.resourceURL!.appendingPathComponent("server")
        var env = ProcessInfo.processInfo.environment
        env["DATA_DIR"] = dataDir.path
        env["BUEHNENPOST_TOKEN"] = token
        env["BUEHNENPOST_IMPORT"] = importFrom
        process.environment = env

        let input = Pipe(), output = Pipe()
        process.standardInput = input
        process.standardOutput = output
        process.standardError = log
        buffer = Data()
        output.fileHandleForReading.readabilityHandler = { handle in
            let data = handle.availableData
            if data.isEmpty { handle.readabilityHandler = nil }
            DispatchQueue.main.async { MainActor.assumeIsolated { self.receive(data, log: log) } }
        }
        process.terminationHandler = { ended in
            DispatchQueue.main.async {
                MainActor.assumeIsolated {
                    guard self.process === ended else { return }
                    self.process = nil
                    self.onExit()
                }
            }
        }
        try process.run()
        self.process = process
        self.input = input
    }

    private func receive(_ data: Data, log: FileHandle) {
        buffer.append(data)
        let prefix = Data("@\(token) ".utf8)
        while let end = buffer.firstIndex(of: 0x0A) {
            let line = Data(buffer[buffer.startIndex..<end])
            buffer = Data(buffer[buffer.index(after: end)...])
            if line.starts(with: prefix) {
                if let message = try? JSONDecoder().decode(ServerMessage.self, from: Data(line.dropFirst(prefix.count))) { onMessage(message) }
            } else if !line.isEmpty {
                try? log.write(contentsOf: line + Data([0x0A]))
            }
        }
    }

    func stop() {
        guard let process else { return }
        self.process = nil
        try? input?.fileHandleForWriting.close()
        if process.isRunning { process.terminate() }
    }
}

// MARK: - App

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate,
    WKScriptMessageHandlerWithReply, @preconcurrency UNUserNotificationCenterDelegate {
    private var window: NSWindow!
    private var web: WKWebView!
    private var loading: NSStackView!
    private var statusItem: NSStatusItem!
    private var loginItem: NSMenuItem!
    private var server: Server!
    private var base: URL?
    private var failed = false
    /// Mitteilung angeklickt, bevor das Dashboard geladen war
    private var pendingOpen: String?
    private var loaded = false
    private var activity: NSObjectProtocol?

    private let notifyKey = "notifications"
    private let projectDir = Bundle.main.object(forInfoDictionaryKey: "BPProjectDir") as? String

    func applicationDidFinishLaunching(_ notification: Notification) {
        UNUserNotificationCenter.current().delegate = self
        // Zeitpläne sollen auch bei geschlossenem Fenster pünktlich laufen (der Mac darf trotzdem schlafen)
        activity = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "Zeitpläne")
        buildMenu()
        buildWindow()
        buildStatusItem()

        let override = ProcessInfo.processInfo.environment["BUEHNENPOST_DATA_DIR"]
        let dataDir = override.map { URL(fileURLWithPath: $0) }
            ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Buehnenpost")
        server = Server(dataDir: dataDir)
        server.onMessage = { [weak self] in self?.handle($0) }
        server.onExit = { [weak self] in self?.serverEnded() }
        showWindow()
        startFirstTime()
    }

    /// Beim ersten Start fragen, ob die Daten aus dem Projektordner mitkommen
    private func startFirstTime() {
        guard !server.hasData, let projectDir,
              FileManager.default.fileExists(atPath: projectDir + "/data/pressbot.sqlite") else { return startServer(importFrom: nil) }
        let alert = NSAlert()
        alert.messageText = "Bisherige Daten übernehmen?"
        alert.informativeText = "Einstellungen, Postfächer, Entwürfe, Bilder und Kalenderquellen werden aus\n\(projectDir)\nkopiert. Das Original bleibt unverändert."
        alert.addButton(withTitle: "Übernehmen")
        alert.addButton(withTitle: "Leer beginnen")
        alert.addButton(withTitle: "Beenden")
        switch alert.runModal() {
        case .alertFirstButtonReturn: startServer(importFrom: projectDir)
        case .alertSecondButtonReturn: startServer(importFrom: nil)
        default: NSApp.terminate(nil)
        }
    }

    private func startServer(importFrom: String?) {
        failed = false
        setLoading(true)
        retryImport = importFrom
        do { try server.start(importFrom: importFrom) } catch { showFailure("Der Server ließ sich nicht starten", error.localizedDescription) }
    }
    private var retryImport: String?

    private func handle(_ message: ServerMessage) {
        switch message.type {
        case "ready":
            guard let url = message.url.flatMap(URL.init(string:)) else { return }
            base = url
            web.load(URLRequest(url: url))
        case "failed":
            failed = true
            if message.reason == "port" {
                showFailure("Bühnenpost läuft schon",
                            "\(message.message ?? "Der Port ist belegt")\n\nBeende den Server im Terminal (Ctrl + C) oder den Autostart und versuche es erneut.")
            } else {
                showFailure("Der Server ließ sich nicht starten", message.message ?? "Unbekannter Fehler")
            }
        case "notify":
            guard UserDefaults.standard.bool(forKey: notifyKey) else { return }
            let content = UNMutableNotificationContent()
            content.title = message.title ?? "Bühnenpost"
            content.body = message.body ?? ""
            content.sound = .default
            content.userInfo = ["url": message.url ?? "/"]
            UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: message.tag ?? UUID().uuidString, content: content, trigger: nil))
        default: break
        }
    }

    private func serverEnded() {
        // den Grund hat der Server schon gemeldet
        if !failed { showFailure("Der Server wurde unerwartet beendet", "Details stehen im Protokoll.") }
    }

    private func showFailure(_ title: String, _ text: String) {
        failed = true
        base = nil
        setLoading(true)
        showWindow()
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = title
        alert.informativeText = text
        alert.addButton(withTitle: "Erneut versuchen")
        alert.addButton(withTitle: "Protokoll öffnen")
        alert.addButton(withTitle: "Beenden")
        while true {
            switch alert.runModal() {
            case .alertFirstButtonReturn:
                server.stop()
                return startServer(importFrom: retryImport)
            case .alertSecondButtonReturn: openLog()
            default: return NSApp.terminate(nil)
            }
        }
    }

    // MARK: Fenster

    private func buildWindow() {
        let config = WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "buehnenpost")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true

        let spinner = NSProgressIndicator()
        spinner.style = .spinning
        spinner.startAnimation(nil)
        loading = NSStackView(views: [spinner, NSTextField(labelWithString: "Bühnenpost startet …")])
        loading.orientation = .vertical
        loading.spacing = 12

        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 860),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Bühnenpost"
        window.minSize = NSSize(width: 420, height: 500)
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.center()
        window.setFrameAutosaveName("Dashboard")

        let content = window.contentView!
        for view in [web!, loading!] as [NSView] {
            view.translatesAutoresizingMaskIntoConstraints = false
            content.addSubview(view)
        }
        NSLayoutConstraint.activate([
            web.leadingAnchor.constraint(equalTo: content.leadingAnchor), web.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            web.topAnchor.constraint(equalTo: content.topAnchor), web.bottomAnchor.constraint(equalTo: content.bottomAnchor),
            loading.centerXAnchor.constraint(equalTo: content.centerXAnchor), loading.centerYAnchor.constraint(equalTo: content.centerYAnchor),
        ])
        setLoading(true)
    }

    private func setLoading(_ on: Bool) {
        loaded = !on
        loading.isHidden = !on
        web.isHidden = on
    }

    @objc private func showWindow() {
        NSApp.setActivationPolicy(.regular)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    /// Fenster zu = App läuft in der Menüleiste weiter, damit die Zeitpläne laufen
    func windowWillClose(_ notification: Notification) { NSApp.setActivationPolicy(.accessory) }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool { showWindow(); return true }
    func applicationWillTerminate(_ notification: Notification) { server?.stop() }

    // MARK: Menüs

    private func item(_ title: String, _ action: Selector, _ key: String = "", target: AnyObject? = nil) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
        item.target = target
        return item
    }

    private func buildMenu() {
        let main = NSMenu()
        func add(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
            let menu = NSMenu(title: title)
            items.forEach(menu.addItem)
            let holder = NSMenuItem()
            holder.submenu = menu
            main.addItem(holder)
            return menu
        }
        _ = add("Bühnenpost", [
            item("Über Bühnenpost", #selector(NSApplication.orderFrontStandardAboutPanel(_:))), .separator(),
            item("Bühnenpost ausblenden", #selector(NSApplication.hide(_:)), "h"), .separator(),
            item("Bühnenpost beenden", #selector(NSApplication.terminate(_:)), "q"),
        ])
        let redo = item("Wiederholen", Selector(("redo:")), "z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        _ = add("Bearbeiten", [
            item("Widerrufen", Selector(("undo:")), "z"), redo, .separator(),
            item("Ausschneiden", #selector(NSText.cut(_:)), "x"), item("Kopieren", #selector(NSText.copy(_:)), "c"),
            item("Einsetzen", #selector(NSText.paste(_:)), "v"), item("Alles auswählen", #selector(NSText.selectAll(_:)), "a"),
        ])
        _ = add("Darstellung", [
            item("Neu laden", #selector(reload), "r", target: self), .separator(),
            item("Im Browser öffnen", #selector(openInBrowser), "", target: self), item("Protokoll öffnen", #selector(openLog), "", target: self),
        ])
        NSApp.windowsMenu = add("Fenster", [
            item("Dashboard", #selector(showWindow), "1", target: self),
            item("Schließen", #selector(NSWindow.performClose(_:)), "w"), item("Im Dock ablegen", #selector(NSWindow.performMiniaturize(_:)), "m"),
        ])
        NSApp.mainMenu = main
    }

    private func buildStatusItem() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        statusItem.button?.image = NSImage(systemSymbolName: "envelope", accessibilityDescription: "Bühnenpost")
        loginItem = item("Beim Anmelden starten", #selector(toggleLogin), target: self)
        loginItem.state = SMAppService.mainApp.status == .enabled ? .on : .off
        let menu = NSMenu()
        [item("Dashboard öffnen", #selector(showWindow), target: self), item("Im Browser öffnen", #selector(openInBrowser), target: self),
         .separator(), loginItem, .separator(), item("Bühnenpost beenden", #selector(NSApplication.terminate(_:)))].forEach(menu.addItem)
        statusItem.menu = menu
    }

    @objc private func reload() { if let base, loaded { web.load(URLRequest(url: base)) } }
    @objc private func openInBrowser() { if let base { NSWorkspace.shared.open(base) } }
    @objc private func openLog() { NSWorkspace.shared.open(server.logFile) }

    @objc private func toggleLogin() {
        do {
            if SMAppService.mainApp.status == .enabled { try SMAppService.mainApp.unregister() } else { try SMAppService.mainApp.register() }
        } catch { NSAlert(error: error).runModal() }
        if SMAppService.mainApp.status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
        loginItem.state = SMAppService.mainApp.status == .enabled ? .on : .off
    }

    // MARK: Dashboard im Fenster

    private func isOwn(_ url: URL?) -> Bool {
        guard let url, let base else { return false }
        return url.scheme == base.scheme && url.host == base.host && url.port == base.port
    }

    private func openExternally(_ url: URL) {
        if ["http", "https", "mailto"].contains(url.scheme?.lowercased() ?? "") { NSWorkspace.shared.open(url) }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, let frame = action.targetFrame else { return decisionHandler(.allow) } // neues Fenster → createWebViewWith
        let leaves = !isOwn(url) && (frame.isMainFrame || action.navigationType == .linkActivated)
        if leaves && url.scheme != "about" {
            if action.navigationType == .linkActivated { openExternally(url) }
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    /// target="_blank": im Standardbrowser öffnen
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { openExternally(url) }
        return nil
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard base != nil else { return }
        setLoading(false)
        if let url = pendingOpen { pendingOpen = nil; open(mail: url) }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { reload() }

    /// Dashboard-Passwort gesetzt: die App meldet sich mit ihrem eigenen Zufallswert an
    func webView(_ webView: WKWebView, didReceive challenge: URLAuthenticationChallenge, completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        let space = challenge.protectionSpace
        guard space.authenticationMethod == NSURLAuthenticationMethodHTTPBasic, challenge.previousFailureCount == 0,
              space.host == base?.host, space.port == base?.port else { return completionHandler(.performDefaultHandling, nil) }
        completionHandler(.useCredential, URLCredential(user: "app", password: server.token, persistence: .forSession))
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let parts = message.components(separatedBy: "\n\n")
        let alert = NSAlert()
        alert.messageText = parts[0]
        alert.informativeText = parts.dropFirst().joined(separator: "\n\n")
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Abbrechen")
        alert.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.beginSheetModal(for: window) { completionHandler($0 == .OK ? panel.urls : nil) }
    }

    // MARK: Mitteilungen

    /// Glocke im Dashboard (web/src/push.ts): "state", "enable" oder "disable" → "on", "off", "denied"
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        // E-Mails im Rahmen dürfen die Brücke nicht benutzen
        guard message.frameInfo.isMainFrame, isOwn(message.frameInfo.request.url), let action = message.body as? String else {
            return replyHandler(nil, "nicht erlaubt")
        }
        Task { @MainActor in
            let center = UNUserNotificationCenter.current()
            if action == "enable" {
                _ = try? await center.requestAuthorization(options: [.alert, .sound])
                UserDefaults.standard.set(true, forKey: notifyKey)
            } else if action == "disable" {
                UserDefaults.standard.set(false, forKey: notifyKey)
            }
            let status = await center.notificationSettings().authorizationStatus
            let on = UserDefaults.standard.bool(forKey: notifyKey) && status == .authorized
            replyHandler(status == .denied ? "denied" : on ? "on" : "off", nil)
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .sound]
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let url = response.notification.request.content.userInfo["url"] as? String ?? "/"
        // veröffentlichter Beitrag: im Browser zeigen
        if let link = URL(string: url), link.scheme != nil { return openExternally(link) }
        showWindow()
        if loaded { open(mail: url) } else { pendingOpen = url }
    }

    private func open(mail url: String) {
        web.callAsyncJavaScript("window.dispatchEvent(new CustomEvent('buehnenpost:open', { detail: url }))",
                                arguments: ["url": url], in: nil, in: .page)
    }
}

// Schreiben an einen gerade beendeten Server darf die App nicht abschießen
signal(SIGPIPE, SIG_IGN)
let app = NSApplication.shared
let delegate = MainActor.assumeIsolated { AppDelegate() }
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
