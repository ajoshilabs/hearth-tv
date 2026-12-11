#!/usr/bin/env python3
"""Make Hearth TV's own space-station lounge scene (the Orbit Deck theme), from nothing but code.

  python tools/make_orbit_scene.py            writes style-src/orbit-deck/img/
      earth-strip.jpg  3088x512 seamless cloud and ocean strip (the animation scrolls it along the limb)
      frame.webp       1920x1080 with alpha: cabin wall, floor, chairs, porthole frame; clear window
      bg.jpg           1920x1080 the still version (space + Earth + frame), the fallback picture

Needs numpy and Pillow. Nothing here is a photograph: fractal 3D noise on a sphere for the clouds
and ocean, a hand-made star field, and height-field lighting for the frame and the chairs.
The animation (tv-home/web/anim/anim.js, scene "orbit") uses the same geometry constants as below.
"""
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

W, H = 1920, 1080
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "style-src", "orbit-deck", "img")
# the porthole: a rounded rectangle (centre, half sizes, corner radius)
WCX, WCY, WHX, WHY, WR = 960.0, 430.0, 630.0, 320.0, 250.0
# Earth: a big circle, its top (the limb) at LIMB_Y in the middle of the window
ER, LIMB_Y = 1500.0, 506.0
ECX, ECY = 960.0, LIMB_Y + ER
STRIP_W, STRIP_H, STRIP_X = 3072, 512, 1.4      # texture px per screen px, across
SUN_X = 1330.0                                   # where the "sunrise" glows on the limb


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def sd_rbox(px, py, cx, cy, hx, hy, r):
    qx = np.abs(px - cx) - (hx - r)
    qy = np.abs(py - cy) - (hy - r)
    return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r


# ---------------------------------------------------------------- noise
class Noise3:
    def __init__(self, seed, n=64):
        self.n = n
        self.L = np.random.default_rng(seed).random((n, n, n), dtype=np.float32)

    def __call__(self, x, y, z):
        n = self.n
        xi, yi, zi = (np.floor(a).astype(np.int32) for a in (x, y, z))
        fx, fy, fz = x - xi, y - yi, z - zi
        fx, fy, fz = (f * f * (3 - 2 * f) for f in (fx, fy, fz))
        L = self.L

        def g(i, j, k):
            return L[i & (n - 1), j & (n - 1), k & (n - 1)]
        c00 = g(xi, yi, zi) * (1 - fx) + g(xi + 1, yi, zi) * fx
        c10 = g(xi, yi + 1, zi) * (1 - fx) + g(xi + 1, yi + 1, zi) * fx
        c01 = g(xi, yi, zi + 1) * (1 - fx) + g(xi + 1, yi, zi + 1) * fx
        c11 = g(xi, yi + 1, zi + 1) * (1 - fx) + g(xi + 1, yi + 1, zi + 1) * fx
        return (c00 * (1 - fy) + c10 * fy) * (1 - fz) + (c01 * (1 - fy) + c11 * fy) * fz


def fbm(nz, p, f, octaves, gain=0.5):
    tot, amp, norm = 0.0, 1.0, 0.0
    for o in range(octaves):
        s = f * (2.0 ** o)
        tot = tot + amp * nz(p[0] * s + o * 17.3, p[1] * s - o * 5.1, p[2] * s + o * 9.7)
        norm += amp
        amp *= gain
    return tot / norm


