/*!
 * 时迹 · 应用壳 / 路由 / 弹层 / Toast
 * app.js — 最后加载，串联各页面模块。
 */
(function (root) {
  'use strict';
  var TT = root.TT;
  if (!TT) return;
  var icon = TT.icons.icon;
  var esc = TT.u.escape;

  TT.views = TT.views || {};
  TT.state = {
    view: 'today',
    todayKey: TT.todayKey,
    todayDate: TT.today,
    insightPeriod: 'week',
    insightAnchor: TT.today,
    deviceFilter: 'all',
    theme: (TT.settings && TT.settings.theme) || 'light'
  };

  var els = {
    views: {
      today: document.getElementById('view-today'),
      insights: document.getElementById('view-insights'),
      devices: document.getElementById('view-devices'),
      privacy: document.getElementById('view-privacy')
    },
    title: document.getElementById('topbar-title'),
    sub: document.getElementById('topbar-sub'),
    theme: document.getElementById('theme-toggle'),
    quickAdd: document.getElementById('quick-add'),
    modalRoot: document.getElementById('modal-root'),
    toastRoot: document.getElementById('toast-root'),
    tooltip: document.getElementById('chart-tooltip')
  };

  var META = {
    today: { title: '今天', sub: '' },
    insights: { title: '洞察', sub: '看见时间，才能重新安排时间' },
    devices: { title: '设备与同步', sub: '4 台设备 · 自动采集已开启' },
    privacy: { title: '数据与隐私', sub: '本机采集 · 数据与权限' }
  };

  /* ------------------------------------------------------------------ *
   * 图标 & 顶栏
   * ------------------------------------------------------------------ */
  function hydrateIcons(scope) {
    (scope || document).querySelectorAll('[data-icon]').forEach(function (el) {
      el.innerHTML = icon(el.getAttribute('data-icon'));
    });
  }

  function applyTheme(theme) {
    TT.state.theme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    if (els.theme) els.theme.innerHTML = icon(theme === 'dark' ? 'sun' : 'moon');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#121110' : '#F5F2EC');
    TT.saveSettings({ theme: theme });
  }

  function trackingOn() {
    return !TT.settings || TT.settings.liveTracking !== false;
  }

  function isNative() { return !!TT.nativeMode; }

  function deviceCount() {
    return (TT.DEVICES && TT.DEVICES.length) || 0;
  }

  function updateTopbar() {
    var view = TT.state.view;
    var on = trackingOn();
    if (els.title) els.title.textContent = META[view].title;
    if (els.sub) {
      if (view === 'today') {
        var stats = TT.getDayStats(TT.state.todayDate);
        if (isNative()) {
          els.sub.textContent = stats.dateLabel + ' · ' + (on
            ? '本机采集进行中 · 数据保存在本机'
            : '本机采集已暂停，点右上角继续');
        } else {
          els.sub.textContent = stats.dateLabel + ' · ' + (stats.hasData
            ? (on ? '自动记录中，' + deviceCount() + ' 台设备已同步' : '自动采集已暂停，点右上角继续')
            : '还没有记录，点击「补记时间」开始');
        }
      } else if (view === 'devices') {
        els.sub.textContent = deviceCount() + ' 台设备 · ' + (on ? '自动采集已开启' : '自动采集已暂停');
      } else {
        els.sub.textContent = META[view].sub;
      }
    }
  }

  function updateTrackingShell() {
    var on = trackingOn();
    var pill = document.querySelector('.live-pill');
    if (pill) {
      pill.classList.toggle('is-paused', !on);
      pill.setAttribute('aria-label', on ? '正在自动记录，点击查看设备' : '自动采集已暂停，点击查看设备');
      pill.setAttribute('title', on ? '正在自动记录，点击查看设备' : '自动采集已暂停，点击查看设备');
      var txt = pill.querySelector('.live-pill-text');
      if (txt) txt.textContent = isNative() ? (on ? '本机记录中' : '已暂停') : (on ? '自动追踪中' : '已暂停');
    }
    var label = document.getElementById('sync-status-label');
    if (label) label.textContent = isNative() ? (on ? '本机采集' : '已暂停') : (on ? '自动追踪中' : '自动追踪已暂停');
    var dot = document.getElementById('sync-status-dot');
    if (dot) dot.style.color = on ? 'var(--green)' : 'var(--ink-4)';
    var sub = document.getElementById('sync-sub');
    if (sub) sub.textContent = isNative() ? '数据只保存在这台 Mac' : (on ? '所有设备已同步 · 刚刚' : '暂停期间不会记录新时间');
    var navDot = document.querySelector('.side-nav [data-nav="today"] .nav-dot');
    if (navDot) navDot.classList.toggle('is-paused', !on);
    updateTopbar();
  }

  /* ------------------------------------------------------------------ *
   * 路由
   * ------------------------------------------------------------------ */
  var navEls = Array.prototype.slice.call(document.querySelectorAll('[data-nav]'));
  function routeFromHash() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    return h === 'insights' || h === 'devices' || h === 'privacy' ? h : 'today';
  }

  function setActiveNav(view) {
    navEls.forEach(function (el) {
      var on = el.getAttribute('data-nav') === view;
      el.classList.toggle('active', on);
      if (on) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    });
  }

  var isRendering = false;
  function navigate(view, opts) {
    opts = opts || {};
    if (!els.views[view]) view = 'today';
    if (TT.state.view === view && !opts.force) {
      updateTopbar();
      setActiveNav(view);
      if (opts.refresh !== false) renderView(view);
      return;
    }
    TT.state.view = view;
    if (!opts.fromPop) {
      var hash = '#' + view;
      if (location.hash !== hash) {
        try {
          if (opts.replace) history.replaceState(null, '', hash);
          else history.pushState(null, '', hash);
        } catch (e) { location.hash = hash; }
      }
    }
    updateTopbar();
    setActiveNav(view);
    renderView(view);
    if (!opts.keepScroll) window.scrollTo(0, 0);
  }

  function renderView(view) {
    if (isRendering) return;
    isRendering = true;
    Object.keys(els.views).forEach(function (key) {
      els.views[key].hidden = key !== view;
    });
    var container = els.views[view];
    var mod = TT.views[view];
    if (mod && typeof mod.render === 'function') {
      try {
        mod.render(container);
      } catch (err) {
        console.error('[时迹] 页面渲染失败:', view, err);
        container.innerHTML = '<div class="card card-pad"><div class="empty"><div class="empty-ico">' + icon('warning') + '</div><div class="empty-title">这一页暂时出了点问题</div><div class="empty-desc">' + esc(err.message) + '</div></div></div>';
      }
    } else {
      container.innerHTML = '<div class="card card-pad"><div class="empty"><div class="empty-ico">' + icon('clock') + '</div><div class="empty-title">模块加载中</div><div class="empty-desc">' + esc(view) + ' 页面还没有注册。</div></div></div>';
    }
    isRendering = false;
  }

  navEls.forEach(function (el) {
    el.addEventListener('click', function (e) {
      if (el.tagName === 'A') e.preventDefault();
      var view = el.getAttribute('data-nav');
      if (view) navigate(view, { refresh: true });
    });
  });

  window.addEventListener('popstate', function () {
    navigate(routeFromHash(), { fromPop: true });
  });
  window.addEventListener('hashchange', function () {
    var target = routeFromHash();
    if (target !== TT.state.view) navigate(target, { fromPop: true });
  });

  /* ------------------------------------------------------------------ *
   * 弹层
   * ------------------------------------------------------------------ */
  var activeModal = null;
  var lastFocused = null;

  function modal(opts) {
    opts = opts || {};
    closeModal(true);
    lastFocused = document.activeElement;

    var backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    if (opts.title) backdrop.setAttribute('aria-label', String(opts.title).replace(/<[^>]+>/g, ''));

    var modalEl = document.createElement('div');
    modalEl.className = 'modal' + (opts.size === 'wide' ? ' modal-wide' : opts.size === 'narrow' ? ' modal-narrow' : '');
    modalEl.setAttribute('tabindex', '-1');

    var actions = opts.actions || [];
    var actionsHTML = actions.map(function (a, i) {
      return '<button type="button" class="btn ' + (a.variant ? 'btn-' + a.variant : '') + '" data-action="' + i + '">' +
        (a.icon ? icon(a.icon) : '') + '<span>' + esc(a.label) + '</span></button>';
    }).join('');

    modalEl.innerHTML =
      '<div class="modal-head">' +
        '<div class="modal-head-text">' +
          (opts.kicker ? '<div class="kicker" style="margin-bottom:6px">' + opts.kicker + '</div>' : '') +
          '<h2 class="modal-title">' + (opts.title || '') + '</h2>' +
          (opts.subtitle ? '<p class="modal-sub">' + opts.subtitle + '</p>' : '') +
        '</div>' +
        '<button type="button" class="modal-close" aria-label="关闭">' + icon('close') + '</button>' +
      '</div>' +
      '<div class="modal-body">' + (opts.content || '') + '</div>' +
      (actionsHTML ? '<div class="modal-foot">' + (opts.footLeft || '') + actionsHTML + '</div>' : '');

    backdrop.appendChild(modalEl);
    els.modalRoot.appendChild(backdrop);
    document.body.classList.add('modal-open');

    function close(silent) {
      if (!activeModal || activeModal.backdrop !== backdrop) return;
      backdrop.remove();
      document.body.classList.remove('modal-open');
      activeModal = null;
      if (!silent && lastFocused && lastFocused.focus) {
        try { lastFocused.focus({ preventScroll: true }); } catch (e) { /* noop */ }
      }
      if (typeof opts.onClose === 'function') opts.onClose();
    }

    var ctx = { el: modalEl, backdrop: backdrop, close: close };
    activeModal = ctx;

    modalEl.querySelector('.modal-close').addEventListener('click', function () { close(); });
    backdrop.addEventListener('mousedown', function (e) {
      if (e.target === backdrop && opts.dismissible !== false) close();
    });
    modalEl.querySelectorAll('[data-action]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var a = actions[Number(btn.getAttribute('data-action'))];
        if (!a) return;
        var result;
        if (typeof a.onClick === 'function') {
          result = a.onClick(ctx);
          if (result === false) return;
        }
        if (result === true || a.closeOnClick !== false) close();
      });
    });
    modalEl.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && opts.dismissible !== false) { e.stopPropagation(); close(); }
      if (e.key === 'Tab') {
        var focusables = modalEl.querySelectorAll('button, [href], input, textarea, select, [tabindex]:not([tabindex="-1"])');
        if (!focusables.length) return;
        var first = focusables[0], last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });

    if (typeof opts.onMount === 'function') {
      try { opts.onMount(ctx); } catch (err) { console.error(err); }
    }
    setTimeout(function () {
      var target = modalEl.querySelector('[autofocus]') || modalEl.querySelector('input, textarea, select, button.btn-primary') || modalEl;
      try { target.focus({ preventScroll: true }); } catch (e) { /* noop */ }
    }, 40);
    return ctx;
  }

  function closeModal(silent) {
    if (activeModal) activeModal.close(silent);
  }

  function toast(message, opts) {
    opts = opts || {};
    var el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = (opts.icon ? icon(opts.icon) : icon('check')) + '<span>' + esc(message) + '</span>';
    els.toastRoot.appendChild(el);
    setTimeout(function () {
      el.classList.add('out');
      setTimeout(function () { el.remove(); }, 260);
    }, opts.duration || 2600);
  }

  function confirmDialog(opts) {
    return new Promise(function (resolve) {
      var settled = false;
      modal({
        size: 'narrow',
        title: opts.title || '确认操作',
        content: '<p style="font-size:13px;line-height:1.65;color:var(--ink-2)">' + (opts.message || '') + '</p>',
        dismissible: true,
        actions: [
          { label: opts.cancelText || '取消', variant: 'ghost', onClick: function () { settled = true; resolve(false); } },
          { label: opts.confirmText || '确认', variant: opts.danger ? 'danger' : 'primary', onClick: function () { settled = true; resolve(true); } }
        ],
        onClose: function () { if (!settled) resolve(false); }
      });
    });
  }

  TT.ui = {
    modal: modal,
    closeModal: closeModal,
    toast: toast,
    confirm: confirmDialog,
    icons: TT.icons,
    updateTopbar: updateTopbar,
    renderView: renderView
  };

  /* ------------------------------------------------------------------ *
   * 欢迎 / 关于 / 重置
   * ------------------------------------------------------------------ */
  function aboutContent() {
    return '' +
      '<div style="display:grid;gap:10px">' +
        '<div class="feature-row"><span class="feature-ico" style="--f:#3B72F6">' + icon('bolt') + '</span><div><div class="feature-title">自动采集，不用「开始计时」</div><div class="feature-desc">每台设备上的 Agent 只记录当前前台应用与窗口标题，空闲时自动暂停，不截屏、不记录内容。</div></div></div>' +
        '<div class="feature-row"><span class="feature-ico" style="--f:#12A594">' + icon('sync') + '</span><div><div class="feature-title">跨端汇总成一条时间线</div><div class="feature-desc">Mac、iPhone、iPad、Windows 的记录按时间轴合并，设备之间自动接力，云端只保存结构化摘要。</div></div></div>' +
        '<div class="feature-row"><span class="feature-ico" style="--f:#F26B3A">' + icon('edit') + '</span><div><div class="feature-title">空白时段，由你补上意义</div><div class="feature-desc">自动记录只解决「 App 用了多久」，空白时段可以补记「我在做什么」，报告因此更完整。</div></div></div>' +
        '<div class="feature-row"><span class="feature-ico" style="--f:#7C5CFC">' + icon('insights') + '</span><div><div class="feature-title">日 / 周 / 月 / 年洞察</div><div class="feature-desc">参考 Calflow 的信息层级：概览、分布、趋势、排行，再给出可以行动的小结论。</div></div></div>' +
      '</div>' +
      '<div class="demo-note">' + icon('info') + '<span><strong>这是一个可交互 Demo。</strong>自动采集数据由本地模拟生成，补记与分类修改会保存在浏览器中，刷新不丢失；正式版由各端 Agent 真实采集。</span></div>';
  }

  function openAbout() {
    modal({
      size: 'wide',
      kicker: '<span style="color:var(--accent)">' + icon('sparkle') + ' ABOUT</span>',
      title: '时迹 · 让每一段时间都有迹可循',
      subtitle: '跨设备、自动、无需手动开始计时的时间记录工具。',
      content: aboutContent(),
      actions: [{ label: '开始体验', variant: 'primary', icon: 'arrowRight' }]
    });
  }

  function openWelcome() {
    modal({
      size: 'wide',
      kicker: '<span style="color:var(--accent)">' + icon('sparkle') + ' WELCOME TO SHIJI</span>',
      title: '不用开始计时，<br>时间自己会留下痕迹。',
      subtitle: '时迹会自动汇总每一台设备、每一个应用的使用时间，并把它们变成看得懂的日 / 周 / 月 / 年报告。',
      content: aboutContent(),
      dismissible: false,
      actions: [{ label: '开始体验', variant: 'primary', icon: 'arrowRight' }],
      onClose: function () { TT.saveSettings({ welcomeSeen: true }); }
    });
  }

  function resetDemo() {
    confirmDialog({
      title: '重置演示数据？',
      message: '所有手动补记、分类修改和主题设置都会被清空，模拟数据会重新生成。',
      confirmText: '重置并刷新',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      TT.resetDemo();
      TT.saveSettings({ welcomeSeen: false });
      location.hash = '#today';
      location.reload();
    });
  }

  function bindClick(id, fn) {
    [document.getElementById(id)].forEach(function (el) { if (el) el.addEventListener('click', fn); });
  }
  ['side-about', 'foot-about'].forEach(function (id) { bindClick(id, openAbout); });
  ['side-reset', 'foot-reset'].forEach(function (id) { bindClick(id, resetDemo); });

  /* ------------------------------------------------------------------ *
   * 主题 / 全局按钮 / 启动
   * ------------------------------------------------------------------ */
  applyTheme(TT.state.theme);
  els.theme.addEventListener('click', function () {
    applyTheme(TT.state.theme === 'dark' ? 'light' : 'dark');
    if (TT.state.view === 'insights' && TT.views.insights && TT.views.insights.onThemeChange) TT.views.insights.onThemeChange();
  });

  els.quickAdd.addEventListener('click', function () {
    var open = function () {
      if (TT.views.today && TT.views.today.openManualEntry) TT.views.today.openManualEntry(TT.state.todayDate);
      else toast('时间线模块还没有准备好', { icon: 'info' });
    };
    if (TT.state.view !== 'today') navigate('today');
    setTimeout(open, 80);
  });

  hydrateIcons(document);
  document.getElementById('brand-mark').innerHTML = TT.icons.brand(36);
  document.getElementById('mobile-brand-mark').innerHTML = TT.icons.brand(30);
  document.getElementById('sync-devices').innerHTML = TT.DEVICES.map(function (d) {
    return '<span class="sync-device" style="--device-color:' + d.color + '" title="' + esc(d.name) + '">' + icon(d.kind === 'laptop' ? 'laptop' : d.kind === 'phone' ? 'phone' : d.kind === 'tablet' ? 'tablet' : 'desktop') + '</span>';
  }).join('') + '<span class="sync-more">全部在线</span>';

  updateTopbar();
  updateTrackingShell();
  TT.on('settings:changed', updateTrackingShell);
  navigate(routeFromHash(), { replace: true, fromPop: true });

  var params = new URLSearchParams(location.search);
  if (!TT.settings.welcomeSeen && params.get('welcome') !== '0') {
    setTimeout(openWelcome, 480);
  }

  // 数据变化时刷新顶栏描述；今天页自己重绘，洞察/设备页在可见时重绘
  TT.on('data:changed', function (e) {
    updateTopbar();
    if (!e || e.source === 'reset') return;
    if (TT.state.view === 'insights' || TT.state.view === 'devices' || TT.state.view === 'privacy') {
      renderView(TT.state.view);
    }
  });

  // 暴露给自动化测试 / 调试
  TT.debug = {
    navigate: navigate,
    openWelcome: openWelcome,
    openAbout: openAbout,
    resetDemo: resetDemo
  };
})(window);
