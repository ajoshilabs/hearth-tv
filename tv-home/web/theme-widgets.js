// Widgets over a film look (hogwarts, middle-earth, star-wars, fortnite-1, fortnite-2, or one from the
// Theme Store): a small glass stack of clock, weather, calendar, message, sports and now playing,
// laid over the theme's own page. theme-shim.js loads this file (and styles.css, style-widgets.js,
// sports.js, theme-widgets.css) only when Home settings chose widgets for the look:
//   ST.look_widgets     = { "<lookId>": ["clock", "weather", ...] }   (order as chosen; none = no overlay)
//   ST.look_widgets_pos = { "<lookId>": "auto" | "tr" | "tl" | "br" | "bl" }
// Display only: no focus, no clicks, no keys. The widgets are drawn by style-widgets.js (the same ones
// the Night look's Styles use); this file only gathers their data and lays them out.
(function () {
  "use strict";
  if (window.__themeWidgets) return;
  window.__themeWidgets = true;

  var OS = window.TVOS || null;
  var BOOT = window.TWBoot || {};
  var TYPES = { clock: "clock-big", weather: "weather-now", calendar: "agenda", message: "message", sports: "sports", nowplaying: "nowplaying" };
  var FONTS = ["inter", "antonio", "jost", "nunito", "cormorant"];
  var CORNERS = ["tl", "tr", "bl", "br"];

  // Where "auto" goes in each look, and how far from the screen's edges (px on a 1920 x 1080 screen)
  // each corner sits. The auto corners were chosen by looking at each look at 1920 x 1080 and picking
  // the open ground: the corner that hides nothing the theme draws. Other corners (and looks from the
  // Theme Store) get EDGE: clear of a top bar and a bottom row.
  var EDGE = { t: 130, b: 110, l: 48, r: 48 };
  var LOOKS = {
    // top left holds the Storm ETA clock (to y 190), the name card starts at y 590; the Battle Bus is top right
    "fortnite-1": { auto: "tl", accent: "#ffe14d", tl: { t: 205, l: 40, b: 490 } },
    // the Mission clock is top left (to y 480), the equipped item top right: free ground is under the clock
    "fortnite-2": { auto: "tl", accent: "#f5c842", tl: { t: 500, l: 40, b: 285 } },
    // forest on the left; the castle fills the middle and right, the clock and date top left
    "hogwarts": { auto: "tl", accent: "#e3c27d", tl: { t: 250, l: 48, b: 330 } },
    // sky and hedge on the right; the date is top left, the time small at the top right
    "middle-earth": { auto: "tr", accent: "#d8c28a", tr: { t: 130, r: 48, b: 330 } },
    // the dark cockpit window top left; the controls start at y 470
    "star-wars": { auto: "tl", accent: "#ffb347", tl: { t: 100, l: 60, b: 610 } }
  };
  var MAX_H = 620;             // the column is never taller than this (px on a 1920 x 1080 screen)
  var MIN_FIT = 0.72;          // smaller than this and the last widget is dropped instead
  var DEFAULT_PLACE = { lat: -33.8688, lon: 151.2093, name: "Sydney", timezone: "Australia/Sydney" };
  var DEFAULT_FOLLOWS = [{ sport: "basketball", league: "nba", team: { id: "2", abbr: "BOS", name: "Boston Celtics" } }];
  var WMO_KEY = { 0: "wx_clear", 1: "wx_mostly_clear", 2: "wx_partly", 3: "wx_cloudy", 45: "wx_fog", 48: "wx_fog",
    51: "wx_drizzle", 53: "wx_drizzle", 55: "wx_drizzle", 56: "wx_drizzle", 57: "wx_drizzle", 61: "wx_light_rain",
    63: "wx_rain", 65: "wx_heavy_rain", 66: "wx_rain", 67: "wx_rain", 80: "wx_showers", 81: "wx_showers",
    82: "wx_heavy_showers", 95: "wx_storms", 96: "wx_storms", 99: "wx_storms" };

  var ST = {}, HOME = {}, look = "", chosen = [], items = [], wrap = null, area = null, corner = "tr";
  var wx = null, cal = [], motd = null, motdSig = "", music = null, clock24 = false;
  var minuteTimer = 0, motdTimer = 0, calTimer = 0, wxTimer = 0, musicTimer = 0, started = false;

  function get(fn, a) { try { return fn ? fn(a) : null; } catch (e) { return null; } }
  function num(v) { return typeof v === "number" && isFinite(v); }
  function objOf(v) { return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }
  function parse(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function t(key, vars) { return window.I18N ? window.I18N.t(key, vars) : key; }

  // ---------- settings: the same record app.js keeps (TVOS.keep, localStorage as the fallback) ----------
  function readSettings() {
    if (BOOT.settings && typeof BOOT.settings === "object") return BOOT.settings;
    var keys = /[?&]mock\b/.test(location.search) ? ["mock:tvhome.settings", "tvhome.settings"] : ["tvhome.settings"];
    for (var i = 0; i < keys.length; i++) {
      var raw = null;
      try { if (OS && typeof OS.kept === "function") raw = OS.kept(keys[i]); } catch (e) {}
      if (!raw) try { raw = localStorage.getItem(keys[i]); } catch (e) {}
      var rec = raw ? parse(raw) : null;
      if (rec && rec.s && typeof rec.s === "object" && !Array.isArray(rec.s)) return rec.s;
    }
    return {};
  }
  function lookId() {
    if (BOOT.look) return BOOT.look;
    var m = location.pathname.match(/^\/([^\/]+)\//);
    return m ? m[1] : "";
  }
  function cssColour(v, d) {
    return typeof v === "string" && /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/i.test(v.trim()) ? v.trim() : d;
  }

  // ---------- what the widgets are given (the same shape app.js gives the Styles) ----------
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function timeText(d) {
    var h = d.getHours(), m = pad(d.getMinutes());
    if (clock24) return pad(h) + ":" + m;
    return (h % 12 || 12) + ":" + m + " " + t(h < 12 ? "am" : "pm");
  }
  function dayText(d) {
    var loc = window.I18N ? window.I18N.locale() : (navigator.language || "en-AU");
    var s = "";
    try { s = d.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long" }).replace(",", ""); } catch (e) { s = d.toDateString(); }
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function whenText(ms) { var d = new Date(ms); return dayText(d) + ", " + timeText(d); }

  function weatherCtx() {
    if (!wx) return null;
    var f = (ST.wx_unit || HOME.wx_unit) === "f";
    var conv = function (c) { return num(c) ? (f ? Math.round(c * 9 / 5 + 32) : c) : null; };
    var key = WMO_KEY[wx.code];
    return { temp: conv(wx.temp), code: wx.code, is_day: !!wx.is_day, text: key ? t(key) : "", place: "", unit: f ? "F" : "C",
      hourly: [], daily: (wx.daily || []).map(function (d) { return { t: d.t, hi: conv(d.hi), lo: conv(d.lo), code: d.code }; }) };
  }
  function calendarCtx() {
    var now = Date.now(), n = 3;
    var pc = parseInt(get(OS && OS.calCount && OS.calCount.bind(OS)), 10);
    if (pc >= 1 && pc < 3) n = pc;
    return cal.filter(function (ev) { var b = Number(ev && ev.t); return isFinite(b) && (Number(ev.e) > now || b >= now); })
      .sort(function (a, b) { return a.t - b.t; }).slice(0, n).map(function (ev) {
        return { t: Number(ev.t), title: String(ev.title || ""), d: !!ev.d, e: ev.e != null ? Number(ev.e) : null, n: "", when: whenText(Number(ev.t)) };
      });
  }
  function ctx() {
    return { now: new Date(), clock24: clock24, t: t, time: timeText, day: dayText, lighter: true, photo: "",
      weather: weatherCtx(), calendar: calendarCtx(), motd: motd, music: music, person: null };
  }

  // ---------- data ----------
  function place() {
    var pl = ST.place;
    if (pl && isFinite(pl.lat) && isFinite(pl.lon)) return { lat: pl.lat, lon: pl.lon, timezone: pl.timezone || "auto" };
    var c = (window.COUCH_CONFIG && window.COUCH_CONFIG.weather) || null;
    if (c && isFinite(c.lat) && isFinite(c.lon)) return { lat: c.lat, lon: c.lon, timezone: c.timezone || "auto" };
    return DEFAULT_PLACE;
  }
  function loadWeather() {
    clearTimeout(wxTimer);
    var every = ([15, 30, 60].indexOf(ST.wx_every) >= 0 ? ST.wx_every : 30) * 60000, p = place(), again = every;
    var url = "https://api.open-meteo.com/v1/forecast?latitude=" + p.lat + "&longitude=" + p.lon +
      "&current=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min" +
      "&timezone=" + encodeURIComponent(p.timezone || "auto") + "&timeformat=unixtime&forecast_days=1";
    try {
      fetch(url).then(function (r) { return r.json(); }).then(function (j) {
        var c = j.current, d = j.daily || {};
        wx = { temp: Math.round(c.temperature_2m), code: Math.round(c.weather_code), is_day: !!c.is_day,
          daily: (d.time || []).map(function (ts, i) {
            return { t: ts * 1000, hi: Math.round(d.temperature_2m_max[i]), lo: Math.round(d.temperature_2m_min[i]), code: Math.round(d.weather_code[i]) };
          }) };
        draw("weather");
      }, function () { again = 5 * 60000; }).then(function () { wxTimer = setTimeout(loadWeather, again); });
    } catch (e) { wxTimer = setTimeout(loadWeather, 5 * 60000); }
  }
  function loadCalendar() {
    var o = OS && typeof OS.calendar === "function" ? objOf(get(function () { return parse(OS.calendar()); })) : {};
    cal = Array.isArray(o.events) ? o.events : [];
    draw("calendar");
  }
  function loadMotd() {
    var o = OS && typeof OS.motd === "function" ? objOf(get(function () { return parse(OS.motd()); })) : {};
    var sig = JSON.stringify(o);
    if (sig === motdSig) return;
    motdSig = sig;
    var from = "";
    if (o.text && o.from) from = o.source === "daily" ? t("motd_said_by", { name: o.from }) : t("motd_from", { name: o.from });
    motd = o.text ? { text: String(o.text), from: from } : null;
    draw("message");
  }
  // Now playing: this page has no media-session feed of its own (the bridge's /api/music is for the Night
  // home), so only a TVOS.music() that returns JSON shows a card; without one the widget stays out.
  function loadMusic() {
    if (!OS || typeof OS.music !== "function") return;
    var m = objOf(get(function () { return parse(OS.music()); }));
    var next = m.title ? { title: String(m.title), artist: String(m.artist || m.album || ""), cover: String(m.art || m.cover || ""), playing: m.state ? m.state === "playing" : m.playing !== false } : null;
    if (JSON.stringify(next) === JSON.stringify(music)) return;
    music = next;
    draw("nowplaying");
  }

  // ---------- drawing ----------
  function opts(type) {
    if (type === "clock") return { size: 54, seconds: false, date: true };
    if (type === "weather") return { size: 18, range: true };
    if (type === "calendar") return { size: 18, count: 3, groups: false };
    if (type === "message") return { size: 21, from: true };
    if (type === "sports") return { max: 2 };
    return { size: 19 };
  }
  function draw(only) {
    if (!wrap) return;
    var c = ctx();
    items.forEach(function (it) {
      if (only && it.type !== only) return;
      if (!it.def || !it.def.render) return;
      try {
        if (it.type === "sports") sizeSports(it);
        it.def.render(it.el, c, it.opts);
      } catch (e) {}
    });
    fit();
  }
  function sizeSports(it) {
    var n = Math.max(1, Math.min(2, (sportsFollows() || []).length || 1));
    it.el.style.height = (n * 6.4 + 1.2) + "rem";
  }
  function sportsFollows() {
    return ST.sports && Array.isArray(ST.sports.follows) && ST.sports.follows.length ? ST.sports.follows : DEFAULT_FOLLOWS;
  }

  // ---------- layout ----------
  function rootPx() { return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16; }
  // Laid out in rem (1rem = 16 px on a 1920 screen) and scaled to the screen, so a theme's own root
  // font size or a 960 px wide WebView draws it the same size. Too tall for the free ground: scaled
  // down, then the last widget is dropped.
  function fit() {
    if (!wrap || !area) return;
    var k = (window.innerWidth || 1920) / 1920, R = rootPx();
    var avail = Math.min(MAX_H, (window.innerHeight || 1080) / k - (area.t || 0) - (area.b || 0));
    var vis = items.filter(function (it) { return it.el.style.display !== "none"; });
    vis.forEach(function (it) { it.el.classList.remove("tw-drop"); });
    wrap.style.transform = "none";
    var h = wrap.offsetHeight * 16 / R, i = vis.length;
    while (i > 1 && h > 0 && avail / h < MIN_FIT) {
      vis[--i].el.classList.add("tw-drop");
      h = wrap.offsetHeight * 16 / R;
    }
    var f = h > 0 ? Math.min(1, avail / h) : 1;
    var s = k * 16 / R * Math.max(f, 0.3);
    var right = corner.charAt(1) === "r", bottom = corner.charAt(0) === "b";
    var st = wrap.style;
    st.left = right ? "auto" : (area.l || 0) * k + "px";
    st.right = right ? (area.r || 0) * k + "px" : "auto";
    st.top = bottom ? "auto" : (area.t || 0) * k + "px";
    st.bottom = bottom ? (area.b || 0) * k + "px" : "auto";
    st.transformOrigin = (right ? "100%" : "0") + " " + (bottom ? "100%" : "0");
    st.transform = "scale(" + s.toFixed(4) + ")";
    st.visibility = "";
  }

  function build() {
    var id = look, cfg = LOOKS[id] || {}, posMap = objOf(ST.look_widgets_pos), pos = posMap[id];
    corner = CORNERS.indexOf(pos) >= 0 ? pos : (CORNERS.indexOf(cfg.auto) >= 0 ? cfg.auto : "tr");
    area = cfg[corner] || { t: EDGE.t, b: EDGE.b, l: EDGE.l, r: EDGE.r };
    var font = FONTS.indexOf(ST.font) >= 0 ? ST.font : "inter";
    wrap = document.createElement("div");
    wrap.id = "theme-widgets";
    wrap.setAttribute("aria-hidden", "true");
    wrap.className = "st-panel-glass st-corner-soft st-font-" + font + " lighter";
    wrap.style.visibility = "hidden";
    wrap.style.setProperty("--st-accent", cssColour(ST.accent, cfg.accent || "#ffd27a"));
    var defs = window.HearthStyleWidgets || {};
    chosen.forEach(function (type) {
      var def = defs[TYPES[type]] || null;
      if (!def) return;
      var el = document.createElement("div");
      el.className = "sw sw-" + TYPES[type];
      wrap.appendChild(el);
      items.push({ type: type, el: el, def: def, opts: opts(type) });
    });
    if (!items.length) { wrap = null; return false; }
    document.body.appendChild(wrap);
    return true;
  }

  // ---------- timers ----------
  function minute() {
    clearTimeout(minuteTimer);
    if (!document.hidden) draw();
    var now = Date.now();
    minuteTimer = setTimeout(minute, 60000 - now % 60000 + 30);
  }

  function start() {
    if (started) return;
    started = true;
    ST = readSettings();
    HOME = (window.COUCH_CONFIG && window.COUCH_CONFIG.home) || {};
    look = lookId();
    var lists = objOf(ST.look_widgets), raw = Array.isArray(lists[look]) ? lists[look] : [];
    raw.forEach(function (x) { if (TYPES.hasOwnProperty(x) && chosen.indexOf(x) < 0) chosen.push(x); });
    if (!chosen.length) return;
    if (window.I18N) window.I18N.set(ST.lang || HOME.language || window.I18N.device());
    clock24 = (ST.clock || HOME.clock || (window.I18N ? window.I18N.clock() : "12h")) === "24h";
    if (chosen.indexOf("sports") >= 0 && window.HearthSports && window.HearthSports.init) {
      try {
        window.HearthSports.init({ get: sportsFollows, t: t, set: function () {},
          onChange: function () { draw("sports"); } });
      } catch (e) {}
    }
    if (!build()) return;
    draw();
    minute();
    if (chosen.indexOf("weather") >= 0) loadWeather();
    if (chosen.indexOf("calendar") >= 0) { loadCalendar(); calTimer = setInterval(loadCalendar, 24 * 60 * 60 * 1000); }
    if (chosen.indexOf("message") >= 0) { loadMotd(); motdTimer = setInterval(loadMotd, 30000); }
    if (chosen.indexOf("nowplaying") >= 0 && OS && typeof OS.music === "function") { loadMusic(); musicTimer = setInterval(loadMusic, 10000); }
    window.addEventListener("resize", fit);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) return;
      if (chosen.indexOf("message") >= 0) loadMotd();
      minute();
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
