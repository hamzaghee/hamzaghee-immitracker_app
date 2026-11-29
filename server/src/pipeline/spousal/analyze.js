/**
 * Spousal Sponsorship analysis — the numbers behind the Spousal report.
 *
 * The report measures how long sponsorship takes, start to finish, and how
 * that differs across groups of applicants. Four rules shape every figure:
 *
 *   Inland and Outland are measured separately. They are different processes
 *   (applicants since 2023: a median of about 148 days to PPR Outland against
 *   about 422 Inland), so every timing figure is given per stream; a blended
 *   average would describe nobody.
 *
 *   The finish line is approval: the "Portal 2 Email / PPR Date". When that is
 *   blank the first later date filled in stands in for it: the stamped
 *   passport, then landing or eCoPR (whichever came first). Each figure that
 *   uses it reports how many cases were measured to which date.
 *
 *   Milestones are measured from submission, not from each other. IRCC runs
 *   the steps in parallel and in no fixed order (hundreds of cases had their
 *   medical request before sponsor approval), so "days from the previous step"
 *   would often be negative or meaningless. "Days from submission to reaching
 *   X" is always well defined.
 *
 *   Durations come from the dates, not the tracker's precomputed day columns.
 *   Negative spans are data-entry errors and are dropped.
 *
 * Month of application is used for volume only; processing time is never
 * bucketed by month.
 */

import { parseLooseDate } from '../filter.js';
import { F, STREAMS, SPOUSAL_STATUSES } from './fieldMap.js';

const MS_PER_DAY = 86400000;

/** Smallest group (approved cases) whose timing is shown or commented on. */
export const MIN_GROUP = 5;
/** Nationalities have a long tail; only the busiest are broken down. */
const TOP_NATIONALITIES = 10;
const TOP_OFFICES = 10;

const dateOf = (r, field) => parseLooseDate(r[field]);

/* ---------------- the finish line ---------------- */

/** Where a case's approval date comes from, in the order they are tried. */
export const APPROVAL_SOURCES = [
  { source: 'ppr', label: 'PPR / Portal 2 date' },
  { source: 'passport', label: 'stamped passport date' },
  { source: 'landing', label: 'landing or eCoPR date' },
];

/** The case's approval point: { date, source }, or null if it has none. */
export function approvalPoint(r) {
  const ppr = dateOf(r, F.ppr);
  if (ppr) return { date: ppr, source: 'ppr' };
  const passport = dateOf(r, F.passport);
  if (passport) return { date: passport, source: 'passport' };
  const landed = [dateOf(r, F.landing), dateOf(r, F.ecopr)].filter(Boolean).sort((a, b) => a - b)[0];
  return landed ? { date: landed, source: 'landing' } : null;
}

/** Statuses at or past approval. "DM" (decision made) is a retired value. */
const APPROVED_STATUSES = new Set(['PPR', 'DM', 'Landed']);

/** Refused by status or by a refusal date. */
export const isRefused = (r) => r[F.status] === 'Refused' || dateOf(r, F.refused) !== null;

/**
 * Approved by status or by any approval-or-later date, so an applicant who
 * filled in their PPR date but never moved their status still counts.
 */
export const isApproved = (r) => !isRefused(r) && (APPROVED_STATUSES.has(r[F.status]) || approvalPoint(r) !== null);

/** 'Outland' | 'Inland' | null */
export const streamOf = (r) => (STREAMS.includes(r[F.stream]) ? r[F.stream] : null);

/* ---------------- durations ---------------- */

/** Stands in for a field name: "this case's approval point". */
const APPROVAL = '@approval';
/** Stands in for a field name: landing or eCoPR, whichever came first. */
const LANDED = '@landed';

function pointOf(r, field) {
  if (field === APPROVAL) return approvalPoint(r)?.date ?? null;
  if (field === LANDED) return [dateOf(r, F.landing), dateOf(r, F.ecopr)].filter(Boolean).sort((a, b) => a - b)[0] ?? null;
  return dateOf(r, field);
}

