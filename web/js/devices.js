/*!
 * 时迹 · 设备与同步
 * devices.js — 设备状态、配对流程、同步动态、采集设置
 *
 * 只读 window.TT 的数据；写入仅通过 TT.saveSettings 与 TT.ui。
 * 分区：概览 / 设备卡 2×2 + 添加设备 / 采集原理 / 同步动态 + 采集设置 / Demo 说明
 */
(function (root) {
  'use strict';
  var TT = root.TT = root.TT || {};
  TT.views = TT.views || {};

  var DEVICES = TT.DEVICES || [];
  var KIND_LABEL = { laptop: '笔记本', phone: '手机', tablet: '平板', desktop: '台式机' };
  var KIND_ICON = { laptop: 'laptop', phone: 'phone', tablet: 'tablet', desktop: 'desktop' };
  var IDLE_OPTIONS = [
    { v: 3, label: '3 分钟' },
    { v: 5, label: '5 分钟' },
    { v: 10, label: '10 分钟' }
  ];
  var RETENTION_OPTIONS = [
    { v: '30d', label: '30 天' },
    { v: '90d', label: '90 天' },
    { v: '1y', label: '1 年' },
    { v: 'forever', label: '永久保留' }
  ];
  var EXCLUDE_IDS = ['wechat', 'xiaohongshu', 'photos', 'steam', 'bilibili', 'music'];
  var OS_LIST = [
    { id: 'mac', label: 'macOS', icon: 'apple' },
    { id: 'win', label: 'Windows', icon: 'windows' },
    { id: 'ipad', label: 'iPadOS', icon: 'tablet' },
    { id: 'iphone', label: 'iOS', icon: 'phone' }
  ];
  var OS_LABEL = OS_LIST.reduce(function (map, os) { map[os.id] = os.label; return map; }, {});

  var S = null; // 当前渲染对应的设置状态（与 TT.settings 同步）

  /* ------------------------------------------------------------------ *
   * 小工具
   * ------------------------------------------------------------------ */

  function icon(name, size) { return TT.icons.icon(name, size); }
  function esc(str) { return TT.u.escape(str); }
  function each(list, fn) { Array.prototype.forEach.call(list || [], fn); }
  function deviceOf(id) { return TT.DEVICE[id] || { name: id, color: '#8C887E', kind: 'desktop', online: false }; }
  function deviceIcon(d) { return icon(KIND_ICON[d.kind] || 'devices', 18); }

  function relTime(endMin) {
    if (endMin == null) return '暂无同步';
    var diff = Math.round(TT.nowMin - endMin);
    if (diff <= 2) return '刚刚';
    if (diff < 60) return Math.max(1, diff) + ' 分钟前';
    return Math.floor(diff / 60) + ' 小时前';
  }

  function usageParts(minutes) {
    var m = Math.max(0, Math.round(minutes || 0));
    return { h: Math.floor(m / 60), m: m % 60 };
  }

  function durationHTML(minutes) {
    var p = usageParts(minutes);
    if (!p.h) return '<b>' + p.m + '</b><small>m</small>';
    return '<b>' + p.h + '</b><small>h</small> <b>' + p.m + '</b><small>m</small>';
  }

  function splitHours(session, buckets) {
    var start = Math.max(0, session.start);
    var end = Math.min(TT.DAY_MINUTES, session.end);
    if (end <= start) return;
    for (var h = Math.floor(start / 60); h <= Math.floor((end - 1) / 60); h++) {
      var from = Math.max(start, h * 60);
      var to = Math.min(end, h * 60 + 60);
      if (to > from) buckets[h] += to - from;
    }
  }

  function topApps(appMap, limit) {
    return Object.keys(appMap).map(function (id) {
      var app = TT.APP[id] || { short: id, name: id, color: '#8C887E', mark: '?' };
      return { id: id, short: app.short, name: app.name, color: app.color, minutes: appMap[id] };
    }).sort(function (a, b) { return b.minutes - a.minutes; }).slice(0, limit || 3);
  }

  /* ------------------------------------------------------------------ *
   * 设置状态
   * ------------------------------------------------------------------ */

  function readState() {
    var s = TT.settings || {};
    var auto = {};
    DEVICES.forEach(function (d) {
      var stored = s.dvDeviceAuto && Object.prototype.hasOwnProperty.call(s.dvDeviceAuto, d.id)
        ? s.dvDeviceAuto[d.id] : true;
      auto[d.id] = stored !== false;
    });
    var idle = Number(s.dvIdleMinutes);
    if (!IDLE_OPTIONS.some(function (o) { return o.v === idle; })) idle = 5;
    var retention = RETENTION_OPTIONS.some(function (o) { return o.v === s.dvRetention; }) ? s.dvRetention : '1y';
    return {
      tracking: s.liveTracking !== false,
      idle: idle,
      titles: s.dvRecordTitles !== false,
      exclude: Array.isArray(s.dvExcludeApps) ? s.dvExcludeApps.filter(function (id) { return !!TT.APP[id]; }) : [],
      retention: retention,
      deviceAuto: auto
    };
  }

  function saveSettings(patch) {
    if (typeof TT.saveSettings === 'function') TT.saveSettings(patch);
  }

  /* ------------------------------------------------------------------ *
   * 数据整理
   * ------------------------------------------------------------------ */

  function collect() {
    var todaySessions = TT.getSessions(TT.todayKey);
    var screen = todaySessions.filter(function (s) { return s.screen !== false; });
    var auto = screen.filter(function (s) { return s.source !== 'manual'; });
    var perDevice = {};

    DEVICES.forEach(function (d) {
      perDevice[d.id] = { minutes: 0, count: 0, hours: new Array(24).fill(0), apps: {}, yesterday: 0 };
    });

    screen.forEach(function (s) {
      var row = perDevice[s.device];
      if (!row) return;
      var minutes = Math.max(0, s.end - s.start);
      row.minutes += minutes;
      row.count += 1;
      row.apps[s.appId] = (row.apps[s.appId] || 0) + minutes;
      splitHours(s, row.hours);
    });

    var yesterday = TT.getDayStats(TT.date.addDays(TT.today, -1));
    yesterday.sessions.forEach(function (s) {
      if (s.screen === false) return;
      var row = perDevice[s.device];
      if (!row) return;
      row.yesterday += Math.max(0, s.end - s.start);
    });

    var autoMinutes = 0;
    var lastAutoEnd = null;
    auto.forEach(function (s) {
      autoMinutes += Math.max(0, s.end - s.start);
      if (lastAutoEnd == null || s.end > lastAutoEnd) lastAutoEnd = s.end;
    });

    return {
      sessions: todaySessions,
      screen: screen,
      auto: auto,
      perDevice: perDevice,
      autoMinutes: autoMinutes,
      autoCount: auto.length,
      lastAutoEnd: lastAutoEnd,
      online: DEVICES.filter(function (d) { return d.online; }).length,
      offline: DEVICES.filter(function (d) { return !d.online; }),
      stats: TT.getDayStats(TT.todayKey)
    };
  }

  // 按「设备 + 时间连续性」把今天的自动记录切成同步批次
  function splitBatches(auto, opts) {
    var byDevice = {};
    auto.forEach(function (s) {
      (byDevice[s.device] = byDevice[s.device] || []).push(s);
    });

    var batches = [];
    Object.keys(byDevice).forEach(function (devId) {
      var list = byDevice[devId].sort(function (a, b) { return a.start - b.start; });
      var cur = null;
      list.forEach(function (s) {
        var gap = cur ? s.start - cur.lastEnd : 0;
        var span = cur ? s.end - cur.start : 0;
        if (!cur || gap > opts.gap || span > opts.span || cur.count >= opts.count) {
          if (cur) batches.push(cur);
          cur = { device: devId, start: s.start, lastEnd: s.end, end: s.end, count: 0, minutes: 0, apps: {} };
        }
        cur.count += 1;
        cur.minutes += Math.max(0, s.end - s.start);
        cur.lastEnd = s.end;
        cur.end = s.end;
        cur.apps[s.appId] = (cur.apps[s.appId] || 0) + Math.max(0, s.end - s.start);
      });
      if (cur) batches.push(cur);
    });
    return batches;
  }

  // 生成 4–6 条最近同步事件（倒序）；记录太少时自动用更细的切分
  function buildEvents(data) {
    var batches = splitBatches(data.auto, { gap: 20, span: 36, count: 4 });
    if (batches.length < 4 && data.auto.length > batches.length) {
      batches = splitBatches(data.auto, { gap: 6, span: 18, count: 2 });
    }
    return batches.sort(function (a, b) { return b.end - a.end; }).slice(0, 6);
  }

  /* ------------------------------------------------------------------ *
   * 页首概览
   * ------------------------------------------------------------------ */

  function heroHTML(data) {
    var offlineCount = data.offline.length;
    var statusMeta = data.online + ' 台在线 · ' + (offlineCount ? offlineCount + ' 台等待同步' : '全部在线');
    var latest = S && S.tracking ? '刚刚' : '—';
    var dateText = data.stats.dateLabel;

    var sub = (function () {
      var active = DEVICES.filter(function (d) { return data.perDevice[d.id].minutes > 0; })
        .sort(function (a, b) { return data.perDevice[b.id].minutes - data.perDevice[a.id].minutes; });
      if (!active.length) {
        return '今天还没有采集到屏幕使用记录，设备上的 Agent 会在下一次前台切换时开始工作。';
      }
      var html = '<b>' + esc(active[0].name) + '</b> 记录了 <b>' + esc(TT.u.fmtDur(data.perDevice[active[0].id].minutes)) + '</b>';
      if (active[1]) html += '，<b>' + esc(active[1].name) + '</b> 补上了 ' + esc(TT.u.fmtDur(data.perDevice[active[1].id].minutes));
      html += '，已合并进同一条时间线。';
      if (offlineCount) html += ' ' + esc(data.offline.map(function (d) { return d.name; }).join('、')) + ' 离线，下次联网后补全。';
      return html;
    })();

    var trackingNote = S.tracking
      ? '正在后台采集。空闲时自动暂停，只把加密后的时长摘要同步到云端。'
      : '所有设备已暂停采集，已有记录不会丢失；再次开启后从下一次前台切换开始。';

    return '' +
      '<section class="dv-hero" aria-label="采集概览">' +
        '<div class="dv-hero-main">' +
          '<div class="dv-hero-top">' +
            '<span class="dv-live"><i class="dv-live-dot"></i><span data-live-label>' + (S.tracking ? '自动采集运行中' : '自动采集已暂停') + '</span></span>' +
            '<span class="dv-hero-date">' + esc(dateText) + '</span>' +
          '</div>' +
          '<div data-hero-on' + (S.tracking ? '' : ' hidden') + '>' +
            '<h2 class="dv-hero-title">' + (data.autoCount
              ? '今天，<b>' + DEVICES.length + '</b> 台设备<br>留下了 <em>' + data.autoCount + '</em> 段记录'
              : '今天还没有<br><em>新的记录</em>') + '</h2>' +
            '<p class="dv-hero-sub">' + sub + '</p>' +
          '</div>' +
          '<div data-hero-off' + (S.tracking ? ' hidden' : '') + '>' +
            '<h2 class="dv-hero-title">自动追踪<em>已暂停</em><br>打开开关，继续记录</h2>' +
            '<p class="dv-hero-sub">再次开启后，每台设备的 Agent 会从下一次前台切换开始采集，之前的记录仍然保留。</p>' +
          '</div>' +
          '<div class="dv-hero-stats">' +
            '<div class="dv-stat">' +
              '<div class="dv-stat-label">设备</div>' +
              '<div class="dv-stat-value">' + DEVICES.length + '<span class="unit">台</span></div>' +
              '<div class="dv-stat-meta">' + statusMeta + '</div>' +
            '</div>' +
            '<div class="dv-stat">' +
              '<div class="dv-stat-label">今日自动采集</div>' +
              '<div class="dv-stat-value">' + esc(TT.u.fmtDur(data.autoMinutes)) + '</div>' +
              '<div class="dv-stat-meta">屏幕时间 · 最近同步 ' + esc(latest) + '</div>' +
            '</div>' +
            '<div class="dv-stat">' +
              '<div class="dv-stat-label">自动记录</div>' +
              '<div class="dv-stat-value">' + data.autoCount + '<span class="unit">段</span></div>' +
              '<div class="dv-stat-meta">无需手动开始 / 暂停</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<aside class="dv-master">' +
          '<div class="dv-master-top"><span>总开关</span><span class="dv-master-state" data-master-state>' + (S.tracking ? '已开启' : '已暂停') + '</span></div>' +
          '<div class="dv-master-row">' +
            '<div class="dv-master-text">' +
              '<div class="dv-master-name">自动追踪</div>' +
              '<div class="dv-master-sub">' + DEVICES.length + ' 台设备 · 后台常驻</div>' +
            '</div>' +
            '<button class="switch dv-master-switch" type="button" role="switch" aria-checked="' + (S.tracking ? 'true' : 'false') + '" aria-label="自动追踪总开关" data-master></button>' +
          '</div>' +
          '<p class="dv-master-note" data-master-note>' + trackingNote + '</p>' +
          '<ul class="dv-master-trust">' +
            '<li>' + icon('clock', 13) + '<span>空闲 <b data-idle-trust>' + S.idle + '</b> 分钟自动暂停</span></li>' +
            '<li>' + icon('shield', 13) + '<span>仅同步加密后的时长摘要</span></li>' +
          '</ul>' +
        '</aside>' +
      '</section>';
  }

  /* ------------------------------------------------------------------ *
   * 设备卡 2×2 + 添加设备
   * ------------------------------------------------------------------ */

  function batteryHTML(d) {
    if (d.battery == null) {
      return '<span class="dv-power">' + icon('bolt', 11) + '电源供电</span>';
    }
    var cls = d.battery <= 20 ? 'is-low' : d.battery <= 45 ? 'is-mid' : '';
    return '<span class="dv-batt ' + cls + '" aria-hidden="true"><i style="--lvl:' + d.battery + '%"></i></span>' +
      '<span class="dv-batt-num">' + d.battery + '%</span>';
  }

  function statusHTML(d) {
    if (!d.online) {
      return '<span class="dv-status is-offline"><i></i>离线 · 上次 ' + esc(d.lastSync) + '</span>';
    }
    return '<span class="dv-status is-online"><i></i>在线 · ' + (d.lastSync === '刚刚' ? '刚刚同步' : esc(d.lastSync) + '同步') + '</span>';
  }

  function barsHTML(row) {
    var max = Math.max.apply(null, row.hours) || 0;
    var peak = -1;
    var peakVal = 0;
    row.hours.forEach(function (v, h) { if (v > peakVal) { peakVal = v; peak = h; } });
    var bars = row.hours.map(function (v, h) {
      var tip = TT.u.pad(h) + ':00 · ' + (v > 0 ? TT.u.fmtDur(v) : '没有记录');
      if (v <= 0) return '<i class="dv-bar is-empty" style="height:2px" title="' + tip + '"></i>';
      var ratio = max > 0 ? v / max : 0;
      var height = Math.round(4 + ratio * 28);
      var opacity = (0.34 + ratio * 0.66).toFixed(2);
      return '<i class="dv-bar' + (h === peak && peakVal > 0 ? ' is-peak' : '') + '" style="height:' + height + 'px;opacity:' + opacity + '" title="' + tip + '"></i>';
    }).join('');
    var caption = peakVal > 0
      ? '过去 24 小时 · 高峰 ' + TT.u.pad(peak) + ':00'
      : '过去 24 小时 · 暂无活跃';
    return '<div class="dv-bars-wrap"><div class="dv-bars" aria-hidden="true">' + bars + '</div>' +
      '<div class="dv-bars-cap"><span>' + caption + '</span><span>00 – 24</span></div></div>';
  }

  function deviceAppsHTML(row, d) {
    var apps = topApps(row.apps, 3);
    if (!apps.length) {
      return '<div class="dv-apps-empty">' + (d.online ? '今天还没有记录' : '离线中 · 下次同步后补全') + '</div>';
    }
    return apps.map(function (a) {
      return '<div class="dv-app-row">' + TT.u.appMark(a.id, 18) +
        '<span class="dv-app-name">' + esc(a.short) + '</span>' +
        '<span class="dv-app-dur num">' + esc(TT.u.fmtDurCompact(a.minutes)) + '</span></div>';
    }).join('');
  }

  function deviceCardHTML(data, d) {
    var row = data.perDevice[d.id];
    var enabled = S.tracking && S.deviceAuto[d.id] !== false;
    var offTag = !S.tracking ? '采集已暂停' : (S.deviceAuto[d.id] === false ? '采集已关闭' : '');
    var cardClass = 'dv-device' + (!enabled ? ' is-off' : '') + (!S.tracking ? ' is-paused' : '');
    var showYesterday = row.minutes === 0 && row.yesterday > 0;

    return '' +
      '<article class="' + cardClass + '" data-card="' + esc(d.id) + '" style="--dv:' + esc(d.color) + '">' +
        '<header class="dv-device-head">' +
          '<span class="dv-device-ico">' + deviceIcon(d) + '</span>' +
          '<div class="dv-device-id">' +
            '<div class="dv-device-name"><span>' + esc(d.name) + '</span><span class="dv-off-tag" data-off-tag' + (offTag ? '' : ' hidden') + '>' + offTag + '</span></div>' +
            '<div class="dv-device-sys">' + esc(d.platform) + ' · ' + (KIND_LABEL[d.kind] || '设备') + '</div>' +
          '</div>' +
          '<button class="switch dv-device-switch" type="button" role="switch" aria-checked="' + (enabled ? 'true' : 'false') + '" aria-label="' + esc(d.name) + ' 自动采集" data-device-auto="' + esc(d.id) + '"></button>' +
        '</header>' +
        '<div class="dv-device-body">' +
          '<div class="dv-device-usage">' +
            '<div class="dv-usage-label"><span>今日使用</span>' +
              (!d.online ? '<span class="dv-wait">等待下次同步</span>' : '') +
            '</div>' +
            '<div class="dv-usage-value num">' + durationHTML(row.minutes) + '</div>' +
            (showYesterday ? '<div class="dv-yesterday">昨日 ' + esc(TT.u.fmtDur(row.yesterday)) + '</div>' : '') +
            barsHTML(row) +
          '</div>' +
          '<div class="dv-device-apps">' +
            '<div class="dv-apps-label"><span>今日应用</span><span>TOP 3</span></div>' +
            '<div class="dv-apps-list">' + deviceAppsHTML(row, d) + '</div>' +
          '</div>' +
        '</div>' +
        '<footer class="dv-device-foot">' +
          statusHTML(d) +
          '<span class="dv-foot-right">' + batteryHTML(d) +
            '<span class="dv-foot-sep">·</span>' +
            '<span class="dv-agent">Agent ' + esc(d.agent) + '</span>' +
          '</span>' +
        '</footer>' +
      '</article>';
  }

  function devicesHTML(data) {
    var meta = data.online + ' 台在线' + (data.offline.length ? ' · ' + data.offline.length + ' 台等待同步' : ' · 全部同步');
    return '' +
      '<section class="dv-devices" aria-label="设备列表">' +
        '<div class="dv-sec-head">' +
          '<div class="dv-sec-title">你的设备<span class="dv-sec-count">' + DEVICES.length + '</span></div>' +
          '<div class="dv-sec-meta">' + meta + '</div>' +
        '</div>' +
        '<div class="dv-device-grid">' +
          DEVICES.map(function (d) { return deviceCardHTML(data, d); }).join('') +
          '<button class="dv-add" type="button" data-add-device>' +
            '<span class="dv-add-plus">' + icon('plus', 17) + '</span>' +
            '<span class="dv-add-text"><b>添加设备</b><span>安装 Agent，自动接入同一条时间线</span></span>' +
            '<span class="dv-add-arrow">' + icon('arrowRight', 16) + '</span>' +
          '</button>' +
        '</div>' +
      '</section>';
  }

  /* ------------------------------------------------------------------ *
   * 采集原理 + 隐私
   * ------------------------------------------------------------------ */

  function howHTML() {
    var steps = [
      { icon: 'laptop', title: '端侧 Agent', desc: '每台设备本地运行一个轻量 Agent，只读取当前前台应用与窗口标题，不上传任何截图。' },
      { icon: 'clock', title: '空闲检测', desc: '连续 ' + S.idle + ' 分钟没有键鼠或触控输入，就自动结束这一段，不把发呆算成使用时长。' },
      { icon: 'lock', title: '加密摘要', desc: '标题在本机脱敏后参与分类，再与时长一起摘要、加密上传；正文与输入内容始终不离开设备。' },
      { icon: 'sync', title: '多端合并', desc: '云端按时间轴去重合并，重叠时段以正在交互的设备为主，Mac、手机、平板接力成一条线。' }
    ];
    return '' +
      '<section class="dv-how" aria-label="采集原理">' +
        '<div class="dv-how-head">' +
          '<div>' +
            '<div class="kicker">' + icon('sparkle', 13) + 'HOW IT WORKS</div>' +
            '<h2 class="dv-how-title">为什么不用「开始计时」</h2>' +
            '<p class="dv-how-sub">采集发生在本地设备上：Agent 只认前台应用与时长，内容不出设备，云端只拿到加密后的时间摘要。</p>' +
          '</div>' +
          '<span class="pill green dv-how-pill">' + icon('shield', 12) + '端侧优先</span>' +
        '</div>' +
        '<ol class="dv-flow">' +
          steps.map(function (s, i) {
            return '<li class="dv-step">' +
              '<div class="dv-step-top"><span class="dv-step-ico">' + icon(s.icon, 16) + '</span><span class="dv-step-n">0' + (i + 1) + '</span></div>' +
              '<div class="dv-step-title">' + s.title + '</div>' +
              '<p class="dv-step-desc">' + s.desc + '</p>' +
              '</li>';
          }).join('') +
        '</ol>' +
        '<div class="dv-privacy">' +
          '<div class="dv-privacy-head">' + icon('lock', 14) + '<span>隐私是默认值，不是选项</span></div>' +
          '<ul class="dv-privacy-list">' +
            '<li><span class="dv-privacy-ico">' + icon('check', 9) + '</span><div><b>不截屏</b><span>屏幕画面从不离开设备</span></div></li>' +
            '<li><span class="dv-privacy-ico">' + icon('check', 9) + '</span><div><b>不记录内容</b><span>正文、输入与剪贴板一律不采集</span></div></li>' +
            '<li><span class="dv-privacy-ico">' + icon('check', 9) + '</span><div><b>可排除应用</b><span>任何应用都能单独关闭采集</span></div></li>' +
          '</ul>' +
        '</div>' +
      '</section>';
  }

  /* ------------------------------------------------------------------ *
   * 同步动态
   * ------------------------------------------------------------------ */

  function syncHTML(data) {
    var events = buildEvents(data);
    var items = events.map(function (ev, i) {
      var d = deviceOf(ev.device);
      var apps = topApps(ev.apps, 2);
      var appsHTML = apps.map(function (a) {
        return '<span class="dv-event-app">' + TT.u.appMark(a.id, 14) + '<span>' + esc(a.short) + '</span></span>';
      }).join('<span class="dv-event-sep">·</span>');
      return '<li class="dv-event' + (i === 0 ? ' is-latest' : '') + '">' +
        '<span class="dv-event-ico">' + icon(KIND_ICON[d.kind] || 'devices', 14) + '</span>' +
        '<div class="dv-event-main">' +
          '<div class="dv-event-line"><b>' + esc(d.name) + '</b>' +
            '<span class="dv-event-meta">' + ev.count + ' 条 · ' + esc(TT.u.fmtDurCompact(ev.minutes)) + '</span>' +
          '</div>' +
          '<div class="dv-event-apps">' + (appsHTML || '<span class="muted">自动记录</span>') + '</div>' +
        '</div>' +
        '<div class="dv-event-time"><time>' + TT.u.fmtTime(ev.end) + '</time><span>' + relTime(ev.end) + '</span></div>' +
      '</li>';
    }).join('');

    var body = events.length
      ? '<ul class="dv-events">' + items + '</ul>'
      : '<div class="empty dv-sync-empty">' +
          '<span class="empty-ico">' + icon('sync', 21) + '</span>' +
          '<span class="empty-title">今天还没有同步记录</span>' +
          '<span class="empty-desc">设备产生自动记录后，会按时间倒序出现在这里。</span>' +
        '</div>';

    return '' +
      '<section class="card dv-sync" aria-label="同步动态">' +
        '<div class="card-head">' +
          '<div>' +
            '<div class="card-title">' + icon('sync', 16) + '同步动态</div>' +
            '<p class="card-sub">' + (events.length ? events.length + ' 次自动同步 · 按时间倒序' : '等待第一段自动记录') + '</p>' +
          '</div>' +
          '<button class="icon-btn dv-sync-refresh" type="button" data-sync-refresh aria-label="刷新同步状态" title="刷新同步状态">' + icon('refresh', 15) + '</button>' +
        '</div>' +
        '<div class="card-body dv-sync-body">' + body +
          '<div class="dv-sync-foot">' + icon('cloud', 13) + '<span>云端已合并 ' + data.online + ' 台在线设备 · 最近同步 ' + (S && S.tracking ? '刚刚' : '—') + '</span></div>' +
        '</div>' +
      '</section>';
  }

  /* ------------------------------------------------------------------ *
   * 采集设置
   * ------------------------------------------------------------------ */

  function chipsHTML() {
    return EXCLUDE_IDS.map(function (id) {
      var app = TT.APP[id];
      if (!app) return '';
      var active = S.exclude.indexOf(id) >= 0;
      return '<button class="chip dv-chip' + (active ? ' active' : '') + '" type="button" data-exclude="' + esc(id) + '" aria-pressed="' + (active ? 'true' : 'false') + '">' +
        TT.u.appMark(id, 16) + '<span>' + esc(app.short) + '</span>' +
        '<span class="dv-chip-check">' + icon('check', 11) + '</span>' +
        '</button>';
    }).join('');
  }

  function settingsHTML() {
    var idleOptions = IDLE_OPTIONS.map(function (o) {
      return '<option value="' + o.v + '"' + (S.idle === o.v ? ' selected' : '') + '>' + o.label + (o.v === 5 ? ' · 推荐' : '') + '</option>';
    }).join('');
    var retentionOptions = RETENTION_OPTIONS.map(function (o) {
      return '<option value="' + o.v + '"' + (S.retention === o.v ? ' selected' : '') + '>' + o.label + '</option>';
    }).join('');

    return '' +
      '<section class="card dv-settings" aria-label="采集设置">' +
        '<div class="card-head">' +
          '<div>' +
            '<div class="card-title">' + icon('settings', 16) + '采集设置</div>' +
            '<p class="card-sub">更改立即生效，仅保存在本机浏览器。</p>' +
          '</div>' +
          '<span class="pill">' + icon('lock', 11) + '仅本机</span>' +
        '</div>' +
        '<div class="card-body">' +
          '<div class="dv-paused-note"' + (S.tracking ? ' hidden' : '') + ' data-paused-note>' + icon('info', 13) + '<span>自动追踪已暂停，以下设置会在恢复后生效。</span></div>' +
          '<div class="dv-set-row">' +
            '<div class="dv-set-label"><b>空闲判定</b><span>连续无输入超过这个时长，就结束当前这一段</span></div>' +
            '<select class="select dv-select" data-set="idle" aria-label="空闲判定时长">' + idleOptions + '</select>' +
          '</div>' +
          '<div class="dv-set-row">' +
            '<div class="dv-set-label"><b>记录窗口标题</b><span>用于把「Chrome」识别成具体页面，标题仅在本机脱敏</span></div>' +
            '<button class="switch dv-set-switch" type="button" role="switch" aria-checked="' + (S.titles ? 'true' : 'false') + '" aria-label="记录窗口标题" data-set-titles></button>' +
          '</div>' +
          '<div class="dv-set-row is-col">' +
            '<div class="dv-set-label"><b>排除应用</b><span>被排除的应用不会产生任何记录，哪怕它在前台</span></div>' +
            '<div class="chip-row dv-chips">' + chipsHTML() + '</div>' +
          '</div>' +
          '<div class="dv-set-row">' +
            '<div class="dv-set-label"><b>数据保留</b><span>只影响云端加密摘要的保存时长</span></div>' +
            '<select class="select dv-select" data-set="retention" aria-label="数据保留周期">' + retentionOptions + '</select>' +
          '</div>' +
        '</div>' +
      '</section>';
  }

  /* ------------------------------------------------------------------ *
   * 页尾说明
   * ------------------------------------------------------------------ */

  function demoHTML() {
    return '' +
      '<div class="demo-note dv-demo">' + icon('info', 15) +
        '<span><b>这是一个可交互 Demo。</b>设备状态、同步动态与使用时长均为本地模拟数据；正式版由 Mac / iPhone / iPad / Windows 上的 Agent 真实采集，配对流程会连接真实账号。所有采集设置只保存在本机浏览器。</span>' +
      '</div>' +
      '<div class="dv-page-foot"><span>时迹 · 设备与同步</span><span>TIME TRACE · DEMO v0.1 · 数据为模拟</span></div>';
  }

  /* ------------------------------------------------------------------ *
   * 页面渲染
   * ------------------------------------------------------------------ */

  function render(container) {
    S = readState();
    var data = collect();
    container.classList.toggle('dv-paused', !S.tracking);
    container.innerHTML = '<div class="dv-page">' +
      heroHTML(data) + devicesHTML(data) + howHTML() +
      '<div class="dv-lower">' + syncHTML(data) + settingsHTML() + '</div>' +
      demoHTML() +
      '</div>';
    bind(container);
  }

  /* ------------------------------------------------------------------ *
   * 交互：总开关 / 设备开关 / 设置 / 刷新
   * ------------------------------------------------------------------ */

  function syncMasterUI(container) {
    var master = container.querySelector('[data-master]');
    if (master) master.setAttribute('aria-checked', S.tracking ? 'true' : 'false');
    container.classList.toggle('dv-paused', !S.tracking);

    var label = container.querySelector('[data-live-label]');
    if (label) label.textContent = S.tracking ? '自动采集运行中' : '自动采集已暂停';
    var state = container.querySelector('[data-master-state]');
    if (state) state.textContent = S.tracking ? '已开启' : '已暂停';
    var on = container.querySelector('[data-hero-on]');
    if (on) on.hidden = !S.tracking;
    var off = container.querySelector('[data-hero-off]');
    if (off) off.hidden = S.tracking;
    var note = container.querySelector('[data-master-note]');
    if (note) {
      note.textContent = S.tracking
        ? '正在后台采集。空闲时自动暂停，只把加密后的时长摘要同步到云端。'
        : '所有设备已暂停采集，已有记录不会丢失；再次开启后从下一次前台切换开始。';
    }
    var pausedNote = container.querySelector('[data-paused-note]');
    if (pausedNote) pausedNote.hidden = S.tracking;
  }

  function syncDeviceUI(container) {
    DEVICES.forEach(function (d) {
      var card = container.querySelector('[data-card="' + d.id + '"]');
      if (!card) return;
      var enabled = S.tracking && S.deviceAuto[d.id] !== false;
      var sw = card.querySelector('[data-device-auto]');
      if (sw) sw.setAttribute('aria-checked', enabled ? 'true' : 'false');
      card.classList.toggle('is-off', !enabled);
      card.classList.toggle('is-paused', !S.tracking);
      var tag = card.querySelector('[data-off-tag]');
      if (tag) {
        var text = !S.tracking ? '采集已暂停' : (S.deviceAuto[d.id] === false ? '采集已关闭' : '');
        tag.textContent = text;
        tag.hidden = !text;
      }
    });
  }

  function toggleTracking(container) {
    S.tracking = !S.tracking;
    saveSettings({ liveTracking: S.tracking });
    syncMasterUI(container);
    syncDeviceUI(container);
    if (S.tracking) {
      TT.ui.toast('自动追踪已开启 · ' + DEVICES.length + ' 台设备恢复采集', { icon: 'bolt' });
    } else {
      TT.ui.toast('自动追踪已暂停 · 已有记录不会丢失', { icon: 'pause' });
    }
  }

  function toggleDevice(container, id) {
    var d = deviceOf(id);
    if (!S.tracking) {
      var master = container.querySelector('.dv-master');
      if (master) {
        master.classList.remove('is-nudge');
        void master.offsetWidth;
        master.classList.add('is-nudge');
      }
      TT.ui.toast('自动追踪已暂停，请先打开总开关', { icon: 'info' });
      return;
    }
    S.deviceAuto[id] = !S.deviceAuto[id];
    saveSettings({ dvDeviceAuto: Object.assign({}, S.deviceAuto) });
    syncDeviceUI(container);
    var suffix = d.online ? '' : '（离线，将在下次同步后生效）';
    if (S.deviceAuto[id]) {
      TT.ui.toast(d.name + ' 自动采集已恢复' + suffix, { icon: 'check' });
    } else {
      TT.ui.toast(d.name + ' 自动采集已关闭' + suffix, { icon: 'pause' });
    }
  }

  function toggleTitles(container) {
    S.titles = !S.titles;
    saveSettings({ dvRecordTitles: S.titles });
    var btn = container.querySelector('[data-set-titles]');
    if (btn) btn.setAttribute('aria-checked', S.titles ? 'true' : 'false');
    TT.ui.toast(S.titles ? '已开启窗口标题记录 · 标题仅在本机脱敏' : '已关闭窗口标题记录 · 分类会略微变粗', { icon: S.titles ? 'check' : 'info' });
  }

  function toggleExclude(container, btn, appId) {
    var app = TT.APP[appId];
    if (!app) return;
    var idx = S.exclude.indexOf(appId);
    if (idx >= 0) S.exclude.splice(idx, 1);
    else S.exclude.push(appId);
    saveSettings({ dvExcludeApps: S.exclude.slice() });
    var active = S.exclude.indexOf(appId) >= 0;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    TT.ui.toast(active ? '已将「' + app.short + '」排除在采集之外' : '已恢复采集「' + app.short + '」', { icon: active ? 'lock' : 'check' });
  }

  function changeSetting(container, key, value) {
    if (key === 'idle') {
      var v = Number(value);
      if (!IDLE_OPTIONS.some(function (o) { return o.v === v; })) return;
      S.idle = v;
      saveSettings({ dvIdleMinutes: v });
      var trust = container.querySelector('[data-idle-trust]');
      if (trust) trust.textContent = String(v);
      var stepDesc = container.querySelector('.dv-step:nth-child(2) .dv-step-desc');
      if (stepDesc) stepDesc.textContent = '连续 ' + v + ' 分钟没有键鼠或触控输入，就自动结束这一段，不把发呆算成使用时长。';
      TT.ui.toast('空闲判定已设为 ' + v + ' 分钟 · 立即生效', { icon: 'clock' });
    } else if (key === 'retention') {
      if (!RETENTION_OPTIONS.some(function (o) { return o.v === value; })) return;
      S.retention = value;
      saveSettings({ dvRetention: value });
      var label = (RETENTION_OPTIONS.filter(function (o) { return o.v === value; })[0] || {}).label || value;
      TT.ui.toast('数据保留周期已设为 ' + label, { icon: 'check' });
    }
  }

  function refreshSync(btn) {
    if (btn.classList.contains('is-spinning')) return;
    btn.classList.add('is-spinning');
    setTimeout(function () { btn.classList.remove('is-spinning'); }, 640);
    TT.ui.toast('同步状态已刷新 · 全部设备刚刚检查', { icon: 'sync' });
  }

  /* ------------------------------------------------------------------ *
   * 交互：添加设备（三步配对）
   * ------------------------------------------------------------------ */

  function makeCode() {
    var chars = '23456789ACDEFGHJKLMNPQRSTUVWXY';
    function block(n) {
      var out = '';
      for (var i = 0; i < n; i++) out += chars[Math.floor(Math.random() * chars.length)];
      return out;
    }
    return 'SHIJI-' + block(4) + '-' + block(4);
  }

  function hashStr(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function qrHTML(code) {
    var seed = hashStr(code);
    function rnd() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    var n = 15;
    var cells = '';
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        var inFinder = (r < 5 && c < 5) || (r < 5 && c >= n - 5) || (r >= n - 5 && c < 5);
        var on;
        if (inFinder) {
          var lr = r < 5 ? r : r - (n - 5);
          var lc = c < 5 ? c : c - (n - 5);
          on = (lr === 0 || lr === 4 || lc === 0 || lc === 4) || (lr === 2 && lc === 2);
        } else {
          on = rnd() > 0.52;
        }
        cells += '<i class="' + (on ? 'on' : '') + '"></i>';
      }
    }
    return '<div class="dv-qr-grid" aria-hidden="true">' + cells + '</div>';
  }

  function qrBlockHTML(code) {
    return qrHTML(code) + '<span>扫码配对</span>';
  }

  function pairingContent(state) {
    var osTiles = OS_LIST.map(function (os) {
      return '<button class="dv-os" type="button" data-os="' + os.id + '" aria-pressed="' + (state.os === os.id ? 'true' : 'false') + '">' +
        '<span class="dv-os-ico">' + icon(os.icon, 18) + '</span><span>' + os.label + '</span></button>';
    }).join('');

    return '' +
      '<div class="dv-pair" data-pair>' +
        '<ol class="dv-steps">' +
          '<li class="is-active" data-dot="1"><i>1</i><span>安装 Agent</span></li>' +
          '<li data-dot="2"><i>2</i><span>配对</span></li>' +
          '<li data-dot="3"><i>3</i><span>完成</span></li>' +
        '</ol>' +
        '<section class="dv-pair-panel" data-step="1">' +
          '<p class="dv-pair-lead">在要添加的设备上安装时迹 Agent。它只读取前台应用与窗口标题，安装后常驻后台，不显示 Dock 图标。</p>' +
          '<div class="dv-os-grid" role="group" aria-label="选择设备系统">' + osTiles + '</div>' +
          '<div class="dv-cmd"><code>curl -sL shiji.app/agent.sh | sh</code>' +
            '<button class="dv-copy" type="button" data-copy="cmd">' + icon('report', 12) + '复制命令</button>' +
          '</div>' +
          '<p class="dv-pair-hint">支持 macOS 12+ / Windows 11 / iPadOS 17+ / iOS 17+ · 安装包约 8 MB</p>' +
        '</section>' +
        '<section class="dv-pair-panel" data-step="2" hidden>' +
          '<p class="dv-pair-lead">在 Agent 里输入下面的一次性配对码，或直接用已登录的手机扫码。配对码 5 分钟内有效。</p>' +
          '<div class="dv-pair-box">' +
            '<div class="dv-pair-code" data-pair-code>' + esc(state.code) + '</div>' +
            '<div class="dv-pair-qr" data-qr>' + qrBlockHTML(state.code) + '</div>' +
          '</div>' +
          '<div class="dv-pair-tools">' +
            '<button class="btn btn-sm" type="button" data-regen>' + icon('refresh', 14) + '重新生成</button>' +
            '<button class="btn btn-sm" type="button" data-copy="code">' + icon('report', 14) + '复制配对码</button>' +
          '</div>' +
          '<div class="dv-pair-status" data-pair-status><i class="dv-wait-dot"></i>等待设备接入…</div>' +
        '</section>' +
        '<section class="dv-pair-panel" data-step="3" hidden>' +
          '<div class="dv-pair-done">' +
            '<span class="dv-pair-check">' + icon('check', 24) + '</span>' +
            '<h3>设备已接入</h3>' +
            '<p>Agent 已开始采集，这台设备的使用时间会在下一次同步后并入同一条时间线。</p>' +
            '<div class="dv-pair-done-note">演示环境不会真的新增设备；正式版配对成功后，会立即出现在上方的设备卡片中。</div>' +
          '</div>' +
        '</section>' +
        '<p class="dv-pair-foot-hint" data-pair-hint>目标设备 · ' + OS_LABEL[state.os] + '</p>' +
      '</div>';
  }

  function copyText(text, successMessage) {
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;top:-2000px;left:0;opacity:0';
        document.body.appendChild(ta);
        ta.select();
        var ok = false;
        try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        document.body.removeChild(ta);
        if (ok) TT.ui.toast(successMessage, { icon: 'check' });
        else TT.ui.toast('复制失败，请手动选择文本', { icon: 'info' });
      } catch (e) {
        TT.ui.toast('复制失败，请手动选择文本', { icon: 'info' });
      }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        TT.ui.toast(successMessage, { icon: 'check' });
      }, fallback);
    } else {
      fallback();
    }
  }

  function openPairing() {
    if (!TT.ui || typeof TT.ui.modal !== 'function') return;

    var state = { step: 1, os: 'mac', code: makeCode(), busy: false };

    function primaryButton(ctx) { return ctx.el.querySelector('.modal-foot [data-action="1"]'); }
    function cancelButton(ctx) { return ctx.el.querySelector('.modal-foot [data-action="0"]'); }

    function setPrimary(ctx, label, disabled) {
      var btn = primaryButton(ctx);
      if (!btn) return;
      var span = btn.querySelector('span');
      if (span) span.textContent = label;
      btn.disabled = !!disabled;
    }

    function setHint(ctx, text) {
      var hint = ctx.el.querySelector('[data-pair-hint]');
      if (hint) hint.textContent = text;
    }

    function setStep(ctx, step) {
      state.step = step;
      state.busy = false;
      each(ctx.el.querySelectorAll('[data-step]'), function (panel) {
        panel.hidden = Number(panel.getAttribute('data-step')) !== step;
      });
      each(ctx.el.querySelectorAll('[data-dot]'), function (dot) {
        var n = Number(dot.getAttribute('data-dot'));
        dot.classList.toggle('is-active', n === step);
        dot.classList.toggle('is-done', n < step);
      });
      if (step === 1) {
        setPrimary(ctx, '我已安装，下一步');
        setHint(ctx, '目标设备 · ' + OS_LABEL[state.os]);
      } else if (step === 2) {
        setPrimary(ctx, '我已完成配对');
        setHint(ctx, '配对码 5 分钟内有效，仅可使用一次');
      } else {
        setPrimary(ctx, '完成');
        setHint(ctx, '配对完成 · 设备已接入');
      }
      var cancel = cancelButton(ctx);
      if (cancel) cancel.hidden = step >= 3;
    }

    TT.ui.modal({
      kicker: '<span style="color:var(--accent)">' + icon('plus', 13) + ' ADD DEVICE</span>',
      title: '添加一台新设备',
      subtitle: '三步完成配对，之后这台设备的使用时间会自动并入同一条时间线。',
      content: pairingContent(state),
      dismissible: true,
      actions: [
        { label: '取消', variant: 'ghost' },
        {
          label: '我已安装，下一步',
          variant: 'primary',
          icon: 'arrowRight',
          onClick: function (ctx) {
            if (state.busy) return false;
            if (state.step === 1) {
              setStep(ctx, 2);
              return false;
            }
            if (state.step === 2) {
              state.busy = true;
              setPrimary(ctx, '等待设备接入…', true);
              var status = ctx.el.querySelector('[data-pair-status]');
              if (status) status.classList.add('is-waiting');
              setTimeout(function () {
                if (!ctx.el.isConnected) return;
                setStep(ctx, 3);
              }, 1200);
              return false;
            }
            TT.ui.toast('配对完成 · 演示环境不会真的新增设备', { icon: 'check' });
            return undefined;
          }
        }
      ],
      onMount: function (ctx) {
        each(ctx.el.querySelectorAll('[data-os]'), function (btn) {
          btn.addEventListener('click', function () {
            state.os = btn.getAttribute('data-os');
            each(ctx.el.querySelectorAll('[data-os]'), function (b) {
              b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
            });
            if (state.step === 1) setHint(ctx, '目标设备 · ' + OS_LABEL[state.os]);
          });
        });

        var regen = ctx.el.querySelector('[data-regen]');
        if (regen) {
          regen.addEventListener('click', function () {
            state.code = makeCode();
            var codeEl = ctx.el.querySelector('[data-pair-code]');
            if (codeEl) codeEl.textContent = state.code;
            var qr = ctx.el.querySelector('[data-qr]');
            if (qr) qr.innerHTML = qrBlockHTML(state.code);
            TT.ui.toast('已生成新的配对码 · 旧的立即失效', { icon: 'refresh' });
          });
        }

        each(ctx.el.querySelectorAll('[data-copy]'), function (btn) {
          btn.addEventListener('click', function () {
            if (btn.getAttribute('data-copy') === 'cmd') {
              copyText('curl -sL shiji.app/agent.sh | sh', '安装命令已复制');
            } else {
              copyText(state.code, '配对码已复制 · 5 分钟内有效');
            }
          });
        });
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * 绑定（只绑一次，重绘后依然有效）
   * ------------------------------------------------------------------ */

  function bind(container) {
    if (container.__dvBound) return;
    container.__dvBound = true;

    container.addEventListener('click', function (e) {
      var target = e.target && e.target.closest
        ? e.target.closest('[data-master],[data-device-auto],[data-add-device],[data-sync-refresh],[data-exclude],[data-set-titles]')
        : null;
      if (!target || !container.contains(target)) return;

      if (target.hasAttribute('data-master')) { toggleTracking(container); return; }
      if (target.hasAttribute('data-device-auto')) { toggleDevice(container, target.getAttribute('data-device-auto')); return; }
      if (target.hasAttribute('data-add-device')) { openPairing(); return; }
      if (target.hasAttribute('data-sync-refresh')) { refreshSync(target); return; }
      if (target.hasAttribute('data-set-titles')) { toggleTitles(container); return; }
      if (target.hasAttribute('data-exclude')) { toggleExclude(container, target, target.getAttribute('data-exclude')); return; }
    });

    container.addEventListener('change', function (e) {
      var el = e.target;
      if (!el || !el.getAttribute) return;
      var key = el.getAttribute('data-set');
      if (key) changeSetting(container, key, el.value);
    });
  }

  TT.views.devices = { render: render };
})(window);
