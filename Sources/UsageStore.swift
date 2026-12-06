import Foundation

struct StoredSession: Codable {
    var id: String
    var appId: String
    var bundleId: String
    var appName: String
    var appShort: String
    var mark: String
    var color: String
    var category: String
    var start: Date
    var end: Date
    var device: String = "macbook"
    var source: String = "auto"
    var windowTitle: String? = nil
    var note: String? = nil
    var isMedia: Bool? = nil
    var aiLabel: String? = nil
    var aiConfidence: Double? = nil
    var pomodoroId: String? = nil

    var duration: TimeInterval { end.timeIntervalSince(start) }
}

struct HealthEvent: Codable {
    var id: String
    var kind: String          // sleep | workout
    var title: String
    var category: String      // sleep | exercise
    var start: Date
    var end: Date
    var note: String?
    var device: String = "health"

    var duration: TimeInterval { end.timeIntervalSince(start) }
}

struct AudioSession: Codable {
    var id: String
    var appId: String
    var bundleId: String
    var appName: String
    var appShort: String
    var mark: String
    var color: String
    var category: String
    var start: Date
    var end: Date
    var device: String = "macbook"

    var duration: TimeInterval { end.timeIntervalSince(start) }
}

struct ActiveSegment {
    var meta: AppMeta
    var bundleId: String
    var start: Date
    var lastActive: Date
    var windowTitle: String? = nil
    var lastWindowTitle: String? = nil
    var mediaTitles: [String] = []
    var isMedia: Bool = false
    var mediaCategory: String? = nil
    var source: String = "auto"
}

final class UsageStore {
    let fileManager = FileManager.default
    let directoryURL: URL
    let sessionsURL: URL
    let healthURL: URL
    let audioURL: URL
    private(set) var sessions: [StoredSession] = []
    private(set) var healthEvents: [HealthEvent] = []
    private(set) var audioSessions: [AudioSession] = []
    let corrections: CorrectionMemory
    let aiConfig: AIConfigStore

    init() {
        let appSupport = fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        directoryURL = appSupport.appendingPathComponent("Shiji", isDirectory: true)
        sessionsURL = directoryURL.appendingPathComponent("sessions.json")
        healthURL = directoryURL.appendingPathComponent("health.json")
        audioURL = directoryURL.appendingPathComponent("audio.json")
        try? fileManager.createDirectory(at: directoryURL, withIntermediateDirectories: true)
        corrections = CorrectionMemory(directoryURL: directoryURL)
        aiConfig = AIConfigStore(directoryURL: directoryURL)
        load()
    }

    func load() {
        guard let data = try? Data(contentsOf: sessionsURL) else { return }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        if let list = try? decoder.decode([StoredSession].self, from: data) {
            sessions = list.sorted { $0.start < $1.start }
        }
        if let healthData = try? Data(contentsOf: healthURL),
           let health = try? decoder.decode([HealthEvent].self, from: healthData) {
            healthEvents = health.sorted { $0.start < $1.start }
        }
        if let audioData = try? Data(contentsOf: audioURL),
           let audio = try? decoder.decode([AudioSession].self, from: audioData) {
            audioSessions = audio.sorted { $0.start < $1.start }
        }
    }

    func save() {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        do {
            let data = try encoder.encode(sessions)
            try data.write(to: sessionsURL, options: .atomic)
        } catch {
            NSLog("Shiji: failed to save sessions: \(error)")
        }
    }

    func saveHealth() {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        do {
            let data = try encoder.encode(healthEvents)
            try data.write(to: healthURL, options: .atomic)
        } catch {
            NSLog("Shiji: failed to save health data: \(error)")
        }
    }

    func saveAudio() {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        do {
            let data = try encoder.encode(audioSessions)
            try data.write(to: audioURL, options: .atomic)
        } catch {
            NSLog("Shiji: failed to save audio: \(error)")
        }
    }

