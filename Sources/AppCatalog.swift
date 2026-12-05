import Foundation

/// App 元数据与 bundleId 映射。只做应用级归类，不读取窗口标题或内容。
struct AppMeta: Codable {
    var id: String
    var name: String
    var short: String
    var mark: String
    var color: String
    var cat: String
}

enum AppCatalog {
    static let selfMeta = AppMeta(id: "shiji-self", name: "时迹", short: "时迹", mark: "迹", color: "#F26B3A", cat: "life")

    struct Known {
        let id: String
        let name: String
        let short: String
        let mark: String
        let color: String
        let category: String
    }

    /// Demo 里已有的 app id 尽量复用，保证 Web UI 的图标/分类一致。
    static let known: [String: Known] = [
        "com.apple.Safari": Known(id: "safari", name: "Safari", short: "Safari", mark: "S", color: "#2E8BF0", category: "study"),
        "com.google.Chrome": Known(id: "chrome", name: "Google Chrome", short: "Chrome", mark: "C", color: "#4285F4", category: "work"),
        "com.microsoft.edgemac": Known(id: "edge", name: "Microsoft Edge", short: "Edge", mark: "E", color: "#0F6CBD", category: "work"),
        "com.microsoft.VSCode": Known(id: "vscode", name: "Visual Studio Code", short: "VS Code", mark: "VS", color: "#2F73D8", category: "work"),
        "com.apple.Terminal": Known(id: "terminal", name: "Terminal", short: "Terminal", mark: ">_", color: "#1F2937", category: "work"),
        "com.googlecode.iterm2": Known(id: "iterm2", name: "iTerm2", short: "iTerm2", mark: ">_", color: "#244B5A", category: "work"),
        "com.apple.dt.Xcode": Known(id: "xcode", name: "Xcode", short: "Xcode", mark: "X", color: "#147EFB", category: "work"),
        "com.apple.finder": Known(id: "finder", name: "Finder", short: "Finder", mark: "Fd", color: "#2E8BF0", category: "life"),
        "com.apple.mail": Known(id: "mail", name: "邮件", short: "Mail", mark: "邮", color: "#3478F6", category: "communicate"),
        "com.apple.MobileSMS": Known(id: "messages", name: "信息", short: "Messages", mark: "信", color: "#30D158", category: "communicate"),
        "com.tencent.xinWeChat": Known(id: "wechat", name: "微信", short: "微信", mark: "微", color: "#07C160", category: "communicate"),
        "com.tencent.qq": Known(id: "qq", name: "QQ", short: "QQ", mark: "QQ", color: "#12B7F5", category: "communicate"),
        "com.tinyspeck.slackmacgap": Known(id: "slack", name: "Slack", short: "Slack", mark: "Sl", color: "#611F69", category: "communicate"),
        "com.apple.Music": Known(id: "music", name: "音乐", short: "Music", mark: "♪", color: "#E23A3A", category: "leisure"),
        "com.spotify.client": Known(id: "spotify", name: "Spotify", short: "Spotify", mark: "Sp", color: "#1DB954", category: "leisure"),
        "tv.danmaku.bili.Mac": Known(id: "bilibili", name: "哔哩哔哩", short: "Bilibili", mark: "B", color: "#FB7299", category: "leisure"),
        "com.google.Chrome.helper": Known(id: "chrome", name: "Google Chrome", short: "Chrome", mark: "C", color: "#4285F4", category: "work"),
        "md.obsidian": Known(id: "obsidian", name: "Obsidian", short: "Obsidian", mark: "Ob", color: "#6D4AFF", category: "study"),
        "com.apple.Notes": Known(id: "notes", name: "备忘录", short: "Notes", mark: "Nt", color: "#F0A202", category: "study"),
        "com.apple.Preview": Known(id: "preview", name: "预览", short: "Preview", mark: "Pv", color: "#4B8BF5", category: "study"),
        "com.apple.iCal": Known(id: "calendar", name: "日历", short: "日历", mark: "历", color: "#E5484D", category: "life"),
        "com.apple.reminders": Known(id: "reminders", name: "提醒事项", short: "Reminders", mark: "R", color: "#F0A202", category: "life"),
        "com.apple.Photos": Known(id: "photos", name: "照片", short: "照片", mark: "图", color: "#F59E0B", category: "life"),
        "com.apple.systempreferences": Known(id: "settings", name: "系统设置", short: "设置", mark: "⚙", color: "#8D93A6", category: "life"),
        "com.apple.ActivityMonitor": Known(id: "activity", name: "活动监视器", short: "活动", mark: "AM", color: "#8D93A6", category: "work"),
        "com.apple.TextEdit": Known(id: "textedit", name: "文本编辑", short: "TextEdit", mark: "T", color: "#8D93A6", category: "work"),
        "com.apple.calculator": Known(id: "calculator", name: "计算器", short: "计算器", mark: "=", color: "#F0A202", category: "work"),
        "com.apple.Pages": Known(id: "pages", name: "Pages", short: "Pages", mark: "Pg", color: "#FF9F0A", category: "work"),
        "com.apple.Numbers": Known(id: "numbers", name: "Numbers", short: "Numbers", mark: "Nm", color: "#30B36A", category: "work"),
        "com.apple.Keynote": Known(id: "keynote", name: "Keynote", short: "Keynote", mark: "Kn", color: "#2E8BF0", category: "work"),
        "com.bytedance.lark": Known(id: "feishu", name: "飞书", short: "飞书", mark: "飞", color: "#3370FF", category: "communicate"),
        "com.electron.lark": Known(id: "feishu", name: "飞书", short: "飞书", mark: "飞", color: "#3370FF", category: "communicate")
    ]

