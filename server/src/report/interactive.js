/**
 * Hover tooltips for the downloaded HTML report.
 *
 * The export is one document for two uses: the HTML download, and the PDF,
 * which Puppeteer prints with JavaScript disabled (pdf.js). So the charts are
 * built as static SVG whose every mark carries an SVG <title> (charts.js,
 * tip()) and the process-line stages a title attribute. On its own, a browser
 * shows those as its plain native tooltip.
 *
 * This script upgrades them, in the HTML download only, to the dashboard's
 * tooltip: shown instantly, following the pointer, styled like the app
 * (web/src/components/primitives.jsx, Tooltip). It reads each mark's text from
 * the data-l / data-v / data-s attributes (label, value, sub-line), removes the
 * native title so the two never show together, and draws the box. Where
 * scripts do not run (the PDF, a mail previewer, a locked-down viewer) nothing
 * changes and the native tooltip remains.
 *
 * Safety: the text comes from tracker data (nationalities, case ids), so it is
 * only ever set with textContent, never parsed as HTML. And the document
 * carries a Content-Security-Policy that allows this one script by its hash,
 * no other script, and no network request of any kind.
 */

import crypto from 'node:crypto';

/** Kept in plain ES5-ish JavaScript: it runs as-is in whatever browser opens the file. */
const SCRIPT = `(function () {
  'use strict';
  var tip = document.createElement('div');
  tip.className = 'rt-tip';
  tip.setAttribute('role', 'status');
  tip.hidden = true;
  document.body.appendChild(tip);

  // Move each mark's text off its <title> (or title attribute) and onto the
  // mark itself, so the browser's own tooltip never shows alongside ours.
  var titles = document.querySelectorAll('svg title[data-v]');
  for (var i = 0; i < titles.length; i++) {
    var t = titles[i];
    var host = t.parentNode;
    host.setAttribute('data-l', t.getAttribute('data-l') || '');
    host.setAttribute('data-v', t.getAttribute('data-v') || '');
    host.setAttribute('data-s', t.getAttribute('data-s') || '');
    host.classList.add('rt-hit');
    host.removeChild(t);
  }
  var stages = document.querySelectorAll('[data-v][title]');
  for (var j = 0; j < stages.length; j++) {
    stages[j].removeAttribute('title');
    stages[j].classList.add('rt-hit');
  }

  function line(cls, text) {
    if (!text) return;
    var span = document.createElement('span');
    span.className = cls;
    span.textContent = text;
    tip.appendChild(span);
  }

  var current = null;
  function show(host, e) {
    if (host !== current) {
      current = host;
      while (tip.firstChild) tip.removeChild(tip.firstChild);
      line('rt-l', host.getAttribute('data-l'));
      line('rt-v', host.getAttribute('data-v'));
      line('rt-s', host.getAttribute('data-s'));
      tip.hidden = false;
    }
    // Above the pointer, centred, kept inside the window.
    var w = tip.offsetWidth;
    var h = tip.offsetHeight;
    var x = Math.min(Math.max(e.clientX - w / 2, 8), window.innerWidth - w - 8);
    var y = e.clientY - h - 14;
    if (y < 8) y = e.clientY + 18;
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }
  function hide() {
    current = null;
    tip.hidden = true;
  }

  function hostOf(target) {
    return target && target.closest ? target.closest('.rt-hit') : null;
  }
  document.addEventListener('pointermove', function (e) {
    var host = hostOf(e.target);
    if (host) show(host, e);
    else if (current) hide();
  });
  document.addEventListener('pointerdown', function (e) {
    var host = hostOf(e.target);
    if (host) show(host, e);
    else hide();
  });
  document.addEventListener('pointerleave', hide);
  window.addEventListener('scroll', hide, { passive: true });
})();`;

const HASH = crypto.createHash('sha256').update(SCRIPT, 'utf8').digest('base64');

/**
 * Nothing may load from anywhere: the logo and fonts are data: URIs, styles
 * are inline, and the only script is the one above, allowed by its hash.
 */
export const CSP =
  `default-src 'none'; script-src 'sha256-${HASH}'; style-src 'unsafe-inline'; ` +
  `img-src data:; font-src data:; base-uri 'none'; form-action 'none'`;

/** Goes first in <head>, so the policy covers everything after it. */
export const cspMeta = `<meta http-equiv="Content-Security-Policy" content="${CSP}">`;

/** Goes last in <body>, once every chart is in the document. */
export const tooltipScript = `<script>${SCRIPT}</script>`;

/** The tooltip's look, matching the dashboard's .tooltip, plus a hover state on marks. */
export const tooltipStyles = (P) => `
  .rt-tip{position:fixed;z-index:20;pointer-events:none;background:${P.textPrimary};color:#fff;border-radius:6px;
    padding:8px 12px;font-size:13px;line-height:18px;white-space:nowrap;box-shadow:0 4px 14px rgba(45,49,66,.18)}
  .rt-tip[hidden]{display:none}
  .rt-tip .rt-l,.rt-tip .rt-s{display:block;color:${P.baseline};font-size:11px}
  .rt-tip .rt-v{display:block;font-weight:800;font-variant-numeric:tabular-nums}
  svg .rt-hit{cursor:default;transition:opacity .12s}
  svg .rt-hit:hover{opacity:.78}
  @media print{.rt-tip{display:none}}`;

/** For the tests. */
export const SCRIPT_SOURCE = SCRIPT;
export const SCRIPT_HASH = HASH;
