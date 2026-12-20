import AppKit
import Foundation
import SwiftUI
import WebKit

// MARK: - TaskList Summary Model

public struct TaskList: Equatable {
    public let id: String
    public let name: String
    public let pending: Int
    public let snoozed: Int
    public let done: Int
    public let next: [String]

    public var summary: String {
        if pending > 0 {
            let base = "\(pending) task\(pending == 1 ? "" : "s")"
            return snoozed > 0 ? "\(base) · \(snoozed) snoozed" : base
        }
        if snoozed > 0 {
            return "\(snoozed) snoozed"
        }
        if done > 0 {
            return "All done"
        }
        return "No tasks yet"
    }

    public static func key(_ name: String) -> String {
        String(name.lowercased().filter { $0.isLetter || $0.isNumber })
    }
}

// MARK: - Persistent WKWebView Wrapper

@MainActor
private struct PersistentWebViewHost: NSViewRepresentable {
    let webView: WKWebView

    func makeNSView(context: Context) -> WKWebView {
        webView
    }

    func updateNSView(_ nsView: WKWebView, context: Context) {}
}

@MainActor
private final class WebNavCoordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
    var onDidFinish: (() -> Void)?
    var allowedPort: Int = 3333

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        onDidFinish?()
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        if let url = navigationAction.request.url {
            if navigationAction.targetFrame == nil {
                NSWorkspace.shared.open(url)
                decisionHandler(.cancel)
                return
            }
            if let scheme = url.scheme?.lowercased(), (scheme == "http" || scheme == "https") {
                let host = url.host?.lowercased() ?? ""
                let port = url.port ?? (scheme == "https" ? 443 : 80)
                let isLocal = (host == "localhost" || host == "127.0.0.1") && port == allowedPort
                if !isLocal && navigationAction.navigationType == .linkActivated {
                    NSWorkspace.shared.open(url)
                    decisionHandler(.cancel)
                    return
                }
            }
        }
        decisionHandler(.allow)
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = "Tiny Projects"
        alert.informativeText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        completionHandler(alert.runModal() == .alertFirstButtonReturn)
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = NSAlert()
        alert.alertStyle = .informational
        alert.messageText = "Tiny Projects"
        alert.informativeText = message
        alert.addButton(withTitle: "OK")
        alert.runModal()
        completionHandler()
    }
}

// MARK: - TinyProjectsEmbed

@MainActor
public final class TinyProjectsEmbed: ObservableObject {
    public enum State: Equatable {
        case idle
        case starting
        case ready
        case failed(String)
    }

    @Published public private(set) var state: State = .idle
    @Published public private(set) var lists: [String: TaskList] = [:]

    public let repoDir: URL
    public let port: Int
    public let dataFileURL: URL

    private let webView: WKWebView
    private let navCoordinator = WebNavCoordinator()
    private var hasLoadedPageOnce = false
    private var pendingFocusProject: String?
    private var ownedServerProcess: Process?
    private var lastObservedMtime: Date?
    private var filePollTimer: Timer?
    private var terminationObserver: NSObjectProtocol?

    private static let colorPalette = [
        "#6366f1", "#ec4899", "#10b981", "#f59e0b",
        "#3b82f6", "#8b5cf6", "#06b6d4", "#f43f5e"
    ]

