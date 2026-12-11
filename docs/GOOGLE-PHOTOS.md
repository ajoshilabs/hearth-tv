# Google Photos in Hearth

Where: Home settings, Background, Your photos, "Google Photos album link".

## Verdict (checked December 2026)

- **Google sign-in on the TV is not possible.** Since 31 March 2025 the Library API only reads
  content the app itself created; `photoslibrary.readonly` and `photoslibrary.sharing` are gone
  ([authorization scopes](https://developers.google.com/photos/overview/authorization)). The
  supported way to read a user's own photos is the Photos Picker API (scope
  `photospicker.mediaitems.readonly`, [sessions.create](https://developers.google.com/photos/picker/reference/rest/v1/sessions/create)).
  It has a `requestId` meant for limited-input devices, but Google's OAuth device flow, the only
  sign-in a TV can show as a code, is allowed for just `email/openid/profile`, two Drive scopes
  and two YouTube scopes ([OAuth 2.0 for TVs and limited-input devices](https://developers.google.com/identity/protocols/oauth2/limited-input-device)).
  No Photos scope is on that list, so a TV app cannot get a Picker token by device code. The only
  routes left need a web server you host as the OAuth redirect (plus an OAuth client and Google's
  consent review), which does not fit a self-contained TV app. Nothing for sign-in was built.
- **Shared-album links work without any login**, and that is what Hearth uses. A link from
  Share, Create link (`photos.app.goo.gl/...` or `photos.google.com/share/...`) opens a public page
  whose HTML carries the pictures' `lh3.googleusercontent.com/pw/...` addresses. Adding
  `=w1920-h1080` to one returns it resized. This is an unofficial, undocumented page format: if
  Google changes it, the row says "No photos found" and the extractor in
  `photos/GooglePhotos.kt` needs updating. Only public, link-shared albums can be read.

## What it does

Paste or type the link (or send it from the phone remote). The TV fetches the page, saves up to 50
photos (1920x1080, at most 120 MB) in its own storage, shows them as scenes beside your other
photos, and looks again once a day (when Hearth starts). If a daily look fails, yesterday's
photos stay. Removing the album deletes the saved copies. Anyone with the link can see the album,
so only use an album you are happy to share that way.

## If sign-in ever becomes possible

You would create the OAuth client yourself, in your own Google Cloud project (type "TVs and
Limited Input devices"), and put its client id in `config.json` as `google_photos.client_id`. Hearth
does not read that key today.
