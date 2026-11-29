/**
 * The code half of the AI fact check. Every rule here exists because a model
 * once got it wrong, so each gets a passage that must be removed and, where
 * the rule could over-reach, a correct passage that must be kept.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mechanicalCheck, numbersIn, unsupportedNumbers } from '../src/pipeline/factCheck.js';

const SOURCE = [{ a: 206, b: 169, c: 281, d: 195, e: 42, f: 7, g: 123, h: 90, i: 33, j: 45.2, k: 5.1 }];

/** Runs one passage through the code check; returns the removal reason, or null when kept. */
function check(text, { sources = SOURCE, findingIds, chart, findings = [] } = {}) {
  const byId = new Map(findings.map((f) => [f.id, f]));
  const { passed, removed } = mechanicalCheck([{ id: 't', label: 't', text, sources, findingIds, chart }], byId);
  assert.equal(passed.length + removed.length, 1);
  return removed[0]?.reason ?? null;
}

test('numbersIn reads figures as values', () => {
  assert.deepEqual(numbersIn('1,021 cases, 45% and 5.1 months'), [1021, 45, 5.1]);
});

test('unsupportedNumbers allows natural rounding but not invented figures', () => {
  assert.deepEqual(unsupportedNumbers('45% and 5 months and 123 days', SOURCE), []);
  assert.deepEqual(unsupportedNumbers('It took 250 days', SOURCE), ['250']);
});

test('keeps a correct passage', () => {
  assert.equal(check('British Columbia took 206 days across 42 cases, against 169 days across 7 cases in Nova Scotia.'), null);
});

test('removes empty text', () => {
  assert.match(check('   '), /empty/);
});

test('removes figures that are not in the data', () => {
  assert.match(check('Cases took 250 days on average.'), /not in the data: 250/);
});

test('removes a comparison that gives the other side no figure', () => {
  assert.match(check('British Columbia took 206 days, compared with Nova Scotia.'), /other side's figure/);
  assert.match(check('Cases with an interview waited 281 days, compared with those who did not.'), /other side's figure/);
  // Only the dangling sentence matters, wherever it sits.
  assert.match(check('Most cases took 206 days. Interview cases took 281 days compared to the rest.'), /other side's figure/);
});

test('keeps comparisons that give both figures', () => {
  assert.equal(check('Interview cases took 281 days, compared with 195 days without.'), null);
  assert.equal(check('Interview: 281 days vs. 195 days.'), null);
  assert.equal(check('Interview cases took 281 days, against 195 days for the rest.'), null);
});

test('removes durations given as multiples', () => {
  assert.match(check('CEC was twice as fast as FSW.'), /multiple/);
  assert.match(check('CEC moved at 1.4 times the speed of FSW.', { sources: [{ x: 1.4 }] }), /multiple/);
});

test('removes PPR described as permanent residence', () => {
  assert.match(check('It took 123 days from submission to permanent residence.'), /permanent residence/);
});

test('removes any suggested cause for a nationality pattern, even hedged', () => {
  // Sources are findings; the flag sits in their facts.
  const sources = [{ facts: { days: 206, sensitive: true } }];
  assert.match(check('Applicants from Pakistan took 206 days, which may reflect extra screening.', { sources }), /cause/);
  assert.equal(check('Applicants from Pakistan took 206 days on average.', { sources }), null);
});

const streamGap = {
  id: 'stream-gap',
  chart: 'stream-chart',
  keyFigures: [123, 33],
  sides: [
    { names: ['CEC'], dir: 'slow' },
    { names: ['FSW-Outland'], dir: 'fast' },
  ],
};
const cite = { findingIds: ['stream-gap'], chart: 'stream-chart', findings: [streamGap] };

test('keeps a cited comparison written the right way round', () => {
  assert.equal(check('CEC cases took 123 days, 33 days longer than FSW-Outland.', cite), null);
});

test('removes a comparison written backwards', () => {
  assert.match(check('CEC cases were faster, at 123 days.', cite), /backwards/);
});

test('removes a two-group comparison widened to everyone', () => {
  assert.match(check('CEC cases took 123 days, longer than all other streams.', cite), /widens/);
});

test('removes a passage that leaves out the key figure of its finding', () => {
  assert.match(check('CEC cases took longer than FSW-Outland, by 90 days.', cite), /key figure/);
});

test('removes a passage placed under a chart its findings do not belong to', () => {
  assert.match(check('CEC cases took 123 days.', { ...cite, chart: 'other-chart' }), /placed under/);
});

test('removes a passage citing no known finding', () => {
  assert.match(check('CEC cases took 123 days.', { ...cite, findingIds: ['made-up'] }), /no known finding/);
});

/* ---------------- Spousal ---------------- */

const outlandGap = {
  id: 'office-gap-outland',
  chart: 'steps-office',
  keyFigures: [250, 124],
  facts: { stream: 'Outland', slowerGroupMedianDays: 250, fasterGroupMedianDays: 126, daysLonger: 124 },
  sides: [
    { names: ['London'], dir: 'slow' },
    { names: ['Sydney'], dir: 'fast' },
  ],
};
const spCite = {
  findingIds: ['office-gap-outland'],
  chart: 'steps-office',
  findings: [outlandGap],
  sources: [{ statement: '', facts: outlandGap.facts }],
};

test('keeps a spousal passage that names its stream and calls a median a median', () => {
  assert.equal(check('Outland cases through London took a median of 250 days, 124 days longer than Sydney at 126.', spCite), null);
});

test('removes a spousal figure that does not say which stream it is for', () => {
  assert.match(check('Cases through London took a median of 250 days, 124 days longer than Sydney at 126.', spCite), /without saying it is Outland/);
});

test('removes a median called an average, but not where the source has averages', () => {
  assert.match(check('Outland cases through London averaged 250 days, 124 days longer than Sydney at 126.', spCite), /median an average/);
  assert.match(check('On average, Outland cases through London took 250 days, against 126 through Sydney.', spCite), /median an average/);
  // Express Entry and Citizenship sources carry averages, so the word is right there.
  assert.equal(check('CEC cases took 123 days on average.', { sources: [{ facts: { averageDays: 123 } }] }), null);
});

test('removes approval described as permanent residence', () => {
  assert.match(check('For Outland couples, PPR means permanent residence after 126 days.', { sources: [{ x: 126 }] }), /approval as permanent residence/);
  assert.match(check('Portal 2 confirms PR for Inland couples.', { sources: [{}] }), /approval as permanent residence/);
  assert.equal(check('PPR comes first; permanent residence follows at landing.', { sources: [{}] }), null);
});

test('reads "Portal 2" as a name, not a figure', () => {
  assert.deepEqual(numbersIn('Inland couples got their Portal 2 email after 450 days.'), [450]);
  assert.equal(check('Inland couples got their Portal 2 email after 450 days.', { sources: [{ x: 450 }] }), null);
});
