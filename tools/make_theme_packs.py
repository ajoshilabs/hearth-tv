#!/usr/bin/env python3
"""Pack each film look (assets/www/<id>/) into a zip for the Theme Store.

  python tools/make_theme_packs.py                     pack everything into dist/themes/
  python tools/make_theme_packs.py --version-bump star-wars   star-wars becomes version 2, then pack

Writes dist/themes/<id>-<version>.zip, <id>-preview.jpg (480x270) and themes.json, the catalog the
TV reads. Upload everything in dist/themes/ to the GitHub release (docs/THEME-STORE.md).
Versions are kept in tools/theme_versions.json. The zips are byte-identical from run to run.
"""
import argparse
import hashlib
import json
import os
import re
import sys
import zipfile

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
WWW = os.path.join(ROOT, "tv-home", "android", "app", "src", "main", "assets", "www")
I18N = os.path.join(ROOT, "tv-home", "web", "i18n.js")
VERSIONS = os.path.join(HERE, "theme_versions.json")
OUT = os.path.join(ROOT, "dist", "themes")
SKIP = {"mock.js"}
STAMP = (2026, 1, 1, 0, 0, 0)
# the picture that stands for each theme in the store
PREVIEW = {
    "hogwarts": "img/castle.jpg",
    "middle-earth": "img/shire.jpg",
    "star-wars": "img/hall.jpg",
    "fortnite-1": "img/bg_day.jpg",
    "fortnite-2": "img/bg/lineup.jpg",
}


def english_words():
    text = open(I18N, encoding="utf-8").read()
    en = text[text.index("S.en = {"):]
    en = en[:en.index("\n  };")]
    return dict(re.findall(r'"?(look_[\w-]+)"?:\s*"((?:[^"\\]|\\.)*)"', en))


def theme_ids():
    return sorted(d for d in os.listdir(WWW) if os.path.isfile(os.path.join(WWW, d, "index.html")))


def pack(tid, version, words):
    src = os.path.join(WWW, tid)
    name = words.get("look_" + tid, tid)
    sub = words.get("look_" + tid + "_sub", "")
    zpath = os.path.join(OUT, "%s-%d.zip" % (tid, version))
    files = []
    for base, _dirs, names in os.walk(src):
        for n in names:
            if n in SKIP:
                continue
            full = os.path.join(base, n)
            files.append((os.path.relpath(full, src).replace(os.sep, "/"), full))
    files.sort()
    meta = json.dumps({"id": tid, "name": name, "sub": sub, "version": version}, indent=2) + "\n"
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        zi = zipfile.ZipInfo("theme.json", STAMP)
        zi.compress_type = zipfile.ZIP_DEFLATED
        z.writestr(zi, meta)
        for rel, full in files:
            zi = zipfile.ZipInfo(rel, STAMP)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            with open(full, "rb") as f:
                z.writestr(zi, f.read())
    with open(zpath, "rb") as f:
        data = f.read()
    # the preview
    prev = "%s-preview.jpg" % tid
    img = Image.open(os.path.join(src, PREVIEW[tid])).convert("RGB")
    w, h = img.size
    want = 480 / 270
    if w / h > want:
        nw = int(h * want)
        img = img.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
    else:
        nh = int(w / want)
        img = img.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
    img.resize((480, 270), Image.LANCZOS).save(os.path.join(OUT, prev), "JPEG", quality=80)
    return zpath, name, sub, len(data), hashlib.sha256(data).hexdigest(), prev


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default="ajoshilabs/hearth-tv")
    ap.add_argument("--tag", default="themes")
    ap.add_argument("--version-bump", action="append", default=[], metavar="ID")
    args = ap.parse_args()

    versions = json.load(open(VERSIONS)) if os.path.isfile(VERSIONS) else {}
    ids = theme_ids()
    for tid in args.version_bump:
        if tid not in ids:
            sys.exit("no theme called %s (have: %s)" % (tid, ", ".join(ids)))
        versions[tid] = int(versions.get(tid, 1)) + 1
    words = english_words()
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        os.remove(os.path.join(OUT, f))
    base = "https://github.com/%s/releases/download/%s/" % (args.repo, args.tag)
    themes = []
    for tid in ids:
        v = int(versions.setdefault(tid, 1))
        zpath, name, sub, size, sha, prev = pack(tid, v, words)
        themes.append({"id": tid, "name": name, "sub": sub, "version": v, "size": size, "sha256": sha,
                       "url": base + os.path.basename(zpath), "preview": base + prev})
        print("%-14s v%d  %6.1f MB" % (tid, v, size / 1e6))
    with open(os.path.join(OUT, "themes.json"), "w", encoding="utf-8") as f:
        json.dump({"v": 1, "themes": themes}, f, indent=2)
        f.write("\n")
    with open(VERSIONS, "w") as f:
        json.dump(versions, f, indent=2, sort_keys=True)
        f.write("\n")
    print("wrote %s" % OUT)


if __name__ == "__main__":
    main()
