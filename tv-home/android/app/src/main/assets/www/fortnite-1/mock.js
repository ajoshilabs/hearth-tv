// Development only: a fake TVOS so the page can be checked in a browser. Runs only with ?mock=1.
(function () {
  "use strict";
  if (!/[?&]mock=1/.test(location.search) || window.TVOS) return;
  var LIST = [
    ["com.netflix.ninja", "Netflix", "#e50914"], ["com.google.android.youtube.tv", "YouTube", "#ff0000"],
    ["com.amazon.amazonvideo.livingroom", "Prime Video", "#00a8e1"], ["com.disney.disneyplus", "Disney+", "#113ccf"],
    ["com.apple.atve.androidtv.appletv", "Apple TV", "#222222"], ["au.com.stan.and", "Stan", "#0a6cff"],
    ["com.spotify.tv.android", "Spotify", "#1db954"],
  ];
  function icon(pkg) {
    for (var i = 0; i < LIST.length; i++) if (LIST[i][0] === pkg) {
      var svg = "<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><rect width='160' height='160' rx='28' fill='" + LIST[i][2] +
        "'/><text x='80' y='104' font-family='Arial' font-weight='bold' font-size='80' fill='white' text-anchor='middle'>" + LIST[i][1].charAt(0) + "</text></svg>";
      return "data:image/svg+xml," + encodeURIComponent(svg);
    }
    return "";
  }
  var store = {};
  try { store = JSON.parse(localStorage.getItem("fn1mock") || "{}"); } catch (e) {}
  window.TVOS = {
    apps: function () { return JSON.stringify(LIST.map(function (a) { return { package: a[0], label: a[1], hasBanner: true }; })); },
    homeRow: function () { return JSON.stringify(LIST.map(function (a) { return { pkg: a[0], label: a[1] }; })); },
    launch: function (p) { console.log("mock launch", p); return true; },
    openHomeSettings: function () { console.log("mock openHomeSettings"); return true; },
    kept: function (k) { return store[k] || ""; },
    keep: function (k, v) { store[k] = v; try { localStorage.setItem("fn1mock", JSON.stringify(store)); } catch (e) {} },
    mockIcon: icon,
  };
})();
