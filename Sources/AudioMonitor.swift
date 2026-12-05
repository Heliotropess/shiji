import Foundation
import AppKit
import CoreAudio

// MARK: - 数据模型

/// 正在播放音频的 App。helper 进程（如 Chrome 的渲染/GPU 进程）会归属回主 App。
struct AudioApp: Equatable {
    let bundleId: String
    let appName: String
    let pid: pid_t
}

// MARK: - 后台音频监测

/// 枚举正在输出音频的进程，并把 helper 进程映射回主 App。
///
/// 实现说明：
/// - 只使用 macOS 14 引入的 CoreAudio Process 对象（`kAudioHardwarePropertyProcessObjectList`），
///   读取 `kAudioProcessPropertyPID` / `kAudioProcessPropertyBundleID` / `kAudioProcessPropertyIsRunning`。
/// - 只枚举，不捕获音频，不需要任何隐私权限。
/// - 系统版本低于 macOS 14 或 API 不可用时 `isSupported == false`，`snapshot()` 返回空数组，不崩溃。
/// - 同一 App 的多个 helper 进程会合并为一条记录，结果按 bundleId 排序。
final class AudioMonitor {
    static let shared = AudioMonitor()

    private let supported: Bool

    private init() {
        supported = AudioMonitor.probeSupport()
    }

    /// 当前系统是否支持按进程枚举音频活动（macOS 14+ 且 CoreAudio 提供了 Process 对象）。
    var isSupported: Bool { supported }

    /// 当前正在输出音频的 App 快照。
    ///
    /// 只返回 `isRunning == 1` 且 bundleId 非空、且能归属到主 App 的进程；
    /// 系统守护进程 / 系统音频服务（coreaudiod、mediaremoted、WebKit GPU 等）会被过滤。
    func snapshot() -> [AudioApp] {
        guard supported, #available(macOS 14.0, *) else { return [] }

        var result: [String: AudioApp] = [:]
        for objectID in AudioMonitor.processObjectIDs() {
            guard let pid = AudioMonitor.pid(of: objectID), pid > 0 else { continue }
            guard AudioMonitor.isRunning(of: objectID) else { continue }
            guard let rawBundleId = AudioMonitor.bundleID(of: objectID), !rawBundleId.isEmpty else { continue }
            guard let bundleId = AudioMonitor.canonicalBundleID(rawBundleId) else { continue }
            guard !AudioMonitor.isSystemProcess(bundleId: bundleId) else { continue }

            // 同一主 App 可能同时有多个 helper 进程在出声，只保留一条。
            if result[bundleId] != nil { continue }
            let app = AudioMonitor.makeAudioApp(bundleId: bundleId, audioPid: pid, fromHelper: rawBundleId != bundleId)
            result[bundleId] = app
        }
        return result.values.sorted { $0.bundleId < $1.bundleId }
    }
}

// MARK: - 支持性探测

private extension AudioMonitor {
    static func probeSupport() -> Bool {
        if #available(macOS 14.0, *) {
            return hasProcessObjectList()
        }
        return false
    }

    @available(macOS 14.0, *)
    static func hasProcessObjectList() -> Bool {
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioHardwarePropertyProcessObjectList,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        return AudioObjectHasProperty(AudioObjectID(kAudioObjectSystemObject), &address)
    }
}

// MARK: - CoreAudio Process 属性读取