    public init(repoDir: URL, port: Int = 3333) {
        self.repoDir = repoDir
        self.port = port
        self.dataFileURL = Self.resolveDataFileURL(repoDir: repoDir)

        let config = WKWebViewConfiguration()
        let wv = WKWebView(frame: .zero, configuration: config)
        wv.setValue(false, forKey: "drawsBackground")
        self.webView = wv

        navCoordinator.allowedPort = port
        navCoordinator.onDidFinish = { [weak self] in
            Task { @MainActor in
                self?.handleWebViewLoaded()
            }
        }
        wv.navigationDelegate = navCoordinator
        wv.uiDelegate = navCoordinator

        refreshListsFromDisk(force: true)

        filePollTimer = Timer.scheduledTimer(withTimeInterval: 3.0, repeats: true) { [weak self] _ in
            Task { @MainActor in
                self?.refreshListsFromDisk(force: false)
            }
        }

        terminationObserver = NotificationCenter.default.addObserver(
            forName: NSApplication.willTerminateNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor in
                self?.stopOwnedServer()
            }
        }
    }

    private static func resolveDataFileURL(repoDir: URL) -> URL {
        let env = ProcessInfo.processInfo.environment
        if let p = env["TINY_PROJECTS_DATA_PATH"], !p.isEmpty {
            return URL(fileURLWithPath: (p as NSString).expandingTildeInPath)
        }
        if let p = env["TINY_PROJECTS_DATA"], !p.isEmpty {
            return URL(fileURLWithPath: (p as NSString).expandingTildeInPath)
        }
        // Work laptop keeps data.json right inside local/tiny-projects/data.json
        let localData = repoDir.appendingPathComponent("data.json")
        if FileManager.default.fileExists(atPath: localData.path) {
            return localData
        }
        return URL(fileURLWithPath: ("~/.tiny-projects/data.json" as NSString).expandingTildeInPath)
    }

    // MARK: Task List Queries & Creation

    public func list(named name: String) -> TaskList? {
        lists[TaskList.key(name)]
    }

    public func createList(named name: String) {
        let clean = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty, list(named: clean) == nil else { return }

        let fm = FileManager.default
        let dir = dataFileURL.deletingLastPathComponent()
        try? fm.createDirectory(at: dir, withIntermediateDirectories: true)

        var rootDict: [String: Any] = ["projects": [], "tasks": []]
        if let existingData = try? Data(contentsOf: dataFileURL),
           let parsed = try? JSONSerialization.jsonObject(with: existingData) as? [String: Any] {
            rootDict = parsed
        }

        var projects = (rootDict["projects"] as? [[String: Any]]) ?? []
        let ranks = projects.compactMap { item -> Int? in
            if let r = item["rank"] as? Int { return r }
            if let d = item["rank"] as? Double { return Int(d) }
            return nil
        }
        let nextRank = (ranks.min() ?? 110) - 10
        let color = Self.colorPalette[projects.count % Self.colorPalette.count]
        let timeBase36 = String(Int(Date().timeIntervalSince1970 * 1000), radix: 36)
        let randSuffix = String(Int.random(in: 100...999))

        let newProj: [String: Any] = [
            "id": "proj_\(timeBase36)\(randSuffix)",
            "name": clean,
            "color": color,
            "rank": nextRank
        ]
        projects.append(newProj)
        rootDict["projects"] = projects
        if rootDict["tasks"] == nil {
            rootDict["tasks"] = []
        }

        if let outData = try? JSONSerialization.data(withJSONObject: rootDict, options: [.prettyPrinted]) {
            let tmpURL = dir.appendingPathComponent(".data.tmp.\(UUID().uuidString).json")
            if (try? outData.write(to: tmpURL)) != nil {
                if fm.fileExists(atPath: dataFileURL.path) {
                    _ = try? fm.replaceItemAt(dataFileURL, withItemAt: tmpURL)
                } else {
                    try? fm.moveItem(at: tmpURL, to: dataFileURL)
                }
            }
            try? fm.removeItem(at: tmpURL)
        }

        refreshListsFromDisk(force: true)
    }

    public func refreshListsFromDisk(force: Bool) {
        let fm = FileManager.default
        guard fm.fileExists(atPath: dataFileURL.path),
              let attrs = try? fm.attributesOfItem(atPath: dataFileURL.path),
              let mtime = attrs[.modificationDate] as? Date else {
            if force && !lists.isEmpty {
                lists = [:]
            }
            return
        }

        if !force, let prev = lastObservedMtime, prev == mtime {
            return
        }
        lastObservedMtime = mtime

        guard let data = try? Data(contentsOf: dataFileURL),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return
        }

        let rawProjects = (json["projects"] as? [[String: Any]]) ?? []
        let rawTasks = (json["tasks"] as? [[String: Any]]) ?? []
        let nowMs = Date().timeIntervalSince1970 * 1000.0

        var parsed: [String: TaskList] = [:]
        for proj in rawProjects {
            guard let id = proj["id"] as? String,
                  let name = proj["name"] as? String else { continue }

            let pTasks = rawTasks.filter { ($0["projectId"] as? String) == id }
            var pendingItems: [(title: String, rank: Double)] = []
            var snoozedCount = 0
            var doneCount = 0

            for t in pTasks {
                let completed = (t["completed"] as? Bool) ?? false
                let snoozedUntil: Double = {
                    if let d = t["snoozedUntil"] as? Double { return d }
                    if let i = t["snoozedUntil"] as? Int { return Double(i) }
                    return 0
                }()
                if completed {
                    doneCount += 1
                } else if snoozedUntil > nowMs {
                    snoozedCount += 1
                } else {
                    let title = (t["title"] as? String) ?? ""
                    let rank: Double = {
                        if let d = t["rank"] as? Double { return d }
                        if let i = t["rank"] as? Int { return Double(i) }
                        return 0
                    }()
                    pendingItems.append((title: title, rank: rank))
                }
            }

            pendingItems.sort { $0.rank > $1.rank }
            let topTitles = Array(pendingItems.prefix(5).map(\.title))
            let list = TaskList(
                id: id,
                name: name,
                pending: pendingItems.count,
                snoozed: snoozedCount,
                done: doneCount,
                next: topTitles
            )
            let key = TaskList.key(name)
            if !key.isEmpty {
                parsed[key] = list
            }
        }

        if parsed != lists {
            lists = parsed
        }
    }

    // MARK: Server Lifecycle & WebView Navigation

    public func start() {
        guard state == .idle else { return }
        state = .starting

        Task {
            if await Self.pingServer(port: port) {
                self.markServerReady()
                return
            }

            guard let nodePath = Self.findNodeExecutable() else {
                self.state = .failed("Node.js not found in /opt/homebrew/bin, /usr/local/bin, or /usr/bin.")
                return
            }

            let webServerPath = repoDir.appendingPathComponent("web-server.js").path
            let stdServerPath = repoDir.appendingPathComponent("server.js").path
            let fm = FileManager.default

            let proc = Process()
            proc.executableURL = URL(fileURLWithPath: nodePath)
            proc.currentDirectoryURL = repoDir
            var env = ProcessInfo.processInfo.environment
            env["PORT"] = "\(port)"
            env["TINY_PROJECTS_PORT"] = "\(port)"
            env["TINY_PROJECTS_DATA_PATH"] = dataFileURL.path
            env["TINY_PROJECTS_DATA"] = dataFileURL.path
            proc.environment = env
            proc.standardInput = FileHandle.nullDevice
            proc.standardOutput = FileHandle.nullDevice
            proc.standardError = FileHandle.nullDevice

            if fm.fileExists(atPath: webServerPath) {
                proc.arguments = ["web-server.js"]
            } else if fm.fileExists(atPath: stdServerPath) {
                proc.arguments = ["server.js", "--port", "\(port)"]
            } else {
                self.state = .failed("Neither web-server.js nor server.js found in \(repoDir.path)")
                return
            }

            do {
                try proc.run()
                self.ownedServerProcess = proc
            } catch {
                self.state = .failed("Failed to launch Node server: \(error.localizedDescription)")
                return
            }

            for _ in 0..<24 {
                try? await Task.sleep(nanoseconds: 250_000_000)
                if await Self.pingServer(port: port) {
                    self.markServerReady()
                    return
                }
            }

            self.state = .failed("Tiny Projects server on port \(port) did not respond within 6s.")
        }
    }

    public func retry() {
        stopOwnedServer()
        state = .idle
        start()
    }

    public func reload() {
        refreshListsFromDisk(force: true)
        // Do nothing to the server until the first start()
        guard state == .ready else { return }
        webView.reload()
    }

    public func show(projectNamed name: String?) {
        pendingFocusProject = name
        if state == .idle {
            start()
            return
        }
        if case .failed = state {
            retry()
            return
        }
        if state == .ready {
            if hasLoadedPageOnce {
                applyFocusInWebView(projectNamed: name)
            } else {
                loadInitialURL()
            }
        }
    }

    public func openInBrowser() {
        var urlStr = "http://localhost:\(port)/"
        if let proj = pendingFocusProject,
           let encoded = proj.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) {
            urlStr += "#project=\(encoded)"
        }
        if let url = URL(string: urlStr) {
            NSWorkspace.shared.open(url)
        }
    }

    public var view: AnyView {
        AnyView(EmbedContainerView(embed: self))
    }

    fileprivate var hostedWebView: some View {
        PersistentWebViewHost(webView: webView)
    }

    private func markServerReady() {
        state = .ready
        if !hasLoadedPageOnce {
            loadInitialURL()
        } else if let pending = pendingFocusProject {
            applyFocusInWebView(projectNamed: pending)
        }
    }

    private func loadInitialURL() {
        var urlStr = "http://localhost:\(port)/"
        if let proj = pendingFocusProject,
           let encoded = proj.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) {
            urlStr += "#project=\(encoded)"
        }
        if let url = URL(string: urlStr) {
            webView.load(URLRequest(url: url))
        }
    }

    private func handleWebViewLoaded() {
        hasLoadedPageOnce = true
        if let pending = pendingFocusProject {
            applyFocusInWebView(projectNamed: pending)
        }
    }

    private func applyFocusInWebView(projectNamed name: String?) {
        if let name, !name.isEmpty {
            if let encoded = try? JSONEncoder().encode(name),
               let jsonLiteral = String(data: encoded, encoding: .utf8) {
                webView.evaluateJavaScript("if (typeof focusProject === 'function') { focusProject(\(jsonLiteral)); }", completionHandler: nil)
            }
        } else {
            webView.evaluateJavaScript("if (window.location.hash) { history.replaceState(null, '', window.location.pathname); }", completionHandler: nil)
        }
    }

    private func stopOwnedServer() {
        guard let proc = ownedServerProcess else { return }
        if proc.isRunning {
            proc.terminate()
        }
        ownedServerProcess = nil
    }

    private static func pingServer(port: Int) async -> Bool {
        guard let url = URL(string: "http://127.0.0.1:\(port)/api/data") else { return false }
        var req = URLRequest(url: url)
        req.timeoutInterval = 1.0
        do {
            let (_, resp) = try await URLSession.shared.data(for: req)
            return (resp as? HTTPURLResponse)?.statusCode == 200
        } catch {
            return false
        }
    }

    private static func findNodeExecutable() -> String? {
        let fm = FileManager.default
        var candidates = [
            "/opt/homebrew/bin/node",
            "/usr/local/bin/node",
            "/usr/bin/node"
        ]
        if let envPath = ProcessInfo.processInfo.environment["PATH"] {
            for dir in envPath.split(separator: ":").map(String.init) where !dir.isEmpty {
                candidates.append((dir as NSString).appendingPathComponent("node"))
            }
        }
        return candidates.first { fm.isExecutableFile(atPath: $0) }
    }
}

private struct EmbedContainerView: View {
    @ObservedObject var embed: TinyProjectsEmbed

    var body: some View {
        ZStack {
            Color(nsColor: NSColor(srgbRed: 0x11/255.0, green: 0x12/255.0, blue: 0x10/255.0, alpha: 1))
                .ignoresSafeArea()

            switch embed.state {
            case .idle, .starting:
                VStack(spacing: 10) {
                    ProgressView()
                        .controlSize(.regular)
                    Text("Starting Tiny Projects server…")
                        .font(.system(size: 13))
                        .foregroundColor(.secondary)
                }
                .onAppear {
                    embed.start()
                }

            case .ready:
                embed.hostedWebView

            case .failed(let message):
                VStack(spacing: 12) {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .font(.system(size: 26))
                        .foregroundColor(.orange)
                    Text("Could not open Tiny Projects")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundColor(.white)
                    Text(message)
                        .font(.system(size: 12.5))
                        .foregroundColor(.secondary)
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: 420)
                    HStack(spacing: 10) {
                        Button("Try again") {
                            embed.retry()
                        }
                        Button("Open in browser") {
                            embed.openInBrowser()
                        }
                    }
                }
                .padding(24)
            }
        }
    }
}
