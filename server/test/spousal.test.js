/**
 * The Spousal Sponsorship pipeline over the synthetic sample, including the
 * rules agreed for this report: Inland and Outland are always measured
 * separately, approval (PPR) is the finish line with a fallback to the first
 * later date, milestones are measured from submission, and "DM" counts as
 * approved.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { filterByWindow } from '../src/pipeline/filter.js';
import { F } from '../src/pipeline/spousal/fieldMap.js';
import { relabelSpousal } from '../src/pipeline/spousal/relabel.js';
import { filterSpousal, normaliseSpousalFilters } from '../src/pipeline/spousal/filters.js';
import {
  analyzeSpousal,
  approvalPoint,
  isApproved,
  isRefused,
  spanDays,
  MIN_GROUP,
} from '../src/pipeline/spousal/analyze.js';
import { spousalFieldToLabel } from '../src/pipeline/spousal/fieldMap.js';
import { detectTracker } from '../src/pipeline/detect.js';
import { convertPull, toExportDate } from '../scripts/convert-tracker-pull.mjs';
import { spousalRecords, readSample, PERIOD } from './helpers.js';

const records = spousalRecords();
const inPeriod = filterByWindow(records, { ...PERIOD, dateField: F.submitted });
const summary = analyzeSpousal(inPeriod, { excludeOutliers: true });

/** A relabelled case built from label → value pairs. */
const caseOf = (fields) => ({ [F.stream]: 'Outland', [F.submitted]: '2026-01-01T00:00:00.000Z', ...fields });
const iso = (d) => `${d}T00:00:00.000Z`;

test('tells the three tracker exports apart', () => {
  assert.equal(detectTracker(readSample('spousal-sample-dataset.json')).tracker, 'spousal');
  assert.equal(detectTracker(readSample('citizenship-sample-dataset.json')).tracker, 'citizenship');
  // Express Entry's status field shares its id with Spousal's nationality.
  assert.equal(detectTracker(readSample('sample-dataset.json')).tracker, 'express-entry');
});

test('approved, refused and in progress add up to the cases submitted', () => {
  assert.equal(summary.totalRecordsAnalyzed, inPeriod.length);
  assert.equal(summary.approvedCount + summary.refusedCount + summary.inProgressCount, summary.totalRecordsAnalyzed);
  for (const s of summary.streams) {
    const b = summary.byStream[s];
    assert.equal(b.approved + b.refused + b.inProgress, b.cases, s);
  }
});

test('every timing figure is given per stream, never blended', () => {
  assert.deepEqual(summary.streams, ['Outland', 'Inland']);
  assert.equal(summary.daysToApproval, undefined);
  const { Outland, Inland } = summary.byStream;
  assert.ok(Inland.daysToApproval.median > Outland.daysToApproval.median * 2, 'sample should keep Inland much slower');
  for (const [key, byStream] of Object.entries(summary.byGroup)) {
    assert.deepEqual(Object.keys(byStream), ['Outland', 'Inland'], key);
  }
});

test('every approved case is measured to exactly one finish date', () => {
  for (const s of summary.streams) {
    const b = summary.byStream[s];
    const f = b.finishSources;
    assert.equal(f.ppr + f.passport + f.landing, b.daysToApproval.count, s);
    assert.ok(b.daysToApproval.min <= b.daysToApproval.median && b.daysToApproval.median <= b.daysToApproval.max);
  }
});

test('the finish line falls back from PPR to passport, then the earlier of landing and eCoPR', () => {
  assert.equal(approvalPoint(caseOf({ [F.ppr]: iso('2026-05-01'), [F.passport]: iso('2026-05-20') })).source, 'ppr');
  assert.equal(approvalPoint(caseOf({ [F.passport]: iso('2026-05-20'), [F.landing]: iso('2026-06-01') })).source, 'passport');
  const landed = approvalPoint(caseOf({ [F.landing]: iso('2026-07-01'), [F.ecopr]: iso('2026-06-15') }));
  assert.equal(landed.source, 'landing');
  assert.equal(landed.date.toISOString().slice(0, 10), '2026-06-15');
  assert.equal(approvalPoint(caseOf({ [F.aor]: iso('2026-02-01') })), null);
});