# ---------------------------------------------------------------- the Earth strip
def make_strip():
    sw = STRIP_W + 16
    lon = (np.arange(sw, dtype=np.float32) % STRIP_W) / STRIP_W * 2 * np.pi
    s = np.arange(STRIP_H, dtype=np.float32)
    beta = np.arccos(np.clip(1 - s / ER, -1, 1)) * 4.3
    lat = 0.25 - beta
    LON, LAT = np.meshgrid(lon, lat)
    p = (np.cos(LAT) * np.sin(LON), np.sin(LAT) * np.ones_like(LON), np.cos(LAT) * np.cos(LON))
    nz = Noise3(7)
    land_n = fbm(nz, p, 0.8, 6)
    land = sstep(0.50, 0.56, land_n)
    detail = fbm(nz, p, 5.0, 4)
    dry = sstep(0.40, 0.65, fbm(nz, (p[0] + 3, p[1], p[2]), 1.3, 3))
    # ocean: deep blue, a little lighter in the shallows near the coast
    shallow = sstep(0.40, 0.50, land_n)
    ocean = np.stack([10 + 14 * shallow + 10 * detail, 38 + 50 * shallow + 22 * detail, 92 + 70 * shallow + 30 * detail], -1)
    green = np.stack([46 + 40 * detail, 78 + 36 * detail, 40 + 20 * detail], -1)
    sand = np.stack([150 + 50 * detail, 124 + 40 * detail, 82 + 30 * detail], -1)
    ground = green * (1 - dry[..., None]) + sand * dry[..., None]
    col = ocean * (1 - land[..., None]) + ground * land[..., None]
    # clouds: big fbm, with a swirl layer and a thin high layer; lit from the upper right
    c1 = fbm(nz, (p[0] + 11, p[1] + 4, p[2] - 2), 2.4, 7, 0.55)
    c2 = fbm(nz, (p[0] - 5, p[1] + 9, p[2] + 3), 4.6, 5, 0.5)
    dens = sstep(0.50, 0.74, c1 * 0.8 + c2 * 0.3 - 0.02)
    # shade the clouds: lighter on the side facing the sun (up and right), darker down and left
    sh = dens - np.roll(np.roll(dens, -5, axis=0), 5, axis=1)
    cloud_rgb = np.clip(236 + sh[..., None] * 120, 150, 255) * np.array([1.0, 1.0, 1.02])
    shadow = np.roll(np.roll(dens, 14, axis=0), -9, axis=1)
    col = col * (1 - 0.35 * shadow[..., None] * (1 - dens[..., None]))
    col = col * (1 - dens[..., None] * 0.97) + cloud_rgb * dens[..., None] * 0.97
    # haze: the air gets thicker toward the limb, so it whitens and goes blue there
    hz = np.exp(-s / 38.0)[:, None, None]
    haze = np.array([120, 170, 245], dtype=np.float32)
    col = col * (1 - 0.45 * hz) + haze * 0.45 * hz
    col = np.clip(col, 0, 255).astype(np.uint8)
    return Image.fromarray(col, "RGB")


