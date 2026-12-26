(() => {
  'use strict';
  const stage = document.getElementById('stage');
  const $ = (id) => document.getElementById(id);
  const els = {
    nowArtist: $('nowArtist'), nowTitle: $('nowTitle'), nowFormat: $('nowFormat'),
    nowStyles: $('nowStyles'), counter: $('counter'), prev: $('prevBtn'), next: $('nextBtn'),
    progress: $('progress'), fill: $('progressFill'), knob: $('progressKnob'),
    detailsBtn: $('detailsBtn'), detail: $('detail'), scrim: $('scrim'),
    dClose: $('detailClose'), dCover: $('detailCover'), dArtist: $('detailArtist'),
    dTitle: $('detailTitle'), dStyles: $('detailStyles'), dFacts: $('detailFacts'),
    dLink: $('detailLink'),
  };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let albums = [];          // filtered list currently shown
  let cards = [];           // DOM nodes parallel to albums
  let pos = 0;              // float position; integer = centred album
  let target = 0;           // snap target (integer)
  let mode = 'idle';        // idle | snap | inertia | drag
  let vel = 0;              // inertia velocity (albums per frame)
  let rafId = null;

  /* ---------- build ---------- */
  function build(list) {
    stage.replaceChildren();
    cards = list.map((a, i) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'card';
      card.dataset.index = i;
      card.setAttribute('aria-label', `${a.artist} — ${a.title}`);
      card.innerHTML =
        `<span class="face"><img src="${a.cover}" alt="" draggable="false" loading="${i < 3 ? 'eager' : 'lazy'}"></span>` +
        `<span class="reflect" aria-hidden="true"><img src="${a.cover}" alt="" draggable="false"></span>` +
        `<span class="label"><strong></strong><span class="label-artist"></span></span>`;
      card.querySelector('.label strong').textContent = a.title;
      card.querySelector('.label-artist').textContent = a.artist;
      stage.appendChild(card);
      return card;
    });
    pos = target = 0;
    mode = 'idle';
    updateInfo();
    render();
  }

  function applyFilter(name) {
    albums = (window.ALBUMS || []).filter(
      (a) => name === 'all' || a.formats.some((f) => f.name === name));
    document.querySelectorAll('.filters button').forEach((b) =>
      b.classList.toggle('active', b.dataset.filter === name));
    closeDetail();
    build(albums);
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
    // info follows the nearest album (updates while dragging too)
    const idx = clamp(Math.round(pos), 0, albums.length - 1);
    if (idx !== render._lastIdx) { render._lastIdx = idx; updateInfo(idx); }
    if (albums.length > 1) {
      const pct = (idx / (albums.length - 1)) * 100;
      els.fill.style.width = pct + '%';
      els.knob.style.left = pct + '%';
      els.progress.setAttribute('aria-valuenow', idx);
      els.progress.setAttribute('aria-valuemax', albums.length - 1);
    }
    els.prev.disabled = idx <= 0;
    els.next.disabled = idx >= albums.length - 1;
  }

  function updateInfo(idx = clamp(Math.round(pos), 0, albums.length - 1)) {
    const a = albums[idx];
    if (!a) return;
    els.nowArtist.textContent = a.artist;
    els.nowTitle.textContent = a.title;
    els.nowFormat.textContent = a.formats.map((f) => f.name).join(' · ') || '—';
    els.nowStyles.textContent = a.styles.join(' · ');
    els.counter.textContent = `${idx + 1} / ${albums.length}`;
    els.detailsBtn.textContent = 'Details';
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

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function goTo(i) {
    target = clamp(i, 0, albums.length - 1);
    mode = reduced ? 'idle' : 'snap';
    if (reduced) { pos = target; render(); } else kick();
  }

  /* ---------- drag ---------- */
  let drag = null;
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    stage.setPointerCapture(e.pointerId);
    stage.classList.add('dragging');
    drag = { x: e.clientX, startPos: pos, lastX: e.clientX, lastT: performance.now(), moved: 0, id: e.pointerId };
    mode = 'drag';
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    drag.moved = Math.max(drag.moved, Math.abs(dx));
    const now = performance.now();
    const dt = Math.max(1, now - drag.lastT);
    vel = ((e.clientX - drag.lastX) / dt) * (1000 / 60) / spacing(); // albums/frame, signed by px
    drag.lastX = e.clientX; drag.lastT = now;
    pos = clamp(drag.startPos - dx / spacing(), -0.4, albums.length - 0.6);
    render();
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    stage.classList.remove('dragging');
    const wasClick = drag.moved < 6 && performance.now() - (drag.t0 ?? 0) < 500;
    const idx = Number(e.target.closest('.card')?.dataset.index);
    const d = drag; drag = null;
    if (wasClick && Number.isFinite(idx)) {
      if (idx !== Math.round(pos)) goTo(idx);
      else toggleDetail(idx);
      return;
    }
    // inertia: vel is px-derived; dragging left (dx<0) should move pos forward
    vel = -vel;
    if (Math.abs(vel) > 0.015) { mode = 'inertia'; kick(); }
    else goTo(Math.round(pos));
  }
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
  // remember press time for click detection
  stage.addEventListener('pointerdown', (e) => { if (drag) drag.t0 = performance.now(); }, true);

  /* ---------- wheel / keys / buttons ---------- */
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
    else if (e.key === 'Escape') closeDetail();
  });
  els.prev.addEventListener('click', () => goTo(Math.round(pos) - 1));
  els.next.addEventListener('click', () => goTo(Math.round(pos) + 1));
  els.progress.addEventListener('click', (e) => {
    const r = els.progress.getBoundingClientRect();
    goTo(Math.round(((e.clientX - r.left) / r.width) * (albums.length - 1)));
  });
  els.progress.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); goTo(Math.round(pos) + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(Math.round(pos) - 1); }
  });

  /* ---------- detail panel ---------- */
  function openDetail(i) {
    const a = albums[i]; if (!a) return;
    els.dCover.src = a.cover; els.dCover.alt = `${a.artist} — ${a.title}`;
    els.dArtist.textContent = a.artist;
    els.dTitle.textContent = a.title;
    els.dStyles.replaceChildren(...a.styles.map((s) => {
      const c = document.createElement('span'); c.className = 'chip'; c.textContent = s; return c;
    }));
    els.dFacts.replaceChildren(...a.formats.flatMap((f) => {
      const rows = [[f.name, [f.qty, ...f.descriptions].filter(Boolean).join(' ') || '—']];
      if (f.text) rows.push(['Details', f.text]);
      return rows.map(([dt, dd]) => {
        const div = document.createElement('div');
        const dEl = document.createElement('dt'); dEl.textContent = dt;
        const ddEl = document.createElement('dd'); ddEl.textContent = dd;
        div.append(dEl, ddEl); return div;
      });
    }));
    els.dLink.href = a.discogs;
    els.detail.classList.add('open');
    els.detail.setAttribute('aria-hidden', 'false');
    els.scrim.hidden = false;
    els.detailsBtn.textContent = 'Close';
  }
  function closeDetail() {
    els.detail.classList.remove('open');
    els.detail.setAttribute('aria-hidden', 'true');
    els.scrim.hidden = true;
    els.detailsBtn.textContent = 'Details';
  }
  function toggleDetail(i) { els.detail.classList.contains('open') ? closeDetail() : openDetail(i); }
  els.detailsBtn.addEventListener('click', () => toggleDetail(Math.round(pos)));
  els.dClose.addEventListener('click', closeDetail);
  els.scrim.addEventListener('click', closeDetail);

  document.querySelectorAll('.filters button').forEach((b) =>
    b.addEventListener('click', () => applyFilter(b.dataset.filter)));

  // Preload covers (only 11, cheap)
  (window.ALBUMS || []).forEach((a) => { const im = new Image(); im.src = a.cover; });

  addEventListener('resize', () => render());
  applyFilter('all');
})();
