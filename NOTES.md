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
- [ ] Build Cover Flow (pending)
- [ ] Verify: JS syntax, serve locally, smoke-test data load

## Next
Verify in a browser (no headless browser available in this env) — check angle sign,
reflection slice, and snap feel.
