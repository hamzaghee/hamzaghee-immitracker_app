/**
 * Generates a synthetic Spousal Sponsorship tracker export for the demo and
 * for tests.
 *
 * Every record is invented — usernames come from word lists and the timings
 * are drawn from ranges that merely resemble the real tracker. Nothing here is
 * derived from anyone's data.
 *
 * It uses the genuine field ids from pipeline/spousal/fieldMap.js, since the
 * pipeline keys off those, and writes values the way the tracker's own case
 * list does ("Mar 10, 2026", country names, state Active/Inactive) so that
 * path through relabelling and the date parser is exercised too.
 *
 * As on the real tracker, Inland takes roughly three times as long as Outland,
 * and the steps run partly in parallel: an Outland medical request often comes
 * before sponsor approval.
 *
 * Regenerate with:  node server/demo/generate-spousal-sample.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spousalFieldToLabel } from '../src/pipeline/spousal/fieldMap.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, 'spousal-sample-dataset.json');
const COUNT = Number(process.env.SAMPLE_COUNT) || 900;

const idOf = Object.fromEntries(Object.entries(spousalFieldToLabel).map(([id, label]) => [label, id]));

/* ---------------- deterministic RNG ---------------- */
let seed = 20261129;
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const int = (min, max) => Math.floor(min + rnd() * (max - min + 1));
const chance = (p) => rnd() < p;

function weighted(weights) {
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  let r = rnd() * total;
  for (const [k, w] of Object.entries(weights)) {
    if ((r -= w) <= 0) return k;
  }
  return Object.keys(weights)[0];
}

/* ---------------- shape, loosely mirroring the tracker ---------------- */

const NATIONALITY = {
  India: 40, China: 6, 'United States of America': 6, Pakistan: 5, Nigeria: 5, Philippines: 4,
  Ukraine: 3, Iran: 2, Bangladesh: 2, Brazil: 2, Mexico: 2, 'Viet Nam': 2, Colombia: 1, Ghana: 1,
};
/** Outland visa offices; Inland files are handled in Canada. */
const OUTLAND_OFFICES = {
  Mississauga: 30, Sydney: 22, 'New Delhi': 14, London: 7, Ottawa: 5, Singapore: 3, Accra: 3,
  'Mexico City': 2, Manila: 2, Ankara: 2, Other: 2,
};
const INLAND_OFFICES = { Mississauga: 70, Ottawa: 30 };

const ADJ = ['swift', 'quiet', 'bright', 'calm', 'brave', 'sunny', 'lucky', 'eager', 'clever', 'gentle', 'bold', 'merry'];
const NOUN = ['maple', 'river', 'harbour', 'summit', 'meadow', 'compass', 'lantern', 'beacon', 'anchor', 'willow', 'cedar', 'aurora'];

const DAY = 86400000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const trackerDate = (ms) => {
  const d = new Date(ms);
  return `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, ' ')}, ${d.getUTCFullYear()}`;
};

const TODAY = Date.UTC(2026, 10, 29);
const FIRST_SUBMITTED = Date.UTC(2024, 6, 1);
const LAST_SUBMITTED = Date.UTC(2026, 10, 15);