test('DM counts as approved; a refusal is never approved', () => {
  assert.ok(isApproved(caseOf({ [F.status]: 'DM' })));
  assert.ok(isApproved(caseOf({ [F.status]: 'Background check in progress', [F.ppr]: iso('2026-05-01') })));
  const refused = caseOf({ [F.status]: 'Refused', [F.ppr]: iso('2026-05-01') });
  assert.ok(isRefused(refused) && !isApproved(refused));
  assert.ok(isRefused(caseOf({ [F.refused]: iso('2026-04-01') })));
});

test('milestones are measured from submission, so steps out of order still count', () => {
  // Medical request before sponsor approval, as IRCC often does Outland.
  const r = caseOf({ [F.medicalPassed]: iso('2026-02-10'), [F.sponsorApproval]: iso('2026-03-01') });
  assert.equal(spanDays(r, F.submitted, F.medicalPassed), 40);
  assert.equal(spanDays(r, F.submitted, F.sponsorApproval), 59);
  // A span that runs backwards is a data-entry error and is dropped.
  assert.equal(spanDays(r, F.sponsorApproval, F.medicalPassed), null);
});

test('waiting times run to the last date in the data, not to today', () => {
  const again = analyzeSpousal(inPeriod, { excludeOutliers: true });
  assert.equal(again.asOf, summary.asOf);
  assert.equal(summary.asOf, '2026-11-28');
  for (const s of summary.streams) {
    const w = summary.byStream[s].waiting;
    assert.equal(w.count, summary.byStream[s].inProgress, s);
    assert.ok(w.notUpdatedRecently <= w.count);
  }
});

test('extreme cases are judged within their own stream', () => {
  // An ordinary Inland case is far beyond the Outland fence but not its own,
  // so a single fence for both streams would throw out most of Inland.
  const fences = summary.outliers.byStream;
  const inland = summary.byStream.Inland.daysToApproval;
  assert.ok(fences.Outland.upperFenceDays !== null && fences.Inland.upperFenceDays !== null);
  assert.ok(inland.median > fences.Outland.upperFenceDays);
  assert.ok(inland.max <= fences.Inland.upperFenceDays);
  // Over the whole sample, the stalled cases it plants are caught.
  assert.ok(analyzeSpousal(records, { excludeOutliers: true }).outliers.count > 0);
});

test('the stream and visa office filters keep only what was chosen', () => {
  const inland = filterSpousal(inPeriod, normaliseSpousalFilters({ spousalStream: 'inland' }));
  const sydney = filterSpousal(inPeriod, normaliseSpousalFilters({ office: 'Sydney' }));
  assert.equal(filterSpousal(inPeriod, normaliseSpousalFilters({})).length, inPeriod.length);
  assert.ok(inland.length > 0 && inland.every((r) => r[F.stream] === 'Inland'));
  assert.ok(sydney.length > 0 && sydney.every((r) => r[F.office] === 'Sydney'));
  assert.throws(() => normaliseSpousalFilters({ office: 'Atlantis' }), { status: 400 });
  assert.throws(() => normaliseSpousalFilters({ spousalStream: 'both' }), { status: 400 });
});

test('the tracker splits Kuala Lumpur in two; either half reads as the whole office', () => {
  const officeId = Object.keys(spousalFieldToLabel).find((k) => spousalFieldToLabel[k] === F.office);
  const [a, b] = relabelSpousal([{ [officeId]: 'Kuala' }, { [officeId]: 'Lumpur' }]);
  assert.equal(a[F.office], 'Kuala Lumpur');
  assert.equal(b[F.office], 'Kuala Lumpur');
});

test('groups below the minimum size are left out', () => {
  for (const [key, byStream] of Object.entries(summary.byGroup)) {
    for (const [stream, { groups }] of Object.entries(byStream)) {
      for (const g of groups) assert.ok(g.total.count >= MIN_GROUP, `${key} / ${stream} / ${g.label}`);
    }
  }
});

test('months carry application volume only, never processing time', () => {
  for (const counts of Object.values(summary.monthlyApplications)) {
    assert.deepEqual(Object.keys(counts).sort(), ['Inland', 'Outland']);
    assert.ok(Object.values(counts).every(Number.isInteger));
  }
});

