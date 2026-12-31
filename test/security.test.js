// Security regression tests.
//
// 1. CSP lint: jsdom does not enforce CSP, so we verify the declared policy
//    covers every resource the page actually loads. If a policy gets tighter
//    than the page needs (the failure mode that broke the live site), this
//    test goes red.
// 2. Hostile data: album data must never be parsed as HTML. Red while the
//    build uses innerHTML interpolation; green with DOM-API construction.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPage, PAGE_URL } from './harness.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PAGE_ORIGIN = new URL(PAGE_URL).origin;

/* ---------- CSP source-list matching (static-page subset) ---------- */

function parsePolicy(csp) {
  const directives = new Map();
  for (const part of csp.split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length) directives.set(tokens[0], tokens.slice(1));
  }
  return directives;
}

function sourceAllowed(source, url) {
  if (source === '*') return true;
  if (source === "'none'") return false;
  let u;
  try { u = new URL(url); } catch { return false; }
  if (source === "'self'") return u.origin === PAGE_ORIGIN;
  const schemeOnly = source.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):$/);
  if (schemeOnly) return u.protocol === schemeOnly[1] + ':';
  // host-source, optionally scheme-qualified and/or path-prefixed
  let hostSource = source;
  const qualified = source.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/(.*)$/);
  if (qualified) {
    if (u.protocol !== qualified[1] + ':') return false;
    hostSource = qualified[2];
  }
  const [hostPort, ...pathParts] = hostSource.split('/');
  if (hostPort.startsWith('*.')) {
    if (!u.hostname.endsWith(hostPort.slice(1))) return false;
  } else if (hostPort !== u.host && hostPort !== u.hostname) {
    return false;
  }
  if (pathParts.length && !u.pathname.startsWith('/' + pathParts.join('/'))) return false;
  return true;
}

describe('CSP covers every resource the page loads', () => {
  test('policy is declared and allows all scripts, styles, covers and the favicon', () => {
    const html = readFileSync(join(root, 'index.html'), 'utf8');
    // Note: policy values contain single quotes ('self'), and the favicon
    // data URI contains single quotes too — capture up to the matching
    // delimiter via backreference instead of excluding both quote chars.
    const m = html.match(/<meta[^>]+http-equiv=["']Content-Security-Policy["'][^>]*?\bcontent=(["'])(.*?)\1/i);
    assert.ok(m, 'index.html must declare a Content-Security-Policy meta');
    const policy = parsePolicy(m[2]);
    assert.ok(policy.has('default-src'), 'policy should pin default-src');

    // CSP fallback: the first directive in the chain that exists decides.
    const chains = {
      script: ['script-src', 'default-src'],
      style: ['style-src', 'default-src'],
      img: ['img-src', 'default-src'],
    };
    const allow = (url, kind) => {
      for (const name of chains[kind]) {
        if (policy.has(name)) return policy.get(name).some((s) => sourceAllowed(s, url));
      }
      return false;
    };
    const resolve = (href) => new URL(href, PAGE_URL).href;

    // <script src> tags
    for (const sm of html.matchAll(/<script[^>]*\bsrc=(["'])(.*?)\1/gi)) {
      assert.ok(allow(resolve(sm[2]), 'script'), `script blocked by CSP: ${sm[2]}`);
    }
    // stylesheets
    for (const lm of html.matchAll(/<link[^>]+rel=["']stylesheet["'][^>]*?href=(["'])(.*?)\1/gi)) {
      assert.ok(allow(resolve(lm[2]), 'style'), `stylesheet blocked by CSP: ${lm[2]}`);
    }
    // favicons are fetched as images
    for (const lm of html.matchAll(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]*?href=(["'])(.*?)\1/gi)) {
      assert.ok(allow(lm[2], 'img'), `favicon blocked by CSP: ${lm[2].slice(0, 60)}...`);
    }
    // Every image URL the app actually loads: cover + thumb fields of each
    // album. Parsed as data (not text-grepped) so comments and other URLs in
    // the file don't count as page resources.
    const albumsVm = { window: {} };
    new Function('window', readFileSync(join(root, 'albums.js'), 'utf8'))(albumsVm.window);
    for (const album of albumsVm.window.ALBUMS) {
      for (const field of ['cover', 'thumb']) {
        if (album[field]) {
          assert.ok(allow(album[field], 'img'), `album image blocked by CSP: ${album[field].slice(0, 80)}...`);
        }
      }
    }
    // url()/@import inside stylesheets
    const css = readFileSync(join(root, 'styles.css'), 'utf8');
    for (const um of css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi)) {
      if (um[1].startsWith('data:')) continue;
      assert.ok(allow(resolve(um[1]), 'img'), `CSS url() blocked by CSP: ${um[1]}`);
    }
    for (const im of css.matchAll(/@import\s+(?:url\()?["']?([^'");\s]+)/gi)) {
      assert.ok(allow(resolve(im[1]), 'style'), `CSS @import blocked by CSP: ${im[1]}`);
    }
  });

  test('no inline scripts, style blocks or event handlers that a strict policy would block', () => {
    const html = readFileSync(join(root, 'index.html'), 'utf8');
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, 'inline <script> needs unsafe-inline');
    assert.doesNotMatch(html, /<style[\s>]/i, 'inline <style> needs unsafe-inline');
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'event-handler attributes need unsafe-inline');
  });
});

/* ---------- hostile data ---------- */

describe('hostile album data cannot inject markup', () => {
  const HOSTILE = [{
    id: 1,
    artist: '<img src=x onerror="window.__pwned=1">',
    title: '" onmouseover="window.__pwned=2',
    cover: 'x" onerror="window.__pwned=3',
    thumb: 'x" onerror="window.__pwned=4',
    styles: [], formats: [], discogs: '',
  }];

  test('cover URL is set as an inert property, never parsed as HTML', () => {
    const { window, document } = loadPage({ albums: HOSTILE });
    assert.equal(window.__pwned, undefined);

    const img = document.querySelector('.face img');
    assert.ok(img, 'card still renders');
    // The whole payload must land in the src attribute verbatim — proof it
    // never passed through an HTML parser (which would split it into a real
    // onerror attribute and truncate src at the quote).
    assert.equal(img.getAttribute('onerror'), null, 'no onerror attribute may exist');
    assert.equal(img.getAttribute('src'), 'x" onerror="window.__pwned=3');
    assert.equal(document.querySelectorAll('img[src="x"]').length, 0, 'no injected elements');

    // reflection image too
    const rimg = document.querySelector('.reflect img');
    assert.equal(rimg.getAttribute('onerror'), null);

    // labels stay text
    const label = document.querySelector('.label');
    assert.equal(label.querySelector('img'), null);
    assert.match(label.textContent, /onerror/, 'payload survives as inert text');
  });
});