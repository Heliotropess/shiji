/*!
 * 时迹 · 今天
 * today.js — 日期条 / 全天时间线 / 空白补记 / 自动采集演示
 *
 * 只通过 window.TT 读写数据；视觉样式见 css/today.css。
 */
(function (root) {
  'use strict';

  var TT = root.TT;
  if (!TT) return;

  var icon = TT.icons.icon;
  var esc = TT.u.escape;
  var D = TT.date;

  var DAY_START = TT.DAY_START;
  var DAY_END = TT.DAY_MINUTES;
  var WINDOW = DAY_END - DAY_START;
  var CATS = TT.CATEGORIES;
  var CAT = TT.CAT;
  var DEVICE = TT.DEVICE;
  var DEVICE_GLYPH = { laptop: 'laptop', phone: 'phone', tablet: 'tablet', desktop: 'desktop' };

  /* ------------------------------------------------------------------ *
   * 模块状态
   * ------------------------------------------------------------------ */

  var state = {
    container: null,
    suppress: false,
    pendingFlash: null,
    live: {
      running: false,
      paused: false,
      demoNow: TT.nowMin,
      count: 0,
      segment: null,
      segmentIndex: 0,
      timer: null
    }
  };

  var LIVE_SEGMENTS = [
    { appId: 'vscode', device: 'macbook', title: 'shiji — today.js' },
    { appId: 'chrome', device: 'macbook', title: 'GitHub · Pull requests' },
    { appId: 'figma', device: 'macbook', title: '时迹 · 今天页' },
    { appId: 'feishu', device: 'macbook', title: '产品群 · 需求讨论' },
    { appId: 'notion', device: 'macbook', title: '2026 Q4 产品路线图' },
    { appId: 'wechat', device: 'iphone', title: '项目小群' },
    { appId: 'safari', device: 'ipad', title: '少数派 · 效率工具' },
    { appId: 'music', device: 'iphone', title: '专注歌单 · 深度工作' }
  ];

  /* ------------------------------------------------------------------ *
   * 小工具
   * ------------------------------------------------------------------ */

  function pad(n) { return TT.u.pad(n); }
  function clamp(n, min, max) { return TT.u.clamp(n, min, max); }
  function fmtTime(m) { return TT.u.fmtTime(m); }
  function fmtEnd(m) { return m >= DAY_END ? '24:00' : fmtTime(m); }
  function fmtDur(m) { return TT.u.fmtDur(m); }
  function fmtShort(m) { return TT.u.fmtDurCompact(m); }
  function hourLabel(h) { return pad(h) + ':00'; }

  function deviceIcon(kind, size) {
    return icon(DEVICE_GLYPH[kind] || 'devices', size);
  }

  function currentKey() {
    var d = TT.state.todayDate;
    if (d instanceof Date && !isNaN(d.getTime())) return D.keyOf(d);
    if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
    return TT.todayKey;
  }

  function currentDateObj() { return D.parseKey(currentKey()); }

  function isTodayKey(key) { return key === TT.todayKey; }

  /** 当前展示的“现在”：今天跟随实时演示推进；其它日期视为当天结束 */
  function effectiveNow(key) {
    if (!isTodayKey(key)) return DAY_END;
    return clamp(state.live.demoNow, DAY_START, DAY_END);
  }

  function weekRangeLabel(start) {
    var end = D.addDays(start, 6);
    var crossYear = start.getFullYear() !== end.getFullYear();
    var a = (crossYear ? start.getFullYear() + '年' : '') + (start.getMonth() + 1) + '月' + start.getDate() + '日';
    var b = (end.getMonth() + 1) + '月' + end.getDate() + '日';
    return a + ' – ' + b;
  }

  function statValueHTML(min) {
    min = Math.max(0, Math.round(min || 0));
    var h = Math.floor(min / 60);
    var m = min % 60;
    var out = '';
    if (h) out += h + '<small>h</small>';
    if (m) out += (out ? ' ' : '') + m + '<small>m</small>';
    if (!out) out = '0<small>m</small>';
    return out;
  }

  function parseTimeValue(value) {
    if (!value || typeof value !== 'string') return null;
    var parts = value.split(':');
    if (parts.length < 2) return null;
    var h = Number(parts[0]);
    var m = Number(parts[1]);
    if (!isFinite(h) || !isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
    return h * 60 + m;
  }

  function clampToInput(minutes) { return clamp(Math.round(minutes), 0, DAY_END - 1); }

  function appShort(appId) {
    var app = TT.APP[appId];
    return app ? app.short : (appId === 'manual' ? '补记' : '记录');
  }

  function markHTML(session, size) {
    if (session.source === 'manual') {
      var c = CAT[session.category] || CAT.life;
      return '<span class="app-mark tl-manual-mark" style="--mark-color:' + c.color +
        ';width:' + size + 'px;height:' + size + 'px;font-size:' + Math.round(size * 0.34) + 'px">' +
        icon('edit', Math.round(size * 0.5)) + '</span>';
    }
    return TT.u.appMark(session.appId, size);
  }

  function sourceLabel(session) {
    if (session.live) return '实时演示';
    if (session.source === 'manual') return '手动补记';
    if (session.source === 'health') return '健康数据';
    if (session.source === 'self') return '短暂查看时迹';
    if (session.isMedia) return '媒体播放';
    return '自动记录';
  }

  /* ------------------------------------------------------------------ *
   * 数据装配
   * ------------------------------------------------------------------ */

  /** 短暂切换到其他应用的最长时长（分钟） */
  var INTERRUPTION_MAX = 2;
  /** 短暂切换后，多久内回到主应用仍视为同一次工作 */
  var RETURN_GAP_MAX = 2;
  var PX_PER_MIN = 1.4;

  /** 当前番茄窗口：主块是番茄意图，窗口内 App 进入副栏。 */
  function pomodoroTimelineItem(stats, key, now) {
    var pomo = TT.pomodoro;
    var active = pomo && pomo.active;
    if (!active || active.phase === 'finished' || active.status !== 'running') return null;
    var startDate = new Date(active.startedAt);
    var endDate = new Date(active.focusEndsAt);
    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) return null;
    if (D.keyOf(startDate) !== key) return null;
    var start = startDate.getHours() * 60 + startDate.getMinutes();
    var end = endDate.getHours() * 60 + endDate.getMinutes();
    if (end <= start) return null;
    var apps = {};
    stats.sessions.forEach(function (s) {
      if (s.source === 'self' || s.appId === 'health' || s.category === 'sleep' || s.category === 'exercise') return;
      if (s.end <= start || s.start >= end) return;
      var from = Math.max(start, s.start);
      var to = Math.min(end, s.end);
      if (to <= from) return;
      var item = apps[s.appId] || (apps[s.appId] = { appId: s.appId, minutes: 0, session: s });
      item.minutes += to - from;
    });
    return {
      kind: 'pomodoro',
      start: start,
      end: end,
      title: active.title,
      category: active.intentCategory || 'study',
      phase: active.phase,
      apps: Object.keys(apps).map(function (id) { return apps[id]; }).sort(function (a, b) { return b.minutes - a.minutes; })
    };
  }

  function buildItems(stats, key, now) {
    var today = isTodayKey(key);
    var sessions = [];

    stats.sessions.forEach(function (s) {
      if (s.end <= DAY_START || s.start >= DAY_END) return;
      if (today && s.start >= now) return;
      var start = Math.max(s.start, DAY_START);
      var end = Math.min(s.end, DAY_END);
      if (end <= start) return;
      sessions.push({
        session: s,
        start: start,
        end: end,
        trimmed: s.start < DAY_START
      });
    });

    var pomo = pomodoroTimelineItem(stats, key, now);
    if (pomo) {
      sessions = sessions.filter(function (entry) {
        return !(entry.end > pomo.start && entry.start < pomo.end);
      });
    }

    var groups = [];
    var i = 0;
    while (i < sessions.length) {
      var primary = sessions[i];
      var group = {
        primary: [primary],
        interruptions: [],
        start: primary.start,
        end: primary.end,
        activeMinutes: primary.end - primary.start
      };
      var j = i + 1;
      while (j < sessions.length) {
        var candidate = sessions[j];
        var candDuration = candidate.end - candidate.start;
        var canBeInterruption =
          candidate.session.appId !== primary.session.appId &&
          (candidate.session.source === 'self' || (
            candidate.session.screen !== false &&
            candidate.session.category !== 'sleep' &&
            candidate.session.category !== 'exercise')) &&
          candDuration <= INTERRUPTION_MAX;
        var next = sessions[j + 1];

        if (candidate.session.appId === primary.session.appId && group.interruptions.length > 0 &&
            candidate.start - group.end <= RETURN_GAP_MAX) {
          group.primary.push(candidate);
          group.end = Math.max(group.end, candidate.end);
          group.activeMinutes += candidate.end - candidate.start;
          j += 1;
          continue;
        }

        if (canBeInterruption && next && next.session.appId === primary.session.appId &&
            next.start - candidate.end <= RETURN_GAP_MAX) {
          group.interruptions.push(candidate);
          j += 1;
          continue;
        }
        break;
      }
      groups.push(group);
      i = j;
    }

    var items = [];
    groups.forEach(function (g) {
      if (g.interruptions.length === 0) {
        var only = g.primary[0];
        if (only.session.source === 'self') return;
        items.push({
          kind: 'session',
          start: g.start,
          end: g.end,
          session: only.session,
          trimmed: only.trimmed
        });
      } else {
        if (g.primary[0].session.source === 'self') return;
        items.push({
          kind: 'group',
          start: g.start,
          end: g.end,
          activeMinutes: g.activeMinutes,
          primary: g.primary,
          interruptions: g.interruptions
        });
      }
    });

    stats.gaps.forEach(function (g) {
      if (g.end <= DAY_START) return;
      var start = Math.max(g.start, DAY_START);
      var end = Math.min(g.end, DAY_END);
      if (end - start < 1) return;
      if (pomo && end > pomo.start && start < pomo.end) {
        if (pomo.start - start >= 1) items.push({ kind: 'gap', start: start, end: pomo.start, minutes: pomo.start - start });
        if (end - pomo.end >= 1) items.push({ kind: 'gap', start: pomo.end, end: end, minutes: end - pomo.end });
        return;
      }
      items.push({ kind: 'gap', start: start, end: end, minutes: end - start });
    });

    if (pomo) items.push(pomo);

    items.sort(function (a, b) {
      if (a.start !== b.start) return a.start - b.start;
      return a.kind === 'gap' ? 1 : -1;
    });
    return items;
  }

  /* ------------------------------------------------------------------ *
   * 日期条
   * ------------------------------------------------------------------ */

  function dayCellHTML(date, ctx) {
    var key = D.keyOf(date);
    var st = TT.getDayStats(key);
    var isFuture = key > TT.todayKey;
    var selected = key === ctx.key;
    var today = key === TT.todayKey;
    var ratio = clamp(Math.round((st.screen / DAY_END) * 100), 0, 100);
    var cls = 'day-cell';
    if (selected) cls += ' is-selected';
    if (today) cls += ' is-today';
    if (isFuture) cls += ' is-future';

    return '<button type="button" class="' + cls + '" data-act="pick-date" data-date="' + key + '"' +
      (isFuture ? ' disabled' : '') +
      ' aria-label="' + esc(st.dateLabel) + (isFuture ? '（未来日期）' : '') + '"' +
      (selected ? ' aria-current="date"' : '') + '>' +
      '<span class="dc-week">' + (today ? '今天' : esc(st.weekdayNarrow || st.weekday.slice(1))) + '</span>' +
      '<span class="dc-num num">' + st.dayNumber + '</span>' +
      '<span class="dc-bar"><i style="width:' + ratio + '%"></i></span>' +
      '<span class="dc-dur num">' + fmtShort(st.screen) + '</span>' +
    '</button>';
  }

  function daybarHTML(ctx) {
    var weekStart = D.startOfWeek(ctx.date);
    var canNext = D.addDays(weekStart, 7) <= TT.today;
    var days = [];
    for (var i = 0; i < 7; i++) days.push(D.addDays(weekStart, i));
    var month = ctx.date.getFullYear() + ' 年 ' + (ctx.date.getMonth() + 1) + ' 月';
    var inCurrentWeek = D.sameDay(weekStart, D.startOfWeek(TT.today));

    return '<section class="daybar card">' +
      '<div class="daybar-nav">' +
        '<button type="button" class="icon-btn daybar-arrow" data-act="prev-week" aria-label="上一周">' + icon('chevronLeft', 15) + '</button>' +
        '<div class="daybar-label">' +
          '<span class="daybar-month">' + month + '</span>' +
          '<span class="daybar-range">' + weekRangeLabel(weekStart) + (inCurrentWeek ? ' · 本周' : '') + '</span>' +
        '</div>' +
        '<button type="button" class="icon-btn daybar-arrow" data-act="next-week" aria-label="下一周"' + (canNext ? '' : ' disabled') + '>' + icon('chevronRight', 15) + '</button>' +
      '</div>' +
      '<div class="week-strip" role="group" aria-label="选择日期">' +
        days.map(function (d) { return dayCellHTML(d, ctx); }).join('') +
      '</div>' +
      '<button type="button" class="btn btn-sm daybar-today" data-act="today" aria-label="回到今天"' + (isTodayKey(ctx.key) ? ' disabled' : '') + '>' +
        icon('refresh', 13) + '<span>回到今天</span>' +
      '</button>' +
    '</section>';
  }

  /* ------------------------------------------------------------------ *
   * 时间线
   * ------------------------------------------------------------------ */

  function itemRowAttrs(item) {
    return ' data-start="' + item.start + '" data-end="' + item.end + '"';
  }

  function sessionRowHTML(item) {
    var s = item.session;
    var cat = CAT[s.category] || CAT.life;
    var title = s.title || '';
    var isManual = s.source === 'manual';
    var appLabel = isManual ? '补记' : appShort(s.appId);
    var meta = '<span class="tl-range num">' + fmtTime(s.start) + ' – ' + fmtEnd(s.end) + '</span>' +
      '<span class="tl-sep">·</span>' +
      '<span class="tl-dur num">' + fmtDur(s.end - s.start) + '</span>' +
      '<span class="tl-cat"><span class="dot" style="--dot-color:' + cat.color + '"></span>' + cat.name + '</span>';
    if (item.trimmed) meta += '<span class="tl-sep">·</span><span class="tl-trim">从 00:00 开始显示</span>';

    var tags = '';
    if (s.live) tags += '<span class="tl-live-tag"><span class="live-dot"></span>LIVE</span>';

    var dev = DEVICE[s.device] || DEVICE.macbook;
    var cls = 'tl-card' + (isManual ? ' is-manual' : '') + (s.live ? ' is-live' : '') +
      (s.category === 'sleep' ? ' is-sleep' : '');

    var rowCls = 'tl-row tl-row--session' + (item.start % 60 === 0 ? ' is-hour-start' : '');
    var rowH = Math.max(38, Math.round((item.end - item.start) * PX_PER_MIN));
    return '<div class="' + rowCls + '" data-sid="' + esc(s.id) + '"' + itemRowAttrs(item) + ' style="' + TT.u.catStyle(s.category) + ';height:' + rowH + 'px">' +
      '<div class="tl-gutter"><span class="tl-start num">' + fmtTime(item.start) + '</span></div>' +
      '<div class="tl-mid"><span class="tl-mark"></span></div>' +
      '<div class="tl-body">' +
        '<button type="button" class="' + cls + '" data-act="session" data-sid="' + esc(s.id) + '" style="' + TT.u.catStyle(s.category) + '"' +
          ' title="' + esc(appLabel + ' · ' + title) + '" aria-label="' + esc(appLabel + '，' + title + '，' + fmtTime(s.start) + ' 到 ' + fmtEnd(s.end) + '，' + fmtDur(s.end - s.start)) + '">' +
          '<span class="tl-mark-app">' + markHTML(s, 30) + '</span>' +
          '<span class="tl-text">' +
            '<span class="tl-line1">' +
              '<span class="tl-app">' + esc(appLabel) + '</span>' +
              tags +
              (title ? '<span class="tl-session-title">' + esc(title) + '</span>' : '') +
            '</span>' +
            '<span class="tl-line2">' + meta + '</span>' +
          '</span>' +
          '<span class="tl-device" title="' + esc(dev.name) + '">' + deviceIcon(dev.kind, 14) + '<span class="tl-device-name">' + esc(dev.short) + '</span></span>' +
          '<span class="tl-go">' + icon('chevronRight', 14) + '</span>' +
        '</button>' +
      '</div>' +
    '</div>';
  }

  function subChipsHTML(entries, label) {
    var chips = entries.map(function (entry) {
      var s = entry.session;
      var appLabel = s.source === 'manual' ? '补记' : appShort(s.appId);
      return '<button type="button" class="tl-sub-chip" data-act="session" data-sid="' + esc(s.id) + '"' +
        ' style="' + TT.u.catStyle(s.category) + '" title="' + esc(appLabel + ' · ' + (s.title || '') + ' · ' + fmtTime(entry.start) + '–' + fmtEnd(entry.end)) + '"' +
        ' aria-label="' + esc(appLabel + '，' + fmtTime(entry.start) + ' 到 ' + fmtEnd(entry.end)) + '">' +
        '<span class="tl-sub-mark">' + markHTML(s, 22) + '</span>' +
        '<span class="tl-sub-name">' + esc(appLabel) + '</span>' +
      '</button>';
    }).join('');
    if (!chips) chips = '<span class="tl-sub-empty">这段时间没有 App 记录</span>';
    return '<div class="tl-sub-lane" aria-label="' + esc(label) + '">' +
      '<span class="tl-sub-label">' + esc(label) + '</span>' +
      '<div class="tl-sub-chips">' + chips + '</div>' +
    '</div>';
  }

  function groupRowHTML(item) {
    var primaryEntries = item.primary;
    var first = primaryEntries[0];
    var last = primaryEntries[primaryEntries.length - 1];
    var s = last.session;
    var cat = CAT[s.category] || CAT.life;
    var appLabel = appShort(s.appId);
    var title = s.title || first.session.title || '';
    var dev = DEVICE[s.device] || DEVICE.macbook;
    var rowCls = 'tl-row tl-row--session tl-row--group' + (item.start % 60 === 0 ? ' is-hour-start' : '');
    var spanMinutes = item.end - item.start;
    var rowH = Math.max(80, Math.round(spanMinutes * PX_PER_MIN) + 40);
    var hint = '含 ' + item.interruptions.length + ' 次短暂切换';
    var titleAttr = appLabel + ' · ' + title;
    var meta = '<span class="tl-range num">' + fmtTime(item.start) + ' – ' + fmtEnd(item.end) + '</span>' +
      '<span class="tl-sep">·</span>' +
      '<span class="tl-dur num">' + fmtDur(item.activeMinutes) + '</span>' +
      '<span class="tl-cat"><span class="dot" style="--dot-color:' + cat.color + '"></span>' + cat.name + '</span>' +
      '<span class="tl-merge-hint">' + icon('sync', 11) + hint + '</span>';
    var main = '<button type="button" class="tl-card tl-group-main" data-act="session" data-sid="' + esc(s.id) + '"' +
      ' style="' + TT.u.catStyle(s.category) + '" title="' + esc(titleAttr) + '"' +
      ' aria-label="' + esc(appLabel + '，' + title + '，' + fmtTime(item.start) + ' 到 ' + fmtEnd(item.end) + '，含 ' + item.interruptions.length + ' 次短暂切换') + '">' +
      '<span class="tl-mark-app">' + markHTML(s, 30) + '</span>' +
      '<span class="tl-text">' +
        '<span class="tl-line1">' +
          '<span class="tl-app">' + esc(appLabel) + '</span>' +
          (title ? '<span class="tl-session-title">' + esc(title) + '</span>' : '') +
        '</span>' +
        '<span class="tl-line2">' + meta + '</span>' +
      '</span>' +
      '<span class="tl-device" title="' + esc(dev.name) + '">' + deviceIcon(dev.kind, 14) + '<span class="tl-device-name">' + esc(dev.short) + '</span></span>' +
      '<span class="tl-go">' + icon('chevronRight', 14) + '</span>' +
    '</button>';
    return '<div class="' + rowCls + '" data-start="' + item.start + '" data-end="' + item.end + '" style="' + TT.u.catStyle(s.category) + ';height:' + rowH + 'px">' +
      '<div class="tl-gutter"><span class="tl-start num">' + fmtTime(item.start) + '</span></div>' +
      '<div class="tl-mid"><span class="tl-mark"></span></div>' +
      '<div class="tl-body"><div class="tl-block">' + main +
        subChipsHTML(item.interruptions, '短暂切换') +
      '</div></div>' +
    '</div>';
  }

  function pomodoroRowHTML(item) {
    var cat = CAT[item.category] || CAT.study;
    var spanMinutes = item.end - item.start;
    var rowH = Math.max(78, Math.round(spanMinutes * PX_PER_MIN) + 40);
    var phaseText = item.phase === 'review' ? '待核对' : (item.phase === 'breakTime' ? '休息中' : '专注中');
    var main = '<div class="tl-card tl-pomo-main" data-act="pomodoro" style="' + TT.u.catStyle(item.category) + '">' +
      '<span class="tl-mark-app">' + icon('focus', 28) + '</span>' +
      '<span class="tl-text">' +
        '<span class="tl-line1"><span class="tl-app">番茄 · ' + esc(item.title) + '</span>' +
          '<span class="tl-pomo-phase">' + esc(phaseText) + '</span></span>' +
        '<span class="tl-line2"><span class="tl-range num">' + fmtTime(item.start) + ' – ' + fmtEnd(item.end) + '</span>' +
          '<span class="tl-sep">·</span><span class="tl-dur num">' + fmtDur(spanMinutes) + '</span>' +
          '<span class="tl-sep">·</span><span class="tl-cat">意图：' + esc(cat.name) + '</span></span>' +
      '</span>' +
      '<span class="tl-pomo-badge-inline">番茄意图</span>' +
    '</div>';
    var appEntries = item.apps.map(function (app) {
      return { session: app.session, start: Math.max(item.start, app.session.start), end: Math.min(item.end, app.session.end) };
    });
    return '<div class="tl-row tl-row--session tl-row--pomodoro" data-start="' + item.start + '" data-end="' + item.end + '" style="' + TT.u.catStyle(item.category) + ';height:' + rowH + 'px">' +
      '<div class="tl-gutter"><span class="tl-start num">' + fmtTime(item.start) + '</span></div>' +
      '<div class="tl-mid"><span class="tl-mark"></span></div>' +
      '<div class="tl-body"><div class="tl-block">' + main +
        subChipsHTML(appEntries, '期间打开') +
      '</div></div>' +
    '</div>';
  }

  function gapRowHTML(item) {
    var rowCls = 'tl-row tl-row--gap' + (item.start % 60 === 0 ? ' is-hour-start' : '');
    var rowH = Math.min(180, Math.max(32, Math.round((item.end - item.start) * PX_PER_MIN)));
    return '<div class="' + rowCls + '"' + itemRowAttrs(item) + ' style="height:' + rowH + 'px">' +
      '<div class="tl-gutter"><span class="tl-start num">' + fmtTime(item.start) + '</span></div>' +
      '<div class="tl-mid"><span class="tl-mark is-gap"></span></div>' +
      '<div class="tl-body">' +
        '<button type="button" class="tl-gap" data-act="gap" data-start="' + item.start + '" data-end="' + item.end + '"' +
          ' aria-label="补记 ' + fmtTime(item.start) + ' 到 ' + fmtEnd(item.end) + ' 的空白时段">' +
          '<span class="tl-gap-ico">' + icon('edit', 15) + '</span>' +
          '<span class="tl-gap-text">' +
            '<span class="tl-gap-title">未记录 · ' + fmtDur(item.minutes) + '</span>' +
            '<span class="tl-gap-sub num">' + fmtTime(item.start) + ' – ' + fmtEnd(item.end) + '</span>' +
          '</span>' +
          '<span class="tl-gap-add">' + icon('plus', 13) + '补记</span>' +
        '</button>' +
      '</div>' +
    '</div>';
  }

  function hourRowHTML(hour, isFuture) {
    var cls = 'tl-row tl-row--hour' + (isFuture ? ' is-future' : '');
    return '<div class="' + cls + '">' +
      '<div class="tl-gutter"><span class="tl-hour-label num">' + hourLabel(hour) + '</span></div>' +
      '<div class="tl-mid"><span class="tl-mark"></span></div>' +
      '<div class="tl-body"><span class="tl-hour-line"></span></div>' +
    '</div>';
  }

  function nowRowHTML(now) {
    var label = state.live.count > 0 ? '自动记录中 · 模拟' : '自动记录中';
    return '<div class="tl-row tl-row--now">' +
      '<div class="tl-gutter"><span class="tl-now-time num">' + fmtTime(now) + '</span><span class="tl-now-label">现在</span></div>' +
      '<div class="tl-mid"><span class="tl-mark"></span></div>' +
      '<div class="tl-body"><span class="tl-now-track"></span><span class="tl-now-pill"><span class="live-dot"></span>' + label + '</span></div>' +
    '</div>';
  }

  function endRowHTML(isToday) {
    return '<div class="tl-row tl-row--end">' +
      '<div class="tl-gutter"><span class="tl-hour-label num">24:00</span></div>' +
      '<div class="tl-mid"><span class="tl-mark"></span></div>' +
      '<div class="tl-body"><span class="tl-end-text">' + (isToday ? '今天的记录会继续延伸到这里' : '这一天结束了') + '</span></div>' +
    '</div>';
  }

  function timelineRowsHTML(items, ctx) {
    var rows = [];
    var lastEnd = DAY_START;
    var nowPlaced = false;
    var today = ctx.isToday;

    function addFutureHours(fromMinute) {
      var boundary = Math.ceil(fromMinute / 60) * 60;
      if (boundary <= fromMinute) boundary += 60;
      while (boundary < DAY_END) {
        rows.push(hourRowHTML(boundary / 60, true));
        boundary += 60;
      }
    }

    items.forEach(function (item) {
      if (today && !nowPlaced && item.start >= ctx.now) {
        rows.push(nowRowHTML(ctx.now));
        nowPlaced = true;
      }
      rows.push(item.kind === 'gap' ? gapRowHTML(item) : item.kind === 'group' ? groupRowHTML(item) : item.kind === 'pomodoro' ? pomodoroRowHTML(item) : sessionRowHTML(item));
      lastEnd = Math.max(lastEnd, item.end);
    });

    if (today) {
      if (!nowPlaced) rows.push(nowRowHTML(ctx.now));
      addFutureHours(ctx.now);
      rows.push(endRowHTML(true));
    } else {
      addFutureHours(lastEnd);
      rows.push(endRowHTML(false));
    }
    return rows.join('');
  }

  function emptyStateHTML(ctx) {
    var canAdd = !ctx.stats.isFuture;
    return '<div class="empty tl-empty">' +
      '<span class="empty-ico">' + icon('clock', 21) + '</span>' +
      '<span class="empty-title">这一天还没有记录</span>' +
      '<span class="empty-desc">自动采集没有留下数据。补记一段时间，时间线就会重新有轮廓。</span>' +
      (canAdd ? '<button type="button" class="btn btn-primary btn-sm tl-empty-btn" data-act="open-manual">' + icon('plus', 14) + '补记这段时间</button>' : '') +
    '</div>';
  }

  function ribbonHTML(ctx) {
    var segs = [];
    function pushSeg(start, end, cls, style, title) {
      var s = clamp(start, DAY_START, DAY_END);
      var e = clamp(end, DAY_START, DAY_END);
      if (e <= s) return;
      var left = ((s - DAY_START) / WINDOW) * 100;
      var width = Math.max(((e - s) / WINDOW) * 100, 0.18);
      segs.push('<span class="rb-seg ' + cls + '" style="left:' + left.toFixed(3) + '%;width:' + width.toFixed(3) + '%;' + style + '" title="' + esc(title) + '"></span>');
    }

    ctx.items.forEach(function (item) {
      if (item.kind === 'gap') {
        pushSeg(item.start, item.end, 'rb-gap', '', '未记录 · ' + fmtDur(item.minutes));
      } else if (item.kind === 'pomodoro') {
        var pcat = CAT[item.category] || CAT.study;
        pushSeg(item.start, item.end, 'rb-session rb-pomodoro', '--cat:' + pcat.color + ';', '番茄：' + item.title + ' · ' + fmtTime(item.start) + '–' + fmtEnd(item.end));
      } else if (item.kind === 'group') {
        item.primary.forEach(function (entry) {
          var ps = entry.session;
          var pcat = CAT[ps.category] || CAT.life;
          pushSeg(entry.start, entry.end, 'rb-session rb-primary' + (ps.category === 'sleep' ? ' is-sleep' : ''),
            '--cat:' + pcat.color + ';', appShort(ps.appId) + ' · ' + fmtTime(entry.start) + '–' + fmtEnd(entry.end));
        });
        item.interruptions.forEach(function (entry) {
          var bs = entry.session;
          var bcat = CAT[bs.category] || CAT.life;
          pushSeg(entry.start, entry.end, 'rb-session rb-interrupt',
            '--cat:' + bcat.color + ';', '短暂切换：' + appShort(bs.appId) + ' · ' + fmtTime(entry.start) + '–' + fmtEnd(entry.end));
        });
      } else {
        var s = item.session;
        var cat = CAT[s.category] || CAT.life;
        pushSeg(item.start, item.end, 'rb-session' + (s.category === 'sleep' ? ' is-sleep' : '') + (s.live ? ' is-live' : ''),
          '--cat:' + cat.color + ';',
          appShort(s.appId) + ' · ' + fmtTime(item.start) + '–' + fmtEnd(item.end));
      }
    });

    var nowPct = ((ctx.now - DAY_START) / WINDOW) * 100;
    var nowLine = ctx.isToday
      ? '<span class="rb-future" style="left:' + nowPct.toFixed(3) + '%"></span>' +
        '<span class="rb-now" style="left:' + nowPct.toFixed(3) + '%"></span>'
      : '';

    return '<div class="tl-map">' +
      '<button type="button" class="tl-ribbon" data-act="ribbon" aria-label="一天的时间缩略图，点击可跳到对应时段">' +
        '<span class="rb-track"></span>' + segs.join('') + nowLine +
      '</button>' +
      '<div class="tl-map-foot">' +
        '<div class="legend tl-legend">' + legendHTML(ctx.stats) + '</div>' +
        '<div class="tl-scale num"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>' +
      '</div>' +
    '</div>';
  }

  function legendHTML(stats) {
    var items = stats.categoryTotals.map(function (c) {
      return '<span class="legend-item"><span class="legend-swatch" style="--legend-color:' + c.color + '"></span>' + c.name + '</span>';
    });
    items.push('<span class="legend-item"><span class="legend-swatch rb-gap-swatch"></span>未记录</span>');
    return items.join('');
  }

  /** 背景音频是并行维度：单独一条轨道，不占屏幕时间，也不参与专注。 */
  function audioLaneHTML(ctx) {
    var list = TT.audioForDay ? TT.audioForDay(ctx.key) : [];
    if (!list.length) return '';
    var total = 0;
    var byApp = {};
    list.forEach(function (a) {
      var m = a.end - a.start;
      total += m;
      var name = a.appName || '后台音频';
      byApp[name] = (byApp[name] || 0) + m;
    });
    var segs = list.map(function (a) {
      var left = ((a.start - DAY_START) / WINDOW) * 100;
      var width = Math.max(((a.end - a.start) / WINDOW) * 100, 0.25);
      return '<span class="tl-audio-seg" style="left:' + left.toFixed(3) + '%;width:' + width.toFixed(3) + '%;--audio-color:' + (a.color || '#7C5CFC') + '" title="' + esc(a.appName + ' · ' + fmtTime(a.start) + '–' + fmtEnd(a.end)) + '"></span>';
    }).join('');
    var chips = Object.keys(byApp).sort(function (a, b) { return byApp[b] - byApp[a]; }).map(function (name) {
      return '<span class="tl-audio-chip"><i></i>' + esc(name) + ' <b class="num">' + fmtShort(byApp[name]) + '</b></span>';
    }).join('');
    return '<div class="tl-audio-lane">' +
      '<div class="tl-audio-head">' +
        '<span class="tl-audio-title">' + icon('music', 13) + '背景音频 · 并行媒体消费</span>' +
        '<span class="tl-audio-total">' + fmtShort(total) + ' · 不计入屏幕专注</span>' +
      '</div>' +
      '<div class="tl-audio-track"><span class="tl-audio-base"></span>' + segs + '</div>' +
      '<div class="tl-audio-chips">' + chips + '</div>' +
    '</div>';
  }

  function timelineHTML(ctx) {
    var stats = ctx.stats;
    var hasAnything = ctx.items.length > 0;
    var head = '<div class="tl-head">' +
      '<div class="tl-head-main">' +
        '<div class="kicker">' + icon('clock', 13) + '时间线</div>' +
        '<div class="tl-title">00:00 <span class="tl-title-sep">–</span> 24:00 <span class="tl-title-dot">·</span> <span class="tl-title-date">' + esc(stats.dateLabel) + '</span></div>' +
        '<div class="tl-sub">' + stats.sessionCount + ' 条记录 · 前台 ' + fmtShort(stats.screen) + ' · 专注 ' + fmtShort(stats.focus) + '<span class="tl-merge-note">不超过 ' + INTERRUPTION_MAX + ' 分钟的切换会合并到右栏</span></div>' +
      '</div>' +
      '<div class="tl-head-aside">' +
        '<button type="button" class="btn btn-sm tl-add" data-act="open-manual" aria-label="补记时间">' + icon('plus', 14) + '<span>补记时间</span></button>' +
      '</div>' +
    '</div>';

    return '<section class="card timeline-card">' + head + ribbonHTML(ctx) + audioLaneHTML(ctx) +
      '<div class="tl-scroll" id="tl-scroll" tabindex="-1">' +
        '<div class="tl-list">' + (hasAnything ? timelineRowsHTML(ctx.items, ctx) : emptyStateHTML(ctx)) + '</div>' +
      '</div>' +
    '</section>';
  }

  /* ------------------------------------------------------------------ *
   * 右栏：自动采集 / 概览 / 小结
   * ------------------------------------------------------------------ */

  function liveCardHTML() {
    var live = state.live;
    var running = live.running;
    var paused = live.paused;
    var segment = live.segment;
    var elapsed = segment ? Math.max(0, live.demoNow - segment.since) : 0;

    var pill = running
      ? '<span class="pill green lc-pill"><span class="live-dot"></span>记录中</span>'
      : paused
        ? '<span class="pill warn lc-pill"><span class="live-dot"></span>已暂停</span>'
        : '<span class="pill lc-pill">待机</span>';

    var nowHTML;
    if (segment && (running || paused)) {
      var app = TT.APP[segment.appId];
      var cat = CAT[segment.category] || CAT.life;
      var dev = DEVICE[segment.device] || DEVICE.macbook;
      nowHTML = '<div class="lc-now' + (paused ? ' is-paused' : '') + '">' +
        '<span class="lc-mark">' + markHTML({ appId: segment.appId, category: segment.category, source: 'auto' }, 34) + '</span>' +
        '<span class="lc-now-text">' +
          '<span class="lc-app">' + esc(app ? app.short : segment.appId) + '</span>' +
          '<span class="lc-win">' + esc(segment.title || (app ? app.titles[0] : '实时记录')) + '</span>' +
        '</span>' +
        '<span class="lc-timer"><b class="num">' + (elapsed > 0 ? elapsed : '—') + '</b><small>' + (elapsed > 0 ? '分钟' : '开始') + '</small></span>' +
      '</div>' +
      '<div class="lc-meta">' +
        '<span class="lc-dev">' + deviceIcon(dev.kind, 13) + dev.name + '</span>' +
        '<span class="lc-cat"><span class="dot" style="--dot-color:' + cat.color + '"></span>' + cat.name + '</span>' +
        '<span class="lc-count">已追加 <b class="num">' + live.count + '</b> 条</span>' +
      '</div>';
    } else {
      nowHTML = '<div class="lc-now is-idle">' +
        '<span class="lc-idle-ico">' + icon('bolt', 18) + '</span>' +
        '<span class="lc-now-text">' +
          '<span class="lc-app">等待模拟开始</span>' +
          '<span class="lc-win">点击下方按钮，从当前时刻起逐分钟追加记录</span>' +
        '</span>' +
      '</div>' +
      '<div class="lc-meta">' +
        '<span class="lc-dev">' + icon('laptop', 13) + '当前设备 · MacBook Pro</span>' +
        '<span class="lc-count">' + (live.count ? '已追加 <b class="num">' + live.count + '</b> 条' : '尚未追加记录') + '</span>' +
      '</div>';
    }

    var actions;
    if (running) {
      actions = '<button type="button" class="btn btn-sm lc-btn" data-act="live-pause">' + icon('pause', 14) + '暂停模拟</button>' +
        '<button type="button" class="btn btn-ghost btn-sm lc-btn-ghost" data-act="live-clear">清除</button>';
    } else if (paused) {
      actions = '<button type="button" class="btn btn-sm lc-btn lc-btn-resume" data-act="live-resume">' + icon('play', 14) + '继续模拟</button>' +
        '<button type="button" class="btn btn-ghost btn-sm lc-btn-ghost" data-act="live-clear">清除</button>';
    } else {
      actions = '<button type="button" class="btn btn-sm lc-btn lc-btn-start" data-act="live-start">' + icon('bolt', 14) + '模拟实时记录</button>' +
        (live.count ? '<button type="button" class="btn btn-ghost btn-sm lc-btn-ghost" data-act="live-clear">清除</button>' : '');
    }

    return '<section class="card live-card' + (running ? ' is-live' : '') + '">' +
      '<div class="lc-head">' +
        '<div class="lc-title"><span class="live-dot"></span>自动采集</div>' +
        pill +
      '</div>' +
      '<div class="lc-sub">4 台设备 · 模拟记录只保存在内存，刷新后不保留</div>' +
      '<div class="lc-devs">' +
        TT.DEVICES.map(function (d) {
          return '<span class="lc-dev-chip" style="--device-color:' + d.color + '" title="' + esc(d.name + ' · ' + d.lastSync) + '">' + deviceIcon(d.kind, 14) + '</span>';
        }).join('') +
        '<span class="lc-dev-text">Mac · iPhone · iPad · Windows</span>' +
      '</div>' +
      nowHTML +
      '<div class="lc-actions">' + actions + '</div>' +
    '</section>';
  }

  function donutHTML(stats) {
    var total = stats.total;
    var C = 2 * Math.PI * 40;
    var offset = 0;
    var arcs = '';
    stats.categoryTotals.forEach(function (c) {
      var len = total > 0 ? (c.minutes / total) * C : 0;
      arcs += '<circle class="ov-arc" cx="50" cy="50" r="40" fill="none" stroke="' + c.color + '" stroke-width="10" ' +
        'stroke-dasharray="' + len.toFixed(2) + ' ' + (C - len).toFixed(2) + '" ' +
        'stroke-dashoffset="' + (-offset).toFixed(2) + '" transform="rotate(-90 50 50)"></circle>';
      offset += len;
    });
    var top = stats.categoryTotals[0];
    return '<div class="ov-donut">' +
      '<svg class="ov-donut-svg" viewBox="0 0 100 100" aria-hidden="true">' +
        '<circle cx="50" cy="50" r="40" fill="none" stroke="var(--card-strong)" stroke-width="10"></circle>' +
        arcs +
      '</svg>' +
      '<div class="ov-donut-center">' +
        '<b class="num">' + (top ? Math.round(top.percent) + '%' : '—') + '</b>' +
        '<small>' + (top ? esc(top.name) : '无记录') + '</small>' +
      '</div>' +
    '</div>';
  }

  function catLegendHTML(stats) {
    var list = stats.categoryTotals.slice(0, 5);
    var rest = stats.categoryTotals.slice(5);
    if (rest.length) {
      var minutes = 0;
      rest.forEach(function (c) { minutes += c.minutes; });
      list = list.concat([{ name: '其他 ' + rest.length + ' 类', color: 'var(--ink-4)', minutes: minutes, percent: TT.u.percent(minutes, stats.total) }]);
    }
    if (!list.length) {
      return '<div class="ov-cats-empty">还没有分类记录</div>';
    }
    return list.map(function (c) {
      return '<div class="ov-cat-row">' +
        '<span class="dot" style="--dot-color:' + c.color + '"></span>' +
        '<span class="ov-cat-name">' + esc(c.name) + '</span>' +
        '<span class="ov-cat-dur num">' + fmtShort(c.minutes) + '</span>' +
        '<span class="ov-cat-pct num">' + Math.round(c.percent) + '%</span>' +
      '</div>';
    }).join('');
  }

  function deviceRowHTML(d, minutes, max) {
    var pct = max > 0 ? Math.round((minutes / max) * 100) : 0;
    return '<div class="ov-dev">' +
      '<span class="device-avatar ov-dev-avatar" style="--device-color:' + d.color + '">' + deviceIcon(d.kind, 15) + '</span>' +
      '<span class="ov-dev-main">' +
        '<span class="ov-dev-top">' +
          '<span class="ov-dev-name">' + esc(d.name) + '</span>' +
          '<span class="ov-dev-dot' + (d.online ? ' is-online' : '') + '"></span>' +
          '<span class="ov-dev-sync">' + (d.online ? esc(d.lastSync) : '离线') + '</span>' +
        '</span>' +
        '<span class="ov-dev-bar"><i style="width:' + pct + '%;background:' + d.color + '"></i></span>' +
      '</span>' +
      '<span class="ov-dev-time num">' + (minutes ? fmtShort(minutes) : '—') + '</span>' +
    '</div>';
  }

  function overviewHTML(stats, key) {
    var today = isTodayKey(key);
    var screenByDevice = {};
    stats.sessions.forEach(function (s) {
      if (s.screen === false || s.category === 'sleep' || s.category === 'rest') return;
      screenByDevice[s.device] = (screenByDevice[s.device] || 0) + (s.end - s.start);
    });
    var max = 0;
    Object.keys(screenByDevice).forEach(function (id) { max = Math.max(max, screenByDevice[id]); });

    var screenPct = stats.total > 0 ? Math.round((stats.screen / stats.total) * 100) : 0;

    return '<section class="card ov-card">' +
      '<div class="ov-head">' +
        '<div class="ov-head-text">' +
          '<div class="ov-title">' + (today ? '今日概览' : '当日概览') + '</div>' +
          '<div class="ov-sub">' + esc(stats.dateLabel) + ' · ' + stats.sessionCount + ' 条记录</div>' +
        '</div>' +
        (today
          ? '<span class="pill green ov-live"><span class="live-dot"></span>自动记录中</span>'
          : '<span class="pill ov-live">已归档</span>') +
      '</div>' +
      '<div class="ov-body">' +
        '<div class="ov-stats">' +
          '<div class="ov-stat"><span class="ov-k">' + icon('clock', 12) + '总记录</span><b class="ov-v num">' + statValueHTML(stats.total) + '</b><span class="ov-m">含睡眠</span></div>' +
          '<div class="ov-stat"><span class="ov-k">' + icon('desktop', 12) + '屏幕</span><b class="ov-v num">' + statValueHTML(stats.screen) + '</b><span class="ov-m">占 ' + screenPct + '%</span></div>' +
          '<div class="ov-stat"><span class="ov-k">' + icon('focus', 12) + '专注</span><b class="ov-v num">' + statValueHTML(stats.focus) + '</b><span class="ov-m">工作 + 学习</span></div>' +
        '</div>' +
        '<div class="ov-block">' +
          '<div class="ov-block-head"><span>分类分布</span><span class="ov-block-hint">按时长</span></div>' +
          '<div class="ov-cats">' + donutHTML(stats) + '<div class="ov-cat-legend">' + catLegendHTML(stats) + '</div></div>' +
        '</div>' +
        '<div class="ov-block">' +
          '<div class="ov-block-head"><span>设备动态</span><span class="ov-block-hint">屏幕时间 · 4 台</span></div>' +
          '<div class="ov-devs">' +
            TT.DEVICES.map(function (d) { return deviceRowHTML(d, screenByDevice[d.id] || 0, max); }).join('') +
          '</div>' +
        '</div>' +
      '</div>' +
    '</section>';
  }

  function focusStreak(sessions) {
    var list = sessions.filter(function (s) {
      return (s.category === 'work' || s.category === 'study') && s.screen !== false;
    }).sort(function (a, b) { return a.start - b.start; });

    var best = null;
    var current = null;
    list.forEach(function (s) {
      if (current && s.start - current.end <= 4) {
        current.end = Math.max(current.end, s.end);
      } else {
        current = { start: s.start, end: s.end };
      }
      var minutes = current.end - current.start;
      if (!best || minutes > best.minutes) {
        best = { start: current.start, end: current.end, minutes: minutes };
      }
    });
    return best;
  }

  function longestSession(sessions) {
    var best = null;
    sessions.forEach(function (s) {
      if (s.category === 'sleep' || s.screen === false) return;
      if (!best || (s.end - s.start) > (best.end - best.start)) best = s;
    });
    return best;
  }

  function peakApps(sessions, peak) {
    var map = {};
    sessions.forEach(function (s) {
      if (s.start < peak.start || s.start >= peak.end || s.screen === false) return;
      var name = s.source === 'manual' ? '补记' : appShort(s.appId);
      map[name] = (map[name] || 0) + (s.end - s.start);
    });
    return Object.keys(map).sort(function (a, b) { return map[b] - map[a]; }).slice(0, 2);
  }

  function buildInsight(stats, key, now) {
    var today = isTodayKey(key);
    var gapsMin = 0;
    stats.gaps.forEach(function (g) { gapsMin += g.minutes; });
    var windowMin = Math.max(0, now - DAY_START);
    var coverage = windowMin > 0 ? Math.round(((windowMin - gapsMin) / windowMin) * 100) : 0;
    coverage = clamp(coverage, 0, 100);

    var peak = focusStreak(stats.sessions);
    var longest = longestSession(stats.sessions);
    var topCat = stats.categoryTotals[0] || null;
    var manualMin = stats.manual || 0;
    var main;

    if (!stats.hasData) {
      main = today
        ? '今天还没有记录，补上一段空白，时间线就会重新有轮廓。'
        : '这一天没有留下记录，补记一段时间就能看见它的轮廓。';
    } else if (peak && peak.minutes >= 25) {
      var names = peakApps(stats.sessions, peak);
      main = (today ? '今天' : '这天') + '最专注的一段是 ' + fmtTime(peak.start) + '–' + fmtTime(peak.end) +
        '，连续 ' + fmtDur(peak.minutes) + (names.length ? '，主要来自 ' + names.join('、') : '') + '。';
    } else if (longest) {
      main = (today ? '今天' : '这天') + '记录最多的是 ' + appShort(longest.appId) + '，一段 ' +
        fmtDur(longest.end - longest.start) + (longest.title ? '（' + longest.title + '）' : '') + '。';
    } else {
      main = (today ? '今天' : '这天') + '记录了 ' + fmtDur(stats.total) + '，其中屏幕时间 ' + fmtDur(stats.screen) + '。';
    }

    var subParts = [];
    if (topCat && stats.hasData) subParts.push(topCat.name + '占了 ' + Math.round(topCat.percent) + '%');
    if (gapsMin >= 12) subParts.push('还有 ' + fmtDur(gapsMin) + '空白可以补记');
    else if (stats.hasData) subParts.push('时间线几乎没有空白');
    if (manualMin > 0) subParts.push('你补记了 ' + fmtDur(manualMin));
    var sub = stats.hasData ? subParts.slice(0, 2).join('，') + '。' : '';

    return {
      main: main,
      sub: sub,
      coverage: coverage,
      gapsMin: gapsMin,
      peak: peak,
      facts: [
        { icon: 'target', label: '时间完整度', value: coverage + '%' },
        { icon: 'clock', label: '空白时段', value: gapsMin >= 1 ? fmtShort(gapsMin) : '无' },
        { icon: 'sync', label: '跨端设备', value: (stats.deviceCount || 0) + ' 台' }
      ]
    };
  }

  function insightHTML(stats, key, insight) {
    var today = isTodayKey(key);
    return '<section class="card ins-card">' +
      '<div class="ins-head">' +
        '<span class="ins-kicker">' + icon('sparkle', 13) + (today ? '今日小结' : '当日小结') + '</span>' +
        '<a class="ins-link" href="#insights">查看洞察<span class="ins-arrow">' + icon('arrowRight', 13) + '</span></a>' +
      '</div>' +
      '<p class="ins-main">' + esc(insight.main) + '</p>' +
      (insight.sub ? '<p class="ins-sub">' + esc(insight.sub) + '</p>' : '') +
      '<div class="ins-facts">' +
        insight.facts.map(function (f) {
          return '<span class="ins-fact"><span class="ins-fact-label">' + icon(f.icon, 12) + f.label + '</span><b class="ins-fact-value num">' + esc(f.value) + '</b></span>';
        }).join('') +
      '</div>' +
    '</section>';
  }

  /* ------------------------------------------------------------------ *
   * 渲染
   * ------------------------------------------------------------------ */

  function paint(container, opts) {
    opts = opts || {};
    if (!container) return;

    var key = currentKey();
    var stats = TT.getDayStats(key);
    var now = effectiveNow(key);
    var items = buildItems(stats, key, now);
    var ctx = {
      key: key,
      date: D.parseKey(key),
      stats: stats,
      now: now,
      isToday: isTodayKey(key),
      items: items
    };
    var insight = buildInsight(stats, key, now);

    var oldScroller = container.querySelector('#tl-scroll');
    var oldScroll = oldScroller ? oldScroller.scrollTop : null;

    container.innerHTML = '<div class="today">' +
      daybarHTML(ctx) +
      '<div class="today-grid">' +
        '<div class="today-main">' + timelineHTML(ctx) + '</div>' +
        '<aside class="today-rail">' + liveCardHTML() + overviewHTML(stats, key) + insightHTML(stats, key, insight) + '</aside>' +
      '</div>' +
    '</div>';

    var scroller = container.querySelector('#tl-scroll');
    if (scroller) {
      if (oldScroll != null && opts.keepScroll !== false) {
        scroller.scrollTop = oldScroll;
      } else if (ctx.isToday && opts.autoScroll !== false) {
        var nowEl = scroller.querySelector('.tl-row--now');
        var list = scroller.querySelector('.tl-list');
        if (nowEl && list) {
          var focus = (root.innerWidth || 1440) <= 860 ? 0.68 : 0.54;
          var target = nowEl.offsetTop - scroller.clientHeight * focus;
          var snap = 0;
          var rowEls = list.querySelectorAll('.tl-row');
          for (var ri = 0; ri < rowEls.length; ri++) {
            var top = rowEls[ri].offsetTop;
            if (top <= target + 1) snap = top; else break;
          }
          scroller.scrollTop = Math.max(0, list.offsetTop + snap - 2);
        }
      }
    }

    if (state.pendingFlash) flashRow(container, state.pendingFlash);
    if (TT.ui && TT.ui.updateTopbar) TT.ui.updateTopbar();
  }

  function repaint(opts) {
    if (TT.state.view !== 'today' || !state.container || !state.container.isConnected) return;
    paint(state.container, opts || { keepScroll: true });
  }

  function flashRow(container, sessionId) {
    var scroller = container.querySelector('#tl-scroll');
    if (!scroller) { state.pendingFlash = null; return; }
    var rows = scroller.querySelectorAll('.tl-row[data-sid]');
    var row = null;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].getAttribute('data-sid') === sessionId) { row = rows[i]; break; }
    }
    state.pendingFlash = null;
    if (!row) return;
    scroller.scrollTop = Math.max(0, row.offsetTop - scroller.clientHeight * 0.45);
    row.classList.add('is-new');
    setTimeout(function () { row.classList.remove('is-new'); }, 2600);
  }

  /* ------------------------------------------------------------------ *
   * 交互：日期
   * ------------------------------------------------------------------ */

  function selectDate(date) {
    if (!(date instanceof Date) || isNaN(date.getTime())) return;
    var next = D.startOfDay(date);
    if (next > TT.today) {
      TT.ui.toast('未来日期还没有记录，先专注今天吧', { icon: 'info' });
      return;
    }
    TT.state.todayDate = next;
    paint(state.container, { keepScroll: false, autoScroll: D.sameDay(next, TT.today) });
    TT.ui.updateTopbar();
  }

  function stepWeek(dir) {
    var next = D.addDays(currentDateObj(), dir * 7);
    if (next > TT.today) return;
    selectDate(next);
  }

  /* ------------------------------------------------------------------ *
   * 实时采集演示
   * ------------------------------------------------------------------ */

  function nextLiveSegment() {
    var live = state.live;
    var tpl = LIVE_SEGMENTS[live.segmentIndex % LIVE_SEGMENTS.length];
    live.segmentIndex += 1;
    var app = TT.APP[tpl.appId];
    live.segment = {
      appId: tpl.appId,
      device: tpl.device,
      title: tpl.title || (app ? app.titles[0] : '实时记录'),
      category: app ? app.cat : 'work',
      since: live.demoNow,
      duration: 3 + (live.segmentIndex % 4)
    };
  }

  function tickLive() {
    var live = state.live;
    if (!live.running) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (live.demoNow >= DAY_END - 1) {
      live.running = false;
      live.paused = true;
      clearInterval(live.timer);
      live.timer = null;
      repaint();
      TT.ui.toast('模拟已经走到一天结束', { icon: 'info' });
      return;
    }
    if (!live.segment || live.demoNow - live.segment.since >= live.segment.duration) nextLiveSegment();
    var seg = live.segment;
    TT.addLiveSession({
      appId: seg.appId,
      device: seg.device,
      start: live.demoNow,
      end: Math.min(live.demoNow + 1, DAY_END),
      title: seg.title,
      category: seg.category
    });
    live.demoNow += 1;
    live.count += 1;
    repaint();
  }

  function startLive() {
    var live = state.live;
    if (live.running) return;
    if (live.demoNow >= DAY_END - 1) {
      TT.ui.toast('已经到一天的末尾，刷新后再试', { icon: 'info' });
      return;
    }
    if (!live.segment) nextLiveSegment();
    live.running = true;
    live.paused = false;
    clearInterval(live.timer);
    live.timer = setInterval(tickLive, 1500);
    TT.ui.toast('开始模拟实时记录', { icon: 'bolt' });
    repaint();
  }

  function pauseLive() {
    var live = state.live;
    if (!live.running) return;
    live.running = false;
    live.paused = true;
    clearInterval(live.timer);
    live.timer = null;
    TT.ui.toast('模拟已暂停', { icon: 'pause' });
    repaint();
  }

  function resumeLive() {
    var live = state.live;
    if (live.running) return;
    live.running = true;
    live.paused = false;
    clearInterval(live.timer);
    live.timer = setInterval(tickLive, 1500);
    TT.ui.toast('继续模拟实时记录', { icon: 'play' });
    repaint();
  }

  function clearLive() {
    var live = state.live;
    live.running = false;
    live.paused = false;
    clearInterval(live.timer);
    live.timer = null;
    live.demoNow = TT.nowMin;
    live.count = 0;
    live.segment = null;
    live.segmentIndex = 0;
    TT.clearLiveSessions();
    TT.ui.toast('已清除实时演示记录', { icon: 'check' });
    repaint();
  }

  /* ------------------------------------------------------------------ *
   * 弹层：补记
   * ------------------------------------------------------------------ */

  function guessEntryRange(key) {
    var stats = TT.getDayStats(key);
    var gaps = stats.gaps.slice().sort(function (a, b) { return b.minutes - a.minutes; });
    if (gaps.length) {
      var g = gaps[0];
      var start = g.start;
      var end = g.end - g.start > 90 ? g.start + 90 : g.end;
      return { start: start, end: end };
    }
    var limit = isTodayKey(key) ? Math.max(DAY_START, TT.nowMin - 1) : DAY_END - 1;
    var endMin = clampToInput(limit);
    return { start: Math.max(0, endMin - 45), end: endMin };
  }

  function catChipsHTML(activeId) {
    return CATS.map(function (c) {
      return '<button type="button" class="cat-chip' + (c.id === activeId ? ' active' : '') + '" data-cat="' + c.id + '" ' +
        'style="--cat:' + c.color + ';--cat-soft:' + c.soft + '" aria-pressed="' + (c.id === activeId ? 'true' : 'false') + '">' +
        '<span class="dot" style="--dot-color:' + c.color + '"></span>' + c.name + '</button>';
    }).join('');
  }

  function openManualEntry(date, preset) {
    var dateObj;
    if (date instanceof Date) dateObj = D.startOfDay(date);
    else if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) dateObj = D.parseKey(date);
    else dateObj = currentDateObj();

    var key = D.keyOf(dateObj);
    if (key > TT.todayKey) {
      TT.ui.toast('未来日期还不能补记', { icon: 'info' });
      return;
    }

    var stats = TT.getDayStats(key);
    preset = preset || {};
    var start;
    var end;
    if (preset.start != null && preset.end != null) {
      start = clampToInput(preset.start);
      end = clampToInput(preset.end);
      if (end <= start) end = clampToInput(start + 30);
    } else {
      var guess = guessEntryRange(key);
      start = clampToInput(guess.start);
      end = clampToInput(guess.end);
    }

    var selectedCat = preset.category || 'life';

    TT.ui.modal({
      title: '补记时间',
      size: 'wide',
      kicker: '<span class="me-kicker">' + icon('edit', 13) + '手动补记</span>',
      subtitle: esc(stats.dateLabel) + ' · 自动记录之间的空白，由你补上意义。',
      dismissible: true,
      content: '<div class="me-form">' +
        '<div class="me-grid">' +
          '<div class="field">' +
            '<label class="field-label" for="me-date">日期 <span class="req">*</span></label>' +
            '<input class="input me-input" type="date" id="me-date" value="' + key + '" max="' + TT.todayKey + '">' +
          '</div>' +
          '<div class="field">' +
            '<label class="field-label">时间段 <span class="req">*</span></label>' +
            '<div class="me-time">' +
              '<span class="time-input-wrap">' + icon('clock', 14) + '<input class="input me-input" type="time" id="me-start" value="' + fmtTime(start) + '" step="60" aria-label="开始时间"></span>' +
              '<span class="me-dash">–</span>' +
              '<span class="time-input-wrap">' + icon('clock', 14) + '<input class="input me-input" type="time" id="me-end" value="' + fmtTime(end) + '" step="60" aria-label="结束时间"></span>' +
            '</div>' +
          '</div>' +
          '<div class="field me-full">' +
            '<label class="field-label" for="me-title">在做什么 <span class="req">*</span></label>' +
            '<input class="input me-input" id="me-title" type="text" maxlength="40" autofocus placeholder="通勤、午饭、和团队开会…">' +
            '<span class="field-hint">一句话就够，之后可以随时修改。</span>' +
          '</div>' +
          '<div class="field me-full">' +
            '<span class="field-label">分类</span>' +
            '<div class="chip-row me-chips" id="me-cats">' + catChipsHTML(selectedCat) + '</div>' +
          '</div>' +
          '<div class="field me-full">' +
            '<label class="field-label" for="me-note">备注 <span class="muted">（可选）</span></label>' +
            '<textarea class="textarea me-input" id="me-note" rows="2" placeholder="补充一点细节，比如和谁、在哪里…"></textarea>' +
          '</div>' +
        '</div>' +
        '<div class="form-error me-error" id="me-error" hidden>' + icon('warning', 14) + '<span></span></div>' +
      '</div>',
      actions: [
        { label: '取消', variant: 'ghost' },
        { label: '保存补记', variant: 'primary', icon: 'check', onClick: function (ctx) { return saveManualEntry(ctx); } }
      ],
      footLeft: '<span class="me-foot-hint">' + icon('info', 13) + '补记会立即出现在时间线与洞察里</span>',
      onMount: function (ctx) {
        ctx.el.querySelectorAll('#me-cats .cat-chip').forEach(function (btn) {
          btn.addEventListener('click', function () {
            selectedCat = btn.getAttribute('data-cat');
            ctx.el.querySelectorAll('#me-cats .cat-chip').forEach(function (b) {
              var on = b === btn;
              b.classList.toggle('active', on);
              b.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
          });
        });
        ctx.el.querySelectorAll('.me-input').forEach(function (input) {
          input.addEventListener('input', function () { hideManualError(ctx); });
        });
      }
    });
  }

  function hideManualError(ctx) {
    var err = ctx.el.querySelector('#me-error');
    if (!err) return;
    err.hidden = true;
    err.classList.remove('is-shake');
  }

  function showManualError(ctx, message) {
    var err = ctx.el.querySelector('#me-error');
    if (!err) return;
    err.hidden = false;
    var span = err.querySelector('span');
    if (span) span.textContent = message;
    err.classList.remove('is-shake');
    void err.offsetWidth;
    err.classList.add('is-shake');
  }

  function saveManualEntry(ctx) {
    var el = ctx.el;
    hideManualError(ctx);
    var dateKey = el.querySelector('#me-date').value;
    var start = parseTimeValue(el.querySelector('#me-start').value);
    var end = parseTimeValue(el.querySelector('#me-end').value);
    var title = el.querySelector('#me-title').value.trim();
    var note = el.querySelector('#me-note').value.trim();
    var catBtn = el.querySelector('#me-cats .cat-chip.active');
    var category = catBtn ? catBtn.getAttribute('data-cat') : 'life';

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      showManualError(ctx, '请选择日期');
      return false;
    }
    if (dateKey > TT.todayKey) {
      showManualError(ctx, '不能给未来时间补记');
      return false;
    }
    if (start == null || end == null) {
      showManualError(ctx, '请填写完整的开始和结束时间');
      return false;
    }
    if (end <= start) {
      showManualError(ctx, '结束时间需要晚于开始时间');
      return false;
    }
    if (!title) {
      showManualError(ctx, '写一句「在做什么」吧');
      var titleInput = el.querySelector('#me-title');
      if (titleInput) titleInput.focus();
      return false;
    }

    state.suppress = true;
    var result = TT.addManualEntry({
      dateKey: dateKey,
      start: start,
      end: end,
      title: title,
      category: category,
      note: note,
      device: 'macbook'
    });
    state.suppress = false;

    if (!result || result.ok === false) {
      showManualError(ctx, (result && result.error) || '保存失败，请稍后再试');
      return false;
    }

    if (dateKey !== currentKey()) TT.state.todayDate = D.parseKey(dateKey);
    state.pendingFlash = result.entry.id;
    repaint({ keepScroll: true });
    TT.ui.toast('已补记 ' + fmtDur(end - start), { icon: 'check' });
    return true;
  }

  /* ------------------------------------------------------------------ *
   * 弹层：会话详情
   * ------------------------------------------------------------------ */

  function findSession(id) {
    var sessions = TT.getSessions(currentKey());
    for (var i = 0; i < sessions.length; i++) if (sessions[i].id === id) return sessions[i];
    return null;
  }

  function openSessionDetail(id) {
    var session = findSession(id);
    if (!session) {
      TT.ui.toast('这条记录已经不存在了', { icon: 'info' });
      repaint();
      return;
    }

    var cat = CAT[session.category] || CAT.life;
    var dev = DEVICE[session.device] || DEVICE.macbook;
    var stats = TT.getDayStats(currentKey());
    var appLabel = session.source === 'manual' ? '补记' : appShort(session.appId);
    var duration = session.end - session.start;
    var isManual = session.source === 'manual';
    var isLive = !!session.live;
    var hasCats = !isLive;
    var titleText = session.title || (TT.APP[session.appId] ? TT.APP[session.appId].name : '记录');

    var chips = hasCats ? '<div class="td-section">' +
      '<div class="field-label">修改分类</div>' +
      '<div class="chip-row td-chips" id="td-cats">' + catChipsHTML(session.category) + '</div>' +
      '<div class="field-hint">分类会同时更新今日概览与洞察报告。</div>' +
    '</div>' : '';

    var noteHTML = session.note
      ? '<div class="td-note">' + icon(session.isMedia ? 'play' : 'edit', 14) + '<span>' + esc(session.note) + '</span></div>'
      : '';

    var focusHTML = '';
    if (!isManual && !isLive && !session.isMedia && typeof session.focus === 'number' && session.focus > 0) {
      var pct = Math.round(session.focus * 100);
      focusHTML = '<div class="td-focus">' +
        '<div class="td-focus-top"><span>专注度</span><b class="num">' + pct + '%</b></div>' +
        '<div class="progress"><i style="width:' + pct + '%;--bar-color:var(--green)"></i></div>' +
      '</div>';
    }

    var liveNote = isLive
      ? '<div class="td-note td-note-live">' + icon('bolt', 14) + '<span>这是「模拟实时记录」产生的演示数据，只保存在当前页面，刷新后消失。</span></div>'
      : '';

    var actions;
    if (isLive) {
      actions = [{ label: '完成', variant: 'primary' }];
    } else if (isManual) {
      actions = [
        { label: '删除这条补记', variant: 'danger', icon: 'trash', onClick: function () { confirmDeleteManual(session); return false; } },
        { label: '完成', variant: 'primary' }
      ];
    } else {
      actions = [
        { label: '忽略这条记录', variant: 'danger', icon: 'trash', onClick: function () { confirmHideSession(session); return false; } },
        { label: '完成', variant: 'primary' }
      ];
    }

    TT.ui.modal({
      title: esc(appLabel),
      subtitle: esc(stats.dateLabel + ' · ' + fmtTime(session.start) + ' – ' + fmtEnd(session.end)),
      kicker: '<span class="td-kicker"><span class="dot" style="--dot-color:' + cat.color + '"></span>' + cat.name + ' · ' + sourceLabel(session) + '</span>',
      content: '<div class="td">' +
        '<div class="td-hero">' +
          '<span class="td-mark">' + markHTML(session, 46) + '</span>' +
          '<span class="td-hero-text">' +
            '<span class="td-app">' + esc(TT.APP[session.appId] ? TT.APP[session.appId].name : appLabel) + '</span>' +
            '<span class="td-title">' + esc(titleText) + '</span>' +
          '</span>' +
          '<span class="td-cat-pill" style="--cat:' + cat.color + '"><span class="dot" style="--dot-color:' + cat.color + '"></span>' + cat.name + '</span>' +
        '</div>' +
        '<div class="td-grid">' +
          '<div class="td-cell"><span class="td-k">' + icon('clock', 12) + '时间</span><span class="td-v num">' + fmtTime(session.start) + ' – ' + fmtEnd(session.end) + '</span></div>' +
          '<div class="td-cell"><span class="td-k">' + icon('focus', 12) + '时长</span><span class="td-v num">' + fmtDur(duration) + '</span></div>' +
          '<div class="td-cell"><span class="td-k">' + deviceIcon(dev.kind, 12) + '设备</span><span class="td-v">' + esc(dev.name) + '</span></div>' +
          '<div class="td-cell"><span class="td-k">' + icon('sync', 12) + '来源</span><span class="td-v">' + sourceLabel(session) + '</span></div>' +
        '</div>' +
        focusHTML + noteHTML + liveNote + chips +
      '</div>',
      actions: actions,
      footLeft: isLive
        ? '<span class="td-foot-hint">刷新页面即可清空演示记录</span>'
        : session.source === 'health'
          ? '<span class="td-foot-hint">' + icon('shield', 13) + '来自 Apple 健康 · 仅保存在本机</span>'
          : isManual
            ? '<span class="td-foot-hint">' + icon('shield', 13) + '补记内容只保存在本地浏览器</span>'
            : '<span class="td-foot-hint">' + icon('shield', 13) + '只记录应用与窗口标题</span>',
      onMount: function (ctx) {
        var wrap = ctx.el.querySelector('#td-cats');
        if (!wrap) return;
        wrap.querySelectorAll('.cat-chip').forEach(function (btn) {
          btn.addEventListener('click', function () {
            changeSessionCategory(session, btn.getAttribute('data-cat'));
          });
        });
      }
    });
  }

  function changeSessionCategory(session, category) {
    if (!CAT[category] || category === session.category) {
      TT.ui.closeModal();
      return;
    }
    state.suppress = true;
    var result = session.source === 'manual'
      ? TT.updateManualEntry(session.id, { category: category })
      : TT.setSessionCategory(session.id, category);
    state.suppress = false;

    if (!result || result.ok === false) {
      TT.ui.toast((result && result.error) || '分类修改失败', { icon: 'warning' });
      return;
    }
    state.pendingFlash = session.id;
    TT.ui.closeModal();
    repaint({ keepScroll: true });
    TT.ui.toast('已改为「' + CAT[category].name + '」', { icon: 'check' });
  }

  function confirmHideSession(session) {
    TT.ui.confirm({
      title: '忽略这条自动记录？',
      message: '忽略后它不会出现在时间线与统计里，原本的时间会变成空白时段，可以再手动补记。',
      confirmText: '忽略记录',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      state.suppress = true;
      TT.hideSession(session.id);
      state.suppress = false;
      repaint({ keepScroll: true });
      TT.ui.toast('已忽略这条自动记录', { icon: 'check' });
    });
  }

  function confirmDeleteManual(session) {
    TT.ui.confirm({
      title: '删除这条补记？',
      message: '删除后这段时间会变回空白，并且不会出现在洞察统计里。',
      confirmText: '删除补记',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      state.suppress = true;
      TT.deleteManualEntry(session.id);
      state.suppress = false;
      repaint({ keepScroll: true });
      TT.ui.toast('已删除这条补记', { icon: 'check' });
    });
  }

  /* ------------------------------------------------------------------ *
   * 事件绑定
   * ------------------------------------------------------------------ */

  function bindOnce(container) {
    if (!container || container.__todayBound) return;
    container.__todayBound = true;

    container.addEventListener('click', function (e) {
      var target = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
      if (!target || !container.contains(target)) return;
      var act = target.getAttribute('data-act');

      switch (act) {
        case 'prev-week': stepWeek(-1); break;
        case 'next-week': stepWeek(1); break;
        case 'today':
          TT.ui.toast('已回到今天', { icon: 'check' });
          selectDate(TT.today);
          break;
        case 'pick-date':
          selectDate(D.parseKey(target.getAttribute('data-date')));
          break;
        case 'open-manual':
          openManualEntry(currentDateObj());
          break;
        case 'gap':
          openManualEntry(currentDateObj(), {
            start: Number(target.getAttribute('data-start')),
            end: Number(target.getAttribute('data-end'))
          });
          break;
        case 'session':
          openSessionDetail(target.getAttribute('data-sid'));
          break;
        case 'live-start': startLive(); break;
        case 'live-pause': pauseLive(); break;
        case 'live-resume': resumeLive(); break;
        case 'live-clear': clearLive(); break;
        case 'ribbon': jumpFromRibbon(e, target); break;
      }
    });

    container.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var target = e.target && e.target.closest ? e.target.closest('[data-act="ribbon"]') : null;
      if (!target) return;
      e.preventDefault();
      var scroller = container.querySelector('#tl-scroll');
      if (!scroller) return;
      scroller.scrollTop = 0;
      TT.ui.toast('已跳到时间线开头', { icon: 'clock' });
    });
  }

  function jumpFromRibbon(event, ribbon) {
    var rect = ribbon.getBoundingClientRect();
    if (!rect.width) return;
    var pct = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    var minute = DAY_START + pct * WINDOW;
    var scroller = state.container && state.container.querySelector('#tl-scroll');
    if (!scroller) return;

    var rows = scroller.querySelectorAll('.tl-row[data-start]');
    var best = null;
    var bestDistance = Infinity;
    var row = null;
    for (var i = 0; i < rows.length; i++) {
      var start = Number(rows[i].getAttribute('data-start'));
      var end = Number(rows[i].getAttribute('data-end'));
      if (minute >= start && minute < end) { row = rows[i]; break; }
      var dist = Math.min(Math.abs(minute - start), Math.abs(minute - end));
      if (dist < bestDistance) { bestDistance = dist; best = rows[i]; }
    }
    var target = row || best;
    if (!target) {
      TT.ui.toast('这个时段还没有记录', { icon: 'info' });
      return;
    }
    scroller.scrollTo({ top: Math.max(0, target.offsetTop - scroller.clientHeight * 0.45), behavior: 'smooth' });
    target.classList.add('is-jump');
    setTimeout(function () { target.classList.remove('is-jump'); }, 1300);
  }

  /* ------------------------------------------------------------------ *
   * 对外入口
   * ------------------------------------------------------------------ */

  TT.views = TT.views || {};
  TT.views.today = {
    render: function (container) {
      state.container = container;
      bindOnce(container);
      if (state.live.timer && !state.live.running) {
        clearInterval(state.live.timer);
        state.live.timer = null;
      }
      paint(container, { autoScroll: true });
    },
    openManualEntry: openManualEntry,
    openSessionDetail: openSessionDetail,
    debug: {
      state: state,
      repaint: repaint,
      paint: paint,
      tick: tickLive,
      startLive: startLive,
      clearLive: clearLive
    }
  };

  TT.on('data:changed', function () {
    if (state.suppress) return;
    repaint({ keepScroll: true });
  });
})(typeof window !== 'undefined' ? window : globalThis);
