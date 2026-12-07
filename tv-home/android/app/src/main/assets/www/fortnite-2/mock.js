// Development only: a fake TVOS so the page runs in a browser. Does nothing without ?mock=1.
(function () {
  if (!/[?&]mock=1/.test(location.search)) return;
  var list = [
    ["com.netflix.ninja", "Netflix", "#e50914", "N"],
    ["com.google.android.youtube.tv", "YouTube", "#ff0000", "Y"],
    ["com.amazon.amazonvideo.livingroom", "Prime Video", "#00a8e1", "P"],
    ["com.disney.disneyplus", "Disney+", "#113ccf", "D"],
    ["com.apple.atve.androidtv.appletv", "Apple TV", "#222222", "A"],
    ["au.com.stan.and", "Stan", "#0072ff", "S"],
    ["com.spotify.tv.android", "Spotify", "#1db954", "S"]
  ];
  var icons = {};
  list.forEach(function (a) {
    var svg = "<svg xmlns='http://www.w3.org/2000/svg' width='256' height='256'><rect width='256' height='256' rx='40' fill='" + a[2] +
      "'/><text x='128' y='176' font-size='140' font-family='Arial' font-weight='bold' fill='#fff' text-anchor='middle'>" + a[3] + "</text></svg>";
    icons[a[0]] = "data:image/svg+xml," + encodeURIComponent(svg);
  });
  window.MOCK_ICONS = icons;
  window.TVOS = {
    apps: function () { return JSON.stringify(list.map(function (a) { return { package: a[0], label: a[1], hasBanner: false }; })); },
    homeRow: function () { return JSON.stringify(list.map(function (a) { return { pkg: a[0], label: a[1] }; })); },
    tvInputs: function () { return "[]"; },
    launch: function (p) { console.log("mock launch", p); return true; },
    openHomeSettings: function () { console.log("mock openHomeSettings"); return true; },
    keep: function (k, v) { localStorage.setItem("mock." + k, v); },
    kept: function (k) { return localStorage.getItem("mock." + k) || ""; }
  };
})();
