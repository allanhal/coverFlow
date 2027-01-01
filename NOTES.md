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
- [x] `security-audit` skill (Cloudflare, MIT) installed at `.agents/skills/` — gitignored, stays local. Focused review found no exploitable issues (static site, no deps/backend/secrets).
- [!] First hardening attempt (8f597f1) shipped a blank page: `build()` built cards
      via `albums.map(buildCard)` but never appended them to the stage. Reverted (1b65321).
- [x] Test suite added (jsdom + node:test, `npm test`): 13 tests — interface
      contract (build/geometry/nav/drag/wheel/reduced-motion), CSP lint, and
      hostile-data injection regression.
- [x] Security re-applied behind the gates, each verified red→green:
      - CSP meta — gated by CSP lint (policy must allow every script/style/
        image/favicon the page loads; jsdom doesn't enforce CSP, so the lint is the gate).
      - DOM-only card construction (`buildCard`) — gated by injection test.
      - 13/13 green; local serve check 200s.
- Note: CSP `default-src 'self'` needs an http(s) origin — open via a local
  server (`python3 -m http.server`), not file://, or the policy blocks local files.

## Performance (mobile, iPhone 16 / Chrome)
- Diagnosed per-frame costs in render(): forced synchronous layout (offsetWidth read
  after style writes), per-frame `filter: brightness()` on 11 layer-promoted cards
  (re-rasterises covers on the mobile GPU — the dominant cost), 11 querySelector
  calls per frame, ~6 unconditional style writes per card per frame, pointermove
  rendering at touch-event rate (120Hz), and an eager `new Image()` preload of all
  11 covers defeating `loading="lazy"`.
- Fixes (behaviour preserved, 13/13 green):
  - cover width measured once per build/resize (`measure()`), never per frame.
  - distance dimming switched from per-frame `filter: brightness(b)` to a black
    overlay at `opacity = 1-b` (mathematically identical, compositor-friendly).
  - `.dim`/`.label` refs cached at build; render() diffs every value and skips
    writes that didn't change; culled cards skip all work (but clear is-center/label).
  - drag renders coalesced to one per frame (`scheduleDragRender`).
  - eager full preload removed; in-viewport lazy covers still load.
- Verified: 13/13 green; headless-Chrome screenshot of local server matches the
  pre-change screenshot pixel-for-pixel in geometry/reflection/label and dimming.
- Perf regression guards: `test/performance.test.js` (4 tests, total suite 17).
  Each was verified red→green by re-introducing the hazard it guards:
  1. diffed render — counted CSS setter writes (identical-value writes are
     invisible to MutationObserver, so the probe counts attempted writes);
  2. drag coalescing — 20 pointermoves produce 0 mutations until one frame;
  3. no per-frame layout reads — harness counts offsetWidth reads
     (`window.__layoutReads`), only build/resize may read;
  4. source lint — render() body free of offsetWidth/querySelector/style.filter,
     and no eager `new Image()` preload.

## Next
Verify in a browser (via local server or live URL) — check angle sign, reflection
slice, snap feel, and that covers load under the CSP. Then push when happy.
Commit the perf changes (working tree) once approved.