function buildCase(i) {
  const inland = chance(0.25);
  const stream = inland ? 'Inland' : 'Outland';
  const nationality = weighted(NATIONALITY);
  const children = chance(0.13);
  const interview = chance(0.03);
  const refused = chance(0.006);
  // A handful of cases stall for a year or more — the long tail the outlier
  // rule exists for.
  const stalled = chance(0.012);

  const u = rnd();
  const submitted = FIRST_SUBMITTED + Math.floor((1 - u * u) * (LAST_SUBMITTED - FIRST_SUBMITTED));
  const aor = submitted + (inland ? int(20, 45) : int(25, 60)) * DAY;
  const biometricsLetter = aor + (inland ? int(20, 70) : int(2, 20)) * DAY;
  const biometricsDone = biometricsLetter + int(2, 12) * DAY;
  const sponsorApproval = aor + (inland ? int(20, 60) : int(5, 30)) * DAY;
  // Outland medicals often run alongside sponsor approval; Inland come late.
  const medicalRequest = inland ? sponsorApproval + int(150, 320) * DAY : aor + int(0, 25) * DAY;
  const medicalExam = medicalRequest + int(3, 15) * DAY;
  const medicalPassed = medicalExam + int(2, 12) * DAY;
  const eligibility = sponsorApproval + (inland ? int(0, 10) : int(15, 60)) * DAY;
  const preArrival = sponsorApproval + (inland ? int(0, 10) : int(10, 45)) * DAY;
  const backgroundStarted = eligibility + (inland ? int(30, 120) : int(5, 30)) * DAY;

  let toApproval = inland ? int(370, 470) : int(110, 180);
  if (children) toApproval += int(5, 30);
  if (interview) toApproval += int(60, 150);
  if (nationality === 'Pakistan' || nationality === 'Nigeria') toApproval += int(20, 80);
  if (stalled) toApproval += int(400, 600);
  const ppr = submitted + toApproval * DAY;
  const backgroundDone = Math.max(backgroundStarted + int(10, 60) * DAY, ppr - int(2, 14) * DAY);
  const passport = ppr + int(15, 35) * DAY;
  const landed = ppr + (inland ? int(5, 20) : int(25, 70)) * DAY;

  const reached = (ms) => (ms <= TODAY ? ms : null);
  const at = {
    aor: reached(aor),
    biometricsLetter: reached(biometricsLetter),
    biometricsDone: reached(biometricsDone),
    sponsorApproval: reached(sponsorApproval),
    medicalRequest: reached(medicalRequest),
    medicalExam: reached(medicalExam),
    medicalPassed: reached(medicalPassed),
    eligibility: reached(eligibility),
    preArrival: reached(preArrival),
    backgroundStarted: reached(backgroundStarted),
    backgroundDone: reached(backgroundDone),
    ppr: refused ? null : reached(ppr),
    passport: refused || inland ? null : reached(passport),
    landed: refused ? null : reached(landed),
  };
  const refusedOn = refused ? reached(sponsorApproval + int(60, 200) * DAY) : null;

  const status = refusedOn
    ? 'Refused'
    : at.landed
    ? 'Landed'
    : at.ppr
    ? 'PPR'
    : at.backgroundStarted
    ? 'Background check in progress'
    : at.preArrival
    ? 'Pre-arrival'
    : at.eligibility
    ? 'Eligibility in progress'
    : at.medicalPassed
    ? 'Medicals Passed'
    : at.sponsorApproval
    ? 'Sponsor Approved'
    : at.biometricsLetter
    ? 'Biometrics Letter'
    : at.aor
    ? 'AOR'
    : 'Application received';

  // Applicants often stop updating once they hear back; the tracker marks a
  // case Inactive after 50 days without one.
  const lastEvent = Math.max(...Object.values(at).filter(Boolean), submitted);
  const inactive = TODAY - lastEvent > 50 * DAY && chance(0.8);

  const caseId = `case-${930000 + i}`;
  const rec = {
    username: [`${pick(ADJ)}_${pick(NOUN)}${int(10, 99)}`, caseId],
    _slugs: caseId,
    state: inactive ? 'Inactive' : 'Active',
    sign_title: 'Sample data — not real applicants',
    c_at: trackerDate(submitted),
    comments_count: `${int(0, 3)} comments`,
  };
  const set = (label, value) => {
    if (value === null || value === undefined || value === '') return;
    rec[idOf[label]] = value;
  };
  const setDate = (label, ms, filledRate = 1) => {
    if (ms && chance(filledRate)) set(label, trackerDate(ms));
  };
  const days = (a, b) => (a && b ? Math.round((b - a) / DAY) : null);

  set('Current Status', status);
  set('Outland or Inland', stream);
  if (chance(0.95)) set('Nationality', nationality);
  if (chance(0.9)) set('Country of Residence', inland ? 'Canada' : nationality);
  if (chance(0.88)) set('PA have children?', children ? 'Yes' : 'No');
  set('Application Submitted On', trackerDate(submitted));
  if (chance(inland ? 0.5 : 0.35)) set('PA Visa office', weighted(inland ? INLAND_OFFICES : OUTLAND_OFFICES));

  setDate('AOR Date', at.aor, 0.82);
  setDate('Received by PA Visa office', at.aor && reached(aor + int(0, 5) * DAY), 0.25);
  setDate('Biometrics Invitation Letter', at.biometricsLetter, 0.7);
  setDate('Biometrics Completed', at.biometricsDone, 0.6);
  setDate('Sponsor Approval date', at.sponsorApproval, 0.65);
  setDate('Medical Request Date', at.medicalRequest, 0.6);
  setDate('Medical Exam Date', at.medicalExam, 0.55);
  setDate('Medical Passed Date', at.medicalPassed, 0.6);
  setDate('Eligibility in Progress', at.eligibility && reached(eligibility - int(5, 20) * DAY), 0.25);
  setDate('Eligibility Completed', at.eligibility, 0.45);
  setDate('Pre-Arrival Received', at.preArrival, 0.5);
  setDate('Background Check In Progress', at.backgroundStarted, 0.45);
  setDate('Background Check Completed', at.backgroundDone, 0.4);
  if (interview && at.sponsorApproval) {
    set('Interview', pick(['Requested', 'Attended', 'Passed']));
  } else if (chance(0.15)) {
    set('Interview', 'Not Requested');
  }
  if (inland) setDate('Portal 1 Email', at.ppr && reached(ppr - int(5, 15) * DAY), 0.4);
  // Most approved applicants record PPR; some only record what came after.
  setDate('Portal 2 Email / PPR Date', at.ppr, 0.88);
  setDate('Stamped Passport Received', at.passport, 0.45);
  setDate(inland ? 'eCoPR Date (Inland Landing)' : 'Landing Date (Outland)', at.landed, 0.35);
  setDate('Refused', refusedOn, 0.5);
  if (chance(0.08)) set('PA Mentioned as Unaccompanied Spouse?', chance(0.35) ? 'Yes' : 'No');

  const has = (label) => rec[idOf[label]] !== undefined;
  const span = (fromLabel, fromMs, toLabel, toMs) =>
    has(fromLabel) && has(toLabel) ? days(fromMs, toMs) : null;
  set('Received to AOR', span('Application Submitted On', submitted, 'AOR Date', aor));
  set('Days b/w Received and SA', span('Application Submitted On', submitted, 'Sponsor Approval date', sponsorApproval));
  set('Days from Submission to Passport Request', span('Application Submitted On', submitted, 'Portal 2 Email / PPR Date', ppr));

  return rec;
}

const records = Array.from({ length: COUNT }, (_, i) => buildCase(i));
fs.writeFileSync(OUT, JSON.stringify(records));
console.log(`Wrote ${records.length} synthetic spousal cases to ${path.relative(process.cwd(), OUT)}`);
