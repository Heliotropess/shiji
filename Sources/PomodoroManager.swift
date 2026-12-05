import Foundation
import UserNotifications

// MARK: - 数据模型

/// 番茄时段所处阶段。
///
/// - focus: 专注中（倒计时到 focusEndsAt）
/// - breakTime: 休息中（倒计时到 breakEndsAt）
/// - review: 专注已结束，等待用户复盘（调用 submitReview）
/// - finished: 本次会话已结束（status 区分正常完成 / 中途放弃）
enum PomodoroPhase: String, Codable {
    case focus
    case breakTime
    case review
    case finished
}

/// 番茄会话的最终结果状态。
enum PomodoroStatus: String, Codable {
    case running
    case finished
    case aborted
}

/// 单次番茄会话。字段顺序即 Lead 集成约定，额外增加的 `reviewAccepted`
/// 是可选字段（默认 nil），旧 JSON / 其他读取方不受影响。
struct PomodoroSession: Codable, Identifiable {
    var id: String
    var title: String
    var intentCategory: String
    var focusMinutes: Int
    var breakMinutes: Int
    var startedAt: Date
    var focusEndsAt: Date
    var breakEndsAt: Date?
    var phase: PomodoroPhase
    var status: PomodoroStatus
    var reviewedAt: Date?
    var reviewNote: String?
    /// 复盘是否通过（契约外的可选附加字段，便于洞察页统计「有效专注」）。
    var reviewAccepted: Bool? = nil
}

/// 每日询问计划。weekday 使用 ISO 编号：1 = 周一 … 7 = 周日。
/// 所有时间按本机本地时区解释。
struct PomodoroSchedule: Codable, Equatable {
    var enabled: Bool
    var weekdays: Set<Int>
    var hour: Int
    var minute: Int

    static let `default` = PomodoroSchedule(enabled: false, weekdays: Set(1...7), hour: 9, minute: 30)

    /// 过滤非法 weekday、把 hour/minute 夹到合法范围后的副本。
    var normalized: PomodoroSchedule {
        var value = self
        value.weekdays = Set(weekdays.filter { (1...7).contains($0) })
        value.hour = min(23, max(0, hour))
        value.minute = min(59, max(0, minute))
        return value
    }
}

// MARK: - PomodoroManager

/// 单端番茄状态机：状态推进、Application Support 持久化、本地通知、每日询问。
///
/// 设计要点：
/// - 纯逻辑、不依赖 UI / AppKit；所有回调都在主线程触发，管理器本身也应在主线程使用。
/// - `active` 在 focus / review / breakTime 阶段非空；休息结束后 phase 变为 `.finished`，
///   `active` 会保留这一「已完成」快照供 UI 展示，下一次 `start()` 或 `stop()` 时清除。
///   App 重启时只恢复未完成会话（`.finished` / `.aborted` 归档进 history 后不再恢复）。
/// - 专注结束、休息结束使用「提前用 UNTimeIntervalNotificationTrigger 预约」的方式，
///   因此 App 被退出/在后台时系统仍会准时通知；状态机在 Timer tick 中兜底推进。
/// - 每日询问使用按星期的 UNCalendarNotificationTrigger；通知动作「开始」触发
///   `onDailyPrompt`（不自动开始，交给 UI 决定标题/分类），「今天不用」只记录当天已询问。
///   当进程没有 App bundle、未申请到通知权限时，运行中的 30 秒轮询会兜底触发
///   `onDailyPrompt`，保证无通知环境也能用。
/// - 所有持久化日期使用 ISO8601（绝对时间），日界/星期/每日询问时间使用本地时区。
final class PomodoroManager: NSObject {

    // MARK: 通知常量

    private enum NotificationID {
        static let dailyPrefix = "shiji.pomodoro.daily."
        static let focusPrefix = "shiji.pomodoro.focus."
        static let breakPrefix = "shiji.pomodoro.break."
        static let categoryDaily = "SHIJI_POMO_DAILY"
        static let categoryTimer = "SHIJI_POMO_TIMER"
        static let actionStart = "SHIJI_POMO_ACTION_START"
        static let actionSkip = "SHIJI_POMO_ACTION_SKIP"
    }

