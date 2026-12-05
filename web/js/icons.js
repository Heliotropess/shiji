/*! 时迹 · 图标库（内联 SVG，无外部依赖） */
(function (root) {
  'use strict';
  var TT = root.TT = root.TT || {};

  function svg(paths, viewBox, extra) {
    return '<svg class="ico" viewBox="' + (viewBox || '0 0 24 24') + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (extra || '') + '>' + paths + '</svg>';
  }

  var P = {
    today: '<rect x="3.2" y="4.6" width="17.6" height="16.2" rx="4.2"/><path d="M3.5 9.3h17"/><path d="M7.6 3v3.2M16.4 3v3.2"/><circle cx="12" cy="15" r="2.2" fill="currentColor" stroke="none"/>',
    insights: '<path d="M4 19.4V13"/><path d="M9.3 19.4V8.7"/><path d="M14.7 19.4V4.6"/><path d="M20 19.4v-7.6"/><path d="M2.8 19.6h18.4"/>',
    devices: '<rect x="2.8" y="4.2" width="12.6" height="9.6" rx="2"/><path d="M6.2 17.4h6.2"/><path d="M9.1 13.8v3.6"/><rect x="16" y="8.4" width="5.2" height="11.2" rx="1.8"/>',
    settings: '<circle cx="12" cy="12" r="3.1"/><path d="M19.2 12a7.2 7.2 0 0 0-.09-1.1l1.8-1.4-1.8-3.1-2.1.85a7.4 7.4 0 0 0-1.9-1.1L14.8 3.9h-3.6l-.32 2.25a7.4 7.4 0 0 0-1.9 1.1L6.9 6.4 5.1 9.5l1.8 1.4a7.2 7.2 0 0 0 0 2.2l-1.8 1.4 1.8 3.1 2.1-.85a7.4 7.4 0 0 0 1.9 1.1l.32 2.25h3.6l.32-2.25a7.4 7.4 0 0 0 1.9-1.1l2.1.85 1.8-3.1-1.8-1.4c.06-.36.09-.73.09-1.1Z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    check: '<path d="m4.5 12.5 4.6 4.6L19.5 6.7"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    chevronLeft: '<path d="m14.5 5-7 7 7 7"/>',
    chevronRight: '<path d="m9.5 5 7 7-7 7"/>',
    arrowUp: '<path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/>',
    arrowDown: '<path d="M12 5v14M5.5 12.5 12 19l6.5-6.5"/>',
    arrowRight: '<path d="M4 12h16M14 6l6 6-6 6"/>',
    sparkle: '<path d="M12 3.2c.6 4.6 2.4 6.4 7 7-4.6.6-6.4 2.4-7 7-.6-4.6-2.4-6.4-7-7 4.6-.6 6.4-2.4 7-7Z"/><path d="M19 15.5c.25 1.9 1 2.65 2.9 2.9-1.9.25-2.65 1-2.9 2.9-.25-1.9-1-2.65-2.9-2.9 1.9-.25 2.65-1 2.9-2.9Z"/>',
    bolt: '<path d="M13.2 2.8 4.8 13.4h6.1L10.8 21.2l8.4-10.6h-6.1l.1-7.8Z"/>',
    moon: '<path d="M20.2 14.6A8.4 8.4 0 0 1 9.4 3.8 8.6 8.6 0 1 0 20.2 14.6Z"/>',
    sun: '<circle cx="12" cy="12" r="4.1"/><path d="M12 2.8v2.2M12 19v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.8 12h2.2M19 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6"/>',
    sync: '<path d="M20.2 11a8.2 8.2 0 0 0-14.3-4.8L3.6 8.6"/><path d="M3.6 4.4v4.2h4.2"/><path d="M3.8 13a8.2 8.2 0 0 0 14.3 4.8l2.3-2.4"/><path d="M20.4 19.6v-4.2h-4.2"/>',
    shield: '<path d="M12 3 5 6v5.2c0 4.4 2.9 7.8 7 9.8 4.1-2 7-5.4 7-9.8V6l-7-3Z"/><path d="m9.2 12 1.9 1.9 3.8-4"/>',
    cloud: '<path d="M7.2 18.4h9.6a4 4 0 0 0 .5-8A5.6 5.6 0 0 0 6.6 11a3.8 3.8 0 0 0 .6 7.4Z"/>',
    wifi: '<path d="M3.5 9.2a13 13 0 0 1 17 0"/><path d="M6.5 12.5a8.6 8.6 0 0 1 11 0"/><path d="M9.5 15.8a4.2 4.2 0 0 1 5 0"/><circle cx="12" cy="19.2" r="1" fill="currentColor" stroke="none"/>',
    laptop: '<rect x="4.2" y="4.8" width="15.6" height="10.2" rx="1.8"/><path d="M2.2 18.4h19.6"/><path d="M8.5 18.4h7"/>',
    phone: '<rect x="6.4" y="2.4" width="11.2" height="19.2" rx="3"/><path d="M10.4 5h3.2"/><circle cx="12" cy="18.2" r="1" fill="currentColor" stroke="none"/>',
    tablet: '<rect x="4.4" y="2.6" width="15.2" height="18.8" rx="2.8"/><circle cx="12" cy="18.4" r=".9" fill="currentColor" stroke="none"/>',
    desktop: '<rect x="3" y="4" width="18" height="12.2" rx="2"/><path d="M9 20h6M12 16.2V20"/>',
    clock: '<circle cx="12" cy="12" r="8.6"/><path d="M12 7.4V12l3.1 1.8"/>',
    calendar: '<rect x="3.4" y="5" width="17.2" height="15.6" rx="3.2"/><path d="M3.8 9.4h16.4M8.4 3.2v3.4M15.6 3.2v3.4"/>',
    focus: '<circle cx="12" cy="12" r="8.4"/><circle cx="12" cy="12" r="4.4"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>',
    music: '<path d="M9 17.5V5.8l9-1.8v11.7"/><circle cx="6.8" cy="17.6" r="2.2"/><circle cx="15.8" cy="15.7" r="2.2"/>',
    report: '<path d="M7 3.2h7.4L20 8.8v12a1.8 1.8 0 0 1-1.8 1.8H7a1.8 1.8 0 0 1-1.8-1.8V5A1.8 1.8 0 0 1 7 3.2Z"/><path d="M14 3.5v5.6h5.6"/><path d="M9 13h6M9 16.6h4"/>',
    edit: '<path d="M4 20h4.2L19 9.2a2.1 2.1 0 0 0-3-3L5 17.2 4 20Z"/><path d="m14.8 7.4 3 3"/>',
    trash: '<path d="M4.5 7h15"/><path d="M9.2 7V4.6h5.6V7"/><path d="M6.6 7l.9 12.3a1.8 1.8 0 0 0 1.8 1.7h5.4a1.8 1.8 0 0 0 1.8-1.7L17.4 7"/><path d="M10.2 11v6M13.8 11v6"/>',
    more: '<circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
    play: '<path d="m8 5 11 7-11 7V5Z"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    refresh: '<path d="M20 11.6A8 8 0 1 0 18 17"/><path d="M20.4 5.2v6.4H14"/>',
    filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
    search: '<circle cx="10.8" cy="10.8" r="6.2"/><path d="m15.4 15.4 4.2 4.2"/>',
    info: '<circle cx="12" cy="12" r="8.8"/><path d="M12 11v5.4"/><circle cx="12" cy="7.9" r="1" fill="currentColor" stroke="none"/>',
    warning: '<path d="M10.3 3.9 2.6 17.3A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.7L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4.4"/><circle cx="12" cy="16.7" r="1" fill="currentColor" stroke="none"/>',
    lock: '<rect x="4.8" y="10" width="14.4" height="11" rx="2.6"/><path d="M8.4 10V7.4a3.6 3.6 0 0 1 7.2 0V10"/>',
    apple: '<path d="M15.8 12.1c0-2.4 2-3.6 2.1-3.7-1.2-1.7-3-1.9-3.6-1.9-1.5-.2-3 .9-3.8.9-.8 0-2-.9-3.2-.9-1.6 0-3.2 1-4 2.4-1.7 3-.4 7.4 1.2 9.8.8 1.2 1.7 2.5 3 2.4 1.2 0 1.7-.8 3.1-.8 1.4 0 1.9.8 3.2.8 1.3 0 2.1-1.2 2.9-2.4.9-1.4 1.3-2.7 1.3-2.8-.1 0-2.2-.9-2.2-3.8Z"/><path d="M13.3 4.8c.6-.8 1.1-1.9 1-3-.9 0-2.1.6-2.8 1.4-.6.7-1.2 1.9-1 3 1 .1 2.1-.5 2.8-1.4Z"/>',
    windows: '<path d="M3.4 5.5 10.6 4.5v7.1H3.4V5.5ZM11.6 4.3 20.6 3v8.6h-9V4.3ZM3.4 12.6h7.2v7L3.4 18.5v-5.9ZM11.6 12.6h9V21l-9-1.3v-7.1Z"/>',
    hand: '<path d="M8.2 11.2V5.8a1.6 1.6 0 1 1 3.2 0v4.4"/><path d="M11.4 9.6V4.8a1.6 1.6 0 1 1 3.2 0v5"/><path d="M14.6 9.8V6.2a1.6 1.6 0 1 1 3.2 0v7.4c0 3.6-2.4 6.2-6 6.2-2.5 0-3.8-1.3-4.8-2.8l-2.4-3.8a1.7 1.7 0 0 1 2.8-1.9l1.7 2.1V11"/>',
    target: '<circle cx="12" cy="12" r="8.6"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/>'
  };

  function icon(name, size, cls) {
    var body = P[name] || P.info;
    var dim = size ? ' width="' + size + '" height="' + size + '"' : '';
    return '<svg class="ico ' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + dim + '>' + body + '</svg>';
  }
  function deviceIcon(kind, size) {
    var map = { laptop: 'laptop', phone: 'phone', tablet: 'tablet', desktop: 'desktop' };
    return icon(map[kind] || 'devices', size, 'device-ico');
  }
  var brandUid = 0;
  function brandMark(size) {
    var s = size || 34;
    var uid = 'shiji-brand-grad-' + (++brandUid);
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 40 40" fill="none" aria-hidden="true">' +
      '<rect width="40" height="40" rx="13" fill="url(#' + uid + ')"/>' +
      '<path d="M11.5 25.6c2.2-7.8 6.4-11.6 12.3-11.6 3.1 0 5.2 1.5 5.2 3.8 0 2.6-2.4 4.3-6.8 4.9-3.6.5-5.3 1.7-5.3 3.6 0 1.7 1.4 2.8 3.5 2.8 2.7 0 5.2-1.4 7.2-4.2" stroke="#fff" stroke-width="3.1" stroke-linecap="round"/>' +
      '<circle cx="30.4" cy="10.4" r="2.2" fill="#fff" opacity=".9"/>' +
      '<defs><linearGradient id="' + uid + '" x1="4" y1="0" x2="38" y2="40" gradientUnits="userSpaceOnUse"><stop stop-color="#FFB24A"/><stop offset="1" stop-color="#F26B3A"/></linearGradient></defs></svg>';
  }

  TT.icons = {
    paths: P, icon: icon, device: deviceIcon, brand: brandMark,
    today: function (s) { return icon('today', s); },
    insights: function (s) { return icon('insights', s); },
    devices: function (s) { return icon('devices', s); },
    settings: function (s) { return icon('settings', s); },
    plus: function (s) { return icon('plus', s); },
    close: function (s) { return icon('close', s); },
    chevronLeft: function (s) { return icon('chevronLeft', s); },
    chevronRight: function (s) { return icon('chevronRight', s); },
    sync: function (s) { return icon('sync', s); },
    sparkle: function (s) { return icon('sparkle', s); },
    clock: function (s) { return icon('clock', s); },
    focus: function (s) { return icon('focus', s); },
    shield: function (s) { return icon('shield', s); },
    moon: function (s) { return icon('moon', s); },
    sun: function (s) { return icon('sun', s); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
