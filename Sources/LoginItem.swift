import Foundation

/// 试用版的登录启动项：写入 ~/Library/LaunchAgents 的 LaunchAgent。
/// 不依赖 App Store / SMAppService，App 被移动路径后需要重新打开开关。
final class LoginItemManager {
    static let label = "com.shiji.timetrace.login"
    static let backgroundArgument = "--background"

    private var plistURL: URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/LaunchAgents/\(Self.label).plist")
    }

    var isEnabled: Bool {
        FileManager.default.fileExists(atPath: plistURL.path)
    }

    func setEnabled(_ enabled: Bool) throws {
        if enabled {
            try writeLaunchAgent()
        } else {
            try? FileManager.default.removeItem(at: plistURL)
            // 已经在 launchd 里加载的旧 job 在下次登录前可能仍然存在；
            // 不主动 bootout，避免把当前正在运行的 App 一起终止。
        }
    }

    private func writeLaunchAgent() throws {
        let executable = Bundle.main.executableURL?.path ?? CommandLine.arguments[0]
        let logPath = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Logs/Shiji.log").path
        let plist: [String: Any] = [
            "Label": Self.label,
            "ProgramArguments": [executable, Self.backgroundArgument],
            "RunAtLoad": true,
            "KeepAlive": false,
            "LimitLoadToSessionType": "Aqua",
            "StandardOutPath": logPath,
            "StandardErrorPath": logPath
        ]
        let directory = plistURL.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let data = try PropertyListSerialization.data(fromPropertyList: plist, format: .xml, options: 0)
        try data.write(to: plistURL, options: .atomic)
    }
}