test('a website pull converts to the raw export format', () => {
  assert.deepEqual(toExportDate('Sep  8, 2026'), { $date: Date.UTC(2026, 8, 8) });
  assert.throws(() => toExportDate('about 7 hours'));
  const pull = {
    columns: [
      { field: 'd', type: 'date' },
      { field: 'n', type: 'select', filterValues: [['IN', 'India'], ['CA', 'Canada']] },
      { field: 's', type: 'select', filterValues: ['Outland', 'Inland'] },
    ],
    values: [
      {
        username: ['someone', 'case-1'], c_at: 'Jan  2, 2019', state: 'Inactive', updated: '3 days',
        watched: false, comments_count: '2 comments', d: 'Nov 29, 2026', n: 'India', s: 'Inland', e: null,
      },
    ],
  };
  assert.deepEqual(convertPull(pull), [
    {
      username: 'someone', _slugs: 'case-1', c_at: { $date: Date.UTC(2019, 0, 2) }, state: 'active',
      activity: 'Inactive', comments_count: 2, d: { $date: Date.UTC(2026, 10, 29) }, n: 'IN', s: 'Inland',
    },
  ]);
});

import { buildSpousalFindings } from '../src/pipeline/spousal/findings.js';
import { spousalComputedSections, SPOUSAL_WRITER } from '../src/pipeline/spousal/insights.js';
import { unsupportedNumbers } from '../src/pipeline/factCheck.js';

const { findings, asked } = buildSpousalFindings(inPeriod, summary);

test('every finding states figures that are in its own facts', () => {
  assert.ok(findings.length > 0);
  assert.ok(findings.length <= asked);
  for (const f of findings) {
    assert.ok(f.id && f.chart && f.statement, `${f.id} is incomplete`);
    assert.deepEqual(unsupportedNumbers(f.statement, [f.facts]), [], `${f.id}: ${f.statement}`);
  }
});

test('findings give medians, never averages, and name their stream', () => {
  for (const f of findings) {
    const keys = JSON.stringify(f.facts);
    assert.doesNotMatch(keys, /average|mean/i, f.id);
    assert.doesNotMatch(f.statement, /\baverage/i, f.id);
    if (f.facts.stream) assert.match(f.statement, new RegExp(f.facts.stream), f.id);
  }
  assert.ok(findings.some((f) => f.id === 'stream-gap'), 'the Inland/Outland gap should always be asked');
});

test('no finding links the calendar month to processing length', () => {
  for (const f of findings) {
    assert.doesNotMatch(f.id, /month|season/, f.id);
    assert.doesNotMatch(f.statement, /\b(January|February|March|April|May|June|July|August|September|October|November|December|season)\b/, f.id);
  }
});

test('the writer prompt keeps the agreed rules', () => {
  const prompt = SPOUSAL_WRITER.buildPrompt(summary, PERIOD, findings);
  assert.match(prompt, /never combine or average them/);
  assert.match(prompt, /Never link the month or season/);
  assert.match(prompt, /Never call them permanent residence/);
  assert.match(prompt, /never "average"/);
  assert.match(prompt, /runs no significance tests/);
  assert.doesNotMatch(prompt, /undefined|NaN/);
  // The fact sheet has no blended timing to quote.
  const sheet = SPOUSAL_WRITER.factSheet(summary, PERIOD);
  assert.equal(sheet.applicationToApproval, undefined);
  assert.ok(sheet.byStream.Outland.applicationToApproval.medianDays > 0);
});

test('the computed analyses are built and contain no undefined values', () => {
  const sections = spousalComputedSections(summary, PERIOD);
  assert.ok(sections.length >= 3);
  for (const s of sections) assert.doesNotMatch(s.body, /undefined|NaN|null/, s.id);
});

test('the data date is printed the way the report prints dates', () => {
  const sections = spousalComputedSections(summary, PERIOD);
  const waiting = sections.find((x) => x.id === 'analysis-2');
  assert.match(waiting.body, /By Nov 28, 2026, the last date in the data/);
});
