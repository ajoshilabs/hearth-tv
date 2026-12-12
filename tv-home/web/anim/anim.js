// Animated backgrounds for the Night home's styles (a style's background kind "anim").
// Every scene is drawn in code on a small canvas (480x270, scaled up by the page), so it costs a
// weak TV box very little: about 20-30 frames a second at most, a still frame when "Lighter home"
// is on, and nothing at all while the page is hidden (another app in front, or the TV asleep).
//   HearthAnim.start(host, { anim: "aurora", overlay: "url", strip: "url", lighter: fn, t0: seconds })
//     -> { stop: fn } or null for an unknown scene
(function () {
  "use strict";
  var W = 480, H = 270;

  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function cnv(w, h) { var c = document.createElement("canvas"); c.width = w; c.height = h; return c; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function sstep(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function vgrad(ctx, y0, y1, stops) {
    var g = ctx.createLinearGradient(0, y0, 0, y1);
    stops.forEach(function (s) { g.addColorStop(s[0], s[1]); });
    return g;
  }
  function glowSprite(size, rgb) {
    var c = cnv(size, size), x = c.getContext("2d"), g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgba(" + rgb + ",1)"); g.addColorStop(0.25, "rgba(" + rgb + ",0.55)"); g.addColorStop(1, "rgba(" + rgb + ",0)");
    x.fillStyle = g; x.fillRect(0, 0, size, size);
    return c;
  }
  // a star field on its own canvas (wider than the screen so it can drift), plus the few that twinkle
  function starField(r, w, h, count, maxY, k) {
    k = k || 1;
    var c = cnv(w, h), x = c.getContext("2d"), tw = [], i;
    for (i = 0; i < count; i++) {
      var sx = r() * w, sy = r() * maxY, m = Math.pow(r(), 3), a = 0.25 + 0.75 * m;
      x.fillStyle = "rgba(" + Math.round(200 + 55 * r()) + "," + Math.round(215 + 40 * r()) + ",255," + a.toFixed(2) + ")";
      var s = (m > 0.55 ? 1.6 : m > 0.2 ? 1.1 : 0.8) * k;
      x.beginPath(); x.arc(sx + s / 2, sy + s / 2, s * 0.62, 0, 6.2832); x.fill();
      if (m > 0.4) tw.push({ x: sx, y: sy, s: s, p: r() * 6.28, f: 0.4 + r() * 0.9 });
    }
    return { canvas: c, twinkle: tw };
  }
  function drawStars(ctx, sf, t, drift, w) {
    var off = (t * drift) % sf.canvas.width;
    ctx.drawImage(sf.canvas, -off, 0);
    ctx.drawImage(sf.canvas, sf.canvas.width - off, 0);
    ctx.fillStyle = "#fff";
    for (var i = 0; i < sf.twinkle.length; i++) {
      var s = sf.twinkle[i], x = s.x - off;
      if (x < 0) x += sf.canvas.width;
      if (x > w) continue;
      ctx.globalAlpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * s.f + s.p));
      ctx.fillRect(x - 0.3, s.y - 0.3, s.s + 0.6, s.s + 0.6);
    }
    ctx.globalAlpha = 1;
  }
  // a ridge line from layered sines, filled down to the bottom
  function ridge(x, base, amp, seed, color, step) {
    var r = rng(seed), p = [r() * 9, r() * 9, r() * 9];
    x.fillStyle = color; x.beginPath(); x.moveTo(0, H);
    for (var i = 0; i <= W; i += step || 4) {
      var y = base + amp * (Math.sin(i * 0.011 + p[0]) * 0.55 + Math.sin(i * 0.027 + p[1]) * 0.3 + Math.sin(i * 0.071 + p[2]) * 0.15);
      x.lineTo(i, y);
    }
    x.lineTo(W, H); x.closePath(); x.fill();
  }
  function pines(x, base, count, seed, color, hMin, hMax) {
    var r = rng(seed);
    x.fillStyle = color;
    for (var i = 0; i < count; i++) {
      var px = r() * W, h = hMin + r() * (hMax - hMin), w = h * 0.28;
      x.beginPath(); x.moveTo(px, base - h);
      for (var k = 1; k <= 4; k++) { x.lineTo(px + w * k / 4 * 1.0, base - h + h * k / 4.4); x.lineTo(px + w * k / 4 * 0.55, base - h + h * k / 4.4); }
      for (k = 4; k >= 1; k--) { x.lineTo(px - w * k / 4 * 0.55, base - h + h * k / 4.4); x.lineTo(px - w * k / 4 * 1.0, base - h + h * k / 4.4); }
      x.closePath(); x.fill();
      x.fillRect(px - 0.6, base - h * 0.15, 1.2, h * 0.2 + 30);
    }
  }

  var scenes = {};

  // ------------------------------------------------------------------ Aurora
  scenes.aurora = { fps: 20, init: function (ctx) {
    var r = rng(41), back = cnv(W, H), bx = back.getContext("2d");
    bx.fillStyle = vgrad(bx, 0, H, [[0, "#010309"], [0.5, "#06122a"], [0.8, "#0b2233"], [1, "#0c2a33"]]); bx.fillRect(0, 0, W, H);
    var sf = starField(r, 620, H, 260, 170);
    var fg = cnv(W, H), fx = fg.getContext("2d");
    ridge(fx, 196, 20, 5, "#0b1a24", 3);
    ridge(fx, 226, 16, 9, "#061018", 3);
    pines(fx, 262, 34, 3, "#02070b", 20, 46);
    fx.fillStyle = "#02070b"; fx.fillRect(0, 254, W, 16);
    function tex(top, mid, low) {
      var c = cnv(1, 128), x = c.getContext("2d"), g = x.createLinearGradient(0, 0, 0, 128);
      g.addColorStop(0, "rgba(" + top + ",0)"); g.addColorStop(0.5, "rgba(" + mid + ",0.5)"); g.addColorStop(0.82, "rgba(" + low + ",0.9)"); g.addColorStop(1, "rgba(" + low + ",0)");
      x.fillStyle = g; x.fillRect(0, 0, 1, 128); return c;
    }
    var texs = [tex("150,80,255", "60,255,170", "170,255,210"), tex("60,200,255", "40,230,160", "120,255,190"), tex("255,80,200", "120,120,255", "90,230,220")];
    var rib = [{ base: 92, amp: 30, hgt: 82, f: 0.021, sp: 0.35, al: 0.8, t: 0 }, { base: 120, amp: 24, hgt: 70, f: 0.016, sp: -0.28, al: 0.62, t: 1 }, { base: 76, amp: 20, hgt: 60, f: 0.027, sp: 0.2, al: 0.38, t: 2 }];
    var sky = cnv(W, H);
    return function (t) {
      ctx.drawImage(back, 0, 0);
      drawStars(ctx, sf, t, 0.4, W);
      ctx.globalCompositeOperation = "lighter";
      for (var k = 0; k < rib.length; k++) {
        var b = rib[k];
        for (var x = 0; x < W; x += 3) {
          var s1 = Math.sin(x * b.f + t * b.sp + k), s2 = Math.sin(x * b.f * 2.3 - t * b.sp * 1.7 + k * 2);
          var top = b.base + b.amp * s1 + 8 * s2;
          var fold = 0.5 + 0.5 * Math.sin(x * 0.043 + t * 0.55 * (k + 1) + k * 3);
          var h = b.hgt * (0.55 + 0.45 * fold) * (0.8 + 0.2 * Math.sin(x * 0.009 + t * 0.15));
          ctx.globalAlpha = b.al * (0.25 + 0.75 * fold);
          ctx.drawImage(texs[b.t], 0, 0, 1, 128, x, top, 3, h);
        }
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
      ctx.drawImage(fg, 0, 0);
    };
  } };

  // ------------------------------------------------------------------ Rain on glass
  scenes.rain = { fps: 30, init: function (ctx) {
    var r = rng(77), bk = cnv(W, H), x = bk.getContext("2d");
    x.fillStyle = vgrad(x, 0, H, [[0, "#06080f"], [0.55, "#0d1220"], [1, "#150f1c"]]); x.fillRect(0, 0, W, H);
    var pal = ["255,176,84", "255,150,70", "255,214,150", "255,120,90", "120,190,255", "255,236,200", "150,170,255"];
    var i, b = [];
    for (i = 0; i < 90; i++) {
      var rad = 3 + r() * r() * 17, bx = r() * W, by = 110 + r() * 160, c = pal[Math.floor(r() * pal.length)];
      var g = x.createRadialGradient(bx, by, 0, bx, by, rad);
      g.addColorStop(0, "rgba(" + c + ",0.34)"); g.addColorStop(0.75, "rgba(" + c + ",0.26)"); g.addColorStop(1, "rgba(" + c + ",0)");
      x.fillStyle = g; x.beginPath(); x.arc(bx, by, rad, 0, 6.2832); x.fill();
      b.push({ x: bx, y: by, r: rad, c: c });
    }
    // lit windows: tiny sharp squares far away
    for (i = 0; i < 120; i++) { x.fillStyle = "rgba(255," + (190 + Math.floor(r() * 60)) + ",120," + (0.2 + r() * 0.4).toFixed(2) + ")"; x.fillRect(Math.floor(r() * W), 150 + Math.floor(r() * 110), 1.5, 2); }
    x.fillStyle = "rgba(180,200,230,0.06)"; x.fillRect(0, 0, W, H);
    // beaded drops: each shows the lights upside down, like a tiny lens
    var drops = [];
    function bead(dx, dy, rd) {
      var s = Math.ceil(rd * 2 + 4), c = cnv(s, s), y = c.getContext("2d");
      y.save(); y.beginPath(); y.arc(s / 2, s / 2, rd, 0, 6.2832); y.clip();
      y.translate(s / 2, s / 2); y.scale(-2.2, -2.2); y.drawImage(bk, dx - s / 4.4, dy - s / 4.4, s / 2.2, s / 2.2, -s / 4.4, -s / 4.4, s / 2.2, s / 2.2);
      y.restore();
      var g = y.createRadialGradient(s / 2, s / 2, rd * 0.5, s / 2, s / 2, rd); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,10,0.55)");
      y.fillStyle = g; y.beginPath(); y.arc(s / 2, s / 2, rd, 0, 6.2832); y.fill();
      y.strokeStyle = "rgba(255,255,255,0.3)"; y.lineWidth = 0.7; y.beginPath(); y.arc(s / 2, s / 2, rd - 0.4, 3.6, 5.3); y.stroke();
      y.fillStyle = "rgba(255,255,255,0.7)"; y.beginPath(); y.arc(s / 2 - rd * 0.35, s / 2 - rd * 0.4, Math.max(0.6, rd * 0.16), 0, 6.2832); y.fill();
      return c;
    }
    for (i = 0; i < 46; i++) { var rd = 1.6 + r() * r() * 5.5, dx = r() * W, dy = r() * H; drops.push({ s: bead(dx, dy, rd), x: dx, y: dy }); }
    var runs = [];
    for (i = 0; i < 14; i++) runs.push({ x: r() * W, y: r() * H, v: 6 + r() * 14, rd: 2 + r() * 2.2, n: r() * 9, w: r() });
    var fog = vgrad(ctx, 0, H, [[0, "rgba(10,14,26,0.0)"], [1, "rgba(30,26,44,0.18)"]]);
    return function (t) {
      ctx.drawImage(bk, 0, 0);
      // the lights breathe a little
      ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.06 + 0.04 * Math.sin(t * 0.7); ctx.drawImage(bk, 2 * Math.sin(t * 0.3), 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
      var k, d;
      for (k = 0; k < drops.length; k++) { d = drops[k]; ctx.drawImage(d.s, d.x - d.s.width / 2, d.y - d.s.height / 2); }
      for (k = 0; k < runs.length; k++) {
        d = runs[k];
        var dt = 1 / 30, jitter = 0.4 + 0.6 * Math.abs(Math.sin(t * 0.9 + d.n));
        d.y += d.v * jitter * dt * (0.4 + d.w);
        if (d.y > H + 20) { d.y = -10; d.x = Math.random() * W; d.v = 6 + Math.random() * 14; }
        var tl = 34 + d.rd * 6, g = ctx.createLinearGradient(0, d.y - tl, 0, d.y);
        g.addColorStop(0, "rgba(200,220,255,0)"); g.addColorStop(1, "rgba(200,220,255,0.16)");
        ctx.fillStyle = g; ctx.fillRect(d.x - 0.5, d.y - tl, 1, tl);
        ctx.fillStyle = "rgba(210,225,255,0.5)"; ctx.beginPath(); ctx.ellipse(d.x, d.y, d.rd * 0.8, d.rd * 1.15, 0, 0, 6.2832); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.8)"; ctx.fillRect(d.x - d.rd * 0.35, d.y - d.rd * 0.5, 0.9, 0.9);
      }
      ctx.fillStyle = fog; ctx.fillRect(0, 0, W, H);
    };
  } };

  // ------------------------------------------------------------------ Dusk meadow with fireflies
  scenes.meadow = { fps: 30, init: function (ctx) {
    var r = rng(9), back = cnv(W, H), x = back.getContext("2d");
    x.fillStyle = vgrad(x, 0, H, [[0, "#0d0b2b"], [0.35, "#2b1f55"], [0.6, "#7a3f6a"], [0.74, "#e0845b"], [0.8, "#f6b06a"], [1, "#2a1d3a"]]); x.fillRect(0, 0, W, H);
    var sf = starField(r, 560, H, 140, 110);
    var sun = glowSprite(260, "255,170,100");
    var fg = cnv(W, H), f = fg.getContext("2d");
    ridge(f, 186, 14, 12, "#4a2d63", 4);
    ridge(f, 204, 12, 4, "#33224f", 4);
    ridge(f, 222, 10, 8, "#1f1538", 4);
    var blades = [], i;
    f.fillStyle = "#0b0818"; f.fillRect(0, 236, W, 40);
    for (i = 0; i < 170; i++) blades.push({ x: r() * W, h: 18 + r() * 30, k: r() * 6.28, l: r() });
    var gl = glowSprite(40, "230,255,120"), flies = [];
    for (i = 0; i < 38; i++) flies.push({ x: r() * W, y: 150 + r() * 100, ax: 14 + r() * 40, ay: 6 + r() * 16, fx: 0.08 + r() * 0.22, fy: 0.1 + r() * 0.3, p: r() * 6.28, b: 0.25 + r() * 0.5, q: r() * 6.28, s: 0.6 + r() * 0.9 });
    return function (t) {
      ctx.drawImage(back, 0, 0);
      drawStars(ctx, sf, t, 0.25, W);
      ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.6; ctx.drawImage(sun, 120, 128, 240, 80); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
      ctx.drawImage(fg, 0, 0);
      ctx.strokeStyle = "#0b0818"; ctx.lineWidth = 1.1; ctx.beginPath();
      for (var k = 0; k < blades.length; k++) {
        var b = blades[k], sw = Math.sin(t * 0.8 + b.k + b.x * 0.02) * 3 * b.l;
        ctx.moveTo(b.x, 262); ctx.quadraticCurveTo(b.x + sw * 0.4, 262 - b.h * 0.6, b.x + sw, 262 - b.h);
      }
      ctx.stroke();
      ctx.globalCompositeOperation = "lighter";
      for (k = 0; k < flies.length; k++) {
        var s = flies[k], px = s.x + Math.sin(t * s.fx + s.p) * s.ax, py = s.y + Math.sin(t * s.fy + s.q) * s.ay;
        var on = Math.sin(t * s.b * 2.2 + s.p * 3); on = on > 0.1 ? Math.pow((on - 0.1) / 0.9, 0.6) : 0;
        if (on < 0.03) continue;
        ctx.globalAlpha = on * 0.95; var z = 14 * s.s;
        ctx.drawImage(gl, px - z / 2, py - z / 2, z, z);
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    };
  } };

  // ------------------------------------------------------------------ Ocean waves at golden hour
  scenes.waves = { fps: 30, init: function (ctx) {
    var HZ = 128, back = cnv(W, H), x = back.getContext("2d");
    x.fillStyle = vgrad(x, 0, HZ, [[0, "#14274a"], [0.45, "#5a5f95"], [0.75, "#e88a7a"], [1, "#ffc784"]]); x.fillRect(0, 0, W, HZ + 2);
    var r = rng(3), sf = starField(r, 480, HZ, 40, 70);
    var sunX = 330, sg = glowSprite(300, "255,190,120");
    x.globalCompositeOperation = "lighter"; x.drawImage(sg, sunX - 150, HZ - 150 + 8); x.globalCompositeOperation = "source-over";
    x.fillStyle = "#fff1cf"; x.beginPath(); x.arc(sunX, HZ - 6, 15, Math.PI, 0); x.fill();
    // soft cloud bands
    for (var c = 0; c < 6; c++) { x.fillStyle = "rgba(255,170,150,0.10)"; x.beginPath(); x.ellipse(60 + c * 80 + r() * 30, 40 + r() * 50, 70 + r() * 50, 4 + r() * 4, 0, 0, 6.28); x.fill(); }
    var N = 15, cols = [], i;
    for (i = 0; i < N; i++) {
      var k = i / (N - 1);
      cols.push("rgb(" + Math.round(lerp(150, 14, Math.pow(k, 0.7))) + "," + Math.round(lerp(120, 62, Math.pow(k, 0.7))) + "," + Math.round(lerp(150, 104, k)) + ")");
    }
    return function (t) {
      ctx.drawImage(back, 0, 0);
      drawStars(ctx, { canvas: sf.canvas, twinkle: sf.twinkle }, t, 0.3, W);
      ctx.fillStyle = "#c97c6e"; ctx.fillRect(0, HZ, W, 4);
      for (var k = 0; k < N; k++) {
        var q = Math.pow(k / (N - 1), 1.7), base = HZ + 3 + q * (H - HZ - 8), amp = 0.8 + q * 9, fr = 0.05 - q * 0.03, sp = 0.5 + q * 0.7;
        ctx.fillStyle = cols[k]; ctx.beginPath(); ctx.moveTo(0, H);
        var ys = [];
        for (var xx = 0; xx <= W; xx += 6) {
          var y = base + Math.sin(xx * fr + t * sp + k * 1.7) * amp + Math.sin(xx * fr * 2.1 - t * sp * 1.3 + k) * amp * 0.45;
          ys.push(y); ctx.lineTo(xx, y);
        }
        ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
        // the sun's path glitters on the crests
        ctx.fillStyle = "rgba(255,226,170," + (0.8 - q * 0.3).toFixed(2) + ")";
        var spread = 8 + q * 60;
        for (var j = 0; j < ys.length; j++) {
          var gx = j * 6, dd = Math.abs(gx - sunX - (q * 10)) / spread;
          if (dd < 1) { var fl = 0.5 + 0.5 * Math.sin(t * 2.4 + gx * 0.9 + k * 3); if (fl > 0.45) ctx.fillRect(gx, ys[j] - 0.4, 3 + q * 5, 0.9 + q * 0.6); }
        }
        if (k > 6) { ctx.strokeStyle = "rgba(255,255,255," + (0.10 + q * 0.12).toFixed(2) + ")"; ctx.lineWidth = 0.8 + q; ctx.beginPath(); for (j = 0; j < ys.length; j++) { if (j) ctx.lineTo(j * 6, ys[j]); else ctx.moveTo(0, ys[0]); } ctx.stroke(); }
      }
    };
  } };

  // ------------------------------------------------------------------ Lava lamp
  scenes.lava = { fps: 12, init: function (ctx) {
    var w = 200, h = 112, small = cnv(w, h), sx = small.getContext("2d"), img = sx.createImageData(w, h), d = img.data;
    var back = cnv(W, H), x = back.getContext("2d");
    x.fillStyle = vgrad(x, 0, H, [[0, "#0a0214"], [0.6, "#1c0424"], [1, "#2d0827"]]); x.fillRect(0, 0, W, H);
    var g = x.createRadialGradient(240, 270, 10, 240, 270, 260); g.addColorStop(0, "rgba(255,90,70,0.16)"); g.addColorStop(1, "rgba(255,90,70,0)");
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    var r = rng(15), balls = [], i;
    for (i = 0; i < 7; i++) balls.push({ cx: 20 + r() * (w - 40), ax: 6 + r() * 20, fx: 0.05 + r() * 0.1, py: r() * 6.28, fy: 0.03 + r() * 0.04, p: r() * 6.28, r: 7 + r() * 9 });
    // one big pool of wax at the bottom
    var pool = { cx: w * 0.62, r: 34 };
    var field = new Float32Array(w * h);
    return function (t) {
      var px = [], py = [], rr = [];
      for (var k = 0; k < balls.length; k++) {
        var b = balls[k];
        px.push(b.cx + Math.sin(t * b.fx + b.p) * b.ax);
        py.push(h * (0.5 - 0.5 * Math.cos(t * b.fy + b.py)) * 0.92 + 6);
        rr.push(b.r * b.r);
      }
      var o = 0, yy, xx;
      for (yy = 0; yy < h; yy++) {
        var fy = yy / h;
        for (xx = 0; xx < w; xx++, o += 4) {
          var f = 0;
          for (k = 0; k < px.length; k++) { var dx = xx - px[k], dy = yy - py[k]; f += rr[k] / (dx * dx + dy * dy + 1); }
          var pdx = xx - pool.cx, pdy = (yy - (h + 14)) * 1.5; f += pool.r * pool.r / (pdx * pdx + pdy * pdy + 1) * 0.8;
          var a = f < 1.0 ? 0 : f > 1.2 ? 1 : (f - 1.0) / 0.2; a = a * a * (3 - 2 * a);
          if (a <= 0) { d[o + 3] = 0; continue; }
          var core = clamp((f - 1) * 0.8, 0, 1);
          d[o] = 255; d[o + 1] = Math.round(40 + 150 * core * core + 50 * (1 - fy) * core); d[o + 2] = Math.round(110 - 70 * fy + 60 * core * (1 - fy));
          d[o + 3] = Math.round(255 * a * 0.9);
        }
      }
      sx.putImageData(img, 0, 0);
      ctx.drawImage(back, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(small, 0, 0, W, H);
      ctx.fillStyle = vgrad(ctx, 0, H, [[0, "rgba(0,0,0,0.25)"], [0.4, "rgba(0,0,0,0)"]]); ctx.fillRect(0, 0, W, H);
    };
  } };

  // ------------------------------------------------------------------ Orbit: a station window onto the Earth
  // Same geometry as tools/make_orbit_scene.py (its numbers divided by 4). The picture of the cabin
  // (cfg.overlay) goes on top; cfg.strip is the Earth's cloud and ocean strip, scrolled along the limb.
  scenes.orbit = { fps: 10, size: 2, needs: ["strip"], init: function (ctx, cfg, assets) {
    var S = 2, w = W * S, h = H * S, ECX = 240 * S, ER = 375 * S, ECY = 126.5 * S + ER, STRIP_W = 3072, f = 4 / S;   // f: full-size px per canvas px
    var r = rng(5), sf = starField(r, 600 * S, 150 * S, 300, 126 * S, S);
    var back = cnv(w, h), x = back.getContext("2d");
    x.fillStyle = vgrad(x, 0, h, [[0, "#02030a"], [1, "#060c22"]]); x.fillRect(0, 0, w, h);
    // the atmosphere above the limb: a ring that fades out, and the glow where the sun comes up
    var glow = cnv(w, h), gx = glow.getContext("2d"), gd = gx.createImageData(w, h), q = gd.data, px, py, o = 0;
    for (py = 0; py < h; py++) for (px = 0; px < w; px++, o += 4) {
      var d = Math.hypot(px - ECX, py - ECY) - ER;
      if (d < -2 * S) continue;
      var out = Math.max(d, 0) * f, X = px * f, sp = Math.exp(-Math.pow((X - 1330) / 260, 2));
      var near = (Math.exp(-out / 16) * 0.9 + Math.exp(-out / 70) * 0.45 + Math.exp(-out / 230) * 0.1) * (0.35 + 0.65 * sstep(120, 1100, X) + 0.7 * sp) * sstep(-2 * S, 3 * S, d);
      var warm = Math.exp(-out / 22) * Math.exp(-Math.pow((X - 1330) / 120, 2)) * sstep(-0.5 * S, 1.5 * S, d);
      q[o] = clamp(near * 66 + warm * 230, 0, 255); q[o + 1] = clamp(near * 124 + warm * 171, 0, 255); q[o + 2] = clamp(near * 242 + warm * 108, 0, 255); q[o + 3] = 255;
    }
    gx.putImageData(gd, 0, 0);
    var rg = gx.createLinearGradient(0, 0, w, 0); rg.addColorStop(0, "rgba(120,180,255,0.35)"); rg.addColorStop(0.7, "rgba(170,215,255,0.8)"); rg.addColorStop(1, "rgba(200,230,255,0.9)");
    gx.globalCompositeOperation = "lighter"; gx.strokeStyle = rg; gx.lineWidth = 0.9 * S; gx.beginPath(); gx.arc(ECX, ECY, ER + 0.2 * S, 0, 6.2832); gx.stroke(); gx.globalCompositeOperation = "source-over";
    var earth = cnv(w, h), ex = earth.getContext("2d");
    var shade = ex.createLinearGradient(0, 0, w, 0); shade.addColorStop(0, "rgba(0,0,8,0.62)"); shade.addColorStop(0.5, "rgba(0,0,8,0)");
    var strip = assets.strip;
    return function (t) {
      ctx.drawImage(back, 0, 0);
      drawStars(ctx, sf, t, 0.35 * S, w);
      if (strip) {
        ex.clearRect(0, 0, w, h);
        var off = t * 12;
        for (var cx = 0; cx < w; cx += 1) {
          var yl = ECY - Math.sqrt(ER * ER - (cx - ECX) * (cx - ECX));
          if (yl >= h) continue;
          var sx = (cx * f * 1.4 + off) % STRIP_W, sh = Math.min(512, (h - yl) * f + 6);
          ex.drawImage(strip, sx, 0, 1.4 * f * 1.05, sh, cx, yl - 1.5, 1.05, h - yl + 1.5);
        }
        // the round edge is cut with a circle, so it stays smooth when the page scales it up
        ex.globalCompositeOperation = "destination-in"; ex.beginPath(); ex.arc(ECX, ECY, ER, 0, 6.2832); ex.fillStyle = "#000"; ex.fill();
        ex.globalCompositeOperation = "source-atop"; ex.fillStyle = shade; ex.fillRect(0, 0, w, h); ex.globalCompositeOperation = "source-over";
        ctx.drawImage(earth, 0, 0);
      }
      ctx.globalCompositeOperation = "lighter"; ctx.drawImage(glow, 0, 0); ctx.globalCompositeOperation = "source-over";
    };
  } };

  // ------------------------------------------------------------------ the runner
  function loadImg(src, cb) {
    if (!src) { cb(null); return; }
    var i = new Image(); i.onload = function () { cb(i); }; i.onerror = function () { cb(null); }; i.src = src;
  }

  function start(host, cfg) {
    cfg = cfg || {};
    var sc = scenes[cfg.anim];
    if (!sc || !host) return null;
    var sz = sc.size || 1, cv = cnv(W * sz, H * sz); cv.className = "st-anim";
    var ctx = cv.getContext("2d", { alpha: false });
    host.appendChild(cv);
    if (cfg.overlay) { var ov = new Image(); ov.className = "st-anim-fg"; ov.alt = ""; ov.src = cfg.overlay; host.appendChild(ov); }
    var stopped = false, raf = 0, poll = 0, draw = null, last = 0, base = 0, drawnStill = false, frames = 0;
    var t0 = Number(cfg.t0) || 0, started = 0, gap = 1000 / (cfg.fps || sc.fps || 24);
    function lighter() { try { return !!(cfg.lighter && cfg.lighter()); } catch (e) { return false; } }
    function clock(now) { return t0 + (now - started) / 1000; }
    function loop(now) {
      raf = 0;
      if (stopped || document.hidden || !draw) return;
      if (lighter()) {
        if (!drawnStill) { drawnStill = true; try { draw(clock(now)); } catch (e) {} }
        poll = setTimeout(function () { poll = 0; if (!stopped && !document.hidden) raf = requestAnimationFrame(loop); }, 1500);
        return;
      }
      drawnStill = false;
      if (now - last >= gap - 3) {
        last = now;
        try { draw(clock(now)); frames++; } catch (e) { stopped = true; return; }
      }
      raf = requestAnimationFrame(loop);
    }
    function resume() {
      if (stopped || document.hidden || raf || poll || !draw) return;
      started = performance.now() - (base - t0) * 1000;   // the scene carries on where it stopped
      raf = requestAnimationFrame(loop);
    }
    function onVis() {
      if (document.hidden) { if (raf) cancelAnimationFrame(raf); raf = 0; if (poll) clearTimeout(poll); poll = 0; base = clock(performance.now()); }
      else resume();
    }
    document.addEventListener("visibilitychange", onVis);
    // Some TV WebViews start the page while their view is still invisible (document.hidden is true), then
    // show it without a visibilitychange. A slow watchdog and focus/pageshow start the loop again.
    var dog = setInterval(function () { if (!stopped && !document.hidden && !raf && !poll && draw) resume(); }, 2000);
    function wake() { if (!document.hidden) resume(); }
    window.addEventListener("focus", wake); window.addEventListener("pageshow", wake);
    var assets = {}, need = (sc.needs || []).slice();
    function go() {
      draw = sc.init(ctx, cfg, assets);
      started = performance.now(); base = t0;
      try { draw(t0); } catch (e) {}   // a first frame even while hidden, so it is never black
      if (!document.hidden) raf = requestAnimationFrame(loop);
    }
    if (need.length) loadImg(cfg[need[0]], function (img) { if (stopped) return; assets[need[0]] = img; go(); });
    else go();
    return {
      stop: function () {
        stopped = true; if (raf) cancelAnimationFrame(raf); if (poll) clearTimeout(poll);
        document.removeEventListener("visibilitychange", onVis);
        clearInterval(dog); window.removeEventListener("focus", wake); window.removeEventListener("pageshow", wake);
        if (cv.parentNode) cv.parentNode.removeChild(cv);
        if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
      },
      frames: function () { return frames; }
    };
  }

  window.HearthAnim = { scenes: Object.keys(scenes), defs: scenes, start: start };
})();