/** Whole days from one date to another; null if either is missing or the span is negative. */
export function spanDays(r, from, to) {
  const a = pointOf(r, from);
  const b = pointOf(r, to);
  if (!a || !b) return null;
  const d = Math.round((b - a) / MS_PER_DAY);
  return d < 0 ? null : d;
}

/** Submission to approval — the report's headline duration. Approved cases only. */
export const totalDays = (r) => (isApproved(r) ? spanDays(r, F.submitted, APPROVAL) : null);

/**
 * The milestones, each measured from submission. Listed in the order a
 * typical Outland case reaches them; Inland reaches some in another order,
 * which is why each is measured from submission rather than from the one
 * before.
 */
export const MILESTONES = [
  { id: 'aor', label: 'AOR', field: F.aor },
  { id: 'sponsorApproval', label: 'Sponsor approval', field: F.sponsorApproval },
  { id: 'biometrics', label: 'Biometrics done', field: F.biometricsDone },
  { id: 'medicalPassed', label: 'Medicals passed', field: F.medicalPassed },
  { id: 'eligibility', label: 'Eligibility done', field: F.eligibilityDone },
  { id: 'preArrival', label: 'Pre-arrival', field: F.preArrival },
  { id: 'background', label: 'Background check done', field: F.backgroundDone },
  { id: 'approval', label: 'Approval (PPR)', field: APPROVAL },
];

/**
 * Single steps worth a tile of their own: each runs between two dates that do
 * come in a fixed order.
 */
export const STEPS = [
  { id: 'submittedToAor', label: 'Submission → AOR', from: F.submitted, to: F.aor },
  { id: 'aorToSponsorApproval', label: 'AOR → sponsor approval', from: F.aor, to: F.sponsorApproval },
  { id: 'medicalRequestToPassed', label: 'Medical request → medicals passed', from: F.medicalRequest, to: F.medicalPassed },
  { id: 'backgroundCheck', label: 'Background check started → done', from: F.backgroundStarted, to: F.backgroundDone },
  { id: 'approvalToLanding', label: 'Approval → landing or eCoPR', from: APPROVAL, to: LANDED },
];

/* ---------------- statistics ---------------- */

const round1 = (n) => Math.round(n * 10) / 10;

/** Mean / median / min / max / count over the finite numbers given. */
export function statsOf(values) {
  const n = values.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!n.length) return { mean: null, median: null, min: null, max: null, count: 0 };
  const mid = Math.floor(n.length / 2);
  return {
    mean: round1(n.reduce((s, x) => s + x, 0) / n.length),
    median: n.length % 2 ? n[mid] : round1((n[mid - 1] + n[mid]) / 2),
    min: n[0],
    max: n[n.length - 1],
    count: n.length,
  };
}

function quantile(sorted, q) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Extreme total durations, by the rule the other reports use (../outliers.js):
 * more than three interquartile ranges beyond the middle half of approved
 * cases, judged only once there are 20 of them. Judged per stream, since an
 * ordinary Inland case would look extreme against Outland. Such cases are left
 * out of every timing figure; they still count in tiles, status and shares.
 */
const OUTLIER_MIN_SAMPLE = 20;
const IQR_MULTIPLE = 3;

function detectOutliers(records) {
  const fences = {};
  for (const stream of STREAMS) {
    const days = records
      .filter((r) => streamOf(r) === stream)
      .map(totalDays)
      .filter((d) => d !== null)
      .sort((a, b) => a - b);
    if (days.length < OUTLIER_MIN_SAMPLE) continue;
    const q1 = quantile(days, 0.25);
    const q3 = quantile(days, 0.75);
    const iqr = q3 - q1;
    const lowerRaw = Math.round(q1 - IQR_MULTIPLE * iqr);
    fences[stream] = { upper: Math.round(q3 + IQR_MULTIPLE * iqr), lower: lowerRaw > 0 ? lowerRaw : null };
  }
  const isOutlier = (r) => {
    const f = fences[streamOf(r)];
    const d = totalDays(r);
    return Boolean(f) && d !== null && (d > f.upper || (f.lower !== null && d < f.lower));
  };
  const byStream = Object.fromEntries(
    STREAMS.map((s) => [
      s,
      {
        count: records.filter((r) => streamOf(r) === s && isOutlier(r)).length,
        lowerFenceDays: fences[s]?.lower ?? null,
        upperFenceDays: fences[s]?.upper ?? null,
      },
    ])
  );
  return {
    isOutlier,
    summary: { count: records.filter(isOutlier).length, byStream },
  };
}

