/**
 * The Citizenship pipeline over the synthetic sample, including the rules
 * agreed for this report: the decision date is the finish line (falling back
 * to the first later date), there are no refusals, and the calendar is never
 * treated as a cause of processing length.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { filterByWindow } from '../src/pipeline/filter.js';
import { F } from '../src/pipeline/citizenship/fieldMap.js';
import { filterCitizenship, normaliseCitizenshipFilters } from '../src/pipeline/citizenship/filters.js';
import { analyzeCitizenship, MIN_GROUP } from '../src/pipeline/citizenship/analyze.js';
import { buildCitizenshipFindings } from '../src/pipeline/citizenship/findings.js';
import { citizenshipComputedSections, CITIZENSHIP_WRITER } from '../src/pipeline/citizenship/insights.js';
import { detectTracker } from '../src/pipeline/citizenship/detect.js';
import { unsupportedNumbers } from '../src/pipeline/factCheck.js';
import { citizenshipRecords, readSample, PERIOD } from './helpers.js';

const records = citizenshipRecords();
const inPeriod = filterByWindow(records, { ...PERIOD, dateField: F.sent });
const summary = analyzeCitizenship(inPeriod, { excludeOutliers: true });
const { findings } = buildCitizenshipFindings(inPeriod, summary);

test('tells the two tracker exports apart', () => {
  assert.equal(detectTracker(readSample('citizenship-sample-dataset.json')).tracker, 'citizenship');
  assert.notEqual(detectTracker(readSample('sample-dataset.json')).tracker, 'citizenship');
});

test('decision received and in progress add up to the cases submitted', () => {
  assert.equal(summary.totalRecordsAnalyzed, inPeriod.length);
  assert.equal(summary.decisionReceivedCount + summary.inProgressCount, summary.totalRecordsAnalyzed);
});

test('every decided case is measured to exactly one finish date', () => {
  const s = summary.finishSources;
  assert.equal(s.decision + s.oathLetter + s.oathCeremony + s.certificate, summary.daysToDecision.count);
  assert.ok(summary.daysToDecision.min <= summary.daysToDecision.mean);
  assert.ok(summary.daysToDecision.mean <= summary.daysToDecision.max);
});

test('the province and application type filters keep only what was chosen', () => {
  const ontario = filterCitizenship(inPeriod, normaliseCitizenshipFilters({ province: 'Ontario' }));
  const anyProvince = filterCitizenship(inPeriod, normaliseCitizenshipFilters({}));
  assert.equal(anyProvince.length, inPeriod.length);
  assert.ok(ontario.length > 0 && ontario.length < inPeriod.length);
  assert.ok(ontario.every((r) => r[F.province] === 'Ontario'), 'non-Ontario case kept');
});

test('step-by-step groups below the minimum size are left out', () => {
  for (const [key, { groups }] of Object.entries(summary.byGroup)) {
    for (const g of groups) assert.ok(g.total.count >= MIN_GROUP, `${key} / ${g.label}: ${g.total.count} cases`);
  }
});

test('every finding states figures that are in its own facts', () => {
  assert.ok(findings.length > 0);
  for (const f of findings) {
    assert.ok(f.id && f.chart && f.statement, `${f.id} is incomplete`);
    assert.deepEqual(unsupportedNumbers(f.statement, [f.facts]), [], `${f.id}: ${f.statement}`);
  }
});

test('no finding links the calendar month to processing length', () => {
  for (const f of findings) {
    assert.doesNotMatch(f.id, /month|season/, f.id);
    assert.doesNotMatch(f.statement, /\b(January|February|March|April|May|June|July|August|September|October|November|December|season)\b/, f.id);
  }
});

test('the writer prompt keeps the agreed rules', () => {
  const prompt = CITIZENSHIP_WRITER.buildPrompt(summary, PERIOD, findings);
  assert.match(prompt, /Never link the month or season/);
  assert.match(prompt, /never mention refusals/);
  assert.match(prompt, /Every comparison gives a figure for both sides/);
  assert.doesNotMatch(prompt, /undefined|NaN/);
});

test('the computed analyses are built and contain no undefined values', () => {
  const sections = citizenshipComputedSections(summary, PERIOD);
  assert.ok(sections.length >= 3);
  for (const s of sections) assert.doesNotMatch(s.body, /undefined|NaN|null/, s.id);
});
