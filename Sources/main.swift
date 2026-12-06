import Cocoa
import WebKit
import UniformTypeIdentifiers

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    static var shared: AppDelegate?

    private var statusItem: NSStatusItem!
    private var window: NSWindow!
    private var webView: WKWebView!
    private var store: UsageStore!
    private var collector: UsageCollector!
    private var pomodoro: PomodoroManager!
    private var pomodoroStartItem: NSMenuItem?
    private var pomodoroStopItem: NSMenuItem?
    private var menuTimer: Timer?
    private var statusMenu: NSMenu!
    private var todayItem: NSMenuItem!
    private var currentItem: NSMenuItem!
    private var pauseItem: NSMenuItem!
    private var lastWebLoad = Date.distantPast
    private let loginItem = LoginItemManager()
    private var launchInBackground = false
    private var loginItemMenuItem: NSMenuItem?
    private var accessibilityItem: NSMenuItem?

    func applicationDidFinishLaunching(_ notification: Notification) {
        launchInBackground = CommandLine.arguments.contains(LoginItemManager.backgroundArgument)
        NSApp.setActivationPolicy(.accessory)
        setupMainMenu()
        if let iconURL = Bundle.main.url(forResource: "AppIcon", withExtension: "icns"), let icon = NSImage(contentsOf: iconURL) {
            NSApp.applicationIconImage = icon
        }

        store = UsageStore()
        collector = UsageCollector(store: store)
        collector.onChange = { [weak self] in
            self?.refreshStatus()
        }
        pomodoro = PomodoroManager(directoryURL: store.directoryURL)
        pomodoro.onUpdate = { [weak self] in
            self?.refreshStatus()
            self?.pushPomodoroToWeb()
        }
        pomodoro.onPhaseChange = { [weak self] phase in
            guard let self else { return }
            self.refreshStatus()
            self.pushPomodoroToWeb()
            if phase == .review {
                self.showWindow()
                self.evaluateJS("window.TT && TT.nativeUI && TT.nativeUI.openPomodoroReview && TT.nativeUI.openPomodoroReview()")
            }
        }
        pomodoro.onDailyPrompt = { [weak self] in
            guard let self else { return }
            self.showWindow()
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) {
                self.evaluateJS("window.TT && TT.nativeUI && TT.nativeUI.openDailyPrompt && TT.nativeUI.openDailyPrompt()")
            }
        }

        setupStatusItem()
        setupWindow()
        refreshStatus()
        collector.start()

        menuTimer = Timer.scheduledTimer(withTimeInterval: 5.0, repeats: true) { [weak self] _ in
            self?.refreshStatus()
        }
        if let menuTimer { RunLoop.main.add(menuTimer, forMode: .common) }

        if !launchInBackground { showWindow() }
    }

    func applicationWillTerminate(_ notification: Notification) {
        pomodoro?.invalidateTimers()
        collector?.stop()
        store?.save()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        false
    }

    // MARK: - Main menu（让 WKWebView 的 Cmd+C / Cmd+V 可用）

    private func setupMainMenu() {
        let mainMenu = NSMenu()

        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu(title: "时迹")
        let quit = NSMenuItem(title: "退出时迹", action: #selector(quitAction), keyEquivalent: "q")
        quit.target = self
        appMenu.addItem(quit)
        appMenuItem.submenu = appMenu

        let editMenuItem = NSMenuItem()
        mainMenu.addItem(editMenuItem)
        let editMenu = NSMenu(title: "编辑")
        func addEdit(_ title: String, _ action: String, _ key: String) {
            let item = NSMenuItem(title: title, action: Selector((action)), keyEquivalent: key)
            item.target = nil
            editMenu.addItem(item)
        }
        addEdit("撤销", "undo:", "z")
        addEdit("重做", "redo:", "Z")
        editMenu.addItem(NSMenuItem.separator())
        addEdit("剪切", "cut:", "x")
        addEdit("复制", "copy:", "c")
        addEdit("粘贴", "paste:", "v")
        addEdit("全选", "selectAll:", "a")
        editMenuItem.submenu = editMenu

        NSApp.mainMenu = mainMenu
    }

    // MARK: - Menu bar

    private func setupStatusItem() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        if let button = statusItem.button {
            button.title = "时迹"
            button.font = NSFont.systemFont(ofSize: 12, weight: .medium)
        }

        statusMenu = NSMenu()
        currentItem = NSMenuItem(title: "当前：暂无记录", action: nil, keyEquivalent: "")
        currentItem.isEnabled = false
        statusMenu.addItem(currentItem)

        todayItem = NSMenuItem(title: "今天：0 分钟", action: nil, keyEquivalent: "")
        todayItem.isEnabled = false
        statusMenu.addItem(todayItem)

        statusMenu.addItem(NSMenuItem.separator())

        let openItem = NSMenuItem(title: "打开时迹", action: #selector(openWindowAction), keyEquivalent: "o")
        openItem.target = self
        statusMenu.addItem(openItem)

        pomodoroStartItem = NSMenuItem(title: "开始专注…", action: #selector(openPomodoroStartAction), keyEquivalent: "t")
        pomodoroStartItem?.target = self
        statusMenu.addItem(pomodoroStartItem!)

        pomodoroStopItem = NSMenuItem(title: "结束当前专注", action: #selector(stopPomodoroAction), keyEquivalent: "")
        pomodoroStopItem?.target = self
        statusMenu.addItem(pomodoroStopItem!)

        pauseItem = NSMenuItem(title: "暂停记录", action: #selector(togglePauseAction), keyEquivalent: "p")
        pauseItem.target = self
        statusMenu.addItem(pauseItem)

        let refreshItem = NSMenuItem(title: "刷新仪表盘", action: #selector(refreshWebAction), keyEquivalent: "r")
        refreshItem.target = self
        statusMenu.addItem(refreshItem)

        let healthItem = NSMenuItem(title: "导入 Apple 健康数据…", action: #selector(importHealthAction), keyEquivalent: "")
        healthItem.target = self
        statusMenu.addItem(healthItem)

        accessibilityItem = NSMenuItem(title: "辅助功能权限（识别媒体标题）…", action: #selector(openAccessibilityAction), keyEquivalent: "")
        accessibilityItem?.target = self
        statusMenu.addItem(accessibilityItem!)

        loginItemMenuItem = NSMenuItem(title: "开机自启", action: #selector(toggleLoginItemAction), keyEquivalent: "")
        loginItemMenuItem?.target = self
        statusMenu.addItem(loginItemMenuItem!)

        let folderItem = NSMenuItem(title: "打开数据文件夹", action: #selector(openDataFolderAction), keyEquivalent: "")
        folderItem.target = self
        statusMenu.addItem(folderItem)

        let exportItem = NSMenuItem(title: "导出数据…", action: #selector(exportDataAction), keyEquivalent: "e")
        exportItem.target = self
        statusMenu.addItem(exportItem)

        statusMenu.addItem(NSMenuItem.separator())

        let quitItem = NSMenuItem(title: "退出时迹", action: #selector(quitAction), keyEquivalent: "q")
        quitItem.target = self
        statusMenu.addItem(quitItem)

        statusItem.menu = statusMenu
    }

    private func refreshStatus() {
        guard collector != nil, statusItem != nil, todayItem != nil else { return }
        let seconds = collector.todaySeconds()
        let minutes = Int(seconds / 60)
        if let button = statusItem.button {
            if let active = pomodoro.active, active.status == .running {
                let rem = pomodoro.remainingSeconds()
                let mm = String(format: "%02d:%02d", rem / 60, rem % 60)
                button.title = active.phase == .focus ? "专注 " + mm : "休息 " + mm
            } else if pomodoro.active?.phase == .review {
                button.title = "时迹 待核对"
            } else {
                button.title = "时迹 " + compactDuration(minutes)
            }
        }
        let running = pomodoro.active?.status == .running
        pomodoroStartItem?.isHidden = running || pomodoro.active?.phase == .review
        pomodoroStopItem?.isHidden = !running && pomodoro.active?.phase != .review
        if pomodoro.active?.phase == .review {
            pomodoroStopItem?.title = "核对当前专注"
        } else {
            pomodoroStopItem?.title = "结束当前专注"
        }
        todayItem?.title = "今天前台：\(durationText(minutes))"
        if collector.paused {
            currentItem?.title = "当前：已暂停"
        } else if let app = collector.currentAppName {
            currentItem?.title = "当前：\(app)"
        } else {
            currentItem?.title = "当前：暂无前台应用"
        }
        pauseItem?.title = collector.paused ? "继续记录" : "暂停记录"
        loginItemMenuItem?.state = loginItem.isEnabled ? .on : .off
        accessibilityItem?.title = AccessibilityPermission.isTrusted()
            ? "辅助功能权限（媒体识别已开启）"
            : "辅助功能权限（识别媒体标题）…"
    }

    private func compactDuration(_ minutes: Int) -> String {
        if minutes < 1 { return "0m" }
        let h = minutes / 60
        let m = minutes % 60
        if h > 0 && m > 0 { return "\(h)h\(String(format: "%02d", m))m" }
        if h > 0 { return "\(h)h" }
        return "\(m)m"
    }

    private func durationText(_ minutes: Int) -> String {
        if minutes < 1 { return "不到 1 分钟" }
        let h = minutes / 60
        let m = minutes % 60
        if h > 0 && m > 0 { return "\(h) 小时 \(m) 分" }
        if h > 0 { return "\(h) 小时" }
        return "\(m) 分钟"
    }

    @objc private func openWindowAction() { showWindow() }
    @objc private func togglePauseAction() {
        collector.setPaused(!collector.paused)
        refreshStatus()
    }
    @objc private func openPomodoroStartAction() {
        pomodoro.requestNotificationPermission()
        showWindow()
        evaluateJS("window.TT && TT.nativeUI && TT.nativeUI.openPomodoroStart && TT.nativeUI.openPomodoroStart()")
    }

    @objc private func stopPomodoroAction() {
        if pomodoro.active?.phase == .review {
            showWindow()
            evaluateJS("window.TT && TT.nativeUI && TT.nativeUI.openPomodoroReview && TT.nativeUI.openPomodoroReview()")
            return
        }
        pomodoro.stop(reason: "menu")
        refreshStatus()
        pushPomodoroToWeb()
    }

    private func evaluateJS(_ script: String) {
        guard webView != nil else { return }
        webView.evaluateJavaScript(script, completionHandler: nil)
    }

    @objc private func refreshWebAction() { reloadWebView() }
    @objc private func toggleLoginItemAction() {
        do {
            try loginItem.setEnabled(!loginItem.isEnabled)
            refreshStatus()
        } catch {
            let alert = NSAlert()
            alert.messageText = "设置开机自启失败"
            alert.informativeText = error.localizedDescription
            alert.alertStyle = .warning
            alert.addButton(withTitle: "好")
            alert.runModal()
        }
    }

    @objc private func openAccessibilityAction() {
        _ = AccessibilityPermission.isTrusted(prompt: true)
        AccessibilityPermission.openSettings()
        let alert = NSAlert()
        alert.messageText = "开启媒体标题识别"
        alert.informativeText = "在「系统设置 → 隐私与安全性 → 辅助功能」中勾选「时迹」。开启后，时迹才能读取当前窗口标题来识别视频内容；不读取窗口内容，也不截屏。"
        alert.alertStyle = .informational
        alert.addButton(withTitle: "好")
        alert.runModal()
    }

    @objc private func openDataFolderAction() {
        NSWorkspace.shared.open(store.directoryURL)
    }
    @objc private func importHealthAction() {
        NSApp.activate(ignoringOtherApps: true)
        let panel = NSOpenPanel()
        panel.title = "选择 Apple 健康导出文件"
        panel.message = "在 iPhone「健康」App 中：头像 → 导出所有健康数据，AirDrop 到 Mac 后解压，选择 export.xml。只读取睡眠和运动记录。"
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        if let xmlType = UTType(filenameExtension: "xml") {
            panel.allowedContentTypes = [xmlType]
        }
        panel.begin { [weak self] response in
            guard let self, response == .OK, let url = panel.url else { return }
            self.showWindow()
            DispatchQueue.global(qos: .userInitiated).async {
                do {
                    let events = try HealthImporter().parse(url: url)
                    DispatchQueue.main.async {
                        self.store.replaceHealthEvents(events)
                        let sleepCount = events.filter { $0.kind == "sleep" }.count
                        let workoutCount = events.filter { $0.kind == "workout" }.count
                        let alert = NSAlert()
                        alert.messageText = events.isEmpty ? "没有找到睡眠或运动记录" : "健康数据已导入"
                        alert.informativeText = events.isEmpty
                            ? "请确认选择的是健康 App 导出的 export.xml，且其中包含睡眠/运动数据。"
                            : "睡眠 \(sleepCount) 条，运动 \(workoutCount) 条。仪表盘已刷新。"
                        alert.alertStyle = .informational
                        alert.addButton(withTitle: "好")
                        alert.runModal()
                        self.reloadWebView()
                    }
                } catch {
                    DispatchQueue.main.async {
                        let alert = NSAlert()
                        alert.messageText = "导入失败"
                        alert.informativeText = error.localizedDescription
                        alert.alertStyle = .warning
                        alert.addButton(withTitle: "好")
                        alert.runModal()
                    }
                }
            }
        }
    }

    @objc private func exportDataAction() {
        NSApp.activate(ignoringOtherApps: true)
        let panel = NSSavePanel()
        panel.title = "导出时迹数据"
        panel.nameFieldStringValue = "shiji-export-\(ISO8601DateFormatter().string(from: Date()).prefix(10)).json"
        panel.allowedContentTypes = [.json]
        panel.begin { [weak self] response in
            guard let self, response == .OK, let url = panel.url else { return }
            let encoder = JSONEncoder()
            encoder.dateEncodingStrategy = .iso8601
            encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
            let payload: [String: Any] = [
                "exportedAt": ISO8601DateFormatter().string(from: Date()),
                "sessions": (try? JSONSerialization.jsonObject(with: encoder.encode(self.store.sessions))) ?? [],
                "audio": (try? JSONSerialization.jsonObject(with: encoder.encode(self.store.audioSessions))) ?? [],
                "health": (try? JSONSerialization.jsonObject(with: encoder.encode(self.store.healthEvents))) ?? [],
                "corrections": (try? JSONSerialization.jsonObject(with: encoder.encode(self.store.corrections.all()))) ?? []
            ]
            do {
                let data = try JSONSerialization.data(withJSONObject: payload, options: [.prettyPrinted, .sortedKeys])
                try data.write(to: url, options: .atomic)
                NSWorkspace.shared.activateFileViewerSelecting([url])
            } catch {
                let alert = NSAlert()
                alert.messageText = "导出失败"
                alert.informativeText = error.localizedDescription
                alert.alertStyle = .warning
                alert.addButton(withTitle: "好")
                alert.runModal()
            }
        }
    }

    private func classifyToday() {
        let cfg = store.aiConfig.config
        guard cfg.enabled, !cfg.apiKey.isEmpty else { return }
        let cal = Calendar.current
        let start = cal.startOfDay(for: Date())
        let candidates = store.sessions.filter { $0.end > start && $0.source != "self" && $0.category != "sleep" && $0.category != "exercise" }
        guard !candidates.isEmpty else { return }
        let requests = candidates.map {
            AIClassifyRequest(id: $0.id, appName: $0.appName, title: $0.windowTitle ?? "", categoryHint: $0.category)
        }
        let intent = pomodoro.active?.phase == .focus ? pomodoro.active?.title : nil
        AIClassifier.classify(requests: requests, intent: intent, config: cfg) { [weak self] result in
            guard let self else { return }
            switch result {
            case .success(let list):
                var changed = 0
                for item in list where self.store.updateSession(id: item.id, category: item.category, aiLabel: item.label) {
                    changed += 1
                }
                self.reloadWebView()
                let alert = NSAlert()
                alert.messageText = "AI 分类完成"
                alert.informativeText = "已更新 \(changed) 条记录。"
                alert.alertStyle = .informational
                alert.addButton(withTitle: "好")
                alert.runModal()
            case .failure(let error):
                let alert = NSAlert()
                alert.messageText = "AI 分类失败"
                alert.informativeText = error.localizedDescription
                alert.alertStyle = .warning
                alert.addButton(withTitle: "好")
                alert.runModal()
            }
        }
    }

    @objc private func quitAction() {
        collector?.stop()
        store?.save()
        NSApp.terminate(nil)
    }

    // MARK: - Window & WebView

    private func setupWindow() {
        let rect = NSRect(x: 0, y: 0, width: 1280, height: 860)
        window = NSWindow(contentRect: rect,
                          styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered,
                          defer: false)
        window.title = "时迹"
        window.titlebarAppearsTransparent = false
        window.titleVisibility = .visible
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.minSize = NSSize(width: 980, height: 680)
        window.center()

        webView = makeWebView()
        window.contentView = webView
    }

    private func makeWebView() -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        let controller = WKUserContentController()
        controller.add(self, name: "shiji")
        configuration.userContentController = controller
        let web = WKWebView(frame: .zero, configuration: configuration)
        web.navigationDelegate = self
        web.setValue(false, forKey: "drawsBackground")
        return web
    }

    private func snapshotExtras() -> [String: Any] {
        let ai = store.aiConfig.config
        let mem = store.corrections.all()
        return [
            "audioEnabled": collector.audioTrackingEnabled,
            "ai": [
                "enabled": ai.enabled,
                "baseURL": ai.baseURL,
                "model": ai.model,
                "hasKey": !ai.apiKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ],
            "correctionsCount": mem.count,
            "pomodoro": pomodoroSnapshot()
        ]
    }

    private func pomodoroSnapshot() -> [String: Any] {
        var activeObj: Any = NSNull()
        if let active = pomodoro.active {
            activeObj = [
                "id": active.id,
                "title": active.title,
                "intentCategory": active.intentCategory,
                "focusMinutes": active.focusMinutes,
                "breakMinutes": active.breakMinutes,
                "startedAt": ISO8601DateFormatter().string(from: active.startedAt),
                "focusEndsAt": ISO8601DateFormatter().string(from: active.focusEndsAt),
                "breakEndsAt": active.breakEndsAt.map { ISO8601DateFormatter().string(from: $0) } ?? NSNull(),
                "phase": active.phase.rawValue,
                "status": active.status.rawValue,
                "reviewedAt": active.reviewedAt.map { ISO8601DateFormatter().string(from: $0) } ?? NSNull(),
                "reviewNote": active.reviewNote ?? "",
                "reviewAccepted": active.reviewAccepted ?? false,
                "remaining": pomodoro.remainingSeconds(),
                "progress": pomodoro.progress()
            ]
        }
        return [
            "active": activeObj,
            "schedule": [
                "enabled": pomodoro.schedule.enabled,
                "weekdays": Array(pomodoro.schedule.weekdays).sorted(),
                "hour": pomodoro.schedule.hour,
                "minute": pomodoro.schedule.minute
            ],
            "notificationsAvailable": pomodoro.notificationsAvailable
        ]
    }

    private func pushPomodoroToWeb() {
        guard let webView else { return }
        let payload = pomodoroSnapshot()
        guard let data = try? JSONSerialization.data(withJSONObject: payload),
              let json = String(data: data, encoding: .utf8) else { return }
        webView.evaluateJavaScript("window.dispatchEvent(new CustomEvent('shiji:pomodoro',{detail:\(json)}))", completionHandler: nil)
    }

    private func installSnapshotScript(on controller: WKUserContentController) {
        controller.removeAllUserScripts()
        let json = collector.snapshotJSON(extras: snapshotExtras())
        let source = """
        window.__SHIJI_NATIVE__ = true;
        window.__SHIJI_BOOTSTRAP__ = \(json);
        """
        controller.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    private func loadWebView() {
        guard let htmlURL = Bundle.main.url(forResource: "native", withExtension: "html", subdirectory: "web") else {
            loadErrorPage("找不到 native.html。请重新运行 build.sh 生成 App。")
            return
        }
        guard let controller = webView?.configuration.userContentController else { return }
        installSnapshotScript(on: controller)
        lastWebLoad = Date()
        webView.loadFileURL(htmlURL, allowingReadAccessTo: htmlURL.deletingLastPathComponent())
    }

    private func reloadWebView() {
        guard window != nil else { return }
        if webView == nil {
            webView = makeWebView()
            window.contentView = webView
        }
        loadWebView()
    }

    private func loadErrorPage(_ message: String) {
        let safe = message.replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
        let html = """
        <!doctype html><meta charset="utf-8">
        <style>body{font-family:-apple-system,"PingFang SC";background:#F5F2EC;color:#1A1917;display:grid;place-items:center;height:100vh;margin:0}
        .box{max-width:480px;padding:32px;border:1px solid #e5dfd4;border-radius:24px;background:#fff;box-shadow:0 20px 60px rgba(0,0,0,.08)}
        h1{font-size:20px;margin:0 0 10px}p{font-size:13px;line-height:1.7;color:#6b665d}</style>
        <div class="box"><h1>时迹启动失败</h1><p>\(safe)</p><p>请在项目目录运行 <code>bash shiji-app/build.sh</code> 后重新打开。</p></div>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }

    private func showWindow() {
        guard window != nil else { return }
        NSApp.activate(ignoringOtherApps: true)
        if webView == nil || webView.url == nil {
            reloadWebView()
        }
        window.makeKeyAndOrderFront(nil)
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        sender.orderOut(nil)
        return false
    }

    func windowDidBecomeKey(_ notification: Notification) {
        if Date().timeIntervalSince(lastWebLoad) > 45 {
            reloadWebView()
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {}

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        NSLog("Shiji: webview didFail \(error)")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        NSLog("Shiji: webview didFailProvisional \(error)")
    }

    // MARK: - JS bridge

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let type = body["type"] as? String else { return }
        switch type {
        case "setPaused":
            if let paused = body["paused"] as? Bool {
                collector.setPaused(paused)
                refreshStatus()
            }
        case "refresh":
            reloadWebView()
        case "openDataFolder":
            NSWorkspace.shared.open(store.directoryURL)
        case "importHealth":
            importHealthAction()
        case "openAccessibility":
            openAccessibilityAction()
        case "toggleLoginItem":
            if let enabled = body["enabled"] as? Bool {
                do {
                    try loginItem.setEnabled(enabled)
                    refreshStatus()
                } catch {
                    NSLog("Shiji: failed to update login item: \(error)")
                }
            }
        case "correctSession":
            if let id = body["id"] as? String, let category = body["category"] as? String,
               store.updateSession(id: id, category: category),
               let session = store.session(withId: id) {
                _ = store.corrections.remember(
                    appId: session.appId,
                    appName: session.appName,
                    title: session.windowTitle,
                    category: category,
                    reason: "手动纠正"
                )
            }
        case "setAudioEnabled":
            if let enabled = body["enabled"] as? Bool {
                collector.setAudioTrackingEnabled(enabled)
            }
        case "saveAIConfig":
            if let dict = body["config"] as? [String: Any] {
                var cfg = store.aiConfig.config
                cfg.enabled = dict["enabled"] as? Bool ?? cfg.enabled
                cfg.baseURL = dict["baseURL"] as? String ?? cfg.baseURL
                cfg.model = dict["model"] as? String ?? cfg.model
                if let key = dict["apiKey"] as? String, !key.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    cfg.apiKey = key
                }
                store.aiConfig.update(cfg)
            }
        case "listCorrections":
            let list: [[String: Any]] = store.corrections.all().map { e in
                [
                    "id": e.id,
                    "appName": e.appName,
                    "titleKey": e.titleKey,
                    "category": e.category,
                    "hitCount": e.hitCount,
                    "reason": e.reason ?? ""
                ]
            }
            let data = (try? JSONSerialization.data(withJSONObject: list)) ?? Data("[]".utf8)
            let json = String(data: data, encoding: .utf8) ?? "[]"
            webView.evaluateJavaScript("window.dispatchEvent(new CustomEvent('shiji:corrections',{detail:\(json)}))", completionHandler: nil)
        case "deleteCorrection":
            if let id = body["id"] as? String { store.corrections.remove(id: id) }
        case "classifyToday":
            classifyToday()
        case "pomodoroStart":
            let title = body["title"] as? String ?? "专注"
            let category = body["category"] as? String ?? "study"
            let focus = body["focusMinutes"] as? Int ?? 25
            let rest = body["breakMinutes"] as? Int ?? 5
            _ = pomodoro.start(title: title, category: category, focusMinutes: focus, breakMinutes: rest)
            pomodoro.requestNotificationPermission()
            refreshStatus()
            pushPomodoroToWeb()
        case "pomodoroStop":
            pomodoro.stop(reason: "web")
        case "pomodoroReview":
            let accepted = body["accepted"] as? Bool ?? true
            let note = body["note"] as? String
            pomodoro.submitReview(accepted: accepted, note: note)
            refreshStatus()
            pushPomodoroToWeb()
        case "pomodoroSkipBreak":
            pomodoro.skipBreak()
        case "pomodoroSetSchedule":
            let weekdays = Set((body["weekdays"] as? [Int]) ?? [1,2,3,4,5])
            let hour = body["hour"] as? Int ?? 9
            let minute = body["minute"] as? Int ?? 0
            let enabled = body["enabled"] as? Bool ?? false
            pomodoro.setSchedule(enabled: enabled, weekdays: weekdays, hour: hour, minute: minute)
            if enabled { pomodoro.requestNotificationPermission() }
        default:
            break
        }
    }
}

let cliArgs = CommandLine.arguments
if let index = cliArgs.firstIndex(of: "--import-health"), index + 1 < cliArgs.count {
    let path = cliArgs[index + 1]
    do {
        let events = try HealthImporter().parse(url: URL(fileURLWithPath: path))
        let store = UsageStore()
        store.replaceHealthEvents(events)
        print("imported \(events.count) health events")
        exit(0)
    } catch {
        fputs("health import failed: \(error)\n", stderr)
        exit(1)
    }
}
if cliArgs.contains("--dump-snapshot") {
    let store = UsageStore()
    print(store.snapshotJSON(now: Date(), current: nil, paused: UserDefaults.standard.bool(forKey: "shiji.native.paused"), idleSeconds: 0, idleThreshold: 120))
    exit(0)
}

let app = NSApplication.shared
let delegate = AppDelegate()
AppDelegate.shared = delegate
app.delegate = delegate
app.run()
