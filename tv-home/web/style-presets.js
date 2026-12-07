// The four ready-made styles (docs/STYLES.md). Positions are 1920x1080 pixels, inside the style
// area (y + h <= 600), clear of the people switch (top left) and the quick buttons (top right).
// The message of the day is a row across the top band, between those two, in every style.
window.HearthStylePresets = [
  {
    id: "studio", name: "Studio", sub: "Clean glass panels over the scenes",
    background: { kind: "scene" }, dim: 0.2,
    font: "inter", panel: "glass", corner: "soft", texture: null, accent: "#ffd27a",
    widgets: [
      { type: "message", x: 520, y: 22, w: 900, h: 82, opts: { row: true, size: 24 } },
      { type: "clock-big", x: 96, y: 120, w: 600, h: 280, opts: { date: true } },
      { type: "weather-now", x: 728, y: 120, w: 340, h: 280 },
      { type: "weather-hourly", x: 1100, y: 120, w: 724, h: 170, opts: { count: 8 } },
      { type: "agenda", x: 1100, y: 310, w: 724, h: 290, opts: { count: 3, size: 22 } },
      { type: "sports", x: 96, y: 420, w: 972, h: 180, opts: { max: 3 } }
    ]
  },
  {
    id: "paper", name: "Paper", sub: "Warm and editorial, printed on paper",
    background: { kind: "photo", src: "backgrounds/vang-vieng-sunset.jpg", dim: 0.4 }, dim: 0.1,
    font: "cormorant", panel: "paper", corner: "square", texture: "paper", accent: "#a8452a",
    widgets: [
      { type: "message", x: 520, y: 22, w: 900, h: 82, opts: { row: true, size: 26 } },
      { type: "clock-word", x: 96, y: 120, w: 540, h: 290, opts: { size: 58 } },
      { type: "date", x: 96, y: 430, w: 540, h: 170, opts: { stacked: true, size: 46 } },
      { type: "weather-week", x: 668, y: 120, w: 640, h: 210, opts: { layout: "col", size: 26 } },
      { type: "agenda", x: 668, y: 350, w: 640, h: 250, opts: { count: 3, size: 22 } },
      { type: "photo", x: 1340, y: 120, w: 484, h: 240, opts: { frame: "mat" } },
      { type: "sports", x: 1340, y: 380, w: 484, h: 220, opts: { max: 3 } }
    ]
  },
  {
    id: "midnight", name: "Midnight", sub: "Pure black and quiet, easy on OLED",
    background: { kind: "black" },
    font: "antonio", panel: "bare", corner: "square", texture: null, accent: "#8d93a1",
    widgets: [
      { type: "message", x: 520, y: 22, w: 900, h: 82, opts: { row: true, size: 24 } },
      { type: "clock-big", x: 96, y: 120, w: 900, h: 400, opts: { size: 300, date: true } },
      { type: "weather-now", x: 96, y: 540, w: 900, h: 60, opts: { line: true, size: 30 } },
      { type: "agenda", x: 1100, y: 120, w: 724, h: 300, opts: { count: 3, size: 24 } },
      { type: "sports", x: 1100, y: 440, w: 724, h: 160, opts: { max: 2 } }
    ]
  },
  {
    id: "bento", name: "Bento", sub: "Rounded tiles, like phone widgets",
    background: { kind: "scene" }, dim: 0.45,
    font: "nunito", panel: "tint", corner: "round", texture: null, accent: "#ffc989",
    widgets: [
      { type: "message", x: 520, y: 22, w: 900, h: 82, opts: { row: true, tint: "#3a4a3f", size: 24 } },
      { type: "clock-analog", x: 96, y: 120, w: 230, h: 230, opts: { tint: "#262a3a" } },
      { type: "next-event", x: 96, y: 370, w: 230, h: 230, opts: { tint: "#6b3a52", size: 20 } },
      { type: "weather-now", x: 346, y: 120, w: 380, h: 230, opts: { tint: "#2a5da8", size: 26, range: false } },
      { type: "nowplaying", x: 346, y: 370, w: 380, h: 230, opts: { tint: "#3f3b6e", size: 22 } },
      { type: "agenda", x: 746, y: 120, w: 620, h: 480, opts: { count: 5, tint: "#2b3142", size: 26 } },
      { type: "photo", x: 1386, y: 120, w: 438, h: 200 },
      { type: "sports", x: 1386, y: 340, w: 438, h: 260, opts: { max: 3, tint: "#2f4a3a" } }
    ]
  }
];
