/*
 * theme-shim.js: lets the theme home pages (hogwarts, middle-earth, star-wars, fortnite-1,
 * fortnite-2) run in this app.
 * They were written for another app's bridge, window.TV. This app's bridge is window.TVOS, with
 * other method names, so each TV.* call here is passed on to the matching TVOS.* method.
 * A missing TVOS method gives an empty answer and one console line, so the page still draws.
 * If window.TV already exists (the page is running inside its own old app), this file does nothing.
 */
(function () {
  "use strict";
  if (window.TV) return;

  var OS = window.TVOS || null;
  var noted = {};

  // One console line per problem, not one per call.
  function note(name, why) {
    if (noted[name]) return;
    noted[name] = true;
    console.log("theme-shim: TVOS." + name + " " + (why || "is not available here") + "; the theme gets an empty answer");
  }

  // A wrapper for TVOS[name]: if it is missing or throws, it returns `empty` instead.
  function os(name, empty) {
    return function () {
      var f = OS && OS[name];
      if (typeof f !== "function") { note(name); return empty; }
      try {
        var r = f.apply(OS, arguments);
        return r === undefined || r === null ? empty : r;
      } catch (e) {
        note(name, "failed (" + e + ")");
        return empty;
      }
    };
  }

  function parseList(s) {
    try {
      var v = JSON.parse(s);
      return Array.isArray(v) ? v : [];
    } catch (e) {
      return [];
    }
  }

  var apps = os("apps", "[]");
  var inputs = os("tvInputs", "[]");
  var kept = os("kept", "");
  var keep = os("keep", null);
  var launchOS = os("launch", false);
  var openInput = os("openInput", false);
  var openFilmOS = os("openFilm", false);

  // The same rule the theme pages use for "input:<name>" (see inputMatch in each page).
  function inputMatch(name, inp) {
    var label = String(inp.label || "");
    return inp.id === name || label.toLowerCase().indexOf(name.toLowerCase()) !== -1 ||
      (/playstation|\bps[345]\b/i.test(name) && /playstation|\bps[345]\b/i.test(label));
  }

  function findInput(name) {
    var all = parseList(inputs());
    for (var i = 0; i < all.length; i++) if (all[i].id === name) return all[i];
    for (i = 0; i < all.length; i++) if (inputMatch(name, all[i])) return all[i];
    return null;
  }

  window.TV = {
    apps: function () {
      return apps();
    },

    has: function (target) {
      target = String(target || "");
      if (target.indexOf("input:") === 0) return !!findInput(target.slice(6));
      return parseList(apps()).some(function (a) { return a && a.package === target; });
    },

    launch: function (target) {
      target = String(target || "");
      if (target.indexOf("input:") === 0) {
        var inp = findInput(target.slice(6));
        return openInput(inp ? inp.id : target.slice(6));
      }
      return launchOS(target);
    },

    inputs: function () {
      return inputs();
    },

    icon: function (pkg) {
      pkg = String(pkg || "");
      // The app serves each icon at this absolute address (as app.js does). A relative "icon/"
      // address would resolve inside the theme's own folder and miss it.
      return pkg ? "http://tvos.invalid/icon/" + pkg : "";
    },

    loadConfig: function () {
      return kept("theme.config") || "";
    },

    saveConfig: function (json) {
      keep("theme.config", String(json == null ? "" : json));
    },

    couchDock: function () {
      if (OS && typeof OS.homeRow === "function") return os("homeRow", "[]")();
      return apps();
    },

    couchSettings: function () {
      if (openOverlay()) return true;
      if (OS && typeof OS.openHomeSettings === "function") return os("openHomeSettings", false)();
      return false;
    },

    openFilm: function (url, pkg, title) {
      if (OS && typeof OS.openFilm === "function") return openFilmOS(url, pkg, title);
      return launchOS(pkg);
    },

    // hogwarts calls search(title, ""): with no link, openFilm falls back to the TV's own search.
    search: function (title) {
      if (OS && typeof OS.openFilm === "function") return openFilmOS("", "search", title);
      note("openFilm", "is not available here, so no search was started");
      return false;
    }
  };

  // Home settings over the theme: Hearth's own settings screen in a layer on top, so the theme
  // stays on screen. The layer tells us when it closes (and whether anything changed); picking
  // another look in it moves the whole TV to that look by itself.
  var layer = null, layerUp = false, layerWait = 0;
  // the layer says "settings-open" once its screen is up; if it never does (a WebView that will not
  // show it), go the old way, to Hearth's own page with the settings open, rather than leave nothing
  var LAYER_WAIT_MS = 5000;
  function settingsAddress() {
    var f = OS && OS.settingsPage;
    if (typeof f === "function") { try { var u = f.call(OS); if (u) return String(u); } catch (e) { note("settingsPage", "failed (" + e + ")"); } }
    return "/tv/index.html?overlay=1";
  }
  function openOverlay() {
    if (layer) return true;
    if (!document.body) return false;
    var f = document.createElement("iframe");
    f.src = settingsAddress();
    f.setAttribute("allowtransparency", "true");
    f.style.cssText = "position:fixed;left:0;top:0;width:100%;height:100%;border:0;margin:0;padding:0;z-index:2147483647;background:transparent";
    f.addEventListener("load", function () { try { f.focus(); f.contentWindow.focus(); } catch (e) {} });
    document.body.appendChild(f);
    layer = f;
    document.documentElement.classList.add("tw-hold");   // the look's widgets step aside while Home settings is up
    layerUp = false;
    clearTimeout(layerWait);
    layerWait = setTimeout(function () {
      if (layer !== f || layerUp) return;
      closeOverlay(false);
      if (OS && typeof OS.openHomeSettings === "function") os("openHomeSettings", false)();
    }, LAYER_WAIT_MS);
    return true;
  }
  function closeOverlay(changed) {
    if (!layer) return;
    var f = layer;
    layer = null;
    clearTimeout(layerWait);
    if (f.parentNode) f.parentNode.removeChild(f);
    document.documentElement.classList.remove("tw-hold");
    try { window.focus(); } catch (e) {}
    // a change (the apps, the language) shows in the theme the next time it draws
    if (changed) location.reload();
  }
  window.addEventListener("message", function (e) {
    var d = e.data;
    if (!layer || e.source !== layer.contentWindow || !d) return;
    if (d.hearth === "settings-open") layerUp = true;
    else if (d.hearth === "settings-closed") closeOverlay(!!d.changed);
  });
  function inLayer(name) {
    try { var t = layer.contentWindow.tv; if (t && typeof t[name] === "function") { t[name](); return true; } } catch (e) {}
    return false;
  }

  // The launcher sends the remote's Back and gear keys here (window.tv), as it does to its own
  // page. With the settings open they belong to the settings; otherwise Back is the theme's own.
  if (!window.tv) {
    window.tv = {
      back: function () {
        if (layer) { if (!inLayer("back")) closeOverlay(false); return; }
        if (typeof window.tvBack === "function") window.tvBack();
      },
      settingsKey: function () {
        if (layer) { if (!inLayer("home")) closeOverlay(false); return; }
        openOverlay();
      }
    };
  }
  // Widgets over the look (docs/STYLES.md, "Widgets over a film look"): when Home settings chose some for
  // this look (ST.look_widgets[<look id>]), load the Styles' widget files and theme-widgets.js after the
  // page has drawn. Nothing is added otherwise, and a file that is missing never stops the theme.
  function wantedWidgets() {
    var keys = /[?&]mock\b/.test(location.search) ? ["mock:tvhome.settings", "tvhome.settings"] : ["tvhome.settings"];
    var id = (location.pathname.match(/^\/([^\/]+)\//) || [])[1] || "";
    for (var i = 0; i < keys.length && id; i++) {
      var raw = null;
      try { if (OS && typeof OS.kept === "function") raw = OS.kept(keys[i]); } catch (e) {}
      if (!raw) try { raw = localStorage.getItem(keys[i]); } catch (e) {}
      var rec = null;
      try { rec = raw ? JSON.parse(raw) : null; } catch (e) {}
      if (rec && rec.s && typeof rec.s === "object" && !Array.isArray(rec.s)) {
        var list = rec.s.look_widgets && rec.s.look_widgets[id];
        return Array.isArray(list) && list.length ? { look: id, settings: rec.s, list: list } : null;
      }
    }
    return null;
  }
  function loadWidgets() {
    var w = wantedWidgets();
    if (!w) return;
    window.TWBoot = { look: w.look, settings: w.settings };
    var files = ["styles.css", "theme-widgets.css", "i18n.js", "config.js", "style-widgets.js"];
    if (w.list.indexOf("sports") >= 0) files.push("sports.css", "sports.js");
    files.push("theme-widgets.js");
    (function next() {
      var f = files.shift();
      if (!f) return;
      if (/\.css$/.test(f)) {
        var l = document.createElement("link");
        l.rel = "stylesheet"; l.href = "/tv/" + f;
        document.head.appendChild(l);
        next();
        return;
      }
      var s = document.createElement("script");
      s.src = "/tv/" + f;
      s.async = false;
      s.onload = s.onerror = next;   // scripts run one after another; a missing one is skipped
      document.head.appendChild(s);
    })();
  }
  (function () {
    var done = false;
    function go() { if (done) return; done = true; try { loadWidgets(); } catch (e) { note("widgets", "failed (" + e + ")"); } }
    if (document.readyState === "complete") setTimeout(go, 0);
    else { window.addEventListener("load", function () { setTimeout(go, 0); }); setTimeout(go, 8000); }
  })();
})();
