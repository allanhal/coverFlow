// Performance regression guards for the mobile (iPhone / Chrome) fast path.
//
// These lock in the optimizations added for smooth mobile interaction so a
// future edit cannot silently reintroduce them:
//   1. render() is diffed — frames with unchanged position attempt no style
//      writes at all (probe: counted CSS setter calls; MutationObserver cannot
//      see identical-value writes, which browsers dedupe).
//   2. pointermove coalesces into one render per frame (touch rate != DOM rate).
//   3. cover width is measured at build/resize only — never per frame
//      (an offsetWidth read after style writes forces a synchronous layout).
//   4. source lint: no per-frame offsetWidth / querySelector / filter mutation,
//      and no eager full-image preload that defeats loading="lazy".
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPage, pointer } from './harness.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const appSrc = readFileSync(join(root, 'app.js'), 'utf8');

const flush = () => new Promise((r) => setTimeout(r, 0));

// Count attribute mutations inside #stage (style/class writes by render()).
function mutationWatcher(window, document) {
  const stage = document.querySelector('#stage');
  let count = 0;
  const observer = new window.MutationObserver((records) => { count += records.length; });
  observer.observe(stage, { attributes: true, subtree: true });
  return { get count() { return count; } };
}

// Count attempted writes of the style properties render() owns. Each loadPage
// creates an isolated JSDOM window, so patching its prototype cannot leak.
function styleWriteCounter(window) {
  const proto = window.CSSStyleDeclaration.prototype;
  let writes = 0;
  for (const p of ['transform', 'opacity', 'filter', 'visibility', 'zIndex', 'pointerEvents']) {
    const desc = Object.getOwnPropertyDescriptor(proto, p);
    Object.defineProperty(proto, p, {
      configurable: true,
      get: desc.get,
      set(v) { writes += 1; return desc.set.call(this, v); },
    });
  }
  return { get count() { return writes; } };
}

describe('mobile performance', () => {
  test('settled frames attempt no style writes (diffed render)', async () => {
    const { window, document } = loadPage();
    const stage = document.querySelector('#stage');
    pointer(window, 'pointerdown', stage, { clientX: 500 });
    pointer(window, 'pointermove', stage, { clientX: 400 }); // real move -> first render
    window.__stepFrames(1);

    const writes = styleWriteCounter(window);
    // Same position twice more: pos is unchanged, so render() must not even
    // attempt a write (a diffing regression writes transform every frame).
    pointer(window, 'pointermove', stage, { clientX: 400 });
    window.__stepFrames(1);
    pointer(window, 'pointermove', stage, { clientX: 400 });
    window.__stepFrames(1);
    assert.equal(writes.count, 0, 'render() must skip writes when nothing changed');

    pointer(window, 'pointermove', stage, { clientX: 300 }); // real move
    window.__stepFrames(1);
    assert.ok(writes.count > 0, 'a real move must still render');
  });

  test('pointermove does not render synchronously; one frame renders once', async () => {
    const { window, document } = loadPage();
    const stage = document.querySelector('#stage');
    pointer(window, 'pointerdown', stage, { clientX: 500 });

    const w = mutationWatcher(window, document);
    for (let i = 0; i < 20; i++) pointer(window, 'pointermove', stage, { clientX: 500 - i * 5 });
    await flush();
    assert.equal(w.count, 0, 'touch events must not write to the DOM between frames');

    window.__stepFrames(1);
    await flush();
    assert.ok(w.count > 0, 'the coalesced frame renders the new position');
  });

  test('cover width is measured at build/resize only, never per frame', async () => {
    const { window, document } = loadPage();
    const afterBuild = window.__layoutReads;
    assert.ok(afterBuild >= 1, 'build() measures the cover width once');

    const stage = document.querySelector('#stage');
    pointer(window, 'pointerdown', stage, { clientX: 500 });
    for (let i = 0; i < 10; i++) pointer(window, 'pointermove', stage, { clientX: 500 - i * 5 });
    window.__stepFrames(5);
    await flush();
    assert.equal(window.__layoutReads, afterBuild, 'no forced layout reads during drag/frames');

    window.dispatchEvent(new window.Event('resize')); // resize is allowed to re-measure
    assert.ok(window.__layoutReads > afterBuild, 'resize re-measures the cover width');
  });

  test('app.js keeps the per-frame fast path (source lint)', () => {
    const start = appSrc.indexOf('function render()');
    const end = appSrc.indexOf('/* ---------- animation loop');
    assert.ok(start !== -1 && end !== -1 && end > start, 'render() located');
    const renderBody = appSrc.slice(start, end);

    assert.ok(!/offsetWidth/.test(renderBody), 'render() must not read offsetWidth (forced layout)');
    assert.ok(!/querySelector/.test(renderBody), 'render() must not querySelector per frame');
    assert.ok(!/style\.filter/.test(renderBody), 'render() must not mutate filter per frame (use overlay opacity)');
    assert.ok(!/new Image\(/.test(appSrc), 'no eager full preload that defeats loading="lazy"');
    assert.ok(/scheduleDragRender\(\)/.test(appSrc), 'drag renders are coalesced via scheduleDragRender');
  });
});