import Foundation
import AppKit
import CoreGraphics

final class UsageCollector: NSObject {
    let store: UsageStore
    private(set) var paused: Bool
    private(set) var current: ActiveSegment?
    private var timer: Timer?
    private var audioTimer: Timer?
    private var audioSince: [String: Date] = [:]
    private var audioNames: [String: String] = [:]
    var audioTrackingEnabled: Bool = UserDefaults.standard.object(forKey: "shiji.audio.enabled") as? Bool ?? true
    private var idleThreshold: TimeInterval = 180
    private let pausedKey = "shiji.native.paused"
    var onChange: (() -> Void)?

    init(store: UsageStore) {
        self.store = store
        self.paused = UserDefaults.standard.bool(forKey: pausedKey)
        super.init()
    }

    func start() {
        timer?.invalidate()
        let t = Timer(timeInterval: 2.0, target: self, selector: #selector(timerTick), userInfo: nil, repeats: true)
        RunLoop.main.add(t, forMode: .common)
        timer = t
        let at = Timer(timeInterval: 5.0, target: self, selector: #selector(audioTick), userInfo: nil, repeats: true)
        RunLoop.main.add(at, forMode: .common)
        audioTimer = at
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(handleSleep), name: NSWorkspace.willSleepNotification, object: nil)
        DistributedNotificationCenter.default().addObserver(self, selector: #selector(handleScreenLock), name: NSNotification.Name("com.apple.screenIsLocked"), object: nil)
        tick()
    }

    func stop() {
        timer?.invalidate()
        timer = nil
        audioTimer?.invalidate()
        audioTimer = nil
        finalizeAudio(at: Date())
        finalizeSegment(at: Date())
        NSWorkspace.shared.notificationCenter.removeObserver(self)
        DistributedNotificationCenter.default().removeObserver(self)
    }

    func setPaused(_ value: Bool) {
        guard paused != value else { return }
        if value {
            finalizeAudio(at: Date())
            finalizeSegment(at: Date())
            current = nil
        }
        paused = value
        UserDefaults.standard.set(value, forKey: pausedKey)
        onChange?()
    }

    @objc private func timerTick() {
        tick()
    }

    @objc private func handleSleep() {
        finalizeAudio(at: Date())
        finalizeSegment(at: Date())
        current = nil
        onChange?()
    }

    @objc private func handleScreenLock() {
        finalizeAudio(at: Date())
        finalizeSegment(at: Date())
        current = nil
        onChange?()
    }

    private func tick() {
        if paused {
            current = nil
            return
        }

        let now = Date()
        let idle = Self.idleSeconds()

        if idle >= idleThreshold && !(current?.isMedia == true || AudioActivity.isPlaying()) {
            if let active = current {
                let end = now.addingTimeInterval(-idle)
                if end > active.start {
                    finalizeSegment(at: end)
                }
                current = nil
                onChange?()
            }
            return
        }

        guard let app = NSWorkspace.shared.frontmostApplication,
              let bundleId = app.bundleIdentifier else {
            if current != nil {
                finalizeSegment(at: now)
                current = nil
                onChange?()
            }
            return
        }

        let isSelf = bundleId == Bundle.main.bundleIdentifier || bundleId == "com.shiji.timetrace"
        if !isSelf && AppCatalog.isExcluded(bundleId) {
            if current != nil {
                finalizeSegment(at: now)
                current = nil
                onChange?()
            }
            return
        }

        let meta = isSelf ? AppCatalog.selfMeta : AppCatalog.meta(bundleId: bundleId, appName: app.localizedName)
        let source = isSelf ? "self" : "auto"

        let windowTitle = !isSelf
            ? AccessibilityPermission.focusedWindowTitle(pid: app.processIdentifier)
            : nil

        if current?.bundleId == bundleId {
            current?.lastActive = now
            if let windowTitle, !windowTitle.isEmpty { current?.windowTitle = windowTitle }
            updateMedia(&current!, title: windowTitle, bundleId: bundleId)
        } else {
            if current != nil { finalizeSegment(at: now) }
            var segment = ActiveSegment(meta: meta, bundleId: bundleId, start: now, lastActive: now, source: source)
            segment.windowTitle = windowTitle
            if !isSelf { updateMedia(&segment, title: windowTitle, bundleId: bundleId) }
            current = segment
            onChange?()
        }
    }

    @objc private func audioTick() {
        guard audioTrackingEnabled else { return }
        audioTickInternal()
    }

    private func audioTickInternal() {
        let now = Date()
        let apps = AudioMonitor.shared.snapshot()
        let front = NSWorkspace.shared.frontmostApplication?.bundleIdentifier

        // 前台播放器已经由屏幕时间记录，不再生成并行音频块。
        var active: [String: AudioApp] = [:]
        for app in apps {
            if app.bundleId == front { continue }
            active[app.bundleId] = app
        }

        // 停止的音频块收尾
        for (bundleId, start) in audioSince {
            if active[bundleId] == nil {
                if now.timeIntervalSince(start) >= 3 {
                    let name = audioNames[bundleId] ?? bundleId
                    store.recordAudio(start: start, end: now, bundleId: bundleId, appName: name, appShort: "", mark: "", color: "", category: "leisure")
                }
                audioSince.removeValue(forKey: bundleId)
                audioNames.removeValue(forKey: bundleId)
            }
        }

        // 新开始的音频块
        for (bundleId, app) in active where audioSince[bundleId] == nil {
            audioSince[bundleId] = now
            audioNames[bundleId] = app.appName
        }
        // 更新名称（App 名可能后到）
        for (bundleId, app) in active { audioNames[bundleId] = app.appName }
    }

    private func finalizeAudio(at end: Date) {
        for (bundleId, start) in audioSince {
            if end.timeIntervalSince(start) >= 3 {
                store.recordAudio(start: start, end: end, bundleId: bundleId, appName: audioNames[bundleId] ?? bundleId, appShort: "", mark: "", color: "", category: "leisure")
            }
        }
        audioSince.removeAll()
        audioNames.removeAll()
    }

    func setAudioTrackingEnabled(_ enabled: Bool) {
        audioTrackingEnabled = enabled
        UserDefaults.standard.set(enabled, forKey: "shiji.audio.enabled")
        if !enabled { finalizeAudio(at: Date()) }
        onChange?()
    }

    private func updateMedia(_ segment: inout ActiveSegment, title: String?, bundleId: String) {
        guard let title else { return }
        let audio = AudioActivity.isPlaying()
        let looks = MediaDetector.looksLikeMedia(title: title, bundleId: bundleId, audioPlaying: audio, previousTitle: segment.lastWindowTitle)
        if looks {
            if !segment.isMedia {
                segment.isMedia = true
                segment.mediaTitles = [title]
                segment.windowTitle = title
            } else if title != segment.lastWindowTitle && !segment.mediaTitles.contains(title) {
                segment.mediaTitles.append(title)
                segment.windowTitle = title
            }
            segment.mediaCategory = MediaDetector.classify(title: segment.mediaTitles.joined(separator: " "))
        }
        segment.lastWindowTitle = title
    }

    private func finalizeSegment(at end: Date) {
        guard let active = current else { return }
        let actualEnd = max(active.start, end)
        if actualEnd.timeIntervalSince(active.start) >= 3 {
            let note = active.isMedia
                ? MediaDetector.mediaNote(titles: active.mediaTitles, category: active.mediaCategory ?? "leisure")
                : nil
            var category = active.mediaCategory
            var aiLabel: String? = nil
            var aiConfidence: Double? = nil
            if let hit = store.corrections.match(appId: active.meta.id, title: active.windowTitle) {
                category = hit.category
                aiLabel = hit.reason ?? "纠正记忆"
                aiConfidence = 1.0
                store.corrections.noteHit(hit.id)
            }
            store.record(
                start: active.start,
                end: actualEnd,
                meta: active.meta,
                bundleId: active.bundleId,
                windowTitle: active.windowTitle,
                note: note,
                isMedia: active.isMedia,
                category: category,
                source: active.source,
                aiLabel: aiLabel,
                aiConfidence: aiConfidence
            )
        }
        current = nil
        onChange?()
    }

    func idleSeconds() -> Double {
        Self.idleSeconds()
    }

    var idleThresholdSeconds: Double { idleThreshold }

    static func idleSeconds() -> Double {
        let types: [CGEventType] = [
            .keyDown, .mouseMoved, .leftMouseDown, .rightMouseDown,
            .scrollWheel, .otherMouseDown, .otherMouseUp, .flagsChanged
        ]
        var minValue = 24.0 * 60 * 60
        for type in types {
            let value = CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: type)
            if value < minValue { minValue = value }
        }
        return max(0, minValue)
    }

    func todaySeconds(now: Date = Date()) -> TimeInterval {
        let start = Calendar.current.startOfDay(for: now)
        var total: TimeInterval = 0
        for s in store.sessions where s.end > start && s.start < now && s.source != "self" {
            let from = max(s.start, start)
            let to = min(s.end, now)
            if to > from { total += to.timeIntervalSince(from) }
        }
        if let active = current, active.start < now {
            total += now.timeIntervalSince(max(active.start, start))
        }
        return total
    }

    func snapshotJSON(extras: [String: Any] = [:]) -> String {
        store.snapshotJSON(
            now: Date(),
            current: paused ? nil : current,
            paused: paused,
            idleSeconds: idleSeconds(),
            idleThreshold: idleThreshold,
            extras: extras
        )
    }

    var currentAppName: String? {
        current?.meta.name
    }

    var tracking: Bool { !paused }
}