    private enum Timing {
        /// UI 倒计时需要秒级刷新。
        static let countdownInterval: TimeInterval = 1.0
        /// 无通知能力时，每日询问兜底轮询间隔。
        static let housekeepingInterval: TimeInterval = 30.0
        /// 计划时间过去多久后不再补打扰。
        static let promptGrace: TimeInterval = 2 * 60 * 60
        static let historyLimit = 60
    }

    // MARK: 共享实例 / 存储

    /// 使用默认目录（Application Support/Shiji）的共享实例；目录不可用时为 nil。
    /// Lead 也可以直接用 `PomodoroManager(directoryURL: store.directoryURL)` 注入目录。
    static let shared: PomodoroManager? = {
        guard let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else {
            return nil
        }
        return PomodoroManager(directoryURL: base.appendingPathComponent("Shiji", isDirectory: true))
    }()

    let directoryURL: URL
    let fileURL: URL

    private(set) var active: PomodoroSession?
    /// 最近结束的会话（最新在前），最多 60 条。契约外附加能力，便于洞察展示。
    private(set) var history: [PomodoroSession] = []
    private(set) var schedule: PomodoroSchedule

    /// 每次 Timer tick（1 秒）以及状态变化时触发，UI 可据此刷新倒计时。
    var onUpdate: (() -> Void)?
    /// 每日询问触发时回调（通知动作「开始」/ 点击 banner / 无通知能力时的兜底轮询）。
    var onDailyPrompt: (() -> Void)? {
        didSet { flushPendingDailyPrompt() }
    }
    /// 用户选择「今天不用」时回调（可选）。
    var onDailyDismiss: (() -> Void)?
    /// 阶段变化回调：start→.focus，专注到点→.review，复盘后→.breakTime，结束→.finished。
    var onPhaseChange: ((PomodoroPhase) -> Void)?

    /// 本地通知是否可用（进程有 App bundle 且已获授权）。无 bundle / 未授权时为 false，
    /// 此时每日询问由轮询兜底，专注/休息到点仍会更新内存状态。
    var notificationsAvailable: Bool {
        Self.notificationsSupported && notificationAuthorized
    }

    // MARK: 私有状态

    private var lastPromptDay: String? // "yyyy-MM-dd"（本地时区）
    private var countdownTimer: Timer?
    private var housekeepingTimer: Timer?
    private var notificationAuthorized = false
    private var notificationPermissionRequested = false
    private var pendingDailyPrompt = false

    // MARK: 生命周期

    init(directoryURL: URL) {
        self.directoryURL = directoryURL
        self.fileURL = directoryURL.appendingPathComponent("pomodoro.json")
        self.schedule = .default
        super.init()

        try? FileManager.default.createDirectory(at: directoryURL, withIntermediateDirectories: true)
        loadState()
        restoreActiveSession(now: Date())
        configureNotifications()
        updateTimers()
        refreshScheduledNotifications(now: Date())
    }

    deinit {
        countdownTimer?.invalidate()
        countdownTimer = nil
        housekeepingTimer?.invalidate()
        housekeepingTimer = nil
        if Self.notificationsSupported,
           UNUserNotificationCenter.current().delegate === self {
            UNUserNotificationCenter.current().delegate = nil
        }
    }

    /// 停止内部 Timer（测试/退出时使用；正常 App 生命周期不需要调用）。
    func invalidateTimers() {
        stopCountdownTimer()
        stopHousekeepingTimer()
    }

    // MARK: - 会话 API