private extension AudioMonitor {
    static func propertyAddress(_ selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
        AudioObjectPropertyAddress(
            mSelector: selector,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
    }

    /// `kAudioHardwarePropertyProcessObjectList`：所有连接到 HAL 的客户端进程对象。
    @available(macOS 14.0, *)
    static func processObjectIDs() -> [AudioObjectID] {
        var address = propertyAddress(kAudioHardwarePropertyProcessObjectList)
        let systemObject = AudioObjectID(kAudioObjectSystemObject)

        var size: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(systemObject, &address, 0, nil, &size) == noErr,
              size >= UInt32(MemoryLayout<AudioObjectID>.size) else { return [] }

        let capacity = Int(size) / MemoryLayout<AudioObjectID>.size
        guard capacity > 0 else { return [] }

        var ids = [AudioObjectID](repeating: 0, count: capacity)
        var dataSize = size
        let status = ids.withUnsafeMutableBufferPointer { buffer -> OSStatus in
            guard let base = buffer.baseAddress else { return kAudioHardwareIllegalOperationError }
            return AudioObjectGetPropertyData(systemObject, &address, 0, nil, &dataSize, base)
        }
        guard status == noErr else { return [] }

        let count = min(capacity, Int(dataSize) / MemoryLayout<AudioObjectID>.size)
        return Array(ids.prefix(count))
    }

    @available(macOS 14.0, *)
    static func pid(of objectID: AudioObjectID) -> pid_t? {
        var address = propertyAddress(kAudioProcessPropertyPID)
        var value: pid_t = 0
        var size = UInt32(MemoryLayout<pid_t>.size)
        guard AudioObjectGetPropertyData(objectID, &address, 0, nil, &size, &value) == noErr else { return nil }
        return value
    }

    @available(macOS 14.0, *)
    static func isRunning(of objectID: AudioObjectID) -> Bool {
        var address = propertyAddress(kAudioProcessPropertyIsRunning)
        var value: UInt32 = 0
        var size = UInt32(MemoryLayout<UInt32>.size)
        guard AudioObjectGetPropertyData(objectID, &address, 0, nil, &size, &value) == noErr else { return false }
        return value == 1
    }

    @available(macOS 14.0, *)
    static func bundleID(of objectID: AudioObjectID) -> String? {
        var address = propertyAddress(kAudioProcessPropertyBundleID)
        var value: Unmanaged<CFString>?
        var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
        let status = AudioObjectGetPropertyData(objectID, &address, 0, nil, &size, &value)
        guard status == noErr, let value else { return nil }
        // 该属性由调用方负责释放（header: caller is responsible for releasing the returned CFObject）。
        let raw = value.takeRetainedValue() as String
        return raw.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

// MARK: - helper 映射 & 过滤

extension AudioMonitor {
    /// 把进程的 bundleId 归一到主 App。返回 nil 表示该进程无法安全归属，应当丢弃。
    ///
    /// - `com.google.Chrome.helper` → `com.google.Chrome`
    /// - `com.google.Chrome.helper.GPU` → `com.google.Chrome`
    /// - `com.bilibili.bilibiliPC.helper` → `com.bilibili.bilibiliPC`
    /// - `com.apple.WebKit.GPU` 等系统 WebKit 辅助进程无法归属到 Safari → 丢弃。
    static func canonicalBundleID(_ rawBundleId: String) -> String? {
        guard !rawBundleId.isEmpty else { return nil }
        let lower = rawBundleId.lowercased()

        // WebKit 的 GPU / Networking / WebContent 进程是系统辅助进程，无法安全映射到具体浏览器。
        if lower.hasPrefix("com.apple.webkit.") { return nil }

        // Chromium/Electron 系 helper：只剥离结尾的 helper 标记，保留主 bundle。
        for suffix in [".helper.gpu", ".helper.plugin", ".helper"] where lower.hasSuffix(suffix) {
            let main = String(rawBundleId.dropLast(suffix.count))
            return main.isEmpty ? nil : main
        }
        return rawBundleId
    }

    /// 明显属于系统守护进程 / 系统音频服务的 bundleId 前缀。
    /// 注意不要包含 com.apple.Safari、com.apple.Music 等用户 App。
    static let systemProcessPrefixes: [String] = [
        "com.apple.audio.",
        "com.apple.audiomxd",         // macOS 26 系统音频混合守护进程
        "com.apple.coreaudio",
        "com.apple.mediaremote",      // mediaremoted
        "com.apple.webkit.",          // WebKit GPU / Networking / WebContent
        "com.apple.controlcenter",
        "com.apple.powerchime",       // 系统提示音
        "com.apple.replayd",
        "com.apple.assistantd",
        "com.apple.systemuiserver",
        "com.apple.loginwindow",
        "com.apple.windowserver",
        "com.apple.windowmanager",
        "com.apple.dock",
        "com.apple.notificationcenterui",
        "com.apple.spotlight",
        "com.apple.screencapture",
        "com.apple.securityagent",
        "com.apple.coreservicesuiagent",
        "com.apple.universalaccess",
        "com.apple.accessibility",
        "com.apple.siri",
        "com.apple.assistant",
        "com.apple.speech",
        "com.apple.corespeech",
        "com.apple.airplay",
        "com.apple.sharing",
        "com.apple.avconferenced",
        "com.apple.telephonyutilities",
        "com.apple.callhistory",
        "com.apple.videosubscriptionsd",
        "com.apple.audioanalyticsd",
        "com.apple.facetime.helper"
    ]

    /// 明确属于用户 App 的 Apple bundle。即使 NSRunningApplication 查询暂时失败也保留，
    /// 保证 Safari / Music 等正在播放的 App 不会被误当系统进程过滤。
    static let appleUserApps: Set<String> = [
        "com.apple.Safari",
        "com.apple.Music",
        "com.apple.TV",
        "com.apple.Podcasts",
        "com.apple.QuickTimePlayerX",
        "com.apple.QuickTimePlayer",
        "com.apple.iTunes",
        "com.apple.iBooksX",
        "com.apple.Books",
        "com.apple.VoiceMemos",
        "com.apple.FaceTime"
    ]

    /// 是否为应过滤的系统守护进程 / 辅助进程。
    static func isSystemProcess(bundleId: String) -> Bool {
        let lower = bundleId.lowercased()
        if appleUserApps.contains(bundleId) { return false }
        for prefix in systemProcessPrefixes where lower.hasPrefix(prefix) { return true }

        // 正常 App 的 bundleId 都是反向域名结构；没有 "." 的（如 systemsoundserverd）
        // 是系统声音服务之类的守护进程，不属于任何用户 App。
        if !lower.contains(".") { return true }

        guard lower.hasPrefix("com.apple.") else { return false }
        // 其余 com.apple.*：只有以用户可见 App 形式运行的才保留（Music、Safari、TV…），
        // coreaudiod、mediaremoted 之类的守护进程没有可用的 App bundle，会被过滤。
        return !isUserFacingAppleApp(bundleId: bundleId)
    }

    static func isUserFacingAppleApp(bundleId: String) -> Bool {
        NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).contains { app in
            guard let path = app.bundleURL?.path else { return false }
            if path.hasPrefix("/System/Library/") || path.hasPrefix("/usr/") || path.hasPrefix("/Library/CoreServices/") {
                return false
            }
            if app.activationPolicy == .regular { return true }
            return path.hasPrefix("/Applications/") || path.hasPrefix("/System/Applications/")
        }
    }
}

// MARK: - 组装 AudioApp

private extension AudioMonitor {
    static func makeAudioApp(bundleId: String, audioPid: pid_t, fromHelper: Bool) -> AudioApp {
        let fallbackName = lastBundleComponent(bundleId)

        if let mainApp = mainRunningApp(bundleId: bundleId) {
            let name = cleanName(mainApp.localizedName, fromHelper: fromHelper) ?? fallbackName
            return AudioApp(bundleId: bundleId, appName: name, pid: mainApp.processIdentifier)
        }
        if let app = NSRunningApplication(processIdentifier: audioPid) {
            let name = cleanName(app.localizedName, fromHelper: fromHelper) ?? fallbackName
            return AudioApp(bundleId: bundleId, appName: name, pid: audioPid)
        }
        return AudioApp(bundleId: bundleId, appName: fallbackName, pid: audioPid)
    }

    static func mainRunningApp(bundleId: String) -> NSRunningApplication? {
        let apps = NSRunningApplication.runningApplications(withBundleIdentifier: bundleId)
        return apps.first(where: { $0.activationPolicy == .regular }) ?? apps.first
    }

    static func cleanName(_ localizedName: String?, fromHelper: Bool) -> String? {
        guard let name = localizedName?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty else { return nil }
        // 无法拿到主 App 时，helper 进程的 localizedName（如 "Google Chrome Helper"）不是主 App 名称。
        if fromHelper && name.lowercased().contains("helper") { return nil }
        return name
    }

    static func lastBundleComponent(_ bundleId: String) -> String {
        if let last = bundleId.split(separator: ".").last, !last.isEmpty { return String(last) }
        return bundleId
    }
}