    func recordAudio(start: Date, end: Date, bundleId: String, appName: String, appShort: String, mark: String, color: String, category: String) {
        guard end.timeIntervalSince(start) >= 3 else { return }
        let meta = AppCatalog.meta(bundleId: bundleId, appName: appName)
        let session = AudioSession(
            id: UUID().uuidString,
            appId: meta.id,
            bundleId: bundleId,
            appName: meta.name,
            appShort: meta.short,
            mark: meta.mark,
            color: meta.color,
            category: category,
            start: start,
            end: end
        )
        audioSessions.append(session)
        audioSessions.sort { $0.start < $1.start }
        trim()
        saveAudio()
    }

    func replaceHealthEvents(_ events: [HealthEvent]) {
        healthEvents = events.sorted { $0.start < $1.start }
        saveHealth()
    }

    func record(start: Date, end: Date, meta: AppMeta, bundleId: String, windowTitle: String? = nil, note: String? = nil, isMedia: Bool = false, category: String? = nil, source: String = "auto", aiLabel: String? = nil, aiConfidence: Double? = nil, pomodoroId: String? = nil) {
        guard end > start else { return }
        let minDuration: TimeInterval = 3
        var cursor = start
        var guardCount = 0

        while cursor < end && guardCount < 10 {
            guardCount += 1
            let cal = Calendar.current
            let dayStart = cal.startOfDay(for: cursor)
            guard let nextDay = cal.date(byAdding: .day, value: 1, to: dayStart) else { break }
            let partEnd = min(end, nextDay)
            let duration = partEnd.timeIntervalSince(cursor)
            if duration >= minDuration {
                sessions.append(StoredSession(
                    id: UUID().uuidString,
                    appId: meta.id,
                    bundleId: bundleId,
                    appName: meta.name,
                    appShort: meta.short,
                    mark: meta.mark,
                    color: meta.color,
                    category: category ?? meta.cat,
                    start: cursor,
                    end: partEnd,
                    source: source,
                    windowTitle: windowTitle,
                    note: note,
                    isMedia: isMedia,
                    aiLabel: aiLabel,
                    aiConfidence: aiConfidence,
                    pomodoroId: pomodoroId
                ))
            }
            cursor = partEnd
        }

        sessions.sort { $0.start < $1.start }
        trim()
        save()
    }

    func trim() {
        guard let cutoff = Calendar.current.date(byAdding: .day, value: -400, to: Date()) else { return }
        sessions.removeAll { $0.end < cutoff }
        audioSessions.removeAll { $0.end < cutoff }
    }

    @discardableResult
    func updateSession(id: String, category: String, aiLabel: String? = nil) -> Bool {
        var changed = false
        for i in sessions.indices where sessions[i].id == id {
            sessions[i].category = category
            if let aiLabel { sessions[i].aiLabel = aiLabel }
            changed = true
        }
        if changed { save() }
        return changed
    }

    func session(withId id: String) -> StoredSession? {
        sessions.first { $0.id == id }
    }

    // MARK: - Snapshot