    static let excludedBundleIds: Set<String> = [
        "com.shiji.timetrace",
        "com.apple.loginwindow",
        "com.apple.ScreenSaver.Engine",
        "com.apple.dock",
        "com.apple.controlcenter",
        "com.apple.notificationcenterui",
        "com.apple.Spotlight",
        "com.apple.WindowManager",
        "com.apple.systemuiserver",
        "com.apple.CoreServicesUIAgent",
        "com.apple.SecurityAgent",
        "com.apple.universalaccessAuthWarn"
    ]

    static let palette = ["#3B72F6", "#7C5CFC", "#12A594", "#F0567A", "#F0A202", "#8D93A6", "#E86A33", "#2E8BF0", "#30B36A", "#E23A3A"]

    static func isExcluded(_ bundleId: String?) -> Bool {
        guard let bundleId else { return true }
        if excludedBundleIds.contains(bundleId) { return true }
        let lower = bundleId.lowercased()
        if lower.hasPrefix("com.apple.windowserver") { return true }
        if lower.hasPrefix("com.apple.screencapture") { return true }
        if lower.hasPrefix("com.apple.systemuiserver") { return true }
        return false
    }

    static func meta(bundleId: String?, appName: String?) -> AppMeta {
        let bundle = bundleId ?? "unknown.bundle"
        if let k = known[bundle] {
            return AppMeta(id: k.id, name: k.name, short: k.short, mark: k.mark, color: k.color, cat: k.category)
        }
        let name = (appName?.trimmingCharacters(in: .whitespacesAndNewlines)).flatMap { $0.isEmpty ? nil : $0 } ?? bundleName(bundle)
        let category = inferCategory(name: name, bundle: bundle)
        let color = palette[abs(bundle.hashValue) % palette.count]
        let mark = makeMark(name)
        return AppMeta(id: bundle, name: name, short: name, mark: mark, color: color, cat: category)
    }

    static func bundleName(_ bundle: String) -> String {
        let parts = bundle.split(separator: ".")
        if let last = parts.last { return String(last) }
        return bundle
    }

    static func makeMark(_ name: String) -> String {
        let chars = Array(name)
        if let first = chars.first {
            let letters = chars.prefix(2).map(String.init).joined()
            if first.isASCII { return letters.uppercased() }
            return String(first)
        }
        return "?"
    }

    static func inferCategory(name: String, bundle: String) -> String {
        let s = (name + " " + bundle).lowercased()
        if ["mail", "wechat", "slack", "lark", "feishu", "qq", "message", "zoom", "meeting", "teams", "discord"].contains(where: s.contains) { return "communicate" }
        if ["music", "spotify", "bilibili", "youtube", "steam", "iina", "vlc", "podcast", "netflix", "tv"].contains(where: s.contains) { return "leisure" }
        if ["book", "read", "obsidian", "anki", "preview", "notes", "kindle"].contains(where: s.contains) { return "study" }
        if ["finder", "photo", "calendar", "reminder", "setting", "system settings", "weather", "map"].contains(where: s.contains) { return "life" }
        return "work"
    }
}
