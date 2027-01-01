// Interface tests: the behavioural contract of the Cover Flow UI.
// These run against the real index.html / albums.js / app.js.
// Any future change (including security hardening) must keep them green.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { loadPage, cards, centerIndex, key, pointer } from './harness.js';

const N = 11; // albums.js has 11 albums

describe('build', () => {
  test('renders one button card per album with cover, reflection and label', () => {
    const { document } = loadPage();
    const list = cards(document);
    assert.equal(list.length, N);

    list.forEach((card, i) => {
      assert.equal(card.tagName, 'BUTTON');
      assert.equal(card.type, 'button');
      assert.equal(card.dataset.index, String(i));

      const face = card.querySelector('.face');
      const img = face && face.querySelector('img');
      assert.ok(img, `card ${i} has a cover image`);
      assert.match(img.src, /^https:\/\/i\.discogs\.com\//);
      assert.equal(img.alt, '');
      assert.equal(img.draggable, false);
      assert.equal(img.getAttribute('loading'), i < 3 ? 'eager' : 'lazy');

      const reflect = card.querySelector('.reflect');
      assert.equal(reflect.getAttribute('aria-hidden'), 'true');
      assert.equal(reflect.querySelector('img').src, img.src);

      const label = card.querySelector('.label');
      assert.equal(label.querySelector('strong').textContent, windowTitle(i));
      assert.equal(label.querySelector('.label-artist').textContent, windowArtist(i));
      assert.equal(card.getAttribute('aria-label'), `${windowArtist(i)} — ${windowTitle(i)}`);
    });
  });
});

// albums.js data (kept in sync by reading it back, not hardcoding)
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const vm = { window: {} };
new Function('window', readFileSync(join(root, 'albums.js'), 'utf8'))(vm.window);
const ALBUMS = vm.window.ALBUMS;
const windowTitle = (i) => ALBUMS[i].title;
const windowArtist = (i) => ALBUMS[i].artist;

describe('initial render (pos = 0)', () => {
  test('card 0 is centred; side cards are rotated, scaled and stacked by distance', () => {
    const { document } = loadPage();
    const list = cards(document);

    assert.equal(centerIndex(document), 0);

    // card 1: one step right -> 180px (300 * 0.6), -68deg, scale 0.89
    const t1 = list[1].style.transform;
    assert.match(t1, /translateX\(180\.0px\)/);
    assert.match(t1, /rotateY\(-68\.0deg\)/);
    assert.match(t1, /scale\(0\.890\)/);
    assert.equal(list[1].style.zIndex, '90');

    // card 2: two steps right
    const t2 = list[2].style.transform;
    assert.match(t2, /translateX\(360\.0px\)/);
    assert.match(t2, /scale\(0\.780\)/);
    assert.equal(list[2].style.zIndex, '80');

    // distance dimming via overlay opacity (replaces per-frame filter:brightness)
    // parseFloat: jsdom's CSSOM strips trailing zeros ("0.000" -> "0")
    assert.equal(parseFloat(list[1].querySelector('.dim').style.opacity), 0.13);
    assert.equal(parseFloat(list[0].querySelector('.dim').style.opacity), 0);
  });

  test('covers fade out and cards beyond the visible range are culled', () => {
    const { document } = loadPage();
    const list = cards(document);

    // ad=5: still visible but faded (1 - (5-4)/1.4 = 0.286)
    assert.notEqual(list[5].style.visibility, 'hidden');
    // CSSOM may serialize "0.286"/"1.000" differently across engines: compare numerically.
    assert.equal(parseFloat(list[5].style.opacity), 0.286);
    assert.equal(list[5].style.zIndex, '50');

    // ad=6: culled entirely
    assert.equal(list[6].style.visibility, 'hidden');
    assert.equal(list[6].style.pointerEvents, 'none');
  });

  test('labels fade in only near the centre', () => {
    const { document } = loadPage();
    const list = cards(document);
    // CSSOM may serialize "1.000" as "1": compare numerically.
    assert.equal(parseFloat(list[0].querySelector('.label').style.opacity), 1);
    assert.equal(parseFloat(list[1].querySelector('.label').style.opacity), 0);
  });
});

describe('keyboard navigation', () => {
  test('arrows move one album, clamped at the ends', () => {
    const { window, document } = loadPage();
    key(window, 'ArrowRight'); window.__settle();
    assert.equal(centerIndex(document), 1);
    key(window, 'ArrowRight'); window.__settle();
    key(window, 'ArrowRight'); window.__settle();
    assert.equal(centerIndex(document), 3);
    key(window, 'ArrowLeft'); window.__settle();
    assert.equal(centerIndex(document), 2);
    key(window, 'End'); window.__settle();
    assert.equal(centerIndex(document), N - 1);
    key(window, 'ArrowRight'); window.__settle(); // clamped
    assert.equal(centerIndex(document), N - 1);
    key(window, 'Home'); window.__settle();
    assert.equal(centerIndex(document), 0);
  });
});

describe('pointer interaction', () => {
  test('tap on a side cover centres it; tap on the centre does nothing', () => {
    const { window, document } = loadPage();
    const stage = document.getElementById('stage');
    const card3 = cards(document)[3];

    pointer(window, 'pointerdown', card3, { clientX: 400 });
    window.__advanceClock(100); // < 500ms and < 6px moved => tap
    pointer(window, 'pointerup', card3, { clientX: 400 });
    window.__settle();
    assert.equal(centerIndex(document), 3);

    // tapping the already-centred card must not move
    const card3b = cards(document)[3];
    pointer(window, 'pointerdown', card3b, { clientX: 400 });
    window.__advanceClock(50);
    pointer(window, 'pointerup', card3b, { clientX: 400 });
    window.__settle();
    assert.equal(centerIndex(document), 3);
    void stage;
  });

  test('drag moves the flow live and snaps to the nearest album on release', () => {
    const { window, document } = loadPage();
    const stage = document.getElementById('stage');

    pointer(window, 'pointerdown', stage, { clientX: 500 });
    window.__advanceClock(2000); // slow drag => tiny inertia, snaps
    pointer(window, 'pointermove', stage, { clientX: 300 }); // dx=-200 => pos=+1.11
    window.__stepFrames(1); // drag renders are coalesced into the next frame

    // mid-drag the flow follows the pointer: card 1 is (almost) centred
    const list = cards(document);
    assert.ok(list[1].classList.contains('is-center'));
    assert.ok(!list[0].classList.contains('is-center'));
    assert.match(list[0].style.transform, /translateX\(-200\.0px\)/);

    pointer(window, 'pointerup', stage, { clientX: 300 });
    window.__settle();
    assert.equal(centerIndex(document), 1); // round(1.11) => 1
  });
});

describe('wheel navigation', () => {
  test('scroll step changes album; sub-threshold deltas are ignored', async () => {
    const { window, document } = loadPage();
    const stage = document.getElementById('stage');
    const wheel = (deltaY) =>
      stage.dispatchEvent(new window.WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }));

    wheel(120);
    await new Promise((r) => setTimeout(r, 150)); // 90ms debounce
    window.__settle();
    assert.equal(centerIndex(document), 1);

    wheel(-120);
    await new Promise((r) => setTimeout(r, 150));
    window.__settle();
    assert.equal(centerIndex(document), 0);

    wheel(10); // below the 24px threshold
    await new Promise((r) => setTimeout(r, 150));
    window.__settle();
    assert.equal(centerIndex(document), 0);
  });
});

describe('far-end culling', () => {
  test('at the last album the left tail is culled and the centre is correct', () => {
    const { window, document } = loadPage();
    key(window, 'End'); window.__settle();
    const list = cards(document);
    assert.equal(centerIndex(document), N - 1);
    // card 4: d = 4-10 = -6 -> culled
    assert.equal(list[4].style.visibility, 'hidden');
    // card 5: d = -5 -> visible, faded
    assert.equal(parseFloat(list[5].style.opacity), 0.286);
    // card 9: one step left -> mirrored geometry (+68deg)
    assert.match(list[9].style.transform, /translateX\(-180\.0px\)/);
    assert.match(list[9].style.transform, /rotateY\(68\.0deg\)/);
  });
});

describe('reduced motion', () => {
  test('navigation jumps instantly with no animation', () => {
    const { window, document } = loadPage({ reducedMotion: true });
    key(window, 'ArrowRight');
    // no frames needed: position is set synchronously
    assert.equal(centerIndex(document), 1);
    key(window, 'End');
    assert.equal(centerIndex(document), N - 1);
  });
});