    private func dayKey(for date: Date) -> String {
        let f = DateFormatter()
        f.calendar = Calendar.current
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = .current
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: date)
    }

    private func hhmm(_ date: Date) -> String {
        let f = DateFormatter()
        f.calendar = Calendar.current
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = .current
        f.dateFormat = "HH:mm"
        return f.string(from: date)
    }

    private var deviceName: String {
        let host = Host.current().localizedName?.trimmingCharacters(in: .whitespacesAndNewlines)
        if let host, !host.isEmpty { return host }
        return "本机 Mac"
    }

    private var platformName: String {
        let v = ProcessInfo.processInfo.operatingSystemVersion
        return "macOS \(v.majorVersion).\(v.minorVersion)"
    }

    private func splitForSnapshot(_ session: StoredSession, into days: inout [String: [[String: Any]]]) {
        var cursor = session.start
        while cursor < session.end {
            let cal = Calendar.current
            let dayStart = cal.startOfDay(for: cursor)
            guard let nextDay = cal.date(byAdding: .day, value: 1, to: dayStart) else { break }
            let partEnd = min(session.end, nextDay)
            let startMin = Int(floor(partEnd.timeIntervalSince(dayStart) > 0 ? cursor.timeIntervalSince(dayStart) / 60 : 0))
            let endMin = Int(ceil(partEnd.timeIntervalSince(dayStart) / 60))
            if endMin > startMin {
                let key = dayKey(for: cursor)
                let obj: [String: Any] = [
                    "id": session.id,
                    "appId": session.appId,
                    "device": session.device,
                    "start": startMin,
                    "end": min(1440, endMin),
                    "title": session.windowTitle ?? session.appName,
                    "category": session.category,
                    "source": session.source,
                    "screen": session.source != "self",
                    "focus": 0.75,
                    "note": session.note ?? "",
                    "isMedia": session.isMedia ?? false,
                    "windowTitle": session.windowTitle ?? "",
                    "aiLabel": session.aiLabel ?? "",
                    "aiConfidence": session.aiConfidence ?? 0,
                    "pomodoroId": session.pomodoroId ?? ""
                ]
                days[key, default: []].append(obj)
            }
            cursor = partEnd
        }
    }

    func snapshotJSON(now: Date, current: ActiveSegment?, paused: Bool, idleSeconds: Double, idleThreshold: Double, extras: [String: Any] = [:]) -> String {
        let cal = Calendar.current
        let todayStart = cal.startOfDay(for: now)
        var days: [String: [[String: Any]]] = [:]
        var appMap: [String: AppMeta] = [:]
        let cutoff = cal.date(byAdding: .day, value: -120, to: todayStart) ?? todayStart

        for s in sessions where s.end >= cutoff {
            splitForSnapshot(s, into: &days)
            appMap[s.appId] = AppMeta(id: s.appId, name: s.appName, short: s.appShort, mark: s.mark, color: s.color, cat: s.category)
        }

        for event in healthEvents where event.end >= cutoff {
            var cursor = event.start
            while cursor < event.end {
                let dayStart = cal.startOfDay(for: cursor)
                guard let nextDay = cal.date(byAdding: .day, value: 1, to: dayStart) else { break }
                let partEnd = min(event.end, nextDay)
                let startMin = Int(floor(cursor.timeIntervalSince(dayStart) / 60))
                let endMin = Int(ceil(partEnd.timeIntervalSince(dayStart) / 60))
                if endMin > startMin {
                    let key = dayKey(for: cursor)
                    let obj: [String: Any] = [
                        "id": event.id + "-" + key,
                        "appId": "health",
                        "device": event.device,
                        "start": startMin,
                        "end": min(1440, endMin),
                        "title": event.title,
                        "category": event.category,
                        "source": "health",
                        "screen": false,
                        "focus": 0,
                        "note": event.note ?? "",
                        "isMedia": false,
                        "windowTitle": ""
                    ]
                    days[key, default: []].append(obj)
                }
                cursor = partEnd
            }
            appMap["health"] = AppMeta(id: "health", name: "健康", short: "健康", mark: "健", color: "#30B36A", cat: "life")
        }

        // 进行中的当前段作为一条 session 注入，让仪表盘可以即时看到当前 App。
        if let current {
            let currentEnd = now
            var cursor = current.start
            while cursor < currentEnd {
                let dayStart = cal.startOfDay(for: cursor)
                guard let nextDay = cal.date(byAdding: .day, value: 1, to: dayStart) else { break }
                let partEnd = min(currentEnd, nextDay)
                let startMin = Int(floor(cursor.timeIntervalSince(dayStart) / 60))
                let endMin = Int(ceil(partEnd.timeIntervalSince(dayStart) / 60))
                if endMin > startMin {
                    let key = dayKey(for: cursor)
                    let obj: [String: Any] = [
                        "id": "live-\(Int(current.start.timeIntervalSince1970))-\(key)",
                        "appId": current.meta.id,
                        "device": "macbook",
                        "start": startMin,
                        "end": min(1440, endMin),
                        "title": current.windowTitle ?? current.meta.name,
                        "category": current.mediaCategory ?? current.meta.cat,
                        "source": current.source,
                        "screen": current.source != "self",
                        "focus": 0.75,
                        "note": current.isMedia ? (MediaDetector.mediaNote(titles: current.mediaTitles, category: current.mediaCategory ?? "leisure") ?? "") : "",
                        "isMedia": current.isMedia,
                        "windowTitle": current.windowTitle ?? ""
                    ]
                    days[key, default: []].append(obj)
                }
                cursor = partEnd
            }
            appMap[current.meta.id] = current.meta
        }

        // 菜单栏 / 本机采集卡只统计前台 App，不把睡眠/运动这类健康数据算成"屏幕时间"。
        var todaySeconds: TimeInterval = 0
        var todaySessionCount = 0
        for s in sessions where s.end > todayStart && s.start < now && s.source != "self" {
            let from = max(s.start, todayStart)
            let to = min(s.end, now)
            if to > from { todaySeconds += to.timeIntervalSince(from); todaySessionCount += 1 }
        }
        if let current, current.start < now, !paused, current.source != "self" {
            todaySeconds += now.timeIntervalSince(max(current.start, todayStart))
            todaySessionCount += 1
        }

        var audioDays: [String: [[String: Any]]] = [:]
        for audio in audioSessions where audio.end >= cutoff {
            var cursor = audio.start
            while cursor < audio.end {
                let dayStart = cal.startOfDay(for: cursor)
                guard let nextDay = cal.date(byAdding: .day, value: 1, to: dayStart) else { break }
                let partEnd = min(audio.end, nextDay)
                let startMin = Int(floor(cursor.timeIntervalSince(dayStart) / 60))
                let endMin = Int(ceil(partEnd.timeIntervalSince(dayStart) / 60))
                if endMin > startMin {
                    let key = dayKey(for: cursor)
                    let obj: [String: Any] = [
                        "id": audio.id,
                        "appId": audio.appId,
                        "appName": audio.appName,
                        "start": startMin,
                        "end": min(1440, endMin),
                        "title": audio.appName,
                        "category": audio.category,
                        "color": audio.color
                    ]
                    audioDays[key, default: []].append(obj)
                    appMap[audio.appId] = AppMeta(id: audio.appId, name: audio.appName, short: audio.appShort, mark: audio.mark, color: audio.color, cat: audio.category)
                }
                cursor = partEnd
            }
        }

        var apps: [[String: Any]] = []
        for (_, meta) in appMap.sorted(by: { $0.key < $1.key }) {
            apps.append([
                "id": meta.id,
                "name": meta.name,
                "short": meta.short,
                "mark": meta.mark,
                "color": meta.color,
                "cat": meta.cat
            ])
        }

        let currentApp: Any = current?.meta.name ?? NSNull()
        let currentAppId: Any = current?.meta.id ?? NSNull()
        let currentSince: Any = current.map { hhmm($0.start) } ?? NSNull()
        let currentWindowTitle: Any = current?.windowTitle ?? NSNull()
        let currentIsMedia: Any = current?.isMedia ?? false
        let status: [String: Any] = [
            "tracking": !paused,
            "paused": paused,
            "currentApp": currentApp,
            "currentAppId": currentAppId,
            "currentSince": currentSince,
            "currentWindowTitle": currentWindowTitle,
            "currentIsMedia": currentIsMedia,
            "todayMinutes": Int(round(todaySeconds / 60)),
            "todaySessions": todaySessionCount,
            "idleSeconds": Int(idleSeconds),
            "idleThreshold": Int(idleThreshold),
            "lastSync": "刚刚",
            "accessibility": AccessibilityPermission.isTrusted(),
            "loginAtLogin": LoginItemManager().isEnabled
        ]

        let root: [String: Any] = [
            "version": 1,
            "generatedAt": ISO8601DateFormatter().string(from: now),
            "device": [
                "id": "macbook",
                "name": deviceName,
                "short": "本机",
                "platform": platformName,
                "kind": "laptop",
                "color": "#3B72F6",
                "online": true,
                "lastSync": "刚刚",
                "battery": NSNull(),
                "agent": "native 1.0.0"
            ],
            "status": status,
            "apps": apps,
            "days": days,
            "audioDays": audioDays
        ]

        var merged = root
        for (k, v) in extras { merged[k] = v }

        guard let data = try? JSONSerialization.data(withJSONObject: merged, options: [.sortedKeys]),
              let json = String(data: data, encoding: .utf8) else {
            return "{}"
        }
        return json
    }
}
