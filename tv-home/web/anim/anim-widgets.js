// One extra widget for the animated styles: "hud-clock", a technical clock with corner brackets,
// a small label above, the date below and a line with the place, a weather icon and the temperature.
//   opts: label (text above, default none), mono (monospace digits, default true), size (px, default 150),
//         brackets (default true), line (show the place and weather, default true)
(function () {
  "use strict";
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  var W = window.HearthStyleWidgets = window.HearthStyleWidgets || {};
  W["hud-clock"] = {
    tick: "minute",
    render: function (el, ctx, opts) {
      try {
        opts = opts || {};
        var d = ctx.now || new Date(), size = Number(opts.size) || 150;
        var tm = ctx.time ? ctx.time(d) : d.toTimeString().slice(0, 5);
        var h = "";
        if (opts.label) h += '<div class="hud-label">' + esc(opts.label) + "</div>";
        var sp = /^(.*?)\s*([ap]\.?m\.?)$/i.exec(tm);   // "7:30 pm": the pm is set small
        h += '<div class="hud-time" style="font-size:' + size / 16 + 'rem">' + (sp ? esc(sp[1]) + '<small>' + esc(sp[2]) + "</small>" : esc(tm)) + "</div>";
        h += '<div class="hud-date">' + esc(ctx.day ? ctx.day(d) : "") + "</div>";
        var w = ctx.weather;
        if (opts.line !== false && w && w.temp != null) {
          h += '<div class="hud-line">' + (w.place ? "<span>" + esc(w.place) + "</span><i>\u00b7</i>" : "") +
            (w.icon ? '<span class="hud-ic">' + w.icon + "</span><i>\u00b7</i>" : "") + "<span>" + Math.round(w.temp) + "\u00b0" + esc(w.unit || "") + "</span></div>";
        }
        el.className = el.className.replace(/\bhud-[a-z]+\b/g, "").replace(/\s+/g, " ") + " hud" + (opts.mono === false ? "" : " hud-mono") + (opts.brackets === false ? "" : " hud-br");
        el.innerHTML = '<div class="in">' + h + "</div>";
      } catch (e) {}
    }
  };
})();