    /// 开始一轮番茄。标题/分类为空时使用默认值；分钟数会被夹到安全范围
    /// （focus 1...180，break 0...120，break 为 0 时复盘后直接结束）。
    @discardableResult
    func start(title: String, category: String, focusMinutes: Int, breakMinutes: Int) -> PomodoroSession {
        let now = Date()
        archiveCurrentIfNeeded()

        let trimmedTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedCategory = category.trimmingCharacters(in: .whitespacesAndNewlines)
        let focus = min(180, max(1, focusMinutes))
        let rest = min(120, max(0, breakMinutes))

        // startedAt 取整到秒，避免 ISO8601 落盘丢小数造成的微小漂移。
        let started = Date(timeIntervalSince1970: floor(now.timeIntervalSince1970))
        let session = PomodoroSession(
            id: UUID().uuidString,
            title: trimmedTitle.isEmpty ? "专注" : trimmedTitle,
            intentCategory: trimmedCategory.isEmpty ? "study" : trimmedCategory,
            focusMinutes: focus,
            breakMinutes: rest,
            startedAt: started,
            focusEndsAt: started.addingTimeInterval(TimeInterval(focus * 60)),
            breakEndsAt: nil,
            phase: .focus,
            status: .running,
            reviewedAt: nil,
            reviewNote: nil,
            reviewAccepted: nil
        )

        active = session
        persist()
        updateTimers()
        addFocusEndNotification(for: session, now: now)
        onPhaseChange?(.focus)
        onUpdate?()
        return session
    }

    /// 结束当前会话。phase 若已是 .finished 只清除 UI 状态，不会重复归档。
    /// reason 仅用于日志（契约结构体没有存储字段）。
    func stop(reason: String) {
        guard let current = active else { return }
        NSLog("Shiji: pomodoro stopped (\(reason))")
        if current.status == .running {
            var aborted = current
            aborted.status = .aborted
            aborted.phase = .finished
            archive(aborted)
        }
        active = nil
        persist()
        cancelPendingTimerNotifications(timerSessionID: current.id)
        stopCountdownTimer()
        updateTimers()
        onPhaseChange?(.finished)
        onUpdate?()
    }

    /// 跳过休息，直接结束本次会话（记 status = .finished）。
    func skipBreak() {
        guard var session = active, session.status == .running, session.phase == .breakTime else { return }
        session.breakEndsAt = Date()
        finishBreak(&session, now: Date(), notify: true)
    }

