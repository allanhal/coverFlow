# Cover Flow — Wish Disc

Goal: recreate Apple's Cover Flow (iTunes/Mac OS X) in the browser, landscape-first,
browsing albums from http://my-wish-disc.vercel.app/

## Source data
- Site is a Vite SPA; album list is embedded in its JS bundle (`Hf=[...]`, Discogs data).
- Extracted 11 albums → `coverflow/albums.js` (id, artist, title, primary cover uri,
  thumb, styles, formats, Discogs release URL). Fallback cover = first image if no primary.

## Decisions
- Dependency-free static site (index.html / styles.css / app.js / albums.js) — no build step.
- Landscape-first layout: header → 3D stage → info bar → controls. Portrait still works, smaller covers.
- 3D: `perspective` stage, cards bottom-anchored (`transform-origin: 50% 100%`),
  side cards `rotateY(±68°)`, scale/brightness by distance, z-index by distance.
- Reflection: duplicated image below each cover, flipped + gradient mask (cross-browser,
  instead of `-webkit-box-reflect`).
- Interaction: pointer drag with velocity/inertia, wheel, arrow keys, click side → center,
  click center → detail panel (styles, format, Discogs link). Snap-to-nearest on release.
- Filter: All / Vinyl / CD.

## Status
- [x] Extract albums
- [x] Build Cover Flow (index.html / styles.css / app.js / albums.js at repo root)
- [x] Verify: JS syntax OK, served locally (all assets 200), all 11 Discogs covers return 200
- [x] Repo created: https://github.com/allanhal/coverFlow, main pushed
- [x] GitHub Pages: user chose public (private + free plan returns 422). Repo made
      public, Pages enabled on main:/, build status "built".
      Live: https://allanhal.github.io/coverFlow/ (all assets verified 200)

## Security
- [x] Installed `security-audit` skill (Cloudflare, MIT) at `.agents/skills/security-audit/`; reviewed before install (no network/exec in scripts, test fixtures only).
- [x] Focused review (guidance mode, client-side): no exploitable issues. Hardening applied:
  1. `app.js` now builds cards with DOM APIs only (`buildCard`, no `innerHTML`) — album data can never inject markup.
  2. CSP meta added to index.html: `default-src 'self'; script-src 'self'; style-src 'self'; img-src https://i.discogs.com data:; object-src 'none'; base-uri 'self'`.
  - Verified: node --check OK, no innerHTML remains, all assets 200 locally. CSP enforcement itself needs a browser pass.

## Next
Verify in a browser — check angle sign, reflection slice, and snap feel.
