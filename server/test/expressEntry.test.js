/**
 * The Express Entry pipeline — relabel, filter, analyse, findings — run over
 * the synthetic sample. These replace the old check against a saved n8n run:
 * rather than matching one frozen snapshot, they assert what must hold for
 * any dataset.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { filterByWindow, parseLooseDate } from '../src/pipeline/filter.js';
import { filterByStream } from '../src/pipeline/streamGroups.js';
import { analyze } from '../src/pipeline/analyze.js';
import { buildFindings } from '../src/pipeline/findings.js';
import { computedSections } from '../src/pipeline/insights.js';
import { unsupportedNumbers } from '../src/pipeline/factCheck.js';
import { expressEntryRecords, PERIOD } from './helpers.js';

const sum = (obj) => Object.values(obj).reduce((a, b) => a + b, 0);

const records = expressEntryRecords();
const inPeriod = filterByWindow(records, PERIOD);
const summary = analyze(inPeriod, { excludeOutliers: true });

test('relabels the opaque field ids into readable labels', () => {
  assert.equal(records.length, 800);
  for (const label of ['Stream', 'Current Status', 'Submitted']) {
    assert.ok(records.some((r) => r[label] !== undefined && r[label] !== ''), `no record has ${label}`);
  }
});

test('the period filter keeps only cases submitted inside it', () => {
  const narrow = filterByWindow(records, { from: '2026-01-01', to: '2026-03-31' });
  assert.ok(narrow.length > 0 && narrow.length < records.length);
  for (const r of narrow) {
    const d = parseLooseDate(r.Submitted);
    assert.ok(d >= new Date('2026-01-01') && d < new Date('2026-04-01'), `${r._slugs} submitted ${r.Submitted}`);
  }
});

test('the stream filter keeps only that stream', () => {
  const cec = filterByStream(inPeriod, 'cec');
  assert.ok(cec.length > 0);
  assert.ok(cec.every((r) => r.Stream === 'CEC'));
});

test('every case is counted once in the status breakdown', () => {
  assert.equal(sum(summary.statusBreakdown), summary.totalRecordsAnalyzed);
  assert.equal(summary.totalRecordsAnalyzed, inPeriod.length);
});

test('approved, in progress and refused add up to the cases submitted', () => {
  assert.equal(
    summary.approvedCount + summary.inProgressCount + summary.refusalCount,
    summary.totalRecordsAnalyzed
  );
});

test('processing times are plausible', () => {
  const t = summary.daysSubmissionToPPR;
  assert.ok(t.count > 0 && t.count <= summary.totalRecordsAnalyzed);
  assert.ok(t.mean > 0 && t.median > 0);
  assert.ok(summary.slowestCases[0].days >= summary.quickestCases[0].days);
});

test('every finding states figures that are in its own facts', () => {
  const { findings } = buildFindings(inPeriod, summary);
  assert.ok(findings.length > 0);
  for (const f of findings) {
    assert.ok(f.id && f.chart && f.statement, `${f.id} is incomplete`);
    assert.deepEqual(unsupportedNumbers(f.statement, [f.facts]), [], `${f.id}: ${f.statement}`);
  }
});

test('the computed analyses are built and contain no undefined values', () => {
  const sections = computedSections(summary, PERIOD);
  assert.ok(sections.length >= 3);
  for (const s of sections) {
    assert.equal(s.source, 'computed');
    assert.doesNotMatch(s.body, /undefined|NaN|null/, s.id);
  }
});
