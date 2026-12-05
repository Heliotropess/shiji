import Foundation

/// 用户纠正记忆：键 = app + 内容特征（窗口标题归一化）。
/// 命中后直接使用，不再调用 AI；用户可在设置里查看/删除。
struct CorrectionEntry: Codable, Identifiable {
    var id: String
    var appId: String
    var appName: String
    var titleKey: String
    var category: String
    var reason: String?
    var createdAt: Date
    var updatedAt: Date
    var hitCount: Int
}

final class CorrectionMemory {
    private let fileURL: URL
    private(set) var entries: [CorrectionEntry] = []
    private let lock = NSLock()

    init(directoryURL: URL) {
        self.fileURL = directoryURL.appendingPathComponent("corrections.json")
        load()
    }

    static func normalize(_ title: String?) -> String {
        guard let title, !title.isEmpty else { return "" }
        var s = title.lowercased()
        s = s.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        s = s.replacingOccurrences(of: #"[\p{P}\p{S}]+"#, with: " ", options: .regularExpression)
        s = s.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.count > 80 { s = String(s.prefix(80)) }
        return s
    }

    /// 先找 app + 标题精确命中，再找 app 级命中，最后找标题包含命中。
    func match(appId: String, title: String?) -> CorrectionEntry? {
        lock.lock(); defer { lock.unlock() }
        let key = Self.normalize(title)
        if !key.isEmpty,
           let exact = entries.first(where: { $0.appId == appId && !$0.titleKey.isEmpty && $0.titleKey == key }) {
            return exact
        }
        if let appLevel = entries.first(where: { $0.appId == appId && $0.titleKey.isEmpty }) {
            return appLevel
        }
        if !key.isEmpty,
           let contains = entries.first(where: { !$0.titleKey.isEmpty && key.contains($0.titleKey) }) {
            return contains
        }
        return nil
    }

    @discardableResult
    func remember(appId: String, appName: String, title: String?, category: String, reason: String?) -> CorrectionEntry {
        lock.lock(); defer { lock.unlock() }
        let key = Self.normalize(title)
        let now = Date()
        if let idx = entries.firstIndex(where: { $0.appId == appId && $0.titleKey == key }) {
            entries[idx].category = category
            entries[idx].reason = reason
            entries[idx].updatedAt = now
            entries[idx].hitCount += 1
            let e = entries[idx]
            saveLocked()
            return e
        }
        let entry = CorrectionEntry(
            id: UUID().uuidString,
            appId: appId,
            appName: appName,
            titleKey: key,
            category: category,
            reason: reason,
            createdAt: now,
            updatedAt: now,
            hitCount: 0
        )
        entries.append(entry)
        sortLocked()
        saveLocked()
        return entry
    }

    func noteHit(_ id: String) {
        lock.lock(); defer { lock.unlock() }
        guard let idx = entries.firstIndex(where: { $0.id == id }) else { return }
        entries[idx].hitCount += 1
        entries[idx].updatedAt = Date()
        saveLocked()
    }

    func remove(id: String) {
        lock.lock(); defer { lock.unlock() }
        entries.removeAll { $0.id == id }
        saveLocked()
    }

    func all() -> [CorrectionEntry] {
        lock.lock(); defer { lock.unlock() }
        return entries
    }

    private func sortLocked() {
        entries.sort { $0.updatedAt > $1.updatedAt }
    }

    private func load() {
        guard let data = try? Data(contentsOf: fileURL) else { return }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        if let list = try? decoder.decode([CorrectionEntry].self, from: data) {
            entries = list.sorted { $0.updatedAt > $1.updatedAt }
        }
    }

    private func saveLocked() {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        do {
            let data = try encoder.encode(entries)
            try data.write(to: fileURL, options: .atomic)
            try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: fileURL.path)
        } catch {
            NSLog("Shiji: failed to save corrections: \(error)")
        }
    }
}
