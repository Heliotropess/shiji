/*!
 * 时迹 · 洞察图表原语
 * charts.js — 手写 SVG / CSS 图表 + 统一 tooltip / 键盘交互
 *
 * 不依赖任何图表库；颜色全部走 CSS 变量与 color-mix，深色模式自动适配。
 * 对外 API：TT.charts.{donut, catLegend, stacked, hourMatrix, weekHeat,
 *                      monthCalendar, yearHeat, heatLegend, attach, hideTip}
 */
(function (root) {
  'use strict';
  var TT = root.TT;
  if (!TT) return;
  var esc = TT.u.escape;
  var pad = TT.u.pad;
  var fmtC = TT.u.fmtDurCompact;
  var fmtD = TT.u.fmtDur;
  var fmtT = TT.u.fmtTime;

  var WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  var WEEK_NARROW = ['一', '二', '三', '四', '五', '六', '日'];

  /* ------------------------------------------------------------------ *
   * 小工具
   * ------------------------------------------------------------------ */

  function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

  function splitMinutes(min) {
    min = Math.round(min || 0);
    return { h: Math.floor(min / 60), m: min % 60 };
  }

  function minLabel(m) {
    if (m >= 1440) return '24:00';
    return fmtT(m);
  }

  function axisLabel(minutes) {
    if (!minutes) return '0';
    var h = minutes / 60;
    if (h >= 100) return Math.round(h) + 'h';
    if (h >= 1) return (Math.round(h * 10) / 10) + 'h';
    return Math.round(minutes) + 'm';
  }

  // 让柱状图 Y 轴落在“好看”的整点上（4 段刻度）。
  function niceAxis(maxMinutes) {
    maxMinutes = Math.max(30, maxMinutes || 0);
    var h = maxMinutes / 60;
    var raw = h / 4;
    var mag = Math.pow(10, Math.floor(Math.log10(Math.max(0.1, raw))));
    var norm = raw / mag;
    var mult = norm <= 1 ? 1 : norm <= 1.5 ? 1.5 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 :
      norm <= 3 ? 3 : norm <= 4 ? 4 : norm <= 5 ? 5 : 10;
    var step = mult * mag;
    var top = Math.ceil(h / step) * step;
    return { top: top * 60, stepH: step, topH: top };
  }

  function sumMinutes(list) {
    return list.reduce(function (acc, x) { return acc + (x.minutes || 0); }, 0);
  }

  // 热力等级按分位数切分，避免所有格子挤在同一个色阶里。
  function heatScale(daily) {
    var values = daily
      .filter(function (d) { return d.hasData && d.focus > 0; })
      .map(function (d) { return d.focus; })
      .sort(function (a, b) { return a - b; });
    if (!values.length) return function () { return 0; };
    function quantile(p) {
      return values[Math.min(values.length - 1, Math.floor(p * (values.length - 1)))];
    }
    var t1 = quantile(0.25);
    var t2 = quantile(0.5);
    var t3 = quantile(0.75);
    return function (focus) {
      if (!focus || focus <= 0) return 1;
      if (focus <= t1) return 1;
      if (focus <= t2) return 2;
      if (focus <= t3) return 3;
      return 4;
    };
  }

  /* ------------------------------------------------------------------ *
   * Tooltip：全局共享 #chart-tooltip
   * ------------------------------------------------------------------ */

  var tipEl = null;
  var lastTipTarget = null;
  var globalBound = false;
  var uid = 0;

  function getTipEl() {
    if (!tipEl) tipEl = root.document.getElementById('chart-tooltip');
    return tipEl;
  }

  function tipAttrs(title, rows) {
    return ' data-tip="1" data-tip-title="' + esc(title || '') +
      '" data-tip-rows="' + esc(encodeURIComponent(JSON.stringify(rows || []))) + '"';
  }

  function decodeRows(raw) {
    try {
      var parsed = JSON.parse(decodeURIComponent(raw || ''));
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) { return []; }
  }

  function tipHTML(title, rows) {
    var html = '<div class="tt-title">' + esc(title) + '</div>';
    rows.forEach(function (row) {
      if (!row || row[0] == null) return;
      html += '<div class="tt-row"><span class="tt-key">' +
        (row[2] ? '<span class="tt-swatch" style="--sw:' + esc(row[2]) + '"></span>' : '') +
        esc(row[0]) + '</span><span class="tt-value">' + esc(row[1] == null ? '' : row[1]) + '</span></div>';
    });
    return html;
  }

  function placeTip(x, y, below) {
    var tip = getTipEl();
    if (!tip) return;
    var vw = root.innerWidth || 390;
    var margin = Math.min(92, Math.max(46, vw / 2 - 8));
    tip.classList.toggle('below', !!below);
    tip.style.left = clamp(x, margin, Math.max(margin, vw - margin)) + 'px';
    tip.style.top = Math.max(6, y) + 'px';
    tip.classList.add('visible');
  }

  function showTipAt(target, pointX, pointY) {
    var tip = getTipEl();
    if (!tip) return;
    if (lastTipTarget !== target) {
      tip.innerHTML = tipHTML(
        target.getAttribute('data-tip-title') || '',
        decodeRows(target.getAttribute('data-tip-rows'))
      );
      lastTipTarget = target;
    }
    var x = pointX, y = pointY, below = false;
    if (x == null) {
      var anchor = target.querySelector('[data-tip-point]') || target;
      var rect = anchor.getBoundingClientRect();
      x = rect.left + rect.width / 2;
      y = rect.top;
      below = y < 150;
      if (below) y = rect.bottom;
    } else {
      below = y < 150;
    }
    placeTip(x, y, below);
  }

  function hideTip() {
    var tip = getTipEl();
    lastTipTarget = null;
    if (tip) tip.classList.remove('visible', 'below');
  }

  function bindTips(scope) {
    Array.prototype.forEach.call(scope.querySelectorAll('[data-tip]'), function (el) {
      el.addEventListener('pointerenter', function (e) { showTipAt(el, e.clientX, e.clientY); });
      el.addEventListener('pointermove', function (e) {
        if (lastTipTarget === el) showTipAt(el, e.clientX, e.clientY);
      });
      el.addEventListener('pointerleave', hideTip);
      el.addEventListener('focus', function () { showTipAt(el); });
      el.addEventListener('blur', hideTip);
    });
  }

  /* ------------------------------------------------------------------ *
   * 键盘：格子图的 roving tabindex（方向键移动，focus 时显示 tooltip）
   * ------------------------------------------------------------------ */

  function bindRoving(scope) {
    Array.prototype.forEach.call(scope.querySelectorAll('[data-roving]'), function (grid) {
      var cells = Array.prototype.slice.call(grid.querySelectorAll('[data-cell]'));
      if (!cells.length) return;
      var flow = grid.getAttribute('data-flow') || 'row';
      var step = parseInt(grid.getAttribute('data-step'), 10) || 7;
      var active = -1;

      function hasData(i) { return !!(cells[i] && cells[i].hasAttribute('data-tip')); }
      function firstData() {
        for (var i = 0; i < cells.length; i++) if (hasData(i)) return i;
        return -1;
      }
      function lastData() {
        for (var i = cells.length - 1; i >= 0; i--) if (hasData(i)) return i;
        return -1;
      }
      function setActive(i) {
        if (!hasData(i)) return;
        if (active >= 0 && cells[active]) cells[active].classList.remove('is-kb');
        active = i;
        cells[active].classList.add('is-kb');
        showTipAt(cells[active]);
      }
      function move(delta) {
        if (active < 0) { setActive(firstData()); return; }
        var next = active;
        for (var guard = 0; guard < cells.length; guard++) {
          next += delta;
          if (next < 0 || next >= cells.length) return;
          if (hasData(next)) { setActive(next); return; }
        }
      }

      grid.addEventListener('focus', function () {
        setActive(active >= 0 && hasData(active) ? active : firstData());
      });
      grid.addEventListener('blur', function () {
        if (active >= 0 && cells[active]) cells[active].classList.remove('is-kb');
        active = -1;
        hideTip();
      });
      grid.addEventListener('keydown', function (e) {
        var delta = 0;
        if (e.key === 'ArrowLeft') delta = flow === 'row' ? -1 : -step;
        else if (e.key === 'ArrowRight') delta = flow === 'row' ? 1 : step;
        else if (e.key === 'ArrowUp') delta = flow === 'row' ? -step : -1;
        else if (e.key === 'ArrowDown') delta = flow === 'row' ? step : 1;
        else if (e.key === 'Home') { e.preventDefault(); setActive(firstData()); return; }
        else if (e.key === 'End') { e.preventDefault(); setActive(lastData()); return; }
        else return;
        e.preventDefault();
        move(delta);
      });
    });
  }

  // 页面每次重绘后调用一次：绑定当前 DOM 内的 tooltip / 键盘交互。
  function attach(scope) {
    scope = scope || root.document;
    if (!globalBound) {
      globalBound = true;
      root.addEventListener('scroll', hideTip, { passive: true, capture: true });
      root.addEventListener('resize', hideTip);
    }
    bindTips(scope);
    bindRoving(scope);
  }

  /* ------------------------------------------------------------------ *
   * 环形图 + 分类 legend
   * ------------------------------------------------------------------ */

  function donut(opts) {
    opts = opts || {};
    var items = (opts.items || []).filter(function (it) { return it.minutes > 0; });
    var total = opts.total != null ? opts.total : sumMinutes(items);
    var size = opts.size || 176;
    var stroke = opts.stroke || 22;
    var r = 50 - stroke / 2 - 1.5;
    var gap = items.length > 1 ? 1.4 : 0;
    var offset = 0;
    var scale = (100 - gap * items.length) / 100;
    var segs = items.map(function (it) {
      var pct = total ? (it.minutes / total) * 100 : 0;
      var len = Math.max(pct ? 0.6 : 0, pct * scale);
      var dash = len.toFixed(3) + ' ' + (100 - len).toFixed(3);
      var dashOffset = (-offset).toFixed(3);
      offset += len + gap;
      var aria = it.name + '，' + fmtD(it.minutes) + '，占 ' + (Math.round(pct * 10) / 10) + '%';
      return '<circle class="chr-donut-seg" cx="50" cy="50" r="' + r + '" pathLength="100"' +
        ' stroke="' + esc(it.color) + '" stroke-width="' + stroke + '" fill="none"' +
        ' stroke-dasharray="' + dash + '" stroke-dashoffset="' + dashOffset + '"' +
        ' transform="rotate(-90 50 50)" tabindex="0" role="img" aria-label="' + esc(aria) + '"' +
        tipAttrs(it.name, [
          ['时长', fmtD(it.minutes)],
          ['占比', (Math.round(pct * 10) / 10) + '%'],
          ['记录', (it.count || 0) + ' 段']
        ]) + '></circle>';
    }).join('');

    var dur = splitMinutes(total);
    var center = '<div class="chr-donut-center" aria-hidden="true">' +
      '<span class="chr-donut-kicker">' + esc(opts.centerLabel || '全部记录') + '</span>' +
      '<span class="chr-donut-value">' + (dur.h ? dur.h + '<i>h</i> ' : '') + pad(dur.m) + '<i>m</i></span>' +
      '<span class="chr-donut-sub">' + esc(opts.centerSub || '') + '</span>' +
      '</div>';

    return '<div class="chr-donut" style="--d:' + size + 'px">' +
      '<svg class="chr-donut-svg" viewBox="0 0 100 100" role="img" aria-label="' +
      esc(opts.aria || '分类分布环形图') + '">' +
      '<circle class="chr-donut-track" cx="50" cy="50" r="' + r + '" stroke-width="' + stroke + '" fill="none"></circle>' +
      segs + '</svg>' + center + '</div>';
  }

  function catLegend(items, total) {
    var max = items.reduce(function (acc, it) { return Math.max(acc, it.minutes); }, 0) || 1;
    var rows = items.map(function (it) {
      var pct = total ? (it.minutes / total) * 100 : 0;
      return '<div class="chr-legrow" style="--cat:' + esc(it.color) + '"' + tipAttrs(it.name, [
        ['时长', fmtD(it.minutes)],
        ['占比', (Math.round(pct * 10) / 10) + '%'],
        ['记录', (it.count || 0) + ' 段']
      ]) + '>' +
        '<span class="chr-legdot"></span>' +
        '<span class="chr-legname">' + esc(it.name) + '</span>' +
        '<span class="chr-legbar"><i style="width:' + (it.minutes / max * 100).toFixed(1) + '%"></i></span>' +
        '<span class="chr-legpct">' + (Math.round(pct * 10) / 10).toFixed(1) + '%</span>' +
        '<span class="chr-legval">' + fmtC(it.minutes) + '</span>' +
        '</div>';
    }).join('');
    return '<div class="chr-legend">' + rows + '</div>';
  }

  /* ------------------------------------------------------------------ *
   * 分类堆叠柱 + 专注折线（周 / 月 / 年）
   * ------------------------------------------------------------------ */

  function stacked(opts) {
    opts = opts || {};
    var buckets = opts.buckets || [];
    var maxTotal = buckets.reduce(function (acc, b) { return Math.max(acc, b.total || 0); }, 0);
    var axis = niceAxis(opts.maxY || maxTotal);
    var height = opts.height || 238;
    var dense = buckets.length > 16;
    var gap = buckets.length > 24 ? 2 : buckets.length > 16 ? 4 : 6;

    var yHtml = '';
    var gridHtml = '';
    // 刻度数跟随 niceAxis 的步长，保证 y 轴是整数刻度（如 0 / 10h / 20h / 30h）。
    var ticks = Math.max(2, Math.round(axis.topH / axis.stepH));
    for (var t = ticks; t >= 0; t--) {
      var bottom = (t / ticks) * 100;
      yHtml += '<span class="chr-ylabel" style="bottom:' + bottom + '%">' +
        esc(axisLabel(axis.top * t / ticks)) + '</span>';
      gridHtml += '<i style="bottom:' + bottom + '%"></i>';
    }

    var cols = buckets.map(function (b) {
      var total = b.total || 0;
      var barPct = axis.top ? Math.min(100, total / axis.top * 100) : 0;
      var parts = '';
      if (total > 0) {
        (b.parts || []).forEach(function (p) {
          if (!p.minutes) return;
          parts += '<i class="chr-part' + (p.sleep ? ' is-sleep' : '') +
            '" style="height:' + (p.minutes / total * 100).toFixed(2) + '%;background:' + esc(p.color) + '"></i>';
        });
      }
      var rows = [
        ['记录总时长', fmtD(total)],
        ['专注', fmtD(b.focus || 0)],
        ['屏幕时间', fmtD(b.screen || 0)]
      ];
      (b.parts || []).slice().sort(function (a, bb) { return bb.minutes - a.minutes; })
        .slice(0, 4).forEach(function (p) {
          if (p.minutes) rows.push([p.name, fmtC(p.minutes), p.color]);
        });
      var aria = (b.title || '') + '，记录 ' + fmtD(total) + '，专注 ' + fmtD(b.focus || 0);
      return '<div class="chr-col' + (b.weekend ? ' is-weekend' : '') +
        (b.future ? ' is-future' : '') + (b.partial ? ' is-partial' : '') +
        (total ? '' : ' is-empty') +
        '" tabindex="0" role="img" aria-label="' + esc(aria) + '"' +
        tipAttrs(b.tipTitle || b.title || '', rows) + '>' +
        '<div class="chr-slot">' +
        '<div class="chr-bar" data-tip-point style="height:' + barPct.toFixed(2) + '%">' + parts + '</div>' +
        (total ? '' : '<span class="chr-empty-dash"></span>') +
        '</div></div>';
    }).join('');

    var focusHTML = '';
    var hasFocus = buckets.some(function (b) { return (b.focus || 0) > 0 && !b.future && !b.partial; });
    if (opts.showFocus !== false && hasFocus) {
      var points = [];
      var dots = '';
      buckets.forEach(function (b, i) {
        // 未来时段、以及年视图里当前未过完的月份不参与折线，
        // 避免折线被拉到 0 造成“断崖”的错觉。
        if (b.future || b.partial) return;
        var x = (i + 0.5) / buckets.length * 100;
        var y = 100 - Math.min(100, (b.focus || 0) / axis.top * 100);
        points.push([x, y]);
        if ((b.focus || 0) > 0) {
          dots += '<span class="chr-dot" style="left:' + x.toFixed(2) + '%;top:' + y.toFixed(2) + '%"></span>';
        }
      });
      if (points.length >= 2) {
        var d = 'M ' + points[0][0].toFixed(2) + ' 100 L ' +
          points.map(function (p) { return p[0].toFixed(2) + ' ' + p[1].toFixed(2); }).join(' L ') +
          ' L ' + points[points.length - 1][0].toFixed(2) + ' 100 Z';
        var gid = 'chr-grad-' + (++uid);
        focusHTML = '<svg class="chr-focus" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' +
          '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="var(--accent)" stop-opacity=".18"></stop>' +
          '<stop offset="100%" stop-color="var(--accent)" stop-opacity="0"></stop>' +
          '</linearGradient></defs>' +
          '<path class="chr-focus-area" fill="url(#' + gid + ')" d="' + d + '"></path>' +
          '<polyline class="chr-focus-line" vector-effect="non-scaling-stroke" points="' +
          points.map(function (p) { return p[0].toFixed(2) + ',' + p[1].toFixed(2); }).join(' ') +
          '"></polyline></svg>';
      }
      if (dots) focusHTML += '<div class="chr-dots" aria-hidden="true">' + dots + '</div>';
    }

    var xHtml = buckets.map(function (b) {
      return '<span class="chr-xlabel' + (b.xLabel ? '' : ' is-blank') +
        (b.future ? ' is-future' : '') + (b.partial ? ' is-partial' : '') + '">' +
        (b.xLabel || '') + '</span>';
    }).join('');

    return '<div class="chr-chart' + (dense ? ' is-dense' : '') +
      '" style="--chr-h:' + height + 'px;--chr-gap:' + gap + 'px">' +
      '<div class="chr-yaxis" aria-hidden="true">' + yHtml + '</div>' +
      '<div class="chr-plot">' +
      '<div class="chr-gridlines" aria-hidden="true">' + gridHtml + '</div>' +
      '<div class="chr-cols">' + cols + '</div>' + focusHTML +
      '</div>' +
      '<div class="chr-xaxis" aria-hidden="true">' + xHtml + '</div>' +
      '</div>';
  }

  /* ------------------------------------------------------------------ *
   * 日视图：24 小时 × 10 分钟活动矩阵
   * ------------------------------------------------------------------ */

  function hourMatrix(opts) {
    opts = opts || {};
    var sessions = opts.sessions || [];
    var cells = [];
    for (var i = 0; i < 144; i++) cells.push({ cats: {}, apps: {}, total: 0 });

    sessions.forEach(function (s) {
      var start = Math.max(0, s.start || 0);
      var end = Math.min(1440, s.end || 0);
      if (end <= start) return;
      for (var qi = Math.floor(start / 10); qi <= Math.floor((end - 1) / 10); qi++) {
        var from = Math.max(start, qi * 10);
        var to = Math.min(end, qi * 10 + 10);
        var dur = to - from;
        if (dur <= 0) continue;
        var cell = cells[qi];
        cell.total += dur;
        cell.cats[s.category] = (cell.cats[s.category] || 0) + dur;
        if (s.appId) cell.apps[s.appId] = (cell.apps[s.appId] || 0) + dur;
      }
    });

    function topOf(map) {
      var best = null, bestMin = 0;
      Object.keys(map).forEach(function (id) {
        if (map[id] > bestMin) { best = id; bestMin = map[id]; }
      });
      return best;
    }

    var cellHTML = '';
    for (var h = 0; h < 24; h++) {
      for (var q = 0; q < 6; q++) {
        var idx = h * 6 + q;
        var cell = cells[idx];
        var startMin = h * 60 + q * 10;
        var endMin = startMin + 10;
        var catId = topOf(cell.cats);
        var appId = topOf(cell.apps);
        var cat = catId ? TT.CAT[catId] : null;
        var app = appId ? TT.APP[appId] : null;
        var style = '';
        var rows;
        var cls = 'chr-cell chr-hcell';
        if (cell.total > 0 && cat) {
          var cov = clamp(cell.total / 10, 0, 1);
          style = ' style="--cat:' + esc(cat.color) + ';--cov:' + Math.round(38 + cov * 62) + '%"';
          rows = [
            [app ? app.short : '记录', fmtC(cell.total), cat.color],
            ['分类', cat.name],
            ['覆盖', Math.round(cov * 100) + '%']
          ];
        } else {
          cls += ' is-empty';
          rows = [['这段时间', '未记录']];
        }
        cellHTML += '<div class="' + cls + '" data-cell' +
          tipAttrs(minLabel(startMin) + ' – ' + minLabel(endMin), rows) + style + '></div>';
      }
    }

    var hoursHTML = '';
    for (var hh = 0; hh < 24; hh += 3) {
      hoursHTML += '<span>' + pad(hh) + '</span>';
    }

    var nowHTML = '';
    if (opts.nowMin != null && opts.isToday) {
      nowHTML = '<span class="chr-now" style="left:' + (opts.nowMin / 1440 * 100).toFixed(2) + '%" aria-hidden="true"></span>';
    }

    return '<div class="chr-hours-wrap" style="--cell-h:' + (opts.cellHeight || 15) + 'px">' +
      '<div class="chr-hours" data-roving data-flow="col" data-step="6" tabindex="0" role="img" aria-label="' +
      esc(opts.aria || '一天的活动矩阵，每格十分钟') + '">' + cellHTML + '</div>' +
      nowHTML +
      '<div class="chr-haxis" aria-hidden="true">' + hoursHTML + '</div>' +
      '</div>';
  }

  /* ------------------------------------------------------------------ *
   * 周视图：7 天 × 24 小时节奏热力
   * ------------------------------------------------------------------ */

  function weekHeat(opts) {
    opts = opts || {};
    var days = (opts.daily || []).slice(0, 7);
    var cells = [];
    for (var h = 0; h < 24; h++) {
      for (var d = 0; d < 7; d++) {
        var day = days[d];
        var acc = {};
        var total = 0;
        if (day) {
          day.sessions.forEach(function (s) {
            var from = Math.max(Math.max(0, s.start || 0), h * 60);
            var to = Math.min(Math.min(1440, s.end || 0), h * 60 + 60);
            if (to > from) {
              total += to - from;
              acc[s.category] = (acc[s.category] || 0) + (to - from);
            }
          });
        }
        var topId = null, topMin = 0;
        Object.keys(acc).forEach(function (id) {
          if (acc[id] > topMin) { topId = id; topMin = acc[id]; }
        });
        var cat = topId ? TT.CAT[topId] : null;
        var style = '';
        var rows;
        if (total > 0 && cat) {
          style = ' style="--cat:' + esc(cat.color) + ';--cov:' +
            Math.round(26 + clamp(total / 60, 0, 1) * 74) + '%"';
          rows = [
            [cat.name, fmtC(topMin), cat.color],
            ['这一小时', fmtC(total)]
          ];
        } else {
          rows = [['这一小时', '未记录']];
        }
        var title = (day ? day.weekday + ' ' + day.shortLabel : WEEKDAYS[d]) + ' · ' + pad(h) + ':00';
        cells.push('<div class="chr-cell chr-hourcell' + (total ? '' : ' is-empty') +
          '" data-cell' + tipAttrs(title, rows) + style + '></div>');
      }
    }

    var labels = WEEKDAYS.map(function (w) { return '<span>' + w.slice(1) + '</span>'; }).join('');
    var hours = '';
    for (var hh = 0; hh < 24; hh += 3) hours += '<span>' + pad(hh) + '</span>';

    return '<div class="chr-week">' +
      '<div class="chr-weekmain">' +
      '<div class="chr-weeklabels" aria-hidden="true">' + labels + '</div>' +
      '<div class="chr-weekgrid" data-roving data-flow="col" data-step="7" tabindex="0" role="img" aria-label="' +
      esc(opts.aria || '一周小时节奏热力图') + '">' + cells.join('') + '</div>' +
      '</div>' +
      '<div class="chr-weekaxis" aria-hidden="true">' + hours + '</div>' +
      '</div>';
  }

  /* ------------------------------------------------------------------ *
   * 月视图：月历热力图
   * ------------------------------------------------------------------ */

  function monthCalendar(opts) {
    opts = opts || {};
    var daily = opts.daily || [];
    var levelFor = heatScale(daily);
    var first = daily[0] ? daily[0].date : new Date();
    var offset = (first.getDay() + 6) % 7;
    var cells = [];
    for (var i = 0; i < offset; i++) cells.push('<div class="chr-cell is-out"></div>');

    daily.forEach(function (d) {
      var level = d.hasData && !d.isFuture ? levelFor(d.focus) : 0;
      var cls = 'chr-cell chr-mcell' + (d.isToday ? ' is-today' : '') + (d.isFuture ? ' is-future' : '');
      var rows = [
        ['记录', d.hasData ? fmtD(d.total) : '—'],
        ['专注', d.hasData ? fmtD(d.focus) : '—']
      ];
      if (d.hasData && d.categoryTotals && d.categoryTotals.length) {
        rows.push([d.categoryTotals[0].name, fmtC(d.categoryTotals[0].minutes), d.categoryTotals[0].color]);
      }
      cells.push('<div class="' + cls + '" data-level="' + level + '" data-cell' +
        tipAttrs(d.dateLabel + (d.isToday ? ' · 今天' : ''), rows) + '>' +
        '<span class="chr-mnum">' + d.dayNumber + '</span>' +
        (d.hasData ? '<span class="chr-mfocus">' + fmtC(d.focus) + '</span>' : '') +
        '</div>');
    });

    var head = WEEK_NARROW.map(function (w) { return '<span>' + w + '</span>'; }).join('');
    return '<div class="chr-month">' +
      '<div class="chr-mhead" aria-hidden="true">' + head + '</div>' +
      '<div class="chr-mgrid" data-roving data-flow="row" data-step="7" tabindex="0" role="img" aria-label="' +
      esc(opts.aria || '月历热力图') + '">' + cells.join('') + '</div>' +
      '</div>';
  }

  /* ------------------------------------------------------------------ *
   * 年视图：GitHub 风格全年热力图
   * ------------------------------------------------------------------ */

  function yearHeat(opts) {
    opts = opts || {};
    var daily = opts.daily || [];
    var year = opts.year || new Date().getFullYear();
    var first = new Date(year, 0, 1);
    var last = new Date(year, 11, 31);
    var gridStart = TT.date.startOfWeek(first);
    var gridEnd = TT.date.addDays(TT.date.startOfWeek(last), 6);
    var weeks = Math.round(TT.date.daysBetween(gridStart, gridEnd) / 7) + 1;
    var byKey = {};
    daily.forEach(function (d) { byKey[d.key] = d; });
    var levelFor = heatScale(daily);

    var cells = [];
    for (var w = 0; w < weeks; w++) {
      for (var r = 0; r < 7; r++) {
        var date = TT.date.addDays(gridStart, w * 7 + r);
        if (date < first || date > last) {
          cells.push('<div class="chr-cell is-out"></div>');
          continue;
        }
        var key = TT.date.keyOf(date);
        var st = byKey[key];
        var level = st && st.hasData ? levelFor(st.focus) : 0;
        var weekday = WEEKDAYS[r];
        cells.push('<div class="chr-cell chr-ycell" data-level="' + level + '" data-cell' +
          tipAttrs((date.getMonth() + 1) + '月' + date.getDate() + '日 · ' + weekday, [
            ['记录', st && st.hasData ? fmtD(st.total) : '—'],
            ['专注', st && st.hasData ? fmtD(st.focus) : '—']
          ]) + '></div>');
      }
    }

    var monthLabels = '';
    for (var m = 0; m < 12; m++) {
      var md = new Date(year, m, 1);
      var wi = Math.floor(TT.date.daysBetween(gridStart, md) / 7);
      if (wi < 0) wi = 0;
      monthLabels += '<span class="chr-ylabel-m" style="grid-column:' + (wi + 1) + ' / span 3">' +
        (m + 1) + '月</span>';
    }

    var weekdayLabels = '';
    for (var wd = 0; wd < 7; wd++) {
      weekdayLabels += '<span>' + (wd === 0 ? '一' : wd === 2 ? '三' : wd === 4 ? '五' : wd === 6 ? '日' : '') + '</span>';
    }

    return '<div class="chr-year">' +
      '<div class="chr-year-scroll">' +
      '<div class="chr-year-inner">' +
      '<div class="chr-year-months" aria-hidden="true" style="grid-template-columns:repeat(' + weeks + ',minmax(0,1fr))">' +
      monthLabels + '</div>' +
      '<div class="chr-year-body">' +
      '<div class="chr-year-weekdays" aria-hidden="true">' + weekdayLabels + '</div>' +
      '<div class="chr-year-grid" data-roving data-flow="col" data-step="7" tabindex="0" role="img" aria-label="' +
      esc(opts.aria || (year + ' 年专注热力图')) + '">' + cells.join('') + '</div>' +
      '</div>' +
      '</div>' +
      '</div>' +
      heatLegend(opts.legend || '专注强度') +
      '</div>';
  }

  /* ------------------------------------------------------------------ *
   * 热力 legend
   * ------------------------------------------------------------------ */

  function heatLegend(label) {
    var dots = '';
    for (var i = 0; i < 5; i++) dots += '<i class="chr-heat-dot" data-level="' + i + '"></i>';
    return '<div class="chr-heatlegend" aria-hidden="true">' +
      '<span class="chr-heat-label">' + esc(label) + '</span>' +
      '<span class="chr-heat-scale"><span>少</span>' + dots + '<span>多</span></span>' +
      '</div>';
  }

  TT.charts = {
    donut: donut,
    catLegend: catLegend,
    stacked: stacked,
    hourMatrix: hourMatrix,
    weekHeat: weekHeat,
    monthCalendar: monthCalendar,
    yearHeat: yearHeat,
    heatLegend: heatLegend,
    niceAxis: niceAxis,
    tipAttrs: tipAttrs,
    attach: attach,
    hideTip: hideTip
  };
})(typeof window !== 'undefined' ? window : globalThis);
