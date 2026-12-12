// TV home page, tvOS style: Keep watching on top, a grid of apps below, one screen, no scrolling.
// Runs inside the launcher's WebView (window.TVOS is the native side) or in any browser for
// development: ?mock=1 uses mock.js for everything, ?preview=1 uses mock apps with the real bridge.
(function () {
  "use strict";

  var TV = window.TVOS || null;
  var Q = location.search;
  var MOCK = /[?&]mock\b/.test(Q);
  var PREVIEW = /[?&]preview\b/.test(Q);
  var API = decodeURIComponent((Q.match(/[?&]api=([^&]+)/) || [])[1] || "");
  // which TV this page is on (the launcher adds ?tv=<id> on any TV that is not the default); none = living room
  var TV_ID = (Q.match(/[?&]tv=([a-z-]+)/) || [])[1] || "";
  // The launcher's saved copy of this page, opened when the computer is off (or when there is no
  // computer at all): scenes, clock, weather straight from Open-Meteo and the apps in the saved
  // order; nothing that needs the bridge.
  var OFFLINE = /[?&]offline=1/.test(Q);
  // No computer at all (option A): the launcher's built-in copy is the home, so there is no
  // "computer is off" note to show.
  var ALONE = OFFLINE && /[?&]alone=1/.test(Q);
  // Home settings alone, in a layer over a film home (theme-shim.js): no home behind it, and closing
  // tells the film home instead of starting this page again.
  var OVERLAY = /[?&]overlay=1/.test(Q) && window.parent !== window;
  if (OFFLINE) document.documentElement.classList.add("offline");
  var CACHE_KEY = "tvhome.cache.v2";
  // Every word on screen comes from i18n.js, in the language picked in Home settings.
  var t = window.I18N ? window.I18N.t : function (k) { return k; };

  // Settings from the bridge's config.json (served as config.js, and saved with the offline copy),
  // read in readConfig() once the page starts (mock.js fills them in for previews). See docs/CONFIG.md.
  var CFG = {}, HOME = {}, TVCFG = {}, QUICK = [];
  var WXCFG = { lat: -33.8688, lon: 151.2093, place: "Sydney", timezone: "Australia/Sydney" };
  var QUICK_ALL = ["sleep", "picture", "look", "input", "bluetooth", "network", "screensaver", "art"];
  var ON_TV = false;   // served by the on-TV app (config "mode"), which can open the TV's own settings screens
  // The look: ?theme= for a preview, then Home settings (or the Look button) on this TV, then home.look.
  var THEME = "night", NIGHT = true, CLOCK24 = false;
  // Glass panels ("off", "on", or "lite": no blur, for slower TVs) and the video background, from
  // Home settings, then home.glass and home.video_url. Both are off unless someone switches them on.
  var GLASS = "off", GLASS_ICONS = false, VIDEO_ON = false, VIDEO_URL = "";
  // How clear the glass is, 1 (frosted) to 5 (very clear), and the Night clock's style ("frosted",
  // the photo's frosted copy, or "liquid", clear glass digits): Home settings, Look, else
  // home.glass_amount and home.clock_style (#25, #29).
  var GLASS_AMT = 3, CLOCK_LIQUID = false;
  // Home settings made on this TV with the gear tile (see "home settings" below). They win over
  // config.js. ST is the saved object; the rest are read from it in readConfig().
  var ST = {}, WX_SHOW = true, WX_F = false, WX_EVERY = 30, HIDDEN_TV = [];
  // Now playing (#31), on unless switched off; the navigation sound: system, soft or off (#32)
  var NP_ON = true, SOUND_STYLE = "system";
  // glass app icons: the focused app in its own colours, or staying glass (#32)
  var GLASS_FOCUS = "colour";
  // The focused tile's slow sway and glint: Home settings, Look, Moving tiles, else home.moving_tiles,
  // else on, except with glass "lite" (a slower TV), where it is off (#52)
  var MOVING = true;
  // Lighter home (#58): no blur, no soft shadows, a photo that holds still, smaller pictures. For a slow box.
  var LIGHTER = false;
  // WebViews before Chrome 84 (still on many Android 9 TVs) skip gap in a flex box, so icons touch
  // their words and rows touch each other. html.no-flex-gap lets app.css put margins in instead (#26).
  (function () {
    var d = document.createElement("div");
    d.style.cssText = "display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden";
    d.appendChild(document.createElement("div"));
    d.appendChild(document.createElement("div"));
    document.documentElement.appendChild(d);
    var ok = d.scrollHeight === 1;
    d.parentNode.removeChild(d);
    document.documentElement.classList.toggle("no-flex-gap", !ok);
  })();

  // What this TV keeps for itself (app order, people order, new apps, the look). Written to the
  // page's storage and to the launcher (TVOS.keep), so the live page and the saved copy share it.
  var PFX = MOCK || PREVIEW ? "mock:" : "";
  function kept(key) {
    var v = null;
    try { if (TV && TV.kept) v = TV.kept(PFX + key); } catch (e) {}
    if (v == null) try { v = localStorage.getItem(PFX + key); } catch (e) {}
    try { return v == null ? null : JSON.parse(v); } catch (e) { return null; }
  }
  function keep(key, value) {
    var j = JSON.stringify(value);
    try { localStorage.setItem(PFX + key, j); } catch (e) {}
    try { if (TV && TV.keep) TV.keep(PFX + key, j); } catch (e) {}
  }

  // Default order: YouTube, then Netflix, then the rest the way a household reaches for them.
  var APP_ORDER = [
    "local.sky", "com.google.android.youtube.tv", "com.amazon.firetv.youtube", "com.netflix.ninja", "au.net.abc.iview", "com.disney.disneyplus",
    "au.com.stan.and", "au.com.streamotion.ares.tv", "com.amazon.amazonvideo.livingroom",
    "com.sbs.ondemand.tv", "com.apple.atve.androidtv.appletv", "com.cbs.ca", "au.com.ninenow.ctv",
    "com.swm.live", "au.com.tenplay", "au.com.kayosports.tv", "au.com.foxtel.atv", "com.wbd.stream",
    "com.spotify.tv.android", "com.google.android.youtube.tvmusic"
  ];
  // The TV's own tools go last, in this order, just before the screens.
  var APP_LAST = ["com.mediatek.wwtv.tvcenter", "com.android.vending", "com.android.tv.settings"];
  // Kept behind the "More apps" tile on every TV (apps most people rarely open).
  var TUCKED = ["com.mediatek.wwtv.tvcenter", "com.google.android.youtube.tvmusic", "com.spotify.tv.android"];
  // The same tools on other makers' TVs, by name.
  var TUCKED_NAMES = /^(screen ?shar|live ?tv|usb|media ?cent|browser|device assistant)/i;
  // The Play Store, under the name most people know it by (in the chosen language).
  var RENAME = { "com.android.vending": "app_store" };
  // Never shown: home screens, store and system clutter, and Moonlight (a screen tile opens it).
  // A maker's own clutter (help apps, file browsers) is listed per house in config.json,
  // home.hide_packages, and added to this list in readConfig().
  var HIDDEN = [
    "com.google.android.apps.tv.launcherx", "com.google.android.tvlauncher", "app.hearthtv.home",
    "com.limelight", "com.google.android.play.games", "com.google.android.videos"
  ];
  var GRID_COLS = 12, GRID_MAX = 24;
  var DOCK_APPS = 10;   // Night: apps in the dock before Settings and More apps (home.dock_size)
  var SETTINGS_PKG = "com.android.tv.settings";
  // The Play Store: always the first tile of More apps, never in the dock's order.
  var STORE_PKG = "com.android.vending";
  var HOLD_MS = 600;    // how long OK is held to pick something up

  var ICONS = {
    screen: '<svg viewBox="0 0 24 24"><rect x="2.5" y="3.5" width="19" height="13" rx="2"/><path d="M9 20.5h6M12 16.5v4"/></svg>',
    moon: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
    picture: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17a8.5 8.5 0 0 0 0-17z" class="fill"/></svg>',
    more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg>',
    gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    look: '<svg viewBox="0 0 24 24"><rect x="2.5" y="4.5" width="19" height="15" rx="3"/><path d="M2.5 16l5.5-5.5 4.5 4.5 3-3 6 6"/><circle cx="16.5" cy="8.8" r="1.6"/></svg>',
    input: '<svg viewBox="0 0 24 24"><rect x="2.5" y="4" width="19" height="13" rx="2.5"/><path d="M8 21h8M12 7.5v6M9.5 11l2.5 2.5 2.5-2.5"/></svg>',
    screensaver: '<svg viewBox="0 0 24 24"><rect x="2.5" y="4" width="19" height="14" rx="2.5"/><path d="M15.2 7.3a3.4 3.4 0 1 0 2.1 5 3.9 3.9 0 0 1-2.1-5z"/></svg>',
    art: '<svg viewBox="0 0 24 24"><rect x="3" y="3.5" width="18" height="17" rx="1.5"/><rect x="6.5" y="7" width="11" height="10"/><path d="M6.5 15l3.5-3.5 2.5 2.5 1.5-1.5 3.5 3.5"/></svg>',
    bluetooth: '<svg viewBox="0 0 24 24"><path d="M6.5 7.5l11 9-5.5 4.5v-18l5.5 4.5-11 9"/></svg>',
    network: '<svg viewBox="0 0 24 24"><path d="M2.5 9a14 14 0 0 1 19 0M5.7 12.5a9.5 9.5 0 0 1 12.6 0M8.9 16a4.8 4.8 0 0 1 6.2 0"/><circle cx="12" cy="19.3" r="1"/></svg>',
    store: '<svg viewBox="0 0 24 24"><path d="M5 8h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8z"/><path d="M9 10.5V7a3 3 0 0 1 6 0v3.5"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    // Now playing's buttons (filled shapes)
    prev: '<svg viewBox="0 0 24 24" class="solid"><path d="M7 6h2v12H7zM20 6v12l-9-6z"/></svg>',
    next: '<svg viewBox="0 0 24 24" class="solid"><path d="M15 6h2v12h-2zM4 6v12l9-6z"/></svg>',
    play: '<svg viewBox="0 0 24 24" class="solid"><path d="M7 5v14l12-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" class="solid"><path d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/></svg>',
    ball: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c3 2.4 3 14.6 0 17M12 3.5c-3 2.4-3 14.6 0 17"/></svg>',
    note: '<svg viewBox="0 0 24 24"><path d="M9 18V6l11-2v12"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>',
    updown: '<svg viewBox="0 0 24 24"><path d="M8 9.5l4-4 4 4M8 14.5l4 4 4-4"/></svg>',
    sliders: '<svg viewBox="0 0 24 24"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>',
    chevron: '<svg viewBox="0 0 24 24"><path d="M9.5 5.5 16 12l-6.5 6.5"/></svg>',
    // the settings screen's sections
    globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.5 3.8 5.3 3.8 8.5s-1.2 6-3.8 8.5c-2.6-2.5-3.8-5.3-3.8-8.5s1.2-6 3.8-8.5z"/></svg>',
    pin: '<svg viewBox="0 0 24 24"><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/></svg>',
    cloud: '<svg viewBox="0 0 24 24"><path d="M17.5 19H8a4 4 0 1 1 .9-7.9A5.5 5.5 0 0 1 19.4 12a3.5 3.5 0 0 1-1.9 7z"/></svg>',
    apps: '<svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg>',
    person: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20.5c.8-3.9 3.7-6 7.5-6s6.7 2.1 7.5 6"/></svg>',
    bolt: '<svg viewBox="0 0 24 24"><path d="M13 2.8 5.5 13.2h5.8L10.5 21l8-10.6h-5.9z"/></svg>',
    info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.6v.2"/></svg>',
    download: '<svg viewBox="0 0 24 24"><path d="M12 3.5v11M7.5 10l4.5 4.5 4.5-4.5"/><path d="M4.5 16v2.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V16"/></svg>'
  };
  // weather glyphs for the date line, by Open-Meteo's WMO code
  var WX = {
    sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/></svg>',
    moon: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>',
    cloud: '<svg viewBox="0 0 24 24"><path d="M17.5 19H8a4 4 0 1 1 .9-7.9A5.5 5.5 0 0 1 19.4 12a3.5 3.5 0 0 1-1.9 7z"/></svg>',
    rain: '<svg viewBox="0 0 24 24"><path d="M17.5 15H8a4 4 0 1 1 .9-7.9A5.5 5.5 0 0 1 19.4 8a3.5 3.5 0 0 1-1.9 7z"/><path d="M9 18l-1 2.5M13 18l-1 2.5M17 18l-1 2.5"/></svg>',
    storm: '<svg viewBox="0 0 24 24"><path d="M17.5 15H8a4 4 0 1 1 .9-7.9A5.5 5.5 0 0 1 19.4 8a3.5 3.5 0 0 1-1.9 7z"/><path d="M12.5 15.5 10.5 19h3l-2 3.5"/></svg>'
  };
  function wxIcon(w) {
    var c = w.code;
    if (c >= 95) return WX.storm;
    if (c >= 51) return WX.rain;
    if (c >= 3 || c === 45 || c === 48) return WX.cloud;
    return w.is_day ? WX.sun : WX.moon;
  }

  var $ = function (id) { return document.getElementById(id); };
  var data = { shows: [], showsBy: {}, apps: [], screens: [], bridge: null };
  // Whose Keep watching is showing. Remembered on this TV. Any number of people: none or one shows
  // no switcher, two the pill switch, three or more a round head icon that opens a list.
  // With nobody set up, everything is shown ("both" to the bridge).
  var PEOPLE = [], NOBODY = false, who = null, pi = 0;
  try { who = localStorage.getItem("tvhome.who"); } catch (e) {}
  var zone = "grid", s = 0, g = 0;   // focus: zone, shelf index, grid index
  var shelfEls = [], gridEls = [], gridItems = [];
  var touched = false, expanded = false;
  var retryTimer = null, retryMs = 2500, statusTimer = null;
  var pmi = 0, plift = false;        // the people list: focused row, and whether that row is picked up
  var lift = null;                   // the dock app picked up to move: {pkg}
  var newApps = [];                  // apps installed since this TV first saw its apps, until opened once

  function setPeople(list) {
    PEOPLE = (list || []).filter(function (p) { return p && p.id && p.name; });
    NOBODY = !PEOPLE.length;
    if (NOBODY) PEOPLE = [{ id: "both", name: t("everyone") }];
    PEOPLE.forEach(function (p) { if (!data.showsBy[p.id]) data.showsBy[p.id] = []; });
    if (!PEOPLE.some(function (p) { return p.id === who; })) who = PEOPLE[0].id;
  }
  // An order made on this TV with no bridge to keep it (or before the bridge heard about it).
  function localPeopleOrder(list, always) {
    var lo = kept("tvhome.people.order");
    if (!lo || !lo.ids || !(always || lo.pending)) return list;
    var by = {};
    list.forEach(function (p) { by[p.id] = p; });
    var out = lo.ids.filter(function (id) { return by[id]; }).map(function (id) { return by[id]; });
    return out.concat(list.filter(function (p) { return lo.ids.indexOf(p.id) < 0; }));
  }

  // Which wins, lowest first: the defaults here, config.js (config.json), then Home settings made on
  // this TV (kept by the bridge too when there is one), then ?theme= for a preview. docs/CONFIG.md.
  function readConfig() {
    CFG = window.COUCH_CONFIG || {};
    HOME = CFG.home || {};
    ON_TV = CFG.mode === "on-tv";
    ST = loadSettings();
    // the language: Home settings, then config.json, then the TV's own language if the home speaks it
    if (window.I18N) window.I18N.set(ST.lang || HOME.language || window.I18N.device());
    if (CFG.weather) WXCFG = CFG.weather;
    var pl = ST.place;
    if (pl && isFinite(pl.lat) && isFinite(pl.lon)) WXCFG = { lat: pl.lat, lon: pl.lon, place: pl.name || "", timezone: pl.timezone || "auto" };
    WX_SHOW = ST.wx_show !== false;
    WX_F = (ST.wx_unit || HOME.wx_unit) === "f";   // Home settings, else home.wx_unit in config.json
    WX_EVERY = [15, 30, 60].indexOf(ST.wx_every) >= 0 ? ST.wx_every : 30;
    var mine = TV_ID || CFG.default_tv;
    TVCFG = (CFG.tvs || []).filter(function (t) { return t.id === mine; })[0] || (CFG.tvs || [])[0] || {};
    // no "quick" from an older bridge: the sleep timer, and the picture switch where the TV has one
    QUICK = (Array.isArray(ST.quick) ? ST.quick : TVCFG.quick || ["sleep", "picture"])
      .filter(function (q, i, a) { return QUICK_ALL.indexOf(q) >= 0 && a.indexOf(q) === i; });
    THEME = (Q.match(/[?&]theme=([a-z]+)/) || [])[1] || lookSetting();
    // A film look is opened by the app itself (MainActivity, look_page), not from here: doing it
    // here as well would bounce Home settings away the moment it opened.
    if (THEME !== "classic") THEME = "night";
    NIGHT = THEME === "night";
    document.documentElement.classList.toggle("theme-night", NIGHT);
    GLASS = glassSetting();
    document.documentElement.classList.toggle("glass", GLASS !== "off");
    document.documentElement.classList.toggle("glass-lite", GLASS === "lite");
    LIGHTER = typeof ST.lighter === "boolean" ? ST.lighter : HOME.lighter === true;
    document.documentElement.classList.toggle("lighter", LIGHTER);
    movingTiles();
    // glass app icons (#25): set in Home settings, else home.glass_icons; off unless switched on
    GLASS_ICONS = typeof ST.glass_icons === "boolean" ? ST.glass_icons : HOME.glass_icons === true;
    NP_ON = typeof ST.now_playing === "boolean" ? ST.now_playing : HOME.now_playing !== false;
    GLASS_FOCUS = (ST.glass_focus || HOME.glass_focus) === "glass" ? "glass" : "colour";
    document.documentElement.classList.toggle("gi-stay", GLASS_FOCUS === "glass");
    SOUND_STYLE = ["system", "soft", "off"].indexOf(ST.nav_sound || HOME.nav_sound) >= 0 ? (ST.nav_sound || HOME.nav_sound) : "system";
    document.documentElement.classList.toggle("glass-icons", GLASS_ICONS);
    GLASS_AMT = glassAmount();
    FONT = pickOf(FONTS, ST.font)[0]; ACCENT = pickOf(ACCENTS, ST.accent)[0]; BG_COL = pickOf(BG_COLS, ST.bg_colour)[0]; FONTC = pickOf(FONTCOLS, ST.font_colour)[0];
    CLOCK_FACE = faceSetting();
    applyLook();
    // a link set in Home settings wins over home.video_url; one from config.json alone means on
    VIDEO_URL = typeof ST.video_url === "string" ? ST.video_url : typeof HOME.video_url === "string" ? HOME.video_url : "";
    VIDEO_ON = !!VIDEO_URL && (typeof ST.video === "boolean" ? ST.video : true);
    GRID_COLS = NIGHT ? 12 : 8;
    DOCK_APPS = Math.max(1, Math.min(10, parseInt(HOME.dock_size, 10) || 10));
    if (smartOn()) DOCK_APPS = Math.min(DOCK_APPS, 9);   // the Smart home tile takes one place in the dock
    CLOCK24 = clock24();
    (Array.isArray(HOME.hide_packages) ? HOME.hide_packages : []).forEach(function (p) {
      if (typeof p === "string" && HIDDEN.indexOf(p) < 0) HIDDEN.push(p);
    });
    HIDDEN_TV = (Array.isArray(ST.hidden_apps) ? ST.hidden_apps : []).filter(function (p) { return typeof p === "string"; });
    SCENE_LIB = BUILT_IN.concat(myScenes(HOME.my_scenes));
    var st = sceneState();
    SCENES = st.order.filter(function (id) { return st.off.indexOf(id) < 0; }).map(sceneById).filter(Boolean);
    if (!SCENES.length) SCENES = [SCENE_LIB[0]];
    SCENE_MS = Math.max(5, parseInt(ST.scene_seconds || HOME.scene_seconds, 10) || 20) * 1000;
    SUN_SYNC = typeof ST.sun_sync === "boolean" ? ST.sun_sync : !!HOME.sun_sync;
    var people = CFG.people || [{ id: "person1", name: "Person 1" }, { id: "person2", name: "Person 2" }];
    // people added, renamed or removed in Home settings with no bridge to keep them
    var lst = kept("tvhome.people.list");
    if (lst && Array.isArray(lst.people) && (lst.pending || ALONE)) people = lst.people;
    setPeople(localPeopleOrder(people, OFFLINE));
    newApps = kept("tvhome.apps.new") || [];
  }
  function lookSetting() { return ST.look || kept("tvhome.look") || HOME.look || "night"; }

  // Styles (docs/STYLES.md): widget designs over the Night look, drawn by styles.js. ?style= for a
  // preview, then Home settings, then home.style. Every call into styles.js is guarded, so the
  // home works if it did not load.
  var lastMotd = {}, lastCal = [];
  function styleSetting() { return (Q.match(/[?&]style=([a-z-]+)/) || [])[1] || ST.style || kept("tvhome.style") || HOME.style || "off"; }
  function styleOn() { return !!(window.HearthStyles && window.HearthStyles.active() !== "off"); }
  function styleUpdate(part) { try { if (window.HearthStyles) window.HearthStyles.update(part); } catch (e) {} }
  function styleWeather(raw) {
    var w = raw || data.weather;
    if (!WX_SHOW || !w || w.temp == null) return null;
    var tmp = function (c) { return typeof c === "number" && isFinite(c) ? (WX_F ? Math.round(c * 9 / 5 + 32) : c) : null; };
    return { temp: tmp(w.temp), code: w.code, is_day: !!w.is_day, text: wxText(w), place: WXCFG.place || "", lat: WXCFG.lat, lon: WXCFG.lon, timezone: WXCFG.timezone, unit: WX_F ? "F" : "C",
      icon: wxIcon(w), iconFor: function (code, isDay) { return wxIcon({ code: code, is_day: !!isDay }); },
      hourly: (w.hourly || []).map(function (h) { return { t: h.t, temp: tmp(h.temp), code: h.code, is_day: !!h.is_day }; }),
      daily: (w.daily || []).map(function (d) { return { t: d.t, hi: tmp(d.hi), lo: tmp(d.lo), code: d.code }; }) };
  }
  function styleCalendar(evs) {
    var now = Date.now();
    return calPick((evs || lastCal).filter(function (ev) { var b = Number(ev && ev.t); return isFinite(b) && (Number(ev.e) > now || b >= now); })
      // as the plain home does: Home settings' count of each calendar, and at most its total
      .sort(function (a, b) { return a.t - b.t; })).slice(0, 15).map(function (ev) {
        return { t: Number(ev.t), title: String(ev.title || ""), d: !!ev.d, e: ev.e != null ? Number(ev.e) : null, n: ev.n ? String(ev.n) : "", when: eventWhen(ev) };
      });
  }
  function stylePhoto() {
    var sc = SCENES[scene];
    return sc ? sc.src || "backgrounds/" + sc.photo + ".jpg" : "";
  }
  // Keep watching for a widget: whoever is picked, display only
  function styleKeep() {
    return (data.showsBy[who] || []).slice(0, KEEP_MAX).map(function (it) {
      var art = slim(it.backdrop || it.poster);
      return { title: String(it.title || ""), image: art || "", sub: subtitle(it), app: it.app && it.app.name ? String(it.app.name) : "",
        progress: it.progress || 0 };
    });
  }
  // The scenes (or your own photos) the home is turning through, for a slideshow widget
  function stylePhotos() {
    return SCENES.map(function (sc) { return sc.src || "backgrounds/" + sc.photo + ".jpg"; }).filter(Boolean);
  }
  function styleStart() {
    var S = window.HearthStyles;
    if (!S || !S.init) return;
    S.init({ mock: MOCK, night: function () { return NIGHT; }, clock24: function () { return CLOCK24; },
      t: t, time: timeText, day: clockDay, weather: styleWeather, calendar: styleCalendar, photo: stylePhoto,
      lighter: function () { return LIGHTER; }, hidden: styleHidden, accent: styleAccent, clockCfg: styleClockCfg,
      keep: styleKeep, photos: stylePhotos,
      packsChanged: function () { if (zone === "settings" && !SET.typing) renderSettings(); },
      motd: function () { return lastMotd && lastMotd.text ? { text: lastMotd.text, from: motdFrom(lastMotd) } : null; },
      music: function () { return NP_ON && music ? { title: music.title || "", artist: music.artist || music.album || "", cover: music.art || "", playing: music.state === "playing" } : null; },
      person: function () { var p = PEOPLE[whoIndex()]; return p && !NOBODY ? { id: p.id, name: p.name } : null; } });
    S.apply(styleSetting());
  }
  // Sports (docs/STYLES.md): sports.js keeps the follows list in Home settings (ST.sports) and draws the
  // "sports" widget. Nothing here runs when sports.js did not load.
  var SPORTS_DEFAULT = [{ sport: "basketball", league: "nba", team: { id: "2", abbr: "BOS", name: "Boston Celtics" } }];
  function sportsFollows() { return ST.sports && Array.isArray(ST.sports.follows) ? ST.sports.follows : SPORTS_DEFAULT; }
  function sportsStart() {
    var H = window.HearthSports;
    if (!H || !H.init) return;
    H.init({ get: sportsFollows, t: t,
      set: function (follows) { ST.sports = { follows: Array.isArray(follows) ? follows : [] }; saveSettings(); },
      onChange: function () {
        styleUpdate("sports");
        if (zone === "settings" && SECS[SET.sec] && SECS[SET.sec][0] === "sports" && !SET.typing) renderSettings();
      } });
    if (MOCK && H.demo) H.demo(true);
  }
  // Tiles switched off in Home settings, per style: ST.style_tiles = { studio: ["photo", ...] }
  function styleHidden(id) {
    var all = ST.style_tiles && typeof ST.style_tiles === "object" ? ST.style_tiles : {};
    return Array.isArray(all[id]) ? all[id].filter(function (x) { return typeof x === "string"; }) : [];
  }
  function toggleTile(id, type) {
    var all = ST.style_tiles && typeof ST.style_tiles === "object" ? ST.style_tiles : {}, off = styleHidden(id), i = off.indexOf(type);
    if (i >= 0) off.splice(i, 1); else off.push(type);
    all[id] = off; ST.style_tiles = all; saveSettings();
    if (window.HearthStyles) window.HearthStyles.apply(id);
    renderNp();
  }
  // Home settings: pick a style, seen at once (the Now playing card steps aside for a style's own)
  function setStyle(id) {
    ST.style = id; keep("tvhome.style", id); saveSettings();
    if (window.HearthStyles) window.HearthStyles.apply(id);
    renderNp();
    if (styleOn()) refreshWeather();
  }
  // A film home is a page of its own inside the app; night and classic are this page's own looks.
  // Which ones this TV has comes from the app (built in, or downloaded from the Theme Store); an older
  // app, or a browser, gets the five that always came with it.
  var STATIC_FILMS = ["hogwarts", "middle-earth", "star-wars", "fortnite-1", "fortnite-2"];
  function filmLooks() {
    try {
      if (TV && TV.looks) {
        var v = JSON.parse(TV.looks());
        if (Array.isArray(v)) return v.filter(function (x) { return x && x.id; });
      }
    } catch (e) {}
    return STATIC_FILMS.map(function (id) { return { id: id, name: id, sub: "", source: "built-in", version: 1, bytes: 0 }; });
  }
  function isFilmLook(id) { return filmLooks().some(function (x) { return x.id === id; }); }
  // Every look change goes to the app, not only the film ones: night and classic are how it is
  // told to stop opening a film home and show this page again.
  function openLook(id) {
    try { return !!(TV && TV.openLook && TV.openLook(id)); } catch (e) { return false; }
  }
  function glassAmount() {
    var n = parseInt(ST.glass_amount != null ? ST.glass_amount : HOME.glass_amount, 10);
    return n >= 1 && n <= 5 ? n : 3;
  }
  function glassClasses() {
    var r = document.documentElement;
    for (var i = 1; i <= 5; i++) r.classList.toggle("ga-" + i, GLASS_AMT === i);
    if (r.classList.contains("clock-liquid") !== CLOCK_LIQUID) { r.classList.toggle("clock-liquid", CLOCK_LIQUID); glassShown = ""; }
  }
  function movingTiles() {
    MOVING = LIGHTER ? false : typeof ST.moving_tiles === "boolean" ? ST.moving_tiles : typeof HOME.moving_tiles === "boolean" ? HOME.moving_tiles : GLASS !== "lite";
    document.documentElement.classList.toggle("still", !MOVING);
  }
  // Lighter home: ask for the 640 px size of a Keep watching picture, not the 1440 px one (a card is about 500 px wide)
  function slim(u) { return LIGHTER && typeof u === "string" ? u.replace("/s1440/", "/s640/") : u; }
  function glassSetting() { var g = ST.glass || HOME.glass; return g === "on" || g === "lite" ? g : "off"; }
  // no clock in Home settings or config.json: the one usual for the language (24 hour in Italian and German)
  function clock24() { return (ST.clock || HOME.clock || (window.I18N ? window.I18N.clock() : "12h")) === "24h"; }

  // ---------------- helpers ----------------
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  // The saved copy has its own storage, so the app order is also kept by the launcher (TVOS.keep).
  function load() {
    if (MOCK || PREVIEW) return null;
    try {
      if (OFFLINE) return TV && TV.kept ? { order: (JSON.parse(TV.kept(CACHE_KEY) || "null") || {}).order || null } : null;
      return JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
    } catch (e) { return null; }
  }
  function save() {
    if (MOCK || PREVIEW || OFFLINE) return;
    var j = JSON.stringify({ showsBy: data.showsBy, screens: data.screens, order: data.order });
    try { localStorage.setItem(CACHE_KEY, j); } catch (e) {}
    try { if (TV && TV.keep) TV.keep(CACHE_KEY, j); } catch (e) {}
  }
  function mark(name) { try { performance.mark(name); } catch (e) {} }

  function api(method, path, body, timeoutMs) {
    if (TV_ID) {
      if (method === "GET") path += (path.indexOf("?") < 0 ? "?" : "&") + "tv=" + TV_ID;
      else body = Object.assign({ tv: TV_ID }, body || {});
    }
    if (MOCK && window.MOCK_API) return window.MOCK_API(method, path, body);
    // previews on a computer read the real bridge but never change it
    if (PREVIEW && method !== "GET") return Promise.resolve({ ok: true, note: "" });
    return new Promise(function (resolve, reject) {
      var x = new XMLHttpRequest();
      x.open(method, API + path);
      x.timeout = timeoutMs || 6000;
      x.setRequestHeader("Content-Type", "application/json");
      x.onload = function () {
        var j = null;
        try { j = JSON.parse(x.responseText); } catch (e) {}
        if (x.status >= 200 && x.status < 300 && j && j.ok !== false) resolve(j);
        else reject(new Error((j && j.error) || t("bridge_no", { status: x.status })));
      };
      x.onerror = function () { reject(new Error(t("bridge_down"))); };
      x.ontimeout = function () { reject(new Error(t("bridge_slow"))); };
      x.send(body ? JSON.stringify(body) : null);
    });
  }

  function devWarn(d) {
    var el = $("devwarn");
    if (!d || !d.warning) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement("div"); el.id = "devwarn"; document.body.appendChild(el); }
    el.className = "devwarn " + (d.level || "warn");
    el.textContent = d.warning;
  }
  function status(text, sticky) {
    clearTimeout(statusTimer);
    $("status").textContent = text || "";
    if (text && !sticky) statusTimer = setTimeout(function () { status(data.bridge === false && !ALONE ? t("computer_quiet") : "", true); }, 6000);
  }

  function iconUrl(pkg) {
    if (!pkg) return null;
    if (TV) return TV.iconUrl ? TV.iconUrl(pkg) : "http://tvos.invalid/icon/" + pkg;   // Samsung: samsung/app/tizen.js
    return window.MOCK_ICON ? window.MOCK_ICON(pkg) : null;
  }

  // ---------------- the photo, the clock and the big title ----------------
  // Free Creative Commons photos (backgrounds/CREDITS.md), in the order they rotate.
  var PHOTOS = [
    { file: "tessellated-pavement", place: "Tessellated Pavement, Tasmania", by: "JJ Harrison" },
    { file: "grose-valley", place: "Grose Valley, Blue Mountains", by: "Diliff" },
    { file: "albury-storm", place: "Storm at sunset, Albury", key: "photo_albury", by: "Thennicke" },
    { file: "aresquiers-beach", place: "Aresquiers beach, France", key: "photo_aresquiers", by: "Christian Ferrer" },
    { file: "vang-vieng-sunset", place: "Vang Vieng, Laos", by: "Basile Morin" }
  ];
  var PHOTO_MS = 90000;

  // A 4K screen gets the 4K copies of the built-in pictures (the same names with @2x added before
  // the extension). The
  // page is laid out at 1920x1080 but drawn at devicePixelRatio 2 there, so the 1080 files were
  // stretched and looked soft (Seagey/couch-tv#8, a UHD LG). Your own scenes in mine/ have no 4K copy.
  var HI_RES = (window.devicePixelRatio || 1) * window.innerWidth >= 3000;
  function bgPath(name, ext, builtIn) { return "backgrounds/" + name + (HI_RES && builtIn !== false ? "@2x" : "") + ext; }
  var photo = 0, photoTimer = null, bgShown = null, bgLayer = 0, bgTicket = 0;

  function photoForHour(h) {   // sunrise in the morning, green by day, sunsets in the evening
    if (h >= 5 && h < 9) return 0;
    if (h >= 9 && h < 13) return 1;
    if (h >= 13 && h < 17) return 2;
    if (h >= 17 && h < 19) return 3;
    if (h >= 19 && h < 22) return 5;
    return 4;
  }

  function setBg(url, isShow) {
    if (!url || url === bgShown) return;
    var ticket = ++bgTicket;   // only the latest request may land
    var pre = new Image();
    pre.onload = function () {
      if (ticket !== bgTicket) return;
      var box = $("bg");
      while (box.children.length < 2) { var im = document.createElement("img"); im.alt = ""; box.appendChild(im); }
      var next = box.children[bgLayer = 1 - bgLayer], prev = box.children[1 - bgLayer];
      next.src = url;
      next.classList.toggle("show", !!isShow);
      next.classList.add("on");
      prev.classList.remove("on");
      bgShown = url;
    };
    pre.src = url;
  }

  // Classic: the household's own photos (Home settings) when there are any, else the five above.
  function classicPhotos() {
    var own = ownScenes().filter(function (s) { return sceneState().off.indexOf(s.id) < 0; });
    if (!own.length) return PHOTOS;
    return own.map(function (s) { return { src: s.src, place: t("scene_photo", { n: s.n }), by: "" }; });
  }

  function showPhoto() {
    if (NIGHT) { $("place").textContent = ""; return; }   // the scenes carry their own photos
    var list = classicPhotos(), p = list[photo % list.length];
    setBg(p.src || bgPath(p.file, ".jpg"), false);
    $("place").textContent = (p.key ? t(p.key) : p.place) + (p.by ? "  ·  " + t("photo_by", { by: p.by }) : "");
  }

  function nextPhoto() {
    photo = (photo + 1) % classicPhotos().length;
    if (zone !== "shelf") showPhoto();
  }

  // Open-Meteo gives Celsius; Fahrenheit is worked out here when Home settings asks for it.
  function tempText(c) { return WX_F ? Math.round(c * 9 / 5 + 32) + "°F" : c + "°"; }
  function wxText(w) { var k = WMO_KEY[w.code]; return k ? t(k) : (w.text || ""); }

  // The time and the day as the clock shows them (the 12 or 24 hour setting, the chosen language).
  // The message of the day and the calendar use these too, so the home never shows two styles.
  function clockHm(d) {
    var h = d.getHours(), mm = (d.getMinutes() < 10 ? "0" : "") + d.getMinutes();
    return { hm: CLOCK24 ? (h < 10 ? "0" : "") + h + ":" + mm : (h % 12 || 12) + ":" + mm,
      ap: CLOCK24 ? "" : t(h < 12 ? "am" : "pm") };
  }
  function clockDay(d) {
    var loc = window.I18N ? window.I18N.locale() : "en-AU";
    var day = d.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long" }).replace(",", "");
    return day.charAt(0).toUpperCase() + day.slice(1);   // "lunes 27 de octubre" starts a line on screen
  }
  function timeText(d) { var c = clockHm(d); return c.hm + (c.ap ? " " + c.ap : ""); }

  function clock() {
    var d = new Date(), h = d.getHours(), c = clockHm(d), hm = c.hm;
    $("time").innerHTML = hm + (c.ap ? "<small>" + esc(c.ap) + "</small>" : "");
    var day = clockDay(d);
    var w = NIGHT && WX_SHOW && data.weather && data.weather.temp != null ? data.weather : null;
    $("date").innerHTML = '<span class="dline">' + esc(day) + (w ? '<span class="wx">' + wxIcon(w) + esc(tempText(w.temp)) +
      '<span class="ww"> ' + esc(wxText(w)) + "</span></span>" : "") + "</span>";
    fitDate();
    document.body.classList.toggle("night", h >= 21 || h < 6);
    if (NIGHT) { glassClock(hm); if (SUN_SYNC) applySunSync(); }
    if (quickReady) renderQuick();
    worldClocksDraw();
  }

  // Night: five lock screen scenes take turns every 20 s (home.scenes picks which and in what
  // order, home.scene_seconds how long each stays). Each has its own photo,
  // a big glass clock and (most) a cut-out of the photo that stands in front of the clock. The clock's
  // fill is the frosted copy of the photo exactly behind each digit, so it is re-aligned whenever the
  // time changes or a scene is about to show. Only the scene showing and the next one are drawn.
  // Files: backgrounds/<photo>.jpg, and optionally <photo>-glass.jpg and <photo>-fg.webp.
  var SCENE_LIB = [
    // Photos are the generated scene-*.jpg set in backgrounds/. Drop your own 1920x1080 JPEGs in there
    // and name them here. Each one can have:
    //   fg: true     backgrounds/<photo>-fg.webp, a transparent copy of everything in front of the sky
    //                (peaks, trees, hills), drawn over the clock so the scenery overlaps its digits
    //   glass: true  backgrounds/<photo>-glass.jpg, a blurred and brightened copy of the photo used
    //                as the clock's frosted fill (without it the fill is the photo itself)
    //   water: 0.55  the waterline, as a share of the screen height: above it the clock is sharp,
    //                below it a blurred copy shows like a reflection
    // Your own scenes are not listed here: tools/make-scene.py makes them and home.my_scenes in
    // config.json names them (myScenes() below, docs/MAKE-A-SCENE.md).
    // Each scene's clock and date positions are in app.css (.s-<id>, .scene-<id> .date).
    { id: "night", photo: "scene-night", fg: true, glass: true },
    { id: "golden", photo: "scene-golden", fg: true, glass: true },
    { id: "water", photo: "scene-water", fg: false, glass: true, water: 0.55 },   // the underside of the surface
    { id: "fog", photo: "scene-fog", fg: true, glass: true },
    { id: "dawn", photo: "scene-dawn", fg: true, glass: true }
  ];
  var BUILT_IN = SCENE_LIB.slice();   // readConfig() adds your own scenes to SCENE_LIB
  var SCENES = SCENE_LIB.slice(), SCENE_MS = 20000, SUN_SYNC = false;
  var scene = 0, sceneEls = [], glassShown = "";

  // Your own scenes (home.my_scenes in config.json), made with tools/make-scene.py: the photo, glass
  // copy and cut-out in backgrounds/mine/, and how its clock looks. Anything odd falls back to the
  // built-in look, and the clock is kept above Keep watching and the dock whatever the numbers say.
  // A scene whose photo is not on this TV leaves the turns by itself (lostScene below).
  function myScenes(list) {
    var taken = BUILT_IN.map(function (s) { return s.id; }).concat(["own", "mine"]), out = [];
    var share = function (v, lo, hi, d) { return typeof v === "number" && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
    (Array.isArray(list) ? list : []).forEach(function (m) {
      if (!m || typeof m.id !== "string" || !/^[a-z0-9]{1,24}$/.test(m.id) || taken.indexOf(m.id) >= 0) return;
      taken.push(m.id);
      var c = m.clock && typeof m.clock === "object" ? m.clock : {};
      var size = share(c.size, 0.2, 0.45, 0.37);   // the digits' font size, as a share of the screen height
      var below = m.date === "below", inter = c.font === "inter";
      // the top of the clock, as a share of the screen height. The digits' ink ends 0.92 of the
      // font size below it (Antonio; Inter 0.77), and must end above Keep watching, as on the
      // waterline scene; with the date below, the date must fit too.
      var y = share(c.y, 0.12, 0.6, 0.14);
      y = Math.max(0.12, Math.min(y, 0.62 - (inter ? 0.77 : 0.92) * size - (below ? 0.06 : 0)));
      // cutout: true only when make-scene.py made the cut-out (scene-<id>-fg.webp); without it the
      // clock is simply drawn over the photo
      out.push({ id: m.id, photo: "mine/scene-" + m.id, fg: m.cutout === true, glass: true, mine: true, n: out.length + 1,
        name: typeof m.name === "string" ? m.name.slice(0, 40) : "",
        x: ["left", "right"].indexOf(c.x) >= 0 ? c.x : "centre", y: y, size: size,
        inter: inter, weight: Math.round(share(c.weight, 100, 900, 600) / 100) * 100,
        below: below, dark: m.text === "dark" });
    });
    return out;
  }
  function sceneClass(s) { return s.own ? "own" : s.mine ? "mine" : s.id; }

  // The household's own photos (Home settings, "Your photos") are scenes too, with no cut-out and
  // no glass copy: the clock's fill is the photo itself, frosted in app.css (.s-own).
  function photoSrc(p) { return p.file ? "http://tvos.invalid/photo/" + encodeURIComponent(p.file) : p.url; }
  function ownScenes() {
    var own = (Array.isArray(ST.photos) ? ST.photos : []).filter(function (p) { return p && p.id && (p.file || p.url); })
      .map(function (p, i) { return { id: "p-" + p.id, src: photoSrc(p), own: true, n: i + 1, fg: false, glass: false }; });
    return own.concat(googlePhotoScenes(own.length), packScenes());
  }
  // The wallpaper of every installed Theme Store style pack (TVOS.stylePacks() "wallpaper": a path
  // inside the pack), already on the TV, so each one is a background here too
  var PKS = { raw: null, list: [] };
  function packScenes() {
    var raw = "";
    try { if (TV && TV.stylePacks) raw = String(TV.stylePacks() || ""); } catch (e) {}
    if (raw === PKS.raw) return PKS.list;
    var list = [];
    try {
      JSON.parse(raw || "[]").forEach(function (p) {
        if (p && p.id && p.wallpaper && p.base) list.push({ id: "pk-" + p.id, src: p.base + p.wallpaper.split("/").map(encodeURIComponent).join("/"), own: true, pack: true, name: p.name || p.id, n: 0, fg: false, glass: false });
      });
    } catch (e) {}
    PKS.raw = raw; PKS.list = list;
    return list;
  }
  // Photos from a Google Photos shared album (GooglePhotos.kt), saved on the TV like own photos
  var GP = null;
  function gpStatus(fresh) {
    if (GP && !fresh) return GP;
    var s = { state: "none", files: [] };
    try { if (TV && TV.googleAlbumStatus) s = JSON.parse(TV.googleAlbumStatus()) || s; } catch (e) {}
    return (GP = s);
  }
  function googlePhotoScenes(base) {
    return (gpStatus().files || []).map(function (f, i) {
      return { id: "gp-" + f.replace(/\.jpg$/, ""), src: "http://tvos.invalid/photo/" + encodeURIComponent(f), own: true, n: base + i + 1, fg: false, glass: false };
    });
  }
  function sceneById(id) { return SCENE_LIB.concat(ownScenes()).filter(function (s) { return s.id === id; })[0] || null; }
  // Which scenes take turns and in what order: Home settings (scene_order, scenes_off) when set,
  // else home.scenes from config.json, with anything not listed there switched off.
  function sceneState() {
    var all = SCENE_LIB.concat(ownScenes()), ids = all.map(function (x) { return x.id; });
    var uniq = function (id, i, a) { return ids.indexOf(id) >= 0 && a.indexOf(id) === i; };
    var order, off;
    if (Array.isArray(ST.scene_order)) {
      order = ST.scene_order.filter(uniq);
      order = order.concat(ids.filter(function (id) { return order.indexOf(id) < 0; }));
      off = (Array.isArray(ST.scenes_off) ? ST.scenes_off : []).filter(function (id) { return ids.indexOf(id) >= 0; });
    } else {
      // your own scenes (home.my_scenes) are always on: listed in home.scenes they go where they
      // are listed, otherwise after the built-in ones
      var lib = SCENE_LIB.map(function (x) { return x.id; }), builtIn = BUILT_IN.map(function (x) { return x.id; });
      var pick = (HOME.scenes || []).filter(function (id, i, a) { return lib.indexOf(id) >= 0 && a.indexOf(id) === i; });
      if (!pick.length) pick = builtIn;
      order = pick.concat(ids.filter(function (id) { return pick.indexOf(id) < 0; }));
      off = builtIn.filter(function (id) { return pick.indexOf(id) < 0; });
    }
    // a downloaded theme's wallpaper stays out of the turns until someone ticks it
    ids.forEach(function (id) {
      if (id.indexOf("pk-") === 0 && off.indexOf(id) < 0 && !(Array.isArray(ST.scene_order) && ST.scene_order.indexOf(id) >= 0)) off.push(id);
    });
    return { order: order, off: off, all: all };
  }
  function cssUrl(u) { return 'url("' + String(u).replace(/["\\\n]/g, encodeURIComponent) + '")'; }

  function buildScenes() {
    var box = $("scenes");
    sceneEls = SCENES.map(function (s) {
      var el = document.createElement("div");
      el.className = "scene s-" + sceneClass(s);
      el.innerHTML = '<img class="sbg" alt=""><div class="shade"></div><div class="gclock"></div>' +
        (s.water ? '<div class="gclock under"></div>' : "") + (s.fg ? '<img class="fg" alt="">' : "");
      if (s.mine) {   // your own scene: its clock from config.json (app.css, "your own scenes")
        el.className += " x-" + s.x + (s.inter ? " f-inter" : "") + (s.dark ? " t-dark" : "");
        el.style.setProperty("--my-top", s.y * 100 + "vh");
        el.style.setProperty("--my-size", s.size * 100 + "vh");
        el.style.setProperty("--my-weight", s.weight);
        el.querySelector(".sbg").onerror = function () { lostScene(s); };
        var fg = el.querySelector(".fg");
        if (fg) fg.onerror = function () { fg.style.display = "none"; };   // "cutout": true but no file: the clock stays in front
      }
      box.appendChild(el);
      return el;
    });
  }

  // An own scene whose photo is not on this TV (option A with an app built before the scene was
  // made, or a scene named in config.json but not made yet) leaves the turns instead of showing black.
  function lostScene(s) {
    s.lost = true;
    if (SCENES.every(function (x) { return x.lost; })) {
      SCENES = [BUILT_IN[0]];
      $("scenes").innerHTML = "";
      buildScenes();
      scene = 0;
      showScene(0);
    } else if (SCENES[scene] === s) showScene(nextFrom(scene));
  }
  function nextFrom(i) {
    for (var k = 1; k <= SCENES.length; k++) if (!SCENES[(i + k) % SCENES.length].lost) return (i + k) % SCENES.length;
    return i;
  }

  // draw a scene (load its pictures, place its clock) so it can fade in
  function readyScene(i) {
    var s = SCENES[i], el = sceneEls[i];
    if (!el || !s) return;
    if (!el.classList.contains("ready")) {
      el.querySelector(".sbg").src = s.src || bgPath(s.photo, ".jpg", !s.mine);
      if (s.fg) el.querySelector(".fg").src = bgPath(s.photo + "-fg", ".webp", !s.mine);
      el.classList.add("ready");
    }
    drawClocks(el, s, glassShown);
  }

  // The other faces (Bold, Thin, Flip, Analogue) are drawn as plain markup in the same box; app.css styles them.
  function flipHtml(hm) {
    var h = '<span class="flip">';
    for (var i = 0; i < hm.length; i++) {
      var ch = hm.charAt(i);
      h += ch === ":" ? '<span class="fgap"></span>' : '<b class="fcard"><u>' + ch + "</u><s>" + ch + "</s></b>";
    }
    return h + "</span>";
  }
  function analogueHtml() {
    var d = new Date(), m = d.getMinutes(), h = (d.getHours() % 12) + m / 60, i, svg = '<svg class="ana" viewBox="0 0 200 200"><circle class="af" cx="100" cy="100" r="97"/>';
    for (i = 0; i < 12; i++) {
      var a = i * Math.PI / 6, q = i % 3 === 0, r1 = q ? 76 : 83;
      svg += '<line class="at' + (q ? " q" : "") + '" x1="' + (100 + Math.sin(a) * r1).toFixed(1) + '" y1="' + (100 - Math.cos(a) * r1).toFixed(1) +
        '" x2="' + (100 + Math.sin(a) * 91).toFixed(1) + '" y2="' + (100 - Math.cos(a) * 91).toFixed(1) + '"/>';
    }
    var hand = function (deg, len, cls) {
      var r = deg * Math.PI / 180;
      return '<line class="' + cls + '" x1="100" y1="100" x2="' + (100 + Math.sin(r) * len).toFixed(1) + '" y2="' + (100 - Math.cos(r) * len).toFixed(1) + '"/>';
    };
    return svg + hand(h * 30, 50, "ah") + hand(m * 6, 76, "am") + '<circle class="ap" cx="100" cy="100" r="6"/></svg>';
  }
  function drawClocks(el, s, hm) {
    if (!hm) return;
    var cs = el.querySelectorAll(".gclock");
    if (document.documentElement.classList.contains("cf-alt")) {
      for (var j = 0; j < cs.length; j++) {
        cs[j].style.clipPath = "";
        cs[j].innerHTML = CLOCK_FACE === "flip" ? flipHtml(hm) : CLOCK_FACE === "analogue" ? analogueHtml() : '<span class="solid">' + hm + "</span>";
      }
      return;
    }
    for (var k = 0; k < cs.length; k++) {
      var c = cs[k];
      c.innerHTML = '<span class="edge">' + hm + '</span><span class="fill">' + hm + '</span><span class="sheen">' + hm + '</span><span class="rim">' + hm + "</span>";
      var f = c.querySelector(".fill"), ex = c.offsetLeft + f.offsetLeft, ey = c.offsetTop + f.offsetTop;
      if (CLOCK_LIQUID) {
        // Liquid glass (#25): the sharp photo seen through the digits, magnified LENS times about
        // the clock's middle, the way a thick clear glass bends what is behind it. Clear amounts
        // 1 and 2 use the frosted copy instead, so the glass reads as frosted.
        var cx = c.offsetLeft + c.offsetWidth / 2, cy = c.offsetTop + c.offsetHeight / 2, LENS = 1.07;
        var frost = GLASS_AMT <= 2 && s.glass && !s.src;
        f.style.backgroundImage = s.src ? cssUrl(s.src) : "url(backgrounds/" + s.photo + (frost ? "-glass" : "") + ".jpg)";
        f.style.backgroundSize = LENS * 100 + "vw " + LENS * 100 + "vh";
        f.style.backgroundPosition = (-ex - (LENS - 1) * cx) + "px " + (-ey - (LENS - 1) * cy) + "px";
      } else {
        f.style.backgroundImage = s.src ? cssUrl(s.src) : "url(backgrounds/" + s.photo + (s.glass ? "-glass" : "") + ".jpg)";
        f.style.backgroundPosition = -ex + "px " + -ey + "px";
      }
    }
    if (s.water) {   // above the waterline sharp, below it the blurred reflection
      // The digits hang below the clock's box (its line height is tight), so the clips reach past
      // the box on the open sides; a plain inset cut the bottom of the numbers off .
      var line = innerHeight * s.water - cs[0].offsetTop, out = "-50%";
      cs[0].style.clipPath = "inset(" + out + " " + out + " " + (cs[0].offsetHeight - line) + "px " + out + ")";
      cs[1].style.clipPath = "inset(" + line + "px " + out + " " + out + " " + out + ")";
    }
  }

  function glassClock(hm) {
    if (hm === glassShown) return;
    glassShown = hm;
    sceneEls.forEach(function (el, i) { if (el.classList.contains("ready")) drawClocks(el, SCENES[i], hm); });
  }

  // ---------------- the video background (Home settings, Look; home.video_url) ----------------
  // A muted clip that loops in place of the photo, in both looks. The photo stays until the clip
  // really plays, and comes back if it fails or has not started within 20 s. It pauses while the
  // home is not on screen (the launcher calls tv.pause, and the page's own visibility).
  var vidTimer = null;
  function startVideo() {
    var v = $("bgvid"), root = document.documentElement;
    if (!VIDEO_ON) return;
    if (v.getAttribute("src") !== VIDEO_URL) {
      root.classList.remove("has-video");
      v.onplaying = function () { clearTimeout(vidTimer); root.classList.add("has-video"); };
      v.onerror = stopVideo;
      v.src = VIDEO_URL;
      clearTimeout(vidTimer);
      vidTimer = setTimeout(function () { if (!root.classList.contains("has-video")) stopVideo(); }, 20000);
    }
    var p = v.play();
    if (p && p.catch) p.catch(function () {});
  }
  function stopVideo() {
    var v = $("bgvid");
    clearTimeout(vidTimer);
    VIDEO_ON = false;
    document.documentElement.classList.remove("has-video");
    v.pause();
    v.removeAttribute("src");
    try { v.load(); } catch (e) {}
  }
  function pauseVideo() { var v = $("bgvid"); if (v.getAttribute("src")) v.pause(); }
  document.addEventListener("visibilitychange", function () { if (document.hidden) pauseVideo(); else startVideo(); });

  function showScene(i) {
    var prev = scene;
    scene = i;
    styleUpdate("photo");
    readyScene(i);
    var date = $("date");
    date.classList.add("swap");
    setTimeout(function () {
      var s = SCENES[i], root = document.documentElement, cls = " scene-" + sceneClass(s);
      if (s.mine) {   // the date follows your own scene's clock
        cls += " mine-" + s.x + (s.below ? " mine-below" : "") + (s.inter ? " mine-inter" : "") + (s.dark ? " mine-dark" : "");
        root.style.setProperty("--my-top", s.y * 100 + "vh");
        root.style.setProperty("--my-size", s.size * 100 + "vh");
      }
      root.className = root.className.replace(/\b(scene|mine)-\w+/g, "").replace(/\s+/g, " ").trim() + cls;
      date.classList.remove("swap");
      fitDate();
    }, 600);
    sceneEls[i].classList.add("on");
    if (prev !== i) sceneEls[prev].classList.remove("on");
    // after the fade, stop drawing the old one and get the next one ready
    setTimeout(function () {
      var next = nextFrom(scene);
      sceneEls.forEach(function (el, k) { if (k !== scene && k !== next) el.classList.remove("ready"); });
      readyScene(next);
    }, 2000);
  }

  // Night: the date line sits centred above the clock, between the people switch and the quick
  // buttons. Longer words (Spanish, a running sleep timer, four buttons) can reach them, so it makes
  // room: first it centres in the space left, then drops the weather's words, then the weather.
  function fitDate() {
    var d = $("date"), line = d.firstChild;
    if (!NIGHT || !line || !line.getBoundingClientRect) return;
    d.style.left = ""; d.style.right = "";
    d.classList.remove("tight", "tighter");
    var b = line.getBoundingClientRect(), rem = innerWidth / 120;
    var near = function (r) { return r && r.width > 0 && r.bottom > b.top && r.top < b.bottom; };
    var q = $("quick").classList.contains("none") ? null : $("qbtns").getBoundingClientRect();
    var p = $("people").getBoundingClientRect();
    var hitQ = near(q) && b.right > q.left - rem, hitP = near(p) && b.left < p.right + rem;
    if (!hitQ && !hitP) return;
    if (hitQ) d.style.right = (innerWidth - q.left + 1.5 * rem) + "px";
    if (hitP) d.style.left = (p.right + 1.5 * rem) + "px";
    if (d.scrollWidth > d.clientWidth + 1) d.classList.add("tight");
    if (d.scrollWidth > d.clientWidth + 1) d.classList.add("tighter");
  }

  // Sun-synchronized day/night calculation (astronomical solar altitude from lat, lon and time)
  function solarAltitude(lat, lon, d) {
    d = d || new Date();
    var start = new Date(Date.UTC(d.getUTCFullYear(), 0, 0));
    var dayOfYear = Math.floor((d - start) / 86400000);
    var b = (360 / 365.25) * (dayOfYear - 81) * (Math.PI / 180);
    var eot = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
    var decl = 23.45 * Math.sin(b) * (Math.PI / 180);
    var utcHours = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
    var solarTime = (utcHours + (lon / 15) + (eot / 60) + 24) % 24;
    var hourAngle = (solarTime - 12) * 15 * (Math.PI / 180);
    var latRad = lat * (Math.PI / 180);
    var sinAlt = Math.sin(latRad) * Math.sin(decl) + Math.cos(latRad) * Math.cos(decl) * Math.cos(hourAngle);
    var alt = Math.asin(Math.max(-1, Math.min(1, sinAlt))) * (180 / Math.PI);
    return { alt: alt, hourAngle: hourAngle * (180 / Math.PI) };
  }

  function sunTargetScene() {
    var st = sceneState();
    var available = st.order.filter(function (id) { return st.off.indexOf(id) < 0; });
    var pick = function (preferred, fallback) {
      if (available.indexOf(preferred) >= 0) return preferred;
      for (var i = 0; i < fallback.length; i++) if (available.indexOf(fallback[i]) >= 0) return fallback[i];
      return available[0] || "night";
    };

    if (!WXCFG || WXCFG.lat == null || WXCFG.lon == null || !isFinite(WXCFG.lat) || !isFinite(WXCFG.lon)) {
      var h = new Date().getHours();
      if (h >= 5 && h < 8) return pick("dawn", ["golden", "water", "fog", "night"]);
      if (h >= 8 && h < 16) return pick("water", ["fog", "golden", "dawn", "night"]);
      if (h >= 16 && h < 19) return pick("golden", ["dawn", "water", "fog", "night"]);
      return pick("night", ["fog", "water", "golden", "dawn"]);
    }

    var pos = solarAltitude(Number(WXCFG.lat), Number(WXCFG.lon), new Date());
    if (pos.alt < -6) {
      return pick("night", ["fog", "water", "golden", "dawn"]);
    }
    if (pos.alt < 10) {
      return pos.hourAngle < 0
        ? pick("dawn", ["golden", "water", "fog", "night"])
        : pick("golden", ["dawn", "water", "fog", "night"]);
    }
    // Daytime (sun altitude >= 10 deg): pick fog for overcast/rainy weather, otherwise water
    var code = data.weather && data.weather.code;
    var isFoggy = code != null && [3, 45, 48, 51, 53, 55, 61, 63, 65, 80, 81, 82].indexOf(code) >= 0;
    return isFoggy
      ? pick("fog", ["water", "golden", "dawn", "night"])
      : pick("water", ["fog", "golden", "dawn", "night"]);
  }

  function applySunSync() {
    // not before buildScenes(): clock() runs first at start, and showScene() needs the scenes built
    if (!NIGHT || !SUN_SYNC || !SCENES.length || sceneEls.length !== SCENES.length) return;
    var targetId = sunTargetScene();
    var idx = SCENES.map(function (s) { return s.id; }).indexOf(targetId);
    if (idx >= 0 && idx !== scene) {
      showScene(idx);
    }
  }

  // the settings screen covers the scenes, so they wait (one less thing for a small TV stick to draw)
  function nextScene() {
    if (zone !== "settings" && !BG_COL) {   // a solid colour has one scene's clock and holds still
      if (SUN_SYNC) applySunSync();
      else showScene(nextFrom(scene));
    }
  }

  // The bridge's reading for the place in config.json, or straight from Open-Meteo with no bridge
  // or when Home settings chose another place. Hidden when Home settings switched the weather off.
  function refreshWeather() {
    if (!NIGHT || !WX_SHOW) return Promise.resolve();
    var direct = OFFLINE || !!(ST.place && isFinite(ST.place.lat));
    // a style wants the hours and days, which only the direct call has; the bridge's reading is the fallback
    var get = direct ? weatherDirect() : styleOn() && !MOCK ? weatherDirect().catch(function () { return api("GET", "/api/weather"); }) : api("GET", "/api/weather");
    return get.then(function (j) { data.weather = j; clock(); styleUpdate("weather"); }, function () {});
  }

  // Open-Meteo (free, no key), the same call the bridge makes. The words come from i18n.js.
  var WMO_KEY = { 0: "wx_clear", 1: "wx_mostly_clear", 2: "wx_partly", 3: "wx_cloudy", 45: "wx_fog", 48: "wx_fog",
    51: "wx_drizzle", 53: "wx_drizzle", 55: "wx_drizzle", 56: "wx_drizzle", 57: "wx_drizzle", 61: "wx_light_rain",
    63: "wx_rain", 65: "wx_heavy_rain", 66: "wx_rain", 67: "wx_rain", 80: "wx_showers", 81: "wx_showers",
    82: "wx_heavy_showers", 95: "wx_storms", 96: "wx_storms", 99: "wx_storms" };
  function weatherDirect() {
    var more = styleOn();   // temperatures stay in Celsius here; styleWeather() converts for Fahrenheit
    var url = "https://api.open-meteo.com/v1/forecast?latitude=" + WXCFG.lat + "&longitude=" + WXCFG.lon +
      "&current=temperature_2m,weather_code,is_day&timezone=" + encodeURIComponent(WXCFG.timezone || "auto") +
      (more ? "&hourly=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min&timeformat=unixtime&forecast_days=7" : "&forecast_days=1");
    return fetch(url).then(function (r) { return r.json(); }).then(function (j) {
      var c = j.current, code = Math.round(c.weather_code);
      var out = { temp: Math.round(c.temperature_2m), code: code, text: "", is_day: !!c.is_day };
      if (more) {
        var h = j.hourly || {}, d = j.daily || {}, now = Date.now(), hours = [], days = [];
        (h.time || []).forEach(function (ts, i) {
          if (hours.length < 12 && ts * 1000 + 3600000 > now) hours.push({ t: ts * 1000, temp: Math.round(h.temperature_2m[i]), code: Math.round(h.weather_code[i]), is_day: !!h.is_day[i] });
        });
        (d.time || []).forEach(function (ts, i) {
          days.push({ t: ts * 1000, hi: Math.round(d.temperature_2m_max[i]), lo: Math.round(d.temperature_2m_min[i]), code: Math.round(d.weather_code[i]) });
        });
        out.hourly = hours; out.daily = days;
      }
      return out;
    });
  }

  function hero(it) {
    var el = $("hero");
    if (!it) { el.classList.remove("on"); return; }
    $("hero-title").textContent = it.title;
    $("hero-sub").textContent = subtitle(it);
    el.classList.add("on");
  }

  // ---------------- message of the day and calendar (docs/MOTD-AND-CALENDAR.md) ----------------
  // Both come from the TV's own bridge (TVOS), read when the home draws and every 30 seconds after,
  // so a new one appears without anyone touching the TV. Every call is safe and gives {} when there
  // is nothing; a missing method leaves the corner empty rather than blank.
  function tvObj(name) {
    try { var v = JSON.parse(TV[name]()); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch (e) { return {}; }
  }
  function calOn() {
    try { return !!(TV && TV.calendarOn && TV.calendarOn()); } catch (e) { return false; }
  }
  // Home settings, Calendar, "Most events in the card": 0 is "as many as fit" (the card drops what it cannot hold)
  var CAL_MAX = [0, 3, 4, 5, 6, 8, 10];
  function calMax() { var n = Number(ST.cal_max); return CAL_MAX.indexOf(n) > 0 ? n : 0; }
  // The events to show: soonest first, at most calCount() of each calendar, and at most calMax() in
  // all, shared out a calendar at a time so each one keeps its soonest.
  function calPick(evs) {
    var per = calCount(), max = calMax(), seen = {}, groups = [], by = {};
    var list = (evs || []).slice().sort(function (a, b) { return a.t - b.t; }).filter(function (ev) {
      var k = "k" + (ev && ev.n || ""); seen[k] = (seen[k] || 0) + 1; return seen[k] <= per; });
    if (!max || list.length <= max) return list;
    list.forEach(function (ev) { var k = "k" + (ev.n || ""); if (!by[k]) { by[k] = []; groups.push(k); } by[k].push(ev); });
    var out = [], i = 0;
    while (out.length < max) { var took = false; for (var g = 0; g < groups.length && out.length < max; g++) if (by[groups[g]][i]) { out.push(by[groups[g]][i]); took = true; } if (!took) break; i++; }
    return out.sort(function (a, b) { return a.t - b.t; });
  }
  function calCount() {
    try { var n = parseInt(TV && TV.calCount ? TV.calCount() : 3, 10); return n >= 1 && n <= 5 ? n : 3; } catch (e) { return 3; }
  }
  function dailyOn() {
    try { return !!(TV && TV.dailyOn && TV.dailyOn()); } catch (e) { return false; }
  }
  // Who the line is from: the household's name for a sent one, the author for the daily quote
  // A quote names whoever said it; a message names whoever sent it. They read differently, so the
  // daily line gets the author plain and a sent one gets "From ...".
  function motdFrom(m) {
    if (!m.from) return "";
    return m.source === "daily" ? t("motd_said_by", { name: m.from }) : t("motd_from", { name: m.from });
  }
  // "Saturday 5 December, 7:30 pm": the same day and time the clock shows
  function whenText(ms) { var d = new Date(ms); return clockDay(d) + ", " + timeText(d); }
  // Is this the same day? A run of days that ends on the day it starts is just one day.
  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }
  /**
   * When an event is, as a person would say it.
   *
   * A timed event reads "Saturday 5 December, 7:30 pm". One that lasts all day has no time worth
   * showing, so it reads "Saturday 5 December" — the first round gave those midnight and they read
   * "12:00 am", which said nothing true. A run of days reads "Monday 23 – Friday 27 November".
   */
  function eventWhen(ev) {
    var start = new Date(Number(ev.t));
    if (!ev.d) return whenText(Number(ev.t));
    // an end is the moment it stops counting, so the last day it covers is the moment before
    var ends = Number(ev.e);
    if (isFinite(ends) && ends > Number(ev.t)) {
      var last = new Date(ends - 1);
      if (!sameDay(start, last)) return clockDay(start) + " – " + clockDay(last);
    }
    return clockDay(start);
  }
  // The top right, under the quick buttons (where the Now playing card sits in Classic). Not a focus
  // zone, so the remote cannot reach it. app.css has no rule for it, and .place is hidden in the Night
  // look, so it carries its own quiet style here.
  // The calendar's look is in app.css (#msgcal): a quiet glass panel, top right, clear of the clock
  // and the date, which now sit on the left. A dark panel keeps the text legible over any scene.
  function msgCalBox() {
    var box = $("msgcal");
    if (box) return box;
    box = document.createElement("div");
    box.id = "msgcal";
    document.body.appendChild(box);
    return box;
  }
  // The message of the day is the first line on the screen, across the top above the date, where it
  // is read before anything else. The calendar stays in the corner: it is a list, not a line.
  function motdBox() {
    var box = $("motdline");
    if (box) return box;
    box = document.createElement("div");
    box.id = "motdline";
    document.body.appendChild(box);
    return box;
  }
  function renderMotd() {
    var m = tvObj("motd"), html = "";
    lastMotd = m; styleUpdate("motd");
    if (m.text) {
      var from = motdFrom(m);
      // the words sit in a pill that hugs them, so its glass backing is legible over any scene
      html = '<span class="pill">' + esc(m.text) + (from ? ' <span class="who">' + esc(from) + "</span>" : "") + "</span>";
    }
    if (!html && !$("motdline")) return;   // nothing to say and nothing drawn yet: leave the page alone
    var box = motdBox();
    box.innerHTML = html;
    box.style.display = html ? "" : "none";
  }
  // The calendar's own events: re-checked once a day (see start(), below), not on the message of
  // the day's 30 second timer - the events the household sent change at most a few times a week,
  // so there is nothing to gain from checking them that often, and renderMsgCal() still calls this
  // straight away wherever the Calendar switch, count or Clear changes, so Settings stays instant.
  function renderCalendar() {
    var cal = tvObj("calendar");
    var evs = Array.isArray(cal.events) ? cal.events : [];
    lastCal = evs; styleUpdate("calendar");
    evs = calPick(evs.filter(function (ev) { return isFinite(Number(ev && ev.t)); }));
    var per = calCount();
    // The calendar's name is a heading, shown once, with its events under it — not repeated on
    // every line. A merged list keeps each calendar's events together, in the order they first
    // appear (the TV sends them soonest first), and shows up to calCount() of each.
    var order = [], groups = {};
    evs.forEach(function (ev) {
      if (!isFinite(Number(ev && ev.t))) return;   // a bad time is skipped, not shown as "Invalid Date"
      var key = ev.n ? String(ev.n) : "";
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(ev);
    });
    var html = "";
    // Classic shows no calendar unless Home settings, Show calendar, switches it on (Night is unchanged)
    if (!NIGHT && ST.classic_cal !== true) order = [];
    order.forEach(function (key) {
      var list = groups[key].slice(0, per);
      if (!list.length) return;
      if (key) html += '<div class="cal-head">' + esc(key) + "</div>";
      list.forEach(function (ev) {
        html += '<div class="cal-ev">' + esc(eventWhen(ev) + " · " + String(ev.title || "")) + "</div>";
      });
    });
    if (!html && !$("msgcal")) return;   // nothing to draw and nothing drawn yet: leave the page as it is
    var box = msgCalBox();
    box.innerHTML = html;
    box.style.display = html ? "" : "none";
  }
  // Both together, for a Settings change (Calendar on/off, count, Clear) that must show at once
  // rather than waiting for renderCalendar()'s own once-a-day turn.
  function renderMsgCal() {
    renderMotd();
    renderCalendar();
  }

  // ---------------- Now playing (#31) ----------------
  // The song any app is playing behind the home (Spotify, YouTube Music, ...): its title, artist and
  // cover, with previous, play or pause and next. The bridge or the on-TV app reads it from the TV's
  // media sessions (/api/music) every 5 s while the home is on screen; the buttons are the remote's
  // media keys. A paused song stays for ten minutes so play can start it again. No computer and no
  // on-TV app (option A): Android lets no ordinary app read other apps' sessions, so no card.
  var music = null, npI = 1;
  function npVisible() { return NP_ON && !!music && !OFFLINE && !(window.HearthStyles && window.HearthStyles.hidesNp()); }
  // reachable with the remote: in the Night look it steps aside with the cards while More apps is open
  function npReach() { return npVisible() && !(NIGHT && expanded); }
  function renderNp() {
    styleUpdate("music");
    var el = $("np"), on = npVisible();
    el.classList.toggle("on", on);
    if (NIGHT) {
      // the row shows while someone has a show on the go, or while a song plays
      var anyone = keepOn() && PEOPLE.some(function (p) { return (data.showsBy[p.id] || []).length; });
      $("shelf-section").classList.toggle("empty", !anyone && !on);
      $("shelf-section").classList.toggle("keep-off", !keepOn());
      $("np-slot").classList.toggle("on", on);
    }
    if (!on) { el.innerHTML = ""; return; }
    var playing = music.state === "playing";
    // the cover from the bridge (Apple's music search); none yet, or none found: a music note
    var art = music.art ? '<img class="np-art" src="' + esc(music.art) + '" alt="" decoding="async" onerror="this.className=\'np-art gone\'">' :
      '<span class="np-art">' + ICONS.note + "</span>";
    var btns = [["prev", t("np_prev")], [playing ? "pause" : "play", playing ? t("np_pause") : t("np_play")], ["next", t("np_next")]];
    el.innerHTML = art + '<div class="np-t"><span class="np-app">' + esc((music.app && music.app.name) || t("np_head")) + "</span>" +
      "<b>" + esc(music.title) + "</b><small>" + esc(music.artist || music.album || "") + "</small></div>" +
      '<div class="np-ctl">' + btns.map(function (b, i) {
        return '<span class="nb' + (zone === "np" && i === npI ? " focus" : "") + '" role="button" aria-label="' + esc(b[1]) + '">' + ICONS[b[0]] + "</span>";
      }).join("") + "</div>";
  }
  function refreshMusic() {
    if (!NP_ON || OFFLINE || document.hidden) { if (music) { music = null; renderNp(); } return; }
    api("GET", "/api/music", null, 5000).then(function (j) {
      var had = !!music;
      music = j.music || null;
      renderNp();
      if (had !== !!music && zone === "np" && !music) paintFocus();   // the card went away under the focus
    }, function () { if (music) { music = null; renderNp(); if (zone === "np") paintFocus(); } });
  }
  function npPress() {
    if (!music) return;
    var key = ["previous", "play_pause", "next"][npI];
    if (key === "play_pause") { music.state = music.state === "playing" ? "paused" : "playing"; renderNp(); }   // straight away
    api("POST", "/api/key", { key: key }).catch(function (e) { note(e.message); });
    setTimeout(refreshMusic, key === "play_pause" ? 1500 : 900);
  }

  // ---------------- quick buttons: from tvs[].quick in config.json, in that order ----------------
  // sleep: the sleep timer. picture: flip between the TV's two picture modes. look: Night scenes or
  // Classic. input: the TV's input list. A button that cannot work right now is left out (no bridge
  // for the sleep timer, a TV with no picture setting, an input list nobody can open).
  var SLEEP_CHOICES = [15, 30, 60, 90, 0];   // 0 = off
  // picture mode only exists where the bridge says this TV supports it
  var sleepEnds = null, picMode = null, picCanSet = false, picShown = false, picBusy = false, picModes = null;
  var qi = 0, menuI = 0, noteTimer = null, quickReady = false, quickEls = [];

  function note(text) {
    clearTimeout(noteTimer);
    $("quick-note").textContent = text || "";
    if (text) noteTimer = setTimeout(function () { $("quick-note").textContent = ""; }, 6000);
  }
  function minutesLeft() {
    if (!sleepEnds) return 0;
    var m = Math.ceil((sleepEnds - Date.now()) / 60000);
    if (m <= 0) { sleepEnds = null; return 0; }
    return m;
  }
  function nativeInputs() {
    try { return !!(TV && TV.canOpenInputs && TV.canOpenInputs()); } catch (e) { return false; }
  }
  function nativeScreensaver() {
    try { return !!(TV && TV.canStartScreensaver && TV.canStartScreensaver()); } catch (e) { return false; }
  }
  // Art: any-tv-art's matted-photo screensaver, switched on and off by the launcher (Art in MainActivity.kt).
  function nativeArt() {
    try { return !!(TV && TV.artInstalled && TV.artInstalled()); } catch (e) { return false; }
  }
  function artIsOn() {
    try { return !!(TV && TV.artOn && TV.artOn()); } catch (e) { return false; }
  }
  function toggleArt() {
    var want = !artIsOn(), ok = false;
    try { ok = !!(TV && TV.setArt && TV.setArt(want)); } catch (e) {}
    if (!ok) note(t("art_failed"));
    else note(want ? t("art_now_on", { m: artIdle() }) : t("art_now_off"));
    renderQuick();
  }
  function artIdle() {
    try { return TV && TV.artIdleMinutes ? TV.artIdleMinutes() : 10; } catch (e) { return 10; }
  }
  function quickVisible() {
    return QUICK.filter(function (q) {
      if (q === "art") return nativeArt();
      if (q === "sleep") return !OFFLINE;
      if (q === "picture") return !OFFLINE && picShown;
      if (q === "look") return true;
      if (q === "input") return !OFFLINE || nativeInputs();
      if (q === "screensaver") return nativeScreensaver();
      if (q === "bluetooth" || q === "network") return ON_TV && !OFFLINE;
      return false;
    });
  }
  function hasQuick() { return quickVisible().length > 0; }
  function picLabel() {
    if (picBusy) return t("switching");
    var names = picModes || (TVCFG.picture_modes || []).map(function (n) { return { id: null, name: n }; });
    var hit = names.filter(function (m) { return m.id === picMode; })[0];
    if (hit) return hit.name;
    if (picMode && picMode !== "other") return picMode.charAt(0).toUpperCase() + picMode.slice(1).replace(/-/g, " ");
    return t("picture_mode");
  }
  function renderQuick() {
    quickReady = true;
    var box = $("qbtns"), vis = quickVisible(), key = vis.join(",");
    if (box.getAttribute("data-k") !== key) {
      box.innerHTML = vis.map(function (q) { return '<span class="qbtn" id="q-' + q + '"></span>'; }).join("");
      box.setAttribute("data-k", key);
    }
    $("quick").classList.toggle("none", !vis.length);
    quickEls = vis.map(function (q) { return $("q-" + q); });
    var m = minutesLeft();
    vis.forEach(function (q) {
      var el = $("q-" + q);
      if (q === "sleep") {
        el.innerHTML = ICONS.moon + "<span>" + esc(m ? t(NIGHT ? "off_in_night" : "off_in", { m: m }) : t("sleep_timer")) + "</span>";
        el.classList.toggle("set", !!m);
      } else if (q === "picture") {
        el.innerHTML = ICONS.picture + "<span>" + esc(picLabel()) + "</span>";
        el.classList.toggle("off", !picCanSet);
      } else if (q === "look") {
        el.innerHTML = ICONS.look + "<span>" + esc(NIGHT ? t("classic_look") : t("night_look")) + "</span>";
      } else if (q === "input") {
        el.innerHTML = ICONS.input + "<span>" + esc(t("input")) + "</span>";
      } else if (q === "screensaver") {
        el.innerHTML = ICONS.screensaver + "<span>" + esc(t("quick_screensaver")) + "</span>";
      } else if (q === "art") {
        var artOn = artIsOn();
        el.innerHTML = ICONS.art + "<span>" + esc(t(artOn ? "art_on" : "art_off")) + "</span>";
        el.classList.toggle("set", artOn);
      } else if (q === "bluetooth" || q === "network") {
        el.innerHTML = ICONS[q] + "<span>" + esc(t(q)) + "</span>";
      }
    });
    if (qi >= vis.length) qi = Math.max(0, vis.length - 1);
    fitDate();
  }
  // a short list straight under the Sleep timer button (#33, thanks alonmustafa), up and down to choose
  function renderMenu() {
    var menu = $("sleep-menu");
    menu.innerHTML = SLEEP_CHOICES.map(function (c, i) {
      return '<span class="opt' + (i === menuI ? " focus" : "") + '">' + esc(c ? t("n_min", { n: c }) : t("timer_off")) + "</span>";
    }).join("");
  }
  function openMenu() {
    var m = minutesLeft();
    menuI = m ? SLEEP_CHOICES.length - 1 : 1;   // a timer is running: start on Off; otherwise 30 min
    zone = "menu";
    var menu = $("sleep-menu"), btn = $("q-sleep");
    menu.classList.add("on");
    renderMenu();
    if (btn) menu.style.right = Math.max(0, $("quick").getBoundingClientRect().right - btn.getBoundingClientRect().right) + "px";
  }
  function closeMenu() {
    $("sleep-menu").classList.remove("on");
    zone = "quick";
  }
  function setSleep(minutes) {
    closeMenu();
    sleepEnds = minutes ? Date.now() + minutes * 60000 : null;   // show it straight away
    renderQuick();
    api("POST", "/api/sleep", { minutes: minutes })
      .then(function (j) { if (j.ends !== undefined) sleepEnds = j.ends ? Date.parse(j.ends) : null; renderQuick(); })
      .catch(function (e) { note(e.message); refreshQuick(); });
  }
  function togglePicture() {
    if (!picCanSet) { note(t("pic_not_ready")); return; }
    // A picture switch can take several seconds. Extra presses meanwhile would switch it straight back,
    // so they do nothing, and the label says what the TV actually ended on, not a guess.
    if (picBusy) return;
    picBusy = true;
    renderQuick();
    api("POST", "/api/picture", { mode: "toggle" }, 20000)
      .then(function (j) { if (j.mode) picMode = j.mode; })
      .catch(function (e) { note(e.message); })
      .then(function () { picBusy = false; renderQuick(); });
  }
  // The look is kept on this TV; the page starts again in the other look.
  function toggleLook() {
    ST.look = NIGHT ? "classic" : "night";
    keep("tvhome.look", ST.look);
    saveSettings();
    restart();
  }
  // Start the page again, so a new look or new settings take effect everywhere at once.
  // The launcher's WebView turns down every navigation the page itself starts
  // (shouldOverrideUrlLoading), so location.replace quietly does nothing there and the new look
  // only appeared the next time the TV started. Ask the launcher to reload instead, and keep
  // location.replace for a browser, where there is no launcher to ask.
  function restart() {
    try { if (TV && TV.reload && TV.reload()) return; } catch (e) {}
    location.replace(location.href.replace(/([?&])theme=[a-z]+&?/, "$1").replace(/[?&]$/, ""));
  }
  // The TV's own input list (HDMI, a console, a set top box): the TV_INPUT key through the bridge,
  // or straight from the launcher when there is no bridge (only where the TV has such a screen).
  function openInputs() {
    // the TV lists its inputs: Hearth TV's own menu, each one opening straight away (#30)
    var list = inputList();
    if (list.length) { openInputMenu(list); return; }
    var native = function () { try { return !!(TV && TV.openInputs && TV.openInputs()); } catch (e) { return false; } };
    if (OFFLINE) { if (!native()) note(t("no_inputs")); return; }
    api("POST", "/api/key", { key: "input" })
      .catch(function (e) { if (!native()) note(e.message); });
  }
  // ---------------- the Input menu (#30) ----------------
  // The TV's own inputs, read by the launcher from Android's TV input list (TVOS.tvInputs): each HDMI
  // port by the TV's own name for it (ARC or eARC only where that label says so; Android has no public
  // way to read it), the devices HDMI-CEC found behind it, then Bluetooth and Network. A TV that lists
  // no inputs keeps its own input screen. ?mock=1&inputs=4 stands in four ports for a preview.
  var inI = 0, inItems = [];
  function inputList() {
    try {
      if (TV && TV.tvInputs) return JSON.parse(TV.tvInputs()) || [];
      if (window.MOCK_INPUTS) return window.MOCK_INPUTS;
    } catch (e) {}
    return [];
  }
  function openInputMenu(list) {
    inItems = list.map(function (x) {
      var kind = x.type === "hdmi" ? "HDMI" : t("input");
      var sub = (x.devices || []).join(", ");
      return { act: "input", id: x.id, icon: ICONS.input, label: x.label || kind, sub: sub };
    });
    if ((TV && TV.openSettingsScreen) || ON_TV || window.MOCK_INPUTS) {
      inItems.push({ act: "bluetooth", icon: ICONS.bluetooth, label: t("bluetooth"), sub: t("bt_sub") });
      inItems.push({ act: "network", icon: ICONS.network, label: t("network"), sub: t("net_sub") });
    }
    inI = 0; zone = "inputs";
    renderInputMenu();
  }
  function renderInputMenu() {
    var pop = $("inputs-pop");
    pop.innerHTML = inItems.map(function (it, i) {
      return '<div class="grow' + (i === inI ? " focus" : "") + '" role="menuitem"><i>' + it.icon + "</i><span><b>" + esc(it.label) +
        "</b>" + (it.sub ? "<small>" + esc(it.sub) + "</small>" : "") + "</span></div>";
    }).join("");
    pop.classList.add("on");
    hintFlash = t("inputs_hint"); renderHint();
    // under the Input button, kept inside the screen's safe area
    var el = quickEls[qi], rem = innerWidth / 120;
    if (el) {
      var b = el.getBoundingClientRect(), w = pop.offsetWidth;
      pop.style.left = Math.max(5 * rem, Math.min(innerWidth - w - 5 * rem, b.right - w)) + "px";
      pop.style.top = Math.max(3.75 * rem, Math.min(innerHeight - pop.offsetHeight - 3.75 * rem, b.bottom + 1.25 * rem)) + "px";
    }
  }
  function closeInputMenu() {
    $("inputs-pop").classList.remove("on");
    hintFlash = "";
    if (zone === "inputs") zone = "quick";
  }
  function doInputMenu() {
    var it = inItems[inI];
    closeInputMenu();
    if (!it) return;
    if (it.act === "input") {
      var done = false;
      try { done = !!(TV && TV.openInput && TV.openInput(it.id)); } catch (e) {}
      if (!done) note(window.MOCK_INPUTS ? t("opening", { title: it.label }) : t("no_inputs"));
      return;
    }
    if (TV && TV.openSettingsScreen) { try { TV.openSettingsScreen(it.act); } catch (e) {} }
    else if (ON_TV) openSettingsScreen(it.act);
  }
  // The TV's Bluetooth or network settings, opened by the on-TV app (Tv.openSettingsScreen).
  function openSettingsScreen(which) {
    api("POST", "/api/launch", { app: which }).catch(function (e) { note(e.message); });
  }
  // The TV's own screensaver (Google TV's Ambient mode: the Google Photos albums are chosen there).
  function startScreensaver() {
    var ok = false;
    try { ok = !!(TV && TV.startScreensaver && TV.startScreensaver()); } catch (e) {}
    if (!ok) note(t("no_screensaver"));
  }
  // Google TV's own Ambient mode settings: where the source and the Google Photos albums are picked.
  function openAmbientSettings() {
    var ok = false;
    try { ok = !!(TV && TV.openAmbientSettings && TV.openAmbientSettings()); } catch (e) {}
    if (!ok) { SET.msg = t("no_screensaver"); renderSettings(); }
  }
  function quickAction() {
    var q = quickVisible()[qi];
    if (q === "sleep") openMenu();
    else if (q === "picture") togglePicture();
    else if (q === "look") toggleLook();
    else if (q === "input") openInputs();
    else if (q === "screensaver") startScreensaver();
    else if (q === "art") toggleArt();
    else if (q === "bluetooth" || q === "network") openSettingsScreen(q);
  }
  function refreshQuick() {
    var jobs = [];
    if (QUICK.indexOf("sleep") >= 0) {
      jobs.push(api("GET", "/api/sleep").then(function (j) { sleepEnds = j.ends ? Date.parse(j.ends) : null; }, function () {}));
    }
    if (QUICK.indexOf("picture") >= 0) {
      jobs.push(api("GET", "/api/picture").then(function (j) {
        picShown = j.supported !== false;
        picMode = j.mode || null; picCanSet = !!j.can_set;
        if (j.modes && j.modes.length) picModes = j.modes;
      }, function () { picShown = false; picCanSet = false; }));
    }
    return Promise.all(jobs).then(renderQuick);
  }

  // ---------------- Keep watching ----------------
  function subtitle(it) {
    var parts = [];
    if (it.app && it.app.name) parts.push(it.app.name);
    if (it.season && it.episode) parts.push("S" + it.season + ", E" + it.episode);
    if (it.episode_title) parts.push(it.episode_title);
    return parts.join("  ·  ");
  }

  // ---------------- who is watching: none, a pill switch for two, a head icon and a list for more ----------------
  var PALETTE = ["#ff9f0a", "#30b350", "#0a84ff", "#bf5af2", "#ff375f", "#00a5a8", "#5e5ce6", "#ac8e68"];
  function peopleCount() { return NOBODY ? 0 : PEOPLE.length; }
  function isHead() { return peopleCount() >= 3; }
  function colourOf(p) {
    if (p.colour) return p.colour;
    for (var h = 0, i = 0; i < p.id.length; i++) h = (h * 31 + p.id.charCodeAt(i)) >>> 0;
    return PALETTE[h % PALETTE.length];
  }
  function avatarHTML(p) {
    return '<span class="avatar" style="background:' + esc(colourOf(p)) + '">' + esc((p.name || "?").trim().charAt(0).toUpperCase()) + "</span>";
  }
  function whoIndex() { return Math.max(0, PEOPLE.map(function (p) { return p.id; }).indexOf(who)); }

  function renderPeople() {
    styleUpdate("person");
    var el = $("people"), n = peopleCount();
    el.classList.toggle("none", n < 2);
    el.classList.toggle("head", n >= 3);
    if (n >= 3) {
      var cur = PEOPLE[whoIndex()];
      el.innerHTML = avatarHTML(cur) + '<span class="sr">' + esc(cur.name) + "</span>";
    } else {
      el.innerHTML = PEOPLE.map(function (p) {
        return '<span class="person' + (p.id === who ? " on" : "") + '">' + esc(p.name) + "</span>";
      }).join("");
    }
    renderPop();
  }

  function renderPop() {
    var el = $("people-pop");
    if (!el.classList.contains("on")) return;
    el.innerHTML = '<div class="plist">' + PEOPLE.map(function (p, i) {
      var cls = "prow" + (i === pmi ? " focus" : "") + (plift && i === pmi ? " lifted" : "") + (p.id === who ? " on" : "");
      var tail = plift && i === pmi ? '<i class="pmark">' + ICONS.updown + "</i>" : p.id === who ? '<i class="pmark">' + ICONS.check + "</i>" : "";
      return '<div class="' + cls + '">' + avatarHTML(p) + "<b>" + esc(p.name) + "</b>" + tail + "</div>";
    }).join("") + '</div><p class="phint">' + (plift ? t("people_lift_hint") : t("people_hold_hint")) + "</p>";
  }
  function openPop() {
    zone = "pmenu"; pmi = whoIndex(); plift = false;
    $("people-pop").classList.add("on");
    renderPop();
  }
  function closePop() {
    $("people-pop").classList.remove("on");
    $("people-pop").innerHTML = "";
    plift = false;
    zone = "people";
  }
  function pickWho(id) {
    if (id === who) return;
    who = id; s = 0; styleUpdate("person");
    try { localStorage.setItem("tvhome.who", who); } catch (e) {}
    if (!NOBODY) api("POST", "/api/who", { who: who }).catch(function () {});
    renderShelf();
  }
  // The order of the names: kept by the bridge (the phone's People sheet uses the same list), or on
  // this TV when there is no bridge. "pending" means the bridge has not heard about it yet.
  function savePeopleOrder() {
    var ids = PEOPLE.map(function (p) { return p.id; });
    keep("tvhome.people.order", { ids: ids, pending: true });
    if (OFFLINE || data.bridge === false) return;
    api("POST", "/api/people", { order: ids })
      .then(function () { keep("tvhome.people.order", { ids: ids, pending: false }); }, function () {});
  }
  function dropPeople() {
    plift = false;
    savePeopleOrder();
    renderPeople();
  }

  // Keep watching shows up to ten per person; the row slides along under the remote.
  var KEEP_MAX = 10;
  // Settings, Home, Keep watching: off hides the row (the people switch and Now playing stay).
  function keepOn() { return ST.keep_off !== true; }
  function renderShelf() {
    var track = $("shelf");
    data.shows = keepOn() ? (data.showsBy[who] || []).slice(0, KEEP_MAX) : [];
    var anyone = keepOn() && PEOPLE.some(function (p) { return (data.showsBy[p.id] || []).length; });
    $("shelf-section").classList.toggle("keep-off", !keepOn());
    // nobody has anything on the go: no empty box, the photo has the space (unless Now playing
    // is up at night). The people switcher stays: with nothing yet (Netflix tells Android nothing on
    // some TVs, issue #23) it is the only way to say who is watching before anything is played.
    $("shelf-section").classList.toggle("empty", !anyone && !(NIGHT && npVisible()));
    renderPeople();
    styleUpdate("keep");
    if (!keepOn()) { track.innerHTML = ""; shelfEls = []; return; }
    if (!data.shows.length) {
      var name = PEOPLE[whoIndex()].name;
      track.innerHTML = '<p class="shelf-none">' + esc(peopleCount() < 2 ? t("nothing_yet") : t("nothing_for", { name: name })) + "</p>";
      shelfEls = [];
      return;
    }
    if (NIGHT) {
      // lock screen notifications: glass cards, three in view, the row slides past the third
      track.innerHTML = data.shows.map(function (it) {
        var art = slim(it.backdrop || it.poster), pkg = it.app && it.app.package;
        var ep = it.season && it.episode ? "S" + it.season + " E" + it.episode : (it.episode_title || "");
        return '<div class="tile ncard">' +
          (art ? '<img class="thumb" src="' + esc(art) + '" alt="" decoding="async">' : '<span class="thumb none"></span>') +
          '<div class="t"><div class="nap">' + (pkg && iconUrl(pkg) ? '<img src="' + esc(iconUrl(pkg)) + '" alt="" onerror="this.remove()">' : "") +
          esc(it.app ? it.app.name : "") + "</div><b>" + esc(it.title) + "</b>" + (ep ? "<i>" + esc(ep) + "</i>" : "") +
          (it.progress ? '<span class="nbar"><i style="width:' + Math.round(it.progress * 100) + '%"></i></span>' : "") + "</div></div>";
      }).join("");
      shelfEls = Array.prototype.slice.call(track.children);
      return;
    }
    track.innerHTML = data.shows.map(function (it) {
      var art = slim(it.backdrop || it.poster);
      var pkg = it.app && it.app.package;
      var badge = pkg && iconUrl(pkg) ? '<span class="badge"><img src="' + esc(iconUrl(pkg)) + '" alt="" onerror="this.parentNode.remove()"></span>' : "";
      var bar = it.progress ? '<span class="bar"><i style="width:' + Math.round(it.progress * 100) + '%"></i></span>' : "";
      return '<div class="tile show"><div class="face">' +
        (art ? '<img src="' + esc(art) + '" alt="" decoding="async">' : '<span class="no-art">' + esc(it.title) + "</span>") +
        badge + bar + '</div><div class="caption"><b>' + esc(it.title) + "</b><span>" + esc(subtitle(it)) + "</span></div></div>";
    }).join("");
    shelfEls = Array.prototype.slice.call(track.children);
  }

  // ---------------- apps ----------------
  function tucked(a) {
    return TUCKED.indexOf(a.package) >= 0 || TUCKED_NAMES.test(a.name || "");
  }
  function isNew(pkg) { return newApps.indexOf(pkg) >= 0; }
  // The TV's apps less the ones hidden in Home settings (they come back from the Apps list there).
  function shownApps() { return data.apps.filter(function (a) { return HIDDEN_TV.indexOf(a.package) < 0; }); }
  // The gear tile: always there, whatever the TV calls its own settings app. OK opens a small menu,
  // Home settings (this page's own) or TV settings (Android's).
  function gearItem() { return { kind: "gear", name: t("settings"), package: SETTINGS_PKG }; }
  function moreItem() { return { kind: "more", name: t("more_apps") }; }
  // Smart home (optional, smarthome.js): its tile sits just before the gear tile, only when
  // config.json has a home_assistant section with rooms or scenes. Otherwise nothing changes.
  function smartOn() { return !!(window.smartHome && window.smartHome.available()); }
  function smartItem() { return { kind: "smart", name: t("smart_home"), package: "smart:home" }; }
  function toolItems() { return smartOn() ? [smartItem(), gearItem()] : [gearItem()]; }
  function gridList() {
    if (NIGHT) return dockList();
    var apps = shownApps().filter(function (a) { return a.package !== SETTINGS_PKG; });
    var list = apps.filter(function (a) { return !tucked(a); });
    var extra = apps.filter(tucked);
    data.screens.forEach(function (sc) { list.push({ kind: "screen", id: sc.id, name: sc.name, ready: sc.ready, note: sc.note }); });
    var tools = toolItems();
    if (expanded) return list.concat(extra, tools);
    if (extra.length || list.length > GRID_MAX - tools.length) {
      list = list.slice(0, GRID_MAX - 1 - tools.length).concat(tools, [moreItem()]);
    } else list = list.concat(tools);
    return list;
  }

  // Night: a dock of the first ten apps (home.dock_size), then Settings, then More apps (which shows
  // everything, the App Store first). The order and the More apps line come from Arrange apps on the
  // phone, or from moving apps with the TV remote (hold OK), once one is saved.
  function arrangeItems() {
    var rest = shownApps().filter(function (a) { return a.package !== SETTINGS_PKG && a.package !== STORE_PKG; });
    var screens = data.screens.map(function (sc) {
      return { kind: "screen", id: sc.id, name: sc.name, ready: sc.ready, note: sc.note, package: "screen:" + sc.id };
    });
    var items = rest.filter(function (a) { return !tucked(a); }).concat(screens, rest.filter(tucked));
    var line = Math.min(DOCK_APPS, rest.filter(function (a) { return !tucked(a); }).length);
    var o = data.order;
    if (o && o.saved) {
      var at = {};
      o.packages.forEach(function (p, i) { at[p] = i; });
      var known = items.filter(function (it) { return at[it.package] !== undefined; })
        .sort(function (a, b) { return at[a.package] - at[b.package]; });
      var gained = items.filter(function (it) { return at[it.package] === undefined; });   // new apps go below the line
      items = known.concat(gained);
      // the line counts the apps above it that this TV still has
      var above = o.packages.slice(0, o.line).filter(function (p) { return known.some(function (it) { return it.package === p; }); }).length;
      line = Math.min(DOCK_APPS, above);
    }
    return { items: items, line: line };
  }

  // The themed homes show the same apps as this row, in the same order (DockShare.kt). Their own
  // apps are left out, so a theme never has a tile for itself or for another theme.
  var THEME_PKGS = ["app.tvhome.hogwarts", "app.tvhome.lotr", "app.tvhome.starwars"], sharedDock = "";
  function shareDock(arr) {
    if (!TV || !TV.shareDock || !NIGHT) return;
    var row = arr.items.slice(0, arr.line).filter(function (it) {
      return it.kind !== "screen" && THEME_PKGS.indexOf(it.package) < 0;
    }).map(function (it) { return { pkg: it.package, label: it.name }; });
    var j = JSON.stringify(row);
    if (j === sharedDock) return;
    sharedDock = j;
    try { TV.shareDock(j); } catch (e) {}
  }
  function dockList() {
    var store = data.apps.filter(function (a) { return a.package === STORE_PKG; })[0];
    var arr = arrangeItems();
    shareDock(arr);
    var list = expanded ? arr.items.slice() : arr.items.slice(0, arr.line);
    if (expanded && store) list.unshift({ kind: "app", store: true, name: t("app_store"), package: STORE_PKG, id: store.id });
    list = list.concat(toolItems());
    if (!expanded) list.push(moreItem());
    return list;
  }

  // Tell the bridge which apps this TV has (in its default order), so the phone can arrange them.
  var reported = "";
  function reportApps() {
    if (!NIGHT || MOCK || PREVIEW || !data.apps.length) return;
    var saved = data.order;
    data.order = null;   // the default order, not the arranged one
    var arr = arrangeItems();
    data.order = saved;
    var payload = { apps: arr.items.map(function (it) { return { package: it.package, name: it.name }; }), line: arr.line };
    var key = JSON.stringify(payload);
    if (key === reported) return;
    api("POST", "/api/home-apps", payload).then(function () { reported = key; }, function () {});
  }

  // ---------------- moving apps with the TV remote ----------------
  // The arrangement as it is on screen, written down as a saved order, so it can be changed.
  function materialise() {
    var arr = arrangeItems();
    data.order = { saved: true, line: arr.line, packages: arr.items.map(function (it) { return it.package; }) };
    return arr;
  }
  // Saved through the bridge (the phone's Arrange apps reads the same order), or on this TV with no
  // bridge. A TV-only order is marked pending and handed to the bridge the next time it answers.
  function persistOrder() {
    var o = data.order;
    var local = { line: o.line, packages: o.packages, pending: true };
    keep("tvhome.order.tv", local);
    save();
    if (OFFLINE || data.bridge === false) return;
    api("POST", "/api/app-order", { order: o.packages, line: o.line })
      .then(function () { local.pending = false; keep("tvhome.order.tv", local); }, function () {});
  }
  function nameOf(pkg) {
    var it = arrangeItems().items.filter(function (x) { return x.package === pkg; })[0];
    return it ? it.name : t("that_app");
  }
  var hintTimer = null, hintFlash = "";
  function renderHint() {
    var text = hintFlash ||
      (lift ? t("app_lift_hint") : NIGHT && expanded && zone === "grid" ? t("app_add_hint") : "");
    $("hint").textContent = text;
    $("hint").classList.toggle("on", !!text);
    document.documentElement.classList.toggle("hinting", !!text);
  }
  function flash(text) {
    clearTimeout(hintTimer);
    hintFlash = text;
    renderHint();
    hintTimer = setTimeout(function () { hintFlash = ""; renderHint(); }, 4000);
  }
  // Holding OK on a dock app opens a small menu (Move, Hide, Uninstall, App info). "Move" is the
  // old pick-up-to-reorder behaviour, now in startMove(). Store/gear/smart/screen tiles stay put.
  function holdApp() {
    var a = gridItems[g];
    if (!a || a.kind === "more") return false;
    if (a.store || a.kind === "gear" || a.kind === "smart" || a.kind === "screen") { flash(t("stays_put", { name: a.name })); return true; }
    if (a.kind !== "app") return startMove();
    openAppMenu(a);
    return true;
  }

  // ---------------- hold-OK app menu ----------------
  var amI = 0, amItems = [], amApp = null;
  function openAppMenu(a) {
    amApp = a; amI = 0;
    amItems = [{ act: "move", label: t("ctx_move") }, { act: "hide", label: t("ctx_hide") }];
    if (TV && TV.uninstall) amItems.push({ act: "uninstall", label: t("ctx_uninstall") });
    if (TV && TV.appInfo) amItems.push({ act: "info", label: t("ctx_info") });
    zone = "appmenu";
    renderAppMenu();
  }
  function renderAppMenu() {
    var pop = $("app-pop");
    pop.innerHTML = amItems.map(function (it, i) {
      return '<div class="grow' + (i === amI ? " focus" : "") + '" role="menuitem"><span><b>' + esc(it.label) + "</b></span></div>";
    }).join("");
    pop.classList.add("on");
    document.documentElement.classList.add("apping");
    hintFlash = t("ctx_hint"); renderHint();
    var el = gridEls[g], rem = innerWidth / 120;
    if (el) {
      var b = el.getBoundingClientRect(), w = pop.offsetWidth;
      pop.style.left = Math.max(5 * rem, Math.min(innerWidth - w - 5 * rem, b.left + b.width / 2 - w / 2)) + "px";
      pop.style.top = Math.max(3.75 * rem, b.top - pop.offsetHeight - 2.25 * rem) + "px";
    }
  }
  function closeAppMenu() {
    $("app-pop").classList.remove("on");
    document.documentElement.classList.remove("apping");
    hintFlash = "";
    if (zone === "appmenu") zone = "grid";
  }
  function doAppMenu() {
    var it = amItems[amI], a = amApp;
    closeAppMenu();
    if (!it || !a) { paintFocus(); return; }
    if (it.act === "move") { startMove(); return; }
    if (it.act === "hide") {
      materialise();
      var o = data.order, i = o.packages.indexOf(a.package);
      if (i >= 0) { if (i < o.line) o.line -= 1; o.packages.splice(i, 1); }
      setHidden(HIDDEN_TV.concat([a.package]));
      persistOrder();
      renderGrid();
      g = Math.max(0, Math.min(g, gridEls.length - 1));
      paintFocus();
      flash(t("ctx_hidden"));
      return;
    }
    if (it.act === "uninstall") { try { TV.uninstall(a.package); } catch (e) {} paintFocus(); return; }
    if (it.act === "info") { try { TV.appInfo(a.package); } catch (e) {} paintFocus(); return; }
    paintFocus();
  }

  // Pick an app up to move it (the old hold-OK behaviour), reached from the menu's "Move".
  function startMove() {
    var a = gridItems[g];
    if (!a) return false;
    var arr = arrangeItems();
    var idx = arr.items.map(function (it) { return it.package; }).indexOf(a.package);
    if (idx < 0) return false;
    if (!expanded) {
      materialise();
      lift = { pkg: a.package };
      hintFlash = "";
      renderGrid(); paintFocus();
      return true;
    }
    if (idx < arr.line) { flash(t("already_home", { name: a.name })); return true; }
    // More apps: add it to the end of the dock; a full dock sends its last app behind More apps
    var o = materialise() && data.order, msg = t("now_home", { name: a.name });
    o.packages.splice(idx, 1);
    if (o.line < DOCK_APPS) { o.packages.splice(o.line, 0, a.package); o.line += 1; }
    else {
      o.packages.splice(o.line - 1, 0, a.package);
      msg += " " + t("moved_more", { name: nameOf(o.packages[o.line]) });
    }
    persistOrder();
    expanded = false;
    renderGrid();
    g = o.packages.indexOf(a.package);
    paintFocus();
    flash(msg);
    return true;
  }
  function moveLift(dx, dy) {
    var o = data.order, i = o.packages.indexOf(lift.pkg);
    if (dx) {
      var j = i + dx;
      if (j >= 0 && j < o.line) { o.packages[i] = o.packages[j]; o.packages[j] = lift.pkg; g = j; }
    } else if (dy > 0) {   // behind More apps: first in line there
      var name = nameOf(lift.pkg);
      o.packages.splice(i, 1);
      o.packages.splice(o.line - 1, 0, lift.pkg);
      o.line -= 1;
      lift = null;
      persistOrder();
      renderGrid();
      g = Math.min(i, gridEls.length - 1);
      flash(t("moved_more", { name: name }));
    }
    renderGrid();
    paintFocus();
  }
  function dropLift() {
    lift = null;
    persistOrder();
    renderGrid();
    paintFocus();
    flash(t("saved"));
  }

  // Apps installed since this TV first listed its apps: the end of the dock when there is room,
  // otherwise first behind More apps, with a New dot until opened once.
  function detectNew() {
    if (!data.apps.length) return;
    var pk = data.apps.filter(function (a) { return a.package !== SETTINGS_PKG && a.package !== STORE_PKG; })
      .map(function (a) { return a.package; });
    var seen = kept("tvhome.apps.seen");
    if (!seen) { keep("tvhome.apps.seen", pk); return; }
    var fresh = pk.filter(function (p) { return seen.indexOf(p) < 0; });
    if (!fresh.length) return;
    keep("tvhome.apps.seen", seen.concat(fresh));
    newApps = newApps.concat(fresh.filter(function (p) { return newApps.indexOf(p) < 0; }));
    keep("tvhome.apps.new", newApps);
    if (!NIGHT) return;
    materialise();
    var o = data.order;
    fresh.forEach(function (p) {
      var app = data.apps.filter(function (a) { return a.package === p; })[0];
      var i = o.packages.indexOf(p);
      if (i < 0 || i < o.line || (app && tucked(app))) return;
      o.packages.splice(i, 1);
      o.packages.splice(o.line, 0, p);
      if (o.line < DOCK_APPS) o.line += 1;
    });
    persistOrder();
  }
  function opened(pkg) {
    if (!isNew(pkg)) return;
    newApps = newApps.filter(function (p) { return p !== pkg; });
    keep("tvhome.apps.new", newApps);
    renderGrid();
  }

  function dockHTML(it) {
    var face;
    if (it.kind === "screen") face = '<div class="face tool">' + ICONS.screen + "</div>";
    else if (it.kind === "more") face = '<div class="face tool">' + ICONS.more + "</div>";
    else if (it.kind === "gear") face = '<div class="face tool">' + ICONS.gear + "</div>";
    else if (it.kind === "smart") face = '<div class="face tool">' + window.smartHome.icon + "</div>";
    else if (iconUrl(it.package)) face = '<div class="face"><img src="' + esc(iconUrl(it.package)) + '" alt="" decoding="async" onerror="this.parentNode.className=\'face word\';this.parentNode.textContent=this.getAttribute(\'data-name\')" data-name="' + esc(it.name) + '"></div>';
    else if (it.store) face = '<div class="face tool">' + ICONS.store + "</div>";
    else face = '<div class="face word">' + esc(it.name) + "</div>";
    var cls = "tile app dock-ic" + (lift && it.package === lift.pkg ? " lifted" : "");
    return '<div class="' + cls + '">' + face + dotHTML(it) + '<div class="label">' + esc(it.name) + "</div></div>";
  }

  function appHTML(it) {
    if (NIGHT) return dockHTML(it);
    var face;
    if (it.kind === "screen") face = '<div class="face tool">' + ICONS.screen + "</div>";
    else if (it.kind === "more") face = '<div class="face tool">' + ICONS.more + "</div>";
    else if (it.kind === "gear") face = '<div class="face tool">' + ICONS.gear + "</div>";
    else if (it.kind === "smart") face = '<div class="face tool">' + window.smartHome.icon + "</div>";
    else if (it.banner) face = '<div class="face"><img src="' + esc(it.banner) + '" alt="" decoding="async"></div>';
    else if (iconUrl(it.package)) face = '<div class="face icon" style="background:' + esc(it.colour || "#2a2a30") + '"><img src="' + esc(iconUrl(it.package)) + '" alt=""></div>';
    else face = '<div class="face word" style="background:' + esc(it.colour || "#2a2a30") + '">' + esc(it.name) + "</div>";
    return '<div class="tile app">' + face + dotHTML(it) + '<div class="label">' + esc(it.name) + "</div></div>";
  }
  // The small blue dot: an app not opened yet, or (on the gear tile) a new Hearth TV release.
  function dotHTML(it) {
    if (isNew(it.package)) return '<i class="dot" aria-label="' + esc(t("new_app")) + '"></i>';
    if (it.kind === "gear" && updReady()) return '<i class="dot" aria-label="' + esc(t("upd_gear", { v: UPD.latest })) + '"></i>';
    return "";
  }

  function renderGrid() {
    document.documentElement.classList.toggle("expanded", expanded);
    document.documentElement.classList.toggle("lifting", !!lift);
    gridItems = gridList();
    if (NIGHT) {
      // the dock is as wide as what is in it; More apps uses all twelve columns
      GRID_COLS = expanded ? 12 : Math.max(1, Math.min(12, gridItems.length));
      $("grid").style.gridTemplateColumns = "repeat(" + GRID_COLS + ", 7rem)";
    }
    $("grid").innerHTML = gridItems.map(appHTML).join("");
    gridEls = Array.prototype.slice.call($("grid").children);
    clearIcons();
    renderHint();
  }

  // Glass app icons, Apple's clear style (#25): each icon's glyph without its background
  // (clearicon.js), drawn light on the glass tile. The focused app shows its own icon. An icon that
  // will not split cleanly keeps the grey version (app.css).
  function clearIcons() {
    if (!GLASS_ICONS || !window.ClearIcon) return;
    Array.prototype.forEach.call($("grid").querySelectorAll(".app .face:not(.tool):not(.word) > img"), function (im) {
      var face = im.parentNode, src = im.getAttribute("src");
      if (!src || face.querySelector(".glyph")) return;
      window.ClearIcon.get(src, function (g) {
        if (!g || !face.parentNode || face.querySelector(".glyph")) return;
        var gi = document.createElement("img");
        gi.className = "glyph"; gi.alt = ""; gi.src = g;
        face.appendChild(gi);
        face.classList.add("clear");
      });
    });
  }

  // ---------------- focus ----------------
  function clearFocus() {
    shelfEls.concat(gridEls, quickEls).forEach(function (el) { if (el) el.classList.remove("focus"); });
    $("people").classList.remove("focus");
    Array.prototype.forEach.call($("people").children, function (el) { el.classList.remove("focus"); });
  }

  function scrollShelf() {
    var track = $("shelf");
    var el = shelfEls[s];
    if (!el) { track.style.transform = ""; return; }
    var step = el.offsetWidth + parseFloat(getComputedStyle(track).columnGap || 0);
    // how many cards fit: three glass cards on the Night look, about five posters on Classic
    var fit = Math.max(1, Math.floor((track.parentNode.clientWidth + step - el.offsetWidth) / step));
    // Night: the row moves on once focus goes past the last card in view; Classic keeps it centred
    var first = NIGHT ? s - fit + 1 : s - 2;
    first = Math.max(0, Math.min(first, shelfEls.length - fit));
    track.style.transform = "translateX(" + (-first * step) + "px)";
  }

  function shelfOn() { return !$("shelf-section").classList.contains("empty"); }
  // the switcher shows for two or more people, also while nobody has anything yet (issue #23)
  function peopleOn() { return peopleCount() >= 2; }
  function toPeople() { zone = "people"; pi = whoIndex(); }

  function paintFocus() {
    if (zone === "settings") { renderSettings(); return; }
    if (zone === "smart") { window.smartHome.paint(); return; }
    clearFocus();
    renderHint();
    if (npVisible()) renderNp();   // its buttons carry the focus only while zone is "np"
    if (zone === "gear") { if (gridEls[g]) gridEls[g].classList.add("focus"); renderGear(); return; }
    if (zone === "appmenu") { if (gridEls[g]) gridEls[g].classList.add("focus"); renderAppMenu(); return; }
    if (zone === "updask") { renderAsk(); return; }
    if (zone === "menu") { renderMenu(); return; }
    if (zone === "inputs") { if (quickEls[qi]) quickEls[qi].classList.add("focus"); renderInputMenu(); return; }
    if (zone === "pmenu") { renderPop(); $("people").classList.add("focus"); return; }
    if (zone === "np") {
      if (!npReach()) { zone = shelfEls.length ? "shelf" : "grid"; paintFocus(); return; }
      renderNp();
      hero(null);
      $("place").style.visibility = "";
      showPhoto();
      return;
    }
    if (zone === "quick" && quickEls[qi]) {
      quickEls[qi].classList.add("focus");
      hero(null);
      $("place").style.visibility = "";
      showPhoto();
      return;
    }
    if (zone === "people" && peopleOn()) {
      if (isHead()) $("people").classList.add("focus");
      else if ($("people").children[pi]) $("people").children[pi].classList.add("focus");   // drawn yet
      hero(null);
      $("place").style.visibility = "";
      showPhoto();
      return;
    }
    if (zone === "shelf" && shelfEls[s]) {
      shelfEls[s].classList.add("focus");
      scrollShelf();
      if (NIGHT) return;   // the cards carry the titles; the photo stays put under the clock
      setBg(data.shows[s].backdrop || data.shows[s].poster, true);
      hero(data.shows[s]);
      $("place").style.visibility = "hidden";
    } else {
      zone = "grid";
      g = Math.max(0, Math.min(g, gridEls.length - 1));
      if (gridEls[g]) gridEls[g].classList.add("focus");
      hero(null);
      $("place").style.visibility = "";
      showPhoto();
    }
    renderHint();
  }

  function nearestInRow(row, x) {
    var best = row * GRID_COLS, bestD = Infinity;
    for (var i = row * GRID_COLS; i < Math.min(gridEls.length, (row + 1) * GRID_COLS); i++) {
      var b = gridEls[i].getBoundingClientRect();
      var d = Math.abs(b.left + b.width / 2 - x);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  function move(dx, dy) {
    touched = true;
    if (zone === "settings") { setMove(dx, dy); return; }
    if (zone === "smart") { window.smartHome.move(dx, dy); return; }
    if (zone === "gear") { if (dy) { gi = Math.max(0, Math.min(1, gi + dy)); renderGear(); } return; }
    if (zone === "appmenu") { if (dy) { amI = Math.max(0, Math.min(amItems.length - 1, amI + dy)); renderAppMenu(); } return; }
    if (zone === "updask") { if (dy) { ai = Math.max(0, Math.min(1, ai + dy)); renderAsk(); } return; }
    if (zone === "inputs") { if (dy) { inI = Math.max(0, Math.min(inItems.length - 1, inI + dy)); renderInputMenu(); } return; }
    if (lift) { moveLift(dx, dy); return; }
    // Night with More apps open: the cards step aside, so up and down skip them
    var cards = NIGHT && expanded ? [] : shelfEls;
    if (zone === "menu") {
      if (dx || dy) menuI = Math.max(0, Math.min(SLEEP_CHOICES.length - 1, menuI + (dy || dx)));
      paintFocus();
      return;
    }
    if (zone === "pmenu") {
      if (dy) {
        var n = Math.max(0, Math.min(PEOPLE.length - 1, pmi + dy));
        if (plift && n !== pmi) { var tmp = PEOPLE[pmi]; PEOPLE[pmi] = PEOPLE[n]; PEOPLE[n] = tmp; }
        pmi = n;
        renderPop();
      }
      return;
    }
    if (zone === "np") {
      if (NIGHT) {
        // the first card of the row: right past the last button goes on to the shows
        if (dx > 0 && npI === 2) { if (cards.length) { zone = "shelf"; s = 0; } }
        else if (dx) npI = Math.max(0, Math.min(2, npI + dx));
        else if (dy < 0) { if (peopleOn()) toPeople(); else if (hasQuick()) { zone = "quick"; qi = 0; } }
        else if (dy > 0 && gridEls.length) {
          var nb = $("np").getBoundingClientRect();
          g = nearestInRow(0, nb.left + nb.width / 2);
          zone = "grid";
        }
      } else {
        // Classic: top right, under the quick buttons
        if (dx) npI = Math.max(0, Math.min(2, npI + dx));
        else if (dy < 0) { if (hasQuick()) zone = "quick"; else if (peopleOn()) toPeople(); }
        else if (dy > 0) {
          if (cards.length) zone = "shelf";
          else { zone = "grid"; g = Math.min(g, gridEls.length - 1); }
        }
      }
      paintFocus();
      return;
    }
    if (zone === "quick") {
      var nq = quickVisible().length;
      if (dx < 0 && qi === 0) { if (peopleOn()) toPeople(); }
      else if (dx) qi = Math.max(0, Math.min(nq - 1, qi + dx));
      else if (dy > 0) {
        if (!NIGHT && npReach()) zone = "np";
        else if (peopleOn()) toPeople();
        else if (cards.length) zone = "shelf";
        else { zone = "grid"; g = Math.min(GRID_COLS, gridEls.length) - 1; }
      }
      paintFocus();
      return;
    }
    if (zone === "people") {
      if (dx > 0 && (isHead() || pi === PEOPLE.length - 1)) { if (hasQuick()) { zone = "quick"; qi = 0; } else if (!NIGHT && npReach()) zone = "np"; }
      else if (dx && !isHead()) {
        // moving across the names only moves the outline; OK picks (you have to click to select), so passing a name on the way to Sleep timer changes nothing
        pi = Math.max(0, Math.min(PEOPLE.length - 1, pi + dx));
      } else if (dy > 0) zone = NIGHT && npReach() ? "np" : cards.length ? "shelf" : "grid";
    } else if (zone === "shelf") {
      if (dx < 0 && s === 0 && NIGHT && npReach()) { zone = "np"; npI = 2; }
      else if (dx) s = Math.max(0, Math.min(shelfEls.length - 1, s + dx));
      else if (dy < 0) { if (peopleOn()) toPeople(); else if (!NIGHT && npReach()) zone = "np"; else if (hasQuick()) { zone = "quick"; qi = 0; } }
      else if (dy > 0 && gridEls.length) {
        // land on the app under the show
        var b = shelfEls[s].getBoundingClientRect();
        g = nearestInRow(0, b.left + b.width / 2);
        zone = "grid";
      }
    } else {
      var row = Math.floor(g / GRID_COLS), lastRow = Math.floor((gridEls.length - 1) / GRID_COLS);
      if (dx) {
        var nx = g + dx;
        if (nx >= 0 && nx < gridEls.length && Math.floor(nx / GRID_COLS) === row) g = nx;
      } else if (dy < 0 && row === 0) {
        if (cards.length) zone = "shelf";
        else if (npReach()) zone = "np";
        else if (peopleOn()) toPeople();
        else if (hasQuick()) zone = "quick";   // offline the sleep and picture buttons are hidden
      } else if (dy < 0) {
        g -= GRID_COLS;
      } else if (row < lastRow) {
        g = Math.min(g + GRID_COLS, gridEls.length - 1);
      }
    }
    paintFocus();
  }

  // Start on the people switch, so the first press picks who is watching.
  function startFocus() {
    s = 0; g = 0;
    if (peopleOn()) toPeople();
    else zone = shelfEls.length ? "shelf" : "grid";
  }

  function goHome() {
    if (zone === "settings") { setBack(); return; }
    if (zone === "smart") { closeSmart(); paintFocus(); return; }
    if (zone === "gear") { closeGear(); paintFocus(); return; }
    if (zone === "appmenu") { closeAppMenu(); paintFocus(); return; }
    if (zone === "updask") { answerAsk(false); return; }   // BACK counts as "I'll check myself"
    if (lift) { dropLift(); return; }   // BACK puts a picked-up app down where it is
    if (zone === "pmenu") { if (plift) dropPeople(); else closePop(); paintFocus(); return; }
    if (zone === "menu") { closeMenu(); paintFocus(); return; }   // BACK just closes the sleep choices
    if (zone === "inputs") { closeInputMenu(); paintFocus(); return; }
    if (expanded) { expanded = false; renderGrid(); }
    startFocus();
    paintFocus();
  }

  // ---------------- actions ----------------
  // A long press of OK (or the Menu key): pick up an app or a name to move it. Returns false when
  // there is nothing to pick up here, and then the press counts as a normal OK.
  function hold() {
    touched = true;
    if (zone === "settings") return setHold();
    if (zone === "gear" || zone === "smart" || zone === "updask" || zone === "inputs") return false;
    if (lift) { dropLift(); return true; }
    if (zone === "pmenu") {
      if (plift) dropPeople();
      else if (PEOPLE.length > 1) { plift = true; renderPop(); }
      return true;
    }
    if (zone === "grid" && NIGHT) return holdApp();
    return false;
  }

  function activate() {
    touched = true;
    if (zone === "settings") { setActivate(); return; }
    if (zone === "smart") { window.smartHome.ok(); return; }
    if (zone === "gear") { if (gi === 0) openSettings(); else openTvSettings(); return; }
    if (zone === "appmenu") { doAppMenu(); return; }
    if (zone === "updask") { answerAsk(ai === 0); return; }
    if (lift) { dropLift(); return; }
    if (zone === "menu") { setSleep(SLEEP_CHOICES[menuI]); paintFocus(); return; }
    if (zone === "inputs") { doInputMenu(); paintFocus(); return; }
    if (zone === "np") { npPress(); return; }
    if (zone === "pmenu") {
      if (plift) { dropPeople(); return; }
      pickWho(PEOPLE[pmi].id);
      closePop();
      renderPeople();
      paintFocus();
      return;
    }
    if (zone === "quick") { quickAction(); return; }
    if (zone === "people") {
      if (isHead()) { openPop(); paintFocus(); return; }
      pickWho(PEOPLE[pi].id);
      paintFocus();
      return;
    }
    if (zone === "shelf") {
      var it = data.shows[s];
      if (!it) return;
      status(it.app ? t("opening_in", { title: it.title, app: it.app.name }) : t("opening", { title: it.title }), true);
      if (it.wn && TV && TV.openWatchNext) {
        if (!TV.openWatchNext(String(it.id)) && it.app) TV.launch(it.app.package);
        status("");
        return;
      }
      api("POST", "/api/continue/open", { id: it.id, who: NOBODY ? "both" : who }, 60000)
        .then(function (res) { status(res.note || ""); })
        .catch(function (e) {
          // the bridge can't help: at least open the app it was in
          if (TV && it.app && TV.launch(it.app.package)) { status(""); return; }
          status(e.message);
        });
      return;
    }
    var a = gridItems[g], el = gridEls[g];
    if (!a) return;
    if (a.kind === "more") { expanded = true; renderGrid(); paintFocus(); return; }
    if (a.kind === "gear") { openGear(); return; }
    if (a.kind === "smart") { openSmart(); return; }
    if (a.kind === "screen") {
      if (!a.ready) { status(a.note || t("screen_not_set")); return; }
      el.classList.add("busy");
      api("POST", "/api/screens/open", { id: a.id }, 10000)
        .then(function (res) { status(res.note || ""); })
        .catch(function (e) {
          if (TV && TV.launch("com.limelight")) { status(""); return; }
          status(e.message);
        })
        .then(function () { el.classList.remove("busy"); });
      return;
    }
    opened(a.package);
    if (TV && TV.launch(a.package)) return;
    api("POST", "/api/launch", { app: a.id || a.package }).catch(function (e) { status(e.message); });
  }

  // ---------------- Smart home: the rooms and scenes screen (smarthome.js) ----------------
  function openSmart() { zone = "smart"; clearFocus(); window.smartHome.open(); }
  function closeSmart() { window.smartHome.close(); zone = "grid"; }

  // ---------------- the gear tile's menu: Home settings or the TV's own settings ----------------
  var gi = 0;
  function openGear() {
    zone = "gear"; gi = 0;
    renderGear();
  }
  function renderGear() {
    var pop = $("gear-pop");
    var items = [[ICONS.sliders, t("gear_home"), updReady() ? t("upd_gear", { v: UPD.latest }) : t("gear_home_sub")],
      [ICONS.gear, t("gear_tv"), t("gear_tv_sub")]];
    pop.innerHTML = items.map(function (it, i) {
      return '<div class="grow' + (i === gi ? " focus" : "") + '" role="menuitem"><i>' + it[0] + "</i><span><b>" + esc(it[1]) +
        "</b><small>" + esc(it[2]) + "</small></span></div>";
    }).join("");
    pop.classList.add("on");
    document.documentElement.classList.add("gearing");
    // above the gear tile, kept inside the screen's safe area
    var el = gridEls[g], rem = innerWidth / 120;
    if (el) {
      var b = el.getBoundingClientRect(), w = pop.offsetWidth;
      pop.style.left = Math.max(5 * rem, Math.min(innerWidth - w - 5 * rem, b.left + b.width / 2 - w / 2)) + "px";
      pop.style.top = Math.max(3.75 * rem, b.top - pop.offsetHeight - 2.25 * rem) + "px";
    }
  }
  function closeGear() {
    $("gear-pop").classList.remove("on");
    document.documentElement.classList.remove("gearing");
    if (zone === "gear") zone = "grid";
  }
  // Android's own settings: the Settings app where the TV has one, else the system settings screen.
  function openTvSettings() {
    closeGear();
    paintFocus();
    var done = false;
    try { done = !!(TV && ((TV.launch && TV.launch(SETTINGS_PKG)) || (TV.openSettings && TV.openSettings()))); } catch (e) {}
    if (done) return;
    if (OFFLINE) { status(t("tv_settings_none")); return; }
    api("POST", "/api/launch", { app: "settings" }).catch(function () { status(t("tv_settings_none")); });
  }

  // ---------------- Home settings: Hearth TV's own settings screen ----------------
  // A tvOS style list: the sections on the left, their rows on the right. Up and down move, OK
  // changes a row, holding OK picks a row up to move it (scenes, apps, people, quick buttons), Back
  // goes back a step and then closes. What is saved, and which copy wins: docs/CONFIG.md.
  // Saved on this TV (page storage and the launcher's own store, TVOS.keep) and, with a bridge,
  // also on the computer (/api/settings), so the phone and the TV agree.
  var ST_KEY = "tvhome.settings";
  var SECS = [["look", "look"], ["edit", "sliders"], ["home", "apps"], ["msgcal", "note"], ["art", "art"], ["system", "gear"]];
  var SET = { col: "secs", sec: 0, ri: 0, keyFocus: null, sub: null, lift: null, confirm: null, dirty: false, typing: null,
    msg: "", geo: { q: "", list: null, busy: false, err: false } };
  var REPO_URL = "github.com/ajoshilabs/hearth-tv";
  var WX_DEFAULT = { lat: -33.8688, lon: 151.2093, place: "Sydney", timezone: "Australia/Sydney" };
  var pushTimer = null;

  function loadSettings() {
    var r = kept(ST_KEY);
    return r && r.s && typeof r.s === "object" && !Array.isArray(r.s) ? r.s : {};
  }
  function keepSettings(pending) {
    var rec = { s: ST, updated: Date.now(), pending: pending };
    keep(ST_KEY, rec);
    return rec;
  }
  function pushSettings(rec) {
    return api("POST", "/api/settings", { settings: rec.s })
      .then(function () { rec.pending = false; keep(ST_KEY, rec); }, function () {});
  }
  // Kept on this TV straight away; handed to the bridge a moment later (pending until it has it).
  function saveSettings() {
    var rec = keepSettings(true);
    SET.dirty = true;
    if (OFFLINE || data.bridge === false) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () { pushSettings(rec); }, 400);
  }
  // Same content, whatever order the keys came back in.
  function canon(v) {
    if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
    if (v && typeof v === "object") return "{" + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ":" + canon(v[k]); }).join(",") + "}";
    return JSON.stringify(v);
  }
  // On every refresh with the bridge: a change made here while the computer was off goes to the
  // bridge; otherwise the bridge's copy comes back (this TV's storage was cleared, say).
  function syncSettings() {
    return api("GET", "/api/settings").then(function (j) {
      var rec = kept(ST_KEY), remote = j.settings && typeof j.settings === "object" && !Array.isArray(j.settings) ? j.settings : null;
      if (rec && rec.pending) return pushSettings(rec);
      if (!remote || (!j.updated && !Object.keys(remote).length)) {   // the bridge has none yet: it gets ours
        if (Object.keys(ST).length) return pushSettings(keepSettings(true));
        return null;
      }
      if (canon(remote) === canon(ST)) return null;
      ST = remote;
      keepSettings(false);
      if (zone !== "settings") restart();
      return null;
    });
  }

  function staticText() {
    $("shelf-title").textContent = t("keep_watching");
    $("people-pop").setAttribute("aria-label", t("who_watching"));
    $("apps-section").setAttribute("aria-label", t("apps"));
    $("settings").setAttribute("aria-label", t("set_title"));
  }

  function openSettings() {
    closeGear();
    zone = "settings";
    SET.wcOpen = -1; SET.wcPick = ""; SET.col = "secs"; SET.sec = 0; SET.ri = 0; SET.gi = 0; SET.keyFocus = null; SET.sub = null; SET.lift = null; SET.confirm = null; SET.msg = ""; SET.dropOpen = null; THS.asked = false;
    clearFocus();
    $("settings").classList.add("on");
    document.documentElement.classList.add("setting");
    renderSettings();
  }
  // Closing starts the page again when anything changed, so the look, scenes and words all agree.
  function closeSettings() {
    if (SET.typing) stopTyping();
    if (SET.lift) dropRow();
    $("settings").classList.remove("on");
    document.documentElement.classList.remove("setting");
    zone = "grid";
    if (OVERLAY) {
      var changed = SET.dirty;
      SET.dirty = false;
      try { window.parent.postMessage({ hearth: "settings-closed", changed: changed }, "*"); } catch (e) {}
      return;
    }
    if (SET.dirty) { SET.dirty = false; restart(); return; }
    paintFocus();
  }

  // ---- rows ----
  function rowsNow() { return SET.sub ? SET.sub.rows() : sectionRows(SECS[SET.sec][0]); }
  function focusable(r) { return !!r && r.kind !== "head" && r.kind !== "info"; }
  function firstRow(rows) { for (var i = 0; i < rows.length; i++) if (focusable(rows[i])) return i; return -1; }
  function stepRow(rows, i, d) { for (var j = i + d; j >= 0 && j < rows.length; j += d) if (focusable(rows[j])) return j; return i; }
  function indexOfKey(rows, k) { for (var i = 0; i < rows.length; i++) if (rows[i].key === k) return i; return -1; }
  function head(label) { return { kind: "head", key: "h:" + label, label: label }; }
  function info(key, label, value, sub) { return { kind: "info", key: key, label: label, value: value, sub: sub }; }

  // A dropdown: one row showing the chosen item; OK opens the list under it (SET.dropOpen = its key), picking
  // an item closes it, Back closes it. items: [{ id, label, sub, act }]. Used by Look, Style, Voice and others.
  function dropdownRows(rows, key, label, sub, items, curId) {
    var open = SET.dropOpen === key, cur = items.filter(function (x) { return x.id === curId; })[0];
    rows.push({ kind: "drop", key: key, label: label, sub: sub || "", value: (cur ? cur.label : "\u2014") + (open ? "  \u25B4" : "  \u25BE"), act: function () {
      SET.dropOpen = open ? null : key;
      SET.keyFocus = SET.dropOpen ? key + ":" + (cur ? cur.id : items[0] && items[0].id) : key;
    } });
    if (open) items.forEach(function (x) {
      rows.push({ kind: "choice", opt: true, key: key + ":" + x.id, label: x.label, sub: x.sub || "", checked: x.id === curId, act: function () {
        x.act(); SET.dropOpen = null; SET.keyFocus = key;
      } });
    });
  }
  // A grid of big tiles (the Theme Store): ONE row of kind "grid" { tiles: [{ name, label, pic, src, act }] }.
  // Left and right move along the tiles, up and down by a row of GRID_N, OK runs the tile's act().
  var GRID_N = 3;
  function gridHue(id) { var h = 0; for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 360; return h; }
  function gridMove(r, dx, dy) {
    var n = r.tiles.length, gi = Math.max(0, Math.min(SET.gi, n - 1));
    if (dx) {
      if (dx < 0 && gi % GRID_N === 0) return false;
      SET.gi = Math.max(0, Math.min(n - 1, gi + dx)); SET.gcol = SET.gi % GRID_N; return true;
    }
    var ng = gi + dy * GRID_N;
    if (ng >= n && dy > 0 && Math.floor((n - 1) / GRID_N) > Math.floor(gi / GRID_N)) ng = n - 1;   // a short last row
    if (ng < 0 || ng >= n) return false;
    SET.gi = ng; return true;
  }
  function gridEnter(r, dy) {   // arriving on a grid row from above or below, in the same column when there is one
    var n = r.tiles.length, c = Math.min(SET.gcol || 0, GRID_N - 1);
    SET.gi = dy > 0 ? Math.min(c, n - 1) : Math.min(n - 1, Math.floor((n - 1) / GRID_N) * GRID_N + c);
    if (SET.gi < 0) SET.gi = 0;
  }

  function sectionRows(id) {
    if (id === "look") return lookRows();
    if (id === "background") return backgroundRows();
    if (id === "themes") return themeRows();
    if (id === "home") return homeRows();
    if (id === "edit") return editRows();
    if (id === "msgcal") return msgCalRows();
    if (id === "sports") return sportsRows();
    if (id === "art") return artSectionRows();
    return systemRows();
  }

  // Sports rows come from sports.js, built with these helpers (h):
  //   h.t(key, vars)            the home's words           h.head(label)              a heading
  //   h.info(key, label, value, sub)   a line of text, not focusable
  //   h.typing(spec)            opens the text box (TV keyboard / phone remote Type), like the town search:
  //                             { label, value, search: true, live(q), submit(q) }; h.stopTyping() closes it
  //   h.rerender()              draw the rows again after something changed (a search came back)
  //   h.message(text)           a short note under the rows       h.icon(name)  one of the home's SVG icons
  // A row is an object { kind, key, label, sub, value, act } (key is unique in the list):
  //   kind "action"  OK runs act()            kind "choice"  adds checked: bool, shows a tick
  //   kind "check"   a box, checked: bool     kind "toggle"  shows value ("On"/"Off")
  //   kind "input"   opens typing: act() calls h.typing(...)
  //   move: function (d) on a row lets OK-and-hold pick it up and the arrows move it (d is -1 or +1).
  // act() may change things and call h.rerender(); the screen also redraws after every act().
  function sportsRows() {
    var H = window.HearthSports;
    if (!H || !H.settingsRows) return [info("sports-none", t("sec_sports"))];
    try {
      return H.settingsRows({ t: t, head: head, info: info, typing: startTyping, stopTyping: stopTyping,
        rerender: function () { if (zone === "settings" && !SET.typing) renderSettings(); }, message: function (m) { SET.msg = m || ""; },
        icon: function (n) { return ICONS[n] || ""; } }) || [];
    } catch (e) { return [info("sports-err", t("sec_sports"))]; }
  }

  function languageRows() {
    var L = window.I18N;
    var rows = L ? L.langs.map(function (l) {
      return { kind: "choice", key: "lang:" + l.id, label: l.name, lang: l.locale, checked: L.lang() === l.id, act: function () {
        ST.lang = l.id; L.set(l.id); saveSettings(); staticText();
        if (CLOCK24 !== clock24()) { CLOCK24 = !CLOCK24; glassShown = ""; clock(); }
      } };
    }) : [];
    rows.push(info("lang-note", t("lang_note")));
    return rows;
  }

  // ---- location: Open-Meteo's place search (free, no key) ----
  var geoTimer = null, geoTicket = 0;
  function locationRows() {
    var geo = SET.geo;
    var rows = [info("loc-now", t("loc_now"), WXCFG.place || t("loc_unset"), WXCFG.timezone && WXCFG.timezone !== "auto" ? WXCFG.timezone : "")];
    rows.push({ kind: "input", key: "loc-search", label: t("loc_search"), value: geo.q, act: function () {
      startTyping({ label: t("loc_type"), value: geo.q, search: true,
        live: function (q) { findPlaces(q, false); }, submit: function (q) { findPlaces(q, true); } });
    } });
    if (geo.busy) rows.push(info("loc-busy", t("loc_searching")));
    else if (geo.err) rows.push(info("loc-err", t("loc_error")));
    else if (geo.list && !geo.list.length) rows.push(info("loc-none", t("loc_none", { q: geo.q })));
    if (geo.list && geo.list.length) {
      rows.push(head(t("loc_results")));
      geo.list.forEach(function (p, i) {
        rows.push({ kind: "choice", key: "place:" + i, label: p.name, sub: p.area,
          checked: !!(ST.place && ST.place.lat === p.lat && ST.place.lon === p.lon), act: function () { choosePlace(p); } });
      });
    }
    if (ST.place) {
      rows.push({ kind: "action", key: "loc-reset", label: t("loc_reset"), act: function () {
        delete ST.place;
        WXCFG = CFG.weather || WX_DEFAULT;
        saveSettings();
        SET.msg = t("loc_set", { place: WXCFG.place || "" });
      } });
    }
    rows.push(info("loc-note", t("loc_note")));
    return rows;
  }
  // In the home's language. A language with a country of its own (Italian: Italy) asks there too and
  // lists those places first, so the small towns are not lost among bigger places abroad, while
  // "Londra" still finds London. Either search may fail on its own.
  function geocode(q) {
    var L = window.I18N, lang = (L ? L.lang() : "en").slice(0, 2), home = L ? L.country() : "";
    var url = "https://geocoding-api.open-meteo.com/v1/search?count=8&format=json&language=" + lang + "&name=" + encodeURIComponent(q);
    var get = function (u) {
      return fetch(u).then(function (r) { if (!r.ok) throw new Error("place search " + r.status); return r.json(); })
        .then(null, function () { return null; });
    };
    return Promise.all(home ? [get(url + "&countryCode=" + home), get(url)] : [get(url)]).then(function (js) {
      if (!js.some(Boolean)) throw new Error("place search");
      var seen = {}, out = [];
      js.forEach(function (j) {
        ((j && j.results) || []).forEach(function (r) {
          if (!isFinite(r.latitude) || !isFinite(r.longitude) || seen[r.id]) return;
          seen[r.id] = true;
          out.push(r);
        });
      });
      return out.slice(0, 10).map(function (r) {
        // two decimals is about a kilometre: the town, never the house
        return { name: r.name, area: placeArea(r, home),
          lat: Math.round(r.latitude * 100) / 100, lon: Math.round(r.longitude * 100) / 100, timezone: r.timezone || "auto" };
      });
    });
  }
  // What tells places with the same name apart: the municipality it belongs to (Italy: the comune),
  // then the province or county, then the region or state, and the country unless it is the
  // language's own. Each one only once, and not when it is the place's own name.
  function placeArea(r, home) {
    var out = [];
    [r.admin3, r.admin2, r.admin1].forEach(function (a) {
      a = String(a || "").trim();
      if (a && a.replace(/^Comune di /, "") !== r.name && out.indexOf(a) < 0) out.push(a);
    });
    if (r.country && r.country_code !== home) out.push(r.country);
    return out.join(", ");
  }
  // While typing: a search half a second after the last key. OK: straight away, then onto the first place.
  function findPlaces(q, go) {
    clearTimeout(geoTimer);
    q = (q || "").trim();
    SET.geo.q = q;
    if (q.length < 2) {
      SET.geo = { q: q, list: null, busy: false, err: false };
      if (zone === "settings") renderSettings();
      return;
    }
    var run = function () {
      var ticket = ++geoTicket;
      SET.geo.busy = true; SET.geo.err = false;
      if (zone === "settings") renderSettings();
      geocode(q).then(function (list) {
        if (ticket !== geoTicket) return;
        SET.geo = { q: q, list: list, busy: false, err: false };
        if (go && list.length && !SET.typing) { SET.col = "rows"; SET.keyFocus = "place:0"; }
        if (zone === "settings") renderSettings();
      }, function () {
        if (ticket !== geoTicket) return;
        SET.geo = { q: q, list: null, busy: false, err: true };
        if (zone === "settings") renderSettings();
      });
    };
    if (go) run(); else geoTimer = setTimeout(run, 500);
  }
  function choosePlace(p) {
    ST.place = { name: p.name, lat: p.lat, lon: p.lon, timezone: p.timezone };
    WXCFG = { lat: p.lat, lon: p.lon, place: p.name, timezone: p.timezone };
    saveSettings();
    SET.msg = t("loc_set", { place: p.name });
    data.weather = null;
    refreshWeather();
  }

  // ---- weather ----
  function weatherRows() {
    return [
      { kind: "toggle", key: "wx-show", label: t("wx_show"), value: WX_SHOW ? t("on") : t("off"), act: function () {
        WX_SHOW = !WX_SHOW; ST.wx_show = WX_SHOW; saveSettings();
        if (WX_SHOW) refreshWeather();
        clock();
      } },
      { kind: "cycle", key: "wx-unit", label: t("wx_units"), value: WX_F ? "°F (Fahrenheit)" : "°C (Celsius)", act: function () {
        WX_F = !WX_F; ST.wx_unit = WX_F ? "f" : "c"; saveSettings(); clock();
      } },
      { kind: "cycle", key: "wx-every", label: t("wx_every"), value: t("every_min", { n: WX_EVERY }), act: function () {
        WX_EVERY = WX_EVERY === 15 ? 30 : WX_EVERY === 30 ? 60 : 15; ST.wx_every = WX_EVERY; saveSettings();
      } },
      info("wx-provider", t("wx_provider"), "Open-Meteo", t("wx_provider_note")),
      info("wx-night", t("wx_night_only"))
    ];
  }

  // ---- look, scenes and the household's own photos ----
  var SECS_STEPS = [10, 15, 20, 30, 45, 60, 120];
  // The looks: this page's own two, then the three film homes, each a whole page inside the app.
  function lookList() { return [{ id: "night" }, { id: "classic" }].concat(filmLooks()); }
  // a look's name in the home's language when it has one, else the theme's own
  function lookWord(key, fallback) { var w = t(key); return w === key ? fallback || "" : w; }
  var MSG_SECS_STEPS = [5, 10, 15, 20, 30];
  var MSG_OPACITY_STEPS = [60, 70, 80, 90, 100];
  // Calendar: the events sent from the send page. It is a snapshot, so the rows say plainly that it
  // does not refresh by itself. While the switch is off the bridge gives no sent time, so the row says so.
  function calendarRows() {
    var on = calOn(), cal = tvObj("calendar"), n = calCount(), rows = [];
    var evs = Array.isArray(cal.events) ? cal.events : [];
    rows.push({ kind: "toggle", key: "cal-on", label: t("cal_on"), sub: t("cal_on_sub"), value: on ? t("on") : t("off"), act: function () {
      var ok = false;
      try { ok = !!(TV && TV.setCalendarOn && TV.setCalendarOn(!on)); } catch (e) {}
      if (!ok) SET.msg = t("msg_failed");
      renderMsgCal();
    } });
    rows.push({ kind: "cycle", key: "cal-count", label: t("cal_count"), sub: t("cal_count_sub"), value: String(n), act: function () {
      var ok = false;
      try { ok = !!(TV && TV.setCalCount && TV.setCalCount(n % 5 + 1)); } catch (e) {}
      if (!ok) SET.msg = t("msg_failed");
      renderMsgCal();
    } });
    var mx = calMax();
    rows.push({ kind: "cycle", key: "cal-max", label: t("cal_max"), sub: t("cal_max_sub"), value: mx ? String(mx) : t("cal_max_fit"), act: function () {
      ST.cal_max = CAL_MAX[(CAL_MAX.indexOf(calMax()) + 1) % CAL_MAX.length]; saveSettings(); renderMsgCal();
    } });
    var at = Number(cal.at) || 0;
    rows.push(info("cal-last", t("cal_last"), at ? whenText(at) : on ? t("cal_none") : t("cal_last_off")));
    if (evs.length) rows.push({ kind: "action", key: "cal-clear", label: t("cal_clear"), danger: true, act: clearCalendar });
    rows.push(info("cal-how", t("cal_how")));
    return rows;
  }
  function clearCalendar() {
    var ok = false;
    try { ok = !!(TV && TV.clearCalendar && TV.clearCalendar()); } catch (e) {}
    if (!ok) SET.msg = t("msg_failed");
    renderMsgCal();
  }
  // Art (any-tv-art): on or off, how long the TV waits before it, and when the TV goes to sleep.
  var ART_IDLE_STEPS = [5, 10, 15, 20, 30, 60], TV_SLEEP_STEPS = [1, 2, 3, 4, 6, 8];
  function nextStep(list, now) {
    for (var i = 0; i < list.length; i++) if (list[i] > now) return list[i];
    return list[0];
  }
  function artRows(rows) {
    if (!nativeArt()) { rows.push(info("art-none", t("art_needs_app"))); return; }
    rows.push({ kind: "toggle", key: "art", label: t("art_setting"), sub: t("art_setting_sub"), value: artIsOn() ? t("on") : t("off"),
      act: function () { toggleArt(); } });
    var idle = artIdle();
    rows.push({ kind: "cycle", key: "art-idle", label: t("art_idle"), value: t("n_min", { n: idle }), act: function () {
      try { if (!TV.setArtIdleMinutes(nextStep(ART_IDLE_STEPS, idle))) SET.msg = t("art_failed"); } catch (e) { SET.msg = t("art_failed"); }
    } });
    var hours = 0;
    try { hours = TV.tvSleepHours(); } catch (e) {}
    rows.push({ kind: "cycle", key: "tv-sleep", label: t("tv_sleep"), sub: t("tv_sleep_sub"),
      value: hours ? t("n_hours", { n: hours }) : t("never"), act: function () {
        try { if (!TV.setTvSleepHours(nextStep(TV_SLEEP_STEPS, hours))) SET.msg = t("art_failed"); } catch (e) { SET.msg = t("art_failed"); }
      } });
  }
  // A list from the TV as JSON (an array of rows); a missing bridge or a bad answer gives none.
  function tvList(fn) {
    try { var v = JSON.parse(fn()); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  // Messages: the phone's messages on the TV. Off shows only the switch and the status; the rest shows when on.
  function messagesRows() {
    var rows = [], on = false, hasPass = false, page = "", secs = 0, opacity = 0, cur = "", st = "";
    try { on = !!(TV && TV.msgOn && TV.msgOn()); } catch (e) {}
    rows.push({ kind: "toggle", key: "msg-on", label: t("msg_on"), sub: t("msg_on_sub"), value: on ? t("on") : t("off"), act: function () {
      var ok = false;
      try { ok = !!(TV && TV.setMsgOn && TV.setMsgOn(!on)); } catch (e) {}
      if (!ok) SET.msg = t("msg_failed");
    } });
    if (on) {
      try { hasPass = String(TV.msgPassphrase() || "").length > 0; } catch (e) {}   // only whether one is set; never shown
      rows.push({ kind: "input", key: "msg-pass", label: t("msg_pass"), sub: hasPass ? t("msg_pass_set") : t("msg_pass_none"), act: function () {
        startTyping({ label: t("msg_pass_type"), value: "", submit: function (v) {
          var ok = false;
          try { ok = !!TV.setMsgPassphrase(v); } catch (e) {}
          if (!ok) SET.msg = t("msg_pass_bad");
        } });
      } });
      if (hasPass) rows.push({ kind: "action", key: "msg-pass-clear", label: t("msg_pass_clear"), danger: true, act: function () {
        var ok = false;
        try { ok = !!TV.setMsgPassphrase(""); } catch (e) {}
        if (!ok) SET.msg = t("msg_pass_bad");
      } });
      try { page = String(TV.msgSendPage() || ""); } catch (e) {}
      rows.push({ kind: "input", key: "msg-page", label: t("msg_page"), sub: page || t("msg_page_none"), act: function () {
        startTyping({ label: t("msg_page_type"), value: page, url: true, submit: function (v) {
          var ok = false;
          try { ok = !!TV.setMsgSendPage(v); } catch (e) {}
          if (!ok) SET.msg = t("msg_page_bad");
        } });
      } });
      try { secs = TV.msgSeconds(); } catch (e) {}
      rows.push({ kind: "cycle", key: "msg-secs", label: t("msg_secs"), value: t("n_secs", { n: secs }), act: function () {
        var ok = false;
        try { ok = !!TV.setMsgSeconds(nextStep(MSG_SECS_STEPS, secs)); } catch (e) {}
        if (!ok) SET.msg = t("msg_failed");
      } });
      var styles = tvList(function () { return TV.msgStyles(); });
      try { cur = TV.msgStyle() || ""; } catch (e) {}
      if (styles.length) {
        rows.push(head(t("msg_style_head")));
        styles.forEach(function (x) {
          rows.push({ kind: "choice", key: "msg-style:" + x.id, label: x.name, checked: x.id === cur, act: function () {
            var ok = false;
            try { ok = !!TV.setMsgStyle(x.id); } catch (e) {}
            if (!ok) SET.msg = t("msg_failed");
          } });
        });
      }
      try { opacity = TV.msgOpacity(); } catch (e) {}
      rows.push({ kind: "cycle", key: "msg-opacity", label: t("msg_opacity"), value: t("n_percent", { n: opacity }), act: function () {
        var ok = false;
        try { ok = !!TV.setMsgOpacity(nextStep(MSG_OPACITY_STEPS, opacity)); } catch (e) {}
        if (!ok) SET.msg = t("msg_failed");
      } });
      rows.push(head(t("msg_speak_head")));
      var canSpeak = false, speakOn = false, curVoice = "";
      try { canSpeak = !!TV.msgSpeakAvailable(); } catch (e) {}
      if (!canSpeak) rows.push(info("msg-speak-none", t("msg_speak_none")));
      else {
        try { speakOn = !!TV.msgSpeak(); } catch (e) {}
        rows.push({ kind: "toggle", key: "msg-speak", label: t("msg_speak"), sub: t("msg_speak_sub"), value: speakOn ? t("on") : t("off"), act: function () {
          var ok = false;
          try { ok = !!TV.setMsgSpeak(!speakOn); } catch (e) {}
          if (!ok) SET.msg = t("msg_failed");
        } });
        if (speakOn) {
          var voices = tvList(function () { return TV.msgVoices(); });
          try { curVoice = TV.msgVoice() || ""; } catch (e) {}
          if (!voices.length) rows.push(info("msg-voices-none", t("msg_voices_none")));
          else {
            // a dropdown: one row with the voice in use; OK opens the list under it, picking one closes it
            dropdownRows(rows, "msg-voice", t("msg_voice"), "", voices.map(function (x) {
              return { id: x.id, label: x.name, act: function () {
                var ok = false;
                try { ok = !!TV.setMsgVoice(x.id); } catch (e) {}
                if (!ok) SET.msg = t("msg_failed");
              } };
            }), curVoice || voices[0].id);
          }
        }
      }
      rows.push(head(t("msg_test_head")));
      rows.push({ kind: "action", key: "msg-test", label: t("msg_test"), act: function () {
        var ok = false;
        try { ok = !!TV.msgTest(false); } catch (e) {}
        if (!ok) SET.msg = t("msg_test_failed");
      } });
      rows.push({ kind: "action", key: "msg-test-important", label: t("msg_test_important"), act: function () {
        var ok = false;
        try { ok = !!TV.msgTest(true); } catch (e) {}
        if (!ok) SET.msg = t("msg_test_failed");
      } });
    }
    try { st = String(TV.msgStatus() || ""); } catch (e) {}
    rows.push(head(t("msg_status_head")));
    st.split("\n").filter(function (line) { return line.trim() !== ""; }).forEach(function (line, i) {
      rows.push(info("msg-status:" + i, line));
    });
    // the message of the day: what is up now, and a clear (a danger row, so it asks twice)
    // (the daily line is not cleared here: switching it off below is what takes it away)
    var mnow = tvObj("motd"), mdaily = dailyOn();
    rows.push(head(t("motd_head")));
    rows.push(info("motd-now", t("motd_now"), mnow.text || t("motd_none"), motdFrom(mnow) || undefined));
    if (mnow.text && mnow.source !== "daily") rows.push({ kind: "action", key: "motd-clear", label: t("motd_clear"), danger: true, act: clearMotd });
    rows.push({ kind: "toggle", key: "motd-daily", label: t("motd_daily"), value: mdaily ? t("on") : t("off"), act: function () {
      var ok = false;
      try { ok = !!(TV && TV.setDailyOn && TV.setDailyOn(!mdaily)); } catch (e) {}
      if (!ok) SET.msg = t("msg_failed");
    } });
    rows.push(info("motd-daily-info", t("motd_daily_info")));
    return rows;
  }
  function clearMotd() {
    var ok = false;
    try { ok = !!(TV && TV.clearMotd && TV.clearMotd()); } catch (e) {}
    if (!ok) SET.msg = t("msg_failed");
    renderMsgCal();
  }
  // Art: the switch and the timers (artRows), then how pictures change and which photos, and the status.
  // Off shows only the switch and the status.
  function artSectionRows() {
    var rows = [], on = artIsOn(), pick = "", st = "";
    artRows(rows);
    if (!on) rows = rows.slice(0, 1);
    if (on) {
      try { pick = TV.artPick() || ""; } catch (e) {}
      rows.push(head(t("art_pick_head")));
      [["shuffle", t("art_pick_shuffle")], ["turn", t("art_pick_turn")], ["day", t("art_pick_day")]].forEach(function (p) {
        rows.push({ kind: "choice", key: "art-pick:" + p[0], label: p[1], checked: pick === p[0], act: function () {
          var ok = false;
          try { ok = !!TV.setArtPick(p[0]); } catch (e) {}
          if (!ok) SET.msg = t("art_failed");
        } });
      });
      var photos = tvList(function () { return TV.artPhotos(); });
      rows.push(head(t("art_photos_head")));
      if (!photos.length) rows.push(info("art-photos-none", t("art_photos_none")));
      photos.forEach(function (x) {
        rows.push({ kind: "check", key: "art-photo:" + x.id, label: x.name, checked: !!x.on,
          thumb: "http://tvos.invalid/artphoto/" + encodeURIComponent(x.id), act: function () {
            var ok = false;
            try { ok = !!TV.setArtPhoto(x.id, !x.on); } catch (e) {}
            if (!ok) SET.msg = t("art_failed");
          } });
      });
    }
    try { st = String(TV.artStatus() || ""); } catch (e) {}
    if (st) rows.push(info("art-status", st));
    return rows;
  }
  // ---- Theme Store: film looks downloaded from GitHub, and removed again to free the space ----
  // The app does the work (ThemeStore.kt); this asks, and looks again every half second while a
  // fetch or a download is going.
  var THS = { asked: false, timer: null, cat: null, busy: {} };
  function tsJson(fn, dflt) {
    try { var v = JSON.parse(fn()); return v && typeof v === "object" ? v : dflt; } catch (e) { return dflt; }
  }
  function tsSize(n) {
    n = Number(n) || 0;
    return n >= 1e9 ? (n / 1e9).toFixed(1) + " GB" : n >= 1e5 ? (n / 1e6).toFixed(1) + " MB" : Math.round(n / 1e3) + " KB";
  }
  function tsErr(code) { var k = "ts_err_" + code; return lookWord(k, t("ts_err_unknown")); }
  function tsBusy(s) { return s.state === "downloading" || s.state === "installing"; }
  // Look again soon while something is in flight; stops by itself when nothing is, or the section closes.
  function tsPoll() {
    if (THS.timer) return;
    THS.timer = setInterval(function () {
      var open = zone === "settings" && !SET.typing && SECS[SET.sec] && SECS[SET.sec][0] === "themes";
      if (!open) { clearInterval(THS.timer); THS.timer = null; return; }
      renderSettings();
    }, 500);
  }
  function tsStopPoll() { if (THS.timer) { clearInterval(THS.timer); THS.timer = null; } }
  function tsHave() { var h = {}; filmLooks().forEach(function (x) { h[x.id] = x; }); return h; }
  // What the store knows about one catalog entry: built in, installed (and its version), updatable, downloading.
  function tsInfo(c, have) {
    var isStyle = c.kind === "style";
    var s = tsJson(function () { return TV.themeStatus(c.id); }, { state: "idle" }), mine = isStyle ? null : have[c.id];
    var o = { c: c, id: c.id, isStyle: isStyle, s: s, size: tsSize(c.size), name: isStyle ? c.name : lookWord("look_" + c.id, c.name) };
    if (tsBusy(s)) { THS.busy[c.id] = 1; o.busy = true; }
    else if (THS.busy[c.id]) { delete THS.busy[c.id]; if (isStyle && window.HearthStyles && HearthStyles.reload) HearthStyles.reload(); }
    o.builtIn = !!(mine && mine.source === "built-in" && s.state !== "installed");
    o.have = isStyle ? s.state === "installed" : !!(mine && mine.source === "installed");
    o.v = isStyle ? Number(s.version) || 1 : o.have ? Number(mine.version) || 1 : 0;
    o.bytes = isStyle ? c.size : o.have ? mine.bytes : 0;
    o.update = o.have && Number(c.version) > o.v;
    return o;
  }
  // OK on an installed or built-in tile: a page with Use, Update and Remove
  function openThemeDetail(id, back) {
    var find = function () { return ((THS.cat && THS.cat.themes) || []).filter(function (c) { return c.id === id; })[0]; };
    var c0 = find();
    if (!c0) return;
    SET.sub = { back: back, crumb: t("sec_themes"), title: function () { var c = find(); return c ? (c.kind === "style" ? c.name : lookWord("look_" + c.id, c.name)) : id; },
      rows: function () {
        var c = find(), rows = [];
        if (!c) return rows;
        var o = tsInfo(c, tsHave());
        if (o.busy) { rows.push(info("tsd-busy", o.s.state === "downloading" ? t("ts_downloading", { p: o.s.progress || 0 }) : t("ts_installing"))); tsPoll(); return rows; }
        if (!o.have && !o.builtIn) return rows;   // removed: the page closes
        if (c.sub) rows.push(info("tsd-sub", c.sub));
        rows.push({ kind: "action", key: "tsd-use", label: t("ts_use"), act: function () { tsUse(o); } });
        if (o.update) rows.push({ kind: "action", key: "tsd-update", label: t("ts_update", { v: c.version }), sub: t("ts_update_sub"), act: function () { tsInstall(id); } });
        if (o.have) rows.push({ kind: "action", key: "tsd-remove", label: t("ts_uninstall"), danger: true, confirmText: t("ts_confirm"),
          sub: t("ts_uninstall_sub", { size: tsSize(o.bytes) }), act: function () { tsUninstall(id, o.isStyle); SET.keyFocus = back; SET.sub = null; } });
        return rows;
      } };
    SET.keyFocus = "tsd-use";
  }
  function tsUse(o) {
    if (o.isStyle) {
      if (lookSetting() !== "night") { ST.look = "night"; keep("tvhome.look", "night"); saveSettings(); }
      setStyle(o.id);
      if (lookSetting() === "night") openLook("night");
    } else { ST.look = o.id; keep("tvhome.look", o.id); saveSettings(); openLook(o.id); }
    SET.msg = t("ts_used", { name: o.name });
  }
  function themeRows() {
    if (!TV || !TV.themeCatalog) return [info("ts-none", t("sec_themes"), "", t("ts_off"))];
    // asked once per visit (and again on Try again); only a fetch still running is looked at again
    if (!THS.asked || !THS.cat || THS.cat.state === "loading") {
      THS.asked = true;
      THS.cat = tsJson(function () { return TV.themeCatalog(); }, { state: "error", error: "bad", themes: [] });
    }
    var cat = THS.cat;
    var used = tsJson(function () { return TV.themeStorage(); }, { used: 0, free: 0 });
    var have = tsHave();
    var rows = [], moving = cat.state === "loading";
    if (cat.state === "off") return [info("ts-off", t("sec_themes"), "", t("ts_off"))];
    rows.push(head(t("ts_storage", { used: tsSize(used.used), free: tsSize(used.free) })));
    // Looks first, then Styles grouped by category; each group is a grid of big tiles with a picture
    var all = cat.themes || [], looks = all.filter(function (c) { return c.kind !== "style"; }), styleList = all.filter(function (c) { return c.kind === "style"; });
    var grid = function (key, list) {
      var tiles = list.map(function (c) {
        var o = tsInfo(c, have);
        if (o.busy) moving = true;
        var label = o.busy ? (o.s.state === "downloading" ? t("ts_downloading", { p: o.s.progress || 0 }) : t("ts_installing")) :
          o.builtIn ? t("ts_built_in") : o.update ? t("ts_update", { v: c.version }) : o.have ? t("ts_installed", { v: o.v }) :
          o.s.state === "error" ? t("ts_try_again") : o.size;
        return { id: c.id, name: o.name, label: label, src: c.preview || "", state: o.busy ? "busy" : o.have || o.builtIn ? "have" : "",
          act: function () {
            if (o.busy) return;
            if (o.have || o.builtIn) openThemeDetail(c.id, key);
            else tsInstall(c.id);
          } };
      });
      rows.push({ kind: "grid", key: key, tiles: tiles, act: function (j) { if (tiles[j]) tiles[j].act(); } });
    };
    if (looks.length) { if (styleList.length) rows.push(head(t("ts_looks"))); grid("tsg:looks", looks); }
    if (styleList.length) {
      rows.push(head(t("ts_styles")));
      var groups = {}, order = [];
      styleList.slice().sort(function (x, y) { return (x.category || "").localeCompare(y.category || "") || x.name.localeCompare(y.name); }).forEach(function (c) {
        var k = c.category || "";
        if (!groups[k]) { groups[k] = []; order.push(k); }
        groups[k].push(c);
      });
      order.forEach(function (k) { if (k) rows.push(head(k)); grid("tsg:s:" + k, groups[k]); });
    }
    if (cat.state === "loading" && !(cat.themes || []).length) rows.push(info("ts-loading", t("ts_loading")));
    else if (cat.state === "error" && !(cat.themes || []).length) {
      rows.push(info("ts-err", tsErr(cat.error || "net")));
      rows.push({ kind: "action", key: "ts-retry", label: t("ts_try_again"), act: function () { THS.asked = false; } });
    } else if (cat.state !== "loading" && !(cat.themes || []).length) rows.push(info("ts-empty", t("ts_none")));
    else if (cat.state === "error") rows.push(info("ts-err", tsErr(cat.error || "net")));
    if (moving) tsPoll();
    return rows;
  }
  function tsInstall(id) {
    var ok = false;
    try { ok = !!TV.themeInstall(id); } catch (e) {}
    if (!ok) SET.msg = tsErr("bad");
    tsPoll();
  }
  function tsUninstall(id, isStyle) {
    var r = tsJson(function () { return TV.themeUninstall(id); }, { ok: false, freed: 0 });
    SET.msg = r.ok ? t("ts_freed", { size: tsSize(r.freed) }) : tsErr("busy");
    if (r.ok && isStyle && window.HearthStyles && HearthStyles.reload) {
      if (ST.style === id) { ST.style = "off"; keep("tvhome.style", "off"); saveSettings(); }
      HearthStyles.reload();
    }
    if (r.ok && lookSetting() === id) { ST.look = "night"; keep("tvhome.look", "night"); saveSettings(); }
  }
  // ---- Font, accent colour, background colour and the Night clock's face (Home settings, Look) ----
  var FONTS = [["", "font_style", ""], ["inter", "font_inter", '"Inter", system-ui, sans-serif', 500],
    ["antonio", "font_antonio", '"Antonio", "Arial Narrow", sans-serif', 300], ["jost", "font_jost", '"Jost", sans-serif', 500],
    ["nunito", "font_nunito", '"Nunito", sans-serif', 500], ["cormorant", "font_cormorant", '"Cormorant Garamond", serif', 600]];
  var ACCENTS = [["", "accent_style", ""], ["gold", "accent_gold", "#ffd27a"], ["amber", "accent_amber", "#ffb347"], ["coral", "accent_coral", "#ff8a75"],
    ["rose", "accent_rose", "#ff8fb3"], ["violet", "accent_violet", "#b79bff"], ["sky", "accent_sky", "#7cc4ff"], ["teal", "accent_teal", "#5fd8cf"],
    ["mint", "accent_mint", "#8ee6a8"], ["white", "accent_white", "#ffffff"]];
  var BG_COLS = [["", "bg_off", ""], ["midnight", "bg_midnight", "#14213d"], ["charcoal", "bg_charcoal", "#26272b"], ["green", "bg_green", "#12302a"],
    ["plum", "bg_plum", "#34203d"], ["sand", "bg_sand", "#6b5c46"], ["slate", "bg_slate", "#3b4655"], ["black", "bg_black", "#000000"]];
  // Big (a Style's clock at the Night look's size): Antonio 400 px is the Night clock; other fonts are narrower in height
  // for the same width, so they get the size that fills the same room (measured: "10:42" about 860 px wide)
  var BIG_PX = { inter: 326, jost: 325, nunito: 326, cormorant: 460, antonio: 400 };
  var FACES = ["glass", "liquid", "bold", "thin", "flip", "analogue"];
  // The colour of the home's text: Auto leaves every look as it is; the others recolour the clock, date,
  // greeting, shelf titles and a Style's widgets (html.has-fc with --fc, --fc-2, --fc-3; app.css and styles.css)
  var FONTCOLS = [["", "fcol_auto", ""], ["white", "fcol_white", "#ffffff"], ["cream", "fcol_cream", "#f6ecd6"], ["silver", "fcol_silver", "#cfd4dc"],
    ["black", "fcol_black", "#111111"], ["accent", "fcol_accent", "accent"]];
  var FONTC = "";
  function fcHex(id) { var h = pickOf(FONTCOLS, id)[2]; return h === "accent" ? styleAccent() || "#ffd27a" : h; }
  var FONT = "", ACCENT = "", BG_COL = "", CLOCK_FACE = "glass";
  function pickOf(list, id) { for (var i = 0; i < list.length; i++) if (list[i][0] === id) return list[i]; return list[0]; }
  function hexRgb(h) { var n = parseInt(String(h).slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function mixHex(h, to, k) { var a = hexRgb(h), o = []; for (var i = 0; i < 3; i++) o.push(Math.round(a[i] + (to - a[i]) * k)); return "rgb(" + o.join(",") + ")"; }
  function faceSetting() {
    if (FACES.indexOf(ST.clock_face) >= 0) return ST.clock_face;
    return (ST.clock_style || HOME.clock_style) === "liquid" ? "liquid" : "glass";
  }
  // What a Style's clock should do: a face of its own choosing (ST.style_clock) and Big (ST.clock_big)
  function styleClockCfg() { var face = FACES.indexOf(ST.style_clock) >= 0 ? ST.style_clock : "";
    var ant = FONT === "antonio" || (!FONT && (face === "" || face === "glass" || face === "liquid"));   // Night's own digits
    return { face: face, big: ST.clock_big === true, px: ant ? 400 : BIG_PX[FONT || "inter"], night: ant && !FONT }; }
  function styleAccent() { return pickOf(ACCENTS, ACCENT)[2] || ""; }
  // Put the chosen font, accent colour, background colour and clock face on the page (classes and
  // variables on <html>, app.css does the rest). Seen straight away.
  function applyLook() {
    var r = document.documentElement, f = pickOf(FONTS, FONT), a = pickOf(ACCENTS, ACCENT), b = pickOf(BG_COLS, BG_COL), i;
    r.classList.toggle("has-font", !!f[2]);
    if (f[2]) { r.style.setProperty("--hf", f[2]); r.style.setProperty("--hfw", f[3]); r.style.setProperty("--hdw", f[0] === "cormorant" ? 400 : 300); }
    else { r.style.removeProperty("--hf"); r.style.removeProperty("--hfw"); r.style.removeProperty("--hdw"); }
    r.classList.toggle("has-accent", !!a[2]);
    if (a[2]) { r.style.setProperty("--ac", a[2]); r.style.setProperty("--ac-rgb", hexRgb(a[2]).join(",")); }
    else { r.style.removeProperty("--ac"); r.style.removeProperty("--ac-rgb"); }
    var fc = fcHex(FONTC);
    r.classList.toggle("has-fc", !!fc);
    if (fc) { var rgb = hexRgb(fc).join(","); r.style.setProperty("--fc", fc); r.style.setProperty("--fc-2", "rgba(" + rgb + ",0.78)"); r.style.setProperty("--fc-3", "rgba(" + rgb + ",0.58)"); }
    else { r.style.removeProperty("--fc"); r.style.removeProperty("--fc-2"); r.style.removeProperty("--fc-3"); }
    r.classList.toggle("bg-col", NIGHT && !!b[2]);
    if (b[2]) { r.style.setProperty("--bgc-a", mixHex(b[2], 255, 0.1)); r.style.setProperty("--bgc-b", b[2]); }
    for (i = 0; i < FACES.length; i++) r.classList.toggle("cf-" + FACES[i], CLOCK_FACE === FACES[i]);
    r.classList.toggle("cf-alt", ["bold", "thin", "flip", "analogue"].indexOf(CLOCK_FACE) >= 0);
    CLOCK_LIQUID = CLOCK_FACE === "liquid";
    glassClasses();
  }
  function relook() {
    applyLook(); glassShown = "";
    if (NIGHT) clock();
    var fam = pickOf(FONTS, FONT)[2];
    if (fam && document.fonts && document.fonts.load) document.fonts.load("500 20px " + fam.split(",")[0]).then(function () { glassShown = ""; if (NIGHT) clock(); });
    if (window.HearthStyles && styleOn()) window.HearthStyles.apply(window.HearthStyles.active());
  }
  function stepList(list, cur, d) { var i = 0; for (var k = 0; k < list.length; k++) if (list[k][0] === cur) i = k; return list[(i + d + list.length) % list.length][0]; }
  // a row of round colour swatches: left and right move, OK steps on (like How clear)
  function swatchRow(key, label, sub, list, cur, set) {
    var p = pickOf(list, cur);
    return { kind: "swatch", key: key, label: label, sub: sub, value: t(p[1]), swatches: list.map(function (x) { return { colour: x[2], on: x[0] === p[0] }; }),
      adjust: function (dx) { set(stepList(list, cur, dx)); }, act: function () { set(stepList(list, cur, 1)); } };
  }
  function faceRow() {
    var st = styleOn(), cur = st ? (FACES.indexOf(ST.style_clock) >= 0 ? ST.style_clock : "style") : CLOCK_FACE;
    var list = (st ? ["style"] : []).concat(FACES);
    return { kind: "cycle", key: "clock-face", label: t("clock_face"), sub: t("clock_face_sub"), value: t("face_" + cur), act: function () {
      var nx = list[(list.indexOf(cur) + 1) % list.length];
      if (st) ST.style_clock = nx;
      else { CLOCK_FACE = nx; ST.clock_face = nx; ST.clock_style = nx === "liquid" ? "liquid" : "frosted"; }
      saveSettings(); relook();
    } };
  }
  function sizeRow() {
    var S = window.HearthStyles, id = S.active(), hid = S.bigHides ? S.bigHides(id, styleClockCfg().face) : [], big = ST.clock_big === true;
    var nm = (S.list().filter(function (p) { return p.id === id; })[0] || {}).name || id;
    var names = hid.map(function (x) { var k = "tile_" + x.replace(/-/g, "_"), w = t(k); return w === k ? x : w; });
    return { kind: "cycle", key: "clock-size", label: t("clock_size"), sub: names.length ? t("size_hides", { name: nm, list: names.join(", ") }) : t("size_hides_none", { name: nm }),
      value: big ? t("size_big") : t("size_style"), act: function () { ST.clock_big = !big; saveSettings(); relook(); } };
  }

  // ---- widgets on the film looks (Home settings, Look): what the film home draws over its picture ----
  var LW_TYPES = ["clock", "weather", "calendar", "message", "sports", "nowplaying"];
  var LW_POS = ["auto", "tr", "tl", "br", "bl"];
  function lwOf(id) { var a = ST.look_widgets && ST.look_widgets[id]; return Array.isArray(a) ? a.filter(function (x) { return LW_TYPES.indexOf(x) >= 0; }) : []; }
  function lwPos(id) { var p = ST.look_widgets_pos && ST.look_widgets_pos[id]; return LW_POS.indexOf(p) >= 0 ? p : "auto"; }
  function lwRows(id, pre) {
    var rows = [];
    LW_TYPES.forEach(function (ty) {
      rows.push({ kind: "check", key: pre + ty, label: t("lw_" + ty), checked: lwOf(id).indexOf(ty) >= 0, act: function () {
        var all = ST.look_widgets && typeof ST.look_widgets === "object" ? ST.look_widgets : {}, on = lwOf(id), i = on.indexOf(ty);
        if (i >= 0) on.splice(i, 1); else on.push(ty);
        all[id] = LW_TYPES.filter(function (x) { return on.indexOf(x) >= 0; });
        ST.look_widgets = all; saveSettings();
      } });
    });
    var pos = lwPos(id);
    rows.push({ kind: "cycle", key: pre + "where", label: t("lw_where"), sub: t("lw_where_sub"), value: t("lw_pos_" + pos), act: function () {
      var all = ST.look_widgets_pos && typeof ST.look_widgets_pos === "object" ? ST.look_widgets_pos : {};
      all[id] = LW_POS[(LW_POS.indexOf(pos) + 1) % LW_POS.length];
      ST.look_widgets_pos = all; saveSettings();
    } });
    return rows;
  }
  function lwName(x) { return lookWord("look_" + x.id, x.name); }
  function openLookWidgets(x) {
    SET.sub = { back: "lwn:" + x.id, crumb: t("sec_edit"), title: function () { return t("lw_head_on", { name: lwName(x) }); },
      rows: function () { return lwRows(x.id, "lw:"); } };
    SET.keyFocus = "lw:clock";
  }
  function lwSection(rows) {
    var films = filmLooks();
    if (!films.length) return;
    var cur = lookSetting(), now = films.filter(function (x) { return x.id === cur; })[0];
    if (now) {
      rows.push(head(t("lw_head_on", { name: lwName(now) })));
      lwRows(now.id, "lwc:").forEach(function (r) { rows.push(r); });
    }
    rows.push(head(t("lw_head")));
    films.forEach(function (x) {
      var n = lwOf(x.id).length;
      rows.push({ kind: "nav", key: "lwn:" + x.id, label: lwName(x), value: n ? t("lw_n_on", { n: n }) : t("lw_none"), act: function () { openLookWidgets(x); } });
    });
    rows.push(info("lw-note", t("lw_note")));
  }

  // ---- World clocks (clocks.js): the home's own clock plus up to 3 more, side by side ----
  function worldClocksDraw() {
    if (!window.HearthClocks) return;
    try {
      HearthClocks.render({ st: ST, clock24: CLOCK24, t: t, locale: window.I18N ? window.I18N.locale() : undefined,
        place: ST.clocks_here ? String(ST.clocks_here) : data.weather && data.weather.place ? String(data.weather.place) : "", show: zone !== "settings" });
      var el = document.getElementById("wclocks");
      if (el) el.style.setProperty("--wcs", (WC_SIZES[ST.clocks_size] || WC_SIZES.m) + "rem");
    } catch (e) {}
  }
  // The rows under the Clock settings: on/off, each extra clock (OK opens rename, city, move, remove) and Add a clock.
  var WC_SIZES = { s: 0.9, m: 1.2, l: 1.6, xl: 2.1 }, WC_ORDER = ["s", "m", "l", "xl"];
  function worldClockRows() {
    var HC = window.HearthClocks, rows = [];
    if (!HC) return rows;
    var list = HC.clamp(ST.clocks), on = ST.clocks_on === true;
    var save = function () { ST.clocks = list; saveSettings(); worldClocksDraw(); };
    var zoneRows = function (key, cur, pick) {
      HC.ZONES.forEach(function (z) {
        rows.push({ kind: "choice", opt: true, key: key + ":" + z[0], label: z[1], sub: z[0], checked: z[0] === cur, act: function () { pick(z); } });
      });
    };
    rows.push({ kind: "toggle", key: "wc-on", label: t("wc_on"), sub: t("wc_on_sub"), value: on ? t("on") : t("off"), act: function () {
      ST.clocks_on = !on; saveSettings(); worldClocksDraw();
    } });
    if (!on) return rows;
    var sz = WC_SIZES[ST.clocks_size] ? ST.clocks_size : "m";
    rows.push({ kind: "cycle", key: "wc-size", label: t("wc_size"), sub: t("wc_size_sub"), value: t("wc_size_" + sz), act: function () {
      ST.clocks_size = WC_ORDER[(WC_ORDER.indexOf(sz) + 1) % WC_ORDER.length]; saveSettings(); worldClocksDraw();
    } });
    var herePlace = data.weather && data.weather.place ? String(data.weather.place) : t("wc_here");
    rows.push({ kind: "input", key: "wc-here", label: t("wc_here_name"), sub: t("wc_here_name_sub"), value: ST.clocks_here || herePlace, act: function () {
      startTyping({ label: t("wc_here_name"), value: ST.clocks_here || "", submit: function (v) {
        v = String(v).trim().slice(0, 24); ST.clocks_here = v; saveSettings(); worldClocksDraw(); } });
    } });
    list.forEach(function (c, i) {
      var open = SET.wcOpen === i;
      rows.push({ kind: "drop", key: "wc:" + i, label: c.label, value: c.tz.split("/").pop().replace(/_/g, " ") + (open ? "  \u25b4" : "  \u25be"), act: function () {
        SET.wcOpen = open ? -1 : i; SET.wcPick = ""; SET.keyFocus = "wc:" + i;
      } });
      if (!open) return;
      rows.push({ kind: "action", key: "wc-ren:" + i, label: t("wc_rename"), act: function () {
        startTyping({ label: t("wc_rename_type"), value: c.label, submit: function (v) { v = String(v).trim(); if (v) { list[i].label = v.slice(0, 24); save(); } } });
      } });
      rows.push({ kind: "drop", key: "wc-zone:" + i, label: t("wc_zone"), value: SET.wcPick === "zone" ? "\u25b4" : "\u25be", act: function () {
        SET.wcPick = SET.wcPick === "zone" ? "" : "zone"; SET.keyFocus = "wc-zone:" + i;
      } });
      if (SET.wcPick === "zone") zoneRows("wc-z", c.tz, function (z) {
        list[i] = { tz: z[0], label: z[1] }; save(); SET.wcPick = ""; SET.keyFocus = "wc-zone:" + i;
      });
      if (i > 0) rows.push({ kind: "action", key: "wc-left:" + i, label: t("wc_left"), act: function () {
        var x = list[i]; list[i] = list[i - 1]; list[i - 1] = x; save(); SET.wcOpen = i - 1; SET.keyFocus = "wc:" + (i - 1);
      } });
      rows.push({ kind: "action", key: "wc-del:" + i, label: t("wc_remove"), danger: true, act: function () {
        list.splice(i, 1); save(); SET.wcOpen = -1; SET.keyFocus = "wc-add";
      } });
    });
    if (list.length < HC.MAX) {
      rows.push({ kind: "drop", key: "wc-add", label: t("wc_add"), value: SET.wcPick === "add" ? "\u25b4" : "\u25be", act: function () {
        SET.wcPick = SET.wcPick === "add" ? "" : "add"; SET.wcOpen = -1; SET.keyFocus = "wc-add";
      } });
      if (SET.wcPick === "add") zoneRows("wc-a", "", function (z) {
        list.push({ tz: z[0], label: z[1] }); save(); SET.wcPick = ""; SET.keyFocus = "wc-add";
      });
    } else rows.push(info("wc-full", t("wc_full")));
    return rows;
  }

  // Look: the look and Style pickers (dropdowns), Background (a page of its own), glass, motion and sound
  function lookRows() {
    var looks = lookList(), rows = [];
    var look = looks.some(function (x) { return x.id === lookSetting(); }) ? lookSetting() : "night";
    rows.push(head(t("look_head")));
    // the look, the style and the Theme Store themes are dropdowns: one row each, OK opens the list
    dropdownRows(rows, "dd-look", t("look_head"), "", looks.map(function (x) {
      var id = x.id;
      return { id: id, label: lookWord("look_" + id, x.name), sub: lookWord("look_" + id + "_sub", x.sub),
        act: function () { ST.look = id; keep("tvhome.look", id); saveSettings(); openLook(id); } };
    }), look);
    // Styles: widget designs over the Night look (Classic and the film looks ignore them)
    var styles = NIGHT && window.HearthStyles ? window.HearthStyles.list() : [];
    if (styles.length) {
      var cur = window.HearthStyles.active();
      var item = function (p) { return { id: p.id, label: p.name, sub: p.sub, act: function () { setStyle(p.id); } }; };
      var built = [{ id: "off", name: t("style_off"), sub: t("style_off_sub") }].concat(styles.filter(function (p) { return !p.pack; }));
      dropdownRows(rows, "dd-style", t("style_head"), "", built.map(item), cur);
      // styles downloaded from the Theme Store, by category
      var packs = styles.filter(function (p) { return p.pack; }).sort(function (x, y) {
        return (x.category || "").localeCompare(y.category || "") || x.name.localeCompare(y.name);
      });
      if (packs.length) dropdownRows(rows, "dd-style-store", t("style_installed_head"), "", packs.map(function (p) {
        var it = item(p); if (p.category) it.sub = p.category + (p.sub ? " \u00B7 " + p.sub : ""); return it;
      }), cur);
      rows.push(info("style-edit-note", t("edit_note")));
    }
    // Background is part of Look: its own page
    rows.push({ kind: "nav", key: "bg-nav", label: t("sec_background"), sub: t("bg_nav_sub"), act: openBackground });
    // glass panels: off, on, on with no blur (for slower TVs)
    rows.push(head(t("glass_head")));
    rows.push({ kind: "cycle", key: "glass", label: t("glass"), value: GLASS === "lite" ? t("glass_lite") : GLASS === "on" ? t("on") : t("off"), act: function () {
      GLASS = GLASS === "off" ? "on" : GLASS === "on" ? "lite" : "off"; ST.glass = GLASS; saveSettings(); movingTiles();
    } });
    // how clear, 1 to 5 (#29): left and right on the row, or OK to step; seen straight away
    var setAmt = function (n) {
      n = Math.max(1, Math.min(5, n));
      if (n === GLASS_AMT) return;
      GLASS_AMT = n; ST.glass_amount = n; glassClasses(); glassShown = ""; saveSettings();
    };
    rows.push({ kind: "slider", key: "glass-amount", label: t("glass_amount"), value: t("glass_amt_" + GLASS_AMT), level: GLASS_AMT,
      adjust: function (dx) { setAmt(GLASS_AMT + dx); }, act: function () { setAmt(GLASS_AMT === 5 ? 1 : GLASS_AMT + 1); } });
    rows.push({ kind: "toggle", key: "glass-icons", label: t("glass_icons"), value: GLASS_ICONS ? t("on") : t("off"), act: function () {
      GLASS_ICONS = !GLASS_ICONS; ST.glass_icons = GLASS_ICONS; saveSettings();
      document.documentElement.classList.toggle("glass-icons", GLASS_ICONS);   // seen straight away
      clearIcons();
    } });
    // with glass app icons: the focused app shows its own colours, or stays glass (#32)
    if (GLASS_ICONS) rows.push({ kind: "cycle", key: "glass-focus", label: t("glass_focus"),
      value: GLASS_FOCUS === "glass" ? t("glass_focus_glass") : t("glass_focus_colour"), act: function () {
        GLASS_FOCUS = GLASS_FOCUS === "glass" ? "colour" : "glass"; ST.glass_focus = GLASS_FOCUS; saveSettings();
        document.documentElement.classList.toggle("gi-stay", GLASS_FOCUS === "glass");   // seen straight away
      } });
    // motion and sound
    rows.push(head(t("motion_head")));
    // the focused tile's slow sway: off by itself with glass "lite", and here for a TV that flickers (#52)
    rows.push({ kind: "toggle", key: "moving-tiles", label: t("moving_tiles"), value: MOVING ? t("on") : t("off"), act: function () {
      if (LIGHTER) return;   // held still while Lighter home is on
      MOVING = !MOVING; ST.moving_tiles = MOVING; saveSettings(); movingTiles();
    } });
    // a slow box (#58): no blur, no soft shadows, a still photo and smaller pictures, all in one switch
    rows.push({ kind: "toggle", key: "lighter", label: t("lighter"), value: LIGHTER ? t("on") : t("off"), act: function () {
      LIGHTER = !LIGHTER; ST.lighter = LIGHTER; saveSettings();
      document.documentElement.classList.toggle("lighter", LIGHTER); movingTiles(); renderShelf(); paintFocus();
    } });
    // the sound on every arrow and OK (#32): the TV's own, a softer one, or none
    rows.push({ kind: "cycle", key: "nav-sound", label: t("nav_sound"), value: t("nav_sound_" + SOUND_STYLE), act: function () {
      SOUND_STYLE = SOUND_STYLE === "system" ? "soft" : SOUND_STYLE === "soft" ? "off" : "system";
      ST.nav_sound = SOUND_STYLE; saveSettings(); blip(0, 0);
    } });
    // Now playing (#31): the card with the song and its buttons; it needs the computer or the on-TV app
    rows.push({ kind: "toggle", key: "now-playing", label: t("np_head"), value: NP_ON ? t("on") : t("off"), act: function () {
      NP_ON = !NP_ON; ST.now_playing = NP_ON; saveSettings(); refreshMusic();
    } });
    rows.push(info("np-note", t(OFFLINE ? "np_note_offline" : "np_note")));
    rows.push(info("glass-note", t("glass_note", { keep: t("keep_watching") }) + " " + t("glass_icons_note") + " " + t("glass_amount_note") + " " + t("moving_tiles_note") + " " + t("lighter_note")));
    return rows;
  }
  function openBackground() {
    SET.sub = { back: "bg-nav", crumb: t("sec_look"), title: function () { return t("sec_background"); }, rows: backgroundRows };
    SET.keyFocus = null; SET.ri = 0; SET.gi = 0;
  }

  // Edit theme: what the chosen style or film look draws (its tiles, the clock's size, film widgets)
  function editRows() {
    var rows = [], S = window.HearthStyles;
    if (NIGHT && S && styleOn()) {
      var cur = S.active(), off = styleHidden(cur), nm = (S.list().filter(function (p) { return p.id === cur; })[0] || {}).name || cur;
      rows.push(head(t("style_tiles_head", { name: nm })));
      if (S.tiles) S.tiles(cur).forEach(function (type) {
        var lk = "tile_" + type.replace(/-/g, "_"), label = t(lk);
        rows.push({ kind: "check", key: "tile:" + type, label: label === lk ? type : label, checked: off.indexOf(type) < 0,
          act: function () { toggleTile(cur, type); } });
      });
      rows.push(sizeRow());
    }
    lwSection(rows);   // film looks: which widgets, and where
    if (!rows.length) rows.push(info("edit-none", t("edit_none")));
    return rows;
  }
  // System, Clock: the face, the 12 or 24 hour clock. More clock rows (world clocks) go in here.
  function clockRows() {
    var rows = [faceRow()];
    rows.push({ kind: "cycle", key: "clock", label: t("clock"), value: CLOCK24 ? t("clock_24") : t("clock_12"), act: function () {
      CLOCK24 = !CLOCK24; ST.clock = CLOCK24 ? "24h" : "12h"; saveSettings(); glassShown = ""; clock();
      if (window.HearthStyles && styleOn()) window.HearthStyles.update("all");
      worldClocksDraw();
    } });
    return rows.concat(worldClockRows());
  }
  // System, Font and colour: the font, the accent colour and the colour of the home's text
  function fontColourRows() {
    var rows = [];
    rows.push({ kind: "cycle", key: "font", label: t("font"), sub: t("font_sub"), value: t(pickOf(FONTS, FONT)[1]), act: function () {
      FONT = stepList(FONTS, FONT, 1); ST.font = FONT; saveSettings(); relook();
    } });
    rows.push(swatchRow("accent", t("accent"), t("accent_sub"), ACCENTS, ACCENT, function (id) {
      if (id === ACCENT) return;
      ACCENT = id; ST.accent = id; saveSettings(); relook();
    }));
    var fcl = FONTCOLS.map(function (x) { return [x[0], x[1], fcHex(x[0])]; });
    rows.push(swatchRow("font-colour", t("font_colour"), t("font_colour_sub"), fcl, FONTC, function (id) {
      if (id === FONTC) return;
      FONTC = id; ST.font_colour = id; saveSettings(); relook();
    }));
    return rows;
  }

  // Background: the scenes, the household's own photos, a moving background, a solid colour, the TV's screensaver
  function backgroundRows() {
    var st = sceneState(), rows = [], tiles = [];
    rows.push(head(t("scenes_head")));
    st.order.forEach(function (id) {
      var sc = sceneById(id);
      if (!sc) return;
      var label = sc.pack ? sc.name : sc.own ? t("scene_photo", { n: sc.n }) : sc.mine ? sc.name || t("scene_mine", { n: sc.n }) : t("scene_" + id), on = st.off.indexOf(id) < 0;
      tiles.push({ id: id, name: label, label: on ? "\u2713 " + t("on") : t("off"), state: on ? "on" : "",
        src: sc.own ? sc.src : "backgrounds/" + sc.photo + ".jpg", act: function () { toggleScene(id); } });
    });
    if (tiles.length) rows.push({ kind: "grid", key: "scene-grid", tiles: tiles, act: function (j) { if (tiles[j]) tiles[j].act(); } });
    rows.push({ kind: "toggle", key: "sun-sync", label: t("sun_sync"), sub: t("sun_sync_sub"), value: SUN_SYNC ? t("on") : t("off"), act: function () {
      SUN_SYNC = !SUN_SYNC; ST.sun_sync = SUN_SYNC; saveSettings(); if (SUN_SYNC) applySunSync();
    } });
    var secs = Math.round(SCENE_MS / 1000);
    rows.push({ kind: "cycle", key: "scene-secs", label: t("scene_secs"), value: t("n_secs", { n: secs }), act: function () {
      var i = SECS_STEPS.indexOf(secs), n = i < 0 ? 20 : SECS_STEPS[(i + 1) % SECS_STEPS.length];
      ST.scene_seconds = n; SCENE_MS = n * 1000; saveSettings();
    } });
    rows.push(head(t("photos_head")));
    if (canPick()) rows.push({ kind: "action", key: "photo-pick", label: t("photos_pick"), sub: t("photos_pick_sub"), act: pickPhotos });
    else rows.push(info("photo-nopick", t("photos_no_pick"), "", t("photos_no_pick_sub")));
    rows.push({ kind: "input", key: "photo-url", label: t("photos_url"), act: function () {
      startTyping({ label: t("photos_url_type"), value: "", url: true, submit: addPhotoUrl });
    } });
    (Array.isArray(ST.photos) ? ST.photos : []).forEach(function (p, i) {
      rows.push({ kind: "action", key: "photo-rm:" + p.id, label: t("photo_remove", { n: i + 1 }), thumb: photoSrc(p), danger: true,
        act: function () { removePhoto(p.id); } });
    });
    googlePhotosRows(rows);
    rows.push(info("photos-note", t("photos_note")));
    // the video background: its switch only once there is a link
    rows.push(head(t("video_head")));
    if (VIDEO_URL) {
      var vidOn = typeof ST.video === "boolean" ? ST.video : true;
      rows.push({ kind: "toggle", key: "video", label: t("video"), value: vidOn ? t("on") : t("off"), act: function () {
        ST.video = !vidOn; saveSettings();
      } });
    }
    rows.push({ kind: "input", key: "video-url", label: t("video_url"), sub: VIDEO_URL || t("video_none"), act: function () {
      startTyping({ label: t("video_url_type"), value: VIDEO_URL, url: true, submit: setVideoUrl });
    } });
    if (VIDEO_URL) rows.push({ kind: "action", key: "video-rm", label: t("video_remove"), danger: true, act: function () {
      ST.video_url = ""; VIDEO_URL = ""; ST.video = false; saveSettings();
    } });
    rows.push(info("video-note", t("video_note")));
    // a flat colour
    rows.push(head(t("bg_colour_head")));
    rows.push(swatchRow("bg-colour", t("bg_colour"), t("bg_colour_sub"), BG_COLS, BG_COL, function (id) {
      if (id === BG_COL) return;
      BG_COL = id; ST.bg_colour = id; saveSettings(); relook();
    }));
    // the TV's own screensaver (Google TV's Ambient mode) and the albums it shows
    rows.push(head(t("ambient_head")));
    rows.push({ kind: "action", key: "ambient", label: t("ambient_settings"), sub: t("ambient_settings_sub"),
      act: function () { openAmbientSettings(); } });
    return rows;
  }
  // Home screen: people, the quick buttons and the apps
  function homeRows() {
    var keepRow = { kind: "toggle", key: "keep-on", label: t("keep_on"), sub: t("keep_on_sub"),
      value: keepOn() ? t("on") : t("off"), act: function () {
        ST.keep_off = keepOn(); saveSettings(); renderShelf(); if (typeof renderNp === "function") renderNp();
      } };
    // Classic only: the calendar is off there until someone switches it on
    var calRow = { kind: "toggle", key: "classic-cal", label: t("classic_cal"), sub: t("classic_cal_sub"),
      value: ST.classic_cal === true ? t("on") : t("off"), act: function () {
        ST.classic_cal = ST.classic_cal !== true; saveSettings(); renderCalendar();
      } };
    return [head(t("sec_people"))].concat(peopleRows(), [head(t("keep_watching")), keepRow], NIGHT ? [] : [calRow], [head(t("sec_quick"))], quickRows(), appsRows());
  }
  function msgCalRows() {
    return [head(t("sec_messages"))].concat(messagesRows(), [head(t("sec_calendar"))], calendarRows());
  }
  // System: language, clock, weather and location, font and colour, updates (where the launcher has them), about
  function systemRows() {
    // Android's own settings, here too: a film look's gear opens Home settings straight away, with
    // no Home settings / TV settings menu first
    var rows = [{ kind: "action", key: "tv-settings", label: t("gear_tv"), sub: t("gear_tv_sub"), act: function () {
      var done = false;
      try { done = !!(TV && ((TV.launch && TV.launch(SETTINGS_PKG)) || (TV.openSettings && TV.openSettings()))); } catch (e) {}
      if (!done && !OFFLINE) { api("POST", "/api/launch", { app: "settings" }).then(function () { done = true; }, function () {}); return; }
      if (!done) SET.msg = t("tv_settings_none");
    } }];
    rows = rows.concat([head(t("sec_language"))], languageRows());
    rows = rows.concat([head(t("clock_head"))], clockRows());
    rows = rows.concat([head(t("sec_weather"))], weatherRows(), [head(t("sec_location"))], locationRows());
    rows = rows.concat([head(t("fc_head"))], fontColourRows());
    if (updRead() && UPD.supported) rows = rows.concat([head(t("sec_updates"))], updateRows());
    return rows.concat([head(t("sec_about"))], aboutRows());
  }
  function setScenes(st) { ST.scene_order = st.order; ST.scenes_off = st.off; saveSettings(); }
  function toggleScene(id) {
    var st = sceneState(), i = st.off.indexOf(id);
    if (i >= 0) st.off.splice(i, 1);
    else if (st.order.length - st.off.length <= 1) { SET.msg = t("one_scene"); return; }
    else st.off.push(id);
    setScenes(st);
  }
  function moveScene(id, d) {
    var st = sceneState(), i = st.order.indexOf(id), j = i + d;
    if (i < 0 || j < 0 || j >= st.order.length) return;
    st.order[i] = st.order[j]; st.order[j] = id;
    setScenes(st);
  }
  // The launcher's file picker (Android's "open a document" screen), where the TV has one.
  function canPick() { try { return !!(TV && TV.canPickPhotos && TV.canPickPhotos()); } catch (e) { return false; } }
  function pickPhotos() {
    var ok = false;
    try { ok = !!TV.pickPhotos(); } catch (e) {}
    if (!ok) SET.msg = t("photos_no_pick");
  }
  function uid() { return Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); }
  function photosAdded(names) {
    var list = [];
    try { list = typeof names === "string" ? JSON.parse(names) : names || []; } catch (e) { list = []; }
    var photos = Array.isArray(ST.photos) ? ST.photos.slice() : [], n = 0;
    list.forEach(function (f) { if (typeof f === "string" && photos.length < 20) { photos.push({ id: uid(), file: f }); n++; } });
    if (!n) return;
    ST.photos = photos;
    saveSettings();
    SET.msg = n === 1 ? t("photos_added") : t("photos_added_n", { n: n });
    if (zone === "settings") renderSettings();
  }
  // The video background's link: checked by loading it once (muted), like a photo's address.
  function setVideoUrl(u) {
    u = (u || "").trim();
    if (!u) return;
    // a computer at home (typed as its number, or a name ending in .local) is usually plain http
    if (!/^https?:\/\//i.test(u)) u = (/^(\d+\.){3}\d+|^[^\/]+\.local\b/i.test(u) ? "http://" : "https://") + u;
    SET.msg = t("video_checking");
    var v = document.createElement("video"), done = false;
    var finish = function (good) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      v.removeAttribute("src");
      if (good) {
        ST.video_url = u; ST.video = true; VIDEO_URL = u;
        saveSettings();
        SET.msg = t("video_added");
      // Apple's own server (the tvOS aerials) uses a certificate from Apple's private CA, which
      // Android and Chrome do not trust, so its links never load here whatever the format (#27).
      } else SET.msg = t(/^https:\/\/sylvan\.apple\.com\//i.test(u) ? "video_apple" : "video_bad");
      if (zone === "settings") renderSettings();
    };
    var timer = setTimeout(function () { finish(false); }, 20000);
    v.muted = true;
    v.preload = "metadata";
    v.onloadedmetadata = function () { finish(v.videoWidth > 0); };
    v.onerror = function () { finish(false); };
    v.src = u;
  }
  // Your photos: a Google Photos shared-album link. Why not a sign-in: docs/GOOGLE-PHOTOS.md.
  var GPT = null;
  function googlePhotosRows(rows) {
    if (!TV || !TV.syncGoogleAlbum) return rows;
    var s = gpStatus(true);
    if (s.state === "working" && !GPT) {
      GPT = setInterval(function () {
        var was = GP && GP.state, n = gpStatus(true);
        if (n.state !== "working") { clearInterval(GPT); GPT = null; }
        if (zone === "settings" && was !== n.state) renderSettings();
      }, 1000);
    }
    rows.push({ kind: "input", key: "gphotos-url", label: t("gp_link"), sub: s.url || t("gp_link_sub"), act: function () {
      startTyping({ label: t("gp_link_type"), value: s.url || "", url: true, submit: function (v) {
        var ok = false;
        try { ok = !!TV.syncGoogleAlbum(String(v || "")); } catch (e) {}
        SET.msg = ok ? t("gp_working") : t("gp_bad_link");
        gpStatus(true);
        if (zone === "settings") renderSettings();
      } });
    } });
    if (s.state === "working") rows.push(info("gphotos-st", t("gp_working")));
    else if (s.state === "error") rows.push(info("gphotos-st", t(["bad_link", "no_net", "no_photos"].indexOf(s.error) >= 0 ? "gp_err_" + s.error : "gp_err_failed")));
    else if (s.state === "ready") rows.push(info("gphotos-st", t("gp_ready", { n: s.count })));
    if (s.url) rows.push({ kind: "action", key: "gphotos-rm", label: t("gp_remove"), danger: true, act: function () {
      try { TV.removeGoogleAlbum(); } catch (e) {}
      gpStatus(true);
    } });
    rows.push(info("gphotos-note", t("gp_note")));
    return rows;
  }
  function addPhotoUrl(u) {
    u = (u || "").trim();
    if (!u) return;
    if (!/^https?:\/\//i.test(u)) u = "https://" + u;
    if ((ST.photos || []).length >= 20) { SET.msg = t("photos_full"); return; }
    SET.msg = t("photos_checking");
    var im = new Image(), done = false;
    var finish = function (good) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (good) {
        ST.photos = (Array.isArray(ST.photos) ? ST.photos : []).concat([{ id: uid(), url: u }]);
        saveSettings();
        SET.msg = t("photos_added");
      } else SET.msg = t("photos_bad");
      if (zone === "settings") renderSettings();
    };
    var timer = setTimeout(function () { finish(false); }, 20000);
    im.onload = function () { finish(im.naturalWidth > 0); };
    im.onerror = function () { finish(false); };
    im.src = u;
  }
  function removePhoto(id) {
    var p = (ST.photos || []).filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    if (p.file) try { if (TV && TV.removePhoto) TV.removePhoto(p.file); } catch (e) {}
    ST.photos = ST.photos.filter(function (x) { return x.id !== id; });
    saveSettings();
  }

  // ---- apps: the same order as holding OK on the dock, plus hiding ----
  function appsRows() {
    var arr = arrangeItems(), rows = [];
    var hidden = data.apps.filter(function (a) { return HIDDEN_TV.indexOf(a.package) >= 0; });
    if (!arr.items.length && !hidden.length) return [info("apps-none", t("apps_none"))];
    var row = function (it, where) {
      return { kind: "item", key: "app:" + it.package, label: it.name, value: t(where), icon: it.package,
        act: function () { cycleApp(it.package); },
        move: where === "app_hidden" ? null : function (d) { moveAppRow(it.package, d); } };
    };
    rows.push(head(t("apps_home", { n: arr.line, max: DOCK_APPS })));
    arr.items.slice(0, arr.line).forEach(function (it) { rows.push(row(it, "app_on_home")); });
    rows.push(head(t("apps_more")));
    arr.items.slice(arr.line).forEach(function (it) { rows.push(row(it, "app_in_more")); });
    if (hidden.length) {
      rows.push(head(t("apps_hidden")));
      hidden.forEach(function (a) { rows.push(row(a, "app_hidden")); });
    }
    rows.push(info("apps-note", t("apps_note")));
    if (!NIGHT) rows.push(info("apps-classic", t("apps_classic")));
    return rows;
  }
  function setHidden(list) { HIDDEN_TV = list; ST.hidden_apps = list.slice(); saveSettings(); }
  // OK on an app: home, then More apps, then hidden, then back on home (a screen skips hidden).
  function cycleApp(pkg) {
    var h = HIDDEN_TV.indexOf(pkg);
    if (h >= 0) {
      setHidden(HIDDEN_TV.filter(function (p) { return p !== pkg; }));
      materialise();
      appToHome(pkg);
    } else {
      var o = materialise() && data.order, i = o.packages.indexOf(pkg);
      if (i < 0) return;
      if (i < o.line) { o.packages.splice(i, 1); o.line -= 1; o.packages.splice(o.line, 0, pkg); persistOrder(); }
      else if (pkg.indexOf("screen:") === 0) appToHome(pkg);
      else { o.packages.splice(i, 1); setHidden(HIDDEN_TV.concat([pkg])); persistOrder(); }
    }
    SET.dirty = true;
    renderGrid();
  }
  // To the end of the dock; a full dock sends its last app behind More apps (as holding OK does).
  function appToHome(pkg) {
    var o = data.order, i = o.packages.indexOf(pkg);
    if (i >= 0) o.packages.splice(i, 1);
    if (o.line < DOCK_APPS) { o.packages.splice(o.line, 0, pkg); o.line += 1; }
    else {
      o.packages.splice(o.line - 1, 0, pkg);
      SET.msg = t("moved_more", { name: nameOf(o.packages[o.line]) });
    }
    persistOrder();
  }
  // Up and down while an app is picked up; across the line moves it between home and More apps.
  function moveAppRow(pkg, d) {
    var o = data.order, i = o.packages.indexOf(pkg), j = i + d;
    if (i < 0) return;
    var swap = function (a, b) { var x = o.packages[a]; o.packages[a] = o.packages[b]; o.packages[b] = x; };
    if (d > 0 && i === o.line - 1) o.line -= 1;
    else if (d < 0 && i === o.line) { if (o.line < DOCK_APPS) o.line += 1; else swap(i, i - 1); }
    else if (j >= 0 && j < o.packages.length) swap(i, j);
    renderGrid();
  }

  // ---- people: the same list the phone's People sheet edits ----
  function peopleRows() {
    var list = NOBODY ? [] : PEOPLE, rows = [];
    if (!list.length) rows.push(info("people-none", t("people_none")));
    list.forEach(function (p) {
      rows.push({ kind: "nav", key: "person:" + p.id, label: p.name, avatar: p, sub: p.id === who && list.length > 1 ? t("person_on") : "",
        act: function () { openPerson(p.id); }, move: function (d) { movePerson(p.id, d); } });
    });
    if (list.length < 12) {
      rows.push({ kind: "input", key: "people-add", label: t("people_add"), act: function () {
        startTyping({ label: t("people_type"), value: "", submit: addPerson });
      } });
    } else rows.push(info("people-full", t("people_full")));
    rows.push(info("people-note", t("people_note")));
    return rows;
  }
  function personById(id) { return NOBODY ? null : PEOPLE.filter(function (p) { return p.id === id; })[0] || null; }
  function openPerson(id) {
    SET.sub = { back: "person:" + id, crumb: t("sec_people"),
      title: function () { var p = personById(id); return p ? p.name : ""; },
      rows: function () {
        var p = personById(id);
        if (!p) return [];
        return [
          { kind: "input", key: "p-name", label: t("person_name"), value: p.name, act: function () {
            startTyping({ label: t("person_rename_type"), value: p.name, submit: function (v) { renamePerson(id, v); } });
          } },
          { kind: "action", key: "p-remove", label: t("person_remove", { name: p.name }), danger: true, act: function () { removePerson(id); } }
        ];
      } };
    SET.keyFocus = "p-name";
  }
  function cleanName(v) { return String(v || "").replace(/\s+/g, " ").trim().slice(0, 40); }
  function newPersonId(name, list) {
    var base = name.toLowerCase();
    try { base = base.normalize("NFD").replace(/[̀-ͯ]/g, ""); } catch (e) {}
    base = base.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24) || "person";
    if (["both", "all", "everyone", "shared", "together"].indexOf(base) >= 0) base += "-1";
    var id = base, n = 2;
    while (list.some(function (p) { return p.id.toLowerCase() === id; })) id = base + "-" + n++;
    return id;
  }
  // Kept on this TV (pending) and handed to the bridge, which keeps it in bridge/data/people.json.
  function savePeopleList() {
    var list = NOBODY ? [] : PEOPLE.map(function (p) {
      var o = { id: p.id, name: p.name };
      ["colour", "kid", "guest"].forEach(function (k) { if (p[k] != null) o[k] = p[k]; });
      return o;
    });
    keep("tvhome.people.list", { people: list, pending: true });
    keep("tvhome.people.order", { ids: list.map(function (p) { return p.id; }), pending: false });
    SET.dirty = true;
    renderShelf();
    if (OFFLINE || data.bridge === false) return;
    api("POST", "/api/people", { people: list })
      .then(function (r) { keep("tvhome.people.list", { people: r.people || list, pending: false }); }, function () {});
  }
  function addPerson(v) {
    var name = cleanName(v), list = NOBODY ? [] : PEOPLE.slice();
    if (!name) return;
    if (list.length >= 12) { SET.msg = t("people_full"); return; }
    var id = newPersonId(name, list);
    list.push({ id: id, name: name });
    setPeople(list);
    savePeopleList();
    SET.keyFocus = "person:" + id;
  }
  function renamePerson(id, v) {
    var name = cleanName(v), p = personById(id);
    if (!name || !p) return;
    p.name = name;
    savePeopleList();
  }
  function removePerson(id) {
    if (NOBODY) return;
    setPeople(PEOPLE.filter(function (p) { return p.id !== id; }));
    savePeopleList();
    SET.sub = null;
    SET.keyFocus = "people-add";
  }
  function movePerson(id, d) {
    if (NOBODY) return;
    var i = PEOPLE.map(function (p) { return p.id; }).indexOf(id), j = i + d;
    if (i < 0 || j < 0 || j >= PEOPLE.length) return;
    var x = PEOPLE[i]; PEOPLE[i] = PEOPLE[j]; PEOPLE[j] = x;
    renderPeople();
  }

  // ---- quick buttons ----
  function quickRows() {
    var on = QUICK.slice(), order = on.concat(QUICK_ALL.filter(function (q) { return on.indexOf(q) < 0; }));
    var rows = order.map(function (q) {
      var enabled = on.indexOf(q) >= 0;
      return { kind: "check", key: "quick:" + q, label: t("quick_" + q), checked: enabled, sub: quickNeeds(q),
        act: function () { toggleQuick(q); }, move: enabled ? function (d) { moveQuick(q, d); } : null };
    });
    rows.push(info("quick-note", t("quick_note")));
    return rows;
  }
  function quickNeeds(q) {
    if (q === "sleep" && OFFLINE) return t("quick_needs_bridge");
    if (q === "picture" && (OFFLINE || !picShown)) return t("quick_needs_picture");
    if (q === "input" && OFFLINE && !nativeInputs()) return t("quick_needs_inputs");
    if (q === "screensaver" && !nativeScreensaver()) return t("quick_needs_tv_app");
    if (q === "art" && !nativeArt()) return t("art_needs_app");
    if ((q === "bluetooth" || q === "network") && (!ON_TV || OFFLINE)) return t("quick_needs_tv_app");
    return "";
  }
  function setQuick(list) { QUICK = list; ST.quick = list.slice(); saveSettings(); renderQuick(); }
  function toggleQuick(q) {
    var had = QUICK.indexOf(q) >= 0;
    setQuick(had ? QUICK.filter(function (x) { return x !== q; }) : QUICK.concat([q]));
    if (!had && !OFFLINE) refreshQuick().then(function () { if (zone === "settings") renderSettings(); });
  }
  function moveQuick(q, d) {
    var l = QUICK.slice(), i = l.indexOf(q), j = i + d;
    if (i < 0 || j < 0 || j >= l.length) return;
    l[i] = l[j]; l[j] = q;
    setQuick(l);
  }

  // ---- about ----
  function aboutRows() {
    var ver = "";
    try { ver = TV && TV.version ? TV.version() : ""; } catch (e) {}
    var run = ALONE ? "run_alone" : OFFLINE ? "run_off" : data.bridge === false ? "run_quiet" : "run_bridge";
    return [
      info("ver", t("about_version"), ver || t("about_web")),
      info("code", t("about_code"), REPO_URL),
      info("run", t("about_running"), t(run)),
      info("kept", t("about_kept"), t(OFFLINE || data.bridge === false ? "kept_tv" : "kept_both")),
      { kind: "action", key: "reset", label: t("about_reset"), sub: t("about_reset_sub"), danger: true, confirmText: t("confirm_reset"),
        act: resetSettings }
    ];
  }
  // ---- updates: Hearth TV's own GitHub releases (the launcher's Updater.kt) ----
  // The launcher looks once a day while the home is on screen (switch below); "Check now" looks
  // straight away. A newer release puts a dot on the gear tile and says so on the home once.
  // Installing always goes through Android's own "update this app?" screen, and keeps every
  // setting. No launcher behind the page (a browser, a Samsung, the on-TV app, an older launcher):
  // no Updates section at all. mock.js stands in for previews (?update=1).
  var UPD = null;
  function upd() { return window.TVUP || window.MOCK_UPDATER || null; }
  function updRead() {
    var u = upd();
    UPD = null;
    try { if (u) UPD = JSON.parse(u.state()); } catch (e) {}
    return UPD;
  }
  function updReady() { return !!(UPD && UPD.available); }
  // the launcher's news: a check finished, a download moved on, the installer answered
  function updChanged(s) {
    var was = updReady();
    UPD = s && typeof s === "object" ? s : updRead();
    if (zone === "settings") renderSettings();
    else if (updReady() !== was) renderGrid();
    updTell();
  }
  // Once per release, a line on the home; the gear tile's dot stays until it is installed.
  function updTell() {
    if (!updReady() || kept("tvhome.update.told") === UPD.latest) return;
    keep("tvhome.update.told", UPD.latest);
    status(t("upd_told", { v: UPD.latest }));
  }
  // Asked once: tell the household about new versions, or leave it to "Check for updates now"? Until
  // they answer nothing is checked by itself, so frequent releases never nag anyone who did not ask.
  // The setup's answer (home.updates in config.json) counts as the answer; Back counts as No.
  var ai = 0;
  function updAsk() {
    if (!UPD || !UPD.supported || UPD.answered) return;
    if (HOME.updates === "notify" || HOME.updates === "manual") { upd().auto(HOME.updates === "notify"); return; }
    if (zone !== "grid" && zone !== "shelf" && zone !== "people" && zone !== "quick") return;
    zone = "updask"; ai = 0;
    clearFocus();
    renderAsk();
  }
  function renderAsk() {
    var pop = $("gear-pop");
    var items = [[ICONS.download, t("upd_ask_yes"), t("upd_ask_yes_sub")], [ICONS.sliders, t("upd_ask_no"), t("upd_ask_no_sub")]];
    pop.innerHTML = '<div class="ask-h"><b>' + esc(t("upd_ask")) + "</b><small>" + esc(t("upd_ask_sub")) + "</small></div>" +
      items.map(function (it, i) {
        return '<div class="grow' + (i === ai ? " focus" : "") + '" role="menuitem"><i>' + it[0] + "</i><span><b>" +
          esc(it[1]) + "</b><small>" + esc(it[2]) + "</small></span></div>";
      }).join("");
    pop.style.left = pop.style.top = "";
    pop.classList.add("on", "ask");
    document.documentElement.classList.add("gearing");
  }
  function answerAsk(yes) {
    $("gear-pop").classList.remove("on", "ask");
    document.documentElement.classList.remove("gearing");
    zone = "grid";
    upd().auto(yes);
    startFocus();
    paintFocus();
    status(t("upd_ask_done"));
  }
  function updWhen(u) {
    if (!u.checked) return t("upd_never");
    var loc = window.I18N ? window.I18N.locale() : "en-AU";
    var when = new Date(u.checked).toLocaleString(loc, { day: "numeric", month: "long", hour: "numeric", minute: "2-digit", hour12: !CLOCK24 });
    return t("upd_last", { when: when });
  }
  function updateRows() {
    var u = updRead() || {}, busy = u.busy || "";
    var rows = [info("upd-ver", t("about_version"), u.current || "")];
    if (u.available) {
      rows.push({ kind: "action", key: "upd-install", label: t("upd_install", { v: u.latest }),
        sub: busy === "downloading" ? t("upd_downloading", { p: u.progress || 0 }) : busy === "installing" ? t("upd_confirm") : u.title || "",
        act: function () { if (!busy) upd().install(); } });
    }
    rows.push({ kind: "action", key: "upd-check", label: t("upd_check"), sub: busy === "checking" ? t("upd_checking") : updWhen(u),
      act: function () { if (!busy) upd().check(); } });
    if (u.error) rows.push(info("upd-err", t("upd_err_" + u.error)));
    else if (u.refused) rows.push(info("upd-err", t("upd_err_other_key")));
    else if (u.checked && !u.available && !busy) rows.push(info("upd-latest", t("upd_latest")));
    rows.push({ kind: "toggle", key: "upd-auto", label: t("upd_auto"), value: u.auto ? t("on") : t("off"),
      act: function () { upd().auto(!u.auto); } });
    rows.push(info("upd-note", t("upd_note")));
    return rows;
  }

  // Back to config.json for everything but the people and the apps (which have their own lists).
  function resetSettings() {
    (Array.isArray(ST.photos) ? ST.photos : []).forEach(function (p) {
      if (p.file) try { if (TV && TV.removePhoto) TV.removePhoto(p.file); } catch (e) {}
    });
    ST = Array.isArray(ST.hidden_apps) ? { hidden_apps: ST.hidden_apps } : {};
    keep("tvhome.look", null);
    if (window.I18N) window.I18N.set(HOME.language || window.I18N.device());
    saveSettings();
    staticText();
    SET.msg = t("reset_done");
  }

  // ---- typing a place, a name or a photo address ----
  // One text box above the rows. OK on a typing row focuses it, so the TV's keyboard comes up; OK
  // (Enter) is done, Back cancels, up and down leave it. The phone remote's Type also lands here.
  function isTyping() { return !!SET.typing; }
  function startTyping(spec) {
    SET.typing = spec;
    var inp = $("set-input");
    $("set-type-label").textContent = spec.label;
    inp.value = spec.value || "";
    inp.type = spec.url ? "url" : "text";
    inp.setAttribute("enterkeyhint", spec.search ? "search" : "done");
    inp.setAttribute("autocapitalize", spec.url ? "off" : "words");
    $("set-type").classList.add("on");
    renderSettings();
    try { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {}
  }
  function stopTyping() {
    SET.typing = null;
    $("set-type").classList.remove("on");
    try { $("set-input").blur(); } catch (e) {}
    renderSettings();
  }
  function typingKey(e) {
    if (!SET.typing || zone !== "settings") return false;
    var inp = $("set-input");
    if (document.activeElement !== inp) { stopTyping(); return false; }   // the box lost the keys
    if (e.key === "Enter" || e.keyCode === 13) {
      // Nothing typed yet: this OK is the remote asking for the TV's keyboard (a WebView raises it
      // on OK in a text box), so it is left to do that rather than closing the box.
      if (inp.value.trim() === String(SET.typing.value || "").trim()) return true;
      e.preventDefault();
      var spec = SET.typing, v = inp.value;
      stopTyping();
      spec.submit(v);
      if (zone === "settings") renderSettings();
      return true;
    }
    if (e.key === "Escape" || e.key === "Esc") { e.preventDefault(); stopTyping(); return true; }
    var up = e.key === "ArrowUp" || e.keyCode === 38, down = e.key === "ArrowDown" || e.keyCode === 40;
    if (up || down) { e.preventDefault(); stopTyping(); setMove(0, up ? -1 : 1); return true; }
    return true;   // everything else is typing (Backspace deletes here, it does not go back)
  }

  // ---- keys on the settings screen ----
  function enterRows() {
    var rows = rowsNow(), i = firstRow(rows);
    if (i < 0) return;
    SET.col = "rows"; SET.ri = i; SET.keyFocus = rows[i].key; SET.gi = 0; SET.gcol = 0;
  }
  function leaveRows() {
    SET.dropOpen = null;
    if (SET.sub) { SET.keyFocus = SET.sub.back; SET.sub = null; return; }
    SET.col = "secs"; SET.keyFocus = null;
  }
  function setMove(dx, dy) {
    var rows = rowsNow();
    if (SET.lift) {
      if (dy) {
        var r = rows[indexOfKey(rows, SET.lift)];
        if (r && r.move) r.move(dy);
        SET.keyFocus = SET.lift;
      }
      renderSettings();
      return;
    }
    SET.confirm = null;
    if (SET.col === "secs") {
      if (dy) {
        var n = Math.max(0, Math.min(SECS.length - 1, SET.sec + dy));
        if (n !== SET.sec) { SET.sec = n; SET.sub = null; SET.msg = ""; SET.keyFocus = null; SET.ri = 0; SET.dropOpen = null; }
      } else if (dx > 0) enterRows();
    } else if (dy) {
      var cur = rows[SET.ri];
      if (cur && cur.kind === "grid" && gridMove(cur, 0, dy)) { SET.keyFocus = cur.key; }
      else {
        var from = SET.ri;
        if (cur && cur.kind === "grid") SET.gcol = SET.gi % GRID_N;
        SET.ri = stepRow(rows, SET.ri, dy);
        SET.keyFocus = rows[SET.ri] ? rows[SET.ri].key : null;
        if (SET.ri !== from && rows[SET.ri] && rows[SET.ri].kind === "grid") gridEnter(rows[SET.ri], dy);
      }
    } else if (dx && rows[SET.ri] && rows[SET.ri].kind === "grid" && gridMove(rows[SET.ri], dx, 0)) {
      SET.keyFocus = rows[SET.ri].key;
    } else if (dx && rows[SET.ri] && rows[SET.ri].adjust) {
      rows[SET.ri].adjust(dx);
      SET.keyFocus = rows[SET.ri].key;
    } else if (dx < 0) leaveRows();
    renderSettings();
  }
  function setActivate() {
    if (SET.lift) { dropRow(); return; }
    if (SET.col === "secs") { enterRows(); renderSettings(); return; }
    var rows = rowsNow(), r = rows[SET.ri];
    if (!focusable(r) || !r.act) return;
    if (r.danger && SET.confirm !== r.key) { SET.confirm = r.key; renderSettings(); return; }
    SET.confirm = null;
    SET.keyFocus = r.key;
    r.act(r.kind === "grid" ? Math.max(0, Math.min(SET.gi, r.tiles.length - 1)) : undefined);
    if (zone === "settings" && !SET.typing) renderSettings();
  }
  function setHold() {
    if (SET.lift) { dropRow(); return true; }
    if (SET.col !== "rows") return false;
    var r = rowsNow()[SET.ri];
    if (!r || !r.move) return false;
    SET.confirm = null;
    if (r.key.indexOf("app:") === 0) materialise();
    SET.lift = r.key;
    renderSettings();
    return true;
  }
  function dropRow() {
    var k = SET.lift || "";
    SET.lift = null;
    if (k.indexOf("app:") === 0) { persistOrder(); SET.dirty = true; }
    if (k.indexOf("person:") === 0) savePeopleList();
    if (zone === "settings") renderSettings();
  }
  function setBack() {
    if (SET.typing) { stopTyping(); return; }
    if (SET.lift) { dropRow(); return; }
    if (SET.wcPick) { SET.wcPick = ""; renderSettings(); return; }
    if (SET.dropOpen) { SET.keyFocus = SET.dropOpen; SET.dropOpen = null; renderSettings(); return; }   // Back closes an open dropdown
    SET.confirm = null;
    if (SET.col === "rows") { leaveRows(); renderSettings(); return; }
    closeSettings();
  }

  // ---- drawing it ----
  function rowHTML(r, i) {
    if (r.kind === "head") return '<div class="shead">' + esc(r.label) + "</div>";
    if (r.kind === "grid") {
      var gf = SET.col === "rows" && i === SET.ri;
      return '<div class="sgrid">' + r.tiles.map(function (x, j) {
        var pic = '<span class="stile-pic" style="background:linear-gradient(135deg,hsl(' + gridHue(x.id) + ',42%,30%),hsl(' + ((gridHue(x.id) + 45) % 360) + ',48%,11%))"><span class="stile-clock">10:42</span>' +
          (x.src ? '<img src="' + esc(x.src) + '" alt="" loading="lazy" decoding="async" onerror="this.remove()">' : "") + "</span>";
        return '<div class="stile' + (gf && j === SET.gi ? " focus" : "") + (x.state ? " st-" + x.state : "") + '">' + pic + "<b>" + esc(x.name) + "</b><small>" + esc(x.label || "") + "</small></div>";
      }).join("") + "</div>";
    }
    var f = SET.col === "rows" && i === SET.ri, lifted = SET.lift === r.key;
    var cls = "srow k-" + r.kind + (f ? " focus" : "") + (lifted ? " lifted" : "") + (r.danger ? " danger" : "") + (r.opt ? " opt" : "");
    var lead = "";
    if (r.avatar) lead = avatarHTML(r.avatar);
    else if (r.icon && iconUrl(r.icon)) lead = '<img class="sicon" src="' + esc(iconUrl(r.icon)) + '" alt="" onerror="this.remove()">';
    else if (r.kind === "item") lead = '<span class="sicon none">' + (r.icon.indexOf("screen:") === 0 ? ICONS.screen : esc((r.label || "?").charAt(0).toUpperCase())) + "</span>";
    else if (r.thumb) lead = '<img class="sthumb" src="' + esc(r.thumb) + '" alt="" decoding="async" onerror="this.remove()">';
    var label = SET.confirm === r.key ? r.confirmText || t("confirm_remove") : r.label;
    var tail = "";
    if (lifted) tail = '<i class="smark">' + ICONS.updown + "</i>";
    else if (r.kind === "choice") tail = r.checked ? '<i class="smark">' + ICONS.check + "</i>" : "";
    else if (r.kind === "check") tail = '<i class="sbox' + (r.checked ? " on" : "") + '">' + (r.checked ? ICONS.check : "") + "</i>";
    else if (r.kind === "nav" || r.kind === "input") tail = '<i class="smark dim">' + ICONS.chevron + "</i>";
    else if (r.kind === "swatch") {
      tail = '<span class="sswatches">' + r.swatches.map(function (x) {
        return '<i class="sswatch' + (x.colour ? "" : " none") + (x.on ? " on" : "") + '"' + (x.colour ? ' style="background:' + x.colour + '"' : "") + "></i>";
      }).join("") + "</span>";
    } else if (r.kind === "slider") {
      for (var lv = 1; lv <= 5; lv++) tail += '<i class="sstep' + (lv <= r.level ? " on" : "") + '"></i>';
      tail = '<span class="sslide">' + tail + "</span>";
    }
    var value = r.value != null && r.value !== "" ? '<span class="sv">' + esc(r.value) + "</span>" : "";
    var sub = r.sub ? "<small>" + esc(r.sub) + "</small>" : "";
    return '<div class="' + cls + '"' + (r.lang ? ' lang="' + esc(r.lang) + '"' : "") + ">" + lead +
      '<span class="sl"><b>' + esc(label) + "</b>" + sub + "</span>" + value + tail + "</div>";
  }
  function renderSettings() {
    var rows = rowsNow();
    if (SET.sub && !rows.length) { SET.sub = null; rows = rowsNow(); }
    if (SET.col === "rows") {
      var k = SET.keyFocus ? indexOfKey(rows, SET.keyFocus) : -1;
      if (k >= 0 && focusable(rows[k])) SET.ri = k;
      else {
        SET.ri = Math.max(0, Math.min(SET.ri, rows.length - 1));
        if (!focusable(rows[SET.ri])) { var back = stepRow(rows, SET.ri, -1); SET.ri = back !== SET.ri ? back : stepRow(rows, SET.ri, 1); }
      }
      if (focusable(rows[SET.ri])) SET.keyFocus = rows[SET.ri].key;
      else SET.col = "secs";
    }
    $("set-title").textContent = t("set_title");
    $("set-secs").innerHTML = SECS.map(function (sc, i) {
      var cls = "ssec" + (i === SET.sec ? (SET.col === "secs" ? " focus" : " on") : "");
      return '<div class="' + cls + '"><i>' + ICONS[sc[1]] + "</i><span>" + esc(t("sec_" + sc[0])) + "</span></div>";
    }).join("");
    var secEl = $("set-secs").children[SET.sec];
    if (secEl) try { secEl.scrollIntoView({ block: "nearest" }); } catch (e) {}
    $("set-crumb").textContent = SET.sub ? SET.sub.crumb : "";
    $("set-head").textContent = SET.sub ? SET.sub.title() : t("sec_" + SECS[SET.sec][0]);
    var box = $("set-rows");
    box.innerHTML = rows.map(rowHTML).join("");
    $("set-msg").textContent = SET.msg || "";
    var cur = rows[SET.ri];
    $("set-hint").textContent = SET.typing ? t("hint_typing") : SET.lift ? t("hint_lift") : SET.col === "secs" ? t("hint_secs") :
      cur && cur.move ? t("hint_rows_move") : SET.col === "rows" && cur && cur.adjust ? t("hint_slider") : t("hint_rows");
    // keep the focused row well inside the list (a quarter of it from either edge), scrolling only
    // when it gets closer, so short lists and their headings never move
    var f = box.querySelector(".srow.focus, .stile.focus");
    if (!f) { box.scrollTop = 0; return; }
    var top = f.offsetTop, bottom = top + f.offsetHeight, view = box.clientHeight, edge = view / 4;
    if (top - edge < box.scrollTop) box.scrollTop = Math.max(0, top - edge);
    else if (bottom + edge > box.scrollTop + view) box.scrollTop = bottom + edge - view;
  }
  function initSettings() {
    $("set-input").addEventListener("input", function () { if (SET.typing && SET.typing.live) SET.typing.live(this.value); });
  }

  // ---------------- keys: any normal TV remote, keyboard or game controller ----------------
  // The full table is in docs/REMOTES.md. The launcher also turns BUTTON_A, BUTTON_SELECT and
  // NUMPAD_ENTER into OK and BUTTON_B and ESCAPE into Back before the page sees them. Any other key
  // (media, numbers, colour buttons, voice, app buttons) is left alone so Android still gets it.
  var OK_KEYS = ["Enter", " ", "Select", "Accept", "NumpadEnter"];
  var BACK_KEYS = ["Escape", "Esc", "Backspace", "GoBack", "BrowserBack"];
  var ARROWS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
    Up: [0, -1], Down: [0, 1], Left: [-1, 0], Right: [1, 0] };
  var ARROW_CODES = { 38: [0, -1], 40: [0, 1], 37: [-1, 0], 39: [1, 0], 19: [0, -1], 20: [0, 1], 21: [-1, 0], 22: [1, 0] };
  function isOk(e) { return OK_KEYS.indexOf(e.key) >= 0 || e.keyCode === 13 || e.keyCode === 23 || e.keyCode === 32; }
  function isBack(e) { return BACK_KEYS.indexOf(e.key) >= 0 || e.keyCode === 27 || e.keyCode === 8 || e.keyCode === 10009; }   // 10009: Samsung
  function isMenu(e) { return e.key === "ContextMenu" || e.key === "Menu" || e.keyCode === 93 || e.keyCode === 82; }
  function arrowOf(e) { return ARROWS[e.key] || (e.key === "Unidentified" || !e.key ? ARROW_CODES[e.keyCode] : null) || null; }

  // Focus is never lost: after any key, if nothing shows focus, the first dock app gets it.
  function ensureFocus() {
    if (document.querySelector(".focus")) return;
    zone = "grid"; g = 0;
    paintFocus();
  }

  // OK acts when it is let go, so holding it can pick things up instead (tvOS does the same).
  // Works for remotes that repeat the key while it is held and for ones that only send the press
  // and, later, the release. One press is one action: a pick-up never also opens the app.
  var okDown = false, okHeld = false, okTimer = null;
  function okReset() { okDown = false; okHeld = false; clearTimeout(okTimer); }

  // A short navigation click on every arrow and OK, like the TV's own launcher.
  var AC = null, SOUND = true;
  // "Soft": a short, quiet, lower tap instead of the TV's click (#32, thanks alonmustafa)
  function softTick() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      AC = AC || new Ctx();
      if (AC.state === "suspended") AC.resume();
      var now = AC.currentTime, o = AC.createOscillator(), g = AC.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(392, now);
      o.frequency.exponentialRampToValueAtTime(294, now + 0.075);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.05, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
      o.connect(g); g.connect(AC.destination);
      o.start(now); o.stop(now + 0.1);
    } catch (e) {}
  }
  function blip(dx, dy) {
    if (!SOUND || SOUND_STYLE === "off") return;
    if (SOUND_STYLE === "soft") { softTick(); return; }
    // On the TV: Android's own navigation sound (TVOS.tick), the one other TV launchers play.
    // It follows the TV's "system sounds" switch. 1 up, 2 down, 3 left, 4 right, 0 OK.
    if (TV && TV.tick) {
      try { TV.tick(dy < 0 ? 1 : dy > 0 ? 2 : dx < 0 ? 3 : dx > 0 ? 4 : 0); } catch (e) {}
      return;
    }
    // Anywhere else (a browser preview): a short tick synthesised with Web Audio, no sound file.
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      AC = AC || new Ctx();
      if (AC.state === "suspended") AC.resume();
      var now = AC.currentTime;
      // A mid body (triangle, 520 -> 300 Hz) plus a faint bright transient, gone within ~60 ms.
      var o = AC.createOscillator(), g = AC.createGain();
      o.type = "triangle";
      o.frequency.setValueAtTime(520, now);
      o.frequency.exponentialRampToValueAtTime(300, now + 0.045);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.16, now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
      o.connect(g); g.connect(AC.destination);
      o.start(now); o.stop(now + 0.07);
      var c = AC.createOscillator(), cg = AC.createGain();
      c.type = "sine";
      c.frequency.setValueAtTime(1800, now);
      cg.gain.setValueAtTime(0.0001, now);
      cg.gain.exponentialRampToValueAtTime(0.04, now + 0.002);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.015);
      c.connect(cg); cg.connect(AC.destination);
      c.start(now); c.stop(now + 0.02);
    } catch (e) {}
  }

  // The remote's own Settings/gear key (KEYCODE_SETTINGS = 176, or e.key "Settings"/"TvSettings").
  // Hearth TV has no system home behind it, so it opens Hearth TV's own gear menu, like the gear tile.
  function isSettings(e) { return e.key === "Settings" || e.key === "TvSettings" || e.keyCode === 176; }
  function settingsKey() {
    if (zone === "gear" || zone === "settings" || zone === "smart" || zone === "appmenu" || zone === "updask" || zone === "inputs") { goHome(); return; }
    openGear();
  }

  // ---------------- a pointer (LG's Magic Remote, or the phone's touchpad on an LG) ----------------
  // Pointing at a tile moves the focus there; a click opens it, as OK would. Only on webOS, where the
  // TV has a pointer; elsewhere the home stays arrows only.
  var HAS_POINTER = !!window.COUCH_WEBOS;
  if (HAS_POINTER) document.documentElement.classList.add("has-pointer");
  function inList(list, el) {
    for (; el && el !== document.body; el = el.parentNode) { var i = list.indexOf(el); if (i >= 0) return i; }
    return -1;
  }
  // What the pointer is over: {zone, i}, or null.
  function kids(id, sel) { return Array.prototype.slice.call(sel ? $(id).querySelectorAll(sel) : $(id).children); }
  function pointAt(el) {
    var i;
    if (zone === "menu") { i = inList(kids("sleep-menu"), el); return i >= 0 ? { zone: "menu", i: i } : null; }
    if (zone === "gear" || zone === "updask") { i = inList(kids("gear-pop", ".grow"), el); return i >= 0 ? { zone: zone, i: i } : null; }
    if (zone === "appmenu") { i = inList(kids("app-pop", ".grow"), el); return i >= 0 ? { zone: "appmenu", i: i } : null; }
    if (zone === "settings") {
      if (SET.typing || SET.lift) return null;
      if ((i = inList(kids("set-secs"), el)) >= 0) return { zone: "settings", sec: i };
      if ((i = inList(kids("set-rows"), el)) >= 0 && focusable(rowsNow()[i])) {
        var pr = rowsNow()[i], tile = -1;
        if (pr.kind === "grid") tile = inList(Array.prototype.slice.call(kids("set-rows")[i].children), el);
        return tile >= 0 || pr.kind !== "grid" ? { zone: "settings", i: i, tile: tile } : null;
      }
      return null;
    }
    if (zone === "inputs") { i = inList(Array.prototype.slice.call($("inputs-pop").children), el); return i >= 0 ? { zone: "inputs", i: i } : null; }
    if (zone === "pmenu") { i = inList(Array.prototype.slice.call($("people-pop").querySelectorAll(".prow")), el); return i >= 0 ? { zone: "pmenu", i: i } : null; }
    if (["grid", "shelf", "quick", "people", "np"].indexOf(zone) < 0 || lift) return null;
    if ((i = inList(gridEls, el)) >= 0) return { zone: "grid", i: i };
    if ((i = inList(shelfEls, el)) >= 0) return { zone: "shelf", i: i };
    if ((i = inList(quickEls, el)) >= 0) return { zone: "quick", i: i };
    if (peopleOn() && !isHead() && (i = inList(Array.prototype.slice.call($("people").children), el)) >= 0) return { zone: "people", i: i };
    if (peopleOn() && isHead() && inList([$("people")], el) >= 0) return { zone: "people", i: 0 };
    return null;
  }
  function pointTo(p, clicked) {
    if (p.zone === "menu") { if (menuI === p.i) return false; menuI = p.i; renderMenu(); return true; }
    if (p.zone === "gear") { if (gi === p.i) return false; gi = p.i; renderGear(); return true; }
    if (p.zone === "updask") { if (ai === p.i) return false; ai = p.i; renderAsk(); return true; }
    if (p.zone === "appmenu") { if (amI === p.i) return false; amI = p.i; renderAppMenu(); return true; }
    if (p.zone === "settings") {
      if (p.sec !== undefined) {   // a section changes the page only on a click, so passing over the list is harmless
        if (!clicked) return false;
        if (SET.sec !== p.sec) { SET.sec = p.sec; SET.sub = null; SET.msg = ""; SET.keyFocus = null; SET.ri = 0; SET.dropOpen = null; }
        SET.col = "secs"; SET.confirm = null;
        renderSettings();
        return true;
      }
      if (p.tile >= 0 && SET.gi !== p.tile && SET.col === "rows" && SET.ri === p.i) { SET.gi = p.tile; SET.gcol = p.tile % GRID_N; renderSettings(); return true; }
      if (p.tile >= 0) { SET.gi = p.tile; SET.gcol = p.tile % GRID_N; }
      if (SET.col === "rows" && SET.ri === p.i) return false;
      var rows = rowsNow(), box = $("set-rows"), keep = box.scrollTop;
      SET.col = "rows"; SET.ri = p.i; SET.keyFocus = rows[p.i] ? rows[p.i].key : null; SET.confirm = null;
      renderSettings();
      // the row is already under the pointer: the list stays where it is
      box.style.scrollBehavior = "auto"; box.scrollTop = keep; box.style.scrollBehavior = "";
      return true;
    }
    if (p.zone === "inputs") { if (inI === p.i) return false; inI = p.i; renderInputMenu(); return true; }
    if (p.zone === "pmenu") { if (pmi === p.i) return false; pmi = p.i; renderPop(); return true; }
    var same = zone === p.zone && ((p.zone === "grid" && g === p.i) || (p.zone === "shelf" && s === p.i) ||
      (p.zone === "quick" && qi === p.i) || (p.zone === "people" && pi === p.i));
    if (same) return false;
    zone = p.zone;
    if (p.zone === "grid") g = p.i; else if (p.zone === "shelf") s = p.i; else if (p.zone === "quick") qi = p.i; else pi = p.i;
    paintFocus();
    return true;
  }
  if (HAS_POINTER) {
    document.addEventListener("mousemove", function (e) {
      // Chrome sends a mousemove with no movement after the page moves under a parked pointer:
      // that must not pull focus back from the arrow keys
      if (e.movementX === 0 && e.movementY === 0) return;
      var p = pointAt(e.target);
      if (p) { touched = true; pointTo(p); }
    });
    // the wheel (or two fingers on the phone's touchpad) scrolls Home settings' list
    document.addEventListener("wheel", function (e) {
      if (zone !== "settings" || SET.typing) return;
      var box = $("set-rows");
      var d = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? box.clientHeight : 1);
      if (!d) return;
      e.preventDefault();
      box.style.scrollBehavior = "auto";
      box.scrollTop += d;
      box.style.scrollBehavior = "";
    }, { passive: false });
    document.addEventListener("click", function (e) {
      var p = pointAt(e.target);
      if (!p) {
        // a click beside an open menu closes it, as Back does
        if (["menu", "gear", "appmenu", "inputs", "pmenu"].indexOf(zone) >= 0) {
          e.preventDefault();
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        }
        return;
      }
      e.preventDefault();
      touched = true;
      pointTo(p, true);
      if (p.zone === "settings" && p.sec !== undefined) return;   // choosing a section is the whole click
      activate();
    });
  }

  document.addEventListener("keydown", function (e) {
    if (typingKey(e)) return;   // typing a place or a name: the keys belong to the text box
    if (isOk(e)) {
      e.preventDefault();
      if (e.repeat || okDown) return;   // a held key repeating: the timer is already running
      okDown = true; okHeld = false;
      blip(0, 0);
      okTimer = setTimeout(function () { okHeld = true; if (!hold()) activate(); ensureFocus(); }, HOLD_MS);
      return;
    }
    var arrow = arrowOf(e);
    if (arrow) { blip(arrow[0], arrow[1]); move(arrow[0], arrow[1]); }
    else if (isBack(e)) goHome();
    else if (isSettings(e)) { if (!e.repeat) settingsKey(); }   // the remote's own Settings/gear key
    else if (isMenu(e)) { if (!e.repeat) hold(); }   // optional: many remotes have no Menu key
    else { ensureFocus(); return; }                   // anything else is not ours: Android gets it
    e.preventDefault();
    ensureFocus();
  });
  document.addEventListener("keyup", function (e) {
    if (!isOk(e) || isTyping()) return;
    e.preventDefault();
    if (!okDown) return;
    var held = okHeld;
    okReset();
    if (!held) activate();
    ensureFocus();
  });
  window.addEventListener("blur", okReset);

  // ---------------- data ----------------
  function nativeApps() {
    var list;
    try { list = JSON.parse(TV.apps()); } catch (e) { return null; }
    return list.map(function (a) {
      return { kind: "app", name: RENAME[a.package] ? t(RENAME[a.package]) : a.label, package: a.package,
        banner: TV.bannerUrl ? TV.bannerUrl(a.package) : "http://tvos.invalid/banner/" + a.package };   // the launcher makes one when the app has none
    });
  }
  function sortApps(list) {
    var rank = function (p) {
      var i = APP_ORDER.indexOf(p);
      if (i >= 0) return i;
      i = APP_LAST.indexOf(p);
      return i >= 0 ? 2000 + i : 1000;
    };
    return list.filter(function (a) { return HIDDEN.indexOf(a.package) < 0; })
      .sort(function (a, b) { return rank(a.package) - rank(b.package) || a.name.localeCompare(b.name); });
  }

  function render() {
    renderShelf();
    renderGrid();
    if (!touched && zone !== "updask") startFocus();
    paintFocus();
  }

  // The bridge's people list (the phone edits it). An order made on this TV while the bridge was
  // away is handed over first.
  function bridgePeople(j) {
    var list = j.people || [];
    var lo = kept("tvhome.people.order"), lst = kept("tvhome.people.list");
    if (lst && lst.pending && Array.isArray(lst.people)) {
      // people added, renamed or removed in Home settings while the computer was off
      list = lst.people;
      api("POST", "/api/people", { people: lst.people })
        .then(function (r) { keep("tvhome.people.list", { people: r.people || lst.people, pending: false }); }, function () {});
    } else if (lo && lo.pending && lo.ids) {
      list = localPeopleOrder(list, true);
      api("POST", "/api/people", { order: lo.ids })
        .then(function () { keep("tvhome.people.order", { ids: lo.ids, pending: false }); }, function () {});
    }
    if (zone !== "pmenu") setPeople(list);
  }
  function bridgeOrder(j) {
    data.order = { saved: !!j.saved, line: j.line, packages: (j.apps || []).map(function (a) { return a.package; }) };
    var lo = kept("tvhome.order.tv");
    if (lo && lo.pending && lo.packages) {
      data.order = { saved: true, line: lo.line, packages: lo.packages };
      api("POST", "/api/app-order", { order: lo.packages, line: lo.line })
        .then(function () { lo.pending = false; keep("tvhome.order.tv", lo); }, function () {});
    }
  }

  function sendWatchNext() {
    if (!TV || !TV.watchNext) return Promise.resolve();
    var rows = [];
    try { rows = JSON.parse(TV.watchNext()) || []; } catch (e) {}
    rows = rows.filter(function (r) { return r.package && r.title; }).map(function (r) {
      return { package: r.package, title: r.title, episode_title: r.episode_title || null,
        season: r.season || null, episode: r.episode || null, engaged: r.engaged || 0 };
    });
    return api("POST", "/api/watch-next", { rows: rows });
  }

  function refresh() {
    // never reshuffle under something being moved, or under the settings screen
    if (lift || zone === "pmenu" || zone === "settings" || zone === "gear" || zone === "smart" || zone === "updask") return Promise.resolve();
    if (OFFLINE) {
      // only the TV's own apps, in the order last saved; no shows, no Screens
      if (TV) data.apps = sortApps(nativeApps() || []);
      else if (window.MOCK_APPS) data.apps = sortApps(window.MOCK_APPS.slice());
      data.bridge = false;
      // Keep watching with no computer: Android's own Watch Next list, the same for everyone in the house
      if (TV && TV.watchNext) {
        var wn = [];
        try { wn = JSON.parse(TV.watchNext()) || []; } catch (e) {}
        PEOPLE.forEach(function (p) { data.showsBy[p.id] = wn; });
      }
      detectNew();
      status(ALONE ? "" : t("computer_off"), true);
      render();
      return Promise.resolve();
    }
    var people = api("GET", "/api/people").then(bridgePeople, function () {});
    // LG: a warning when Developer Mode (and so Hearth TV) is at risk, from the bridge
    if (window.COUCH_WEBOS) api("GET", "/api/tvs").then(function (j) {
      var id = TV_ID || j["default"], me = null;
      (j.tvs || []).forEach(function (x) { if (x.id === id || (!me && (j.tvs || []).length === 1)) me = x; });
      devWarn(me && me.devmode);
    }, function () {});
    var jobs = [
      people.then(function () {
        return Promise.all(PEOPLE.map(function (p) {
          return api("GET", "/api/continue?who=" + p.id, null, 9000).then(function (j) { data.showsBy[p.id] = (j.items || []).slice(0, KEEP_MAX); });
        }));
      }),
      api("GET", "/api/screens").then(function (j) { data.screens = j.screens || []; }),
      // whoever the phone remote or this TV last set as watching
      api("GET", "/api/who").then(function (j) {
        return people.then(function () { if (PEOPLE.some(function (p) { return p.id === j.who; }) && !touched) { who = j.who; styleUpdate("person"); } });
      }),
      (TV || PREVIEW || MOCK) ? Promise.resolve() : api("GET", "/api/apps").then(function (j) { data.bridgeApps = j.apps || []; }),
      // the order arranged on the phone (or with this TV's remote)
      NIGHT ? api("GET", "/api/app-order").then(bridgeOrder) : Promise.resolve(),
      // Home settings: the bridge keeps a copy, so the phone and this TV agree
      syncSettings(),
      // Android's Watch Next rows: this app may read them, the bridge's ADB may not. They name a
      // play an app gave no title for (Netflix sends none, Prime only its own name, issue #23).
      sendWatchNext()
    ];
    return Promise.all(jobs.map(function (p) { return p.then(function () { return true; }, function () { return false; }); }))
      .then(function (ok) {
        if (lift || zone === "pmenu" || zone === "settings" || zone === "gear" || zone === "smart" || zone === "updask") return;
        data.bridge = ok[0] || ok[2];
        var apps = TV ? nativeApps() : (window.MOCK_APPS ? window.MOCK_APPS.slice() : null);
        if (!apps) apps = (data.bridgeApps || []).filter(function (a) { return a.installed !== false && a.id !== "home"; })
          .map(function (a) { return { kind: "app", id: a.id, name: a.name, package: a.package, colour: a.colour }; });
        data.apps = sortApps(apps);
        if (!data.bridge) {   // no bridge: the order this TV keeps itself
          var lo = kept("tvhome.order.tv");
          if (lo && lo.packages) data.order = { saved: true, line: lo.line, packages: lo.packages };
        }
        reportApps();
        detectNew();
        status(data.bridge ? "" : t("computer_quiet"), true);
        if (data.bridge) save();
        render();
        clearTimeout(retryTimer);
        if (!ok[0] && !ok[1]) { retryMs = Math.min(retryMs * 2, 60000); retryTimer = setTimeout(refresh, retryMs); }
        else retryMs = 2500;
      });
  }

  // the native side calls these
  // Home on the remote also re-reads the lists, so an order arranged on the phone shows straight away
  window.tv = { back: goHome, home: function () { if (zone === "settings") closeSettings(); else goHome(); refresh(); },
    noDream: function () { note(t("no_dream")); },
    // the remote's Settings/gear key, caught by the launcher natively (MainActivity.dispatchKeyEvent)
    settingsKey: function () { blip(0, 0); settingsKey(); },
    resume: function () { okReset(); refresh(); if (!OFFLINE) refreshQuick(); refreshWeather(); startVideo(); refreshMusic(); },
    // an app is in front: the video background stops until the home is back
    pause: pauseVideo,
    // the launcher's file picker has copied the chosen photos into its own storage (Home settings)
    photosAdded: function (names) { photosAdded(names); },
    // the launcher's updater has news (Updater.kt)
    update: function (state) { updChanged(state); } };

  function start() {
    readConfig();
    staticText();
    initSettings();
    // System (Home settings) gets Updates, where the launcher can update itself
    if (TV && TV.themeCatalog) SECS.splice(SECS.map(function (x) { return x[0]; }).indexOf("look") + 1, 0, ["themes", "download"]);
    updRead();
    if (window.HearthSports && window.HearthSports.settingsRows) SECS.splice(SECS.map(function (x) { return x[0]; }).indexOf("msgcal") + 1, 0, ["sports", "ball"]);
    if (OVERLAY) {
      document.documentElement.classList.add("overlay");
      sportsStart();
      if (TV) data.apps = sortApps(nativeApps() || []);
      openSettings();
      try { window.parent.postMessage({ hearth: "settings-open" }, "*"); } catch (e) {}
      return;
    }
    mark("app-start");
    // One part failing must never leave a black home: each start step runs on its own.
    var step = function (fn) { try { fn(); } catch (e) { try { console.error("start: " + (e && e.stack || e)); } catch (x) {} } };
    step(clock);
    setInterval(clock, 15000);
    if (NIGHT) {
      step(sportsStart);
      step(styleStart);
      step(buildScenes);
      // ?scene=fog starts on that scene, for previews (?scene=own: the first of the household's
      // photos; ?scene=<id>: one of your own scenes)
      var first = (Q.match(/[?&]scene=([a-z0-9]+)/) || [])[1];
      if (!first && SUN_SYNC) first = sunTargetScene();
      showScene(Math.max(0, SCENES.map(function (s) { return s.own ? "own" : s.id; }).indexOf(first)));
      if (SCENES.length > 1) setInterval(nextScene, SCENE_MS);
      // the clock font must be in before the glass is measured
      if (document.fonts) document.fonts.load("300 10px Antonio").then(function () { glassShown = ""; clock(); });
      refreshWeather();
      setInterval(refreshWeather, WX_EVERY * 60000);
    }
    photo = photoForHour(new Date().getHours());
    showPhoto();
    startVideo();
    photoTimer = setInterval(nextPhoto, PHOTO_MS);
    var cached = load();
    if (cached) { data.showsBy = cached.showsBy || data.showsBy; data.screens = cached.screens || []; data.order = cached.order || null; }
    setPeople(PEOPLE);   // the cache may predate someone new
    if (OFFLINE) {   // no bridge: an order made with this TV's remote wins
      var lo = kept("tvhome.order.tv");
      if (lo && lo.packages) data.order = { saved: true, line: lo.line, packages: lo.packages };
    }
    if (TV) data.apps = sortApps(nativeApps() || []);
    if (cached || TV) { render(); mark("home-painted-from-cache"); }
    if (NIGHT) $("np-slot").appendChild($("np"));   // Now playing: the first card of the row
    renderQuick();
    if (!OFFLINE) refreshQuick();
    refreshMusic();
    setInterval(refreshMusic, 5000);
    // the message of the day: asked for now, then every 30 seconds, so a sent message or a
    // cleared one shows up without anyone touching the TV.
    renderMotd();
    setInterval(renderMotd, 30000);
    // the calendar's own events: asked for now, then once a day - see renderCalendar()'s comment.
    renderCalendar();
    setInterval(renderCalendar, 24 * 60 * 60 * 1000);
    // This TV says who is on its couch first, so what plays here is logged for them (each TV
    // keeps its own); then the lists. Once the home is up: the one-time "tell you about new versions?" question.
    var hello = OFFLINE ? Promise.resolve() : api("POST", "/api/who", { who: who }).catch(function () {});
    hello.then(refresh).then(function () { mark("home-painted-live"); updTell(); updAsk(); });
  }

  if (MOCK || PREVIEW) {
    var sc = document.createElement("script");
    sc.src = "mock.js";
    sc.onload = start;
    document.head.appendChild(sc);
  } else {
    start();
  }
})();
