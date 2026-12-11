// Display-only widgets for the Styles feature (docs/STYLES.md). Each render(el, ctx, opts) fills el.
// Everything is escaped, nothing throws, and a missing ctx field gives a tidy empty state.
(function () {
  "use strict";

  var EN = {
    st_good_morning: "Good morning", st_good_afternoon: "Good afternoon", st_good_evening: "Good evening",
    st_good_night: "Good night", st_its: "It’s", st_oclock: "o’clock",
    st_half_past: "half past", st_quarter_past: "quarter past", st_quarter_to: "quarter to",
    st_past: "{n} past", st_to: "{n} to",
    st_no_events: "No events coming up", st_nothing_next: "Nothing coming up", st_next: "Next",
    st_today: "Today", st_tomorrow: "Tomorrow", st_all_day: "All day", st_now: "now",
    st_in_minutes: "in {n} min", st_in_hours: "in {n} h", st_in_days: "in {n} days",
    st_no_weather: "Weather not available", st_no_forecast: "No forecast yet",
    st_feels: "High {hi}° · Low {lo}°", st_now_playing: "Now playing", st_high: "High", st_low: "Low",
    sw_welcome: "Welcome", sw_here: "Here", sw_yesterday: "Yesterday", sw_tomorrow: "Tomorrow",
    sw_day: "day", sw_days: "days", sw_sleep: "sleep", sw_sleeps: "sleeps", sw_today_bang: "Today!",
    sw_countdown: "Countdown", sw_no_date: "Pick a date", sw_keep: "Keep watching", sw_keep_none: "Nothing to keep watching yet",
    sw_uv: "UV index", sw_air: "Air quality", sw_surf: "Surf", sw_sun: "Sun", sw_loading: "Loading…",
    sw_no_place: "Location not set", sw_no_data: "Not available right now", sw_no_surf: "No surf reports here",
    sw_low: "Low", sw_moderate: "Moderate", sw_high_uv: "High", sw_very_high: "Very high", sw_extreme: "Extreme",
    sw_good: "Good", sw_sensitive: "Sensitive groups", sw_unhealthy: "Unhealthy", sw_very_unhealthy: "Very unhealthy", sw_hazardous: "Hazardous",
    sw_cover_up: "Cover up outside", sw_fine: "Fine to be outside", sw_pm: "PM2.5", sw_wave: "Wave", sw_period: "{n} s apart",
    sw_sunrise: "Sunrise", sw_sunset: "Sunset", sw_daylight: "{h} h {m} min of daylight", sw_words: "Add your words here", sw_art: "Picture",
    sw_no_photos: "Photos will appear here"
  };
  var QUOTES = [
    ["A journey of a thousand miles begins with a single step.", "Lao Tzu"],
    ["The best way out is always through.", "Robert Frost"],
    ["Well done is better than well said.", "Benjamin Franklin"],
    ["Many hands make light work.", ""],
    ["There is no place like home.", "L. Frank Baum"],
    ["Every cloud has a silver lining.", ""],
    ["This too shall pass.", ""]
  ];
  var NUM = ["twelve", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven"];
  var MIN = { 5: "five", 10: "ten", 20: "twenty", 25: "twenty-five" };

  var ICONS = {
    sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/></svg>',
    moon: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>',
    cloud: '<svg viewBox="0 0 24 24"><path d="M17.5 19H8a4 4 0 1 1 .9-7.9A5.5 5.5 0 0 1 19.4 12a3.5 3.5 0 0 1-1.9 7z"/></svg>',
    rain: '<svg viewBox="0 0 24 24"><path d="M17.5 15H8a4 4 0 1 1 .9-7.9A5.5 5.5 0 0 1 19.4 8a3.5 3.5 0 0 1-1.9 7z"/><path d="M9 18l-1 2.5M13 18l-1 2.5M17 18l-1 2.5"/></svg>',
    snow: '<svg viewBox="0 0 24 24"><path d="M17.5 15H8a4 4 0 1 1 .9-7.9A5.5 5.5 0 0 1 19.4 8a3.5 3.5 0 0 1-1.9 7z"/><path d="M9 18.5v.1M13 18.5v.1M17 18.5v.1M11 21v.1M15 21v.1"/></svg>',
    storm: '<svg viewBox="0 0 24 24"><path d="M17.5 15H8a4 4 0 1 1 .9-7.9A5.5 5.5 0 0 1 19.4 8a3.5 3.5 0 0 1-1.9 7z"/><path d="M12.5 15.5 10.5 19h3l-2 3.5"/></svg>'
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function num(v) { return typeof v === "number" && isFinite(v); }
  function obj(v) { return v && typeof v === "object" ? v : {}; }

  // t(ctx, key, vars): the home's word, else the English fallback
  function tr(ctx, key, vars) {
    var s = "";
    try { if (ctx && typeof ctx.t === "function") s = ctx.t(key, vars); } catch (e) { s = ""; }
    if (!s || s === key) s = EN[key] || key;
    if (vars) for (var k in vars) if (vars.hasOwnProperty(k)) s = s.split("{" + k + "}").join(vars[k]);
    return s;
  }
  function nowOf(ctx) { return ctx && ctx.now instanceof Date && !isNaN(ctx.now) ? ctx.now : new Date(); }
  function lang() { return document.documentElement.lang || undefined; }
  function loc(d, o) { try { return d.toLocaleDateString(lang(), o); } catch (e) { return ""; } }
  function c24(ctx) { return !!(ctx && ctx.clock24); }
  function parts(ctx, d) {
    var h = d.getHours(), m = d.getMinutes();
    if (c24(ctx)) return { h: pad(h), m: pad(m), ap: "" };
    return { h: String(h % 12 || 12), m: pad(m), ap: h < 12 ? "am" : "pm" };
  }
  function timeStr(ctx, d) {
    try { if (ctx && typeof ctx.time === "function") { var s = ctx.time(d); if (s) return String(s); } } catch (e) {}
    var p = parts(ctx, d);
    return p.h + ":" + p.m + (p.ap ? " " + p.ap : "");
  }
  function dayStr(ctx, d) {
    try { if (ctx && typeof ctx.day === "function") { var s = ctx.day(d); if (s) return String(s); } } catch (e) {}
    return loc(d, { weekday: "long", day: "numeric", month: "long" });
  }
  function midnight(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
  function daysBetween(a, b) { return Math.round((midnight(b) - midnight(a)) / 86400000); }
  function sizeStyle(opts) { return num(opts.size) ? ' style="font-size:' + (opts.size / 16) + 'rem"' : ""; }
  function unit(w) { return "°"; }
  function temp(v) { return num(v) ? Math.round(v) + "°" : "–"; }

  function icon(ctx, code, isDay) {
    var w = ctx && ctx.weather;
    try { if (w && typeof w.iconFor === "function") { var s = w.iconFor(code, isDay); if (s) return s; } } catch (e) {}
    var c = Number(code);
    if (c >= 95) return ICONS.storm;
    if (c >= 71 && c <= 77 || c === 85 || c === 86) return ICONS.snow;
    if (c >= 51) return ICONS.rain;
    if (c >= 3 || c === 45 || c === 48) return ICONS.cloud;
    return isDay === false ? ICONS.moon : ICONS.sun;
  }

  // set innerHTML only when it changed, and apply the options every widget shares
  function put(el, opts, cls, html) {
    var c = "sw-p-none", on = opts.panel === false || opts.panel === "none";
    if (el.classList) {
      if (on) el.classList.add(c); else el.classList.remove(c);
      var al = ["al-c", "al-r"], i;
      for (i = 0; i < al.length; i++) el.classList.remove(al[i]);
      if (opts.align === "center") el.classList.add("al-c");
      if (opts.align === "right") el.classList.add("al-r");
    }
    if (opts.tint) el.style.setProperty("--tile", opts.tint); else el.style.removeProperty("--tile");
    if (el.style.display === "none") el.style.display = "";
    if (el.__h !== html) { el.__h = html; el.innerHTML = html; }
  }
  function hide(el) { if (el.style) el.style.display = "none"; el.__h = null; }

  // render wrapper: never throws, accepts a missing ctx or opts
  function mk(fn, tick) {
    var w = {
      render: function (el, ctx, opts) {
        try { fn(el, obj(ctx), obj(opts)); } catch (e) { try { el.innerHTML = ""; el.__h = null; } catch (e2) {} }
      }
    };
    if (tick) w.tick = tick;
    return w;
  }

  function wrapIn(cls, opts, inner) { return '<div class="in ' + cls + '"' + sizeStyle(opts) + ">" + inner + "</div>"; }

  // ---------- clocks ----------
  function clockBig(el, ctx, opts) {
    var d = nowOf(ctx), p = parts(ctx, d), h = '<div class="tm"><span>' + p.h + '</span><i>:</i><span>' + p.m + "</span>";
    if (opts.seconds) h += '<i class="sc">' + pad(d.getSeconds()) + "</i>";
    else if (p.ap && opts.ampm !== false) h += '<em class="ap">' + p.ap + "</em>";
    h += "</div>";
    if (opts.date !== false) h += '<div class="dt">' + esc(dayStr(ctx, d)) + "</div>";
    put(el, opts, "", wrapIn("c-big" + (/^[a-z]+$/.test(opts.face || "") ? " cf-" + opts.face : "") + (opts.big ? " big" : "") + (opts.night ? " nf" : ""), opts, h));
  }

  function flipCard(ch) { return '<b class="fc"><u>' + ch + "</u><s>" + ch + "</s></b>"; }
  function clockFlip(el, ctx, opts) {
    var d = nowOf(ctx), p = parts(ctx, d);
    var h = '<div class="fl">' + flipCard(p.h.length < 2 ? "0" : p.h.charAt(0)) + flipCard(p.h.charAt(p.h.length - 1));
    h += '<span class="gap"></span>' + flipCard(p.m.charAt(0)) + flipCard(p.m.charAt(1)) + "</div>";
    if (p.ap) h += '<div class="fap">' + p.ap + "</div>";
    if (p.h.length < 2) h = h.replace('<b class="fc"><u>0</u><s>0</s></b>', '<b class="fc off"><u>&nbsp;</u><s>&nbsp;</s></b>');
    put(el, opts, "", wrapIn("c-flip", opts, h));
  }

  function hand(a, len, w, cls, tail) {
    var r = a * Math.PI / 180, x = Math.sin(r), y = -Math.cos(r);
    return '<line class="' + cls + '" x1="' + (100 - x * tail).toFixed(2) + '" y1="' + (100 - y * tail).toFixed(2) +
      '" x2="' + (100 + x * len).toFixed(2) + '" y2="' + (100 + y * len).toFixed(2) + '" stroke-width="' + w + '"/>';
  }
  function clockAnalog(el, ctx, opts) {
    var d = nowOf(ctx), s = d.getSeconds(), m = d.getMinutes() + s / 60, h = (d.getHours() % 12) + m / 60;
    var svg = '<svg viewBox="0 0 200 200" preserveAspectRatio="xMidYMid meet" class="an">';
    svg += '<circle class="face" cx="100" cy="100" r="96"/>';
    for (var i = 0; i < 12; i++) {
      var r = i * 30 * Math.PI / 180, q = i % 3 === 0, r1 = q ? 78 : 84, r2 = 90;
      svg += '<line class="tk' + (q ? " q" : "") + '" x1="' + (100 + Math.sin(r) * r1).toFixed(2) + '" y1="' + (100 - Math.cos(r) * r1).toFixed(2) +
        '" x2="' + (100 + Math.sin(r) * r2).toFixed(2) + '" y2="' + (100 - Math.cos(r) * r2).toFixed(2) + '"/>';
    }
    svg += hand(h * 30, 50, 6, "hh", 8) + hand(m * 6, 76, 4, "mh", 10);
    if (opts.seconds) svg += hand(s * 6, 82, 1.8, "sh", 16);
    svg += '<circle class="pin" cx="100" cy="100" r="' + (opts.seconds ? 5 : 6) + '"/></svg>';
    put(el, opts, "", '<div class="in c-an">' + svg + "</div>");
  }

  function clockWord(el, ctx, opts) {
    var d = nowOf(ctx), h = d.getHours(), m = Math.round(d.getMinutes() / 5) * 5, a, b;
    if (m === 60) { m = 0; h += 1; }
    var pre = "", hr = NUM[(m > 30 ? h + 1 : h) % 12];
    if (m === 0) { a = hr; b = tr(ctx, "st_oclock"); }
    else {
      b = hr;
      if (m === 30) a = tr(ctx, "st_half_past");
      else if (m === 15) a = tr(ctx, "st_quarter_past");
      else if (m === 45) a = tr(ctx, "st_quarter_to");
      else if (m < 30) a = tr(ctx, "st_past", { n: MIN[m] });
      else a = tr(ctx, "st_to", { n: MIN[60 - m] });
    }
    var html = '<div class="lbl">' + esc(tr(ctx, "st_its")) + '</div><div class="a">' + esc(a) + '</div><div class="b">' + esc(b) + "</div>";
    put(el, opts, "", wrapIn("c-word", opts, html));
  }

  // ---------- date and greeting ----------
  function dateW(el, ctx, opts) {
    var d = nowOf(ctx), html;
    if (opts.stacked) {
      html = '<div class="wd">' + esc(loc(d, { weekday: "long" })) + '</div><div class="dm">' +
        esc(loc(d, { day: "numeric", month: "long" })) + "</div>";
    } else html = '<div class="wd one">' + esc(dayStr(ctx, d)) + "</div>";
    put(el, opts, "", wrapIn("c-date", opts, html));
  }
  function greeting(el, ctx, opts) {
    var h = nowOf(ctx).getHours();
    var k = h < 5 ? "st_good_night" : h < 12 ? "st_good_morning" : h < 18 ? "st_good_afternoon" : "st_good_evening";
    var name = ctx.person && ctx.person.name ? String(ctx.person.name) : "";
    var html = '<div class="g">' + esc(tr(ctx, k)) + (name ? "," : "") + "</div>" + (name ? '<div class="n">' + esc(name) + "</div>" : "");
    put(el, opts, "", wrapIn("c-greet", opts, html));
  }

  // ---------- weather ----------
  function weatherNow(el, ctx, opts) {
    var w = ctx.weather, html;
    if (opts.line) {
      var d0 = w && w.daily && w.daily[0] && num(w.daily[0].hi) ? w.daily[0] : null, bits = [];
      if (w && w.text) bits.push(esc(w.text));
      if (d0) bits.push(esc(tr(ctx, "st_high")) + " " + Math.round(d0.hi) + "° " + esc(tr(ctx, "st_low")) + " " + Math.round(d0.lo) + "°");
      if (w && w.place) bits.push(esc(w.place));
      html = '<div class="wl"><span class="ic' + (w && num(w.temp) ? "" : " dim") + '">' + icon(ctx, w ? w.code : 3, w ? w.is_day : true) + '</span><span class="tp">' +
        temp(w && w.temp) + '</span><span class="tx">' + (w && num(w.temp) ? bits.join(" · ") : esc(tr(ctx, "st_no_weather"))) + "</span></div>";
      put(el, opts, "", wrapIn("c-wn line", opts, html));
      return;
    }
    if (!w || !num(w.temp)) {
      html = '<div class="wn"><span class="ic dim">' + icon(ctx, 3, true) + '</span><span class="tp">–</span></div><div class="tx">' +
        esc(tr(ctx, "st_no_weather")) + "</div>";
    } else {
      var cur = w.daily && w.daily[0] && num(w.daily[0].hi) ? w.daily[0] : null;
      html = '<div class="wn"><span class="ic">' + icon(ctx, w.code, w.is_day) + '</span><span class="tp">' + temp(w.temp) + "</span></div>" +
        (w.text ? '<div class="tx">' + esc(w.text) + "</div>" : "") +
        (cur && opts.range !== false ? '<div class="hl">' + esc(tr(ctx, "st_feels", { hi: Math.round(cur.hi), lo: Math.round(cur.lo) })) + "</div>" : "") +
        (w.place ? '<div class="lbl">' + esc(w.place) + "</div>" : "");
    }
    put(el, opts, "", wrapIn("c-wn", opts, html));
  }
  function hourLabel(ctx, ms) {
    var d = new Date(ms), h = d.getHours();
    return c24(ctx) ? pad(h) : (h % 12 || 12) + '<small>' + (h < 12 ? "am" : "pm") + "</small>";
  }
  function weatherHourly(el, ctx, opts) {
    var w = ctx.weather, hs = w && w.hourly && w.hourly.length ? w.hourly : null, html;
    if (!hs) html = '<div class="empty">' + esc(tr(ctx, "st_no_forecast")) + "</div>";
    else {
      var n = Math.max(3, Math.min(12, opts.count || 8)), step = opts.every || 1, out = "";
      for (var i = 0, k = 0; i < hs.length && k < n; i += step, k++) {
        var x = hs[i];
        out += '<div class="hc"><span class="hr">' + (num(x.t) ? hourLabel(ctx, x.t) : "") + '</span><span class="ic">' +
          icon(ctx, x.code, x.is_day) + '</span><span class="tp">' + temp(x.temp) + "</span></div>";
      }
      html = '<div class="hrow">' + out + "</div>";
    }
    put(el, opts, "", wrapIn("c-wh", opts, html));
  }
  function weatherWeek(el, ctx, opts) {
    var w = ctx.weather, ds = w && w.daily && w.daily.length ? w.daily : null, html;
    if (!ds) html = '<div class="empty">' + esc(tr(ctx, "st_no_forecast")) + "</div>";
    else {
      var n = Math.max(3, Math.min(7, opts.count || 7)), lo = 1e9, hi = -1e9, i, x;
      ds = ds.slice(0, n);
      for (i = 0; i < ds.length; i++) {
        if (num(ds[i].lo)) lo = Math.min(lo, ds[i].lo);
        if (num(ds[i].hi)) hi = Math.max(hi, ds[i].hi);
      }
      var span = hi > lo ? hi - lo : 1, out = "", now = nowOf(ctx);
      for (i = 0; i < ds.length; i++) {
        x = ds[i];
        var nm = !num(x.t) ? "" : i === 0 && opts.today !== false && opts.layout !== "col" ? tr(ctx, "st_today") : loc(new Date(x.t), { weekday: "short" });
        var l = (num(x.lo) ? (x.lo - lo) / span : 0) * 100, r = (num(x.hi) ? (x.hi - lo) / span : 1) * 100;
        out += '<div class="dc"><span class="dn">' + esc(nm) + '</span><span class="ic">' + icon(ctx, x.code, true) + '</span>' +
          '<span class="lo">' + temp(x.lo) + '</span><span class="rng"><b style="left:' + l.toFixed(1) + "%;right:" + (100 - r).toFixed(1) +
          '%"></b></span><span class="hi">' + temp(x.hi) + "</span></div>";
      }
      html = '<div class="wk' + (opts.layout === "col" ? " col" : "") + '">' + out + "</div>";
    }
    put(el, opts, "", wrapIn("c-wk", opts, html));
  }

  // ---------- calendar ----------
  function evAllDay(e) { return !!(e.d === true || e.allDay || e.allday || e.ad); }
  function lastDay(e) { return num(e.e) && e.e > e.t ? new Date(e.e - 1) : null; }
  function isRun(e) { var l = lastDay(e); return !!l && daysBetween(new Date(e.t), l) >= 1; }
  function runText(e) {
    var a = new Date(e.t), b = lastDay(e), same = a.getMonth() === b.getMonth();
    return loc(a, same ? { weekday: "long", day: "numeric" } : { weekday: "long", day: "numeric", month: "long" }) + " – " +
      loc(b, { weekday: "long", day: "numeric", month: "long" });
  }
  function dayLabel(ctx, t, now) {
    var n = daysBetween(now, new Date(t));
    if (n <= 0) return tr(ctx, "st_today");
    if (n === 1) return tr(ctx, "st_tomorrow");
    if (n < 7) return loc(new Date(t), { weekday: "short" });
    return loc(new Date(t), { day: "numeric", month: "short" });
  }
  function agenda(el, ctx, opts) {
    var ev = ctx.calendar && ctx.calendar.length ? ctx.calendar : null, html;
    var now = nowOf(ctx);
    if (!ev) html = '<div class="empty">' + esc(tr(ctx, "st_no_events")) + "</div>";
    else {
      // the home already chose how many (Home settings, Calendar: that many of each calendar); a
      // style's own count only applies to the demo data, which has no such choice behind it
      var max = demoOn() ? Math.max(1, Math.min(5, opts.count || 4)) : 15, list = ev.slice(0, max), i, order = [], by = {};
      for (i = 0; i < list.length; i++) {
        var nm = obj(list[i]).n ? String(list[i].n) : "";
        if (opts.groups === false) nm = "";
        if (!by.hasOwnProperty("k" + nm)) { by["k" + nm] = []; order.push(nm); }
        by["k" + nm].push(list[i]);
      }
      // two or three calendars in a wide tile: one column each, side by side, so five of each stay readable
      var bx = box(el), cols = order.length >= 2 && order.length <= 3 && bx.ok && bx.w > bx.h * 1.8 && bx.w / order.length > 14;
      var out = "";
      for (var g = 0; g < order.length; g++) {
        var rows = by["k" + order[g]];
        if (cols) out += (g ? "</div>" : "") + '<div class="agc">';
        if (order[g]) out += '<div class="gh">' + esc(order[g]) + "</div>";
        for (i = 0; i < rows.length; i++) {
          var e = obj(rows[i]), when = "";
          if (num(e.t)) {
            if (!evAllDay(e)) when = timeStr(ctx, new Date(e.t));
            else when = isRun(e) ? "– " + loc(lastDay(e), { weekday: "short" }) : tr(ctx, "st_all_day");
          }
          out += '<div class="ar"><span class="dy">' + esc(num(e.t) ? dayLabel(ctx, e.t, now) : "") + '</span><span class="ti">' +
            esc(when) + '</span><span class="tt">' + esc(e.title || "") + "</span></div>";
        }
      }
      if (cols) out += "</div>";
      html = '<div class="ag' + (cols ? " cols c" + order.length : "") + '">' + out + "</div>";
    }
    put(el, opts, "", wrapIn("c-ag", opts, html));
    if (ev) shrinkToFit(el, opts);
    // drawn before the tile had its size (on the TV the first draw can come before layout): the
    // columns and the fit were skipped, so draw once more when it has one
    if (ev && !box(el).ok) { el.__agTry = (el.__agTry || 0) + 1; if (el.__agTry < 20) setTimeout(redrawer(el, agenda, ctx, opts), 250); }
    else el.__agTry = 0;
  }
  // A style sizes its calendar for three events. More than that: the words get a little smaller (never
  // below 80% of the style's size, so they stay readable from the sofa), then whatever still does not
  // fit is left out - the last of the longest calendar first, so every calendar keeps its soonest.
  function shrinkToFit(el, opts) {
    var inn = el.querySelector && el.querySelector(".in"), b = box(el);
    if (!inn || !b.ok) return;
    var rh = b.h * b.root, s0 = parseFloat(inn.style.fontSize) || (num(opts.size) ? opts.size / 16 : 1.5), s = s0, n = 0;
    var over = function () { return inn.offsetHeight > rh + 1 || el.scrollHeight > el.clientHeight + 1; };
    while (over() && s > s0 * 0.8 && n++ < 10) { s = Math.round(s * 0.95 * 100) / 100; inn.style.fontSize = s + "rem"; }
    n = 0;
    while (over() && n++ < 40) {
      var groups = inn.querySelectorAll(".agc").length ? inn.querySelectorAll(".agc") : [inn.querySelector(".ag")], best = null, most = 1;
      // in columns the tallest column decides; in one list, the calendar with the most rows gives one up
      var heads = inn.querySelectorAll(".gh"), runs = [];
      if (inn.querySelectorAll(".agc").length) for (var c = 0; c < groups.length; c++) runs.push(groups[c].querySelectorAll(".ar"));
      else if (heads.length) for (var h = 0; h < heads.length; h++) { var r = [], x = heads[h].nextElementSibling; while (x && x.className === "ar") { r.push(x); x = x.nextElementSibling; } runs.push(r); }
      else runs.push(inn.querySelectorAll(".ar"));
      for (var k = 0; k < runs.length; k++) if (runs[k].length > most || (runs[k].length === most && best && inn.querySelectorAll(".agc").length && runs[k][0].parentNode.offsetHeight > best[0].parentNode.offsetHeight)) { most = runs[k].length; best = runs[k]; }
      if (!best) break;   // one row each: nothing more to give up
      var last = best[best.length - 1]; last.parentNode.removeChild(last);
    }
  }
  function nextEvent(el, ctx, opts) {
    var e = ctx.calendar && ctx.calendar.length ? obj(ctx.calendar[0]) : null, html;
    var lab = '<div class="lbl">' + esc(tr(ctx, "st_next")) + "</div>";
    if (!e || !num(e.t)) html = lab + '<div class="empty">' + esc(tr(ctx, "st_nothing_next")) + "</div>";
    else {
      var now = nowOf(ctx), diff = e.t - now.getTime(), cd, ad = evAllDay(e);
      var days = daysBetween(now, new Date(e.t));
      if (ad) {
        if (days <= 0) cd = tr(ctx, "st_today");
        else if (days === 1) cd = tr(ctx, "st_tomorrow");
        else cd = tr(ctx, "st_in_days", { n: days });
      } else if (diff < 60000 && diff > -3600000) cd = tr(ctx, "st_now");
      else if (days === 0 && diff < 3600000) cd = tr(ctx, "st_in_minutes", { n: Math.max(1, Math.round(diff / 60000)) });
      else if (days === 0) cd = tr(ctx, "st_in_hours", { n: Math.max(1, Math.round(diff / 3600000)) });
      else if (days <= 0) cd = tr(ctx, "st_today");
      else if (days === 1) cd = tr(ctx, "st_tomorrow");
      else cd = tr(ctx, "st_in_days", { n: days });
      var sub = ad ? (isRun(e) ? runText(e) : dayStr(ctx, new Date(e.t))) : dayLabel(ctx, e.t, now) + " · " + timeStr(ctx, new Date(e.t));
      html = lab + '<div class="cd">' + esc(cd) + '</div><div class="tt">' + esc(e.title || "") + '</div><div class="wh">' + esc(sub) + "</div>";
    }
    put(el, opts, "", wrapIn("c-next", opts, html));
  }

  // ---------- message, music, photo ----------
  function message(el, ctx, opts) {
    var m = ctx.motd, row = !!opts.row;
    if (!m || !m.text) { hide(el); return; }
    var from = m.from && opts.from !== false ? esc(m.from) : "";
    var html = row
      ? '<div class="q">' + esc(m.text) + (from ? ' <span class="fr">— ' + from + "</span>" : "") + "</div>"
      : '<div class="q">' + esc(m.text) + "</div>" + (from ? '<div class="fr">— ' + from + "</div>" : "");
    if (el.classList) el.classList.toggle("sw-row", row);
    put(el, opts, "", wrapIn("c-msg" + (row ? " c-row" : ""), opts, html));
    if (row) fitRow(el, opts);
  }
  // The row shows the whole message: the words step down in size until they fit, never cut off
  function fitRow(el, opts) {
    var inn = el.querySelector(".in");
    if (!inn || !el.clientHeight) return;
    var cs = getComputedStyle(el), room = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    var base = num(opts.size) ? opts.size : 24, s = base;
    inn.style.fontSize = s / 16 + "rem";
    while (inn.offsetHeight > room + 1 && s > base * 0.5) {
      s = Math.round(s * 0.92 * 10) / 10;
      inn.style.fontSize = s / 16 + "rem";
    }
  }
  function nowPlaying(el, ctx, opts) {
    var m = ctx.music;
    if (!m || !m.title || m.playing === false) { hide(el); return; }
    var html = '<div class="np"><div class="cv" title="' + esc(m.cover || "") + '"></div><div class="mt"><div class="lbl">' + esc(tr(ctx, "st_now_playing")) +
      (m.playing ? '<span class="eq"><i></i><i></i><i></i></span>' : "") + '</div><div class="tt">' + esc(m.title) + "</div>" +
      (m.artist ? '<div class="ar">' + esc(m.artist) + "</div>" : "") + "</div></div>";
    put(el, opts, "", wrapIn("c-np", opts, html));
    var cv = el.querySelector(".cv");
    if (cv && m.cover) {
      var img = new Image();
      img.onload = function () { cv.style.backgroundImage = 'url("' + String(m.cover).replace(/"/g, "%22") + '")'; cv.className = "cv on"; };
      img.src = m.cover;
    }
  }
  function photo(el, ctx, opts) {
    var src = opts.src || ctx.photo || "";
    var html = '<div class="ph' + (opts.frame === "mat" ? " mat" : "") + '"><div class="pi"></div></div>';
    put(el, opts, "", html);
    el.__p = src;
    var pi = el.querySelector(".pi");
    if (pi && !src) { pi.__s = ""; pi.style.backgroundImage = ""; }
    if (pi && src) {
      if (pi.__s !== src) {
        pi.__s = src;
        pi.style.backgroundImage = 'url("' + String(src).replace(/"/g, "%22") + '")';
      }
      if (opts.pos) pi.style.backgroundPosition = opts.pos;
    }
  }

  // =====================================================================================
  // Gallery-pack widgets (docs/GALLERY-PACKS.md). All display only. Type is scaled to the box:
  // box() reads the tile in rem, scaleTo() sets the font size on .in, everything inside is in em.
  // =====================================================================================
  function box(el) {
    var root = 16, w = 0, h = 0;
    try {
      root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      var cs = getComputedStyle(el);
      w = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      h = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    } catch (e) {}
    if (!(w > 0) || !(h > 0)) return { w: 36, h: 14, root: root, ok: false };
    return { w: w / root, h: h / root, root: root, ok: true };
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function scaleTo(el, opts, rem) {
    var inn = el.querySelector && el.querySelector(".in");
    if (inn) inn.style.fontSize = (num(opts.size) ? opts.size / 16 : (isFinite(rem) && rem > 0 ? rem : 1.5)) + "rem";
    return inn;
  }
  // start at base (rem) and step down until the words fit the tile, never below min
  function fitText(el, opts, base, min) {
    var inn = scaleTo(el, opts, base), b = box(el);
    if (!inn || !b.ok || num(opts.size)) return;
    var s = base, n = 0, rh = b.h * b.root, rw = b.w * b.root;
    while ((inn.offsetHeight > rh + 1 || inn.scrollWidth > rw + 1) && s > min && n++ < 40) {
      s = Math.round(s * 0.93 * 100) / 100;
      inn.style.fontSize = s + "rem";
    }
  }
  function alive(el) { return !!el && el.isConnected !== false; }
  function redrawer(el, fn, ctx, opts) { return function () { if (alive(el)) { try { fn(el, ctx, opts); } catch (e) {} } }; }
  function demoOn() {
    var d = window.HearthWidgetData;
    return !!((d && d.mock) || /[?&]mock=1/.test(String(location.search || "")));
  }

  // ----- keyless Open-Meteo, with a small in-memory cache and a localStorage one for town lookups -----
  var CACHE = {}, GEO = {}, TTL = 40 * 60000;
  function getJSON(url, cb) {
    var x = new XMLHttpRequest();
    x.open("GET", url, true);
    x.timeout = 12000;
    x.onload = function () {
      var j = null;
      try { j = x.status >= 200 && x.status < 300 ? JSON.parse(x.responseText) : null; } catch (e) { j = null; }
      cb(j);
    };
    x.onerror = x.ontimeout = function () { cb(null); };
    try { x.send(); } catch (e) { cb(null); }
  }
  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  // where the weather widget is: coordinates on ctx if the home gives them, else look the place name up once
  function where(ctx, redraw) {
    var w = obj(ctx.weather), lat = num(w.lat) ? w.lat : num(ctx.lat) ? ctx.lat : null, lon = num(w.lon) ? w.lon : num(ctx.lon) ? ctx.lon : null;
    var pl = obj(ctx.place);
    if (lat == null && num(pl.lat) && num(pl.lon)) { lat = pl.lat; lon = pl.lon; }
    if (lat != null && lon != null) return { lat: lat, lon: lon };
    var name = String(w.place || (typeof ctx.place === "string" ? ctx.place : "") || "").split(",")[0].replace(/^\s+|\s+$/g, "");
    if (!name) return null;
    var g = GEO[name];
    if (g === undefined) {
      var saved = lsGet("hearth.geo." + name);
      if (saved && num(saved.lat) && num(saved.lon)) g = GEO[name] = saved;
    }
    if (g && g.lat != null) return g;
    if (g === false) return null;
    if (!g) {
      GEO[name] = { busy: [redraw] };
      getJSON("https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=" + encodeURIComponent(name), function (j) {
        var r = j && j.results && j.results[0], cbs = GEO[name].busy || [];
        if (r && num(r.latitude) && num(r.longitude)) { GEO[name] = { lat: r.latitude, lon: r.longitude }; lsSet("hearth.geo." + name, GEO[name]); }
        else GEO[name] = false;
        for (var i = 0; i < cbs.length; i++) try { cbs[i](); } catch (e) {}
      });
    } else if (g.busy && redraw && g.busy.indexOf(redraw) < 0) g.busy.push(redraw);
    return undefined;
  }
  var DEMO = {
    aq: { current: { uv_index: 6.4, us_aqi: 38, pm2_5: 7.2, pm10: 14 } },
    marine: { current: { wave_height: 1.4, wave_period: 9, wave_direction: 135 },
      hourly: { time: [], wave_height: [1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.6, 1.5, 1.4, 1.3, 1.2, 1.1, 1.0, 1.0, 1.1, 1.2, 1.3, 1.4, 1.4, 1.3, 1.2, 1.1, 1.0, 0.9] } },
    sun: { daily: { sunrise: ["T05:42"], sunset: ["T19:58"] }, utc_offset_seconds: null }
  };
  // returns {s: "load" | "none" | "err" | "ok", d: data}; fetches in the background and calls redraw when it lands
  function remote(kind, ctx, redraw) {
    if (window.HearthWidgetData && window.HearthWidgetData.mock) return { s: "ok", d: DEMO[kind], demo: true };
    var p = where(ctx, redraw);
    if (p === undefined) return { s: "load" };
    if (!p) return { s: "none" };
    var lat = Math.round(p.lat * 100) / 100, lon = Math.round(p.lon * 100) / 100, url, extra = "";
    if (kind === "sun") extra = ":" + nowOf(ctx).getDate();
    var key = kind + ":" + lat + "," + lon + extra, rec = CACHE[key], t = Date.now();
    if (rec && rec.ok && t - rec.t < TTL) return { s: "ok", d: rec.d };
    if (rec && !rec.ok && !rec.busy && t - rec.t < 5 * 60000) return demoOn() ? { s: "ok", d: DEMO[kind], demo: true } : { s: "err" };
    if (!rec || !rec.busy) {
      if (kind === "aq") url = "https://air-quality-api.open-meteo.com/v1/air-quality?latitude=" + lat + "&longitude=" + lon + "&current=us_aqi,pm2_5,pm10,uv_index&timezone=auto";
      else if (kind === "marine") url = "https://marine-api.open-meteo.com/v1/marine?latitude=" + lat + "&longitude=" + lon + "&current=wave_height,wave_period,wave_direction&hourly=wave_height&forecast_days=2&timezone=auto";
      else url = "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon + "&daily=sunrise,sunset&forecast_days=1&timezone=auto";
      var keep = rec && rec.ok ? rec : null;
      CACHE[key] = { busy: true, t: keep ? keep.t : 0, ok: !!keep, d: keep ? keep.d : null, cbs: [redraw] };
      getJSON(url, function (j) {
        var cbs = CACHE[key].cbs || [];
        CACHE[key] = j && !j.error ? { ok: true, t: Date.now(), d: j } : { ok: false, t: Date.now(), d: keep ? keep.d : null };
        if (keep && !CACHE[key].ok) CACHE[key] = { ok: true, t: Date.now() - TTL + 5 * 60000, d: keep.d };
        for (var i = 0; i < cbs.length; i++) try { cbs[i](); } catch (e) {}
      });
    } else if (redraw && rec.cbs && rec.cbs.indexOf(redraw) < 0) rec.cbs.push(redraw);
    if (rec && rec.d) return { s: "ok", d: rec.d };
    return { s: "load" };
  }
  function calmNote(el, ctx, opts, cls, key, label) {
    var html = (label ? '<div class="lbl">' + esc(label) + "</div>" : "") + '<div class="empty nt">' + esc(tr(ctx, key)) + "</div>";
    put(el, opts, "", wrapIn(cls, opts, html));
    var b = box(el);
    scaleTo(el, opts, clamp(Math.min(b.h / 3.2, b.w / 12), 0.8, 1.8));
  }

  // ---------- big-temp ----------
  function bigTemp(el, ctx, opts) {
    var w = ctx.weather, ok = w && num(w.temp), b = box(el);
    var html = '<div class="row"><span class="tp">' + (ok ? Math.round(w.temp) + "°" : "–") + '</span><span class="ic' + (ok ? "" : " dim") + '">' +
      icon(ctx, ok ? w.code : 3, ok ? w.is_day : true) + "</span></div>";
    var sub = ok ? [w.text, opts.place !== false ? w.place : ""].filter(Boolean).join(" · ") : tr(ctx, "st_no_weather");
    if (sub) html += '<div class="tx">' + esc(sub) + "</div>";
    put(el, opts, "", wrapIn("c-bt", opts, html));
    scaleTo(el, opts, clamp(Math.min(b.h / 1.45, b.w / 2.55), 1.6, 20));
  }

  // ---------- world-clocks ----------
  var DEF_ZONES = ["local", "Europe/London", "America/New_York", "Asia/Tokyo"];
  function zoneName(z) {
    var s = String(z || "").split("/").pop().replace(/_/g, " ");
    return s || "";
  }
  function zoneTime(ctx, d, tz) {
    var o = { hour: c24(ctx) ? "2-digit" : "numeric", minute: "2-digit", hour12: !c24(ctx) };
    if (tz) o.timeZone = tz;
    var s = "";
    try { s = d.toLocaleTimeString(lang(), o); } catch (e) { try { s = d.toLocaleTimeString(undefined, o); } catch (e2) { s = ""; } }
    if (!s) return null;
    var m = /^(.*?)\s*([ap]\.?\s?m\.?)$/i.exec(s);
    return m ? { t: m[1], ap: m[2].replace(/[.\s]/g, "").toLowerCase() } : { t: s, ap: "" };
  }
  function ymd(d, tz) {
    try { return d.toLocaleDateString("en-CA", tz ? { timeZone: tz } : undefined); } catch (e) { return ""; }
  }
  function worldClocks(el, ctx, opts) {
    var d = nowOf(ctx), zs = Array.isArray(opts.zones) && opts.zones.length ? opts.zones : DEF_ZONES, rows = [], i, z, tz, label;
    var bx = box(el), cap = clamp(opts.count || 4, 2, 4);
    if (bx.ok && (bx.w < 24 && bx.h < 12)) cap = 2;      // a small tile shows fewer cities, bigger
    else if (bx.ok && bx.w < 34 && bx.h < 12) cap = Math.min(cap, 3);
    var localName = ctx.weather && ctx.weather.place ? String(ctx.weather.place) : tr(ctx, "sw_here");
    for (i = 0; i < zs.length && rows.length < cap; i++) {
      z = zs[i];
      tz = typeof z === "string" ? z : obj(z).tz || obj(z).zone || "";
      label = typeof z === "object" && z && z.label ? String(z.label) : "";
      if (tz === "local" || tz === "") { tz = ""; label = label || localName; }
      else label = label || zoneName(tz);
      var tp = zoneTime(ctx, d, tz);
      if (!tp) continue;
      var dd = ymd(d, tz), ld = ymd(d, ""), note = "";
      if (tz && dd && ld && dd !== ld) note = dd > ld ? tr(ctx, "sw_tomorrow") : tr(ctx, "sw_yesterday");
      rows.push('<div class="wc' + (tz ? "" : " here") + '"><span class="cn">' + esc(label) + (note ? '<em>' + esc(note) + "</em>" : "") +
        '</span><span class="ct">' + esc(tp.t) + (tp.ap ? "<small>" + tp.ap + "</small>" : "") + "</span></div>");
    }
    var b = box(el), n = Math.max(1, rows.length), wide = b.w >= b.h * 1.7 && n > 1;
    put(el, opts, "", wrapIn("c-wc " + (wide ? "cols" : "rows"), opts, '<div class="wcs">' + rows.join("") + "</div>"));
    var fs = wide ? Math.min(b.h / 2.6, b.w / (n * 3.4)) : Math.min(b.h / (n * 1.55), b.w / 7.4);
    scaleTo(el, opts, clamp(fs, 0.9, 6));
  }

  // ---------- month ----------
  function monthW(el, ctx, opts) {
    var d = nowOf(ctx), y = d.getFullYear(), m = d.getMonth(), today = d.getDate();
    var start = opts.start === 0 || opts.start === "sun" ? 0 : 1;
    var first = new Date(y, m, 1), dim = new Date(y, m + 1, 0).getDate();
    var lead = (first.getDay() - start + 7) % 7, weeks = Math.ceil((lead + dim) / 7), i, ev = {}, list = ctx.calendar || [];
    var from = new Date(y, m, 1).getTime(), to = new Date(y, m + 1, 1).getTime();
    for (i = 0; i < list.length; i++) {
      var e = obj(list[i]);
      if (!num(e.t)) continue;
      var last = num(e.e) && e.e > e.t ? e.e - 1 : e.t, k = 0;
      for (var t = midnight(new Date(e.t)); t <= last && k < 31; k++) {
        var dt = new Date(t);
        if (t >= from && t < to) ev[dt.getDate()] = 1;
        t = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + 1).getTime();
      }
    }
    var wd = "";
    for (i = 0; i < 7; i++) wd += "<span>" + esc(loc(new Date(2023, 0, 1 + (start + i) % 7), { weekday: "narrow" })) + "</span>";
    var cells = "";
    for (i = 0; i < lead; i++) cells += "<span></span>";
    for (i = 1; i <= dim; i++) cells += '<span class="d' + (i === today ? " today" : "") + (ev[i] ? " ev" : "") + '"><b>' + i + "</b>" + (ev[i] ? "<i></i>" : "") + "</span>";
    var html = '<div class="mh">' + esc(loc(d, { month: "long" })) + "<span>" + y + '</span></div><div class="mw">' + wd + '</div><div class="mg">' + cells + "</div>";
    var b = box(el);
    put(el, opts, "", wrapIn("c-mo", opts, html));
    scaleTo(el, opts, clamp(Math.min(b.h / (weeks * 1.95 + 3.3), b.w / 13.6), 0.7, 3));
  }

  // ---------- slideshow ----------
  var SS = [];
  function photoList(ctx, opts) {
    var src = Array.isArray(opts.photos) && opts.photos.length ? opts.photos : Array.isArray(ctx.photos) && ctx.photos.length ? ctx.photos : (ctx.photo ? [ctx.photo] : []);
    var out = [], i, p;
    for (i = 0; i < src.length; i++) {
      p = src[i];
      if (p && typeof p === "object") p = p.src || p.url || "";
      if (typeof p === "string" && p) out.push(p);
    }
    return out;
  }
  function ssStop(el) {
    var st = el.__ss;
    if (!st) return;
    clearTimeout(st.timer); clearTimeout(st.off);
    document.removeEventListener("visibilitychange", st.vis);
    el.__ss = null;
  }
  function slideshow(el, ctx, opts) {
    var list = photoList(ctx, opts), secs = clamp(Number(opts.secs) || 12, 3, 600), kb = !!opts.kenburns && !ctx.lighter;
    var st = el.__ss;
    if (st && alive(el) && el.firstChild === st.root && st.secs === secs && st.kb === kb && st.lighter === !!ctx.lighter) {
      var same = st.list.join("|") === list.join("|");
      st.list = list;
      if (!list.length) { ssStop(el); put(el, opts, "", ""); }
      else if (!same && list.length === 1 && st.shown !== list[0]) st.show(list[0]);
      else if (!same && list.indexOf(st.shown) < 0 && st.list.length > 1) st.next();
      else if (st.paused && !document.hidden) st.resume();
      return;
    }
    ssStop(el);
    el.classList.remove("sw-p-none");
    if (!list.length) { el.innerHTML = ""; el.__h = null; put(el, opts, "", '<div class="ss ss-empty"><span>' + esc(tr(ctx, "sw_no_photos")) + "</span></div>"); return; }
    var root = document.createElement("div"), a = document.createElement("img"), c = document.createElement("img");
    root.className = "ss" + (ctx.lighter ? " lt" : "");
    a.alt = c.alt = ""; a.className = c.className = "si";
    root.appendChild(a); root.appendChild(c);
    el.innerHTML = ""; el.__h = "ss"; el.appendChild(root);
    st = el.__ss = { root: root, list: list, secs: secs, kb: kb, lighter: !!ctx.lighter, a: a, c: c, i: -1, shown: "", timer: 0, off: 0, paused: false };
    function sched() {
      clearTimeout(st.timer);
      if (st.list.length < 2) return;
      st.timer = setTimeout(st.next, secs * 1000);
    }
    st.show = function (src) {
      var inn = st.a.className.indexOf(" on") >= 0 ? st.c : st.a, out = inn === st.a ? st.c : st.a;
      inn.onload = function () {
        inn.onload = inn.onerror = null;
        inn.className = "si on" + (kb ? " kb" : "");
        if (kb) inn.style.animationDuration = (secs + 3) + "s";
        out.className = "si" + (out.className.indexOf("kb") >= 0 ? " kb" : "");
        clearTimeout(st.off);
        st.off = setTimeout(function () { out.className = "si"; }, 1800);
        st.shown = src;
      };
      inn.onerror = function () { inn.onload = inn.onerror = null; if (st.list.length > 1) { st.show.fail = (st.show.fail || 0) + 1; if (st.show.fail < st.list.length) st.next(true); } };
      inn.className = "si";
      inn.src = src;
    };
    st.next = function (quick) {
      if (!alive(el)) { ssStop(el); return; }
      if (document.hidden) { st.paused = true; clearTimeout(st.timer); return; }
      st.i = (st.i + 1) % st.list.length;
      st.show(st.list[st.i]);
      if (!quick) sched(); else sched();
    };
    st.resume = function () { st.paused = false; sched(); };
    st.vis = function () {
      if (!alive(el)) { ssStop(el); return; }
      if (document.hidden) { st.paused = true; clearTimeout(st.timer); }
      else if (st.paused) st.resume();
    };
    document.addEventListener("visibilitychange", st.vis);
    st.i = 0;
    st.show(list[0]);
    sched();
  }

  // ---------- quote ----------
  function dayOfYear(d) { return Math.floor((midnight(d) - new Date(d.getFullYear(), 0, 0).getTime()) / 86400000); }
  function quoteW(el, ctx, opts) {
    var m = ctx.motd, text = "", from = "";
    if (m && m.text) { text = String(m.text); from = m.from ? String(m.from) : ""; }
    else if (opts.text) { text = String(opts.text); from = opts.from ? String(opts.from) : ""; }
    else { var q = QUOTES[dayOfYear(nowOf(ctx)) % QUOTES.length]; text = q[0]; from = q[1]; }
    var html = '<div class="qm" aria-hidden="true">“</div><div class="qt">' + esc(text) + "</div>" + (from ? '<div class="qa">— ' + esc(from) + "</div>" : "");
    var b = box(el);
    put(el, opts, "", wrapIn("c-qu", opts, html));
    fitText(el, opts, clamp(Math.min(b.h / 2.6, b.w / 9), 1, 3.6), 0.8);
  }

  // ---------- countdown ----------
  function parseDate(v) {
    if (num(v)) return new Date(v);
    if (typeof v !== "string" || !v) return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(v);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
    var d = new Date(v);
    return isNaN(d) ? null : d;
  }
  function countdown(el, ctx, opts) {
    var now = nowOf(ctx), when = parseDate(opts.date), label = opts.label ? String(opts.label) : "";
    if (!when) {
      var e = ctx.calendar && ctx.calendar.length ? obj(ctx.calendar[0]) : null;
      if (e && num(e.t)) { when = new Date(e.t); label = label || String(e.title || ""); }
    }
    var b = box(el), html, n = 0, big, unit;
    if (!when) {
      html = '<div class="lbl">' + esc(tr(ctx, "sw_countdown")) + '</div><div class="empty nt">' + esc(tr(ctx, "sw_no_date")) + "</div>";
      put(el, opts, "", wrapIn("c-cd", opts, html));
      scaleTo(el, opts, clamp(Math.min(b.h / 3.4, b.w / 12), 0.9, 1.8));
      return;
    }
    n = daysBetween(now, when);
    if (n < 0) n = 0;
    if (n === 0) { big = tr(ctx, "sw_today_bang"); unit = ""; }
    else { big = String(n); unit = tr(ctx, opts.sleeps ? (n === 1 ? "sw_sleep" : "sw_sleeps") : (n === 1 ? "sw_day" : "sw_days")); }
    html = (label ? '<div class="lbl">' + esc(label) + "</div>" : "") + '<div class="nm' + (n === 0 ? " td" : "") + '">' + esc(big) + "</div>" +
      (unit ? '<div class="un">' + esc(unit) + "</div>" : "");
    put(el, opts, "", wrapIn("c-cd", opts, html));
    var chars = Math.max(2, big.length);
    scaleTo(el, opts, clamp(Math.min(b.h / (label ? 2.15 : 1.75), b.w / (chars * 0.62 + 0.3)), 1.2, 14));
  }

  // ---------- welcome, words ----------
  function welcome(el, ctx, opts) {
    var h = nowOf(ctx).getHours(), name = ctx.person && ctx.person.name ? String(ctx.person.name) : "", html;
    var gk = h < 5 ? "st_good_night" : h < 12 ? "st_good_morning" : h < 18 ? "st_good_afternoon" : "st_good_evening";
    if (opts.text) html = '<div class="wb">' + esc(opts.text) + "</div>" + (opts.sub ? '<div class="ws">' + esc(opts.sub) + "</div>" : "");
    else if (name) html = '<div class="ws">' + esc(tr(ctx, gk)) + ',</div><div class="wb">' + esc(name) + "</div>";
    else html = '<div class="ws">' + esc(tr(ctx, gk)) + '</div><div class="wb">' + esc(tr(ctx, "sw_welcome")) + "</div>";
    var b = box(el);
    put(el, opts, "", wrapIn("c-wel", opts, html));
    fitText(el, opts, clamp(Math.min(b.h / 1.7, b.w / 5), 1.4, 9), 1);
  }
  function wordsW(el, ctx, opts) {
    var t = opts.text ? String(opts.text) : "", b = box(el), html;
    if (!t) html = '<div class="wt dim">' + esc(tr(ctx, "sw_words")) + "</div>";
    else html = '<div class="wt">' + esc(t).replace(/\r?\n/g, "<br>") + "</div>";
    put(el, opts, "", wrapIn("c-wd", opts, html));
    fitText(el, opts, clamp(Math.min(b.h / 2.2, b.w / 7), 1.2, 9), 0.8);
  }

  // ---------- keep-row ----------
  function keepRow(el, ctx, opts) {
    var items = Array.isArray(ctx.keep) ? ctx.keep : [], b = box(el), fs = clamp(b.h / 8.4, 0.6, 4);
    var cap = clamp(Math.floor(b.w / (fs * 8.9)), 1, 8);
    // a tall, wide tile would show one giant card: aim for about three, and shrink the cards to fit them
    if (fs > 1.6 || opts.count) cap = Math.max(cap, Math.min(items.length, opts.count ? clamp(opts.count, 1, 8) : 3));
    fs = Math.min(fs, b.w / (cap * 8.9));
    var n = Math.min(items.length, opts.count ? clamp(opts.count, 1, 8) : cap, cap), cards = "", i;
    for (i = 0; i < n; i++) {
      var it = obj(items[i]), art = it.art || it.image || it.img || it.poster || it.cover || it.thumb || "", prog = num(it.progress) ? clamp(it.progress, 0, 1) : null;
      cards += '<div class="kc"><div class="ka" data-src="' + esc(art) + '">' + (prog != null ? '<b style="width:' + Math.round(prog * 100) + '%"></b>' : "") +
        '</div><div class="kt">' + esc(it.title || it.name || "") + "</div></div>";
    }
    if (!n) cards = '<div class="empty kn">' + esc(tr(ctx, "sw_keep_none")) + "</div>";
    put(el, opts, "", wrapIn("c-kp", opts, '<div class="lbl">' + esc(tr(ctx, "sw_keep")) + '</div><div class="kr">' + cards + "</div>"));
    scaleTo(el, opts, fs);
    var arts = el.querySelectorAll(".ka");
    for (i = 0; i < arts.length; i++) {
      var a = arts[i], s = a.getAttribute("data-src");
      if (s) a.style.backgroundImage = 'url("' + String(s).replace(/"/g, "%22") + '")';
    }
  }

  // ---------- uv, air, surf, sun ----------
  var UVC = [[3, "sw_low", "#6fd16f"], [6, "sw_moderate", "#f2d94e"], [8, "sw_high_uv", "#f59e3a"], [11, "sw_very_high", "#ec5b4d"], [99, "sw_extreme", "#b06cf0"]];
  var AQC = [[50, "sw_good", "#6fd16f"], [100, "sw_moderate", "#f2d94e"], [150, "sw_sensitive", "#f59e3a"], [200, "sw_unhealthy", "#ec5b4d"], [300, "sw_very_unhealthy", "#b06cf0"], [9999, "sw_hazardous", "#a02a4a"]];
  function band(tbl, v) { for (var i = 0; i < tbl.length; i++) if (v < tbl[i][0] || (i === tbl.length - 1)) return tbl[i]; return tbl[0]; }
  function meter(pct, grad) { return '<div class="mt2" style="background:' + grad + '"><i style="left:' + clamp(pct, 0, 100).toFixed(1) + '%"></i></div>'; }
  function gradient(tbl, max) {
    var prev = 0, out = [];
    for (var i = 0; i < tbl.length; i++) {
      var hi = Math.min(tbl[i][0], max);
      out.push(tbl[i][2] + " " + (prev / max * 100).toFixed(1) + "%", tbl[i][2] + " " + (hi / max * 100).toFixed(1) + "%");
      prev = hi;
      if (hi >= max) break;
    }
    return "linear-gradient(90deg," + out.join(",") + ")";
  }
  function remoteGate(el, ctx, opts, kind, cls, label, fn) {
    var again = redrawer(el, fn, ctx, opts), r = remote(kind, ctx, again);
    if (r.s === "none") { calmNote(el, ctx, opts, cls, "sw_no_place", label); return null; }
    if (r.s === "err") { calmNote(el, ctx, opts, cls, kind === "marine" ? "sw_no_surf" : "sw_no_data", label); return null; }
    if (r.s === "load" || !r.d) { calmNote(el, ctx, opts, cls, "sw_loading", label); return null; }
    return r.d;
  }
  function uvW(el, ctx, opts) {
    var d = remoteGate(el, ctx, opts, "aq", "c-uv", tr(ctx, "sw_uv"), uvW);
    if (!d) return;
    var v = d.current && num(d.current.uv_index) ? Math.max(0, d.current.uv_index) : null;
    if (v == null) { calmNote(el, ctx, opts, "c-uv", "sw_no_data", tr(ctx, "sw_uv")); return; }
    var bd = band(UVC, v), b = box(el), shown = v < 10 ? (Math.round(v * 10) / 10).toFixed(v === Math.round(v) ? 0 : 1) : String(Math.round(v));
    var html = '<div class="lbl">' + esc(tr(ctx, "sw_uv")) + '</div><div class="vr"><span class="vn" style="color:' + bd[2] + '">' + shown + '</span><span class="vw">' + esc(tr(ctx, bd[1])) +
      "</span></div>" + meter(v / 12 * 100, gradient(UVC, 12)) + '<div class="vs">' + esc(tr(ctx, v >= 3 ? "sw_cover_up" : "sw_fine")) + "</div>";
    put(el, opts, "", wrapIn("c-gx", opts, html));
    scaleTo(el, opts, clamp(Math.min(b.h / 4.1, b.w / 8.4), 0.8, 6));
  }
  function airW(el, ctx, opts) {
    var d = remoteGate(el, ctx, opts, "aq", "c-air", tr(ctx, "sw_air"), airW);
    if (!d) return;
    var c = obj(d.current), v = num(c.us_aqi) ? Math.round(c.us_aqi) : null;
    if (v == null) { calmNote(el, ctx, opts, "c-air", "sw_no_data", tr(ctx, "sw_air")); return; }
    var bd = band(AQC, v), b = box(el);
    var html = '<div class="lbl">' + esc(tr(ctx, "sw_air")) + '</div><div class="vr"><span class="vn" style="color:' + bd[2] + '">' + v + '</span><span class="vw">' + esc(tr(ctx, bd[1])) +
      "</span></div>" + meter(v / 200 * 100, gradient(AQC, 200)) +
      (num(c.pm2_5) ? '<div class="vs">' + esc(tr(ctx, "sw_pm")) + " " + (Math.round(c.pm2_5 * 10) / 10) + " µg/m³</div>" : "");
    put(el, opts, "", wrapIn("c-gx", opts, html));
    scaleTo(el, opts, clamp(Math.min(b.h / 4.1, b.w / 8.4), 0.8, 6));
  }
  var COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  function surfW(el, ctx, opts) {
    var d = remoteGate(el, ctx, opts, "marine", "c-sf", tr(ctx, "sw_surf"), surfW);
    if (!d) return;
    var c = obj(d.current), ft = !!(ctx.weather && ctx.weather.unit === "F");
    if (!num(c.wave_height)) { calmNote(el, ctx, opts, "c-sf", "sw_no_surf", tr(ctx, "sw_surf")); return; }
    var hv = ft ? c.wave_height * 3.28084 : c.wave_height, hs = hv < 10 ? (Math.round(hv * 10) / 10).toFixed(1) : String(Math.round(hv)), b = box(el);
    var dir = num(c.wave_direction) ? c.wave_direction : null;
    var bars = "", hr = d.hourly && d.hourly.wave_height, wide = b.w >= b.h * 1.5;
    if (wide && hr && hr.length) {
      var now = nowOf(ctx).getHours(), i, mx = 0, vals = [];
      for (i = 0; i < 12 && now + i < hr.length; i++) if (num(hr[now + i])) { vals.push(hr[now + i]); mx = Math.max(mx, hr[now + i]); }
      if (vals.length > 3 && mx > 0) {
        bars = '<div class="sb">';
        for (i = 0; i < vals.length; i++) bars += '<i style="height:' + Math.max(8, Math.round(vals[i] / mx * 100)) + '%"></i>';
        bars += "</div>";
      }
    }
    var sub = [];
    if (num(c.wave_period)) sub.push(esc(tr(ctx, "sw_period", { n: Math.round(c.wave_period) })));
    if (dir != null) sub.push(COMPASS[Math.round(dir / 45) % 8]);
    var html = '<div class="lbl">' + esc(tr(ctx, "sw_surf")) + '</div><div class="sx"><div class="sm"><span class="vn">' + hs + '</span><span class="vu">' + (ft ? "ft" : "m") +
      "</span>" + (dir != null ? '<svg class="ar2" viewBox="0 0 24 24" style="transform:rotate(' + Math.round(dir + 180) + 'deg)"><path d="M12 3v17M6 14l6 6 6-6"/></svg>' : "") + "</div>" +
      (sub.length ? '<div class="vs">' + sub.join(" · ") + "</div>" : "") + "</div>" + bars;
    put(el, opts, "", wrapIn("c-sf" + (bars ? " wide" : ""), opts, html));
    scaleTo(el, opts, clamp(Math.min(b.h / (bars ? 3.1 : 3.9), b.w / (bars ? 11 : 6.2)), 0.8, 6));
  }
  function minsOf(s) {
    var m = /T?(\d{1,2}):(\d{2})/.exec(String(s || ""));
    return m ? (+m[1]) * 60 + (+m[2]) : null;
  }
  function clockMins(ctx, mins) {
    var h = Math.floor(mins / 60) % 24, m = Math.round(mins % 60);
    if (c24(ctx)) return pad(h) + ":" + pad(m);
    return (h % 12 || 12) + ":" + pad(m) + (h < 12 ? " am" : " pm");
  }
  function sunW(el, ctx, opts) {
    var d = remoteGate(el, ctx, opts, "sun", "c-sn", tr(ctx, "sw_sun"), sunW);
    if (!d) return;
    var dy = obj(d.daily), rise = minsOf(dy.sunrise && dy.sunrise[0]), set = minsOf(dy.sunset && dy.sunset[0]);
    if (rise == null || set == null || set <= rise) { calmNote(el, ctx, opts, "c-sn", "sw_no_data", tr(ctx, "sw_sun")); return; }
    var now = nowOf(ctx), cur;
    if (num(d.utc_offset_seconds)) { var u = new Date(now.getTime() + d.utc_offset_seconds * 1000); cur = u.getUTCHours() * 60 + u.getUTCMinutes(); }
    else cur = now.getHours() * 60 + now.getMinutes();
    var f = (cur - rise) / (set - rise), up = f >= 0 && f <= 1, ff = clamp(f, 0, 1);
    var ang = Math.PI * (1 - ff), cx = 100 + 80 * Math.cos(ang), cy = 90 - 70 * Math.sin(ang);
    var len = set - rise, b = box(el);
    var svg = '<svg viewBox="0 0 200 104" class="sa" preserveAspectRatio="xMidYMid meet"><path class="ahz" d="M8 90H192"/><path class="arc" d="M20 90A80 70 0 0 1 180 90"/>' +
      (up ? '<path class="arp" d="M20 90A80 70 0 0 1 ' + cx.toFixed(1) + " " + cy.toFixed(1) + '"/>' : "") +
      '<circle class="sd' + (up ? "" : " off") + '" cx="' + (up ? cx.toFixed(1) : (f < 0 ? 20 : 180)) + '" cy="' + (up ? cy.toFixed(1) : 90) + '" r="' + (up ? 7 : 5) + '"/></svg>';
    var html = '<div class="sr2">' + svg + '</div><div class="st3"><span><em>' + esc(tr(ctx, "sw_sunrise")) + "</em>" + esc(clockMins(ctx, rise)) + '</span><span class="dl">' +
      esc(tr(ctx, "sw_daylight", { h: Math.floor(len / 60), m: Math.round(len % 60) })) + "</span><span><em>" + esc(tr(ctx, "sw_sunset")) + "</em>" + esc(clockMins(ctx, set)) + "</span></div>";
    put(el, opts, "", wrapIn("c-sn", opts, html));
    scaleTo(el, opts, clamp(Math.min(b.h / 5.2, b.w / 12), 0.8, 3.4));
  }

  // ---------- art-frame ----------
  function artFrame(el, ctx, opts) {
    var src = opts.src || ctx.photo || "", cap = opts.caption ? String(opts.caption) : "";
    var fr = /^[a-z]+$/.test(opts.frame || "") ? opts.frame : "wood";
    var html = '<div class="af af-' + fr + '"><div class="am"><div class="ap"></div></div>' + (cap ? '<div class="ac">' + esc(cap) + "</div>" : "") + "</div>";
    put(el, opts, "", html);
    var ap = el.querySelector(".ap"), b = box(el);
    if (ap && src && ap.__s !== src) { ap.__s = src; ap.style.backgroundImage = 'url("' + String(src).replace(/"/g, "%22") + '")'; }
    var af = el.querySelector(".af");
    if (af) af.style.fontSize = clamp(b.h / 22, 0.6, 1.6) + "rem";
  }

  window.HearthStyleWidgets = {
    "big-temp": mk(bigTemp),
    "world-clocks": mk(worldClocks),
    "month": mk(monthW),
    "slideshow": mk(slideshow),
    "quote": mk(quoteW),
    "countdown": mk(countdown),
    "welcome": mk(welcome),
    "keep-row": mk(keepRow),
    "uv": mk(uvW),
    "air": mk(airW),
    "surf": mk(surfW),
    "words": mk(wordsW),
    "art-frame": mk(artFrame),
    "sun": mk(sunW),
    "clock-big": mk(clockBig, "second"),
    "clock-flip": mk(clockFlip),
    "clock-analog": mk(clockAnalog, "second"),
    "clock-word": mk(clockWord),
    "date": mk(dateW),
    "greeting": mk(greeting),
    "weather-now": mk(weatherNow),
    "weather-hourly": mk(weatherHourly),
    "weather-week": mk(weatherWeek),
    "agenda": mk(agenda),
    "next-event": mk(nextEvent),
    "message": mk(message),
    "nowplaying": mk(nowPlaying),
    "photo": mk(photo)
  };
})();
