# Theme Store

Home settings, Theme Store lists the film looks (Hogwarts, Middle-earth, Star Wars, Fortnite OG,
Fortnite Chapter 2) as downloads. Install puts one on the TV; Uninstall deletes it and gives the
space back. Packs live on a GitHub release; the TV reads one small file, the catalog.

## What the TV reads

    https://github.com/ajoshilabs/hearth-tv/releases/download/themes/themes.json

Built into the app (`-PthemeStore=<url>` at build time changes it; `-PthemeStore=` empty hides the
store). For testing, the pref `theme_store_url` in the app's `home` prefs overrides it and may be plain `http`.

    {"v":1,"themes":[{"id":"hogwarts","name":"Hogwarts","sub":"...","version":1,
      "size":2690444,"sha256":"...","url":".../hogwarts-1.zip","preview":".../hogwarts-preview.jpg"}]}

## How it works on the TV

- Install downloads the zip to the cache (no more than 30 MB, over https, redirects followed),
  checks its size and SHA-256 against the catalog, unpacks it to `files/themes/.tmp-<id>` and
  renames that to `files/themes/<id>`. Nothing half installed is ever shown.
- Refused: absolute paths, `..`, backslashes, symlinks, hidden names, and any file type other than
  html js css json md txt png jpg jpeg webp gif woff woff2 ttf svg ogg mp3 wav. The pack's
  `theme.json` must carry the same id and it needs an `index.html`.
- Uninstall deletes `files/themes/<id>`. If it was the home, Night scenes takes over.
- A look is served from `files/themes/<id>/` first, then from the app. `theme-shim.js` always
  stays in the app.
- Themes are left out of Android backups.

## Making and publishing packs

1. Make the packs (after changing a theme, bump its version first):

       .venv\Scripts\python.exe tools\make_theme_packs.py
       .venv\Scripts\python.exe tools\make_theme_packs.py --version-bump star-wars

   This writes `dist/themes/`: one `<id>-<version>.zip` and `<id>-preview.jpg` per theme (480x270),
   and `themes.json`. Versions are kept in `tools/theme_versions.json`. `--repo` and `--tag` change
   where the catalog points (defaults `ajoshilabs/hearth-tv` and `themes`).
2. On GitHub, create a public repository `ajoshilabs/hearth-tv`.
3. Releases, Draft a new release. Tag `themes` (create it on publish), title "Themes".
4. Drag everything in `dist/themes/` into the release's files (all the zips, the previews and
   `themes.json`). Publish.
5. Check the catalog opens in a browser at the URL above.

To update a theme: change it, run `make_theme_packs.py --version-bump <id>`, edit the `themes`
release and upload the new zip and the new `themes.json` (delete the old zip and the old
`themes.json`). TVs show "Update to v2" the next time Theme Store is opened.

## Shrinking the app

Today every theme is also built into the app, so the store shows them as "Built in" and they
cannot free space. Once the packs are published and the catalog opens, build with:

    ./gradlew :app:assembleRelease -PbundleThemes=false ...

That leaves the theme folders out of the app (about 17 MB smaller: 45.0 MB to 28.0 MB). From then on
a theme is only on the TV when installed from the store, and Uninstall frees its space. A TV that
had a look built in loses it on that update until it is installed again.

## Private or public

The repository and release are public, so anyone can download the packs. They hold Warner,
Lucasfilm and Epic Games artwork and are made for personal use. If that is not wanted, keep the
repository private: the TV cannot read a private release, so you would have to host `themes.json`
and the zips somewhere reachable by an https address and build with `-PthemeStore=<that url>`.
