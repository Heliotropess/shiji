import Foundation

/// 解析 Apple 健康 App 导出的 export.xml。
/// 只读取睡眠分析与运动记录，不读取其他健康数据。
final class HealthImporter: NSObject, XMLParserDelegate {
    struct SleepSample {
        var start: Date
        var end: Date
    }

    struct WorkoutSample {
        var start: Date
        var end: Date
        var activity: String
        var energy: Double?
    }

    private var sleepSamples: [SleepSample] = []
    private var workoutSamples: [WorkoutSample] = []
    private var parseError: Error?

    private lazy var dateFormatter: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone.current
        f.dateFormat = "yyyy-MM-dd HH:mm:ss Z"
        return f
    }()

    private lazy var isoFormatter: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    func parse(url: URL) throws -> [HealthEvent] {
        sleepSamples.removeAll()
        workoutSamples.removeAll()
        parseError = nil

        guard let parser = XMLParser(contentsOf: url) else {
            throw NSError(domain: "Shiji.HealthImport", code: 1, userInfo: [NSLocalizedDescriptionKey: "无法读取 XML 文件"])
        }
        parser.delegate = self
        parser.shouldResolveExternalEntities = false
        if !parser.parse(), let err = parseError ?? parser.parserError {
            throw err
        }
        return buildEvents()
    }

    private func parseDate(_ value: String?) -> Date? {
        guard let value else { return nil }
        if let d = dateFormatter.date(from: value) { return d }
        if let d = isoFormatter.date(from: value) { return d }
        let fallback = ISO8601DateFormatter()
        return fallback.date(from: value)
    }

    private func buildEvents() -> [HealthEvent] {
        var events: [HealthEvent] = []

        // 睡眠：多个 asleep 片段先按时间合并，避免把同一晚拆成十几段。
        let sorted = sleepSamples.sorted { $0.start < $1.start }
        var merged: [SleepSample] = []
        for sample in sorted {
            if var last = merged.last, sample.start <= last.end.addingTimeInterval(60) {
                last.end = max(last.end, sample.end)
                merged[merged.count - 1] = last
            } else {
                merged.append(sample)
            }
        }
        for sample in merged where sample.end.timeIntervalSince(sample.start) >= 10 * 60 {
            let minutes = Int((sample.end.timeIntervalSince(sample.start) / 60).rounded())
            let h = minutes / 60
            let m = minutes % 60
            let durationText = h > 0 ? "\(h) 小时 \(m) 分" : "\(m) 分钟"
            events.append(HealthEvent(
                id: "sleep-\(Int(sample.start.timeIntervalSince1970))",
                kind: "sleep",
                title: "睡眠",
                category: "sleep",
                start: sample.start,
                end: sample.end,
                note: "来自 Apple 健康 · \(durationText)",
                device: "health"
            ))
        }

        // 运动
        var seen = Set<String>()
        for sample in workoutSamples.sorted(by: { $0.start < $1.start }) {
            let key = "\(Int(sample.start.timeIntervalSince1970))-\(sample.activity)"
            if seen.contains(key) { continue }
            seen.insert(key)
            let minutes = Int((sample.end.timeIntervalSince(sample.start) / 60).rounded())
            var note = "来自 Apple 健康 · \(minutes) 分钟"
            if let energy = sample.energy, energy > 0 {
                note += " · \(Int(energy.rounded())) 千卡"
            }
            events.append(HealthEvent(
                id: "workout-\(key)",
                kind: "workout",
                title: workoutName(sample.activity),
                category: "exercise",
                start: sample.start,
                end: sample.end,
                note: note,
                device: "health"
            ))
        }

        return events.sorted { $0.start < $1.start }
    }

    func parser(_ parser: XMLParser, didStartElement elementName: String, namespaceURI: String?, qualifiedName qName: String?, attributes attributeDict: [String : String] = [:]) {
        switch elementName {
        case "Record":
            guard attributeDict["type"] == "HKCategoryTypeIdentifierSleepAnalysis",
                  let value = attributeDict["value"],
                  value.contains("Asleep") || value == "HKCategoryValueSleepAnalysisAsleep",
                  let start = parseDate(attributeDict["startDate"]),
                  let end = parseDate(attributeDict["endDate"]),
                  end > start else { return }
            sleepSamples.append(SleepSample(start: start, end: end))
        case "Workout":
            guard let activity = attributeDict["workoutActivityType"],
                  let start = parseDate(attributeDict["startDate"]) else { return }
            var end = parseDate(attributeDict["endDate"])
            if end == nil, let duration = Double(attributeDict["duration"] ?? "") {
                let unit = attributeDict["durationUnit"] ?? "min"
                end = start.addingTimeInterval(unit == "sec" ? duration : duration * 60)
            }
            guard let resolvedEnd = end, resolvedEnd > start else { return }
            let energy = Double(attributeDict["totalEnergyBurned"] ?? "")
            workoutSamples.append(WorkoutSample(start: start, end: resolvedEnd, activity: activity, energy: energy))
        default:
            break
        }
    }

    func parser(_ parser: XMLParser, parseErrorOccurred parseError: Error) {
        self.parseError = parseError
    }

    private func workoutName(_ type: String) -> String {
        let map: [String: String] = [
            "HKWorkoutActivityTypeRunning": "跑步",
            "HKWorkoutActivityTypeWalking": "步行",
            "HKWorkoutActivityTypeCycling": "骑行",
            "HKWorkoutActivityTypeSwimming": "游泳",
            "HKWorkoutActivityTypeHiking": "徒步",
            "HKWorkoutActivityTypeYoga": "瑜伽",
            "HKWorkoutActivityTypeTraditionalStrengthTraining": "力量训练",
            "HKWorkoutActivityTypeFunctionalStrengthTraining": "功能训练",
            "HKWorkoutActivityTypeHighIntensityIntervalTraining": "HIIT",
            "HKWorkoutActivityTypePilates": "普拉提",
            "HKWorkoutActivityTypeElliptical": "椭圆机",
            "HKWorkoutActivityTypeRowing": "划船",
            "HKWorkoutActivityTypeDance": "舞蹈",
            "HKWorkoutActivityTypeCooldown": "放松",
            "HKWorkoutActivityTypeMindAndBody": "身心训练",
            "HKWorkoutActivityTypeOther": "运动"
        ]
        return map[type] ?? "运动"
    }
}
