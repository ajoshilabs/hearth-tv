// World clocks: up to 3 extra clocks (a label and a time zone each) shown beside the home's own
// clock, side by side. The strip is one fixed element redrawn once a minute by app.js's clock tick.
// Settings: ST.clocks_on (bool), ST.clocks = [{ tz: "Asia/Kolkata", label: "Mumbai" }, ...] (max 3).
(function () {
  "use strict";
  var MAX = 3;
  // curated zones: [IANA zone, city shown]
  var ZONES = [
    ["Pacific/Honolulu", "Honolulu"], ["America/Anchorage", "Anchorage"], ["America/Los_Angeles", "Los Angeles"],
    ["America/Denver", "Denver"], ["America/Chicago", "Chicago"], ["America/New_York", "New York"],
    ["America/Toronto", "Toronto"], ["America/Mexico_City", "Mexico City"], ["America/Bogota", "Bogota"],
    ["America/Sao_Paulo", "Sao Paulo"], ["America/Argentina/Buenos_Aires", "Buenos Aires"],
    ["Atlantic/Reykjavik", "Reykjavik"], ["Europe/London", "London"], ["Europe/Dublin", "Dublin"],
    ["Europe/Lisbon", "Lisbon"], ["Europe/Paris", "Paris"], ["Europe/Madrid", "Madrid"], ["Europe/Berlin", "Berlin"],
    ["Europe/Rome", "Rome"], ["Europe/Athens", "Athens"], ["Europe/Istanbul", "Istanbul"], ["Europe/Moscow", "Moscow"],
    ["Africa/Cairo", "Cairo"], ["Africa/Lagos", "Lagos"], ["Africa/Nairobi", "Nairobi"], ["Africa/Johannesburg", "Johannesburg"],
    ["Asia/Dubai", "Dubai"], ["Asia/Tehran", "Tehran"], ["Asia/Karachi", "Karachi"], ["Asia/Kolkata", "Mumbai"],
    ["Asia/Dhaka", "Dhaka"], ["Asia/Bangkok", "Bangkok"], ["Asia/Singapore", "Singapore"], ["Asia/Hong_Kong", "Hong Kong"],
    ["Asia/Shanghai", "Shanghai"], ["Asia/Seoul", "Seoul"], ["Asia/Tokyo", "Tokyo"], ["Australia/Perth", "Perth"],
    ["Australia/Sydney", "Sydney"], ["Pacific/Auckland", "Auckland"]
  ];
  function clamp(a) { var o = []; (Array.isArray(a) ? a : []).forEach(function (x) {
    if (o.length < MAX && x && typeof x.tz === "string" && x.tz) o.push({ tz: x.tz, label: String(x.label || x.tz.split("/").pop().replace(/_/g, " ")).slice(0, 24) });
  }); return o; }

  // { t: "7:30", ap: "pm", ymd: "2026-12-12", wd: "Sat" } for a moment in a zone ("" = this TV's own zone)
  function fmt(d, tz, c24, locale) {
    var o = { hour: c24 ? "2-digit" : "numeric", minute: "2-digit", hour12: !c24 }, s = "", p = {};
    if (tz) o.timeZone = tz;
    try { s = d.toLocaleTimeString(locale, o); } catch (e) { try { s = d.toLocaleTimeString(undefined, o); } catch (e2) { return null; } }
    var m = /^(.*?)\s*([ap]\.?\s?m\.?)$/i.exec(s), r = m ? { t: m[1], ap: m[2].replace(/[.\s]/g, "").toLowerCase() } : { t: s, ap: "" };
    try {
      var z = tz ? { timeZone: tz } : {};
      r.ymd = d.toLocaleDateString("en-CA", z);
      r.wd = d.toLocaleDateString(locale, tz ? { timeZone: tz, weekday: "short" } : { weekday: "short" });
    } catch (e3) { r.ymd = ""; r.wd = ""; }
    return r;
  }
  // "+1 day", "-1 day" or "" when it is the same date as here
  function dayHint(here, there, tr) {
    if (!here || !there || here === there) return "";
    return there > here ? tr("wc_plus") : tr("wc_minus");
  }

  var el = null, last = "";
  function strip() {
    if (el) return el;
    el = document.createElement("div");
    el.id = "wclocks"; el.setAttribute("aria-hidden", "true");
    document.body.appendChild(el);
    return el;
  }
  // ctx: { st, clock24, t, locale, place, show } -> redraws only when the text changed
  function render(ctx) {
    var list = clamp(ctx.st && ctx.st.clocks), on = ctx.st && ctx.st.clocks_on === true && list.length && ctx.show !== false;
    var e = strip();
    if (!on) { if (last !== "") { last = ""; e.innerHTML = ""; e.classList.remove("on"); } return; }
    var d = new Date(), here = fmt(d, "", ctx.clock24, ctx.locale), html = "", i, f, hint;
    if (!here) return;
    html += '<div class="wc1 here"><span class="wcl">' + esc(ctx.place || ctx.t("wc_here")) + '</span><span class="wct">' + esc(here.t) + (here.ap ? "<small>" + here.ap + "</small>" : "") + "</span></div>";
    for (i = 0; i < list.length; i++) {
      f = fmt(d, list[i].tz, ctx.clock24, ctx.locale);
      if (!f) continue;
      hint = dayHint(here.ymd, f.ymd, ctx.t);
      html += '<div class="wc1"><span class="wcl">' + esc(list[i].label) + (hint ? "<em>" + esc(hint) + "</em>" : "") + '</span><span class="wct">' + esc(f.t) + (f.ap ? "<small>" + f.ap + "</small>" : "") + "</span></div>";
    }
    if (html === last) return;
    last = html; e.innerHTML = html; e.classList.add("on");
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  var root = typeof window !== "undefined" ? window : {};
  root.HearthClocks = { ZONES: ZONES, MAX: MAX, clamp: clamp, fmt: fmt, dayHint: dayHint, render: render };
  if (typeof module !== "undefined" && module.exports) module.exports = root.HearthClocks;
})();
