/*!
 * 时迹 · 洞察页
 * insights.js — 日 / 周 / 月 / 年时间报告
 *
 * 依赖：TT（data.js）、TT.icons（icons.js）、TT.charts（charts.js）
 * 状态：TT.state.insightPeriod（'day'|'week'|'month'|'year'，默认 week）
 *       TT.state.insightAnchor（Date）
 */
(function (root) {
  'use strict';
  var TT = root.TT;
  if (!TT) return;

  var icon = TT.icons.icon;
  var esc = TT.u.escape;
  var pad = TT.u.pad;
  var fmtC = TT.u.fmtDurCompact;
  var fmtD = TT.u.fmtDur;
  var fmtT = TT.u.fmtTime;
  var charts = TT.charts;

  var PERIODS = [
    { id: 'day', label: '日', name: '日报告', back: '回到今天', prev: '较前一日', prevCur: '较昨日同期' },
    { id: 'week', label: '周', name: '周报告', back: '回到本周', prev: '较上一周', prevCur: '较上周同期' },
    { id: 'month', label: '月', name: '月报告', back: '回到本月', prev: '较上个月', prevCur: '较上月同期' },
    { id: 'year', label: '年', name: '年报告', back: '回到今年', prev: '较去年', prevCur: '较去年同期' }
  ];
  var PERIOD_MAP = {};
  PERIODS.forEach(function (p) { PERIOD_MAP[p.id] = p; });
  var CAT_ORDER = ['sleep', 'work', 'study', 'communicate', 'leisure', 'life', 'rest'];
  var EARLIEST = new Date(2025, 0, 1);

  var statsCache = {};
  var viewEl = null;
  var pendingFocus = null;
  var urlApplied = false;
  // 月视图：当月还没过 7 天时，进入月视图默认先看上一个完整月份。
  var monthAutoSkipped = false;
  var params = readParams();

  function readParams() {
    try { return new URLSearchParams(root.location.search); } catch (e) { return null; }
  }

  // 调试 / 截图用：?theme=dark&period=month&anchor=2026-10
  // theme 必须在 app.js 读取 TT.settings 之前写入，因此放在模块加载阶段。
  if (params) {
    var themeParam = params.get('theme');
    if (themeParam === 'dark' || themeParam === 'light') TT.settings.theme = themeParam;
  }

  /* ------------------------------------------------------------------ *
   * 基础工具
   * ------------------------------------------------------------------ */

  function splitMinutes(min) {
    min = Math.round(min || 0);
    return { h: Math.floor(min / 60), m: min % 60 };
  }

  function pctOf(part, total) {
    return total ? Math.round(part / total * 1000) / 10 : 0;
  }

  // 「活跃应用」不把睡眠自动记录算作 App 使用，与排行卡保持同一口径。
  function activeAppCount(totals) {
    if (!totals || !totals.appTotals) return 0;
    return totals.appTotals.filter(function (a) { return a.category !== 'sleep' && a.id !== 'health'; }).length;
  }

  function average(list) {
    if (!list.length) return 0;
    var total = list.reduce(function (acc, x) { return acc + x; }, 0);
    return Math.round(total / list.length);
  }

  function deviceIconName(kind) {
    return kind === 'laptop' ? 'laptop' : kind === 'phone' ? 'phone' :
      kind === 'tablet' ? 'tablet' : 'desktop';
  }

  function catMeta(id) {
    return TT.CAT[id] || { name: id, color: '#8D93A6' };
  }

  function toDate(value) {
    if (value instanceof Date && !isNaN(value.getTime())) {
      return new Date(value.getFullYear(), value.getMonth(), value.getDate());
    }
    if (typeof value === 'string') {
      var m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(value);
      if (m) return new Date(Number(m[1]), Number(m[2]) - 1, m[3] ? Number(m[3]) : 15);
      var parsed = new Date(value);
      if (!isNaN(parsed.getTime())) return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
    }
    return new Date(TT.today);
  }

  function normalizeAnchor() {
    var d = toDate(TT.state.insightAnchor);
    if (d > TT.today) d = new Date(TT.today);
    TT.state.insightAnchor = d;
    return d;
  }

  function applyUrlOnce() {
    if (urlApplied) return;
    urlApplied = true;
    if (!params) return;
    var p = params.get('period');
    if (p && PERIOD_MAP[p]) TT.state.insightPeriod = p;
    var a = params.get('anchor');
    if (a) TT.state.insightAnchor = a;
    if (params.get('full') === '1') monthAutoSkipped = true;
  }

  function cacheKey(period, anchor) {
    var d = anchor;
    if (period === 'week') d = TT.date.startOfWeek(d);
    else if (period === 'month') d = new Date(d.getFullYear(), d.getMonth(), 1);
    else if (period === 'year') d = new Date(d.getFullYear(), 0, 1);
    return period + '|' + TT.date.keyOf(d);
  }

  function statsFor(period, anchor) {
    var key = cacheKey(period, anchor);
    if (!statsCache[key]) statsCache[key] = TT.getRangeStats(period, anchor);
    return statsCache[key];
  }

  // 上一期。当前周期只进行到一半时，按“相同进度”截取上一期，避免天然负增长。
  function comparePrev(period, stats) {
    var range = stats.range;
    var prevStats;
    try { prevStats = TT.getRangeStats(period, range.prevAnchor); }
    catch (e) { return null; }
    if (!prevStats) return null;
    if (!range.isCurrent) {
      return { totals: prevStats.totals, stats: prevStats, comparable: false };
    }
    var elapsed = period === 'day' ? 1 : Math.max(1, TT.date.daysBetween(range.start, TT.today) + 1);
    var days = prevStats.daily.slice(0, elapsed);
    var sessions = [];
    days.forEach(function (d, i) {
      var isLast = i === days.length - 1;
      d.sessions.forEach(function (s) {
        if (!isLast) { sessions.push(s); return; }
        if (s.start >= TT.nowMin) return;
        if (s.end <= TT.nowMin) { sessions.push(s); return; }
        sessions.push(Object.assign({}, s, { end: TT.nowMin }));
      });
    });
    return { totals: TT.summarize(sessions), stats: prevStats, comparable: true };
  }

  /* ------------------------------------------------------------------ *
   * 文案 / 小组件
   * ------------------------------------------------------------------ */

  function deltaHTML(cur, prev, opts) {
    opts = opts || {};
    var diff = (cur || 0) - (prev || 0);
    var abs = Math.abs(diff);
    var epsilon = opts.absolute ? 0.5 : 0.05;
    if (abs <= epsilon) return '<span class="delta flat">持平</span>';
    var up = diff > 0;
    var cls = opts.neutral ? 'flat' : up ? 'up' : 'down';
    var text;
    if (opts.absolute) text = (up ? '+' : '−') + Math.round(abs) + (opts.unit || '');
    else if (!prev) text = '新增';
    else text = (up ? '+' : '−') + (abs / Math.abs(prev) * 100).toFixed(1) + '%';
    return '<span class="delta ' + cls + '">' + icon(up ? 'arrowUp' : 'arrowDown') + text + '</span>';
  }

  function cardHead(title, sub, right, ico) {
    return '<div class="card-head ins-cardhead"><div class="ins-cardhead-text">' +
      '<h3 class="card-title">' + (ico ? icon(ico) : '') + '<span>' + esc(title) + '</span></h3>' +
      (sub ? '<p class="card-sub">' + sub + '</p>' : '') +
      '</div>' + (right ? '<div class="ins-cardhead-right">' + right + '</div>' : '') +
      '</div>';
  }

  function miniStat(label, value) {
    return '<div class="ins-ministat"><span class="ins-ministat-k">' + esc(label) + '</span>' +
      '<span class="ins-ministat-v">' + value + '</span></div>';
  }

  function devicePill(id) {
    var d = TT.DEVICE[id];
    if (!d) return '';
    return '<span class="ins-devpill" style="--device-color:' + d.color + '">' +
      '<span class="ins-devpill-ico">' + icon(deviceIconName(d.kind), 13) + '</span>' +
      esc(d.short) + '</span>';
  }

  function deviceIcons(totals) {
    var used = {};
    (totals.deviceTotals || []).forEach(function (d) { used[d.id] = d.minutes; });
    return '<div class="ins-devicons" aria-hidden="true">' + TT.DEVICES.map(function (d) {
      var on = (used[d.id] || 0) > 0;
      return '<span class="ins-devi' + (on ? ' is-on' : '') + '" style="--device-color:' + d.color +
        '" title="' + esc(d.name) + '">' + icon(deviceIconName(d.kind), 13) + '</span>';
    }).join('') + '</div>';
  }

  function miniBars(items, label) {
    var max = items.reduce(function (acc, it) { return Math.max(acc, it.value || 0); }, 0) || 1;
    var bars = items.map(function (it) {
      var h = Math.max(4, (it.value || 0) / max * 100);
      return '<i class="' + (it.highlight ? 'is-hl' : '') + '" style="height:' + h.toFixed(1) + '%"></i>';
    }).join('');
    return '<div class="ins-mini"><div class="ins-minibars" aria-hidden="true">' + bars + '</div>' +
      '<span class="ins-mini-label">' + esc(label) + '</span></div>';
  }

  // 分类变化：三个数字 + 两条细对比条，避免两条几乎等长的横条看不出差异。
  function categoryCompareHTML(info) {
    var nowPct = Math.round(info.pctCur * 10) / 10;
    var prevPct = Math.round(info.pctPrev * 10) / 10;
    var diff = Math.round(info.diff * 10) / 10;
    var up = diff >= 0;
    var flat = Math.abs(diff) < 0.05;
    var deltaCls = flat ? 'flat' : up ? 'up' : 'down';
    var deltaText = flat ? '持平' : (up ? '+' : '−') + Math.abs(diff).toFixed(1) + ' 个百分点';
    var maxPct = Math.max(nowPct, prevPct, 0.1);
    var nowW = Math.max(2, nowPct / maxPct * 100);
    var prevW = Math.max(2, prevPct / maxPct * 100);
    return '<div class="ins-catcmp">' +
      '<div class="ins-catcmp-nums">' +
      '<span class="ins-catcmp-item"><span class="ins-catcmp-k">本期</span>' +
      '<b class="ins-catcmp-v" style="color:' + info.color + '">' + nowPct.toFixed(1) + '<i>%</i></b></span>' +
      '<span class="ins-catcmp-arrow" aria-hidden="true">' + icon('arrowRight') + '</span>' +
      '<span class="ins-catcmp-item is-prev"><span class="ins-catcmp-k">' +
      (info.current ? '上期同期' : '上一期') + '</span>' +
      '<b class="ins-catcmp-v">' + prevPct.toFixed(1) + '<i>%</i></b></span>' +
      '<span class="delta ' + deltaCls + ' ins-catcmp-delta">' +
      (flat ? '' : icon(up ? 'arrowUp' : 'arrowDown')) + deltaText + '</span>' +
      '</div>' +
      '<div class="ins-catcmp-bars" aria-hidden="true">' +
      '<span class="ins-catcmp-bar is-now"><i style="width:' + nowW.toFixed(1) +
      '%;--c:' + info.color + '"></i></span>' +
      '<span class="ins-catcmp-bar is-prev"><i style="width:' + prevW.toFixed(1) +
      '%;--c:' + info.color + '"></i></span>' +
      '</div>' +
      '<span class="ins-catcmp-note">' + (info.note || '按全部记录时长计算') + '</span>' +
      '</div>';
  }

  function focusTimeline(session) {
    var left = session.start / 1440 * 100;
    var width = (session.end - session.start) / 1440 * 100;
    return '<div class="ins-timeline" aria-hidden="true">' +
      '<span class="ins-timeline-bar" style="left:' + left.toFixed(2) + '%;width:' + width.toFixed(2) + '%"></span>' +
      '</div>' +
      '<div class="ins-timeline-meta"><span>' + fmtT(session.start) + ' – ' + fmtT(session.end) + '</span>' +
      '<span>' + fmtC(session.end - session.start) + '</span></div>';
  }

  function gapTrack(day, isToday) {
    var limit = isToday ? Math.min(TT.nowMin, 1440) : 1440;
    if (limit <= 0) limit = 1440;
    var marks = (day.gaps || []).map(function (g) {
      return '<i style="left:' + (g.start / limit * 100).toFixed(2) + '%;width:' +
        (g.minutes / limit * 100).toFixed(2) + '%"></i>';
    }).join('');
    return '<div class="ins-gaptrack" aria-hidden="true">' + marks + '</div>' +
      '<div class="ins-timeline-meta"><span>00:00</span><span>' + fmtC(day.total) + '</span><span>' +
      (isToday ? fmtT(TT.nowMin) : '24:00') + '</span></div>';
  }

  /* ------------------------------------------------------------------ *
   * 顶部控制条
   * ------------------------------------------------------------------ */

  function canPrev(period, range) {
    var prev = TT.getRange(period, range.prevAnchor);
    return prev.start >= EARLIEST;
  }

  function toolbarHTML(period, stats) {
    var range = stats.range;
    var p = PERIOD_MAP[period];
    var segs = PERIODS.map(function (x) {
      var on = x.id === period;
      return '<button type="button" class="seg-btn' + (on ? ' active' : '') + '" data-period="' +
        x.id + '" aria-pressed="' + on + '">' + x.label + '</button>';
    }).join('');

    var sub;
    if (period === 'day') {
      var d = stats.daily[0];
      sub = d.hasData
        ? d.dateLabel + ' · ' + stats.totals.sessionCount + ' 段记录 · ' + activeAppCount(stats.totals) + ' 个应用'
        : '还没有记录';
    } else {
      sub = stats.activeDays + ' / ' + range.dayCount + ' 天有记录';
    }
    if (range.isCurrent) sub += ' · 数据截至 ' + fmtT(TT.nowMin);

    var prevOK = canPrev(period, range);
    var status = range.isCurrent
      ? '<span class="ins-live"><span class="live-dot"></span>进行中</span>'
      : '<span class="pill">已结束</span>';
    var back = !range.isCurrent
      ? '<button type="button" class="btn btn-sm btn-soft ins-back" data-back>' + p.back + '</button>'
      : '<span class="pill accent ins-current-pill">' + icon('check') + '本期</span>';

    return '<div class="ins-toolbar">' +
      '<div class="ins-toolbar-left">' +
      '<div class="segmented ins-seg" role="group" aria-label="切换周期">' + segs + '</div>' +
      status +
      '</div>' +
      '<div class="ins-toolbar-right">' +
      '<button type="button" class="ins-step" data-step="-1" aria-label="上一期"' +
      (prevOK ? '' : ' disabled') + '>' + icon('chevronLeft') + '</button>' +
      '<div class="ins-range" aria-live="polite">' +
      '<span class="ins-range-kicker">' + esc(p.name) + '</span>' +
      '<span class="ins-range-label">' + esc(range.label) + '</span>' +
      '<span class="ins-range-sub">' + esc(sub) + '</span>' +
      '</div>' +
      '<button type="button" class="ins-step" data-step="1" aria-label="下一期"' +
      (range.canNext ? '' : ' disabled') + '>' + icon('chevronRight') + '</button>' +
      back +
      '</div></div>';
  }

  /* ------------------------------------------------------------------ *
   * 概览
   * ------------------------------------------------------------------ */

  function heroKicker(period, isCurrent) {
    if (period === 'day') return isCurrent ? '今日概览' : '当日概览';
    if (period === 'week') return isCurrent ? '本周概览' : '周概览';
    if (period === 'month') return isCurrent ? '本月概览' : '月概览';
    return isCurrent ? '本年概览' : '年度概览';
  }

  function heroHTML(period, stats, prev) {
    var totals = stats.totals;
    var range = stats.range;
    var p = PERIOD_MAP[period];
    var dur = splitMinutes(totals.total);
    var prevTotals = prev ? prev.totals : { total: 0, focus: 0, screen: 0, appCount: 0, deviceCount: 0 };
    var cmpLabel = range.isCurrent ? p.prevCur : p.prev;
    var activeApps = activeAppCount(totals);
    var prevActiveApps = activeAppCount(prevTotals);
    var activeText = period === 'day'
      ? (stats.activeDays ? totals.sessionCount + ' 段记录 · ' + activeApps + ' 个应用' : '还没有记录')
      : stats.activeDays + ' / ' + range.dayCount + ' 天有记录';
    var compareMax = Math.max(totals.total, prevTotals.total, 1);
    var thisW = totals.total ? Math.max(3, totals.total / compareMax * 100) : 0;
    var prevW = prevTotals.total ? Math.max(3, prevTotals.total / compareMax * 100) : 0;
    var autoPct = totals.total ? (totals.auto / totals.total * 100) : 0;
    var focusPct = totals.total ? Math.round(totals.focus / totals.total * 100) : 0;

    var metrics =
      '<div class="ins-metric">' +
      '<div class="ins-metric-label">' + icon('focus') + '<span>专注时长</span></div>' +
      '<div class="ins-metric-value">' + fmtC(totals.focus) + '</div>' +
      '<div class="ins-metric-foot">' + deltaHTML(totals.focus, prevTotals.focus) +
      '<span class="ins-metric-sub">占记录 ' + focusPct + '%</span></div></div>' +
      '<div class="ins-metric">' +
      '<div class="ins-metric-label">' + icon('laptop') + '<span>屏幕时间</span></div>' +
      '<div class="ins-metric-value">' + fmtC(totals.screen) + '</div>' +
      '<div class="ins-metric-foot">' + deltaHTML(totals.screen, prevTotals.screen, { neutral: true }) +
      '<span class="ins-metric-sub">不含睡眠</span></div></div>' +
      '<div class="ins-metric">' +
      '<div class="ins-metric-label">' + icon('insights') + '<span>活跃应用</span></div>' +
      '<div class="ins-metric-value">' + activeApps + '<span class="unit">个</span></div>' +
      '<div class="ins-metric-foot">' + deltaHTML(activeApps, prevActiveApps, { absolute: true, unit: ' 个' }) +
      '<span class="ins-metric-sub">本期使用</span></div></div>' +
      '<div class="ins-metric">' +
      '<div class="ins-metric-label">' + icon('devices') + '<span>跨端设备</span></div>' +
      '<div class="ins-metric-value">' + totals.deviceCount + '<span class="unit">/ 4 台</span></div>' +
      '<div class="ins-metric-foot">' + deltaHTML(totals.deviceCount, prevTotals.deviceCount, { absolute: true, unit: ' 台' }) +
      '<span class="ins-metric-sub">全部已连接</span></div>' + deviceIcons(totals) + '</div>';

    return '<section class="card ins-hero">' +
      '<div class="ins-hero-main">' +
      '<div class="ins-hero-top">' +
      '<span class="ins-kicker">' + icon('sparkle') + heroKicker(period, range.isCurrent) + '</span>' +
      (range.isCurrent
        ? '<span class="ins-hero-status"><span class="live-dot"></span>进行中 · 截至 ' + fmtT(TT.nowMin) + '</span>'
        : '<span class="ins-hero-status is-done">已结束</span>') +
      '</div>' +
      '<div class="ins-hero-label">记录总时长</div>' +
      '<div class="ins-hero-value"><b>' + dur.h + '</b><i>h</i><b>' + pad(dur.m) + '</b><i>m</i></div>' +
      '<div class="ins-hero-meta">' + deltaHTML(totals.total, prevTotals.total) +
      '<span class="ins-meta-text" title="当前周期尚未结束时，与上一期的相同进度对比">' + esc(cmpLabel) + '</span>' +
      '<span class="ins-meta-sep"></span>' +
      '<span class="ins-meta-text">' + esc(activeText) + '</span>' +
      '</div>' +
      '<div class="ins-compare">' +
      '<div class="ins-cmp-row"><span class="ins-cmp-label">本期</span>' +
      '<span class="ins-cmp-track"><i class="is-now" style="width:' + thisW.toFixed(1) + '%"></i></span>' +
      '<span class="ins-cmp-val">' + fmtC(totals.total) + '</span></div>' +
      '<div class="ins-cmp-row is-prev"><span class="ins-cmp-label">' +
      (range.isCurrent ? '上期同期' : '上一期') + '</span>' +
      '<span class="ins-cmp-track"><i style="width:' + prevW.toFixed(1) + '%"></i></span>' +
      '<span class="ins-cmp-val">' + fmtC(prevTotals.total) + '</span></div>' +
      '</div>' +
      '<div class="ins-hero-foot">' + icon('bolt') + '<span>自动记录 ' + autoPct.toFixed(1) + '%' +
      (totals.manual > 0 ? ' · 手动补记 ' + fmtC(totals.manual) : ' · 暂无手动补记') + '</span></div>' +
      '</div>' +
      '<div class="ins-hero-side">' + metrics + '</div>' +
      '</section>';
  }

  /* ------------------------------------------------------------------ *
   * 自动洞察
   * ------------------------------------------------------------------ */

  function bestFocusInsight(period, stats) {
    if (!stats.activeDays) return null;
    if (period === 'year') {
      var months = [];
      for (var m = 0; m < 12; m++) months.push({ label: (m + 1) + '月', focus: 0, days: 0 });
      stats.daily.forEach(function (d) {
        var bucket = months[d.date.getMonth()];
        if (!bucket) return;
        bucket.focus += d.focus;
        if (d.hasData) bucket.days += 1;
      });
      var bestMonth = months[0];
      months.forEach(function (x) { if (x.focus > bestMonth.focus) bestMonth = x; });
      var idx = months.indexOf(bestMonth);
      var share = pctOf(bestMonth.focus, stats.totals.focus);
      return {
        tone: 'blue', icon: 'target', kicker: '最专注的月份',
        title: bestMonth.label + ' · ' + bestMonth.days + ' 天有记录',
        body: '全月专注 ' + fmtD(bestMonth.focus) + '，占全年专注的 ' + share.toFixed(1) + '%。',
        visual: miniBars(months.map(function (x, i) {
          return { value: x.focus, highlight: i === idx };
        }), '月度专注')
      };
    }
    var best = stats.bestDay;
    if (!best || !best.hasData) return null;
    var days = stats.daily.filter(function (d) { return d.hasData; });
    var bestIdx = -1;
    days.forEach(function (d, i) { if (d.key === best.key) bestIdx = i; });
    var avg = stats.avgFocus || 0;
    var diff = best.focus - avg;
    var body = '当天专注 ' + fmtD(best.focus);
    body += diff > 0 ? '，比本期平均多 ' + fmtD(diff) + '。' : '，与本期平均基本持平。';
    return {
      tone: 'blue', icon: 'target', kicker: '最专注的一天',
      title: best.weekday + ' · ' + (best.date.getMonth() + 1) + '月' + best.date.getDate() + '日',
      body: body,
      visual: miniBars(days.map(function (d, i) { return { value: d.focus, highlight: i === bestIdx }; }), '每日专注'),
      cta: { type: 'jump', label: '查看这一天', anchor: best.key }
    };
  }

  function crossDeviceInsight(period, stats) {
    var days = stats.daily.filter(function (d) { return d.hasData; });
    if (!days.length) return null;
    var pairCounts = {};
    var multiDays = 0;
    var deviceDays = 0;
    var firstKeys = [];
    days.forEach(function (d) {
      var devs = {};
      d.sessions.forEach(function (s) { if (s.screen !== false) devs[s.device] = 1; });
      var keys = Object.keys(devs);
      if (!firstKeys.length) firstKeys = keys;
      deviceDays += keys.length;
      if (keys.length >= 2) multiDays += 1;
      for (var i = 0; i < keys.length; i++) {
        for (var j = i + 1; j < keys.length; j++) {
          var pair = [keys[i], keys[j]].sort().join('|');
          pairCounts[pair] = (pairCounts[pair] || 0) + 1;
        }
      }
    });
    var topPair = Object.keys(pairCounts).sort(function (a, b) { return pairCounts[b] - pairCounts[a]; })[0];
    var pairNames = topPair ? topPair.split('|') : [];
    var visual = '';
    if (pairNames.length === 2) {
      visual = '<span class="ins-handoff">' + devicePill(pairNames[0]) +
        '<span class="ins-handoff-arrow">' + icon('sync') + '</span>' + devicePill(pairNames[1]) + '</span>';
    } else {
      visual = '<span class="ins-handoff">' + devicePill(firstKeys[0] || 'macbook') + '</span>';
    }
    var avg = (deviceDays / days.length).toFixed(1);

    if (period === 'day') {
      var day = days[0];
      var devs = {};
      day.sessions.forEach(function (s) { if (s.screen !== false) devs[s.device] = 1; });
      var keys = Object.keys(devs);
      if (keys.length < 2) {
        return {
          tone: 'green', icon: 'sync', kicker: '跨端接力',
          title: '今天只用了 ' + keys.length + ' 台设备',
          body: '所有记录都来自 ' + (TT.DEVICE[keys[0]] ? TT.DEVICE[keys[0]].short : '同一台设备') +
            '，还没有出现跨端切换。',
          visual: visual
        };
      }
      return {
        tone: 'green', icon: 'sync', kicker: '跨端接力',
        title: '今天在 ' + keys.length + ' 台设备之间切换',
        body: '最常同时出现的是 ' + (TT.DEVICE[pairNames[0]] ? TT.DEVICE[pairNames[0]].short : pairNames[0]) +
          ' 与 ' + (TT.DEVICE[pairNames[1]] ? TT.DEVICE[pairNames[1]].short : pairNames[1]) + '。',
        visual: visual
      };
    }
    return {
      tone: 'green', icon: 'sync', kicker: '跨端接力',
      title: multiDays + ' / ' + days.length + ' 天多端并行',
      body: '平均每天用到 ' + avg + ' 台设备；' +
        (pairNames.length === 2
          ? '最常同时在线的是 ' + (TT.DEVICE[pairNames[0]] ? TT.DEVICE[pairNames[0]].short : pairNames[0]) +
          ' 与 ' + (TT.DEVICE[pairNames[1]] ? TT.DEVICE[pairNames[1]].short : pairNames[1]) + '。'
          : ''),
      visual: visual,
      cta: { type: 'link', href: '#devices', label: '查看设备与同步' }
    };
  }

  function categoryShiftInsight(stats, prevTotals) {
    var cur = stats.totals;
    if (!cur.total) return null;
    var prevMap = {};
    (prevTotals.categoryTotals || []).forEach(function (c) { prevMap[c.id] = c; });
    var best = null;
    (cur.categoryTotals || []).forEach(function (c) {
      var prev = prevMap[c.id];
      var pctCur = c.minutes / cur.total * 100;
      var pctPrev = prev && prevTotals.total ? prev.minutes / prevTotals.total * 100 : 0;
      var diff = pctCur - pctPrev;
      if (!best || Math.abs(diff) > Math.abs(best.diff)) {
        best = { c: c, pctCur: pctCur, pctPrev: pctPrev, diff: diff, prevMin: prev ? prev.minutes : 0 };
      }
    });
    if (!best) return null;
    var cat = catMeta(best.c.id);
    var up = best.diff >= 0;
    var title = Math.abs(best.diff) < 0.05
      ? cat.name + '占比基本持平'
      : cat.name + '占比' + (up ? '上升 ' : '下降 ') + Math.abs(best.diff).toFixed(1) + ' 个百分点';
    var body = '本期 ' + fmtD(best.c.minutes) + '，占全部记录的 ' + best.pctCur.toFixed(1) + '%；上一期' +
      (stats.range.isCurrent ? '同期 ' : ' ') +
      (best.prevMin ? fmtD(best.prevMin) : '没有记录') + '。';
    return {
      tone: 'violet', icon: 'insights', kicker: '分类变化',
      title: title,
      body: body,
      visual: categoryCompareHTML({
        pctCur: best.pctCur,
        pctPrev: best.pctPrev,
        diff: best.diff,
        color: cat.color,
        current: stats.range.isCurrent,
        note: cat.name + ' ' + fmtC(best.c.minutes) + ' · 上期 ' +
          (best.prevMin ? fmtC(best.prevMin) : '—')
      })
    };
  }

  function dayFocusInsight(stats) {
    var day = stats.daily[0];
    if (!day || !day.hasData) return null;
    var best = null;
    day.sessions.forEach(function (s) {
      if (s.screen === false) return;
      if (s.category !== 'work' && s.category !== 'study') return;
      var len = s.end - s.start;
      if (!best || len > best.len) best = { s: s, len: len };
    });
    if (!best) {
      return {
        tone: 'blue', icon: 'focus', kicker: '最长专注',
        title: '今天还没有专注记录',
        body: '工作、学习类应用的使用会自动累计为专注；也可以补记一段专注时间。',
        visual: '<div class="ins-mini-note">' + icon('focus') + '<span>专注 = 工作 + 学习</span></div>'
      };
    }
    var app = TT.APP[best.s.appId];
    return {
      tone: 'blue', icon: 'target', kicker: '最长专注',
      title: fmtT(best.s.start) + ' – ' + fmtT(best.s.end),
      body: '在 ' + esc(app ? app.short : '这段时间') + ' 上连续专注 ' + fmtD(best.len) +
        '，专注度 ' + Math.round((best.s.focus || 0) * 100) + '%。',
      visual: focusTimeline(best.s)
    };
  }

  function dayGapInsight(stats) {
    var day = stats.daily[0];
    var gaps = (day && day.gaps) || [];
    if (!gaps.length) {
      return {
        tone: 'green', icon: 'check', kicker: '记录完整',
        title: '今天没有明显空白',
        body: '从 ' + fmtT(day.firstStart != null ? day.firstStart : 0) + ' 到现在，自动记录基本连续。',
        visual: '<div class="ins-mini-note">' + icon('check') + '<span>空白超过 12 分钟才会被标记</span></div>'
      };
    }
    var total = gaps.reduce(function (acc, g) { return acc + g.minutes; }, 0);
    var longest = gaps.slice().sort(function (a, b) { return b.minutes - a.minutes; })[0];
    return {
      tone: 'amber', icon: 'edit', kicker: '待补全',
      title: '还有 ' + fmtD(total) + ' 没有补记',
      body: gaps.length + ' 段空白，最长的一段是 ' + fmtT(longest.start) + ' – ' + fmtT(longest.end) +
        '（' + fmtD(longest.minutes) + '）。补上之后这一天会更完整。',
      visual: gapTrack(day, day.isToday),
      cta: { type: 'manual', label: '补记这段时间' }
    };
  }

  function buildInsights(period, stats, prev) {
    var list = [];
    if (period === 'day') {
      list.push(dayFocusInsight(stats));
      list.push(crossDeviceInsight(period, stats));
      list.push(dayGapInsight(stats));
    } else {
      list.push(bestFocusInsight(period, stats));
      list.push(crossDeviceInsight(period, stats));
      if (prev) list.push(categoryShiftInsight(stats, prev.totals));
    }
    return list.filter(Boolean).slice(0, 3);
  }

  function insightCard(item) {
    var cta = '';
    if (item.cta) {
      if (item.cta.type === 'jump') {
        cta = '<button type="button" class="ins-cta" data-jump="' + esc(item.cta.anchor) + '">' +
          esc(item.cta.label) + icon('arrowRight') + '</button>';
      } else if (item.cta.type === 'manual') {
        cta = '<button type="button" class="ins-cta" data-manual>' + esc(item.cta.label) +
          icon('edit') + '</button>';
      } else if (item.cta.type === 'link') {
        cta = '<a class="ins-cta" href="' + esc(item.cta.href) + '">' + esc(item.cta.label) +
          icon('arrowRight') + '</a>';
      }
    }
    return '<article class="ins-insight" style="--tone:var(--' + item.tone + ')">' +
      '<div class="ins-insight-top"><span class="ins-insight-ico">' + icon(item.icon) + '</span>' +
      '<span class="ins-insight-kicker">' + esc(item.kicker) + '</span></div>' +
      '<h3 class="ins-insight-title">' + item.title + '</h3>' +
      '<p class="ins-insight-body">' + item.body + '</p>' +
      (item.visual || '') + cta +
      '</article>';
  }

  function insightsHTML(list) {
    return '<section class="ins-insights" aria-label="自动洞察">' +
      '<div class="ins-insights-head">' +
      '<div class="ins-insights-title">' + icon('sparkle') + '<span>自动洞察</span></div>' +
      '<span class="ins-insights-note">' + icon('bolt') + '从本期真实记录计算</span>' +
      '</div>' +
      '<div class="ins-insight-grid">' + list.map(insightCard).join('') + '</div>' +
      '</section>';
  }

  /* ------------------------------------------------------------------ *
   * 趋势 / 分布 / 排行 / 热力
   * ------------------------------------------------------------------ */

  function bucketPartsFromCategoryTotals(categoryTotals) {
    var map = {};
    (categoryTotals || []).forEach(function (c) { map[c.id] = c.minutes; });
    return CAT_ORDER.map(function (id) {
      var minutes = map[id] || 0;
      if (!minutes) return null;
      var meta = catMeta(id);
      return { name: meta.name, color: meta.color, minutes: minutes, sleep: id === 'sleep' };
    }).filter(Boolean);
  }

  function dayBucket(period, day, monthLabelDays) {
    var showLabel;
    if (period === 'week') {
      showLabel = '<b>' + day.weekday + '</b><span>' + day.shortLabel + '</span>';
    } else {
      var n = day.dayNumber;
      showLabel = monthLabelDays && monthLabelDays[n] ? '<b>' + n + '</b>' : '';
    }
    return {
      title: day.dateLabel,
      tipTitle: day.dateLabel,
      total: day.total,
      focus: day.focus,
      screen: day.screen,
      parts: bucketPartsFromCategoryTotals(day.categoryTotals),
      xLabel: showLabel,
      weekend: day.date.getDay() === 0 || day.date.getDay() === 6,
      future: !!day.isFuture
    };
  }

  function monthLabelDays(lastDay) {
    var set = {};
    set[1] = true;
    for (var d = 5; d <= lastDay; d += 5) set[d] = true;
    var lastMajor = Math.floor(lastDay / 5) * 5;
    if (lastDay - lastMajor >= 4) set[lastDay] = true;
    return set;
  }

  function buildBuckets(period, stats) {
    if (period === 'year') {
      var months = [];
      for (var m = 0; m < 12; m++) {
        months.push({ label: (m + 1) + '月', days: [], total: 0, focus: 0, screen: 0, active: 0, cats: {} });
      }
      stats.daily.forEach(function (d) {
        var bucket = months[d.date.getMonth()];
        if (!bucket) return;
        bucket.days.push(d);
        bucket.total += d.total;
        bucket.focus += d.focus;
        bucket.screen += d.screen;
        if (d.hasData) bucket.active += 1;
        d.categoryTotals.forEach(function (c) {
          bucket.cats[c.id] = (bucket.cats[c.id] || 0) + c.minutes;
        });
      });
      var currentMonth = stats.range.isCurrent ? TT.today.getMonth() : -1;
      return months.map(function (b, i) {
        var parts = CAT_ORDER.map(function (id) {
          var minutes = b.cats[id] || 0;
          if (!minutes) return null;
          var meta = catMeta(id);
          return { name: meta.name, color: meta.color, minutes: minutes, sleep: id === 'sleep' };
        }).filter(Boolean);
        var partial = currentMonth >= 0 && i === currentMonth;
        return {
          title: (i + 1) + '月',
          tipTitle: (i + 1) + '月' + (partial ? ' · 进行中' : '') + ' · ' + b.active + ' 天有记录',
          total: b.total,
          focus: b.focus,
          screen: b.screen,
          parts: parts,
          xLabel: '<b>' + (i + 1) + '月</b>',
          future: currentMonth >= 0 && i > currentMonth,
          partial: partial
        };
      });
    }
    if (period === 'month') {
      var labels = monthLabelDays(stats.range.dayCount);
      return stats.daily.map(function (d) { return dayBucket(period, d, labels); });
    }
    return stats.daily.map(function (d) { return dayBucket(period, d, null); });
  }

  function dayTrendCard(stats) {
    var day = stats.daily[0];
    var summary = '<div class="ins-daystats">' +
      miniStat('首次记录', day.firstStart != null ? fmtT(day.firstStart) : '—') +
      miniStat('最后记录', day.lastEnd != null ? fmtT(day.lastEnd) : '—') +
      miniStat('专注', fmtC(day.focus)) +
      miniStat('屏幕', fmtC(day.screen)) +
      '</div>';
    var legend = '<div class="ins-catlegend">' + day.categoryTotals.map(function (c) {
      return '<span class="ins-catlegend-item"><i style="--c:' + c.color + '"></i>' + c.name + '</span>';
    }).join('') + '</div>';
    var right = day.isToday
      ? '<span class="pill accent">' + icon('clock') + '数据截至 ' + fmtT(TT.nowMin) + '</span>'
      : '<span class="pill">' + icon('check') + '全天记录</span>';
    return '<section class="card ins-trend">' +
      cardHead('今日活动', '每格 10 分钟 · 颜色为当时主导分类', right, 'report') +
      '<div class="card-body ins-trend-body">' + summary +
      charts.hourMatrix({ sessions: day.sessions, isToday: day.isToday, nowMin: TT.nowMin, cellHeight: 17 }) +
      legend + '</div></section>';
  }

  function periodTrendCard(period, stats) {
    var buckets = buildBuckets(period, stats);
    var sub = period === 'week'
      ? '7 天 · 堆叠为分类时长，橙线为专注时长'
      : period === 'month'
        ? stats.range.dayCount + ' 天 · 每日分类堆叠，橙线为专注时长'
        : '12 个月 · 分类堆叠，橙线为完整月份专注';
    var right = '<span class="chr-key"><i class="chr-key-line"></i>专注</span>' +
      '<span class="chr-key"><i class="chr-key-bar"></i>分类</span>';
    return '<section class="card ins-trend">' +
      cardHead('时间趋势', sub, right, 'report') +
      '<div class="card-body ins-trend-body">' +
      charts.stacked({ buckets: buckets, height: period === 'year' ? 218 : 248 }) +
      '</div></section>';
  }

  function distributionCard(stats) {
    var totals = stats.totals;
    if (!totals.categoryTotals.length) {
      return '<section class="card ins-dist">' + cardHead('分类分布', '全部记录（含睡眠）', '', 'insights') +
        '<div class="card-body"><div class="empty"><div class="empty-ico">' + icon('insights') +
        '</div><div class="empty-title">还没有分类数据</div></div></div></section>';
    }
    var focusPct = Math.round(pctOf(totals.focus, totals.total));
    var head = cardHead('分类分布', '全部记录（含睡眠）· ' + totals.sessionCount + ' 段',
      '<span class="pill accent">' + icon('focus') + '专注 ' + focusPct + '%</span>', 'insights');
    return '<section class="card ins-dist">' + head +
      '<div class="card-body ins-dist-body">' +
      charts.donut({
        items: totals.categoryTotals,
        total: totals.total,
        size: 168,
        centerLabel: '全部记录',
        centerSub: stats.range.dayCount + ' 天 · ' + totals.sessionCount + ' 段'
      }) +
      charts.catLegend(totals.categoryTotals, totals.total) +
      '</div></section>';
  }

  function appsCard(stats) {
    var screenTotal = stats.totals.screen || 0;
    var all = stats.totals.appTotals.filter(function (a) { return a.category !== 'sleep' && a.id !== 'health'; });
    var apps = all.slice(0, 6);
    if (!apps.length) {
      return '<section class="card ins-apps-card">' + cardHead('应用排行', '屏幕时间内', '', 'target') +
        '<div class="card-body"><div class="empty"><div class="empty-ico">' + icon('target') +
        '</div><div class="empty-title">还没有应用记录</div></div></div></section>';
    }
    var max = apps[0].minutes || 1;
    var rows = apps.map(function (a, i) {
      var cat = catMeta(a.category);
      var pctScreen = pctOf(a.minutes, screenTotal);
      return '<li class="ins-app">' +
        '<span class="ins-app-rank">' + pad(i + 1) + '</span>' +
        TT.u.appMark(a.id, 28) +
        '<div class="ins-app-main">' +
        '<div class="ins-app-line"><span class="ins-app-name">' + esc(a.short || a.name) + '</span>' +
        '<span class="ins-app-dur">' + fmtC(a.minutes) + '</span></div>' +
        '<span class="ins-app-bar"><i style="width:' + (a.minutes / max * 100).toFixed(1) +
        '%;--app:' + esc(a.color) + '"></i></span>' +
        '<div class="ins-app-meta"><span class="dot" style="--dot-color:' + cat.color + '"></span>' +
        '<span>' + cat.name + '</span><span class="ins-app-pct">占屏幕 ' + pctScreen.toFixed(1) + '%</span></div>' +
        '</div></li>';
    }).join('');
    return '<section class="card ins-apps-card">' +
      cardHead('应用排行', '屏幕时间内 · Top 6', '<span class="pill">' + all.length + ' 个应用</span>', 'target') +
      '<div class="card-body ins-apps-body"><ol class="ins-apps">' + rows + '</ol></div></section>';
  }

  function deviceUsage(stats) {
    var map = {};
    TT.DEVICES.forEach(function (d) { map[d.id] = 0; });
    stats.daily.forEach(function (d) {
      d.sessions.forEach(function (s) {
        if (s.screen === false) return;
        map[s.device] = (map[s.device] || 0) + (s.end - s.start);
      });
    });
    var total = 0;
    Object.keys(map).forEach(function (id) { total += map[id]; });
    return TT.DEVICES.map(function (d) {
      var minutes = map[d.id] || 0;
      return Object.assign({}, d, { minutes: minutes, percent: pctOf(minutes, total) });
    }).sort(function (a, b) { return b.minutes - a.minutes; });
  }

  function devicesCard(stats) {
    var usage = deviceUsage(stats);
    var active = usage.filter(function (d) { return d.minutes > 0; }).length;
    var rows = usage.map(function (d) {
      var on = d.minutes > 0;
      return '<li class="ins-dev' + (on ? '' : ' is-idle') + '" style="--device-color:' + d.color + '">' +
        '<span class="device-avatar">' + icon(deviceIconName(d.kind)) + '</span>' +
        '<div class="ins-dev-main">' +
        '<div class="ins-dev-line"><span class="ins-dev-name">' + esc(d.short) + '</span>' +
        '<span class="ins-dev-dur">' + (on ? fmtC(d.minutes) : '未使用') + '</span></div>' +
        '<span class="ins-dev-bar"><i style="width:' + (on ? Math.max(4, d.percent) : 0).toFixed(1) + '%"></i></span>' +
        '</div>' +
        '<span class="ins-dev-pct">' + (on ? Math.round(d.percent) + '%' : '—') + '</span>' +
        '</li>';
    }).join('');
    return '<section class="card ins-dev-card">' +
      cardHead('设备分布', '按屏幕时间（不含睡眠）',
        '<span class="pill green">' + icon('sync') + active + ' 台有记录</span>', 'devices') +
      '<div class="card-body ins-dev-body"><ul class="ins-devs">' + rows + '</ul>' +
      '<div class="ins-dev-foot">' + icon('sync') +
      '<span>4 台设备自动同步 · 最近同步 刚刚</span>' +
      '<a class="ins-dev-link" href="#devices">查看设备' + icon('arrowRight') + '</a>' +
      '</div></div></section>';
  }

  function weekFoot(stats) {
    var weekdays = [];
    var weekends = [];
    var latest = 0;
    stats.daily.forEach(function (d) {
      if (d.hasData) {
        d.sessions.forEach(function (s) {
          if (s.screen === false) return;
          if (s.end > latest) latest = s.end;
        });
      }
      if (!d.hasData) return;
      var w = d.date.getDay();
      if (w === 0 || w === 6) weekends.push(d.focus);
      else weekdays.push(d.focus);
    });
    return '<div class="ins-minirow">' +
      miniStat('工作日平均专注', weekdays.length ? fmtC(average(weekdays)) : '—') +
      miniStat('周末平均专注', weekends.length ? fmtC(average(weekends)) : '—') +
      miniStat('最晚记录到', latest ? fmtT(latest) : '—') +
      '</div>';
  }

  function monthSide(stats) {
    var weeks = [];
    stats.daily.forEach(function (d) {
      var start = TT.date.startOfWeek(d.date);
      var key = TT.date.keyOf(start);
      var bucket = null;
      weeks.forEach(function (w) { if (w.key === key) bucket = w; });
      if (!bucket) {
        bucket = { key: key, start: start, days: [], focus: 0, total: 0, active: 0 };
        weeks.push(bucket);
      }
      bucket.days.push(d);
      bucket.focus += d.focus;
      bucket.total += d.total;
      if (d.hasData) bucket.active += 1;
    });
    var maxFocus = 1;
    weeks.forEach(function (w) { if (w.focus > maxFocus) maxFocus = w.focus; });
    var rows = weeks.map(function (w, i) {
      var first = w.days[0].date;
      var last = w.days[w.days.length - 1].date;
      var rangeText = (first.getMonth() + 1) + '/' + first.getDate() +
        (w.days.length > 1 ? ' – ' + (last.getMonth() + 1) + '/' + last.getDate() : '');
      return '<div class="ins-weekrow' + (w.active ? '' : ' is-idle') + '">' +
        '<div class="ins-weekrow-top"><span class="ins-weekrow-k">第 ' + (i + 1) + ' 周</span>' +
        '<span class="ins-weekrow-d">' + rangeText + '</span></div>' +
        '<div class="ins-weekrow-bar"><i style="width:' + (w.focus / maxFocus * 100).toFixed(1) + '%"></i></div>' +
        '<div class="ins-weekrow-meta"><span>专注 ' + fmtC(w.focus) + '</span>' +
        '<span>' + w.active + ' 天有记录</span></div></div>';
    }).join('');
    return '<div class="ins-weeklist">' +
      '<div class="ins-side-title"><span>按周汇总</span><span class="tiny muted">专注时长</span></div>' +
      rows + '</div>';
  }

  function yearFoot(stats) {
    var streak = 0;
    var current = 0;
    stats.daily.forEach(function (d) {
      if (d.hasData) { current += 1; if (current > streak) streak = current; }
      else current = 0;
    });
    var months = [];
    for (var m = 0; m < 12; m++) months.push(0);
    stats.daily.forEach(function (d) { months[d.date.getMonth()] += d.focus; });
    var bestM = 0;
    months.forEach(function (v, i) { if (v > months[bestM]) bestM = i; });
    var avg = stats.activeDays ? Math.round(stats.totals.focus / stats.activeDays) : 0;
    return '<div class="ins-minirow ins-minirow-4">' +
      miniStat('有记录天数', stats.activeDays + ' / ' + stats.range.dayCount) +
      miniStat('最长连续记录', streak + ' 天') +
      miniStat('最高专注月', (bestM + 1) + '月 · ' + fmtC(months[bestM])) +
      miniStat('日均专注', fmtC(avg)) +
      '</div>';
  }

  function heatCard(period, stats) {
    if (period === 'week') {
      return '<section class="card ins-heat">' +
        cardHead('一周节奏', '每格 1 小时 · 颜色为当小时主导分类',
          '<span class="pill">' + icon('clock') + stats.activeDays + ' 天有记录</span>', 'calendar') +
        '<div class="card-body ins-heat-body">' + charts.weekHeat({ daily: stats.daily }) +
        weekFoot(stats) + '</div></section>';
    }
    if (period === 'month') {
      return '<section class="card ins-heat">' +
        cardHead('月历与节奏', '颜色为每日专注强度 · 点按或方向键查看',
          '<span class="pill">' + esc(stats.range.label) + '</span>', 'calendar') +
        '<div class="card-body ins-heat-body ins-month-body">' +
        '<div class="ins-month-cal">' + charts.monthCalendar({
          daily: stats.daily,
          aria: stats.range.label + '专注热力图'
        }) + charts.heatLegend('专注强度') + '</div>' +
        '<div class="ins-month-side">' + monthSide(stats) + '</div>' +
        '</div></section>';
    }
    return '<section class="card ins-heat">' +
      cardHead('全年热力', '颜色为每日专注强度 · ' + stats.range.start.getFullYear() +
        ' 年<span class="ins-mobile-only"> · 左右滑动</span>',
        '<span class="pill">' + icon('calendar') + stats.activeDays + ' 天有记录</span>', 'calendar') +
      '<div class="card-body ins-heat-body">' + charts.yearHeat({
        daily: stats.daily,
        year: stats.range.start.getFullYear()
      }) + yearFoot(stats) + '</div></section>';
  }

  // 当月刚开始时，月视图默认展示上一个完整月份，并给出一条可返回的提示。
  function monthNoticeHTML(period, anchor, stats) {
    if (period !== 'month') return '';
    var elapsed = TT.today.getDate();
    if (elapsed >= 7) return '';
    var curStart = new Date(TT.today.getFullYear(), TT.today.getMonth(), 1);
    var prevStart = TT.getRange('month', TT.today).prevAnchor;
    var viewStart = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    var curName = (TT.today.getMonth() + 1) + ' 月';
    var prevName = (prevStart.getMonth() + 1) + ' 月';
    if (viewStart.getTime() === curStart.getTime()) {
      return '<div class="ins-notice" role="status">' +
        '<span class="ins-notice-ico">' + icon('calendar') + '</span>' +
        '<div class="ins-notice-text"><b>' + curName + '才刚开始</b>' +
        '<span>目前只有 ' + stats.activeDays + ' 天记录，先看看完整报告会更好读。</span></div>' +
        '<button type="button" class="btn btn-sm btn-soft ins-notice-btn" data-prev-month>查看 ' +
        prevName + '完整报告</button></div>';
    }
    if (viewStart.getTime() === new Date(prevStart.getFullYear(), prevStart.getMonth(), 1).getTime()) {
      return '<div class="ins-notice" role="status">' +
        '<span class="ins-notice-ico">' + icon('sparkle') + '</span>' +
        '<div class="ins-notice-text"><b>' + curName + '才刚开始</b>' +
        '<span>只有 ' + elapsed + ' 天记录，正在展示 ' + prevName + '完整报告。</span></div>' +
        '<button type="button" class="btn btn-sm btn-soft ins-notice-btn" data-current-month>回到本月</button></div>';
    }
    return '';
  }

  function emptyView(period, stats) {
    var back = !stats.range.isCurrent
      ? '<button type="button" class="btn btn-primary" data-back>回到本期</button>'
      : '<a class="btn btn-soft" href="#today">去今天看看</a>';
    return '<section class="card ins-empty"><div class="empty">' +
      '<div class="empty-ico">' + icon('clock') + '</div>' +
      '<div class="empty-title">这一期还没有记录</div>' +
      '<div class="empty-desc">自动追踪会在你使用设备时开始；如果有空白时段，也可以用补记把时间补完整。</div>' +
      '<div class="ins-empty-actions">' + back + '</div>' +
      '</div></section>';
  }

  /* ------------------------------------------------------------------ *
   * 事件绑定 / 渲染入口
   * ------------------------------------------------------------------ */

  function bind(container, period, stats) {
    Array.prototype.forEach.call(container.querySelectorAll('[data-period]'), function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-period');
        if (!PERIOD_MAP[id] || id === TT.state.insightPeriod) return;
        TT.state.insightPeriod = id;
        monthAutoSkipped = false;
        pendingFocus = '[data-period="' + id + '"]';
        render(container);
      });
    });

    Array.prototype.forEach.call(container.querySelectorAll('[data-step]'), function (btn) {
      btn.addEventListener('click', function () {
        var dir = Number(btn.getAttribute('data-step'));
        var range = stats.range;
        if (dir > 0 && !range.canNext) return;
        monthAutoSkipped = true;
        TT.state.insightAnchor = dir < 0 ? range.prevAnchor : range.nextAnchor;
        pendingFocus = '[data-step="' + dir + '"]';
        render(container);
      });
    });

    Array.prototype.forEach.call(container.querySelectorAll('[data-back]'), function (btn) {
      btn.addEventListener('click', function () {
        monthAutoSkipped = true;
        TT.state.insightAnchor = new Date(TT.today);
        pendingFocus = '.seg-btn.active';
        render(container);
      });
    });

    Array.prototype.forEach.call(container.querySelectorAll('[data-current-month]'), function (btn) {
      btn.addEventListener('click', function () {
        monthAutoSkipped = true;
        TT.state.insightPeriod = 'month';
        TT.state.insightAnchor = new Date(TT.today);
        pendingFocus = '[data-period="month"]';
        render(container);
      });
    });

    Array.prototype.forEach.call(container.querySelectorAll('[data-prev-month]'), function (btn) {
      btn.addEventListener('click', function () {
        monthAutoSkipped = true;
        TT.state.insightPeriod = 'month';
        TT.state.insightAnchor = TT.getRange('month', TT.today).prevAnchor;
        pendingFocus = '[data-period="month"]';
        render(container);
      });
    });

    Array.prototype.forEach.call(container.querySelectorAll('[data-jump]'), function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-jump');
        var date = TT.date.parseKey(key);
        // 跳到「今天」页并选中这一天（today 模块读取 TT.state.todayDate）。
        TT.state.todayDate = date;
        monthAutoSkipped = false;
        if (TT.debug && TT.debug.navigate) TT.debug.navigate('today');
        else root.location.hash = '#today';
        if (TT.ui && TT.ui.toast) {
          TT.ui.toast('已打开 ' + (date.getMonth() + 1) + '月' + date.getDate() + '日 的时间线', { icon: 'calendar' });
        }
      });
    });

    Array.prototype.forEach.call(container.querySelectorAll('[data-manual]'), function (btn) {
      btn.addEventListener('click', function () {
        var target = TT.state.insightAnchor || TT.today;
        if (TT.views.today && TT.views.today.openManualEntry) {
          TT.views.today.openManualEntry(target);
        } else if (TT.ui && TT.ui.toast) {
          TT.ui.toast('补记功能准备中，请稍后再试', { icon: 'info' });
        }
      });
    });
  }

  function render(container) {
    if (!container) return;
    viewEl = container;
    charts.hideTip();
    applyUrlOnce();

    var period = TT.state.insightPeriod;
    if (!PERIOD_MAP[period]) period = 'week';
    TT.state.insightPeriod = period;

    var anchor = normalizeAnchor();
    // 当月不足 7 天时，进入月视图先锚定上一个完整月份，避免主图表只有一根柱。
    if (period === 'month' && !monthAutoSkipped && TT.today.getDate() < 7) {
      var curStart = new Date(TT.today.getFullYear(), TT.today.getMonth(), 1);
      var anchorStart = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
      if (anchorStart.getTime() === curStart.getTime()) {
        anchor = TT.getRange('month', TT.today).prevAnchor;
        TT.state.insightAnchor = anchor;
      }
    }
    var stats = statsFor(period, anchor);
    var prev = comparePrev(period, stats);

    var html = [];
    html.push(toolbarHTML(period, stats));
    var notice = monthNoticeHTML(period, anchor, stats);
    if (notice) html.push(notice);
    html.push(heroHTML(period, stats, prev));

    if (!stats.activeDays) {
      html.push(emptyView(period, stats));
    } else {
      var insights = buildInsights(period, stats, prev);
      if (insights.length) html.push(insightsHTML(insights));
      html.push(period === 'day' ? dayTrendCard(stats) : periodTrendCard(period, stats));
      html.push('<div class="ins-three">' +
        distributionCard(stats) + appsCard(stats) + devicesCard(stats) + '</div>');
      if (period !== 'day') html.push(heatCard(period, stats));
    }

    container.innerHTML = '<div class="ins-page">' + html.join('') + '</div>';
    bind(container, period, stats);
    charts.attach(container);

    if (pendingFocus) {
      var focusEl = container.querySelector(pendingFocus);
      if (!focusEl) focusEl = container.querySelector('.seg-btn.active');
      if (focusEl && focusEl.focus) {
        try { focusEl.focus({ preventScroll: true }); } catch (e) { focusEl.focus(); }
      }
      pendingFocus = null;
    }
  }

  function onThemeChange() {
    if (TT.state && TT.state.view === 'insights' && viewEl) render(viewEl);
  }

  /* ------------------------------------------------------------------ *
   * 注册
   * ------------------------------------------------------------------ */

  TT.views = TT.views || {};
  TT.views.insights = {
    render: render,
    onThemeChange: onThemeChange
  };

  // 补记 / 改分类后，若正停留在洞察页则重新计算。
  if (TT.on) {
    TT.on('data:changed', function () {
      statsCache = {};
      if (TT.state && TT.state.view === 'insights' && viewEl) render(viewEl);
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
