# 时迹 · macOS P0 核心版 1.0

时迹是一款**自动记录 Mac 前台应用时间**的菜单栏 App：自动切分时间线、合并短暂插曲、记录窗口标题与后台音频，并提供番茄时段、手动补段、Apple 健康导入、AI 语义分类与本地纠正记忆。

这一版按《时间记录 App 设计文档》的 **P0（自用核心）** 收敛，**只做 macOS**；iOS/iPadOS 与 CloudKit 多端同步留到 P1。

![v1.0 00–24 时间线：副栏与番茄主块](screenshots/05-p0-today.png)

![v1.0 数据与隐私](screenshots/06-p0-settings.png)

## 版本规则

从 1.0 开始按下面的节奏迭代，每次发版都必须同步更新 `VERSION`、`README` 的版本记录和 [`CHANGELOG.md`](CHANGELOG.md)，并在 GitHub 提交：

- **1.0**：当前基线（已完成的功能集合）；
- **1.1**：开始修改一个新功能时使用；
- **1.1.1 / 1.1.2 …**：同一个功能上的精修、小修、细节调整，每改一次升一个 patch；
- 你说“这个功能完成了”之后，下一个功能才进入 **1.2**；
- 功能开发中如果只是修一个细节，不要跳到 1.2，继续用 1.1.x。

| 版本 | 日期 | 内容 |
|---|---|---|
| 1.0.0 | 2026-12-06 | 当前 P0 核心基线：自动采集、120 秒插曲聚合、00–24 时间轴、主块下方切换副栏、番茄主块 + App 副栏、后台音频、AI 分类/纠正记忆、手动补段、健康导入、开机自启、复制粘贴与 AI 下拉配置 |

## 1.0 完成内容

### 1. 自动采集与 120 秒插曲聚合

- 每 2 秒读取前台 App、窗口标题、键鼠空闲状态；
- 插曲阈值：**120 秒**；A → B（≤120 秒）→ A 会合并成一整段 A 主活动，B 作为「短暂切换」缩成小图标显示在主块**下方独立副栏**；
- 支持连环切换 A → B → C → A：回到谁谁是锚点，B/C 都记为插曲；副栏图标可点开查看具体切换软件；
- 空闲阈值 **180 秒**；播放视频/音频时不会因键鼠空闲被误切；
- 时间轴覆盖 **00:00–24:00**（不再从 06:00 开始）；时间块高度按分钟成正比（1 小时约是 30 分钟的 2 倍），空白时段封顶压缩避免占满屏幕；
- 时间轴显示跨度，统计用净时长；插曲不重复计数；
- 切换到「时迹」自身不算打断：时迹停留时间不计入统计，短时回来会合并，超过阈值才分开。

### 2. Mac 后台音频自动归属（并行音频层）

- macOS 14+ 通过 CoreAudio 进程列表读取正在出声的 App（PID / bundle ID / isRunning），**不需要音频捕获权限**；
- Chrome / Bilibili / 通义等 helper 进程会映射回主 App；
- 前台播放器不重复生成音频块；后台播放（如边写论文边听歌）生成独立音频块；
- 时间线上有一条「背景音频 · 并行媒体消费」轨道，单列媒体消费，不计入屏幕专注；
- macOS 14 以下自动降级，不崩溃。

### 3. 单端番茄时段（主动意图层）

- 顶部「专注」或菜单栏「开始专注…」发起；
- 预设 25/5、50/10，也支持自定义专注/休息分钟数；
- 菜单栏倒计时 + 系统通知；结束专注后弹出**核对卡**，列出窗口内用过的 App 与分类；
- 核对结果写入纠正记忆；
- 每日询问：按星期 + 时间设置本地通知，通知动作「开始」/「今天不用」，无通知权限时 App 内轮询兜底；
- 番茄期间仍正常记录被动时间线，番茄意图作为 AI 分类先验。
- **番茄是主时间块，期间 App 缩成下方副栏**：番茄窗口内不再为每个 App 单独占一条主卡片，而是番茄主块 + 「期间打开」App 小图标副栏；番茄结束后 App 主块恢复。番茄标题用于结束核对与 AI 分类先验，不替代 App 名。休息期 App 仍会被记录（当前版本尚未把休息期从工作/学习专注统计中剔除，后续补）。

### 4. AI 分类与纠正记忆

- 本地纠正记忆优先：手动改分类会写入「App + 窗口标题特征 → 类别」，之后命中不联网；
- 可配置任意 **OpenAI 兼容 API**：Base URL、模型、API Key（只保存在本机 `ai_config.json`，权限 0600）；
- **Base URL 与模型都可下拉选择**常用服务：OpenAI、DeepSeek、通义 DashScope、Kimi、智谱 GLM、MiniMax、硅基流动、Ollama；也可选「自定义」填写；选择 Base URL 后模型列表自动切换；
- 「重新分类今天」批量调用云端 AI，结果写回当天记录；
- 记忆库可查看、单条删除；命中记忆不调用 API。

### 5. 保留并完善的能力

