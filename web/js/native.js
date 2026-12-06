/*!
 * 时迹 · macOS 本机试用版 Web 适配层
 * native.js — 消费 Swift 注入的真实快照，隐藏 Demo 元素，提供本机采集状态卡。
 */
(function (root) {
  'use strict';

  var TT = root.TT;
  if (!TT) return;

  var boot = root.__SHIJI_BOOTSTRAP__ || null;
  var nativeMode = !!root.__SHIJI_NATIVE__;
  var bridge = root.webkit && root.webkit.messageHandlers && root.webkit.messageHandlers.shiji;
  var status = (boot && boot.status) || {
    tracking: false, paused: true, currentApp: null, currentAppId: null,
    todayMinutes: 0, todaySessions: 0, idleThreshold: 180, idleSeconds: 0, loginAtLogin: false
  };

  function esc(s) { return TT.u.escape(s == null ? '' : s); }
  function fmtDur(min) { return TT.u.fmtDur(min || 0); }
  function post(type, payload) {
    if (bridge) {
      bridge.postMessage(Object.assign({ type: type }, payload || {}));
      return true;
    }
    return false;
  }
  function icon(name, size) { return TT.icons.icon(name, size); }

  /* ------------------------------------------------------------------ *
   * 无原生环境 / 无数据
   * ------------------------------------------------------------------ */
  function fatal(message, detail) {
    var el = document.getElementById('native-fatal');
    if (!el) {
      el = document.createElement('div');
      el.id = 'native-fatal';
      el.className = 'native-fatal';
      document.body.appendChild(el);
    }
    el.innerHTML =
      '<div class="native-fatal-card">' +
        '<div class="native-fatal-mark">' + icon('shield', 24) + '</div>' +
        '<h1>需要从「时迹」App 打开</h1>' +
        '<p>' + esc(message) + '</p>' +
        (detail ? '<p class="native-fatal-detail">' + esc(detail) + '</p>' : '') +
        '<p class="native-fatal-note">这是 macOS 本机试用版的本地页面，不是公开网页。请双击打包好的「时迹.app」。</p>' +
      '</div>';
    document.body.classList.add('native-fatal-open');
  }

  if (!nativeMode) {
    fatal('当前页面没有拿到本机采集权限。', 'window.__SHIJI_NATIVE__ 未注入。');
    return;
  }
  if (!boot) {
    fatal('没有读到本机使用数据。', 'window.__SHIJI_BOOTSTRAP__ 为空，可能是 App 启动时还没有生成快照。');
    return;
  }

  /* ------------------------------------------------------------------ *
   * 状态 / 文案
   * ------------------------------------------------------------------ */
  function device() {
    return (boot && boot.device) || { name: '本机 Mac', short: '本机', kind: 'laptop', color: '#3B72F6' };
  }

  function setTracking(on) {
    status.tracking = !!on;
    status.paused = !on;
    try { TT.saveSettings({ liveTracking: !!on }); } catch (e) { /* noop */ }
    updateShell();
    updateCard();
    updateBanner();
  }

  function togglePause() {
    var next = !status.tracking;
    if (!post('setPaused', { paused: !next })) {
      TT.ui.toast('请从时迹 App 内操作', { icon: 'info' });
      return;
    }
    setTracking(next);
    TT.ui.toast(next ? '已继续记录前台应用' : '已暂停记录', { icon: next ? 'play' : 'pause' });
  }

  function refresh() {
    if (!post('refresh')) {
      TT.ui.toast('请从时迹 App 内刷新', { icon: 'info' });
      return;
    }
    TT.ui.toast('正在读取最新记录…', { icon: 'refresh' });
  }

  function openDataFolder() {
    if (!post('openDataFolder')) TT.ui.toast('请从时迹 App 内打开数据目录', { icon: 'info' });
  }

  function updateShell() {
    var on = !!status.tracking;
    var dot = document.getElementById('sync-status-dot');
    if (dot) dot.style.color = on ? 'var(--green)' : 'var(--ink-4)';
    var label = document.getElementById('sync-status-label');
    if (label) label.textContent = on ? '本机采集' : '本机采集已暂停';
    var count = document.getElementById('sync-count');
    if (count) count.textContent = '1 台设备';
    var sub = document.getElementById('sync-sub');
    if (sub) sub.textContent = on ? '数据只保存在这台 Mac' : '暂停期间不会产生新记录';
    var devices = document.getElementById('sync-devices');
    if (devices) devices.innerHTML =
      '<span class="sync-device" style="--device-color:' + esc(device().color || '#3B72F6') + '" title="' +
      esc(device().name) + '">' + icon(device().kind === 'desktop' ? 'desktop' : 'laptop', 15) + '</span>' +
      '<span class="sync-more">本机</span>';
    var pill = document.querySelector('.live-pill');
    if (pill) {
      pill.classList.toggle('is-paused', !on);
      var txt = pill.querySelector('.live-pill-text');
      if (txt) txt.textContent = on ? '本机记录中' : '已暂停';
      pill.setAttribute('title', on ? '本机自动记录中' : '本机自动记录已暂停');
    }
    var navDot = document.querySelector('.side-nav [data-nav="today"] .nav-dot');
    if (navDot) navDot.classList.toggle('is-paused', !on);
  }

  /* ------------------------------------------------------------------ *
   * 文本适配
   * ------------------------------------------------------------------ */
  function fixTextNode(node) {
    if (!node || node.nodeType !== 3) return;
    var t = node.nodeValue;
    if (!t || !t.trim()) return;
    var next = t
      .replace(/全部记录（含睡眠）/g, '全部记录')
      .replace(/全部记录\s*\(含睡眠\)/g, '全部记录')
      .replace(/按屏幕时间（不含睡眠）/g, '按前台应用')
      .replace(/屏幕时间内/g, '前台应用内')
      .replace(/屏幕时间/g, '前台时间')
      .replace(/不含睡眠/g, '前台应用')
      .replace(/含睡眠/g, '全部使用')
      .replace(/跨端设备/g, '本机设备')
      .replace(/4\s*\/\s*4\s*台/g, '1 / 1 台')
      .replace(/4\s*台设备/g, '1 台设备')
      .replace(/4\s*台/g, '1 台')
      .replace(/自动追踪中/g, '本机记录中')
      .replace(/自动追踪已暂停/g, '本机采集已暂停')
      .replace(/自动记录中/g, '本机记录中')
      .replace(/所有设备已同步/g, '数据只保存在本机')
      .replace(/屏幕/g, '前台');
    if (/^\s*屏幕\s*$/.test(next)) next = next.replace('屏幕', '前台');
    if (next !== t) node.nodeValue = next;
  }

  function fixTexts(scope) {
    var rootEl = scope || document.body;
    var walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, null);
    var node;
    while ((node = walker.nextNode())) {
      if (node.parentElement && node.parentElement.closest('.native-live-card, .native-banner, .native-fatal')) continue;
      fixTextNode(node);
    }
  }

  /* ------------------------------------------------------------------ *
   * 隐藏 Demo 元素
   * ------------------------------------------------------------------ */
  function hideDemo() {
    document.querySelectorAll('.demo-badge:not(.native-badge)').forEach(function (el) { el.style.display = 'none'; });
    document.querySelectorAll('[data-nav="devices"]').forEach(function (el) { el.style.display = 'none'; });
    document.querySelectorAll('#side-about, #side-reset, #foot-about, #foot-reset').forEach(function (el) { el.style.display = 'none'; });
    document.querySelectorAll('.live-card, .ov-card, .ins-card, .today-rail').forEach(function (el) { el.style.display = 'none'; });
    document.querySelectorAll('.dv-add-card, .dv-cloud, .dv-pair').forEach(function (el) { el.style.display = 'none'; });
    document.querySelectorAll('a[href="#devices"]').forEach(function (el) { el.style.display = 'none'; });
    if (location.hash === '#devices') location.hash = '#today';
  }

  /* ------------------------------------------------------------------ *
   * 本机状态卡 / 横幅
   * ------------------------------------------------------------------ */
  function currentAppName() {
    return status.currentApp || '暂无前台应用';
  }

  function updateCard() {
    var card = document.querySelector('.native-live-card');
    if (!card) return;
    var st = TT.getDayStats(TT.todayKey);
    var tracked = st.screen || 0;
    var sessions = st.sessions.filter(function (s) { return s.category !== 'sleep'; }).length;
    var on = !!status.tracking;
    var appName = currentAppName();
    card.innerHTML =
      '<div class="nlc-head">' +
        '<span class="nlc-kicker">' + icon('bolt', 13) + '本机采集</span>' +
        '<span class="nlc-state' + (on ? ' is-on' : '') + '"><i></i>' + (on ? '运行中' : '已暂停') + '</span>' +
      '</div>' +
      '<div class="nlc-current">' +
        '<span class="nlc-app-mark">' + icon('laptop', 18) + '</span>' +
        '<div class="nlc-current-text"><b>' + esc(appName) + '</b><span>' +
          esc(status.currentWindowTitle || (on ? '正在记录前台应用' : '恢复后继续记录')) + '</span></div>' +
      '</div>' +
      '<div class="nlc-stats">' +
        '<div><b class="num">' + esc(TT.u.fmtDur(tracked)) + '</b><span>今日前台</span></div>' +
        '<div><b class="num">' + sessions + '</b><span>段记录</span></div>' +
        '<div><b class="num">' + Math.round((status.idleThreshold || 120) / 60) + ' 分钟</b><span>空闲判定</span></div>' +
      '</div>' +
      '<div class="nlc-actions">' +
        '<button type="button" class="btn btn-sm ' + (on ? 'btn-soft' : 'btn-primary') + '" data-native-action="toggle-pause">' +
          icon(on ? 'pause' : 'play', 14) + (on ? '暂停记录' : '继续记录') + '</button>' +
        '<button type="button" class="btn btn-sm" data-native-action="refresh">' + icon('refresh', 14) + '刷新数据</button>' +
      '</div>' +
      '<p class="nlc-note">' + icon('shield', 12) + '只记录前台应用与窗口标题（需辅助功能授权）；不读取内容、不截屏、不上传。</p>' +
      (status.accessibility === false
        ? '<button type="button" class="nlc-permission" data-native-action="open-accessibility">' + icon('lock', 12) + '开启媒体识别权限（辅助功能）</button>'
        : (status.currentIsMedia ? '<div class="nlc-media-hint">' + icon('play', 12) + '已识别为媒体播放</div>' : ''));
  }

  function ensureCard() {
    var rail = document.querySelector('.today-rail');
    if (!rail) return;
    var card = rail.querySelector('.native-live-card');
    if (!card) {
      card = document.createElement('section');
      card.className = 'card native-live-card';
      rail.insertBefore(card, rail.firstChild);
    }
    updateCard();
  }

  /* ------------------------------------------------------------------ *
   * 番茄时段（单端主动意图层）
   * ------------------------------------------------------------------ */
  var pomodoroState = (boot && boot.pomodoro) || null;
  var pomodoroTicker = null;

  function pState() {
    return pomodoroState && pomodoroState.active && pomodoroState.active !== null ? pomodoroState.active : null;
  }

  function parseISO(value) {
    if (!value || typeof value !== 'string') return null;
    var t = Date.parse(value);
    return isNaN(t) ? null : t;
  }

  function mmss(totalSeconds) {
    var s = Math.max(0, Math.round(totalSeconds));
    return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }

  function phaseLabel(phase) {
    if (phase === 'focus') return '专注中';
    if (phase === 'breakTime') return '休息中';
    if (phase === 'review') return '专注结束 · 待核对';
    return '已结束';
  }

  function currentRemaining() {
    var active = pState();
    if (!active) return 0;
    var end = active.phase === 'focus' ? parseISO(active.focusEndsAt)
      : active.phase === 'breakTime' ? parseISO(active.breakEndsAt) : null;
    if (!end) return Number(active.remaining) || 0;
    return Math.max(0, (end - Date.now()) / 1000);
  }

  function renderPomodoro() {
    var rootEl = document.getElementById('native-pomodoro-root');
    if (!rootEl) return;
    var active = pState();
    if (!active || active.phase === 'finished') {
      rootEl.innerHTML = '';
      return;
    }
    var remaining = currentRemaining();
    var label = phaseLabel(active.phase);
    var progress = active.phase === 'review' ? 100 : Math.min(100, Math.max(0, (active.progress || 0) * 100));
    var review = active.phase === 'review';
    rootEl.innerHTML = '<div class="npb' + (review ? ' is-review' : '') + '">' +
      '<span class="npb-ico">' + icon(review ? 'check' : 'focus', 16) + '</span>' +
      '<div class="npb-main">' +
        '<div class="npb-top"><b>' + esc(active.title) + '</b><span class="npb-cat">' + esc(phaseLabel(active.phase)) + '</span></div>' +
        '<div class="npb-track"><i style="width:' + progress.toFixed(1) + '%"></i></div>' +
      '</div>' +
      '<span class="npb-time num">' + (review ? '核对' : mmss(remaining)) + '</span>' +
      (review
        ? '<button type="button" class="btn btn-sm btn-soft" data-pomodoro-action="review">' + icon('check', 12) + '开始核对</button>'
        : '<button type="button" class="btn btn-sm btn-ghost" data-pomodoro-action="stop">结束</button>') +
    '</div>';
  }

  function markPomodoroWindow() {
    var card = document.querySelector('.timeline-card');
    if (!card) return;
    card.querySelectorAll('.tl-pomo-badge').forEach(function (el) { el.remove(); });
    card.querySelectorAll('.tl-row.is-pomo').forEach(function (el) { el.classList.remove('is-pomo'); });
    var active = pState();
    if (!active || active.phase === 'finished') return;
    var start = parseISO(active.startedAt);
    var end = parseISO(active.phase === 'focus' ? active.focusEndsAt : active.breakEndsAt);
    if (!start || !end) return;
    var startMin = new Date(start).getHours() * 60 + new Date(start).getMinutes();
    var endMin = new Date(end).getHours() * 60 + new Date(end).getMinutes();
    var label = active.phase === 'review' ? '待核对' : (active.phase === 'breakTime' ? '休息中' : '专注中');
    var badge = document.createElement('span');
    badge.className = 'tl-pomo-badge';
    badge.innerHTML = icon('focus', 11) + ' 番茄 · ' + esc(active.title) + ' · ' + label;
    var head = card.querySelector('.tl-head-main');
    if (head) head.appendChild(badge);
    card.querySelectorAll('.tl-row[data-start][data-end]').forEach(function (row) {
      var s = parseInt(row.getAttribute('data-start'), 10);
      var e = parseInt(row.getAttribute('data-end'), 10);
      if (s < endMin && e > startMin) row.classList.add('is-pomo');
    });
  }

  function tickPomodoro() {
    var active = pState();
    if (!active || active.phase === 'review') return;
    var timeEl = document.querySelector('#native-pomodoro-root .npb-time');
    if (timeEl) timeEl.textContent = mmss(currentRemaining());
  }

  function startPomodoroTicker() {
    if (pomodoroTicker) return;
    pomodoroTicker = setInterval(tickPomodoro, 1000);
  }

  function openPomodoroStart(preset) {
    preset = preset || {};
    var selectedCategory = preset.category || 'study';
    var selectedFocus = preset.focusMinutes || 25;
    var selectedBreak = preset.breakMinutes != null ? preset.breakMinutes : 5;
    var html = '<div class="np-modal">' +
      '<label class="np-field"><span>这一段想做什么</span><input class="me-input" id="np-title" maxlength="40" placeholder="例如：写论文 / 复习 Anki" value="' + esc(preset.title || '') + '"></label>' +
      '<div class="np-field"><span>意图类别</span><div class="cat-chips" id="np-cats">' +
        ['study','work','leisure','communicate','life'].map(function (id) {
          var c = TT.CATEGORIES.filter(function (x) { return x.id === id; })[0] || { name: id, color: '#888' };
          return '<button type="button" class="cat-chip' + (id === selectedCategory ? ' active' : '') + '" data-np-cat="' + id + '" style="--cat:' + c.color + ';--cat-soft:' + (c.soft || '#eee') + '">' + esc(c.name) + '</button>';
        }).join('') + '</div></div>' +
      '<div class="np-field"><span>时长</span><div class="np-presets" id="np-presets">' +
        '<button type="button" class="np-preset active" data-focus="25" data-break="5"><b>25</b><span>专注 + 5 休息</span></button>' +
        '<button type="button" class="np-preset" data-focus="50" data-break="10"><b>50</b><span>专注 + 10 休息</span></button>' +
        '<button type="button" class="np-preset" data-focus="custom" data-break="custom"><b>自定义</b><span>自己填分钟</span></button>' +
      '</div></div>' +
      '<div class="np-custom" id="np-custom" hidden><label class="np-field"><span>专注分钟</span><input class="me-input" id="np-focus" type="number" min="1" max="180" value="25"></label>' +
        '<label class="np-field"><span>休息分钟</span><input class="me-input" id="np-break" type="number" min="0" max="120" value="5"></label></div>' +
      '<p class="np-hint">' + icon('info', 12) + '意图会作为分类先验；番茄期间仍会自动记录 App 和时间线。</p>' +
    '</div>';

    TT.ui.modal({
      size: 'wide',
      kicker: '<span style="color:var(--accent)">' + icon('focus', 13) + ' 主动意图</span>',
      title: '开始一段专注',
      subtitle: '先声明接下来要做什么，结束时再一起核对。',
      content: html,
      actions: [
        { label: '取消', variant: 'ghost' },
        { label: '开始专注', variant: 'primary', icon: 'play', onClick: function () {
          var titleEl = document.getElementById('np-title');
          var title = titleEl ? titleEl.value.trim() : '';
          var focus = selectedFocus;
          var rest = selectedBreak;
          var focusEl = document.getElementById('np-focus');
          var breakEl = document.getElementById('np-break');
          if (selectedFocus === 'custom' || selectedBreak === 'custom') {
            focus = parseInt(focusEl && focusEl.value, 10);
            rest = parseInt(breakEl && breakEl.value, 10);
          }
          if (!isFinite(focus) || focus < 1 || focus > 180) focus = 25;
          if (!isFinite(rest) || rest < 0 || rest > 120) rest = 5;
          if (!post('pomodoroStart', { title: title || '专注', category: selectedCategory, focusMinutes: focus, breakMinutes: rest })) {
            TT.ui.toast('请从时迹 App 内开始专注', { icon: 'info' });
            return false;
          }
          TT.ui.closeModal();
          TT.ui.toast('专注已开始，结束时会提醒你核对', { icon: 'check' });
          return true;
        }}
      ],
      onMount: function () {
        var cats = document.getElementById('np-cats');
        if (cats) cats.addEventListener('click', function (e) {
          var btn = e.target.closest('[data-np-cat]');
          if (!btn) return;
          selectedCategory = btn.getAttribute('data-np-cat');
          cats.querySelectorAll('.cat-chip').forEach(function (b) { b.classList.toggle('active', b === btn); });
        });
        var presets = document.getElementById('np-presets');
        var custom = document.getElementById('np-custom');
        if (presets) presets.addEventListener('click', function (e) {
          var btn = e.target.closest('[data-focus]');
          if (!btn) return;
          presets.querySelectorAll('.np-preset').forEach(function (b) { b.classList.toggle('active', b === btn); });
          var f = btn.getAttribute('data-focus');
          var b = btn.getAttribute('data-break');
          selectedFocus = f === 'custom' ? 'custom' : parseInt(f, 10);
          selectedBreak = b === 'custom' ? 'custom' : parseInt(b, 10);
          if (custom) custom.hidden = f !== 'custom';
        });
      }
    });
  }

  function openPomodoroReview() {
    var active = pState();
    if (!active) return;
    var start = parseISO(active.startedAt);
    var end = parseISO(active.focusEndsAt);
    var list = [];
    if (start && end) {
      var startMin = new Date(start).getHours() * 60 + new Date(start).getMinutes();
      var endMin = new Date(end).getHours() * 60 + new Date(end).getMinutes();
      list = TT.getSessions(TT.todayKey).filter(function (s) {
        return s.end > startMin && s.start < endMin && s.source !== 'self';
      }).sort(function (a, b) { return b.end - b.start - (a.end - a.start); });
    }
    var rows = list.length ? list.map(function (s) {
      var c = TT.CATEGORIES.filter(function (x) { return x.id === s.category; })[0] || { name: s.category, color: '#888' };
      return '<div class="np-review-row"><span class="dot" style="--dot-color:' + c.color + '"></span>' +
        '<span class="np-review-app">' + esc(TT.APP[s.appId] ? TT.APP[s.appId].name : s.appId) + '</span>' +
        '<span class="np-review-title">' + esc(s.title || '') + '</span>' +
        '<span class="np-review-cat">' + esc(c.name) + '</span>' +
        '<span class="np-review-dur num">' + fmtDur(s.end - s.start) + '</span></div>';
    }).join('') : '<p class="np-hint">这段窗口里没有记录到前台 App。你可以现在补记。</p>';

    TT.ui.modal({
      size: 'wide',
      kicker: '<span style="color:var(--accent)">' + icon('check', 13) + ' 结束核对</span>',
      title: '这段专注符合你的意图吗？',
      subtitle: esc(active.title) + ' · ' + esc(phaseLabel(active.phase)) + ' · ' + esc(active.focusMinutes + ' 分钟'),
      content: '<div class="np-review">' +
        '<div class="np-review-list">' + rows + '</div>' +
        '<label class="np-field"><span>备注（可选）</span><textarea class="me-input" id="np-review-note" rows="2" placeholder="这段实际在做什么？"></textarea></label>' +
        '<div class="np-review-actions">' +
          '<button type="button" class="btn btn-sm" id="np-review-deviate">有偏离，记下来</button>' +
          '<button type="button" class="btn btn-sm btn-primary" id="np-review-accept">符合，继续休息</button>' +
        '</div>' +
      '</div>',
      actions: [],
      onMount: function () {
        var noteEl = document.getElementById('np-review-note');
        function submit(accepted) {
          var note = noteEl ? noteEl.value.trim() : '';
          if (!post('pomodoroReview', { accepted: accepted, note: note })) {
            TT.ui.toast('请从时迹 App 内核对', { icon: 'info' });
            return;
          }
          TT.ui.closeModal();
          TT.ui.toast(accepted ? '已记录：符合意图' : '已记录偏离，下一次会更懂你', { icon: 'check' });
        }
        var a = document.getElementById('np-review-accept');
        var d = document.getElementById('np-review-deviate');
        if (a) a.addEventListener('click', function () { submit(true); });
        if (d) d.addEventListener('click', function () { submit(false); });
      }
    });
  }

  function openDailyPrompt() {
    TT.ui.modal({
      size: 'wide',
      kicker: '<span style="color:var(--accent)">' + icon('calendar', 13) + ' 每日询问</span>',
      title: '今天要开始一段专注吗？',
      subtitle: '不强制，今天不开始也完全没问题。',
      content: '<div class="np-daily">' +
        '<button type="button" class="np-daily-option" id="np-daily-start"><span class="np-daily-ico" style="--f:#F26B3A">' + icon('focus', 18) + '</span><span><b>开始一个 25 分钟番茄</b><small>先声明意图，结束时核对</small></span>' + icon('chevronRight', 15) + '</button>' +
        '<button type="button" class="np-daily-option" id="np-daily-custom"><span class="np-daily-ico" style="--f:#7C5CFC">' + icon('clock', 18) + '</span><span><b>自己定一段</b><small>50 分钟或自定义时长</small></span>' + icon('chevronRight', 15) + '</button>' +
        '<button type="button" class="np-daily-option" id="np-daily-skip"><span class="np-daily-ico" style="--f:#8D93A6">' + icon('moon', 18) + '</span><span><b>今天不用</b><small>忽略这次邀请</small></span></button>' +
      '</div>',
      actions: [],
      onMount: function () {
        var s = document.getElementById('np-daily-start');
        var c = document.getElementById('np-daily-custom');
        var k = document.getElementById('np-daily-skip');
        if (s) s.addEventListener('click', function () { TT.ui.closeModal(); openPomodoroStart({ focusMinutes: 25, breakMinutes: 5 }); });
        if (c) c.addEventListener('click', function () { TT.ui.closeModal(); openPomodoroStart({ focusMinutes: 50, breakMinutes: 10 }); });
        if (k) k.addEventListener('click', function () { TT.ui.closeModal(); });
      }
    });
  }

  function openPomodoroSchedule() {
    var schedule = (pomodoroState && pomodoroState.schedule) || { enabled: false, weekdays: [1,2,3,4,5], hour: 9, minute: 30 };
    var days = [['一',1],['二',2],['三',3],['四',4],['五',5],['六',6],['日',7]];
    var html = '<div class="np-schedule">' +
      '<label class="np-switch"><input type="checkbox" id="np-schedule-enabled"' + (schedule.enabled ? ' checked' : '') + '><span>启用每日主动询问</span></label>' +
      '<div class="np-field"><span>询问日</span><div class="np-weekdays" id="np-weekdays">' +
        days.map(function (d) { return '<button type="button" data-day="' + d[1] + '" class="np-weekday' + (schedule.weekdays.indexOf(d[1]) >= 0 ? ' active' : '') + '">' + d[0] + '</button>'; }).join('') +
      '</div></div>' +
      '<div class="np-field"><span>时间</span><div class="np-time"><input class="me-input" id="np-hour" type="number" min="0" max="23" value="' + schedule.hour + '"><span>:</span><input class="me-input" id="np-minute" type="number" min="0" max="59" value="' + String(schedule.minute).padStart(2, '0') + '"></div></div>' +
      '<p class="np-hint">' + icon('info', 12) + '询问是邀请，不是强制；当天已有番茄时不会再问。</p>' +
    '</div>';
    TT.ui.modal({
      size: 'wide',
      kicker: '<span style="color:var(--accent)">' + icon('calendar', 13) + ' 主动启动</span>',
      title: '设置每日询问',
      subtitle: '在选定的星期和时间，通过通知邀请你开始专注。',
      content: html,
      actions: [
        { label: '取消', variant: 'ghost' },
        { label: '保存', variant: 'primary', onClick: function () {
          var enabled = document.getElementById('np-schedule-enabled').checked;
          var weekdays = [].slice.call(document.querySelectorAll('#np-weekdays .np-weekday.active')).map(function (b) { return parseInt(b.getAttribute('data-day'), 10); });
          var hour = parseInt(document.getElementById('np-hour').value, 10);
          var minute = parseInt(document.getElementById('np-minute').value, 10);
          if (!post('pomodoroSetSchedule', { enabled: enabled, weekdays: weekdays, hour: isFinite(hour) ? hour : 9, minute: isFinite(minute) ? minute : 30 })) {
            TT.ui.toast('请从时迹 App 内设置', { icon: 'info' });
            return false;
          }
          pomodoroState = pomodoroState || {};
          pomodoroState.schedule = { enabled: enabled, weekdays: weekdays, hour: hour, minute: minute };
          TT.ui.closeModal();
          TT.ui.toast(enabled ? '每日询问已开启' : '每日询问已关闭', { icon: 'check' });
          return true;
        }}
      ],
      onMount: function () {
        var wrap = document.getElementById('np-weekdays');
        if (wrap) wrap.addEventListener('click', function (e) {
          var b = e.target.closest('[data-day]');
          if (b) b.classList.toggle('active');
        });
      }
    });
  }

  function applyPomodoroState(next) {
    if (next) pomodoroState = next;
    renderPomodoro();
    markPomodoroWindow();
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('[data-pomodoro-action]');
    if (btn) {
      e.preventDefault();
      var action = btn.getAttribute('data-pomodoro-action');
      if (action === 'stop') post('pomodoroStop');
      else if (action === 'review') openPomodoroReview();
      else if (action === 'start') openPomodoroStart();
      else if (action === 'schedule') openPomodoroSchedule();
      return;
    }
    if (e.target.closest && e.target.closest('#native-pomodoro-btn')) {
      e.preventDefault();
      openPomodoroStart();
    }
  });

  window.addEventListener('shiji:pomodoro', function (e) {
    applyPomodoroState(e.detail);
  });

  /* ------------------------------------------------------------------ *
   * AI 语义分类 + 纠正记忆
   * ------------------------------------------------------------------ */
  function aiInfo() {
    return (boot && boot.ai) || { enabled: false, baseURL: 'https://api.openai.com/v1', model: 'gpt-4o-mini', hasKey: false };
  }

  var AI_PROVIDERS = [
    { name: 'OpenAI', base: 'https://api.openai.com/v1', models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1', 'o4-mini'] },
    { name: 'DeepSeek', base: 'https://api.deepseek.com/v1', models: ['deepseek-chat', 'deepseek-reasoner'] },
    { name: '通义千问 / DashScope', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', models: ['qwen-plus', 'qwen-turbo', 'qwen-max', 'qwen3-235b-a22b'] },
    { name: 'Moonshot Kimi', base: 'https://api.moonshot.cn/v1', models: ['kimi-k2-0711-preview', 'moonshot-v1-8k', 'moonshot-v1-32k'] },
    { name: '智谱 GLM', base: 'https://open.bigmodel.cn/api/paas/v4', models: ['glm-4.5', 'glm-4-plus', 'glm-4-flash'] },
    { name: 'MiniMax', base: 'https://api.minimax.chat/v1', models: ['MiniMax-Text-01', 'abab6.5s-chat'] },
    { name: '硅基流动', base: 'https://api.siliconflow.cn/v1', models: ['Qwen/Qwen2.5-72B-Instruct', 'deepseek-ai/DeepSeek-V3'] },
    { name: 'Ollama 本地', base: 'http://127.0.0.1:11434/v1', models: ['qwen2.5:7b', 'llama3.1:8b', 'deepseek-r1:7b'] }
  ];

  function aiProviderForBase(base) {
    return AI_PROVIDERS.filter(function (p) { return p.base === base; })[0] || null;
  }

  function aiModelOptions(base, currentModel) {
    var provider = aiProviderForBase(base);
    var list = provider ? provider.models.slice() : ['gpt-4o-mini', 'deepseek-chat', 'qwen-plus', 'glm-4.5'];
    if (currentModel && list.indexOf(currentModel) < 0) list.unshift(currentModel);
    return list;
  }

  function openAIConfig() {
    var ai = aiInfo();
    var currentBase = ai.baseURL || 'https://api.openai.com/v1';
    var currentModel = ai.model || 'gpt-4o-mini';
    var matched = aiProviderForBase(currentBase);
    var baseSelectValue = matched ? currentBase : '__custom__';
    var baseOptions = AI_PROVIDERS.map(function (p) {
      return '<option value="' + esc(p.base) + '"' + (baseSelectValue === p.base ? ' selected' : '') + '>' + esc(p.name + ' · ' + p.base) + '</option>';
    }).join('');
    baseOptions += '<option value="__custom__"' + (baseSelectValue === '__custom__' ? ' selected' : '') + '>自定义 Base URL…</option>';

    var models = aiModelOptions(currentBase, currentModel);
    var modelOptions = models.map(function (m) {
      return '<option value="' + esc(m) + '"' + (m === currentModel ? ' selected' : '') + '>' + esc(m) + '</option>';
    }).join('');
    modelOptions += '<option value="__custom__">自定义模型…</option>';

    var html = '<div class="np-modal">' +
      '<label class="np-switch"><input type="checkbox" id="ai-enabled"' + (ai.enabled ? ' checked' : '') + '><span>启用云端 AI 分类</span></label>' +
      '<label class="np-field"><span>API Base URL（可下拉选择常用服务）</span><select class="me-input ai-select" id="ai-base-select">' + baseOptions + '</select>' +
        '<input class="me-input" id="ai-base-custom" placeholder="https://your-api.example.com/v1" value="' + (matched ? '' : esc(currentBase)) + '"' + (matched ? ' hidden' : '') + '></label>' +
      '<label class="np-field"><span>模型（可下拉选择，也可自定义）</span><select class="me-input ai-select" id="ai-model-select">' + modelOptions + '</select>' +
        '<input class="me-input" id="ai-model-custom" placeholder="模型 ID，例如 gpt-4o-mini"' + (models.indexOf(currentModel) >= 0 ? ' hidden' : '') + ' value="' + (models.indexOf(currentModel) >= 0 ? '' : esc(currentModel)) + '"></label>' +
      '<label class="np-field"><span>API Key</span><input class="me-input" id="ai-key" type="password" placeholder="' + (ai.hasKey ? '已保存，留空则不修改' : 'sk-…') + '"></label>' +
      '<p class="np-hint">' + icon('shield', 12) + 'Base URL 和模型都已内置常用选项；Key 只保存在本机 config 文件，本地纠正记忆优先，命中时不调用 API。</p>' +
    '</div>';

    function fillModels(base, preferred) {
      var select = document.getElementById('ai-model-select');
      if (!select) return;
      var list = aiModelOptions(base, preferred);
      select.innerHTML = list.map(function (m) {
        return '<option value="' + esc(m) + '">' + esc(m) + '</option>';
      }).join('') + '<option value="__custom__">自定义模型…</option>';
      if (preferred && list.indexOf(preferred) >= 0) select.value = preferred;
      var custom = document.getElementById('ai-model-custom');
      if (custom) { custom.hidden = true; custom.value = ''; }
    }

    TT.ui.modal({
      size: 'wide',
      kicker: '<span style="color:var(--accent)">' + icon('sparkle', 13) + ' 语义分类</span>',
      title: 'AI 分类设置',
      subtitle: '可配置任意 OpenAI 兼容接口；Base URL 与模型支持下拉选择常用项。',
      content: html,
      actions: [
        { label: '取消', variant: 'ghost' },
        { label: '保存', variant: 'primary', onClick: function () {
          var enabled = document.getElementById('ai-enabled').checked;
          var baseSelect = document.getElementById('ai-base-select');
          var baseCustom = document.getElementById('ai-base-custom');
          var modelSelect = document.getElementById('ai-model-select');
          var modelCustom = document.getElementById('ai-model-custom');
          var baseURL = (baseSelect.value === '__custom__' ? baseCustom.value : baseSelect.value).trim() || 'https://api.openai.com/v1';
          var model = (modelSelect.value === '__custom__' ? modelCustom.value : modelSelect.value).trim() || 'gpt-4o-mini';
          var key = document.getElementById('ai-key').value.trim();
          if (!post('saveAIConfig', { config: { enabled: enabled, baseURL: baseURL, model: model, apiKey: key } })) {
            TT.ui.toast('请从时迹 App 内设置', { icon: 'info' });
            return false;
          }
          if (boot) boot.ai = { enabled: enabled, baseURL: baseURL, model: model, hasKey: ai.hasKey || !!key };
          TT.ui.closeModal();
          TT.ui.toast('AI 设置已保存', { icon: 'check' });
          return true;
        }}
      ],
      onMount: function () {
        var baseSelect = document.getElementById('ai-base-select');
        var baseCustom = document.getElementById('ai-base-custom');
        var modelSelect = document.getElementById('ai-model-select');
        var modelCustom = document.getElementById('ai-model-custom');
        if (!baseSelect || !baseCustom || !modelSelect) return;

        function syncBase() {
          var custom = baseSelect.value === '__custom__';
          baseCustom.hidden = !custom;
          if (custom) baseCustom.focus();
          var preferred = modelSelect.value === '__custom__' ? '' : modelSelect.value;
          fillModels(baseSelect.value === '__custom__' ? 'https://api.openai.com/v1' : baseSelect.value, preferred);
        }

        baseSelect.addEventListener('change', syncBase);
        modelSelect.addEventListener('change', function () {
          var custom = modelSelect.value === '__custom__';
          if (modelCustom) {
            modelCustom.hidden = !custom;
            if (custom) modelCustom.focus();
          }
        });
        // 首次进入时把已有 custom 值保留住
        if (baseSelect.value !== '__custom__') baseCustom.value = '';
        if (modelSelect.value !== '__custom__') modelCustom.value = '';
      }
    });
  }

  function showCorrections(list) {
    var rows = (list || []).map(function (e) {
      var c = TT.CATEGORIES.filter(function (x) { return x.id === e.category; })[0] || { name: e.category, color: '#888' };
      return '<div class="np-review-row"><span class="dot" style="--dot-color:' + c.color + '"></span>' +
        '<span class="np-review-app">' + esc(e.appName) + '</span>' +
        '<span class="np-review-title">' + esc(e.titleKey || '整个 App') + '</span>' +
        '<span class="np-review-cat">' + esc(c.name) + '</span>' +
        '<span class="np-review-dur num">命中 ' + (e.hitCount || 0) + '</span>' +
        '<button type="button" class="np-memory-del" data-memory-id="' + esc(e.id) + '">' + icon('close', 11) + '</button></div>';
    }).join('');
    TT.ui.modal({
      size: 'wide',
      kicker: '<span style="color:var(--accent)">' + icon('sparkle', 13) + ' 纠正记忆</span>',
      title: 'AI 学到的偏好',
      subtitle: '每次手动改分类都会写入这里；命中后不再调用 AI。',
      content: '<div class="np-review"><div class="np-review-list">' + (rows || '<p class="np-hint">还没有记忆。在时间线详情里改一次分类试试。</p>') + '</div>' +
        '<p class="np-hint">' + icon('info', 12) + '共 ' + (list || []).length + ' 条 · 只保存在本机</p></div>',
      actions: [{ label: '关闭', variant: 'primary' }],
      onMount: function () {
        document.querySelectorAll('[data-memory-id]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            post('deleteCorrection', { id: btn.getAttribute('data-memory-id') });
            btn.closest('.np-review-row').remove();
          });
        });
      }
    });
  }

  window.addEventListener('shiji:corrections', function (e) {
    showCorrections(e.detail || []);
  });

  function renderPrivacy(container) {
    var access = status.accessibility !== false;
    var login = !!status.loginAtLogin;
    var st = TT.getDayStats(TT.todayKey);
    container.innerHTML = '' +
      '<div class="npage">' +
        '<div class="npage-head">' +
          '<div class="kicker">' + icon('shield', 13) + 'LOCAL FIRST</div>' +
          '<h2>数据与隐私</h2>' +
          '<p>时迹的采集、健康数据与媒体识别都在本机完成。这里管理本机采集状态、权限与数据出口。</p>' +
        '</div>' +
        '<div class="npage-grid">' +
          '<section class="card native-live-card npage-col"></section>' +
          '<section class="card npage-card npage-pomodoro">' + '<div class="npage-card-head"><span class="npage-icon" style="--f:#F26B3A">' + icon('focus', 17) + '</span><div><b>番茄时段</b><span>主动意图</span></div></div>' + '<p class="npage-desc">先声明接下来要做什么，结束时统一核对。当前状态与每日询问都在这里管理。</p>' + '<div class="npage-actions"><button type="button" class="btn btn-sm btn-soft" data-pomodoro-action="start">' + icon('plus', 13) + '开始一段专注</button><button type="button" class="btn btn-sm" data-pomodoro-action="schedule">' + icon('calendar', 13) + '每日询问</button></div>' + '<div class="npage-path">' + icon('info', 11) + '意图作为分类先验 · 结束核对' + '</div></section>' +
          '<section class="card npage-card">' + '<div class="npage-card-head"><span class="npage-icon" style="--f:#7C5CFC">' + icon('sparkle', 17) + '</span><div><b>AI 与纠正记忆</b><span>' + ((boot.ai && boot.ai.enabled) ? '已启用' : '本地记忆优先') + '</span></div></div>' + '<p class="npage-desc">规则与本地纠正记忆先用；配置 OpenAI 兼容接口后可对今天记录做语义分类。命中记忆不联网。</p>' + '<div class="npage-actions"><button type="button" class="btn btn-sm" data-native-action="ai-config">' + icon('settings', 13) + 'AI 设置</button><button type="button" class="btn btn-sm" data-native-action="ai-classify">' + icon('sparkle', 13) + '重新分类今天</button><button type="button" class="btn btn-sm" data-native-action="memory">' + icon('report', 13) + '记忆 ' + ((boot.correctionsCount || 0)) + '</button></div><div class="npage-path">' + icon('shield', 11) + 'API Key 只在本机' + '</div></section>' +
          '<section class="card npage-card">' +
            '<div class="npage-card-head"><span class="npage-icon" style="--f:#12A594">' + icon('refresh', 17) + '</span><div><b>Apple 健康</b><span>睡眠 / 运动</span></div></div>' +
            '<p class="npage-desc">从 iPhone「健康」导出的 export.xml 导入睡眠和运动。睡眠、运动只计入总记录与分类，不计算屏幕时间/专注。</p>' +
            '<div class="npage-actions">' +
              '<button type="button" class="btn btn-sm btn-soft" data-native-action="import-health">' + icon('plus', 13) + '导入健康数据</button>' +
              '<button type="button" class="btn btn-sm" data-native-action="open-data">' + icon('folder', 13) + '打开数据文件夹</button>' +
            '</div>' +
            '<div class="npage-path">' + icon('lock', 11) + 'health.json · 仅本机</div>' +
          '</section>' +
          '<section class="card npage-card">' +
            '<div class="npage-card-head"><span class="npage-icon" style="--f:#7C5CFC">' + icon('play', 17) + '</span><div><b>媒体识别</b><span>' + (access ? '已开启' : '未开启') + '</span></div></div>' +
            '<p class="npage-desc">读取前台窗口标题来识别视频与内容，多个视频合并备注，并自动区分学习/娱乐；AI 分类会用到窗口标题。需要在系统设置中授予辅助功能权限。</p>' +
            '<div class="npage-actions">' +
              '<button type="button" class="btn btn-sm ' + (access ? 'btn-ghost' : 'btn-soft') + '" data-native-action="open-accessibility">' + icon(access ? 'check' : 'lock', 13) + (access ? '权限已开启' : '开启辅助功能权限') + '</button>' +
            '</div>' +
            '<div class="npage-path">' + icon('music', 11) + '后台音频自动归属：' + ((boot.audioEnabled === false) ? '已关闭' : '已开启') + ' · <button type="button" class="np-inline-link" data-native-action="audio-toggle">' + ((boot.audioEnabled === false) ? '开启' : '关闭') + '</button></div>' +
            '<div class="npage-path">' + icon('info', 11) + '只识别前台；后台播放无法识别</div>' +
          '</section>' +
          '<section class="card npage-card">' +
            '<div class="npage-card-head"><span class="npage-icon" style="--f:#F26B3A">' + icon('bolt', 17) + '</span><div><b>开机自启</b><span>' + (login ? '已开启' : '未开启') + '</span></div></div>' +
            '<p class="npage-desc">登录 macOS 后自动在菜单栏后台启动，不主动弹出窗口。移动 App 位置后需要重新开关一次。</p>' +
            '<div class="npage-actions">' +
              '<button type="button" class="btn btn-sm ' + (login ? 'btn-soft' : '') + '" data-native-action="toggle-login">' + icon(login ? 'check' : 'plus', 13) + (login ? '关闭开机自启' : '开启开机自启') + '</button>' +
            '</div>' +
            '<div class="npage-path">' + icon('info', 11) + '~/Library/LaunchAgents</div>' +
          '</section>' +
          '<section class="card npage-card npage-wide">' +
            '<div class="npage-card-head"><span class="npage-icon" style="--f:#3B72F6">' + icon('lock', 17) + '</span><div><b>本地数据</b><span>不上传</span></div></div>' +
            '<div class="npage-facts">' +
              '<div><b>应用记录</b><span>sessions.json</span></div>' +
              '<div><b>健康记录</b><span>health.json</span></div>' +
              '<div><b>后台音频</b><span>audio.json</span></div>' +
              '<div><b>番茄 / 记忆</b><span>pomodoro / corrections</span></div>' +
            '</div>' +
            '<p class="npage-desc">不会读取窗口内容、网页内容、键盘输入，也不会截屏。所有数据都在本机 ~/Library/Application Support/Shiji/。</p>' +
            '<div class="npage-actions"><button type="button" class="btn btn-sm" data-native-action="open-data">' + icon('folder', 13) + '打开数据文件夹</button></div>' +
          '</section>' +
        '</div>' +
        '<div class="npage-foot">' + icon('info', 12) + '本机试用版 0.5 · 不联网 · 无账号 · 数据可随时删除</div>' +
      '</div>';
    updateCard();
  }

  TT.views.privacy = { render: renderPrivacy };
  // 直接刷新/深链到 #privacy 时，app.js 先于本文件完成首次渲染，这里补一次。
  if (TT.state && TT.state.view === 'privacy') {
    renderPrivacy(document.getElementById('view-privacy'));
  }

  function ensureBanner() {
    var rootEl = document.getElementById('native-banner-root');
    if (!rootEl) return;
    if (!rootEl.querySelector('.native-banner')) {
      var banner = document.createElement('div');
      banner.className = 'native-banner';
      rootEl.appendChild(banner);
    }
    updateBanner();
  }

  function updateBanner() {
    var banner = document.querySelector('.native-banner');
    if (!banner) return;
    var st = TT.getDayStats(TT.todayKey);
    var has = st.sessions.length > 0;
    var on = !!status.tracking;
    banner.innerHTML =
      '<span class="nb-dot' + (on ? ' is-on' : '') + '"></span>' +
      '<span class="nb-text">' +
        (has
          ? '这是本机真实采集的时间线。' + (on ? '正常使用其他 App，记录会自动出现。' : '记录已暂停。')
          : '真实采集刚开始 · 先用几分钟其他 App，时间线会自动出现；空白时段可以补记。') +
      '</span>' +
      '<button type="button" class="nb-refresh" data-native-action="refresh">' + icon('refresh', 12) + '刷新</button>';
  }

  /* ------------------------------------------------------------------ *
   * 事件
   * ------------------------------------------------------------------ */
  document.addEventListener('click', function (e) {
    var action = e.target.closest && e.target.closest('[data-native-action]');
    if (action) {
      e.preventDefault();
      var name = action.getAttribute('data-native-action');
      if (name === 'toggle-pause') togglePause();
      else if (name === 'refresh') refresh();
      else if (name === 'open-data') openDataFolder();
      else if (name === 'open-accessibility') { if (!post('openAccessibility')) TT.ui.toast('请从时迹 App 内打开权限设置', { icon: 'info' }); }
      else if (name === 'import-health') { if (!post('importHealth')) TT.ui.toast('请从时迹 App 内导入健康数据', { icon: 'info' }); }
      else if (name === 'audio-toggle') {
        var next = boot.audioEnabled === false;
        if (post('setAudioEnabled', { enabled: next })) {
          boot.audioEnabled = next;
          if (TT.state.view === 'privacy') renderPrivacy(document.getElementById('view-privacy'));
          TT.ui.toast(next ? '后台音频层已开启' : '后台音频层已关闭', { icon: 'check' });
        }
      }
      else if (name === 'ai-config') { openAIConfig(); }
      else if (name === 'ai-classify') { if (!post('classifyToday')) TT.ui.toast('请从时迹 App 内执行', { icon: 'info' }); else TT.ui.toast('正在分类，请稍候…', { icon: 'sparkle' }); }
      else if (name === 'memory') { if (!post('listCorrections')) TT.ui.toast('请从时迹 App 内查看', { icon: 'info' }); }
      else if (name === 'toggle-login') {
        var next = !status.loginAtLogin;
        if (post('toggleLoginItem', { enabled: next })) {
          status.loginAtLogin = next;
          if (TT.state.view === 'privacy') renderPrivacy(document.getElementById('view-privacy'));
          TT.ui.toast(next ? '已开启开机自启' : '已关闭开机自启', { icon: next ? 'check' : 'info' });
        } else {
          TT.ui.toast('请从时迹 App 内设置', { icon: 'info' });
        }
      }
      return;
    }
  });

  var aboutBtn = document.getElementById('native-about');
  if (aboutBtn) aboutBtn.addEventListener('click', function () {
    TT.ui.modal({
      size: 'wide',
      kicker: '<span style="color:var(--accent)">' + icon('shield', 13) + ' 本机试用版</span>',
      title: '时迹 · macOS 本机试用版 0.5',
      subtitle: '自动记录前台应用与窗口标题，支持番茄、后台音频与本地纠正记忆；数据只保存在这台 Mac。',
      content: '' +
        '<div style="display:grid;gap:10px">' +
          '<div class="feature-row"><span class="feature-ico" style="--f:#3B72F6">' + icon('bolt', 17) + '</span><div><div class="feature-title">自动采集</div><div class="feature-desc">每 2 秒检查前台应用；120 秒插曲自动合并，空闲 180 秒后暂停，不把挂机时间算满。</div></div></div>' +
          '<div class="feature-row"><span class="feature-ico" style="--f:#12A594">' + icon('shield', 17) + '</span><div><div class="feature-title">不读内容、不上传</div><div class="feature-desc">只记录 App、窗口标题、起止时间与分类；窗口标题可关闭/不授权；数据本地，AI 需你自填 Key。</div></div></div>' +
          '<div class="feature-row"><span class="feature-ico" style="--f:#F26B3A">' + icon('edit', 17) + '</span><div><div class="feature-title">空白可以补记</div><div class="feature-desc">自动记录之间的空白，点击「补记」写下你在做什么；补记保存在本地 WebView。</div></div></div>' +
        '</div>' +
        '<div class="demo-note">' + icon('info') + '<span>本机试用版只记录应用级使用时间，暂不支持窗口标题、多设备同步、账号体系；数据目录可随时打开查看。</span></div>',
      actions: [
        { label: '导入健康数据', variant: 'soft', icon: 'refresh', onClick: function () { post('importHealth'); } },
        { label: '辅助功能权限', variant: 'ghost', icon: 'lock', onClick: function () { post('openAccessibility'); } },
        { label: '知道了', variant: 'primary' }
      ]
    });
  });

  function scan() {
    hideDemo();
    renderPomodoro();
    markPomodoroWindow();
    fixTexts();
    ensureBanner();
    var bannerRoot = document.getElementById('native-banner-root');
    if (bannerRoot) bannerRoot.style.display = (TT.state && TT.state.view === 'today') ? '' : 'none';
    updateShell();
  }

  // 只监听两个 view 容器的整页替换，避免状态卡自身更新触发观察器循环。
  ['view-today', 'view-insights', 'view-privacy'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) new MutationObserver(scan).observe(el, { childList: true });
  });
  TT.on('data:changed', scan);
  TT.on('settings:changed', scan);

  // 首屏
  startPomodoroTicker();
  scan();
  setTimeout(scan, 300);
  setTimeout(scan, 1200);

  // 暴露给自动化测试
  TT.nativeUI = {
    status: status,
    snapshot: boot,
    scan: scan,
    togglePause: togglePause,
    refresh: refresh,
    openDataFolder: openDataFolder,
    setTracking: setTracking,
    renderPrivacy: renderPrivacy,
    openPomodoroStart: openPomodoroStart,
    openPomodoroReview: openPomodoroReview,
    openDailyPrompt: openDailyPrompt,
    openPomodoroSchedule: openPomodoroSchedule
  };
})(window);
