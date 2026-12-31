(() => {
  'use strict';
  const stage = document.getElementById('stage');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const albums = window.ALBUMS || [];
  let cards = [];
  let pos = 0;              // float position; integer = centred album
  let target = 0;           // snap target (integer)
  let mode = 'idle';        // idle | snap | inertia | drag
  let vel = 0;              // inertia velocity (albums per frame)
  let rafId = null;

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  /* ---------- build ---------- */
  function buildCard(a, i) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'card';
    card.dataset.index = i;
    card.setAttribute('aria-label', `${a.artist} — ${a.title}`);
    // Build with DOM APIs only — no album data passes through an HTML parser,
    // so hostile data cannot inject markup (regression: test/security.test.js).
    const face = document.createElement('span');
    face.className = 'face';
    const cover = document.createElement('img');
    cover.src = a.cover;
    cover.alt = '';
    cover.draggable = false;
    cover.setAttribute('loading', i < 3 ? 'eager' : 'lazy'); // attribute, not property: portable across engines
    face.appendChild(cover);

    const reflect = document.createElement('span');
    reflect.className = 'reflect';
    reflect.setAttribute('aria-hidden', 'true');
    const reflection = document.createElement('img');
    reflection.src = a.cover;
    reflection.alt = '';
    reflection.draggable = false;
    reflect.appendChild(reflection);

    const label = document.createElement('span');
    label.className = 'label';
    const title = document.createElement('strong');
    title.textContent = a.title;
    const artist = document.createElement('span');
    artist.className = 'label-artist';
    artist.textContent = a.artist;
    label.append(title, artist);

    card.append(face, reflect, label);
    return card;
  }

  function build() {
    stage.replaceChildren();
    cards = albums.map(buildCard);
    stage.append(...cards); // buildCard only constructs; insertion is explicit
    pos = target = 0;
    mode = 'idle';
    render();
  }

  /* ---------- geometry / render ---------- */
  function coverPx() {
    const card = cards[0];
    return card ? card.offsetWidth : 300;
  }
  function spacing() { return coverPx() * 0.6; }

  function render() {
    const sp = spacing();
    cards.forEach((card, i) => {
      const d = i - pos;
      const ad = Math.abs(d);
      const visible = ad <= 5.4;
      card.style.visibility = visible ? '' : 'hidden';
      card.style.pointerEvents = visible ? '' : 'none';
      const angle = 68 * Math.min(ad, 1) * (d < 0 ? 1 : -1);
      const scale = Math.max(0.58, 1 - Math.min(ad, 3) * 0.11);
      const bright = 1 - Math.min(ad, 3) * 0.13;
      const opacity = ad > 4 ? Math.max(0, 1 - (ad - 4) / 1.4) : 1;
      // translateY centres cover + reflection + label block in the stage
      card.style.transform =
        `translateX(${(d * sp).toFixed(1)}px) translateY(calc(-50% - (var(--reflect) + 50px) / 2)) rotateY(${angle.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
      card.style.filter = `brightness(${bright.toFixed(3)})`;
      card.style.opacity = opacity.toFixed(3);
      card.style.zIndex = String(100 - Math.round(ad * 10));
      card.classList.toggle('is-center', ad < 0.5);
      // label fades in over the last half-step and stays solid when settled
      const label = card.querySelector('.label');
      if (label) label.style.opacity = Math.max(0, 1 - ad / 0.5).toFixed(3);
    });
  }

  /* ---------- animation loop ---------- */
  function loop() {
    if (mode === 'inertia') {
      pos += vel;
      vel *= 0.94;
      if (Math.abs(vel) < 0.02 || pos <= 0 || pos >= albums.length - 1) {
        goTo(clamp(Math.round(pos), 0, albums.length - 1));
      }
    } else if (mode === 'snap') {
      const diff = target - pos;
      if (Math.abs(diff) < 0.002) { pos = target; mode = 'idle'; render(); rafId = null; return; }
      pos += diff * (reduced ? 1 : 0.2);
    }
    render();
    rafId = requestAnimationFrame(loop);
  }
  function kick() { if (!rafId) rafId = requestAnimationFrame(loop); }

  function goTo(i) {
    target = clamp(i, 0, albums.length - 1);
    mode = reduced ? 'idle' : 'snap';
    if (reduced) { pos = target; render(); } else kick();
  }

  /* ---------- drag / swipe ---------- */
  let drag = null;
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    stage.setPointerCapture(e.pointerId);
    stage.classList.add('dragging');
    drag = { x: e.clientX, t0: performance.now(), startPos: pos, lastX: e.clientX, lastT: drag?.lastT ?? performance.now(), moved: 0, id: e.pointerId };
    mode = 'drag';
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    drag.moved = Math.max(drag.moved, Math.abs(dx));
    const now = performance.now();
    const dt = Math.max(1, now - drag.lastT);
    vel = ((e.clientX - drag.lastX) / dt) * (1000 / 60) / spacing(); // albums/frame
    drag.lastX = e.clientX; drag.lastT = now;
    pos = clamp(drag.startPos - dx / spacing(), -0.4, albums.length - 0.6);
    render();
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    stage.classList.remove('dragging');
    const d = drag; drag = null;
    if (d.moved < 6 && performance.now() - d.t0 < 500) {
      // tap: only navigate — a side cover goes to centre, centre does nothing
      const idx = Number(e.target.closest('.card')?.dataset.index);
      if (Number.isFinite(idx) && idx !== Math.round(pos)) goTo(idx);
      return;
    }
    vel = -vel; // dragging left (dx < 0) moves pos forward
    if (Math.abs(vel) > 0.015) { mode = 'inertia'; kick(); }
    else goTo(Math.round(pos));
  }
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);

  /* ---------- wheel / keys ---------- */
  let wheelAcc = 0, wheelTimer = null;
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    wheelAcc += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => {
      if (Math.abs(wheelAcc) > 24) goTo(Math.round(pos) + (wheelAcc > 0 ? 1 : -1));
      wheelAcc = 0;
    }, 90);
  }, { passive: false });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') goTo(Math.round(pos) + 1);
    else if (e.key === 'ArrowLeft') goTo(Math.round(pos) - 1);
    else if (e.key === 'Home') goTo(0);
    else if (e.key === 'End') goTo(albums.length - 1);
  });

  // Preload covers (only 11, cheap)
  albums.forEach((a) => { const im = new Image(); im.src = a.cover; });

  addEventListener('resize', () => render());
  build();
})();