- 手动补段：点空白/「补记时间」，来源标「手动」，参与统计；
- 窗口标题：辅助功能授权后可读，供媒体识别与 AI 分类；
- 媒体播放：前台视频标题识别、多个视频合并到备注、学习/娱乐启发式分类，可手动改；
- Apple 健康导入：睡眠/运动只计入总记录和分类，不参与屏幕/专注统计；
- 开机自启：本地 LaunchAgent，登录后菜单栏后台启动；
- 数据导出：菜单栏「导出数据…」导出 JSON；
- 输入框支持系统快捷键 **Cmd+C / Cmd+V / Cmd+A / Cmd+Z**（1.0 补上了 App 的 Edit 菜单，API Key 可以直接粘贴）；
- 本地数据总览与隐私说明。

## 首次使用

1. 双击 `build/时迹.app`（或 `dist/时迹-macOS-试用版.zip` 解压后打开）；
2. 菜单栏出现「时迹」；窗口关闭只是隐藏；
3. 建议开启**辅助功能权限**（读窗口标题 / 媒体识别）：
   `数据与隐私 → 媒体识别 → 开启辅助功能权限`；
4. 需要 AI 时：`数据与隐私 → AI 与纠正记忆 → AI 设置`，填 OpenAI 兼容接口；
5. 想开始专注：右上「专注」或菜单栏「开始专注…」；
6. 想设置每日询问：`数据与隐私 → 番茄时段 → 每日询问`。

## 数据与隐私

- 应用记录：`~/Library/Application Support/Shiji/sessions.json`
- 后台音频：`~/Library/Application Support/Shiji/audio.json`
- 健康记录：`~/Library/Application Support/Shiji/health.json`
- 番茄：`pomodoro.json`
- 纠正记忆：`corrections.json`
- AI 配置：`ai_config.json`（仅本机；Key 以 0600 权限写入）
- 开机自启：`~/Library/LaunchAgents/com.shiji.timetrace.login.plist`
- 默认不上传。启用云端 AI 时，仅发送 App 名、窗口标题、番茄意图等分类所需字段到你自己配置的接口。
- 不读取窗口内容、网页内容、键盘输入，不截屏。

## 当前限制（重要）

- **仅 macOS / Apple Silicon**；iOS、iPadOS、CloudKit 多端同步未做；
- 本地事件库仍是 **JSON**，尚未迁移到 SQLite（P0 功能已覆盖，后续重构）；
- 手动补段目前保存在 WebView localStorage，未并入 Swift 事件库/导出；
- 番茄是**单端**（Mac），多端同步开始/核对未做；
- 每日询问依赖 macOS 本地通知；ad-hoc 签名 App 可能需要在系统设置中允许通知；
- 后台音频自动归属仅 macOS 14+；Safari 若由 WebKit GPU 进程出声，可能漏掉（已按“无法归属则丢弃”处理）；
- AI 分类是云端可选能力；无 Key / 关闭时只使用规则与本地纠正记忆；
- 时间线/窗口标题需辅助功能权限；未授权时退化为 App 级记录；
- 健康数据目前是 Apple Health 导出文件导入，不是自动同步；
- App 为 ad-hoc 签名，未公证；分发需正式签名与 App Store 流程。

## 从源码构建

```bash
cd shiji-app
bash build.sh
# build/时迹.app
# dist/时迹-macOS-试用版.zip
```

依赖 macOS Command Line Tools 的 `swiftc`，无第三方包、无 Xcode 工程。构建脚本把 Swift module cache 放在 `/tmp`。

## 目录

```
shiji-app/
├── Sources/
│   ├── main.swift              # 菜单栏、窗口、WebView、JS bridge、导出
│   ├── Collector.swift         # 前台采集、空闲、媒体、后台音频跟踪
│   ├── UsageStore.swift        # 会话/音频/健康持久化、快照
│   ├── AppCatalog.swift        # bundleId → App 元数据
│   ├── MediaDetector.swift     # 媒体标题/学习娱乐启发式
│   ├── AudioMonitor.swift      # CoreAudio 后台音频归属
│   ├── PomodoroManager.swift   # 番茄状态机、通知、每日询问
│   ├── CorrectionMemory.swift  # 本地纠正记忆
│   ├── AIClient.swift          # OpenAI 兼容分类客户端 / 配置
│   ├── HealthImporter.swift    # Apple Health export.xml
│   └── LoginItem.swift         # 开机自启
├── web/                        # 原生模式 Web UI（self-contained）
├── docs/design.md              # 设计文档
├── VERSION                     # 当前版本号（build.sh 读取）
├── CHANGELOG.md                # 版本记录
├── Resources/
├── build.sh
└── screenshots/
```


## GitHub

已同步到：<https://github.com/Heliotropess/shiji>

本地 `main` 与 `origin/main` 一致；后续更新：

```bash
cd shiji-app
git add .
git commit -m "说明这次改了什么"
git push origin main
```

App 的 `build/`、`dist/`、`.app`、`.zip` 已在 `.gitignore` 中，GitHub 仓库只保留源码、Web UI、文档和截图。
