import Foundation
import AppKit
import ApplicationServices
import CoreAudio

// MARK: - 辅助功能 / 窗口标题

enum AccessibilityPermission {
    static func isTrusted(prompt: Bool = false) -> Bool {
        let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: prompt] as CFDictionary
        return AXIsProcessTrustedWithOptions(options)
    }

    static func focusedWindowTitle(pid: pid_t) -> String? {
        guard isTrusted() else { return nil }
        let app = AXUIElementCreateApplication(pid)
        var windowRef: CFTypeRef?
        guard AXUIElementCopyAttributeValue(app, kAXFocusedWindowAttribute as CFString, &windowRef) == .success,
              let windowRef else { return nil }
        let window = windowRef as! AXUIElement
        var titleRef: CFTypeRef?
        guard AXUIElementCopyAttributeValue(window, kAXTitleAttribute as CFString, &titleRef) == .success,
              let title = titleRef as? String else { return nil }
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }

    static func openSettings() {
        let urls = [
            "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
            "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_Accessibility"
        ]
        for raw in urls {
            if let url = URL(string: raw), NSWorkspace.shared.open(url) { return }
        }
    }
}

// MARK: - 系统音频活动（辅助判断是否在播放）

enum AudioActivity {
    static func isPlaying() -> Bool {
        var deviceID = AudioDeviceID(0)
        var size = UInt32(MemoryLayout<AudioDeviceID>.size)
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioHardwarePropertyDefaultOutputDevice,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &deviceID) == noErr,
              deviceID != 0 else { return false }

        var running: UInt32 = 0
        var runningSize = UInt32(MemoryLayout<UInt32>.size)
        var runningAddress = AudioObjectPropertyAddress(
            mSelector: kAudioDevicePropertyDeviceIsRunningSomewhere,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        guard AudioObjectGetPropertyData(deviceID, &runningAddress, 0, nil, &runningSize, &running) == noErr else { return false }
        return running != 0
    }
}

// MARK: - 媒体识别 & 学习/娱乐分类

enum MediaDetector {
    static let mediaBundles: Set<String> = [
        "com.apple.Safari",
        "com.google.Chrome",
        "com.microsoft.edgemac",
        "company.thebrowser.Browser",
        "org.mozilla.firefox",
        "com.apple.QuickTimePlayerX",
        "com.colliderli.iina",
        "org.videolan.vlc",
        "com.apple.TV",
        "tv.danmaku.bili",
        "com.tencent.tenvideo",
        "com.iqiyi.player",
        "com.youku.mac",
        "com.netease.macmusic"
    ]

    static let platformHints = [
        "youtube", "bilibili", "哔哩哔哩", "netflix", "腾讯视频", "爱奇艺", "优酷",
        "ted", "coursera", "udemy", "网易公开课", "中国大学mooc", "慕课", "mooc",
        "twitch", "vimeo", "disney+", "hbo max"
    ]

    static let studyWords = [
        "课程", "教程", "公开课", "讲座", "编程", "代码", "算法", "数据结构", "数学", "物理", "化学",
        "英语", "日语", "韩语", "考研", "考试", "论文", "学术", "知识", "科普", "历史", "纪录片",
        "演讲", "学习", "复习", "网课", "训练营", "课堂", "讲解", "原理", "入门", "实战",
        "lecture", "course", "tutorial", "programming", "algorithm", "study", "learn", "conference",
        "documentation", "leetcode", "how to", "explained", "science", "history",
        "mit", "stanford", "cmu", "cs50", "cs231", "cs224", "6.824", "分布式", "操作系统", "计算机网络",
        "数据库", "机器学习", "深度学习", "人工智能", "论文", "精读", "公开课", "网课", "训练营"
    ]

    static let leisureWords = [
        "游戏", "综艺", "电影", "电视剧", "动漫", "番剧", "搞笑", "鬼畜", "直播", "音乐", "娱乐",
        "明星", "吃播", "vlog", "旅行", "短剧", "王者", "原神", "我的世界", "演唱会", "mv", "预告",
        "花絮", "解说", "reaction", "game", "movie", "anime", "funny", "music", "entertainment",
        "trailer", "highlights", "gameplay", "reaction", "prank", "comedy"
    ]

    static func isMediaCapable(bundleId: String) -> Bool {
        mediaBundles.contains(bundleId)
    }

    static func looksLikeMedia(title: String, bundleId: String, audioPlaying: Bool, previousTitle: String?) -> Bool {
        guard !title.isEmpty else { return false }
        if !isMediaCapable(bundleId: bundleId) { return false }
        let lower = title.lowercased()
        if platformHints.contains(where: { lower.contains($0) }) { return true }
        // 浏览器里正在播放音频且标题发生了变化：通常意味着切换了视频/页面。
        if audioPlaying && previousTitle != nil && title != previousTitle { return true }
        // 原生播放器通常可以认为当前窗口在播放媒体。
        let nativePlayers = ["com.apple.QuickTimePlayerX", "com.colliderli.iina", "org.videolan.vlc", "com.apple.TV"]
        if nativePlayers.contains(bundleId) { return true }
        return false
    }

    static func classify(title: String) -> String {
        let lower = title.lowercased()
        var study = 0
        var leisure = 0
        for word in studyWords where lower.contains(word) { study += 2 }
        for word in leisureWords where lower.contains(word) { leisure += 2 }
        // 平台自身的教程/学习频道等线索
        if lower.contains("ted") || lower.contains("coursera") || lower.contains("udemy") { study += 2 }
        if lower.contains("哔哩哔哩") || lower.contains("bilibili") { leisure += 1 }
        if lower.contains("youtube") { leisure += 1 }
        if study > leisure { return "study" }
        return "leisure"
    }

    static func mediaNote(titles: [String], category: String) -> String? {
        let unique = titles.reduce(into: [String]()) { result, title in
            if !result.contains(title) { result.append(title) }
        }
        guard !unique.isEmpty else { return nil }
        let kind = category == "study" ? "学习" : "娱乐"
        if unique.count == 1 {
            return "视频：\(unique[0]) · 自动归类：\(kind)"
        }
        let shown = unique.prefix(6).joined(separator: "；")
        let more = unique.count > 6 ? " 等 \(unique.count) 个视频" : "（共 \(unique.count) 个视频）"
        return "观看：\(shown)\(more) · 自动归类：\(kind)"
    }
}