/* ---------------- grouping ---------------- */

function countBy(rows, keyOf) {
  const acc = {};
  for (const r of rows) {
    const k = keyOf(r);
    if (k !== null && k !== undefined && k !== '') acc[k] = (acc[k] || 0) + 1;
  }
  return acc;
}

const ranked = (counts, limit = Infinity) =>
  Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([label, count]) => ({ label, count }));

/** Median days from submission to each milestone, with its case count. */
function milestonesOf(rows) {
  return Object.fromEntries(
    MILESTONES.map((m) => {
      const values = rows.map((r) => (m.field === APPROVAL ? totalDays(r) : spanDays(r, F.submitted, m.field)));
      const st = statsOf(values);
      return [m.id, { medianDays: st.median, meanDays: st.mean, count: st.count }];
    })
  );
}

/** Total and milestone timings for one set of cases. */
function timingsOf(rows) {
  return {
    total: statsOf(rows.map(totalDays)),
    milestones: milestonesOf(rows),
  };
}

/**
 * The breakdown for one variable, one stream at a time.
 *
 * Groups need MIN_GROUP approved cases to appear, so a figure never rests on
 * one or two applicants; how many were left out is returned for the chart
 * note. Each milestone median comes from whichever cases recorded it, so each
 * carries its own count.
 *
 * @param {object[]} rows cases with outliers already removed
 * @param {(r: object) => string|null} keyOf the group a case belongs to
 */
function breakdownByStream(rows, keyOf, { limit = Infinity } = {}) {
  const out = {};
  for (const stream of STREAMS) {
    const byKey = new Map();
    for (const r of rows) {
      if (streamOf(r) !== stream) continue;
      const k = keyOf(r);
      if (k === null || k === undefined || k === '') continue;
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(r);
    }
    const all = [...byKey.entries()].map(([label, groupRows]) => ({
      label,
      cases: groupRows.length,
      approved: groupRows.filter(isApproved).length,
      ...timingsOf(groupRows),
    }));
    const eligible = all
      .filter((g) => g.total.count >= MIN_GROUP)
      .sort((a, b) => b.total.count - a.total.count);
    const groups = eligible.slice(0, limit);
    out[stream] = {
      groups,
      omittedGroups: all.length - groups.length,
      casesSpecifying: [...byKey.values()].reduce((s, g) => s + g.length, 0),
    };
  }
  return out;
}

/** Yes / No / unknown from a yes/no column; a blank is unknown, not no. */
const yesNo = (value) => (value === 'Yes' || value === 'No' ? value : null);

/** Interview: any of Requested / Attended / Passed / Failed is a yes. */
function interviewed(r) {
  const v = r[F.interview];
  if (v === 'Not Requested') return 'No';
  if (v || dateOf(r, F.interviewDate)) return 'Yes';
  return null;
}

/* ---------------- the process line ---------------- */

const STAGE_LABELS = {
  'Application received': 'Received',
  AOR: 'AOR',
  'Biometrics Letter': 'Biometrics',
  'Sponsor Approved': 'Sponsor approved',
  'Received by PA Visa office': 'At visa office',
  'Medicals Passed': 'Medicals passed',
  'Eligibility in progress': 'Eligibility',
  'Pre-arrival': 'Pre-arrival',
  'Background check in progress': 'Background check',
  PPR: 'PPR',
  DM: 'Decision made',
  Landed: 'Landed',
  Refused: 'Refused',
};

