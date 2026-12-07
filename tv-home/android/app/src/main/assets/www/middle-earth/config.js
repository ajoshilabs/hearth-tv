// Middle-earth TV's settings: the apps on the lanterns and where the films and series open.
// On the TV, the Customise panel (Up at Bag End, then OK) changes these and keeps its own copy; this file is the starting
// point for a new install, and the one to edit before you build. PROMPT.md fills it in for you.
window.MIDDLEEARTH = {
  // Open the Customise panel by itself the first time Middle-earth TV starts, so someone who only installed the APK can
  // pick their own apps and service on the TV. Set it to false when this file is already set up for the TV (PROMPT.md
  // does): the panel then waits until someone presses Up at Bag End.
  askOnFirstRun: false,

  // Up to six, left to right (fewer take the middle lanterns). `pkg` is an app's package name, or "input:<name>" for an
  // HDMI port: the port whose HDMI-CEC device name contains <name> (or whose TV input id is exactly <name>). Anything not
  // on the TV is skipped.
  dock: [
    { pkg: "com.netflix.ninja", label: "Netflix" },
    { pkg: "com.google.android.youtube.tv", label: "YouTube" },
    { pkg: "com.amazon.amazonvideo.livingroom", label: "Prime Video" },
    { pkg: "ar.tvplayer.tv", label: "TiviMate" },
    { pkg: "com.apple.atve.androidtv.appletv", label: "Apple TV" },
    { pkg: "com.disney.disneyplus", label: "Disney+" },
  ],

  // Where OK on a beacon or on a title in Mordor takes you:
  //   "links":          each title straight to its page in the first app below that has a link for it and is on the TV
  //   an app's package: straight to the title if `links` has it for that app, else that app's own search
  //   "search":         the TV's own search, which shows where each title streams in your country
  // Whatever can't be opened that way goes to the TV's search.
  films: "search",   // United States: set up for this TV

  // Direct links to each title, per app, keyed by the title's full name. Each is opened in that app with an ordinary
  // "view this link" request, so use the links the app gives for the title (Prime Video's TV app takes only
  // app.primevideo.com links). No one service has them all in India, so each title is under the one that streams it.
  links: {
    "com.amazon.amazonvideo.livingroom": {     // Prime Video, India (JustWatch India and Prime's own pages, 2026-11-08): included with Prime
      "The Hobbit: An Unexpected Journey": "https://app.primevideo.com/detail?gti=amzn1.dv.gti.d8a9f6fd-58c9-64dd-15d0-365bdf846db4",
      "The Hobbit: The Desolation of Smaug": "https://app.primevideo.com/detail?gti=amzn1.dv.gti.96a9f6e0-1128-c70c-e520-1986b41e8a1d",
      "The Hobbit: The Battle of the Five Armies": "https://app.primevideo.com/detail?gti=amzn1.dv.gti.36a9f6ce-5fb5-389b-e172-da7a4d4e1865",
      "The Lord of the Rings: The Rings of Power, Season 1": "https://app.primevideo.com/detail?gti=amzn1.dv.gti.f856462e-f3f0-47d6-99a7-8e7900ffb935",
      "The Lord of the Rings: The Rings of Power, Season 2": "https://app.primevideo.com/detail?gti=amzn1.dv.gti.ffefa84e-6092-433b-9f8a-79c6dd7551ae",
    },
    "in.startv.hotstar": {                     // JioHotstar, India (hotstar.com's own sitemap and JustWatch India, 2026-11-08)
      "The Lord of the Rings: The Fellowship of the Ring": "https://www.hotstar.com/in/movies/the-lord-of-the-rings-the-fellowship-of-the-ring/1971000578",
      "The Lord of the Rings: The Two Towers": "https://www.hotstar.com/in/movies/the-lord-of-the-rings-the-two-towers/1971000579",
      "The Lord of the Rings: The Return of the King": "https://www.hotstar.com/in/movies/the-lord-of-the-rings-the-return-of-the-king/1971000532",
    },
    "com.netflix.ninja": {                     // Netflix, India (Netflix's own page and JustWatch India, 2026-11-08)
      "The Lord of the Rings: The War of the Rohirrim": "https://www.netflix.com/title/81783938",
    },
  },
};
