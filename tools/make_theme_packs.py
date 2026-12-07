#!/usr/bin/env python3
"""Build the Theme Store packs (catalog v2, docs/THEME-STORE.md and docs/GALLERY-PACKS.md).

  python tools/make_theme_packs.py                     build packs/ (looks and styles) and packs/catalog.json
  python tools/make_theme_packs.py --version-bump star-wars   star-wars (a look) becomes version 2, then build
  python tools/make_theme_packs.py --legacy            also write the old dist/themes/ + themes.json (catalog v1)

Looks come from assets/www/<id>/ (versions in tools/theme_versions.json). Styles come from
style-src/<id>/ (style.json + img/ + CREDITS.md; the version is the one in style.json, and
style-src/<id>/preview.jpg, when present, becomes the 480x270 preview). Publishing is
`git add packs && git commit && git push`: the TV reads packs/ from raw.githubusercontent.com.
The zips are byte-identical from run to run (fixed timestamps, sorted entries, files as on disk).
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
PACKS = os.path.join(ROOT, "packs")
STYLE_SRC = os.path.join(ROOT, "style-src")
RAW = "https://raw.githubusercontent.com/ajoshilabs/hearth-tv/main/packs/"
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,31}$")
SKIP_NAMES = {".DS_Store", "Thumbs.db", "preview.jpg"}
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


def preview_jpg(src_path, dest):
    img = Image.open(src_path).convert("RGB")
    w, h = img.size
    want = 480 / 270
    if w / h > want:
        nw = int(h * want)
        img = img.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
    else:
        nh = int(w / want)
        img = img.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
    img.resize((480, 270), Image.LANCZOS).save(dest, "JPEG", quality=80)


def write_zip(zpath, entries):
    """entries: [(name, bytes)]; sorted, fixed timestamps, so the same input gives the same bytes."""
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name, data in sorted(entries):
            zi = zipfile.ZipInfo(name, STAMP)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            z.writestr(zi, data)
    with open(zpath, "rb") as f:
        data = f.read()
    return len(data), hashlib.sha256(data).hexdigest()


def tree(src):
    out = []
    for base, dirs, names in os.walk(src):
        dirs[:] = sorted(d for d in dirs if not d.startswith("."))
        for n in sorted(names):
            if n in SKIP_NAMES or n.startswith("."):
                continue
            full = os.path.join(base, n)
            out.append((os.path.relpath(full, src).replace(os.sep, "/"), full))
    return out


def style_ids():
    if not os.path.isdir(STYLE_SRC):
        return []
    return sorted(d for d in os.listdir(STYLE_SRC) if os.path.isfile(os.path.join(STYLE_SRC, d, "style.json")))


def build_look(tid, version, words):
    src = os.path.join(WWW, tid)
    name = words.get("look_" + tid, tid)
    sub = words.get("look_" + tid + "_sub", "")
    entries = [(rel, open(full, "rb").read()) for rel, full in tree(src) if os.path.basename(full) not in SKIP]
    meta = json.dumps({"id": tid, "name": name, "sub": sub, "version": version}, indent=2) + "\n"
    entries.append(("theme.json", meta.encode("utf-8")))
    zname = "%s-%d.zip" % (tid, version)
    size, sha = write_zip(os.path.join(PACKS, "looks", zname), entries)
    preview_jpg(os.path.join(src, PREVIEW[tid]), os.path.join(PACKS, "previews", tid + ".jpg"))
    return {"id": tid, "kind": "look", "name": name, "sub": sub, "category": "Film looks", "version": version,
            "size": size, "sha256": sha, "url": RAW + "looks/" + zname, "preview": RAW + "previews/%s.jpg" % tid}


def build_style(sid):
    src = os.path.join(STYLE_SRC, sid)
    meta = json.load(open(os.path.join(src, "style.json"), encoding="utf-8"))
    if meta.get("id") != sid or not ID_RE.match(sid):
        sys.exit("style-src/%s/style.json: id must be %r" % (sid, sid))
    if not isinstance(meta.get("widgets"), list):
        sys.exit("style-src/%s/style.json: needs a widgets list" % sid)
    version = int(meta.get("version", 1))
    entries = [(rel, open(full, "rb").read()) for rel, full in tree(src)]
    zname = "%s-%d.zip" % (sid, version)
    size, sha = write_zip(os.path.join(PACKS, "styles", zname), entries)
    prev_src = os.path.join(src, "preview.jpg")
    prev = None
    if os.path.isfile(prev_src):
        preview_jpg(prev_src, os.path.join(PACKS, "previews", sid + ".jpg"))
        prev = RAW + "previews/%s.jpg" % sid
    return {"id": sid, "kind": "style", "name": meta.get("name", sid), "sub": meta.get("sub", ""),
            "category": meta.get("category", "Styles"), "version": version,
            "size": size, "sha256": sha, "url": RAW + "styles/" + zname, "preview": prev}


def build_packs(versions, ids, words):
    for d in ("looks", "styles", "previews"):
        os.makedirs(os.path.join(PACKS, d), exist_ok=True)
        for f in os.listdir(os.path.join(PACKS, d)):
            os.remove(os.path.join(PACKS, d, f))
    packs = []
    for tid in ids:
        v = int(versions.setdefault(tid, 1))
        e = build_look(tid, v, words)
        packs.append(e)
        print("look  %-22s v%d  %6.2f MB" % (tid, v, e["size"] / 1e6))
    for sid in style_ids():
        e = build_style(sid)
        packs.append(e)
        flag = "" if e["size"] <= 6e6 else "   OVER THE 6 MB BUDGET"
        print("style %-22s v%d  %6.2f MB%s%s" % (sid, e["version"], e["size"] / 1e6, "" if e["preview"] else "  (no preview)", flag))
    with open(os.path.join(PACKS, "catalog.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump({"v": 2, "packs": packs}, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print("wrote %s (%d packs)" % (PACKS, len(packs)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default="ajoshilabs/hearth-tv")
    ap.add_argument("--tag", default="themes")
    ap.add_argument("--legacy", action="store_true", help="also write dist/themes/ and themes.json (catalog v1)")
    ap.add_argument("--version-bump", action="append", default=[], metavar="ID")
    args = ap.parse_args()

    versions = json.load(open(VERSIONS)) if os.path.isfile(VERSIONS) else {}
    ids = theme_ids()
    for tid in args.version_bump:
        if tid not in ids:
            sys.exit("no theme called %s (have: %s)" % (tid, ", ".join(ids)))
        versions[tid] = int(versions.get(tid, 1)) + 1
    words = english_words()
    build_packs(versions, ids, words)
    if not args.legacy:
        with open(VERSIONS, "w") as f:
            json.dump(versions, f, indent=2, sort_keys=True)
            f.write("\n")
        return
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
