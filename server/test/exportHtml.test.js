/**
 * The downloadable reports: one HTML document per report type, also printed to
 * PDF with JavaScript disabled. Hover text lives in the markup (an SVG <title>
 * per mark, a title attribute on the process line), and one small inline
 * script turns it into the dashboard's tooltip in the HTML download. These
 * check that every chart carries the text, that it reads properly, and that
 * the script is the approved one, locked down by the document's policy.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { filterByWindow } from '../src/pipeline/filter.js';
import { analyze } from '../src/pipeline/analyze.js';
import { computedSections } from '../src/pipeline/insights.js';
import { renderReportHtml } from '../src/report/html.js';
import { F as CZ } from '../src/pipeline/citizenship/fieldMap.js';
import { analyzeCitizenship } from '../src/pipeline/citizenship/analyze.js';
import { citizenshipComputedSections } from '../src/pipeline/citizenship/insights.js';
import { renderCitizenshipHtml } from '../src/report/citizenshipHtml.js';
import { F as SP } from '../src/pipeline/spousal/fieldMap.js';
import { analyzeSpousal } from '../src/pipeline/spousal/analyze.js';
import { spousalComputedSections } from '../src/pipeline/spousal/insights.js';
import { renderSpousalHtml } from '../src/report/spousalHtml.js';
import crypto from 'node:crypto';
import { hBar } from '../src/report/charts.js';
import { CSP, cspMeta, SCRIPT_SOURCE, SCRIPT_HASH } from '../src/report/interactive.js';
import { expressEntryRecords, citizenshipRecords, spousalRecords, PERIOD } from './helpers.js';

const config = { ...PERIOD, periodLabel: 'Jan 1, 2025 to Dec 31, 2026' };

function render(kind) {
  if (kind === 'express-entry') {
    const s = analyze(filterByWindow(expressEntryRecords(), PERIOD), { excludeOutliers: true });
    return renderReportHtml({ summary: s, sections: computedSections(s, config), config });
  }
  if (kind === 'citizenship') {
    const s = analyzeCitizenship(filterByWindow(citizenshipRecords(), { ...PERIOD, dateField: CZ.sent }), { excludeOutliers: true });
    return renderCitizenshipHtml({ summary: s, sections: citizenshipComputedSections(s, config), config });
  }
  const s = analyzeSpousal(filterByWindow(spousalRecords(), { ...PERIOD, dateField: SP.submitted }), { excludeOutliers: true });
  return renderSpousalHtml({ summary: s, sections: spousalComputedSections(s, config), config });
}

const titlesIn = (html) => [...html.matchAll(/<title[^>]*>([^<]*)<\/title>/g)].map((m) => m[1]).slice(1); // [0] is the page title

for (const kind of ['express-entry', 'citizenship', 'spousal']) {
  const html = render(kind);

  test(`${kind} export: charts carry hover text, and it reads properly`, () => {
    const titles = titlesIn(html);
    assert.ok(titles.length > 30, `only ${titles.length} hover titles`);
    for (const t of titles) {
      assert.ok(t.trim(), 'empty hover title');
      assert.doesNotMatch(t, /undefined|NaN|null|\[object/, t);
    }
    // The process line is HTML, not SVG, so it uses a title attribute.
    assert.match(html, /class="stage [^"]*" title="[^"]+: \d[\d,]* cases? \([\d.]+%\)"/);
  });

  test(`${kind} export: carries only the approved tooltip script, locked down by its policy`, () => {
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    assert.equal(scripts.length, 1, 'exactly one script');
    assert.equal(scripts[0][1].trim(), '', 'no src or other attributes on the script');
    assert.equal(scripts[0][2], SCRIPT_SOURCE, 'the script is the approved one, unchanged');
    // The policy comes before any other content and allows only that script.
    assert.ok(html.indexOf(cspMeta) > -1 && html.indexOf(cspMeta) < html.indexOf('<style'), 'policy first in <head>');
    assert.match(CSP, /default-src 'none'/);
    assert.ok(CSP.includes(`script-src 'sha256-${SCRIPT_HASH}'`));
    assert.doesNotMatch(CSP, /unsafe-eval|script-src[^;]*unsafe-inline|https?:/);
    // No inline handlers and nothing loaded from outside.
    assert.doesNotMatch(html, /\son[a-z]+=/i);
    assert.doesNotMatch(html, /\b(?:src|href)="(?!data:)/i);
  });
}

test('the tooltip script fetches nothing and never parses text as HTML', () => {
  assert.doesNotMatch(SCRIPT_SOURCE, /fetch|XMLHttpRequest|WebSocket|sendBeacon|import\(|eval|Function\(|innerHTML|outerHTML|insertAdjacentHTML|document\.write|src\s*=|href\s*=/);
  assert.match(SCRIPT_SOURCE, /textContent/);
  assert.equal(SCRIPT_HASH, crypto.createHash('sha256').update(SCRIPT_SOURCE, 'utf8').digest('base64'));
});

test('a hostile label in the data stays inert text in the tooltip', () => {
  const evil = '<img src=x onerror=alert(1)>" data-x="';
  const svg = hBar([{ label: evil, value: 5 }]);
  assert.doesNotMatch(svg, /<img/);
  // The quote in the label cannot close the attribute and open a new one.
  assert.doesNotMatch(svg, /\sdata-x="/);
  assert.match(svg, /data-l="&lt;img src=x onerror=alert\(1\)&gt;&quot; data-x=&quot;"/);
});

test('spousal export: strip dots and the timeline say what they show', () => {
  const titles = titlesIn(render('spousal'));
  assert.ok(titles.some((t) => /^India · Medicals passed · day \d+ from submission · \d+ cases$/.test(t)), 'strip dot');
  assert.ok(titles.some((t) => /^India · Approval · day \d+ from submission · \d+ cases approved$/.test(t)), 'strip end');
  assert.ok(titles.some((t) => /^Approval \(PPR\) · Inland · \d+d · \d+ cases$/.test(t)), 'timeline bar');
});
