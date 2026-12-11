// Styles: widget designs laid over the Night look (docs/STYLES.md). The presets come from
// style-presets.js and the widget drawing from style-widgets.js; app.js hands over its own data
// through init(). Everything here is display only: nothing in the layer takes focus or clicks.
(function () {
  "use strict";

  var A = null, current = "off", layer = null, items = [], timer = null, hasSec = false, lastMin = -1;
  var added = [], sig = {}, kind = "", nudgeAt = 0, noNp = true, wired = false, animRun = null;
  // 1-2 px steps the black background's layer takes once a minute (burn-in)
  var NUDGE = [[0, 0], [1, 1], [2, 0], [1, -1], [0, -2], [-1, -1], [-2, 0], [-1, 1]];
  // which widget types draw what, for update(part)
  var USES = {
    weather: ["weather-now", "weather-hourly", "weather-week", "big-temp", "uv", "air", "surf", "sun"],
    calendar: ["agenda", "next-event", "month", "countdown"],
    motd: ["message", "quote"], music: ["nowplaying"], person: ["greeting", "welcome"], photo: ["photo"], sports: ["sports"]
  };
  USES.keep = ["keep-row"];
  var DEDUPE = { motd: 1, music: 1, person: 1, photo: 1, keep: 1 };

  // Style packs (Theme Store, docs/GALLERY-PACKS.md): presets that live in a folder of their own.
  // On the TV the app lists the installed ones (TVOS.stylePacks()); for designers, ?stylepack=
  // /style-src/<id>/ (comma separated) loads them straight from a folder, in mock mode only.
  // Paths inside a pack (background.src, opts.src, opts.photos[]) are resolved against the pack's base.
  var packs = [], devIds = [], want = "", loading = 0, packTicket = 0;

  function isPackId(v) { return typeof v === "string" && /^[a-z0-9][a-z0-9-]{0,31}$/.test(v); }
  function inPack(base, v) {
    if (typeof v !== "string" || !v || /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(v)) return v;
    if (v.indexOf("..") >= 0) return "";
    return base + v;
  }
  function packPreset(raw, base) {
    if (!raw || typeof raw !== "object" || !isPackId(raw.id) || !Array.isArray(raw.widgets)) return null;
    var p = copy(raw);
    p._pack = true; p._base = base;
    if (raw.background && typeof raw.background === "object") {
      p.background = copy(raw.background);
      if (p.background.src) p.background.src = inPack(base, p.background.src);
      if (p.background.overlay) p.background.overlay = inPack(base, p.background.overlay);   // an animated background's extra pictures
      if (p.background.strip) p.background.strip = inPack(base, p.background.strip);
    }
    p.widgets = raw.widgets.map(function (w) {
      if (!w || typeof w !== "object") return w;
      var c = copy(w);
      if (w.opts && typeof w.opts === "object") {
        c.opts = copy(w.opts);
        if (c.opts.src) c.opts.src = inPack(base, c.opts.src);
        if (Array.isArray(c.opts.photos)) c.opts.photos = c.opts.photos.map(function (x) { return inPack(base, x); });
      }
      return c;
    });
    return p;
  }
  function fetchPack(base) {
    base = /\/$/.test(base) ? base : base + "/";
    return fetch(base + "style.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { return packPreset(j, base); }, function () { return null; });
  }
  function devBases() {
    var m = /[?&]stylepack=([^&#]*)/.exec(location.search || "");
    if (!m || !A || !A.mock) return [];
    return decodeURIComponent(m[1]).split(",").map(function (x) { return x.trim(); }).filter(function (x) { return /^[\w./-]+$/.test(x) && x.indexOf("..") < 0; });
  }
  function installedBases() {
    var out = [];
    try {
      var tv = window.TVOS, j = tv && tv.stylePacks ? JSON.parse(tv.stylePacks()) : [];
      (Array.isArray(j) ? j : []).forEach(function (x) { if (x && isPackId(x.id) && typeof x.base === "string") out.push(x.base); });
    } catch (e) {}
    return out;
  }
  // Reads the packs again (at start, and after the Theme Store installs or removes one).
  function loadPacks(done) {
    var ticket = ++packTicket, dev = devBases(), bases = installedBases().concat(dev), got = [], left = bases.length;
    var finish = function () {
      if (ticket !== packTicket) return;
      var ids = {};
      packs = got.filter(function (p) { if (!p || ids[p.id]) return false; ids[p.id] = 1; return true; });
      // a dev pack stands in for an installed one of the same id, and the built-in presets win nothing
      devIds = dev.length ? packs.map(function (p) { return p.id; }).slice(-dev.length) : [];
      afterPacks(dev.length > 0);
      if (done) { try { done(); } catch (e) {} }
    };
    if (!left) { finish(); return; }
    bases.forEach(function (b, i) { fetchPack(b).then(function (p) { got[i] = p; if (--left === 0) finish(); }); });
  }
  function afterPacks(dev) {
    var cur = current;
    if (cur !== "off" && !find(cur)) { apply("off"); }
    else if (cur !== "off" && find(cur)._pack && layer) apply(cur);   // a pack that changed draws again
    if (current === "off" && want && want !== "off" && find(want)) apply(want);
    else if (current === "off" && dev && devIds.length && !/[?&]style=/.test(location.search || "")) apply(devIds[0]);
    if (A && A.packsChanged) { try { A.packsChanged(); } catch (e) {} }
  }

  function presets() {
    var base = Array.isArray(window.HearthStylePresets) ? window.HearthStylePresets : [];
    var ids = {};
    base.forEach(function (p) { if (p && p.id) ids[p.id] = 1; });
    return base.concat(packs.filter(function (p) { return !ids[p.id]; }));
  }
  function widgets() { return window.HearthStyleWidgets || {}; }
  function find(id) { return presets().filter(function (p) { return p && p.id === id; })[0] || null; }
  function get(fn, arg) { try { return fn ? fn(arg) : null; } catch (e) { return null; } }
  function mockData() {
    try { return A && A.mock && window.MOCK_STYLES && window.MOCK_STYLES.build ? window.MOCK_STYLES.build() : null; } catch (e) { return null; }
  }

  // What a widget gets. Missing parts stay null or empty; only ?mock=1 fills them with demo data.
  function ctx() {
    var m = mockData();
    var c = { now: new Date(), clock24: !!get(A.clock24), t: A.t, time: A.time, day: A.day,
      lighter: !!get(A.lighter), photo: get(A.photo) || "" };
    c.weather = get(A.weather) || (m && m.weather ? get(A.weather, m.weather) : null);
    var cal = get(A.calendar) || [];
    c.calendar = cal.length || !m ? cal : get(A.calendar, m.calendar) || [];
    c.motd = get(A.motd) || (m && m.motd) || null;
    c.music = get(A.music) || (m && m.music) || null;
    c.person = get(A.person) || (m && m.person) || null;
    c.keep = get(A.keep) || [];
    c.photos = get(A.photos) || [];
    return c;
  }

  function renderOne(it, c) {
    if (!it.def || !it.def.render) return;
    try { it.def.render(it.el, c, it.opts); } catch (e) {
      if (!it.warned) { it.warned = true; try { console.warn("style widget " + it.type + ": " + e.message); } catch (x) {} }
    }
  }
  function renderAll(only) {
    var c = ctx();
    items.forEach(function (it) { if (!only || only.indexOf(it.type) >= 0) renderOne(it, c); });
  }

  function cssColour(v, d) {
    return typeof v === "string" && /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/i.test(v) ? v : d;
  }
  function word(v, d) { return typeof v === "string" && /^[a-z0-9-]+$/.test(v) ? v : d; }

  function addClass(root, name) { root.classList.add(name); added.push(name); }

  // Tiles hidden in Home settings leave the layout, and a neighbour grows into the space: first one
  // beside it in the same band (left, else right), else one above or below it in the same column.
  var NEAR = 40, SLACK = 8;
  function reflow(list, hidden) {
    var boxes = list.map(function (w) {
      return { w: w, x: +w.x || 0, y: +w.y || 0, wd: +w.w || 0, ht: +w.h || 0, off: hidden.indexOf(w.type) >= 0 };
    });
    var on = boxes.filter(function (b) { return !b.off; });
    boxes.forEach(function (h) {
      if (!h.off || (h.w.opts && h.w.opts.row)) return;
      var inBand = function (b) { return b.y >= h.y - SLACK && b.y + b.ht <= h.y + h.ht + SLACK; };
      var inCol = function (b) { return b.x >= h.x - SLACK && b.x + b.wd <= h.x + h.wd + SLACK; };
      var left = on.filter(function (b) { return inBand(b) && b.x + b.wd <= h.x && h.x - (b.x + b.wd) <= NEAR; });
      var right = on.filter(function (b) { return inBand(b) && b.x >= h.x + h.wd && b.x - (h.x + h.wd) <= NEAR; });
      var above = on.filter(function (b) { return inCol(b) && b.y + b.ht <= h.y && h.y - (b.y + b.ht) <= NEAR; });
      var below = on.filter(function (b) { return inCol(b) && b.y >= h.y + h.ht && b.y - (h.y + h.ht) <= NEAR; });
      if (left.length) left.forEach(function (b) { b.wd = h.x + h.wd - b.x; });
      else if (right.length) right.forEach(function (b) { b.wd = b.x + b.wd - h.x; b.x = h.x; });
      else if (above.length) above.forEach(function (b) { b.ht = h.y + h.ht - b.y; });
      else if (below.length) below.forEach(function (b) { b.ht = b.y + b.ht - h.y; b.y = h.y; });
    });
    return on.map(function (b) {
      var c = {};
      for (var k in b.w) c[k] = b.w[k];
      c.x = b.x; c.y = b.y; c.w = b.wd; c.h = b.ht;
      return c;
    });
  }

  // The household's clock choices (Home settings, Look, Clock) laid over a preset: a face of their own
  // for the style's clock tile, and Big (the Night look's size). Big gives the clock the room it needs;
  // tiles in the way move down when there is free space under it, else they are left out (hid).
  var CLOCKS = ["clock-big", "clock-flip", "clock-analog", "clock-word"];
  function copy(o) { var c = {}; for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) c[k] = o[k]; return c; }
  function plan(p, cf) {
    var list = (Array.isArray(p.widgets) ? p.widgets : []).slice(), hid = [], idx = -1, i;
    if (!cf || (!cf.face && !cf.big)) return { widgets: list, hid: hid };
    for (i = 0; i < list.length; i++) if (list[i] && CLOCKS.indexOf(list[i].type) >= 0) { idx = i; break; }
    if (idx < 0) return { widgets: list, hid: hid };
    var old = list[idx], w = copy(old), type = old.type, face = cf.face || "", big = !!cf.big;
    var hasDate = list.some(function (x) { return x && x.type === "date"; });
    w.opts = copy(old.opts || {});
    if (face === "flip") w.type = "clock-flip";
    else if (face === "analogue") w.type = "clock-analog";
    else if (face) { w.type = "clock-big"; w.opts.face = face; }
    else if (big && type !== "clock-big") w.type = "clock-big";
    if (w.type === "clock-big") {
      if (type !== "clock-big") w.opts.date = big || !hasDate;
      if (big) w.opts.date = true;
    }
    var px = Number(cf.px) || 400;
    if (big) {
      w.opts.big = true;
      w.y = 116;
      if (w.type === "clock-analog") { w.w = 340; w.h = 340; }
      else if (w.type === "clock-flip") { w.opts.size = 240; w.w = 880; w.h = 400; }
      else { w.opts.size = px; w.w = 880; w.h = Math.min(484, Math.round(px * 0.88 + 116)); if (cf.night) w.opts.night = true; }
    } else if (w.type !== type) {   // a different clock in the old tile: sized to fit it
      var tw = +w.w || 300, th = +w.h || 200;
      if (w.type === "clock-big") w.opts.size = Math.max(40, Math.min(Number(old.opts && old.opts.size) || 144, Math.floor((tw - 64) / 2.8), Math.floor((th - 48 - (w.opts.date ? 56 : 0)) / 0.95)));
      else if (w.type === "clock-flip") w.opts.size = Math.max(40, Math.min(112, Math.floor((tw - 64) / 3.6), Math.floor((th - 48) / 1.5)));
    }
    list[idx] = w;
    if (big) {
      var box = { x: +w.x, y: +w.y, r: +w.x + w.w, b: +w.y + w.h }, bottom = box.b + 16;
      list = list.map(function (o, j) {
        if (j === idx || !o || o.type === "message" || (o.opts && o.opts.row)) return o;
        var ox = +o.x || 0, oy = +o.y || 0, ow = +o.w || 0, oh = +o.h || 0;
        if (o.type === "date" && w.opts.date) { hid.push(o.type); return null; }
        if (ox >= box.r || ox + ow <= box.x || oy >= box.b || oy + oh <= box.y) return o;
        if (bottom + oh <= 600) { var m = copy(o); m.y = bottom; return m; }
        hid.push(o.type);
        return null;
      }).filter(function (o) { return !!o; });
    }
    return { widgets: list, hid: hid };
  }

  function build(p) {
    var root = document.documentElement, bg = p.background || {}, dim = Math.max(0, Math.min(0.8, Number(p.dim) || 0));
    kind = ["scene", "photo", "black", "colour", "anim"].indexOf(bg.kind) >= 0 ? bg.kind : "scene";
    addClass(root, "has-style");
    addClass(root, "style-" + word(p.id, "x"));
    addClass(root, "st-panel-" + word(p.panel, "glass"));
    addClass(root, "st-corner-" + word(p.corner, "soft"));
    addClass(root, "st-font-" + word(p.font, "inter"));
    if (p.texture) addClass(root, "st-tex-" + word(p.texture, "grain"));
    addClass(root, "st-bg-" + kind);
    root.style.setProperty("--st-accent", cssColour(get(A.accent), cssColour(p.accent, "#ffd27a")));   // the household's accent colour wins

    layer = document.createElement("div");
    layer.id = "style-layer";
    layer.setAttribute("aria-hidden", "true");
    var back = document.createElement("div");
    back.className = "st-bg";
    var shade = dim ? "linear-gradient(rgba(0,0,0," + dim + "),rgba(0,0,0," + dim + "))" : "";
    if (kind === "black") back.style.background = "#000";
    else if (kind === "colour") back.style.background = (shade ? shade + "," : "") + cssColour(bg.colour, "#1c1b22");
    else if (kind === "anim") {
      // drawn in code (anim/anim.js); the picture, if any, shows until the first frame and when Lighter home holds it still
      if (typeof bg.src === "string" && bg.src) back.style.background = "url(" + JSON.stringify(bg.src) + ") center / cover no-repeat #000";
      else back.style.background = "#000";
    } else if (kind === "photo" && typeof bg.src === "string" && bg.src) {
      var bd = Math.max(0, Math.min(0.8, Number(bg.dim) || 0));
      var sh2 = bd || dim ? "linear-gradient(rgba(0,0,0," + Math.max(bd, dim) + "),rgba(0,0,0," + Math.max(bd, dim) + ")),"  : "";
      back.style.background = sh2 + "url(" + JSON.stringify(bg.src) + ") center / cover no-repeat #000";
    } else if (shade) back.style.background = shade;
    layer.appendChild(back);
    if (kind === "anim" && window.HearthAnim) {
      var q = /[?&]animt=([\d.]+)/.exec(location.search || "");   // a fixed moment, for the Theme Store pictures
      animRun = window.HearthAnim.start(back, { anim: word(bg.anim, ""), overlay: typeof bg.overlay === "string" ? bg.overlay : "", strip: typeof bg.strip === "string" ? bg.strip : "",
        lighter: function () { return !!get(A.lighter); }, t0: q ? Number(q[1]) : 0 });
    }

    var defs = widgets();
    hasSec = false; noNp = true; items = [];
    reflow(plan(p, get(A.clockCfg)).widgets, get(A.hidden, p.id) || []).forEach(function (w) {
      if (!w || typeof w.type !== "string") return;
      var type = word(w.type, "x"), el = document.createElement("div"), def = defs[w.type] || null;
      el.className = "sw sw-" + type + (def ? "" : " sw-missing");
      var s = el.style;
      s.position = "absolute"; s.pointerEvents = "none";
      ["x:left", "y:top", "w:width", "h:height"].forEach(function (k) {
        var n = Number(w[k.split(":")[0]]);
        if (isFinite(n)) s[k.split(":")[1]] = n / 16 + "rem";
      });
      if (!def) el.textContent = w.type;
      if (def && def.tick === "second") hasSec = true;
      if (w.type === "nowplaying") noNp = false;
      layer.appendChild(el);
      items.push({ type: w.type, el: el, def: def, opts: w.opts || {} });
    });
    var top = document.querySelector("header.top");
    if (top && top.parentNode) top.parentNode.insertBefore(layer, top); else document.body.appendChild(layer);
  }

  function teardown() {
    clearTimeout(timer);
    if (animRun) { try { animRun.stop(); } catch (e) {} animRun = null; }
    var root = document.documentElement;
    added.forEach(function (c) { root.classList.remove(c); });
    added = [];
    root.style.removeProperty("--st-accent");
    if (layer && layer.parentNode) layer.parentNode.removeChild(layer);
    layer = null; items = []; sig = {}; kind = ""; hasSec = false; noNp = true; lastMin = -1; nudgeAt = 0;
  }

  // Once a minute, or once a second while a widget wants seconds. A minute change redraws everything.
  function tick() {
    if (!layer) return;
    var min = new Date().getMinutes(), all = !hasSec || min !== lastMin, c = ctx();
    items.forEach(function (it) { if (all || (it.def && it.def.tick === "second")) renderOne(it, c); });
    if (min !== lastMin && kind === "black") {
      var n = NUDGE[nudgeAt++ % NUDGE.length];
      layer.style.setProperty("--st-nx", n[0] + "px");
      layer.style.setProperty("--st-ny", n[1] + "px");
    }
    lastMin = min;
  }
  function schedule() {
    clearTimeout(timer);
    var now = Date.now(), ms = hasSec ? 1000 - now % 1000 : 60000 - now % 60000 + 30;
    timer = setTimeout(function () { tick(); schedule(); }, ms);
  }

  function apply(id) {
    id = id || "off";
    want = id;
    var p = A && id !== "off" && get(A.night) ? find(id) : null;
    teardown();
    if (!p) { current = "off"; return; }
    current = p.id;
    build(p);
    lastMin = new Date().getMinutes();
    renderAll();
    schedule();
  }

  function update(part) {
    if (!A || current === "off" || !layer) return;
    part = part || "all";
    if (part === "all") { renderAll(); return; }
    var types = USES[part];
    if (!types) return;
    if (DEDUPE[part]) {
      var c = ctx(), key = JSON.stringify(c[part === "motd" ? "motd" : part]);
      if (sig[part] === key) return;
      sig[part] = key;
      items.forEach(function (it) { if (types.indexOf(it.type) >= 0) renderOne(it, c); });
      return;
    }
    renderAll(types);
  }

  window.HearthStyles = {
    // app.js gives its accessors once: mock, night, clock24, t, time, day, weather, calendar, motd,
    // music, person, photo, lighter, hidden (style id -> the tile types switched off)
    init: function (api) {
      A = api;
      if (!wired) {
        wired = true;
        document.addEventListener("visibilitychange", function () { if (!document.hidden && layer) { tick(); schedule(); } });
        loadPacks();
      }
    },
    list: function () {
      return presets().filter(function (p) { return p && p.id; }).map(function (p) {
        return { id: p.id, name: p.name || p.id, sub: p.sub || "", pack: !!p._pack, category: p.category || "" };
      });
    },
    // read the installed packs again (after the Theme Store installs or removes one); done() is optional
    reload: function (done) { loadPacks(done); },
    // the tile types a style has, in order, for Home settings' tick boxes
    tiles: function (id) {
      var p = find(id), seen = [];
      (p && Array.isArray(p.widgets) ? p.widgets : []).forEach(function (w) {
        if (w && typeof w.type === "string" && seen.indexOf(w.type) < 0) seen.push(w.type);
      });
      return seen;
    },
    // the tile types Big (the Night look's clock size) takes out of a style, for Home settings' note
    bigHides: function (id, face) { var p = find(id); return p ? plan(p, { face: face || "", big: true, px: (get(A.clockCfg) || {}).px }).hid : []; },
    apply: apply,
    update: update,
    active: function () { return current; },
    // true when a style shows its own Now playing, so app.js leaves the card out
    hidesNp: function () { return current !== "off" && !noNp; }
  };
})();