# ---------------------------------------------------------------- space
def make_space(strip):
    rng = np.random.default_rng(5)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    # sky gradient and a very faint milky band
    sky = np.zeros((H, W, 3), np.float32)
    t = (yy / H)[..., None]
    sky[:] = np.array([2, 3, 9], np.float32) * (1 - t) + np.array([6, 12, 34], np.float32) * t
    band = np.exp(-(((xx * 0.55 + yy) - 900) / 260.0) ** 2)
    nz = Noise3(3)
    cloudy = fbm(nz, (xx / 260.0, yy / 260.0, np.zeros_like(xx)), 1.0, 5)
    sky += (band * cloudy * 34)[..., None] * np.array([0.55, 0.7, 1.0], np.float32)
    # stars: splat small gaussians; a few get a soft glow and a cross
    stars = np.zeros((H, W), np.float32)
    tint = np.zeros((H, W, 3), np.float32)
    n = 1100
    sx, sy = rng.random(n) * W, rng.random(n) * (LIMB_Y + 200)
    mag = rng.random(n) ** 3.2
    for x, y, m in zip(sx, sy, mag):
        r = 1.6 + 1.6 * m
        x0, y0 = int(x) - 5, int(y) - 5
        if x0 < 0 or y0 < 0 or x0 + 11 > W or y0 + 11 > H:
            continue
        gy, gx = np.mgrid[y0:y0 + 11, x0:x0 + 11]
        g = np.exp(-((gx - x) ** 2 + (gy - y) ** 2) / (2 * (r * 0.55) ** 2)) * (0.25 + 0.75 * m) * 255
        stars[y0:y0 + 11, x0:x0 + 11] += g
        k = rng.random()
        tint[y0:y0 + 11, x0:x0 + 11] += (g[..., None] * np.array([0.75 + 0.25 * k, 0.85, 1.0 - 0.3 * k]))
    for i in np.argsort(-mag)[:12]:
        x, y = sx[i], sy[i]
        d = np.hypot(xx - x, yy - y)
        sky += (np.exp(-d / 9.0) * 55 * mag[i])[..., None] * np.array([0.7, 0.8, 1.0], np.float32)
        cross = (np.exp(-np.abs(xx - x) / 1.3) * np.exp(-np.abs(yy - y) / 24.0) + np.exp(-np.abs(yy - y) / 1.3) * np.exp(-np.abs(xx - x) / 24.0)) * 70 * mag[i]
        sky += cross[..., None] * np.array([0.8, 0.85, 1.0], np.float32)
    sky += tint * 0.9
    # Earth, column by column the same way the animation does it
    d = np.hypot(xx - ECX, yy - ECY) - ER           # < 0 inside the Earth
    sarr = np.asarray(strip, np.float32)
    depth = np.clip(ECY - np.sqrt(np.maximum(ER ** 2 - (xx - ECX) ** 2, 1)) * -1 * 0 + 0, 0, 0)  # placeholder, replaced below
    yl = ECY - np.sqrt(np.maximum(ER ** 2 - (xx - ECX) ** 2, 0))
    srow = np.clip(yy - yl, 0, STRIP_H - 1.01)
    scol = (xx * STRIP_X) % STRIP_W
    r0, c0 = np.floor(srow).astype(np.int32), np.floor(scol).astype(np.int32)
    fr, fc = (srow - r0)[..., None], (scol - c0)[..., None]
    e = (sarr[r0, c0] * (1 - fr) * (1 - fc) + sarr[r0 + 1, c0] * fr * (1 - fc) +
         sarr[r0, c0 + 1] * (1 - fr) * fc + sarr[r0 + 1, c0 + 1] * fr * fc)
    # night side on the left, the sun coming up on the right
    lit = 0.38 + 0.62 * sstep(120, 1000, xx)
    e = np.minimum(e, 255) * lit[..., None] * np.array([1.0, 1.0, 1.04], np.float32)
    # a little spherical darkening away from the limb (the surface turns toward us)
    e = e * (1 - 0.18 * sstep(0, 420, srow))[..., None]
    inside = sstep(0.8, -0.8, d)[..., None]
    sky = sky * (1 - inside) + e * inside
    # atmosphere above the limb, and the glow where the sun comes up
    out = np.maximum(d, 0)
    outside = sstep(-1.0, 3.0, d)
    near = np.exp(-out / 16.0) * 0.9 + np.exp(-out / 70.0) * 0.45 + np.exp(-out / 230.0) * 0.10
    spot = np.exp(-((xx - SUN_X) / 260.0) ** 2)
    atm = near * (0.35 + 0.65 * sstep(120, 1100, xx) + 0.7 * spot) * outside
    sky += atm[..., None] * np.array([70, 130, 255], np.float32) * 0.95
    warm = np.exp(-out / 22.0) * np.exp(-((xx - SUN_X) / 120.0) ** 2) * 1.0
    sky += warm[..., None] * np.array([255, 190, 120], np.float32) * 0.9
    sky += (np.exp(-np.hypot(xx - SUN_X, yy - yl[0, int(SUN_X)] + 6) / 38.0) * 0.8)[..., None] * np.array([255, 245, 225], np.float32) * 0.5
    # a thin bright rim on the limb itself
    rim = np.exp(-np.abs(d + 1.5) / 2.0) * (0.25 + 0.5 * sstep(150, 1200, xx))
    sky += rim[..., None] * np.array([150, 200, 255], np.float32)
    return np.clip(sky, 0, 255)


# ---------------------------------------------------------------- cabin
def bump_light(h, light=(-0.55, -0.7, 0.45), strength=1.0):
    gy, gx = np.gradient(h)
    nx, ny, nz = -gx * strength, -gy * strength, np.ones_like(h)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    nx, ny, nz = nx / ln, ny / ln, nz / ln
    L = np.array(light, np.float32)
    L = L / np.linalg.norm(L)
    lam = np.clip(nx * L[0] + ny * L[1] + nz * L[2], 0, 1)
    hv = L + np.array([0, 0, 1.0], np.float32)
    hv = hv / np.linalg.norm(hv)
    spec = np.clip(nx * hv[0] + ny * hv[1] + nz * hv[2], 0, 1) ** 60
    return lam, spec