    /// 提交复盘。按约定：无论 accepted 与否都进入休息（休息本身是必要的）；
    /// accepted 记录在额外可选字段 reviewAccepted 上，供洞察统计「有效专注」。
    func submitReview(accepted: Bool, note: String?) {
        guard var session = active, session.status == .running, session.phase == .review else { return }
        let now = Date()
        let trimmedNote = (note ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        session.reviewedAt = now
        session.reviewNote = trimmedNote.isEmpty ? nil : trimmedNote
        session.reviewAccepted = accepted

        if session.breakMinutes <= 0 {
            session.phase = .finished
            session.status = .finished
            session.breakEndsAt = now
            archive(session)
            active = session
            persist()
            stopCountdownTimer()
            cancelPendingTimerNotifications(timerSessionID: session.id)
            updateTimers()
            onPhaseChange?(.finished)
            onUpdate?()
            return
        }

        session.phase = .breakTime
        session.status = .running
        session.breakEndsAt = now.addingTimeInterval(TimeInterval(session.breakMinutes * 60))
        active = session
        persist()
        updateTimers()
        addBreakEndNotification(for: session, now: now)
        onPhaseChange?(.breakTime)
        onUpdate?()
    }

    // MARK: - 计划 API

    /// 设置每日询问计划（ISO weekday：1=周一…7=周日；非法值会被过滤/夹取）。
    func setSchedule(enabled: Bool, weekdays: Set<Int>, hour: Int, minute: Int) {
        schedule = PomodoroSchedule(enabled: enabled, weekdays: weekdays, hour: hour, minute: minute).normalized
        persist()
        updateTimers()
        scheduleDailyPrompt()
        onUpdate?()
    }

    /// 请求本地通知授权；授权成功后重新挂上每日询问与当前会话的到点通知。
    /// 在没有 App bundle / 未签名环境（如 swiftc 测试二进制）下安全降级，不崩溃。
    func requestNotificationPermission() {
        guard Self.notificationsSupported else {
            notificationAuthorized = false
            NSLog("Shiji: notifications unavailable (no app bundle); in-app fallback enabled")
            return
        }
        notificationPermissionRequested = true
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { [weak self] granted, error in
            if let error {
                NSLog("Shiji: notification authorization failed: \(error.localizedDescription)")
            }
            DispatchQueue.main.async {
                guard let self else { return }
                self.notificationAuthorized = granted
                if granted {
                    self.configureNotificationCategories()
                    self.refreshScheduledNotifications(now: Date())
                    self.scheduleDailyPrompt()
                }
            }
        }
    }

    /// 按当前 schedule 重新挂每日询问通知（每个启用星期一条 repeating 通知）。
    func scheduleDailyPrompt() {
        guard Self.notificationsSupported else { return }
        let center = UNUserNotificationCenter.current()
        cancelDailyPendingNotifications(center: center)
        guard schedule.enabled, !schedule.weekdays.isEmpty else { return }

        let timeText = String(format: "%02d:%02d", schedule.hour, schedule.minute)
        for weekday in schedule.weekdays.sorted() {
            var components = DateComponents()
            components.weekday = weekday
            components.hour = schedule.hour
            components.minute = schedule.minute
            components.second = 0
            let trigger = UNCalendarNotificationTrigger(dateMatching: components, repeats: true)

            let content = UNMutableNotificationContent()
            content.title = "今天要开始专注吗？"
            content.body = "\(timeText) 到了。开始一个 25 分钟番茄，还是今天先不用？"
            content.sound = .default
            content.categoryIdentifier = NotificationID.categoryDaily
            content.threadIdentifier = "shiji.pomodoro.daily"
            content.userInfo = ["kind": "dailyPrompt", "weekday": weekday]

            let request = UNNotificationRequest(
                identifier: NotificationID.dailyPrefix + "\(weekday)",
                content: content,
                trigger: trigger
            )
            center.add(request) { error in
                if let error {
                    NSLog("Shiji: failed to schedule daily prompt: \(error.localizedDescription)")
                }
            }
        }
    }

    // MARK: - 查询辅助（UI 用）

    /// 当前阶段剩余秒数（focus / breakTime），其它阶段为 0。
    func remainingSeconds(now: Date = Date()) -> Int {
        guard let session = active, session.status == .running else { return 0 }
        switch session.phase {
        case .focus:
            return max(0, Int(ceil(session.focusEndsAt.timeIntervalSince(now))))
        case .breakTime:
            guard let end = session.breakEndsAt else { return 0 }
            return max(0, Int(ceil(end.timeIntervalSince(now))))
        case .review, .finished:
            return 0
        }
    }

    /// 当前阶段进度 0...1（用于进度环）。
    func progress(now: Date = Date()) -> Double {
        guard let session = active, session.status == .running else { return 0 }
        switch session.phase {
        case .focus:
            let total = session.focusEndsAt.timeIntervalSince(session.startedAt)
            guard total > 0 else { return 1 }
            return min(1, max(0, now.timeIntervalSince(session.startedAt) / total))
        case .breakTime:
            guard let end = session.breakEndsAt, let start = session.reviewedAt else { return 0 }
            let total = end.timeIntervalSince(start)
            guard total > 0 else { return 1 }
            return min(1, max(0, now.timeIntervalSince(start) / total))
        case .review, .finished:
            return 0
        }
    }

    /// 下一次每日询问时间（本地时区）；计划未启用时返回 nil。
    func nextDailyPromptDate(after date: Date = Date()) -> Date? {
        guard schedule.enabled, !schedule.weekdays.isEmpty else { return nil }
        let calendar = Calendar.current
        let todayStart = calendar.startOfDay(for: date)
        for offset in 0...7 {
            guard let day = calendar.date(byAdding: .day, value: offset, to: todayStart) else { continue }
            guard schedule.weekdays.contains(Self.isoWeekday(day)) else { continue }
            guard let candidate = calendar.date(
                bySettingHour: schedule.hour,
                minute: schedule.minute,
                second: 0,
                of: day
            ) else { continue }
            if candidate > date { return candidate }
        }
        return nil
    }

    // MARK: - Timer

    /// 内部 tick（也供测试注入时间）。每秒由 Timer 调用；会推进状态机并触发 onUpdate。
    func tick(now: Date = Date()) {
        evaluate(now: now)
        checkDailyPromptDue(now: now)
        onUpdate?()
    }

    private func evaluate(now: Date) {
        guard var session = active, session.status == .running else { return }
        switch session.phase {
        case .focus:
            guard now >= session.focusEndsAt else { return }
            session.phase = .review
            session.breakEndsAt = nil
            active = session
            persist()
            stopCountdownTimer()
            updateTimers()
            NSLog("Shiji: pomodoro focus finished, waiting for review")
            onPhaseChange?(.review)
        case .breakTime:
            guard let end = session.breakEndsAt else {
                finishBreak(&session, now: now, notify: true)
                return
            }
            if now >= end {
                finishBreak(&session, now: now, notify: true)
            }
        case .review, .finished:
            break
        }
    }

    private func finishBreak(_ session: inout PomodoroSession, now: Date, notify: Bool) {
        session.phase = .finished
        session.status = .finished
        if session.breakEndsAt == nil { session.breakEndsAt = now }
        archive(session)
        active = session
        persist()
        stopCountdownTimer()
        cancelPendingTimerNotifications(timerSessionID: session.id)
        updateTimers()
        NSLog("Shiji: pomodoro finished")
        if notify { onPhaseChange?(.finished) }
        if notify { onUpdate?() }
    }

    private func updateTimers() {
        let needsCountdown: Bool = {
            guard let session = active, session.status == .running else { return false }
            switch session.phase {
            case .focus, .breakTime: return true
            case .review, .finished: return false
            }
        }()
        if needsCountdown { ensureCountdownTimer() } else { stopCountdownTimer() }
        if schedule.enabled { ensureHousekeepingTimer() } else { stopHousekeepingTimer() }
    }

    private func ensureCountdownTimer() {
        guard countdownTimer == nil else { return }
        let timer = Timer(timeInterval: Timing.countdownInterval, repeats: true) { [weak self] _ in
            self?.tick(now: Date())
        }
        timer.tolerance = 0.1
        RunLoop.main.add(timer, forMode: .common)
        countdownTimer = timer
    }

    private func stopCountdownTimer() {
        countdownTimer?.invalidate()
        countdownTimer = nil
    }

    private func ensureHousekeepingTimer() {
        guard housekeepingTimer == nil else { return }
        let timer = Timer(timeInterval: Timing.housekeepingInterval, repeats: true) { [weak self] _ in
            guard let self else { return }
            self.checkDailyPromptDue(now: Date())
        }
        timer.tolerance = 5
        RunLoop.main.add(timer, forMode: .common)
        housekeepingTimer = timer
    }

    private func stopHousekeepingTimer() {
        housekeepingTimer?.invalidate()
        housekeepingTimer = nil
    }

    // MARK: - 每日询问

    private func checkDailyPromptDue(now: Date) {
        guard schedule.enabled, !schedule.weekdays.isEmpty else { return }
        guard schedule.weekdays.contains(Self.isoWeekday(now)) else { return }
        let calendar = Calendar.current
        guard let due = calendar.date(bySettingHour: schedule.hour, minute: schedule.minute, second: 0, of: now) else {
            return
        }
        let todayKey = Self.dayKey(now)
        if lastPromptDay == todayKey { return }
        guard now >= due else { return }
        guard now.timeIntervalSince(due) <= Timing.promptGrace else {
            // 2 小时宽限期已过，今天不再补打扰，只标记已处理。
            lastPromptDay = todayKey
            persist()
            return
        }
        // 有通知授权时交给系统通知触发，避免同一天弹两次。
        guard !notificationsAvailable else { return }
        lastPromptDay = todayKey
        persist()
        fireDailyPrompt(now: now)
    }

    private func fireDailyPrompt(now: Date) {
        if let onDailyPrompt {
            onDailyPrompt()
        } else {
            // 通知先于 UI 回调注册（例如 App 被通知点击唤起）时暂存，回调挂上后补发。
            pendingDailyPrompt = true
        }
    }

    private func flushPendingDailyPrompt() {
        guard pendingDailyPrompt, onDailyPrompt != nil else { return }
        pendingDailyPrompt = false
        DispatchQueue.main.async { [weak self] in
            self?.onDailyPrompt?()
        }
    }

    private func markPromptedToday(now: Date = Date()) {
        let key = Self.dayKey(now)
        guard lastPromptDay != key else { return }
        lastPromptDay = key
        persist()
    }

    // MARK: - 通知

    /// 当前进程能否使用 UNUserNotificationCenter（无 App bundle 的 CLI 会崩溃，先降级）。
    /// 测试可用环境变量 SHIJI_DISABLE_NOTIFICATIONS=1 强制关闭。
    static var notificationsSupported: Bool {
        if ProcessInfo.processInfo.environment["SHIJI_DISABLE_NOTIFICATIONS"] == "1" { return false }
        return Bundle.main.bundleIdentifier != nil
    }

    private func configureNotifications() {
        guard Self.notificationsSupported else {
            notificationAuthorized = false
            return
        }
        let center = UNUserNotificationCenter.current()
        center.delegate = self
        configureNotificationCategories()
        center.getNotificationSettings { [weak self] settings in
            let status = settings.authorizationStatus
            let authorized = status == .authorized || status == .provisional
            DispatchQueue.main.async {
                self?.notificationAuthorized = authorized
            }
        }
    }

    private func configureNotificationCategories() {
        guard Self.notificationsSupported else { return }
        let startAction = UNNotificationAction(
            identifier: NotificationID.actionStart,
            title: "开始",
            options: [.foreground]
        )
        let skipAction = UNNotificationAction(
            identifier: NotificationID.actionSkip,
            title: "今天不用",
            options: []
        )
        let dailyCategory = UNNotificationCategory(
            identifier: NotificationID.categoryDaily,
            actions: [startAction, skipAction],
            intentIdentifiers: [],
            options: []
        )
        let timerCategory = UNNotificationCategory(
            identifier: NotificationID.categoryTimer,
            actions: [],
            intentIdentifiers: [],
            options: []
        )
        UNUserNotificationCenter.current().setNotificationCategories([dailyCategory, timerCategory])
    }

    private func addFocusEndNotification(for session: PomodoroSession, now: Date) {
        guard Self.notificationsSupported else { return }
        let interval = session.focusEndsAt.timeIntervalSince(now)
        guard interval > 0 else { return }
        let content = UNMutableNotificationContent()
        content.title = "专注结束"
        content.body = "「\(session.title)」的 \(session.focusMinutes) 分钟专注已完成，花 30 秒复盘一下这次状态吧。"
        content.sound = .default
        content.categoryIdentifier = NotificationID.categoryTimer
        content.threadIdentifier = "shiji.pomodoro"
        content.userInfo = ["kind": "focusEnd", "sessionId": session.id]
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, interval), repeats: false)
        let request = UNNotificationRequest(
            identifier: NotificationID.focusPrefix + session.id,
            content: content,
            trigger: trigger
        )
        UNUserNotificationCenter.current().add(request) { error in
            if let error {
                NSLog("Shiji: failed to schedule focus notification: \(error.localizedDescription)")
            }
        }
    }

    private func addBreakEndNotification(for session: PomodoroSession, now: Date) {
        guard Self.notificationsSupported, let breakEndsAt = session.breakEndsAt else { return }
        let interval = breakEndsAt.timeIntervalSince(now)
        guard interval > 0 else { return }
        let content = UNMutableNotificationContent()
        content.title = "休息结束"
        content.body = "休息结束，准备好开始下一轮专注了吗？"
        content.sound = .default
        content.categoryIdentifier = NotificationID.categoryTimer
        content.threadIdentifier = "shiji.pomodoro"
        content.userInfo = ["kind": "breakEnd", "sessionId": session.id]
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, interval), repeats: false)
        let request = UNNotificationRequest(
            identifier: NotificationID.breakPrefix + session.id,
            content: content,
            trigger: trigger
        )
        UNUserNotificationCenter.current().add(request) { error in
            if let error {
                NSLog("Shiji: failed to schedule break notification: \(error.localizedDescription)")
            }
        }
    }

    private func cancelDailyPendingNotifications(center: UNUserNotificationCenter) {
        let identifiers = (1...7).map { NotificationID.dailyPrefix + "\($0)" }
        center.removePendingNotificationRequests(withIdentifiers: identifiers)
    }

    private func cancelPendingTimerNotifications(timerSessionID: String?) {
        guard Self.notificationsSupported else { return }
        let center = UNUserNotificationCenter.current()
        if let sessionID = timerSessionID {
            center.removePendingNotificationRequests(withIdentifiers: [
                NotificationID.focusPrefix + sessionID,
                NotificationID.breakPrefix + sessionID
            ])
        }
        center.getPendingNotificationRequests { requests in
            let stale = requests.map(\.identifier).filter {
                $0.hasPrefix(NotificationID.focusPrefix) || $0.hasPrefix(NotificationID.breakPrefix)
            }
            guard !stale.isEmpty else { return }
            center.removePendingNotificationRequests(withIdentifiers: stale)
        }
    }

    /// 重新挂当前会话的到点通知（启动恢复 / 授权成功后调用）。
    private func refreshScheduledNotifications(now: Date) {
        guard Self.notificationsSupported else { return }
        guard let session = active, session.status == .running else { return }
        switch session.phase {
        case .focus where session.focusEndsAt > now:
            addFocusEndNotification(for: session, now: now)
        case .breakTime:
            if let end = session.breakEndsAt, end > now {
                addBreakEndNotification(for: session, now: now)
            }
        default:
            break
        }
    }

    // MARK: - 持久化

    private struct PersistedState: Codable {
        var version: Int
        var active: PomodoroSession?
        var history: [PomodoroSession]
        var schedule: PomodoroSchedule?
        var lastPromptDay: String?

        enum CodingKeys: String, CodingKey {
            case version, active, history, schedule, lastPromptDay
        }

        init(version: Int = 1,
             active: PomodoroSession? = nil,
             history: [PomodoroSession] = [],
             schedule: PomodoroSchedule? = nil,
             lastPromptDay: String? = nil) {
            self.version = version
            self.active = active
            self.history = history
            self.schedule = schedule
            self.lastPromptDay = lastPromptDay
        }

        init(from decoder: Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            version = Self.decodeValue(Int.self, from: container, forKey: .version) ?? 1
            active = Self.decodeValue(PomodoroSession.self, from: container, forKey: .active)
            history = Self.decodeValue([PomodoroSession].self, from: container, forKey: .history) ?? []
            schedule = Self.decodeValue(PomodoroSchedule.self, from: container, forKey: .schedule)
            lastPromptDay = Self.decodeValue(String.self, from: container, forKey: .lastPromptDay)
        }

        /// 容错解码：字段缺失或类型损坏时返回 nil，不让整个文件读取失败。
        private static func decodeValue<T: Decodable>(_ type: T.Type,
                                                      from container: KeyedDecodingContainer<CodingKeys>,
                                                      forKey key: CodingKeys) -> T? {
            (try? container.decodeIfPresent(T.self, forKey: key)).flatMap { $0 }
        }
    }

    private func loadState() {
        guard let data = try? Data(contentsOf: fileURL) else { return }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        guard let state = try? decoder.decode(PersistedState.self, from: data) else {
            NSLog("Shiji: failed to decode pomodoro.json, starting fresh")
            return
        }
        active = state.active
        history = Array(state.history.prefix(Timing.historyLimit))
        if let schedule = state.schedule {
            self.schedule = schedule.normalized
        }
        lastPromptDay = state.lastPromptDay
    }

    private func persist() {
        let state = PersistedState(
            version: 1,
            active: active,
            history: history,
            schedule: schedule,
            lastPromptDay: lastPromptDay
        )
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        do {
            let data = try encoder.encode(state)
            try data.write(to: fileURL, options: .atomic)
            try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: fileURL.path)
        } catch {
            NSLog("Shiji: failed to save pomodoro.json: \(error)")
        }
    }

    // MARK: - 恢复

    private func restoreActiveSession(now: Date) {
        guard var session = active else { return }
        var changed = false

        switch session.phase {
        case .focus:
            if session.status != .running {
                archive(session)
                active = nil
                changed = true
            } else if now >= session.focusEndsAt {
                // 专注在 App 关闭期间结束：恢复为 review，等待用户复盘。
                session.phase = .review
                session.breakEndsAt = nil
                active = session
                changed = true
                NSLog("Shiji: restored pomodoro as review (focus ended while app was closed)")
            }
        case .breakTime:
            if session.status != .running {
                archive(session)
                active = nil
                changed = true
            } else if let end = session.breakEndsAt {
                if now >= end {
                    finishBreak(&session, now: now, notify: false)
                    changed = true
                }
            } else {
                session.phase = .review
                active = session
                changed = true
            }
        case .finished:
            if session.status == .running { session.status = .finished }
            archive(session)
            active = nil
            changed = true
        case .review:
            if session.status != .running {
                archive(session)
                active = nil
                changed = true
            }
        }

        if changed { persist() }
    }

    // MARK: - 归档

    private func archiveCurrentIfNeeded() {
        guard let current = active else { return }
        if current.status == .running {
            var aborted = current
            aborted.status = .aborted
            aborted.phase = .finished
            archive(aborted)
        }
        active = nil
        cancelPendingTimerNotifications(timerSessionID: current.id)
        stopCountdownTimer()
    }

    private func archive(_ session: PomodoroSession) {
        history.removeAll { $0.id == session.id }
        history.insert(session, at: 0)
        if history.count > Timing.historyLimit {
            history.removeLast(history.count - Timing.historyLimit)
        }
    }

    // MARK: - 本地日期

    static func isoWeekday(_ date: Date) -> Int {
        // Calendar.weekday: 1=周日 … 7=周六；ISO: 1=周一 … 7=周日。
        let weekday = Calendar.current.component(.weekday, from: date)
        return weekday == 1 ? 7 : weekday - 1
    }

    static func dayKey(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.calendar = Calendar.current
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: date)
    }
}

// MARK: - UNUserNotificationCenterDelegate

extension PomodoroManager: UNUserNotificationCenterDelegate {

    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        // App 在前台时也展示横幅，让「专注结束 / 休息结束」不丢。
        completionHandler([.banner, .list, .sound])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                didReceive response: UNNotificationResponse,
                                withCompletionHandler completionHandler: @escaping () -> Void) {
        let request = response.notification.request
        let category = request.content.categoryIdentifier
        let action = response.actionIdentifier
        let now = Date()

        DispatchQueue.main.async { [weak self] in
            defer { completionHandler() }
            guard let self else { return }

            if category == NotificationID.categoryDaily {
                if action == NotificationID.actionSkip {
                    self.markPromptedToday(now: now)
                    self.onDailyDismiss?()
                } else if action == NotificationID.actionStart || action == UNNotificationDefaultActionIdentifier {
                    self.markPromptedToday(now: now)
                    self.fireDailyPrompt(now: now)
                }
            } else if category == NotificationID.categoryTimer {
                // 点开专注/休息通知时刷新一次 UI（状态机已在 tick 中推进）。
                self.onUpdate?()
            }
        }
    }
}