/* ---------------- the summary ---------------- */

/**
 * The latest date anywhere in the records: the day the data runs to. Waiting
 * times of unfinished cases are measured to it, so a report is reproducible
 * from its dataset rather than drifting with the clock.
 */
export function dataAsOf(records) {
  let max = null;
  for (const r of records) {
    for (const field of Object.values(F)) {
      const d = dateOf(r, field);
      if (d && (!max || d > max)) max = d;
    }
  }
  return max;
}

/**
 * @param {object[]} records relabelled, filtered spousal records
 * @param {object} [options]
 * @param {boolean} [options.excludeOutliers] leave extreme durations out of
 *   every timing figure (see detectOutliers)
 * @param {Date} [options.asOf] the date waiting times run to; defaults to the
 *   latest date in the records
 * @returns {object} the summary payload for the Spousal report
 */
export function analyzeSpousal(records, { excludeOutliers = false, asOf } = {}) {
  const total = records.length;
  const asOfDate = asOf || dataAsOf(records);

  const outliers = excludeOutliers ? detectOutliers(records) : null;
  const timed = outliers ? records.filter((r) => !outliers.isOutlier(r)) : records;

  /* tiles */
  const approvedCount = records.filter(isApproved).length;
  const refusedCount = records.filter(isRefused).length;

  const perStream = {};
  for (const stream of STREAMS) {
    const all = records.filter((r) => streamOf(r) === stream);
    const rows = timed.filter((r) => streamOf(r) === stream);
    const approvedRows = rows.filter(isApproved);

    /* headline: submission to approval, and what it was measured to */
    const totalStats = statsOf(rows.map(totalDays));
    const finishSources = Object.fromEntries(APPROVAL_SOURCES.map(({ source }) => [source, 0]));
    for (const r of rows) {
      if (totalDays(r) !== null) finishSources[approvalPoint(r).source] += 1;
    }

    /*
     * Unfinished cases: how long they have waited so far. Recent periods only
     * contain the cases that finished quickly, so the approved figure alone
     * flatters them; this shows the other side.
     */
    const inProgress = all.filter((r) => !isApproved(r) && !isRefused(r));
    const waits = inProgress
      .map((r) => {
        const sub = dateOf(r, F.submitted);
        return sub && asOfDate ? Math.round((asOfDate - sub) / MS_PER_DAY) : null;
      })
      .filter((d) => d !== null && d >= 0);
    const waiting = statsOf(waits);
    const pastMedian = totalStats.median === null ? null : waits.filter((d) => d > totalStats.median).length;
    // Applicants often stop updating once they hear back, so an unfinished
    // case nobody has touched in weeks may well be finished. The tracker marks
    // a case Inactive after 50 days without an update: a converted pull keeps
    // it as Activity (scripts/convert-tracker-pull.mjs), a raw website pull as
    // State. Exports taken from the database carry no such flag.
    const stale = inProgress.filter((r) => r.Activity === 'Inactive' || r.State === 'Inactive').length;

    perStream[stream] = {
      cases: all.length,
      approved: all.filter(isApproved).length,
      refused: all.filter(isRefused).length,
      inProgress: inProgress.length,
      daysToApproval: totalStats,
      finishSources,
      waiting: { ...waiting, pastApprovalMedian: pastMedian, notUpdatedRecently: stale },
      milestones: milestonesOf(rows),
      steps: STEPS.map((s) => ({
        id: s.id,
        label: s.label,
        ...statsOf(rows.map((r) => spanDays(r, s.from, s.to))),
      })),
      approvedTimed: approvedRows.length,
    };
  }

  /* where applications are now */
  const statusBreakdown = countBy(records, (r) => r[F.status]);
  const stageCounts = Object.fromEntries(
    STREAMS.map((stream) => {
      const rows = records.filter((r) => streamOf(r) === stream);
      const counts = countBy(rows, (r) => r[F.status]);
      return [
        stream,
        SPOUSAL_STATUSES.map((status) => ({ status, label: STAGE_LABELS[status], count: counts[status] || 0 })),
      ];
    })
  );
  const known = new Set(SPOUSAL_STATUSES);
  const otherStatusCount = records.filter((r) => !known.has(r[F.status])).length;

  /* who is applying */
  const monthlyApplications = {};
  for (const r of records) {
    const d = dateOf(r, F.submitted);
    const stream = streamOf(r);
    if (!d || !stream) continue;
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    monthlyApplications[key] ??= { Outland: 0, Inland: 0 };
    monthlyApplications[key][stream] += 1;
  }

  /* breakdowns, stream by stream */
  const byGroup = {
    nationality: breakdownByStream(timed, (r) => r[F.nationality], { limit: TOP_NATIONALITIES }),
    office: breakdownByStream(timed, (r) => r[F.office], { limit: TOP_OFFICES }),
    children: breakdownByStream(timed, (r) => yesNo(r[F.children])),
    interview: breakdownByStream(timed, interviewed),
    unaccompanied: breakdownByStream(timed, (r) => yesNo(r[F.unaccompanied])),
  };

  /* individual cases */
  const cases = timed
    .map((r) => {
      const days = totalDays(r);
      if (days === null) return null;
      const caseId = r['Case ID'] || r['_slugs'] || r['Username'] || 'Unknown';
      const nationality = r[F.nationality] || '';
      const stream = streamOf(r) || '';
      return {
        caseId,
        stream,
        nationality,
        office: r[F.office] || '',
        measuredTo: approvalPoint(r).source,
        days,
        label: [nationality, caseId].filter(Boolean).join(' / '),
      };
    })
    .filter(Boolean);
  // Per stream: across both, the slowest would all be Inland and the quickest
  // all Outland, which says nothing the headline tiles do not.
  const ofStream = (s) => cases.filter((c) => c.stream === s);
  const slowestCases = Object.fromEntries(STREAMS.map((s) => [s, ofStream(s).sort((a, b) => b.days - a.days).slice(0, 5)]));
  const quickestCases = Object.fromEntries(STREAMS.map((s) => [s, ofStream(s).sort((a, b) => a.days - b.days).slice(0, 5)]));

  /* how many filled in the optional fields */
  const filled = (keyOf) => records.filter((r) => {
    const v = keyOf(r);
    return v !== null && v !== undefined && v !== '';
  }).length;
  const coverage = {
    stream: filled(streamOf),
    nationality: filled((r) => r[F.nationality]),
    office: filled((r) => r[F.office]),
    children: filled((r) => yesNo(r[F.children])),
    interview: filled(interviewed),
    unaccompanied: filled((r) => yesNo(r[F.unaccompanied])),
    pprDate: filled((r) => dateOf(r, F.ppr)),
  };

  return {
    totalRecordsAnalyzed: total,
    approvedCount,
    refusedCount,
    // Defined as the remainder so the tiles always add up to Cases Submitted.
    inProgressCount: total - approvedCount - refusedCount,
    asOf: asOfDate ? asOfDate.toISOString().slice(0, 10) : null,

    streams: STREAMS.filter((s) => perStream[s].cases > 0),
    byStream: perStream,
    milestoneDefs: MILESTONES.map(({ id, label }) => ({ id, label })),

    statusBreakdown,
    stageCounts,
    otherStatusCount,

    monthlyApplications: Object.fromEntries(Object.entries(monthlyApplications).sort()),
    streamShares: STREAMS.map((s) => ({ label: s, count: perStream[s].cases })),
    topNationalities: ranked(countBy(records, (r) => r[F.nationality]), TOP_NATIONALITIES),
    topOffices: ranked(countBy(records, (r) => r[F.office]), TOP_OFFICES),

    byGroup,
    minGroup: MIN_GROUP,

    slowestCases,
    quickestCases,

    coverage,
    outliers: outliers ? outliers.summary : null,
  };
}