def make_frame():
    rng = np.random.default_rng(11)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    d = sd_rbox(xx, yy, WCX, WCY, WHX, WHY, WR)
    # --- wall: cream panels, a curved bulge, ceiling light from above
    wall = np.zeros((H, W, 3), np.float32)
    cream = np.array([236, 230, 216], np.float32)
    shade = 1.0 - 0.30 * (np.abs(xx - 960) / 960.0) ** 2.2 - 0.10 * (yy / H)
    shade += 0.14 * np.exp(-(((xx - 900) / 900.0) ** 2 + (yy / 320.0) ** 2))
    wall[:] = cream * shade[..., None]
    nz = Noise3(21)
    wall *= (1 + 0.025 * (fbm(nz, (xx / 90.0, yy / 90.0, np.zeros_like(xx)), 1.0, 3) - 0.5))[..., None]
    # panel seams: grooves with a dark line and a light edge
    seam = np.zeros((H, W), np.float32)
    for sx in (150, 1770):
        seam += np.exp(-((xx - sx) / 1.6) ** 2) * 1.0 - np.exp(-((xx - sx - 3) / 1.4) ** 2) * 0.55
    for sy in (905,):
        seam += np.exp(-((yy - sy) / 1.8) ** 2) * 1.0 - np.exp(-((yy - sy - 3) / 1.4) ** 2) * 0.55
    wall *= (1 - 0.14 * np.clip(seam, 0, 1) + 0.05 * np.clip(-seam, 0, 1))[..., None]
    # earthlight bouncing onto the wall under the window
    wall += (np.exp(-np.maximum(d, 0) / 160.0) * 0.10 * 255)[..., None] * np.array([0.25, 0.45, 0.9], np.float32) * (yy > WCY)[..., None]
    # --- floor: dark, with a baseboard and a few lines running away
    fy = 905
    floor = np.array([46, 54, 64], np.float32) * (0.75 + 0.25 * sstep(fy, H, yy))[..., None] * (1 - 0.35 * (np.abs(xx - 960) / 960.0) ** 2)[..., None]
    base_h = sstep(fy - 2, fy + 2, yy)
    img = wall * (1 - base_h[..., None]) + floor * base_h[..., None]
    base = np.exp(-((yy - (fy + 9)) / 7.0) ** 2) * 0.9
    img = img * (1 - base[..., None] * 0.6) + np.array([88, 96, 106], np.float32) * (base[..., None] * 0.6)
    for k in range(-9, 10):
        ang = np.arctan2(xx - 960 - 0.0, yy - 360.0)
        line = np.exp(-((ang - k * 0.085) * (yy - 360.0) / 1.4) ** 2) * (yy > fy + 12)
        img *= (1 - 0.18 * line)[..., None]
    # --- porthole frame: a raised ring with a bevel, then a dark gasket
    ring_w = 74.0
    rd = np.clip(d / ring_w, 0, 1)
    ring = (d > 0) & (d < ring_w)
    hgt = np.where(ring, np.clip(np.sin(np.pi * rd), 0, 1) ** 0.7, 0) * 18.0
    # inner lip: the ring dips into the gasket
    hgt += np.where((d <= 0) & (d > -20), (1 - np.clip(-d / 20.0, 0, 1)) * 10.0, 0)
    lam, spec = bump_light(hgt, strength=1.4)
    ringc = np.array([241, 236, 224], np.float32) * (0.50 + 0.62 * lam)[..., None] + (spec * 120)[..., None]
    rm = sstep(-0.5, 0.5, -(np.abs(d - 36) - 38))     # 1 where 0 < d < ring_w
    img = img * (1 - rm[..., None]) + ringc * rm[..., None]
    # a soft shadow the ring throws onto the wall
    sh = np.exp(-np.maximum(d - ring_w, 0) / 26.0) * (d > ring_w) * 0.22
    img *= (1 - sh)[..., None] * 0.999 + 0.0
    gasket = np.array([30, 33, 38], np.float32) * (0.7 + 0.5 * bump_light(hgt, strength=1.4)[0])[..., None]
    gm = sstep(0.5, -0.5, d) * sstep(-21, -19.5, d)
    img = img * (1 - gm[..., None]) + gasket * gm[..., None]
    # bolts around the ring
    for t in np.linspace(0, 1, 28, endpoint=False):
        # walk the rounded box perimeter by arc length
        px, py = perimeter(t)
        nrm_x, nrm_y = px - WCX, py - WCY
        bd = np.hypot(xx - px - 0.0, yy - py)
        pass
    # --- chairs
    chair = make_chair()
    left = chair
    right = {k: v[:, ::-1] for k, v in chair.items()}
    for ch, tintk in ((left, 1.0), (right, 0.92)):
        a = ch["a"][..., None]
        img = img * (1 - ch["shadow"][..., None] * 0.55) * 1.0
        img = img * (1 - a) + ch["rgb"] * a * tintk
    # film grain, then alpha
    img += rng.normal(0, 1.6, (H, W, 1)).astype(np.float32)
    A = sstep(-21.5, -19.5, d)            # 1 on the cabin (and the gasket), 0 inside the glass
    # inside the glass: a dark vignette and a diagonal sheen, as a layer of its own
    inner = np.clip(-d - 20, 0, None)
    a1 = 0.62 * np.exp(-inner / 38.0) + 0.10 * np.exp(-inner / 260.0)
    sheen = (np.exp(-(((xx - 0.55 * yy) - 480) / 70.0) ** 2) * 0.05 + np.exp(-(((xx - 0.55 * yy) - 760) / 22.0) ** 2) * 0.03)
    a2 = sheen
    aa = a2 + a1 * (1 - a2)
    rgb_in = (255 * a2 / np.maximum(aa, 1e-4))[..., None] * np.ones(3, np.float32)
    A_in = aa
    outA = np.where(d > -20, 1.0, A_in)
    outA = A * 1.0 + (1 - A) * A_in
    rgb = img * A[..., None] + rgb_in * (1 - A)[..., None]
    rgba = np.dstack([np.clip(rgb, 0, 255), np.clip(outA, 0, 1) * 255]).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


