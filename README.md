# Cover Flow — Wish Disc

Apple's Cover Flow in the browser: 3D album covers you flip through. No build step, no runtime dependencies.

![Cover Flow](screenshot.png)

**Live:** https://allanhal.github.io/coverFlow/

## Run

Any static server works (the CSP requires an http(s) origin — not `file://`):

```sh
python3 -m http.server
```

Then open <http://localhost:8000/>.

## Controls

Drag / swipe, scroll wheel, arrow keys, `Home`/`End`, or tap a side cover.

## Test

```sh
npm install
npm test
```

17 jsdom tests cover the interface contract (build, geometry, navigation, drag,
wheel, reduced motion), security invariants (CSP resource lint, hostile-data
injection), and mobile-performance regression guards (diffed render, drag
coalescing, no per-frame layout reads).

A git pre-commit hook runs the suite on every commit. Enable it once per clone:

```sh
git config core.hooksPath .githooks
```

## Layout

| File | What it is |
|---|---|
| `index.html` | Page shell + CSP meta |
| `styles.css` | 3D stage, cards, reflection, label |
| `app.js` | Cover Flow engine: drag/inertia/snap, keyboard, wheel |
| `albums.js` | Album data (Discogs): covers, styles, formats, links |
| `test/` | jsdom harness + interface/security suites |