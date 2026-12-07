/* Hearth sports: followed teams and players, next game, live score, last result.
   Data: ESPN's public JSON (unofficial, keyless, CORS open). Every failure leaves a tidy empty state.
   Contract: docs/STYLES.md, "Sports". ES5, no libraries. */
(function () {
  "use strict";

  var ESPN = "https://site.api.espn.com/apis/";
  var WEB = "https://site.web.api.espn.com/apis/";
  var SCHEDULE_EVERY = 6 * 3600 * 1000;   // schedules: at most every 6 hours
  var FEED_EVERY = 3600 * 1000;           // cricket has no schedule, only the header feed
  var LIVE_EVERY = 60 * 1000;
  var SOON = 15 * 60 * 1000;
  var CACHE_KEY = "hearth.sports.v1";
  var DEFAULT_FOLLOWS = [{ sport: "basketball", league: "nba", team: { id: "2", abbr: "BOS", name: "Boston Celtics" } }];

  var EN = {
    sp_live: "LIVE", sp_today: "Today", sp_tomorrow: "Tomorrow", sp_at: "at", sp_vs: "vs",
    sp_soon: "Starting soon", sp_loading: "Checking scores", sp_offline: "Scores are not available right now",
    sp_nogames: "No upcoming games", sp_nomatch: "No {team} matches right now",
    sp_none: "Follow a team in Home settings, Sports",
    sp_won: "Won {a}-{b} vs {opp}", sp_lost: "Lost {a}-{b} to {opp}", sp_drew: "Drew {a}-{b} with {opp}",
    sp_result: "Result", sp_final: "Final",
    sp_sec: "Sports", sp_following: "Following", sp_follow_none: "Not following anyone yet",
    sp_remove_q: "Press OK again to stop following", sp_add: "Add a team or player",
    sp_basketball: "Basketball (NBA)", sp_soccer: "Soccer", sp_cricket: "Cricket",
    sp_pick_nba: "NBA teams", sp_loading_teams: "Loading teams", sp_teams_err: "Could not load the team list",
    sp_search: "Search a team or player", sp_search_type: "Type a team or player",
    sp_searching: "Searching", sp_search_err: "Search is not available right now", sp_search_none: "Nothing found for \"{q}\"",
    sp_results: "Results", sp_team: "Team", sp_player: "Player",
    sp_following_player: "Following {name} ({club})", sp_following_team: "Following {name}",
    sp_club_err: "Could not find {name}'s club", sp_already: "Already following {name}",
    sp_popular: "Popular teams", sp_type_cricket: "Type another team", sp_type_cricket_label: "Type a cricket team",
    sp_on: "Following", sp_hint_move: "Hold OK to move"
  };

  // ---------- small helpers ----------
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function store(op, k, v) {
    try {
      if (op === "get") return window.localStorage.getItem(k);
      if (op === "set") window.localStorage.setItem(k, v);
    } catch (e) {}
    return null;
  }
  function getJSON(url, ms) {
    return new Promise(function (res, rej) {
      var done = false;
      var tm = setTimeout(function () { if (!done) { done = true; rej(new Error("timeout")); } }, ms || 10000);
      fetch(url).then(function (r) {
        if (!r.ok) throw new Error("http " + r.status);
        return r.json();
      }).then(function (j) {
        if (!done) { done = true; clearTimeout(tm); res(j); }
      }, function (e) {
        if (!done) { done = true; clearTimeout(tm); rej(e); }
      });
    });
  }
  function num(s) {
    if (s && typeof s === "object") s = s.displayValue != null ? s.displayValue : s.value;
    return s == null ? "" : String(s);
  }
  function lc(s) { return String(s || "").toLowerCase(); }

  // ---------- state ----------
  var api = null;
  var memFollows = null;
  var demoOn = false;
  var D = {};              // follow key -> { t, lt, games, err }
  var FEED = { t: 0, lt: 0, events: [], err: false };   // cricket header feed, reduced
  var SB = {};             // scoreboard url -> { t, events }
  var NBA_TEAMS = null;
  var inflight = {};
  var shown = [];          // [{ el, ctx, opts, at }]
  var timer = null;
  var lastH = null;

  var ALIAS = { sp_live: "sports_live", sp_final: "sports_final", sp_vs: "sports_vs", sp_at: "sports_at", sp_search: "sports_search",
    sp_following: "sports_head", sp_add: "sports_follow", sp_nogames: "sports_none", sp_soccer: "sports_soccer", sp_cricket: "sports_cricket" };
  function tr(key, vars) {
    var s = "";
    try {
      var f = (api && api.t) || (lastH && lastH.t);
      if (f) {
        s = f(ALIAS[key] || key, vars);
        if (s === (ALIAS[key] || key)) s = "";
        if (!s && ALIAS[key]) { s = f(key, vars); if (s === key) s = ""; }
      }
    } catch (e) { s = ""; }
    if (!s) {
      s = EN[key] != null ? EN[key] : key;
      if (vars) s = s.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; });
    }
    return s;
  }

  function follows() {
    var f = null;
    try { if (api && api.get) f = api.get(); } catch (e) {}
    if (!f && memFollows) f = memFollows;
    if (f && !(f instanceof Array) && f.follows instanceof Array) f = f.follows;
    if (!(f instanceof Array)) return DEFAULT_FOLLOWS.slice();
    return f.filter(function (x) { return x && x.sport && x.team && (x.team.id || x.team.name); });
  }
  function saveFollows(list) {
    memFollows = list;
    try { if (api && api.set) api.set(list); } catch (e) {}
    notify();
  }
  function fkey(f) { return f.sport + "|" + (f.team.id != null ? f.team.id : lc(f.team.name)); }
  function fid(f) { return (f.player ? "p" + f.player.id + "|" : "") + fkey(f); }
  function shortPlayer(n) {
    var w = String(n || "").split(/\s+/);
    return w.length <= 2 ? w[w.length - 1] : n;
  }
  function labelOf(f) { return f.player ? shortPlayer(f.player.name) + " · " + f.team.name : f.team.name; }

  function loadCache() {
    var raw = store("get", CACHE_KEY);
    if (!raw) return;
    try {
      var o = JSON.parse(raw);
      if (o && o.d) D = o.d;
      if (o && o.feed) FEED = o.feed;
      if (o && o.nba) NBA_TEAMS = o.nba;
    } catch (e) {}
  }
  function saveCache() {
    store("set", CACHE_KEY, JSON.stringify({ d: D, feed: FEED, nba: NBA_TEAMS }));
  }

  // ---------- redraw ----------
  function notify() {
    redrawOwn();
    try { if (api && typeof api.onChange === "function") api.onChange(); } catch (e) {}
  }
  function redrawOwn() {
    var keep = [];
    shown.forEach(function (s) {
      if (s.el && s.el.isConnected !== false && document.documentElement.contains(s.el)) { keep.push(s); doRender(s); }
    });
  }

  // ---------- normalising ESPN ----------
  function side(c) {
    var t = c.team || c;
    return { id: t.id != null ? String(t.id) : String(c.id), n: t.displayName || t.name || c.displayName || "", short: t.shortDisplayName || t.name || t.displayName || "",
      s: num(c.score), w: c.winner === true ? 1 : c.winner === false ? 0 : -1, ha: c.homeAway };
  }
  // a site/v2 event (schedule or scoreboard) seen from the followed team
  function normEvent(ev, myId, slug) {
    var comp = ev && ev.competitions && ev.competitions[0];
    if (!comp || !comp.competitors || comp.competitors.length < 2) return null;
    var sides = comp.competitors.map(side), me = null, op = null;
    sides.forEach(function (s) { if (s.id === String(myId)) me = s; });
    if (!me) return null;
    sides.forEach(function (s) { if (s !== me) op = s; });
    var st = (comp.status || ev.status || {}), ty = st.type || {};
    var state = ty.state || "pre";
    var detail = ty.shortDetail || ty.detail || "";
    if (state === "in" && st.displayClock && /'/.test(st.displayClock) && !/\d['+]/.test(detail)) detail = st.displayClock;
    var lg = (ev.league && ev.league.slug) || slug || "";
    return { id: String(ev.id), t: Date.parse(ev.date || comp.date), state: state, me: me, op: op,
      home: me.ha === "home", detail: state === "in" || state === "post" ? detail : "", lg: lg };
  }
  function normFeedEvent(ev, lgName) {
    var fs = ev.fullStatus || {}, ty = fs.type || {};
    return { id: String(ev.id), t: Date.parse(ev.date), state: ty.state || ev.status || "pre", lg: lgName || "",
      detail: ty.description || ty.detail || "", sub: fs.summary || ev.summary || "", title: ev.title || "",
      c: (ev.competitors || []).map(function (c) {
        return { n: c.displayName || c.name || "", s: c.score || "", w: c.winner === true ? 1 : c.winner === false ? 0 : -1, ha: c.homeAway };
      }) };
  }

  function mergeGames(old, fresh) {
    var by = {}, out = [];
    (old || []).forEach(function (g) { by[g.id] = g; });
    fresh.forEach(function (g) { by[g.id] = g; });
    Object.keys(by).forEach(function (k) { out.push(by[k]); });
    out.sort(function (a, b) { return a.t - b.t; });
    return out;
  }

  // ---------- fetching ----------
  function once(k, fn) {
    if (inflight[k]) return inflight[k];
    var p = fn();
    inflight[k] = p;
    var clear = function () { delete inflight[k]; };
    p.then(clear, clear);
    return p;
  }
  function scoreboard(url) {
    var c = SB[url];
    if (c && Date.now() - c.t < 30000) return Promise.resolve(c.events);
    return once("sb:" + url, function () {
      return getJSON(url).then(function (j) { SB[url] = { t: Date.now(), events: j.events || [] }; return SB[url].events; });
    });
  }
  function scheduleUrl(f, results, slug) {
    if (f.sport === "basketball") return ESPN + "site/v2/sports/basketball/" + (f.league || "nba") + "/teams/" + encodeURIComponent(f.team.id || f.team.abbr) + "/schedule";
    if (results) return ESPN + "site/v2/sports/soccer/" + encodeURIComponent(slug) + "/teams/" + encodeURIComponent(f.team.id) + "/schedule";
    return ESPN + "site/v2/sports/soccer/all/teams/" + encodeURIComponent(f.team.id) + "/schedule?fixture=true";
  }

  function refreshFollow(f) {
    var k = fkey(f);
    if (f.sport === "cricket") return refreshFeed();
    return once("f:" + k, function () {
      var id = f.team.id;
      var main = getJSON(scheduleUrl(f, false)).then(function (j) {
        return (j.events || []).map(function (e) { return normEvent(e, id, f.league); }).filter(Boolean);
      });
      var extra = main.then(function (games) {
        if (f.sport !== "soccer") return [];
        var slug = (f.league && f.league !== "club.friendly" && f.league) || (games[0] && games[0].lg);
        if (!slug) return [];
        return getJSON(scheduleUrl(f, true, slug)).then(function (j) {
          return (j.events || []).map(function (e) { return normEvent(e, id, slug); }).filter(Boolean);
        }).then(null, function () { return []; });
      });
      return Promise.all([main, extra]).then(function (r) {
        var e = D[k] || {};
        D[k] = { t: Date.now(), lt: Date.now(), games: mergeGames([], r[0].concat(r[1])), err: false };
        saveCache(); notify();
      }, function () {
        var e = D[k] || { games: [] };
        D[k] = { t: e.t || 0, lt: e.lt || 0, games: e.games || [], err: true, tried: Date.now() };
        notify();
      });
    });
  }
  function refreshFeed() {
    return once("feed", function () {
      return getJSON(WEB + "v2/scoreboard/header?sport=cricket&lang=en&region=in").then(function (j) {
        var out = [];
        ((j.sports || [])[0] && j.sports[0].leagues || []).forEach(function (l) {
          (l.events || []).forEach(function (e) { out.push(normFeedEvent(e, l.name)); });
        });
        FEED = { t: Date.now(), lt: Date.now(), events: out, err: false };
        saveCache(); notify();
      }, function () { FEED.err = true; FEED.tried = Date.now(); notify(); });
    });
  }
  function livePoll(f) {
    var k = fkey(f);
    if (f.sport === "cricket") return refreshFeed();
    var e = D[k];
    if (!e) return Promise.resolve();
    var id = f.team.id, urls = [];
    if (f.sport === "basketball") urls.push([ESPN + "site/v2/sports/basketball/" + (f.league || "nba") + "/scoreboard", ""]);
    else {
      var slugs = {};
      e.games.forEach(function (g) { if (g.lg && isLiveish(g)) slugs[g.lg] = 1; });
      Object.keys(slugs).forEach(function (s) { urls.push([ESPN + "site/v2/sports/soccer/" + encodeURIComponent(s) + "/scoreboard", s]); });
    }
    e.lt = Date.now();
    return Promise.all(urls.map(function (u) {
      return scoreboard(u[0]).then(function (evs) {
        return evs.map(function (ev) { return normEvent(ev, id, u[1]); }).filter(Boolean);
      }, function () { return []; });
    })).then(function (lists) {
      var fresh = [];
      lists.forEach(function (l) { fresh = fresh.concat(l); });
      if (fresh.length) { e.games = mergeGames(e.games, fresh); saveCache(); notify(); }
    });
  }
  function isLiveish(g) {
    if (g.state === "in") return true;
    if (g.state !== "pre") return false;
    var d = g.t - Date.now();
    return d <= SOON && d > -4 * 3600 * 1000;
  }
  function hasLive(f) {
    if (f.sport === "cricket") return cricketGames(f).some(isLiveish);
    var e = D[fkey(f)];
    return !!(e && e.games.some(isLiveish));
  }

  function ensure(f) {
    if (demoOn) return;
    var now = Date.now();
    if (f.sport === "cricket") {
      if ((!FEED.t || now - FEED.t > FEED_EVERY) && now - (FEED.tried || 0) > 120000) refreshFeed();
      return;
    }
    var e = D[fkey(f)];
    if ((!e || !e.t || now - e.t > SCHEDULE_EVERY) && now - ((e && e.tried) || 0) > 120000) refreshFollow(f);
  }

  // ---------- scheduler: only while the widget is on screen ----------
  function onScreen() {
    var now = Date.now(), any = false;
    shown = shown.filter(function (s) {
      var alive = now - s.at < 150000 && s.el && document.documentElement.contains(s.el);
      if (alive) any = true;
      return alive;
    });
    return any;
  }
  function tick() {
    if (!onScreen()) { clearInterval(timer); timer = null; return; }
    if (demoOn) return;
    var now = Date.now(), seen = {};
    shown.forEach(function (s) { s.list.forEach(function (f) { seen[fid(f)] = f; }); });
    Object.keys(seen).forEach(function (k) {
      var f = seen[k];
      ensure(f);
      if (hasLive(f)) {
        var last = f.sport === "cricket" ? FEED.lt : (D[fkey(f)] || {}).lt;
        if (!last || now - last >= LIVE_EVERY) livePoll(f);
      }
    });
    // a game going live or ending changes the line without any data: draw again
    redrawOwn();
  }
  function startTimer() {
    if (!timer) timer = setInterval(tick, 15000);
  }

  // ---------- picking what each follow shows ----------
  var SIDE = /women|under|u-?\d\d|\ba\b|lions|emerging|\bxi\b|academy/i;
  function cricketGames(f) {
    var n = lc(f.team.name), exact = [], loose = [];
    FEED.events.forEach(function (ev) {
      var mi = -1, ex = false;
      ev.c.forEach(function (c, i) {
        var x = lc(c.n);
        if (x === n) { mi = i; ex = true; }
        else if (mi < 0 && (x.indexOf(n + " ") === 0 || x.slice(-n.length - 1) === " " + n) && (SIDE.test(n) || !SIDE.test(x))) mi = i;
      });
      if (mi < 0) return;
      var oi = mi === 0 ? 1 : 0, me = ev.c[mi], op = ev.c[oi] || { n: "", s: "" };
      var g = { id: ev.id, t: ev.t, state: ev.state, detail: ev.detail, sub: ev.sub, lg: ev.lg, title: ev.title,
        me: { n: me.n, s: me.s, w: me.w }, op: { n: op.n, s: op.s, w: op.w }, home: me.ha === "home" };
      (ex ? exact : loose).push(g);
    });
    var out = exact.length ? exact : loose;
    return out.sort(function (a, b) { return a.t - b.t; });
  }
  function gamesFor(f, idx, dm) {
    if (demoOn || dm) return demoGames(f, idx);
    if (f.sport === "cricket") return FEED.t ? cricketGames(f) : null;
    var e = D[fkey(f)];
    return e && e.t ? e.games : null;
  }
  function pick(games) {
    var now = Date.now(), live = null, next = null, last = null;
    games.forEach(function (g) {
      if (g.state === "in") { if (!live) live = g; }
      else if (g.state === "post") { if (g.t <= now && (!last || g.t > last.t)) last = g; }
      else if (g.t > now - 4 * 3600 * 1000) { if (!next) next = g; }
    });
    if (last && now - last.t > 2 * 24 * 3600 * 1000 + 3 * 3600 * 1000) last = null;
    return { live: live, next: next, last: last };
  }

  // ---------- text ----------
  function clockText(d, ctx) {
    if (ctx && ctx.time) { try { var s = ctx.time(d); if (s) return s; } catch (e) {} }
    try { return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).toLowerCase(); } catch (e2) { return ""; }
  }
  function whenText(ms, ctx) {
    var d = new Date(ms), now = (ctx && ctx.now) || new Date();
    var a = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var b = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    var diff = Math.round((b - a) / 86400000), day;
    if (diff === 0) day = tr("sp_today");
    else if (diff === 1) day = tr("sp_tomorrow");
    else {
      try { day = d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }).replace(",", ""); }
      catch (e) { day = d.toDateString(); }
    }
    return day + ", " + clockText(d, ctx);
  }
  function oppName(g) { return g.op.short || g.op.n; }
  function outcome(g) {
    if (g.resText) return { cls: "", text: g.resText };
    var a = g.me.s, b = g.op.s, ia = parseFloat(a), ib = parseFloat(b);
    var res = g.me.w === 1 ? "w" : g.op.w === 1 ? "l" : (isFinite(ia) && isFinite(ib)) ? (ia > ib ? "w" : ia < ib ? "l" : "d") : "";
    var v = { a: a, b: b, opp: oppName(g) };
    if (res === "w") return { cls: "sp-w", text: tr("sp_won", v) };
    if (res === "l") return { cls: "sp-l", text: tr("sp_lost", v) };
    if (res === "d") return { cls: "sp-d", text: tr("sp_drew", v) };
    return { cls: "", text: g.sub || g.detail || tr("sp_final") };
  }
  function vsText(g) { return (g.home ? tr("sp_vs") : tr("sp_at")) + " " + (g.op.n || oppName(g)); }

  // ---------- glyphs ----------
  var ICON = {
    basketball: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3v18M5.6 5.6c3 3 3 9.8 0 12.8M18.4 5.6c-3 3-3 9.8 0 12.8"/></svg>',
    soccer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8l3.4 2.5-1.3 4h-4.2l-1.3-4zM12 8V3.3M15.4 10.5l4.5-1.4M14.1 14.5l2.8 3.8M9.9 14.5l-2.8 3.8M8.6 10.5L4.1 9.1"/></svg>',
    cricket: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3.5l6 6-9 9-3.2.6-2.4-2.4.6-3.2z"/><path d="M8.3 15.7L3.5 20.5"/><circle cx="19" cy="18.5" r="1.7" fill="currentColor" stroke="none"/></svg>'
  };

  // ---------- the widget ----------
  function rowHTML(f, idx, ctx, dm, compact) {
    var games = gamesFor(f, idx, dm), label = labelOf(f), cls = "sp-row sp-" + f.sport;
    var badge = "", score = "", line = "", sub = "", e;
    if (games && compact && !f.player) {
      var pk = pick(games), g0 = pk.live || pk.next || pk.last;
      if (g0 && g0.me && g0.me.short) label = g0.me.short;
    }
    if (!games) {
      e = D[fkey(f)];
      var failed = f.sport === "cricket" ? FEED.err : e && e.err;
      line = failed ? tr("sp_offline") : tr("sp_loading");
      cls += " sp-quiet";
    } else {
      var p = pick(games);
      if (p.live) {
        var g = p.live;
        cls += " sp-live";
        badge = '<span class="sp-badge"><i></i>' + esc(tr("sp_live")) + "</span>";
        if (f.sport === "cricket") {
          line = esc(g.me.s || "-") + " &middot; " + esc(oppName(g)) + " " + esc(g.op.s || "-");
          sub = esc([g.detail, g.sub].filter(Boolean).join(" · "));
        } else {
          score = '<div class="sp-score"><b>' + esc(g.me.s || "0") + "</b><span>-</span><b>" + esc(g.op.s || "0") + "</b></div>";
          line = esc(vsText(g)) + (g.detail ? " &middot; " + esc(g.detail) : "");
        }
      } else if (p.next) {
        var n = p.next, soon = n.t - Date.now() <= SOON;
        line = esc(soon ? tr("sp_soon") : whenText(n.t, ctx)) + " &middot; " + esc(vsText(n));
        if (p.last) { var o = outcome(p.last); sub = esc(o.text); cls += " sp-has-sub " + o.cls; }
      } else if (p.last) {
        var r = outcome(p.last);
        line = esc(r.text); cls += " " + r.cls;
        sub = esc(whenText(p.last.t, ctx));
      } else {
        line = esc(f.sport === "cricket" ? tr("sp_nomatch", { team: f.team.name }) : tr("sp_nogames"));
        cls += " sp-quiet";
      }
    }
    return '<div class="' + cls + '"><span class="sp-ico">' + (ICON[f.sport] || "") + '</span><div class="sp-main"><div class="sp-team"><span>' +
      esc(label) + "</span>" + badge + '</div><div class="sp-line">' + line + "</div>" +
      (sub ? '<div class="sp-sub">' + sub + "</div>" : "") + "</div>" + score + "</div>";
  }
  function doRender(s) {
    var el = s.el, ctx = s.ctx, max = (s.opts && s.opts.max) || 3;
    var list = s.list = (s.opts && s.opts.follows && s.opts.follows.length ? s.opts.follows : follows()).slice(0, max);
    var html, rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    var compact = el.clientWidth > 0 && el.clientWidth < 30 * rem;
    if (!list.length) html = '<div class="sp-empty">' + esc(tr("sp_none")) + "</div>";
    else html = list.map(function (f, i) { if (!(s.opts && s.opts.demo)) ensure(f); return rowHTML(f, i, ctx, s.opts && s.opts.demo, compact); }).join("");
    html = '<div class="sw-sports-in">' + html + "</div>";
    if (el.__spHtml !== html) { el.innerHTML = html; el.__spHtml = html; }
    var h = el.clientHeight;
    if (h && list.length) el.classList.toggle("sp-tight", h / list.length < 5.4 * parseFloat(getComputedStyle(document.documentElement).fontSize));
  }
  function render(el, ctx, opts) {
    try {
      if (!el) return;
      var s = null;
      shown.forEach(function (x) { if (x.el === el) s = x; });
      if (!s) { s = { el: el }; shown.push(s); }
      s.ctx = ctx || s.ctx || {}; s.opts = opts || {}; s.at = Date.now();
      if (!el.classList.contains("sw-sports")) el.classList.add("sw-sports");
      doRender(s);
      startTimer();
    } catch (e) {
      try { el.innerHTML = ""; } catch (e2) {}
    }
  }
  window.HearthStyleWidgets = window.HearthStyleWidgets || {};
  window.HearthStyleWidgets.sports = { render: render };

  // ---------- demo ----------
  function demoGames(f, idx) {
    var now = Date.now(), H = 3600000, DAY = 24 * H;
    var me = f.team.name, mk = function (o) { return o; };
    var opp = { basketball: ["New York Knicks", "Brooklyn Nets"], soccer: ["Tottenham Hotspur", "Orlando City"], cricket: ["Australia", "England"] }[f.sport] || ["Rivals", "Visitors"];
    var side1 = function (n, s) { return { n: n, short: n.split(" ").pop(), s: s == null ? "" : String(s), w: -1 }; };
    var state = idx % 3;   // 0 live, 1 next, 2 result
    var out = [];
    if (state === 0) {
      if (f.sport === "cricket") out.push(mk({ id: "d1", t: now - 3 * H, state: "in", detail: "Day 2", sub: "India lead by 112 runs", me: side1(me, "312 & 87/2"), op: side1(opp[0], "287"), home: true, lg: "" }));
      else if (f.sport === "basketball") out.push(mk({ id: "d1", t: now - H, state: "in", detail: "4:12 - 3rd", me: side1(me, 78), op: side1(opp[0], 74), home: true, lg: "nba" }));
      else out.push(mk({ id: "d1", t: now - 3000000, state: "in", detail: "67'", me: side1(me, 2), op: side1(opp[0], 1), home: false, lg: "eng.1" }));
    } else {
      out.push(mk({ id: "d2", t: now - DAY, state: "post", detail: "Final", me: side1(me, f.sport === "cricket" ? "287/6" : f.sport === "basketball" ? 101 : 1), op: side1(opp[1], f.sport === "cricket" ? "241" : f.sport === "basketball" ? 108 : 1), home: true, lg: "", resText: f.sport === "cricket" ? me + " won by 46 runs" : "" }));
      if (state === 1) out.push(mk({ id: "d3", t: now + 2 * DAY + 5 * H, state: "pre", me: side1(me, ""), op: side1(opp[1], ""), home: false, lg: "" }));
    }
    return out;
  }

  // ---------- settings rows ----------
  var UI = { sport: "", q: "", results: null, busy: false, err: false, note: "", timer: null, ticket: 0, cricketTyped: "" };

  function redrawSettings() { try { if (lastH && (lastH.rerender || lastH.refresh)) (lastH.rerender || lastH.refresh)(); } catch (e) {} }

  function nbaTeams() {
    if (NBA_TEAMS && NBA_TEAMS.list && Date.now() - NBA_TEAMS.t < 7 * 24 * 3600 * 1000) return NBA_TEAMS.list;
    once("nba-teams", function () {
      return getJSON(ESPN + "v2/sports/basketball/nba/standings").then(function (j) {
        var seen = {}, list = [];
        (j.children || []).forEach(function (c) {
          ((c.standings && c.standings.entries) || []).forEach(function (en) {
            var t = en.team || {};
            if (t.id && !seen[t.id]) { seen[t.id] = 1; list.push({ id: String(t.id), abbr: t.abbreviation, name: t.displayName }); }
          });
        });
        list.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
        if (list.length) { NBA_TEAMS = { t: Date.now(), list: list }; saveCache(); UI.teamsErr = false; } else UI.teamsErr = true;
        redrawSettings();
      }, function () { UI.teamsErr = true; redrawSettings(); });
    });
    return null;
  }

  function addFollow(f) {
    var cur = follows(), have = cur.some(function (x) { return fid(x) === fid(f); });
    if (have) { UI.note = tr("sp_already", { name: labelOf(f) }); return false; }
    cur.push(f);
    saveFollows(cur);
    UI.note = f.player ? tr("sp_following_player", { name: f.player.name, club: f.team.name }) : tr("sp_following_team", { name: f.team.name });
    return true;
  }
  function removeFollow(id) {
    saveFollows(follows().filter(function (x) { return fid(x) !== id && fkey(x) !== id; }));
    UI.note = "";
  }
  function moveFollow(id, dy) {
    var l = follows(), i = -1;
    l.forEach(function (x, n) { if (fid(x) === id) i = n; });
    var j = i + (dy < 0 ? -1 : 1);
    if (i < 0 || j < 0 || j >= l.length) return;
    var t = l[i]; l[i] = l[j]; l[j] = t;
    saveFollows(l);
  }

  function searchSoccer(q, now) {
    clearTimeout(UI.timer);
    q = String(q || "").trim();
    UI.q = q;
    if (q.length < 2) { UI.results = null; UI.busy = false; UI.err = false; redrawSettings(); return; }
    var run = function () {
      var tk = ++UI.ticket;
      UI.busy = true; UI.err = false; redrawSettings();
      var url = function (type) { return WEB + "common/v3/search?limit=10&type=" + type + "&query=" + encodeURIComponent(q); };
      var get = function (type) { return getJSON(url(type)).then(function (j) { return j.items || []; }, function () { return null; }); };
      Promise.all([get("team"), get("player")]).then(function (r) {
        if (tk !== UI.ticket) return;
        UI.busy = false;
        if (r[0] === null && r[1] === null) { UI.err = true; UI.results = null; redrawSettings(); return; }
        var out = [];
        (r[0] || []).forEach(function (i) {
          if (i.sport === "soccer" && i.type === "team") out.push({ kind: "team", id: String(i.id), name: i.displayName, league: i.league });
        });
        out = out.slice(0, 6);
        (r[1] || []).forEach(function (i) {
          if (i.sport === "soccer" && i.type === "player" && out.length < 12) {
            var rel = i.teamRelationships && i.teamRelationships[0];
            out.push({ kind: "player", id: String(i.id), name: i.displayName, rel: rel && (rel.displayName || rel.name) || "" });
          }
        });
        UI.results = out; redrawSettings();
      });
    };
    if (now) run(); else UI.timer = setTimeout(run, 450);
  }
  function followPlayer(p) {
    UI.note = tr("sp_searching"); redrawSettings();
    getJSON(WEB + "common/v3/sports/soccer/all/athletes/" + encodeURIComponent(p.id)).then(function (j) {
      var t = j && j.athlete && j.athlete.team;
      if (!t || !t.id) throw new Error("no club");
      addFollow({ sport: "soccer", player: { id: p.id, name: p.name }, team: { id: String(t.id), name: t.displayName || t.name } });
      redrawSettings();
    }).then(null, function () { UI.note = tr("sp_club_err", { name: p.name }); redrawSettings(); });
  }

  var POPULAR = ["India", "Australia", "England", "Pakistan", "New Zealand", "South Africa", "Sri Lanka", "Bangladesh", "West Indies", "Afghanistan"];
  function franchises() {
    var out = {}, wanted = /premier league|big bash|t20|ipl|major league cricket|the hundred/i;
    FEED.events.forEach(function (ev) {
      if (!wanted.test(ev.lg) || /women|under|u19|u-19/i.test(ev.lg)) return;
      ev.c.forEach(function (c) { if (c.n && POPULAR.indexOf(c.n) < 0) out[c.n] = 1; });
    });
    return Object.keys(out).sort().slice(0, 12);
  }

  function settingsRows(h) {
    lastH = h || lastH || {};
    var H = lastH;
    var head = H.head || function (label) { return { kind: "head", key: "h:" + label, label: label }; };
    var info = H.info || function (key, label, value, sub) { return { kind: "info", key: key, label: label, value: value, sub: sub }; };
    var rows = [], cur = follows();

    rows.push(head(tr("sp_following")));
    if (!cur.length) rows.push(info("sp-none", tr("sp_follow_none")));
    cur.forEach(function (f) {
      var id = fid(f);
      var sub = f.sport === "basketball" ? tr("sp_basketball") : f.sport === "soccer" ? tr("sp_soccer") : tr("sp_cricket");
      rows.push({ kind: "action", key: "sp-f:" + id, label: labelOf(f), sub: sub, danger: true, confirmText: tr("sp_remove_q"),
        act: function () { removeFollow(id); }, move: function (dy) { moveFollow(id, dy); } });
    });

    rows.push(head(tr("sp_add")));
    if (UI.note) rows.push(info("sp-note", UI.note));
    [["basketball", "sp_basketball"], ["soccer", "sp_soccer"], ["cricket", "sp_cricket"]].forEach(function (s) {
      rows.push({ kind: "choice", key: "sp-sport:" + s[0], label: tr(s[1]), checked: UI.sport === s[0], act: function () {
        UI.sport = UI.sport === s[0] ? "" : s[0]; UI.note = ""; UI.results = null; UI.q = "";
      } });
    });

    var have = {};
    cur.forEach(function (f) { have[fkey(f)] = 1; });

    if (UI.sport === "basketball") {
      rows.push(head(tr("sp_pick_nba")));
      var list = nbaTeams();
      if (!list) rows.push(info("sp-wait", UI.teamsErr ? tr("sp_teams_err") : tr("sp_loading_teams")));
      else list.forEach(function (t) {
        rows.push({ kind: "choice", key: "sp-nba:" + t.id, label: t.name, checked: !!have["basketball|" + t.id], act: function () {
          if (have["basketball|" + t.id]) { removeFollow("basketball|" + t.id); UI.note = ""; }
          else addFollow({ sport: "basketball", league: "nba", team: { id: t.id, abbr: t.abbr, name: t.name } });
        } });
      });
    } else if (UI.sport === "soccer") {
      var typeIt = function () {
        var spec = { label: tr("sp_search_type"), value: UI.q, search: true,
          live: function (q) { searchSoccer(q, false); }, submit: function (q) { searchSoccer(q, true); } };
        if (H.typing) H.typing(spec);
        else if (typeof window.prompt === "function") { var q = window.prompt(spec.label, UI.q); if (q != null) searchSoccer(q, true); }
      };
      rows.push({ kind: "input", key: "sp-search", label: tr("sp_search"), value: UI.q, act: typeIt });
      if (UI.busy) rows.push(info("sp-busy", tr("sp_searching")));
      else if (UI.err) rows.push(info("sp-err", tr("sp_search_err")));
      else if (UI.results && !UI.results.length) rows.push(info("sp-nores", tr("sp_search_none", { q: UI.q })));
      if (UI.results && UI.results.length) {
        rows.push(head(tr("sp_results")));
        UI.results.forEach(function (r) {
          if (r.kind === "team") {
            rows.push({ kind: "choice", key: "sp-t:" + r.id, label: r.name, sub: tr("sp_team") + (r.league ? " · " + r.league : ""), checked: !!have["soccer|" + r.id],
              act: function () { addFollow({ sport: "soccer", league: r.league, team: { id: r.id, name: r.name } }); } });
          } else {
            rows.push({ kind: "choice", key: "sp-p:" + r.id, label: r.name, sub: tr("sp_player") + (r.rel ? " · " + r.rel : ""), checked: cur.some(function (f) { return f.player && f.player.id === r.id; }),
              act: function () { followPlayer(r); } });
          }
        });
      }
    } else if (UI.sport === "cricket") {
      rows.push(head(tr("sp_popular")));
      POPULAR.concat(franchises()).forEach(function (n) {
        rows.push({ kind: "choice", key: "sp-c:" + n, label: n, checked: !!have["cricket|" + lc(n)], act: function () {
          if (have["cricket|" + lc(n)]) { removeFollow("cricket|" + lc(n)); UI.note = ""; }
          else addFollow({ sport: "cricket", team: { name: n } });
        } });
      });
      var typeC = function () {
        var spec = { label: tr("sp_type_cricket_label"), value: "", submit: function (q) {
          q = String(q || "").trim();
          if (q) addFollow({ sport: "cricket", team: { name: q } });
          redrawSettings();
        } };
        if (H.typing) H.typing(spec);
        else if (typeof window.prompt === "function") { var q = window.prompt(spec.label, ""); if (q) spec.submit(q); }
      };
      rows.push({ kind: "input", key: "sp-ctype", label: tr("sp_type_cricket"), act: typeC });
    }
    return rows;
  }
  window.HearthSports = {
    init: function (a) {
      api = a || null;
      loadCache();
      redrawOwn();
    },
    settingsRows: settingsRows,
    demo: function (on) { demoOn = !!on; redrawOwn(); if (!on) shown.forEach(function (s) { s.list && s.list.forEach(ensure); }); }
  };
  loadCache();
})();
