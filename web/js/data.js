/*!
 * 时迹 · 跨端时间记录 Demo
 * data.js — 数据模型 / 自动采集模拟 / 汇总统计 / 本地存储
 *
 * 这是整个 Demo 唯一的“事实来源”。页面模块只通过 window.TT 读取数据，
 * 不重复实现业务逻辑。正式版中，这一层会被替换为各端 Agent + 云端同步。
 */
(function (root) {
  'use strict';

  var TT = root.TT = root.TT || {};
  var DAY_MINUTES = 1440;
  var GAP_MIN = 12;          // 小于 12 分钟的空隙忽略
  var DAY_START = 0;         // 时间线覆盖 00:00–24:00
  var LS_PREFIX = 'shiji.demo.v1.';

  /* ------------------------------------------------------------------ *
   * 分类 / 应用 / 设备
   * ------------------------------------------------------------------ */

  var CATEGORIES = [
    { id: 'work',        name: '工作', color: '#3B72F6', soft: '#EAF1FF' },
    { id: 'study',       name: '学习', color: '#7C5CFC', soft: '#F0EBFF' },
    { id: 'communicate', name: '沟通', color: '#12A594', soft: '#E2F7F3' },
    { id: 'leisure',     name: '娱乐', color: '#F0567A', soft: '#FDEBF0' },
    { id: 'life',        name: '生活', color: '#F0A202', soft: '#FFF4DC' },
    { id: 'exercise',    name: '运动', color: '#30B36A', soft: '#E5F8EF' },
    { id: 'rest',        name: '休息', color: '#8D93A6', soft: '#EFF1F5' },
    { id: 'sleep',       name: '睡眠', color: '#B08968', soft: '#F4EDE7' }
  ];
  var CAT = Object.fromEntries(CATEGORIES.map(function (c) { return [c.id, c]; }));

  /* ------------------------------------------------------------------ *
   * 原生模式：由 macOS App 注入 window.__SHIJI_NATIVE__ / __SHIJI_BOOTSTRAP__
   * 本机试用版不生成模拟数据，只读取真实采集快照。
   * ------------------------------------------------------------------ */
  var NATIVE_MODE = !!root.__SHIJI_NATIVE__;
  var NATIVE_SNAPSHOT = root.__SHIJI_BOOTSTRAP__ || null;
  var NATIVE_DEVICE_ID = 'macbook';
  var nativeDays = {};
  var nativeAudioDays = {};

  function nativeDeviceFromSnapshot() {
    var d = (NATIVE_SNAPSHOT && NATIVE_SNAPSHOT.device) || {};
    return {
      id: NATIVE_DEVICE_ID,
      name: d.name || '本机 Mac',
      short: d.short || '本机',
      platform: d.platform || 'macOS',
      kind: d.kind || 'laptop',
      color: d.color || '#3B72F6',
      online: d.online !== false,
      lastSync: d.lastSync || '刚刚',
      battery: d.battery != null ? d.battery : null,
      agent: d.agent || 'native 0.2.0'
    };
  }

  function normalizeNativeDays(snap) {
    var out = {};
    if (!snap || !snap.days || typeof snap.days !== 'object') return out;
    Object.keys(snap.days).forEach(function (key) {
      var list = (snap.days[key] || []).map(function (s, i) {
        var app = (snap.apps || []).filter(function (a) { return a.id === s.appId; })[0] || {};
        return {
          id: s.id || (key + '-n' + i),
          appId: s.appId || 'unknown',
          device: s.device || NATIVE_DEVICE_ID,
          start: Math.max(0, Math.min(DAY_MINUTES, Number(s.start) || 0)),
          end: Math.max(0, Math.min(DAY_MINUTES, Number(s.end) || 0)),
          title: s.title || app.name || s.appId || '应用',
          category: CAT[s.category] ? s.category : (CAT[app.cat] ? app.cat : 'work'),
          source: s.source || 'auto',
          screen: s.screen !== false,
          focus: typeof s.focus === 'number' ? s.focus : 0.75,
          note: s.note || '',
          isMedia: !!s.isMedia,
          windowTitle: s.windowTitle || '',
          aiLabel: s.aiLabel || '',
          aiConfidence: Number(s.aiConfidence) || 0,
          pomodoroId: s.pomodoroId || ''
        };
      }).filter(function (s) { return s.end > s.start; }).sort(function (a, b) { return a.start - b.start || a.end - b.end; });
      if (list.length) out[key] = list;
    });
    return out;
  }

  function normalizeNativeAudioDays(snap) {
    var out = {};
    if (!snap || !snap.audioDays || typeof snap.audioDays !== 'object') return out;
    Object.keys(snap.audioDays).forEach(function (key) {
      var list = (snap.audioDays[key] || []).map(function (a, i) {
        return {
          id: a.id || (key + '-a' + i),
          appId: a.appId || 'audio',
          appName: a.appName || '后台音频',
          start: Math.max(0, Math.min(DAY_MINUTES, Number(a.start) || 0)),
          end: Math.max(0, Math.min(DAY_MINUTES, Number(a.end) || 0)),
          title: a.title || a.appName || '后台音频',
          category: CAT[a.category] ? a.category : 'entertainment',
          color: a.color || '#7C5CFC'
        };
      }).filter(function (a) { return a.end > a.start; }).sort(function (a, b) { return a.start - b.start; });
      if (list.length) out[key] = list;
    });
    return out;
  }

  nativeDays = NATIVE_MODE ? normalizeNativeDays(NATIVE_SNAPSHOT) : {};
  nativeAudioDays = NATIVE_MODE ? normalizeNativeAudioDays(NATIVE_SNAPSHOT) : {};

  var DEMO_DEVICES = [
    { id: 'macbook', name: 'MacBook Pro', short: 'Mac', platform: 'macOS 26.0', kind: 'laptop', color: '#3B72F6', online: true,  lastSync: '刚刚',      battery: 82, agent: 'v0.9.2' },
    { id: 'iphone',  name: 'iPhone 16 Pro', short: 'iPhone', platform: 'iOS 26.0', kind: 'phone',  color: '#12A594', online: true,  lastSync: '2 分钟前',  battery: 64, agent: 'v0.9.2' },
    { id: 'ipad',    name: 'iPad Air', short: 'iPad', platform: 'iPadOS 26.0', kind: 'tablet', color: '#7C5CFC', online: false, lastSync: '昨天 22:31', battery: 38, agent: 'v0.9.1' },
    { id: 'windows', name: 'Windows PC', short: 'Windows', platform: 'Windows 11', kind: 'desktop', color: '#F0A202', online: true, lastSync: '5 分钟前', battery: null, agent: 'v0.9.2' }
  ];
  var DEVICES = NATIVE_MODE ? [nativeDeviceFromSnapshot()] : DEMO_DEVICES;
  var DEVICE = Object.fromEntries(DEVICES.map(function (d) { return [d.id, d]; }));

  // devices 字段表示该应用通常出现在哪些端上（权重）。
  var APPS = [
    // 工作
    { id: 'vscode', name: 'Visual Studio Code', short: 'VS Code', mark: 'VS', color: '#2F73D8', cat: 'work', devices: { macbook: 8, windows: 2 },
      titles: ['shiji — App.tsx', 'shiji — data.js', 'design-system.css', 'index.html', 'sync-agent.rs', 'README.md'] },
    { id: 'figma', name: 'Figma', short: 'Figma', mark: 'Fg', color: '#A259FF', cat: 'work', devices: { macbook: 9, windows: 1 },
      titles: ['时迹 · 报告页设计', '时迹 · 桌面端主界面', '设计系统 · Components', 'Calflow 参考拆解'] },
    { id: 'chrome', name: 'Google Chrome', short: 'Chrome', mark: 'C', color: '#4285F4', cat: 'work', devices: { macbook: 7, windows: 3 },
      titles: ['GitHub · Pull requests', 'React 官方文档', 'Linear · 迭代看板', 'Figma Community', '产品需求文档'] },
    { id: 'notion', name: 'Notion', short: 'Notion', mark: 'N', color: '#2F2F2F', cat: 'work', devices: { macbook: 9, ipad: 1 },
      titles: ['2026 Q4 产品路线图', '周计划 · 11 月', '用户访谈笔记', '竞品分析 · 时间追踪'] },
    { id: 'terminal', name: 'Terminal', short: 'Terminal', mark: '>_', color: '#1F2937', cat: 'work', devices: { macbook: 1 },
      titles: ['npm run dev', 'git status', 'pnpm build', 'node scripts/sync.js'] },
    { id: 'excel', name: 'Microsoft Excel', short: 'Excel', mark: 'X', color: '#217346', cat: 'work', devices: { windows: 6, macbook: 4 },
      titles: ['2026 年度预算.xlsx', '项目排期 · 11月.xlsx', '用户增长数据.xlsx'] },
    // 学习
    { id: 'anki', name: 'Anki', short: 'Anki', mark: 'A', color: '#2B5CAB', cat: 'study', devices: { ipad: 5, macbook: 3, iphone: 2 },
      titles: ['日语 N2 · 核心词汇', '认知心理学 · 记忆', '英语长难句 · 每日 30', '专业课 · 章节复习'] },
    { id: 'obsidian', name: 'Obsidian', short: 'Obsidian', mark: 'Ob', color: '#6D4AFF', cat: 'study', devices: { macbook: 6, ipad: 4 },
      titles: ['读书笔记 · 深度工作', '2026 年度复盘', '卡片盒笔记 · 索引', '产品思考 · 时间可视化'] },
    { id: 'safari', name: 'Safari', short: 'Safari', mark: 'S', color: '#2E8BF0', cat: 'study', devices: { macbook: 6, ipad: 4, iphone: 2 },
      titles: ['Apple Developer · Screen Time', '少数派 · 效率工具', 'MDN · Web APIs', '豆瓣读书 · 置身事内'] },
    { id: 'books', name: 'Apple Books', short: 'Books', mark: 'Bk', color: '#E86A33', cat: 'study', devices: { ipad: 8, iphone: 2 },
      titles: ['置身事内 · 中国政府与经济发展', '深度工作', '设计中的设计'] },
    // 沟通
    { id: 'feishu', name: '飞书', short: '飞书', mark: '飞', color: '#3370FF', cat: 'communicate', devices: { macbook: 7, iphone: 3 },
      titles: ['产品群 · 需求讨论', '周会 · 设计评审', '飞书文档 · 评审意见', '项目群 · 上线同步'] },
    { id: 'wechat', name: '微信', short: '微信', mark: '微', color: '#07C160', cat: 'communicate', devices: { iphone: 8, macbook: 2 },
      titles: ['家庭群', '微信 · 朋友', '文件传输助手', '项目小群'] },
    { id: 'mail', name: '邮件', short: 'Mail', mark: '邮', color: '#3478F6', cat: 'communicate', devices: { macbook: 7, iphone: 3 },
      titles: ['收件箱 · 项目周报', 'Re: 设计稿反馈', '订阅 · 产品周刊'] },
    { id: 'tencentmeeting', name: '腾讯会议', short: '腾讯会议', mark: '会', color: '#2D7DF6', cat: 'communicate', devices: { macbook: 8, iphone: 2 },
      titles: ['周会 · 产品与研发', '用户访谈 · 小林', '设计评审 · 报告页'] },
    // 娱乐
    { id: 'bilibili', name: '哔哩哔哩', short: 'Bilibili', mark: 'B', color: '#FB7299', cat: 'leisure', devices: { iphone: 5, ipad: 3, windows: 2 },
      titles: ['纪录片 · 但是还有书籍', '科技区 · 时间管理 App', '影视飓风 · 年度盘点', '音乐现场 · 周杰伦'] },
    { id: 'youtube', name: 'YouTube', short: 'YouTube', mark: 'YT', color: '#FF3B30', cat: 'leisure', devices: { ipad: 4, windows: 3, macbook: 3 },
      titles: ['F1 · 巴西站集锦', 'The Verge · 新品上手', 'Lofi Girl · 学习歌单', '设计频道 · UI 动效'] },
    { id: 'steam', name: 'Steam', short: 'Steam', mark: 'St', color: '#1B2838', cat: 'leisure', devices: { windows: 8, macbook: 2 },
      titles: ['艾尔登法环', '文明 VI', '双人成行', 'CS2 · 休闲模式'] },
    { id: 'music', name: '网易云音乐', short: '网易云', mark: '♪', color: '#E23A3A', cat: 'leisure', devices: { iphone: 6, macbook: 4 },
      titles: ['每日推荐', '专注歌单 · 深度工作', '周杰伦 · 叶惠美', '夜晚爵士'] },
    { id: 'xiaohongshu', name: '小红书', short: '小红书', mark: '红', color: '#FF2442', cat: 'leisure', devices: { iphone: 9, ipad: 1 },
      titles: ['家居灵感 · 书桌改造', 'Citywalk 路线', '咖啡探店'] },
    // 生活
    { id: 'calendar', name: '日历', short: '日历', mark: '历', color: '#E5484D', cat: 'life', devices: { iphone: 7, macbook: 3 },
      titles: ['本周安排', '11 月日历', '生日提醒'] },
    { id: 'photos', name: '照片', short: '照片', mark: '图', color: '#F59E0B', cat: 'life', devices: { iphone: 7, ipad: 3 },
      titles: ['2026 旅行 · 回忆', '最近项目', '周末照片'] },
    { id: 'taobao', name: '淘宝', short: '淘宝', mark: '淘', color: '#FF5000', cat: 'life', devices: { iphone: 1 },
      titles: ['桌面收纳 · 购物车', '日用品补货', '咖啡豆'] },
    { id: 'fitness', name: '健身', short: '健身', mark: '健', color: '#30B36A', cat: 'life', devices: { iphone: 1 },
      titles: ['力量训练 · 上肢', '户外步行 · 5.2km', '拉伸 · 15 分钟'] },
    { id: 'health', name: '健康', short: '健康', mark: '健', color: '#FA5C6B', cat: 'life', devices: { iphone: 1 },
      titles: ['睡眠 · 7 小时 12 分', '正念 · 10 分钟', '活动圆环'] },
    { id: 'podcast', name: '小宇宙', short: '小宇宙', mark: '播', color: '#4A6CF7', cat: 'leisure', devices: { iphone: 8, macbook: 2 },
      titles: ['忽左忽右 · 时间与记忆', '声东击西 · 产品设计', '日谈公园'] },
    // 睡眠（由手表 / 手机自动记录，不计入屏幕时间）
    { id: 'sleep', name: '睡眠', short: '睡眠', mark: '眠', color: '#B08968', cat: 'sleep', screen: false, devices: { iphone: 1 },
      titles: ['睡眠 · 自动记录', '睡眠 · 深睡 1h 42m'] }
  ];
  var APP = Object.fromEntries(APPS.map(function (a) { return [a.id, a]; }));

  if (NATIVE_MODE) {
    (NATIVE_SNAPSHOT && NATIVE_SNAPSHOT.apps || []).forEach(function (a) {
      if (!a || !a.id) return;
      var base = APP[a.id];
      if (base) {
        base.name = a.name || base.name;
        base.short = a.short || base.short;
        base.mark = a.mark || base.mark;
        base.color = a.color || base.color;
        base.cat = CAT[a.cat] ? a.cat : base.cat;
        base.devices = base.devices || { macbook: 1 };
        base.titles = base.titles || [base.name];
      } else {
        var app = {
          id: a.id,
          name: a.name || a.id,
          short: a.short || a.name || a.id,
          mark: a.mark || String(a.name || a.id).slice(0, 2),
          color: a.color || '#8D93A6',
          cat: CAT[a.cat] ? a.cat : 'work',
          devices: { macbook: 1 },
          titles: [a.name || a.id]
        };
        APPS.push(app);
        APP[a.id] = app;
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * 工具函数
   * ------------------------------------------------------------------ */

  function pad(n) { return String(n).padStart(2, '0'); }
  function keyOf(date) { return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()); }
  function parseKey(key) {
    var p = String(key).split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  }
  function startOfDay(date) { return new Date(date.getFullYear(), date.getMonth(), date.getDate()); }
  function addDays(date, n) { return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n); }
  function startOfWeek(date) {
    var d = startOfDay(date);
    var offset = (d.getDay() + 6) % 7; // 周一为一周开始
    return addDays(d, -offset);
  }
  function daysBetween(a, b) { return Math.round((startOfDay(b) - startOfDay(a)) / 86400000); }
  function sameDay(a, b) { return keyOf(a) === keyOf(b); }
  function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }
  function ri(rng, min, max) { return min + Math.floor(rng() * (max - min + 1)); }
  function pickWeighted(weights, rng) {
    var entries = Object.keys(weights);
    var total = 0;
    entries.forEach(function (k) { total += weights[k]; });
    var r = rng() * total;
    for (var i = 0; i < entries.length; i++) {
      r -= weights[entries[i]];
      if (r <= 0) return entries[i];
    }
    return entries[entries.length - 1];
  }
  function fmtDur(minutes) {
    minutes = Math.round(minutes || 0);
    if (minutes <= 0) return '0 分钟';
    var h = Math.floor(minutes / 60);
    var m = minutes % 60;
    if (h && m) return h + ' 小时 ' + m + ' 分';
    if (h) return h + ' 小时';
    return m + ' 分钟';
  }
  function fmtDurCompact(minutes) {
    minutes = Math.round(minutes || 0);
    if (minutes <= 0) return '0m';
    var h = Math.floor(minutes / 60);
    var m = minutes % 60;
    if (h && m) return h + 'h ' + pad(m) + 'm';
    if (h) return h + 'h';
    return m + 'm';
  }
  function fmtTime(minutes) {
    minutes = Math.round(minutes || 0);
    var h = Math.floor(minutes / 60) % 24;
    var m = minutes % 60;
    return pad(h) + ':' + pad(m);
  }
  function weekdayShort(date) { return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][date.getDay()]; }
  function weekdayNarrow(date) { return ['日', '一', '二', '三', '四', '五', '六'][date.getDay()]; }
  function escapeHTML(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function percent(part, total) { return total > 0 ? Math.round((part / total) * 1000) / 10 : 0; }
  function sum(arr, fn) { return arr.reduce(function (acc, x) { return acc + (fn ? fn(x) : x); }, 0); }
  function monthName(date) { return (date.getMonth() + 1) + '月'; }

  /* ------------------------------------------------------------------ *
   * 本地存储
   * ------------------------------------------------------------------ */

  var memoryStore = {};
  function lsGet(key, fallback) {
    try {
      var raw = root.localStorage.getItem(LS_PREFIX + key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch (e) { return memoryStore[key] != null ? memoryStore[key] : fallback; }
  }
  function lsSet(key, val) {
    memoryStore[key] = val;
    try { root.localStorage.setItem(LS_PREFIX + key, JSON.stringify(val)); } catch (e) { /* file:// 或隐私模式降级 */ }
  }
  function lsRemove(key) {
    delete memoryStore[key];
    try { root.localStorage.removeItem(LS_PREFIX + key); } catch (e) { /* noop */ }
  }

  var manualEntries = lsGet('manual', {});
  var overrides = lsGet('overrides', {});
  var settings = lsGet('settings', { theme: 'light', welcomeSeen: false, liveTracking: true });
  if (NATIVE_MODE) {
    settings.welcomeSeen = true;
    if (NATIVE_SNAPSHOT && NATIVE_SNAPSHOT.status) settings.liveTracking = !!NATIVE_SNAPSHOT.status.tracking;
  }

  function persistManual() { lsSet('manual', manualEntries); }
  function persistOverrides() { lsSet('overrides', overrides); }

  /* ------------------------------------------------------------------ *
   * 模拟自动采集
   * ------------------------------------------------------------------ */

  var today = startOfDay(new Date());
  var todayKey = keyOf(today);
  var nowMin = (new Date()).getHours() * 60 + (new Date()).getMinutes();
  var baseCache = {};

  function hashKey(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function focusFor(cat, rng) {
    var ranges = {
      work: [0.58, 0.96], study: [0.62, 0.98], communicate: [0.3, 0.7],
      life: [0.15, 0.55], leisure: [0.08, 0.45], rest: [0, 0], sleep: [0, 0]
    };
    var r = ranges[cat] || [0.3, 0.7];
    return Math.round((r[0] + rng() * (r[1] - r[0])) * 100) / 100;
  }
  function pickTitle(app, rng) { return app.titles[Math.floor(rng() * app.titles.length)]; }

  function emitBlock(out, key, block, rng, limit) {
    if (!block || block.start >= limit || block.end <= 0) return;
    var end = Math.min(block.end, limit);
    var cursor = Math.max(0, block.start);
    var lastApp = null;
    if (block.kind === 'sleep') {
      out.push({
        id: key + '-s' + out.length, appId: 'sleep', device: 'iphone',
        start: cursor, end: end, title: '睡眠 · 自动记录', category: 'sleep',
        source: 'auto', screen: false, focus: 0
      });
      return;
    }
    while (cursor < end - 2) {
      var appId = pickWeighted(block.apps, rng);
      if (appId === lastApp && Object.keys(block.apps).length > 1) appId = pickWeighted(block.apps, rng);
      var app = APP[appId];
      if (!app) break;
      var dur = clamp(ri(rng, 7, 32), 5, end - cursor);
      // 小块收尾，避免最后一条太碎
      if (end - cursor - dur < 7) dur = end - cursor;
      var s = cursor;
      var e = Math.min(s + dur, end);
      if (e - s >= 3) {
        out.push({
          id: key + '-s' + out.length,
          appId: appId,
          device: pickWeighted(app.devices, rng),
          start: s,
          end: e,
          title: pickTitle(app, rng),
          category: app.cat,
          source: 'auto',
          screen: app.screen !== false,
          focus: focusFor(app.cat, rng)
        });
        lastApp = appId;
      }
      cursor = e;
      if (rng() < 0.18 && end - cursor > 12) cursor += ri(rng, 2, 6);
    }
  }

  function workBlock(start, end, kind) {
    return {
      start: start, end: end, kind: kind || 'work',
      apps: { vscode: 30, figma: 12, chrome: 14, notion: 10, terminal: 7, feishu: 5, mail: 4, excel: 4 }
    };
  }

  function weekdayBlocks(rng) {
    var blocks = [];
    var wake = ri(rng, 385, 425);              // 06:25 – 07:05
    var workStart = ri(rng, 520, 555);         // 08:40 – 09:15
    var lunchStart = ri(rng, 715, 740);        // 11:55 – 12:20
    var lunchEnd = lunchStart + ri(rng, 70, 95);
    var workEnd = ri(rng, 1075, 1115);         // 17:55 – 18:35
    var dinnerEnd = workEnd + ri(rng, 55, 80);

    blocks.push({ start: 0, end: wake, apps: { sleep: 1 }, kind: 'sleep' });
    blocks.push({
      start: wake + 5, end: wake + 42, kind: 'morning',
      apps: { wechat: 4, calendar: 3, podcast: 2, health: 2, music: 1 }
    });

    // 上午：会议可能插在中间
    var meeting = rng() < 0.58;
    if (meeting) {
      var mStart = ri(rng, 610, 650);
      var mEnd = mStart + ri(rng, 25, 45);
      blocks.push(workBlock(workStart, mStart, 'work'));
      blocks.push({
        start: mStart, end: mEnd, kind: 'meeting',
        apps: rng() < 0.55 ? { feishu: 5, tencentmeeting: 3 } : { tencentmeeting: 6, feishu: 1 }
      });
      blocks.push(workBlock(mEnd, lunchStart, 'work'));
    } else {
      blocks.push(workBlock(workStart, lunchStart, 'work'));
    }

    // 午餐时的手机使用（制造跨端感）
    if (rng() < 0.65) {
      blocks.push({
        start: lunchStart + 35, end: lunchStart + 55, kind: 'lunchphone',
        apps: { bilibili: 3, wechat: 3, xiaohongshu: 2, music: 1 }
      });
    }

    // 下午，中间有一次咖啡休息
    var breakStart = ri(rng, 910, 945);
    blocks.push(workBlock(lunchEnd, breakStart, 'work'));
    var breakEnd = breakStart + ri(rng, 12, 22);
    if (rng() < 0.6) blocks.push({ start: breakEnd + 5, end: workEnd, apps: { vscode: 26, figma: 12, chrome: 15, notion: 12, terminal: 6, feishu: 8, mail: 5, excel: 5 }, kind: 'work' });
    else blocks.push(workBlock(breakEnd, workEnd, 'work'));

    // 晚间
    var eveStart = dinnerEnd + ri(rng, 0, 15);
    blocks.push({
      start: dinnerEnd, end: eveStart, kind: 'dinnerLife',
      apps: { wechat: 3, taobao: 2, photos: 2, music: 2, calendar: 1 }
    });
    var sleepStart = ri(rng, 1405, 1430);       // 23:25 – 23:50
    var readingStart = sleepStart - ri(rng, 25, 40);
    var leisureEnd = readingStart;
    var kind = rng();
    var cursor = eveStart;
    if (kind < 0.6) {
      var studyEnd = Math.min(cursor + ri(rng, 75, 110), leisureEnd - 25);
      blocks.push({
        start: cursor, end: studyEnd, kind: 'study',
        apps: { anki: 10, obsidian: 10, books: 6, safari: 3 }
      });
      cursor = studyEnd;
    } else if (kind < 0.82) {
      var fitEnd = Math.min(cursor + ri(rng, 40, 65), leisureEnd - 25);
      blocks.push({
        start: cursor, end: fitEnd, kind: 'fitness',
        apps: { fitness: 5, health: 3, music: 2 }
      });
      cursor = fitEnd;
      if (leisureEnd - cursor > 40 && rng() < 0.55) {
        var s2 = cursor + ri(rng, 0, 10);
        blocks.push({ start: s2, end: Math.min(s2 + ri(rng, 35, 55), leisureEnd - 10), apps: { anki: 4, obsidian: 3, books: 2 }, kind: 'study' });
      }
    }
    blocks.push({
      start: cursor, end: leisureEnd, kind: 'leisure',
      apps: { bilibili: 6, youtube: 4, music: 4, xiaohongshu: 3, steam: 2, wechat: 2 }
    });
    blocks.push({
      start: readingStart, end: sleepStart, kind: 'reading',
      apps: { books: 5, obsidian: 2, safari: 2 }
    });
    blocks.push({ start: sleepStart, end: DAY_MINUTES, apps: { sleep: 1 }, kind: 'sleep' });
    return blocks;
  }

  function weekendBlocks(rng) {
    var blocks = [];
    var wake = ri(rng, 455, 505);               // 07:35 – 08:25
    blocks.push({ start: 0, end: wake, apps: { sleep: 1 }, kind: 'sleep' });
    blocks.push({
      start: wake + 8, end: wake + 55, kind: 'morning',
      apps: { wechat: 3, calendar: 1, podcast: 3, music: 2, photos: 1 }
    });

    var workStart = ri(rng, 590, 615);          // 09:50 – 10:15
    var workEnd = workStart + ri(rng, 100, 140);
    blocks.push({
      start: workStart, end: workEnd, kind: 'hobby',
      apps: { vscode: 20, figma: 10, notion: 8, chrome: 6, terminal: 4 }
    });

    var lunchEnd = workEnd + ri(rng, 105, 145); // 午间大段空白，方便补记
    var studyStart = lunchEnd;
    var studyEnd = studyStart + ri(rng, 80, 110);
    blocks.push({
      start: studyStart, end: studyEnd, kind: 'study',
      apps: { anki: 6, books: 6, obsidian: 4, safari: 2 }
    });

    var funStart = studyEnd + ri(rng, 0, 15);
    var funEnd = funStart + ri(rng, 100, 140);
    blocks.push({
      start: funStart, end: funEnd, kind: 'leisure',
      apps: { steam: 6, youtube: 5, bilibili: 4, music: 2 }
    });

    var dinnerEnd = funEnd + ri(rng, 70, 105);  // 晚饭空白
    var nightStart = dinnerEnd;
    var sleepStart = ri(rng, 1385, 1420);       // 23:05 – 23:40
    var readingStart = sleepStart - ri(rng, 40, 65);
    var nightEnd = readingStart;
    if (nightEnd - nightStart > 60) {
      blocks.push({
        start: nightStart, end: nightEnd, kind: 'night',
        apps: { bilibili: 5, youtube: 4, steam: 3, music: 2, wechat: 2 }
      });
    }
    blocks.push({
      start: readingStart, end: sleepStart, kind: 'reading',
      apps: { books: 6, obsidian: 2, safari: 2 }
    });
    blocks.push({ start: sleepStart, end: DAY_MINUTES, apps: { sleep: 1 }, kind: 'sleep' });
    return blocks;
  }

  function generateBase(key) {
    var cached = baseCache[key];
    if (cached) return cached;
    if (NATIVE_MODE) {
      var real = (nativeDays[key] || []).slice();
      baseCache[key] = real;
      return real;
    }
    var date = parseKey(key);
    if (date > today) { baseCache[key] = []; return []; }
    var isToday = key === todayKey;
    var limit = isToday ? nowMin : DAY_MINUTES;
    if (limit <= 0) { baseCache[key] = []; return []; }
    var rng = mulberry32(hashKey('shiji:' + key));
    var dow = date.getDay();
    var blocks = (dow === 0 || dow === 6 ? weekendBlocks(rng) : weekdayBlocks(rng));
    blocks.sort(function (a, b) { return a.start - b.start; });
    var out = [];
    blocks.forEach(function (b) { emitBlock(out, key, b, rng, limit); });
    out.sort(function (a, b) { return a.start - b.start || a.end - b.end; });
    baseCache[key] = out;
    return out;
  }

  /* ------------------------------------------------------------------ *
   * 对外数据读取
   * ------------------------------------------------------------------ */

  function manualFor(key) {
    return (manualEntries[key] || []).slice();
  }

  function audioForDay(keyOrDate) {
    var key = typeof keyOrDate === 'string' ? keyOrDate : keyOf(keyOrDate);
    return (nativeAudioDays[key] || []).slice();
  }

  function getSessions(keyOrDate) {
    var key = typeof keyOrDate === 'string' ? keyOrDate : keyOf(keyOrDate);
    if (key > todayKey) return [];
    var base = generateBase(key).map(function (s) {
      var o = overrides[s.id];
      if (!o) return s;
      if (o.hidden) return null;
      if (o.category && o.category !== s.category) return Object.assign({}, s, { category: o.category });
      return s;
    }).filter(Boolean);
    var manual = manualFor(key).map(function (m) {
      return Object.assign({}, m, { source: 'manual', screen: m.category !== 'sleep' });
    });
    return base.concat(manual).sort(function (a, b) { return a.start - b.start || a.end - b.end; });
  }

  function getGaps(keyOrDate, opts) {
    var key = typeof keyOrDate === 'string' ? keyOrDate : keyOf(keyOrDate);
    opts = opts || {};
    var min = opts.min || GAP_MIN;
    var from = opts.from != null ? opts.from : DAY_START;
    var limit;
    if (key > todayKey) limit = 0;
    else if (key === todayKey) limit = Math.min(nowMin, DAY_MINUTES);
    else limit = DAY_MINUTES;
    if (limit <= from || opts.includeFuture === false) return [];
    var sessions = getSessions(key).filter(function (s) { return s.end > from && s.start < limit; });
    var gaps = [];
    var cursor = from;
    sessions.forEach(function (s) {
      if (s.start > cursor + min) gaps.push({ id: key + '-g' + gaps.length, start: cursor, end: s.start, minutes: s.start - cursor });
      cursor = Math.max(cursor, s.end);
    });
    if (limit - cursor >= min) gaps.push({ id: key + '-g' + gaps.length, start: cursor, end: limit, minutes: limit - cursor });
    return gaps;
  }

  function summarize(sessions) {
    var cat = {}, app = {}, dev = {};
    var total = 0, screen = 0, focus = 0, manual = 0, auto = 0;
    var focusWeighted = 0;
    sessions.forEach(function (s) {
      if (s.source === 'self') return;
      var m = Math.max(0, s.end - s.start);
      total += m;
      if (s.screen !== false) screen += m;
      if (s.category === 'work' || s.category === 'study') focus += m;
      focusWeighted += m * (s.focus || 0);
      if (s.source === 'manual') manual += m; else auto += m;
      var c = cat[s.category] || (cat[s.category] = { minutes: 0, count: 0 });
      c.minutes += m; c.count += 1;
      if (s.appId !== 'health') {
        var a = app[s.appId] || (app[s.appId] = { minutes: 0, count: 0 });
        a.minutes += m; a.count += 1;
      }
      var d = dev[s.device] || (dev[s.device] = { minutes: 0, count: 0 });
      d.minutes += m; d.count += 1;
    });
    var categoryTotals = CATEGORIES.map(function (c) {
      var x = cat[c.id];
      return { id: c.id, name: c.name, color: c.color, soft: c.soft, minutes: x ? x.minutes : 0, count: x ? x.count : 0, percent: percent(x ? x.minutes : 0, total) };
    }).filter(function (c) { return c.minutes > 0; }).sort(function (a, b) { return b.minutes - a.minutes; });
    var appTotals = Object.keys(app).map(function (id) {
      var a = APP[id] || { name: id, short: id, cat: 'work', color: '#8D93A6', mark: '?' };
      return {
        id: id, name: a.name, short: a.short, mark: a.mark, color: a.color, category: a.cat,
        minutes: app[id].minutes, count: app[id].count,
        percent: percent(app[id].minutes, total)
      };
    }).sort(function (a, b) { return b.minutes - a.minutes; });
    var deviceTotals = DEVICES.map(function (d) {
      var x = dev[d.id];
      return Object.assign({}, d, {
        minutes: x ? x.minutes : 0,
        count: x ? x.count : 0,
        percent: percent(x ? x.minutes : 0, total)
      });
    }).filter(function (d) { return d.minutes > 0; }).sort(function (a, b) { return b.minutes - a.minutes; });

    return {
      total: total, screen: screen, focus: focus, focusWeighted: Math.round(focusWeighted),
      manual: manual, auto: auto, sessionCount: sessions.length,
      appCount: Object.keys(app).length, deviceCount: Object.keys(dev).length,
      categoryTotals: categoryTotals, appTotals: appTotals, deviceTotals: deviceTotals
    };
  }

  function dayLabel(date) {
    return (date.getMonth() + 1) + '月' + date.getDate() + '日 · ' + weekdayShort(date);
  }

  function getDayStats(keyOrDate) {
    var date = typeof keyOrDate === 'string' ? parseKey(keyOrDate) : startOfDay(keyOrDate);
    var key = keyOf(date);
    var sessions = getSessions(key);
    var summary = summarize(sessions);
    var isFuture = key > todayKey;
    return Object.assign({
      key: key,
      date: date,
      dateLabel: dayLabel(date),
      shortLabel: (date.getMonth() + 1) + '/' + date.getDate(),
      weekday: weekdayShort(date),
      weekdayNarrow: weekdayNarrow(date),
      dayNumber: date.getDate(),
      isToday: key === todayKey,
      isFuture: isFuture,
      hasData: sessions.length > 0,
      sessions: sessions,
      gaps: getGaps(key),
      firstStart: sessions.length ? sessions[0].start : null,
      lastEnd: sessions.length ? sessions[sessions.length - 1].end : null
    }, summary);
  }

  function getRange(period, anchor) {
    var date = startOfDay(anchor || new Date());
    if (period === 'day') {
      return makeRange(period, date, date, date);
    }
    if (period === 'week') {
      var start = startOfWeek(date);
      return makeRange(period, start, addDays(start, 6), date);
    }
    if (period === 'month') {
      var ms = new Date(date.getFullYear(), date.getMonth(), 1);
      var me = new Date(date.getFullYear(), date.getMonth() + 1, 0);
      return makeRange(period, ms, me, date);
    }
    var ys = new Date(date.getFullYear(), 0, 1);
    var ye = new Date(date.getFullYear(), 11, 31);
    return makeRange(period, ys, ye, date);
  }

  function makeRange(period, start, end, anchor) {
    var days = [];
    for (var d = startOfDay(start); d <= end; d = addDays(d, 1)) days.push(d);
    var isCurrent = today >= start && today <= end;
    var canNext = end < today;
    var prevAnchor, nextAnchor, label;
    if (period === 'day') {
      prevAnchor = addDays(anchor, -1);
      nextAnchor = addDays(anchor, 1);
      label = isCurrent ? '今天' : (dayLabel(anchor));
    } else if (period === 'week') {
      prevAnchor = addDays(anchor, -7);
      nextAnchor = addDays(anchor, 7);
      var crossYear = start.getFullYear() !== end.getFullYear();
      var startTxt = (crossYear ? start.getFullYear() + '年' : '') + (start.getMonth() + 1) + '月' + start.getDate() + '日';
      var endTxt = (end.getMonth() + 1) + '月' + end.getDate() + '日';
      label = startTxt + ' – ' + endTxt;
    } else if (period === 'month') {
      prevAnchor = new Date(anchor.getFullYear(), anchor.getMonth() - 1, 1);
      nextAnchor = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1);
      label = anchor.getFullYear() + '年' + (anchor.getMonth() + 1) + '月';
    } else {
      prevAnchor = new Date(anchor.getFullYear() - 1, 0, 1);
      nextAnchor = new Date(anchor.getFullYear() + 1, 0, 1);
      label = anchor.getFullYear() + '年';
    }
    return {
      period: period, anchor: anchor, start: start, end: end, days: days,
      startKey: keyOf(start), endKey: keyOf(end),
      label: label,
      isCurrent: isCurrent,
      canNext: canNext,
      prevAnchor: prevAnchor,
      nextAnchor: nextAnchor,
      dayCount: days.length
    };
  }

  function groupDaysForRange(period, range) {
    if (period === 'year') {
      var months = [];
      for (var m = 0; m < 12; m++) {
        months.push({ key: range.start.getFullYear() + '-' + pad(m + 1), label: (m + 1) + '月', days: [] });
      }
      range.days.forEach(function (d) { months[d.getMonth()].days.push(d); });
      return months;
    }
    if (period === 'month') {
      var weeks = [];
      var current = null;
      range.days.forEach(function (d) {
        var ws = startOfWeek(d);
        if (!current || current.start.getTime() !== ws.getTime()) {
          current = { key: keyOf(ws), start: ws, label: '第 ' + (weeks.length + 1) + ' 周', days: [] };
          weeks.push(current);
        }
        current.days.push(d);
      });
      return weeks;
    }
    return [];
  }

  function getRangeStats(period, anchor) {
    var range = getRange(period, anchor);
    var daily = range.days.map(getDayStats);
    var allSessions = [];
    daily.forEach(function (d) { allSessions = allSessions.concat(d.sessions); });
    var totals = summarize(allSessions);
    var activeDays = daily.filter(function (d) { return d.hasData; });
    var bestDay = null;
    daily.forEach(function (d) {
      if (!bestDay || d.focus > bestDay.focus) bestDay = d;
    });
    return {
      range: range,
      daily: daily,
      totals: totals,
      activeDays: activeDays.length,
      avgTotal: activeDays.length ? Math.round(totals.total / activeDays.length) : 0,
      avgScreen: activeDays.length ? Math.round(totals.screen / activeDays.length) : 0,
      avgFocus: activeDays.length ? Math.round(totals.focus / activeDays.length) : 0,
      bestDay: bestDay,
      groups: groupDaysForRange(period, range)
    };
  }

  function getHourlyGrid(days) {
    return days.map(function (d) {
      var stats = typeof d.key === 'string' ? getDayStats(d.key) : d;
      var hours = new Array(24).fill(0);
      stats.sessions.forEach(function (s) {
        var start = Math.max(0, s.start), end = Math.min(DAY_MINUTES, s.end);
        if (end <= start) return;
        for (var h = Math.floor(start / 60); h <= Math.floor((end - 1) / 60); h++) {
          var from = Math.max(start, h * 60);
          var to = Math.min(end, h * 60 + 60);
          if (to > from) hours[h] += (to - from);
        }
      });
      return { key: stats.key, date: stats.date, weekday: stats.weekday, label: stats.shortLabel, total: stats.total, focus: stats.focus, hours: hours };
    });
  }

  /* ------------------------------------------------------------------ *
   * 写入：补记 / 修改 / 隐藏
   * ------------------------------------------------------------------ */

  function emitChange(source, key) {
    if (TT.emit) TT.emit('data:changed', { source: source || 'update', dateKey: key });
  }

  function validateEntry(key, start, end, ignoreId) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return '日期无效';
    if (key > todayKey) return '不能给未来时间补记';
    if (!(end > start)) return '结束时间必须晚于开始时间';
    if (start < 0 || end > DAY_MINUTES) return '时间超出范围';
    if (key === todayKey && start > nowMin) return '不能给未来时间补记';
    var overlap = getSessions(key).some(function (s) {
      if (ignoreId && s.id === ignoreId) return false;
      return s.start < end && s.end > start;
    });
    if (overlap) return '这段时间已经有自动记录了，请调整时间范围';
    return null;
  }

  function addManualEntry(input) {
    var key = input.dateKey || input.key;
    var start = Math.round(Number(input.start));
    var end = Math.round(Number(input.end));
    var err = validateEntry(key, start, end);
    if (err) return { ok: false, error: err };
    var entry = {
      id: 'manual-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      appId: 'manual',
      device: input.device || 'macbook',
      start: start,
      end: end,
      title: (input.title || '手动补记').trim(),
      category: input.category || 'life',
      note: (input.note || '').trim(),
      source: 'manual',
      screen: true,
      createdAt: Date.now()
    };
    if (!manualEntries[key]) manualEntries[key] = [];
    manualEntries[key].push(entry);
    persistManual();
    emitChange('manual', key);
    return { ok: true, entry: entry };
  }

  function updateManualEntry(id, patch) {
    var keys = Object.keys(manualEntries);
    for (var i = 0; i < keys.length; i++) {
      var list = manualEntries[keys[i]];
      var idx = list.findIndex(function (e) { return e.id === id; });
      if (idx >= 0) {
        var next = Object.assign({}, list[idx], patch, { id: id, source: 'manual' });
        if (patch.start != null || patch.end != null) {
          var err = validateEntry(keys[i], patch.start != null ? patch.start : next.start, patch.end != null ? patch.end : next.end, id);
          if (err) return { ok: false, error: err };
          next.start = Math.round(Number(next.start));
          next.end = Math.round(Number(next.end));
        }
        list[idx] = next;
        persistManual();
        emitChange('manual', keys[i]);
        return { ok: true, entry: next };
      }
    }
    return { ok: false, error: '找不到这条记录' };
  }

  function deleteManualEntry(id) {
    var keys = Object.keys(manualEntries);
    for (var i = 0; i < keys.length; i++) {
      var list = manualEntries[keys[i]];
      var idx = list.findIndex(function (e) { return e.id === id; });
      if (idx >= 0) {
        list.splice(idx, 1);
        if (!list.length) delete manualEntries[keys[i]];
        persistManual();
        emitChange('manual', keys[i]);
        return { ok: true };
      }
    }
    return { ok: false };
  }

  function setSessionCategory(id, category) {
    if (!CAT[category]) return { ok: false, error: '分类无效' };
    overrides[id] = Object.assign({}, overrides[id], { category: category });
    persistOverrides();
    if (NATIVE_MODE && root.webkit && root.webkit.messageHandlers && root.webkit.messageHandlers.shiji) {
      root.webkit.messageHandlers.shiji.postMessage({ type: 'correctSession', id: id, category: category });
    }
    emitChange('override');
    return { ok: true };
  }

  function hideSession(id) {
    overrides[id] = Object.assign({}, overrides[id], { hidden: true });
    persistOverrides();
    emitChange('override');
    return { ok: true };
  }

  function resetDemo() {
    ['manual', 'overrides', 'settings', 'live'].forEach(lsRemove);
    manualEntries = {};
    overrides = {};
    settings = { theme: 'light', welcomeSeen: false, liveTracking: true };
    baseCache = {};
    emitChange('reset');
  }

  /* ------------------------------------------------------------------ *
   * 小工具 & 对外 API
   * ------------------------------------------------------------------ */

  function appMark(appId, size) {
    var app = APP[appId] || { mark: '✎', color: '#8D93A6', short: '手动' };
    var s = size || 28;
    return '<span class="app-mark" style="--mark-color:' + app.color + ';width:' + s + 'px;height:' + s + 'px;font-size:' + Math.round(s * 0.34) + 'px">' + escapeHTML(app.mark || '?') + '</span>';
  }

  function catStyle(catId) {
    var c = CAT[catId] || CAT.life;
    return '--cat:' + c.color + ';--cat-soft:' + c.soft + ';';
  }

  var onHandlers = {};
  function on(evt, fn) { (onHandlers[evt] = onHandlers[evt] || []).push(fn); return function () { off(evt, fn); }; }
  function off(evt, fn) { onHandlers[evt] = (onHandlers[evt] || []).filter(function (f) { return f !== fn; }); }
  function emit(evt, payload) { (onHandlers[evt] || []).slice().forEach(function (fn) { try { fn(payload); } catch (e) { console.error(e); } }); }

  var liveSessions = [];
  function addLiveSession(input) {
    var session = {
      id: 'live-' + Date.now(),
      appId: input.appId,
      device: input.device || 'macbook',
      start: input.start,
      end: input.end,
      title: input.title || (APP[input.appId] ? APP[input.appId].titles[0] : '实时记录'),
      category: input.category || (APP[input.appId] ? APP[input.appId].cat : 'work'),
      source: 'auto',
      screen: true,
      focus: 0.8,
      live: true
    };
    liveSessions.push(session);
    emit('live:session', session);
    return session;
  }
  function clearLiveSessions() { liveSessions = []; }
  // 实时会话只在内存中叠加，避免刷新后重复。
  var _getSessions = getSessions;
  getSessions = function (keyOrDate) {
    var key = typeof keyOrDate === 'string' ? keyOrDate : keyOf(keyOrDate);
    var list = _getSessions(key);
    if (key === todayKey && liveSessions.length) {
      list = list.concat(liveSessions);
      list.sort(function (a, b) { return a.start - b.start || a.end - b.end; });
    }
    return list;
  };

  TT.nativeMode = NATIVE_MODE;
  TT.nativeSnapshot = NATIVE_SNAPSHOT;
  TT.nativeStatus = (NATIVE_SNAPSHOT && NATIVE_SNAPSHOT.status) || null;
  TT.CATEGORIES = CATEGORIES;
  TT.CAT = CAT;
  TT.APPS = APPS;
  TT.APP = APP;
  TT.DEVICES = DEVICES;
  TT.DEVICE = DEVICE;
  TT.today = today;
  TT.todayKey = todayKey;
  TT.nowMin = nowMin;
  TT.DAY_MINUTES = DAY_MINUTES;
  TT.DAY_START = DAY_START;
  TT.GAP_MIN = GAP_MIN;
  TT.settings = settings;
  TT.saveSettings = function (patch) {
    Object.assign(settings, patch || {});
    lsSet('settings', settings);
    if (patch && patch.theme) {
      try { root.document.documentElement.setAttribute('data-theme', patch.theme); } catch (e) { /* noop */ }
    }
    emit('settings:changed', settings);
    return settings;
  };
  TT.resetDemo = resetDemo;

  TT.date = {
    keyOf: keyOf, parseKey: parseKey, startOfDay: startOfDay, addDays: addDays,
    startOfWeek: startOfWeek, daysBetween: daysBetween, sameDay: sameDay,
    monthName: monthName, weekdayShort: weekdayShort, weekdayNarrow: weekdayNarrow
  };
  TT.u = {
    pad: pad, fmtDur: fmtDur, fmtDurCompact: fmtDurCompact, fmtTime: fmtTime,
    percent: percent, clamp: clamp, sum: sum, escape: escapeHTML,
    appMark: appMark, catStyle: catStyle
  };
  TT.getSessions = getSessions;
  TT.audioForDay = audioForDay;
  TT.pomodoro = (NATIVE_MODE && NATIVE_SNAPSHOT && NATIVE_SNAPSHOT.pomodoro) ? NATIVE_SNAPSHOT.pomodoro : null;
  TT.getGaps = getGaps;
  TT.getDayStats = getDayStats;
  TT.getRange = getRange;
  TT.getRangeStats = getRangeStats;
  TT.getHourlyGrid = getHourlyGrid;
  TT.summarize = summarize;
  TT.addManualEntry = addManualEntry;
  TT.updateManualEntry = updateManualEntry;
  TT.deleteManualEntry = deleteManualEntry;
  TT.setSessionCategory = setSessionCategory;
  TT.hideSession = hideSession;
  TT.addLiveSession = addLiveSession;
  TT.clearLiveSessions = clearLiveSessions;
  TT.getLiveSessions = function () { return liveSessions.slice(); };
  TT.isTodayKey = function (key) { return key === todayKey; };
  TT.on = on;
  TT.off = off;
  TT.emit = emit;

  TT.version = NATIVE_MODE ? '1.0.0-native' : '0.1.0';
  TT.brand = { name: '时迹', en: 'TIME TRACE', tagline: '自动记录，每一段时间的去向' };
})(typeof window !== 'undefined' ? window : globalThis);
