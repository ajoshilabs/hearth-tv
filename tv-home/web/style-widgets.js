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
    st_feels: "High {hi}° · Low {lo}°", st_now_playing: "Now playing", st_high: "High", st_low: "Low"
  };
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
      var max = Math.max(1, Math.min(5, opts.count || 4)), list = ev.slice(0, max), i, order = [], by = {};
      for (i = 0; i < list.length; i++) {
        var nm = obj(list[i]).n ? String(list[i].n) : "";
        if (opts.groups === false) nm = "";
        if (!by.hasOwnProperty("k" + nm)) { by["k" + nm] = []; order.push(nm); }
        by["k" + nm].push(list[i]);
      }
      var out = "";
      for (var g = 0; g < order.length; g++) {
        var rows = by["k" + order[g]];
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
      html = '<div class="ag">' + out + "</div>";
    }
    put(el, opts, "", wrapIn("c-ag", opts, html));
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

  window.HearthStyleWidgets = {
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