def perimeter(t):
    return WCX, WCY


def pill(d, w, amp):
    """a puffed cushion: height from a signed distance (negative inside)"""
    k = np.clip(-d / w, 0, 1)
    return np.sqrt(np.clip(1 - (1 - k) ** 2, 0, 1)) * amp


def make_chair():
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)

    def rot(cx, cy, ang):
        c, s = np.cos(np.radians(ang)), np.sin(np.radians(ang))
        return (xx - cx) * c + (yy - cy) * s, -(xx - cx) * s + (yy - cy) * c
    teal = np.array([38, 156, 164], np.float32)
    rgb = np.zeros((H, W, 3), np.float32)
    a = np.zeros((H, W), np.float32)
    shadow = np.zeros((H, W), np.float32)
    parts = [
        # (cx, cy, hx, hy, r, angle, w, amp, darken)
        (190, 930, 150, 250, 100, -9, 70, 55, 1.0),     # back cushion
        (330, 1010, 255, 78, 60, -3, 52, 38, 1.08),     # seat
    ]
    for cx, cy, hx, hy, r, ang, w, amp, dk in parts:
        px, py = rot(cx, cy, ang)
        dd = sd_rbox(px, py, 0, 0, hx, hy, r)
        h = pill(dd, w, amp)
        lam, spec = bump_light(h, strength=1.6)
        m = sstep(0.8, -0.8, dd)
        col = (teal * dk * (0.30 + 0.85 * lam)[..., None] + (spec * 70)[..., None])
        # stitching groove along the edge, and fabric weave
        edge = np.exp(-((dd + 16) / 1.3) ** 2) * 0.22
        col = col * (1 - edge[..., None])
        weave = 1 + 0.035 * np.sin(xx * 1.7) * np.sin(yy * 1.7)
        col = col * weave[..., None]
        rgb = rgb * (1 - m[..., None]) + col * m[..., None]
        a = np.maximum(a, m)
    # a metal pedestal under the seat
    px, py = xx - 330, yy
    ped = sstep(1, -1, np.abs(px) - 20 - (py - 1040) * 0.02) * (yy > 1040)
    pcol = np.array([150, 158, 168], np.float32) * (0.5 + 0.7 * np.exp(-((px + 6) / 12.0) ** 2))[..., None]
    rgb = rgb * (1 - ped[..., None] * (1 - a[..., None])) + pcol * ped[..., None] * (1 - a[..., None])
    a = np.maximum(a, ped)
    im = Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))
    shadow = np.asarray(im.filter(ImageFilter.GaussianBlur(26)), np.float32) / 255.0 * (yy > 900)
    return {"rgb": rgb, "a": a, "shadow": np.roll(shadow, 14, axis=0)}


def main():
    os.makedirs(OUT, exist_ok=True)
    strip = make_strip()
    # the file holds a seamless strip: the last 16 columns repeat the first ones
    strip.save(os.path.join(OUT, "earth-strip.jpg"), quality=84, optimize=True, progressive=True)
    strip = Image.open(os.path.join(OUT, "earth-strip.jpg")).convert("RGB")
    space = make_space(strip)
    frame = make_frame()
    frame.save(os.path.join(OUT, "frame.webp"), quality=86, alpha_quality=90, method=6)
    fa = np.asarray(Image.open(os.path.join(OUT, "frame.webp")).convert("RGBA"), np.float32)
    al = fa[..., 3:4] / 255.0
    still = space * (1 - al) + fa[..., :3] * al
    Image.fromarray(np.clip(still, 0, 255).astype(np.uint8)).save(os.path.join(OUT, "bg.jpg"), quality=88, optimize=True, progressive=True)
    for f in ("earth-strip.jpg", "frame.webp", "bg.jpg"):
        print(f, os.path.getsize(os.path.join(OUT, f)) // 1024, "KB")


if __name__ == "__main__":
    main()
