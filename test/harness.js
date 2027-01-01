// Test harness: loads the real page (index.html + albums.js + app.js) into
// jsdom with deterministic shims for everything jsdom does not implement.
//
// Determinism guarantees used by the tests:
//   - layout: every element reports offsetWidth 300  -> spacing() = 180px
//     (reads are counted in window.__layoutReads so perf tests can assert
//     that layout is measured once, never per frame)
//   - clock:  performance.now() is a manual counter   -> drag velocity is exact
//   - frames: requestAnimationFrame is a manual queue -> tests step/ssettle
//
// No pretendToBeVisual: jsdom's internal rAF timers would keep the process
// alive; the manual queue replaces it entirely.
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SITE_ORIGIN = 'https://allanhal.github.io';
export const PAGE_URL = SITE_ORIGIN + '/coverFlow/index.html';

export function loadPage({ reducedMotion = false, albums } = {}) {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const dom = new JSDOM(html, {
    url: PAGE_URL,
    runScripts: 'outside-only',
  });
  const { window } = dom;
  const { document } = window;

  // --- matchMedia (not implemented in jsdom) ---
  window.matchMedia = (query) => ({
    matches: reducedMotion && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  });

  // --- layout: jsdom computes no geometry; fixed cover width keeps math exact ---
  window.__layoutReads = 0;
  Object.defineProperty(window.HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get() { window.__layoutReads += 1; return 300; },
  });

  // --- manual clock: velocity/drag math becomes reproducible ---
  let clock = 0;
  Object.defineProperty(window.performance, 'now', {
    configurable: true,
    writable: true,
    value: () => clock,
  });
  window.__advanceClock = (ms) => { clock += ms; };

  // --- manual animation frames: tests decide when frames happen ---
  const frames = new Map();
  let nextFrameId = 1;
  window.requestAnimationFrame = (cb) => {
    const id = nextFrameId++;
    frames.set(id, cb);
    return id;
  };
  window.cancelAnimationFrame = (id) => { frames.delete(id); };
  // Run `count` animation frames. Snap easing converges in ~30, inertia a
  // little more; callers use settle() for "animation finished".
  window.__stepFrames = (count = 1) => {
    for (let i = 0; i < count; i++) {
      const batch = [...frames.values()];
      frames.clear();
      for (const cb of batch) cb(clock);
    }
  };
  window.__settle = () => window.__stepFrames(300);

  // --- pointer capture (not implemented in jsdom) ---
  window.Element.prototype.setPointerCapture = function () {};
  window.Element.prototype.releasePointerCapture = function () {};

  // --- run the page's scripts in document order ---
  if (albums !== undefined) {
    window.ALBUMS = albums; // custom data (e.g. hostile fixtures)
  } else {
    window.eval(readFileSync(join(root, 'albums.js'), 'utf8'));
  }
  window.eval(readFileSync(join(root, 'app.js'), 'utf8'));

  return { window, document };
}

// Helpers shared by tests.
export function cards(document) {
  return [...document.querySelectorAll('#stage .card')];
}

export function centerIndex(document) {
  return cards(document).findIndex((c) => c.classList.contains('is-center'));
}

export function key(window, k) {
  window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true }));
}

export function pointer(window, type, target, { clientX = 0, clientY = 0, button = 0 } = {}) {
  target.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY, button }));
}