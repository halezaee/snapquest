# SnapQuest — kamera pakai buang untuk majlis

Installable web app (PWA). Hosts sign in (Google or email/username + password), create events,
share a QR; guests scan, enter a name and get one "disposable camera" with a fixed number of shots.

- Front end: vanilla HTML/CSS/ES modules, no build step. Hosted on GitHub Pages: https://halezaee.github.io/snapquest/
  (repo halezaee/snapquest; renamed from event-camera in v1.0.26 — the old /event-camera/ URL redirects here via the tiny halezaee/event-camera redirect repo).
- Back end: Supabase project `event-camera` (name kept; ref luyyfrhhjiczvugkjblq) (Singapore). Private schema `eventcam`, private bucket `photos`,
  Edge Function `api` (supabase/functions/api/index.ts) enforces every rule server-side.
- Themes: `css/themes/<id>.css` (custom properties under `:root[data-theme="<id>"]`) + `js/themes/<id>.js` (art),
  registered in `js/theme.js`. Themes: `pixel` (default), `digicam`, `wedding` (v1.0.19); the host picks one per event.
- Tests: `tests/e2e.py` (Playwright, fake camera).
