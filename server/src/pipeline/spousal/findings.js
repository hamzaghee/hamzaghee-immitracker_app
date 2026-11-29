/**
 * Findings for the Spousal Sponsorship report — the question bank behind its
 * AI analysis, built the same way as ../citizenship/findings.js.
 *
 * Code asks the questions; the model only writes up the answers that stand
 * out. Every finding has the shape the writer and the fact check expect:
 *
 *   { id, chart, topic, statement, facts, angle, keyFigures, sides, score }
 *
 * Two rules from the report carry through. Every question is asked within one
 * stream, never across a blend of Inland and Outland. And processing times are
 * medians, so every duration fact is named as one ("…MedianDays"): the model
 * has no average to quote.
 *
 * None of the questions relates the month a case was submitted to how long it
 * took — the report deliberately does not treat the calendar as a factor.
 */

import { DAYS_PER_MONTH } from '../analyze.js';
import { MIN_GROUP } from './analyze.js';
import { SP_CHART, streamsOf } from '../../../../shared/spousalReport.js';

export const MAX_FINDINGS = 14;

/* ---------------- helpers ---------------- */

const round1 = (x) => Math.round(x * 10) / 10;
const toMonths = (days) => round1(days / DAYS_PER_MONTH);
const pct = (n, d) => {
  if (!d) return 0;
  const p = (n / d) * 100;
  return p >= 10 ? Math.round(p) : round1(p);
};
const whole = (x) => (typeof x === 'number' ? Math.round(x) : x);
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const fewCases = (n) => (n < 10 ? 0.8 : 1);

/** Days with their months twin, the pairing every duration fact uses. */
const dur = (prefix, days) =>
  days === null || days === undefined ? {} : { [`${prefix}Days`]: days, [`${prefix}Months`]: toMonths(days) };

/**
 * Of the milestones both groups recorded enough of, the one reached latest by
 * the slower group relative to the faster. Lets a comparison say where the
 * extra time shows up, not only that it exists.
 */
function biggestMilestoneGap(slow, fast, defs) {
  let best = null;
  for (const m of defs) {
    if (m.id === 'approval') continue;
    const a = slow.milestones[m.id];
    const z = fast.milestones[m.id];
    if (!a || !z || a.count < MIN_GROUP || z.count < MIN_GROUP) continue;
    const gap = whole(a.medianDays) - whole(z.medianDays);
    if (!best || gap > best.gap) best = { milestone: m.label, slowDays: whole(a.medianDays), fastDays: whole(z.medianDays), gap };
  }
  return best && best.gap > 0 ? best : null;
}

/* ---------------- the questions ---------------- */

/** How much longer Inland takes than Outland. */
function qStreamGap(ctx) {
  const s = ctx.summary;
  const out = s.byStream.Outland?.daysToApproval;
  const inl = s.byStream.Inland?.daysToApproval;
  if (!out?.count || !inl?.count || out.count < MIN_GROUP || inl.count < MIN_GROUP) return [];
  const outDays = whole(out.median);
  const inDays = whole(inl.median);
  const slow = inDays >= outDays ? { name: 'Inland', days: inDays, n: inl.count } : { name: 'Outland', days: outDays, n: out.count };
  const fast = slow.name === 'Inland' ? { name: 'Outland', days: outDays, n: out.count } : { name: 'Inland', days: inDays, n: inl.count };
  const longer = slow.days - fast.days;
  return [
    {
      id: 'stream-gap',
      chart: SP_CHART.milestones,
      topic: 'Inland against Outland',
      statement:
        `${slow.name} applications took a median of ${slow.days} days from submission to approval (${slow.n} cases), ` +
        `${longer} days longer than ${fast.name} at ${fast.days} days (${fast.n} cases).`,
      facts: {
        slowerStream: slow.name,
        fasterStream: fast.name,
        ...dur('slowerStreamMedian', slow.days),
        ...dur('fasterStreamMedian', fast.days),
        daysLonger: longer,
        slowerStreamApprovedCases: slow.n,
        fasterStreamApprovedCases: fast.n,
      },
      angle: 'Which stream a couple applies through matters more to the wait than anything else in this report.',
      keyFigures: [slow.days, fast.days],
      sides: [
        { names: [slow.name], dir: 'slow' },
        { names: [fast.name], dir: 'fast' },
      ],
      score: clamp01(0.5 + pct(longer, fast.days) / 300),
    },
  ];
}

/** Unfinished cases already past the approved median, and how many are stale. */
function qWaiting(ctx) {
  const s = ctx.summary;
  return streamsOf(s).flatMap((stream) => {
    const b = s.byStream[stream];
    const w = b.waiting;
    const median = whole(b.daysToApproval.median);
    if (!w.count || w.count < MIN_GROUP * 2 || median === null || !w.pastApprovalMedian) return [];
    const pastPct = pct(w.pastApprovalMedian, w.count);
    if (pastPct < 25) return [];
    return [
      {
        id: `waiting-${stream.toLowerCase()}`,
        chart: SP_CHART.milestones,
        topic: `${stream} cases still waiting`,
        statement:
          `${w.pastApprovalMedian} of the ${w.count} ${stream} cases still waiting (${pastPct}%) have already waited longer than the ` +
          `${median}-day median of approved ${stream} cases. ${w.notUpdatedRecently} of the ${w.count} have not been updated in 50 days or more.`,
        facts: {
          stream,
          casesStillWaiting: w.count,
          casesPastApprovedMedian: w.pastApprovalMedian,
          pastApprovedMedianPct: pastPct,
          ...dur('approvedMedian', median),
          ...dur('waitedSoFarMedian', whole(w.median)),
          casesNotUpdatedIn50Days: w.notUpdatedRecently,
          inactiveAfterDays: 50,
          notUpdatedPct: pct(w.notUpdatedRecently, w.count),
          measuredTo: s.asOf,
        },
        angle:
          'The approved median describes the cases that have finished, which in a recent period are mostly the quick ones. ' +
          'Many unfinished cases have waited longer already, though some of them have probably finished without the applicant updating the tracker.',
        keyFigures: [pastPct, w.pastApprovalMedian],
        sides: [],
        score: clamp01(0.45 + pastPct / 200),
      },
    ];
  });
}

/** The longest stretch between two milestones, per stream. */
function qLongestStretch(ctx) {
  const s = ctx.summary;
  return streamsOf(s).flatMap((stream) => {
    const ms = (s.milestoneDefs || [])
      .map((m) => ({ ...m, ...s.byStream[stream].milestones[m.id] }))
      .filter((m) => m.count >= MIN_GROUP && m.medianDays !== null)
      .map((m) => ({ ...m, day: whole(m.medianDays) }))
      .sort((a, b) => a.day - b.day);
    if (ms.length < 3) return [];
    let best = null;
    for (let i = 1; i < ms.length; i++) {
      const gap = ms[i].day - ms[i - 1].day;
      if (!best || gap > best.gap) best = { from: ms[i - 1], to: ms[i], gap };
    }
    const total = ms[ms.length - 1].day;
    const share = pct(best.gap, total);
    if (share < 30) return [];
    return [
      {
        id: `longest-stretch-${stream.toLowerCase()}`,
        chart: SP_CHART.timeline,
        topic: `${stream}: the longest quiet stretch`,
        statement:
          `For ${stream} cases, the longest stretch between milestones is from ${best.from.label} (day ${best.from.day}) ` +
          `to ${best.to.label} (day ${best.to.day}): ${best.gap} days, ${share}% of the ${total} days to the last milestone.`,
        facts: {
          stream,
          fromMilestone: best.from.label,
          fromMilestoneMedianDay: best.from.day,
          toMilestone: best.to.label,
          toMilestoneMedianDay: best.to.day,
          stretchDays: best.gap,
          ...dur('lastMilestoneMedian', total),
          stretchSharePct: share,
        },
        angle: 'Most of the wait is in this one stretch, where applicants usually hear nothing.',
        keyFigures: [best.gap, share],
        sides: [],
        score: clamp01(0.35 + share / 150),
      },
    ];
  });
}

/** Extreme cases left out, per stream. */
function qOutliers(ctx) {
  const o = ctx.summary.outliers;
  if (!o?.count) return [];
  const parts = streamsOf(ctx.summary).filter((st) => o.byStream?.[st]?.count);
  return [
    {
      id: 'outliers-excluded',
      chart: SP_CHART.slowest,
      topic: 'Extreme cases excluded',
      statement:
        `${o.count} extreme case${o.count === 1 ? ' was' : 's were'} left out of the processing times: ` +
        parts.map((st) => `${o.byStream[st].count} ${st}, over ${o.byStream[st].upperFenceDays} days`).join('; ') +
        '.',
      facts: {
        excludedCases: o.count,
        ...Object.fromEntries(
          parts.flatMap((st) => [
            [`excluded${st}`, o.byStream[st].count],
            [`upperLimit${st}Days`, o.byStream[st].upperFenceDays],
          ])
        ),
      },
      angle: 'A few very long cases were left out so they do not make typical waits look longer than they are.',
      keyFigures: [o.count],
      sides: [],
      score: 0.5,
    },
  ];
}

/** Many open cases waiting at one stage, per stream. */
function qBottleneck(ctx) {
  const s = ctx.summary;
  const done = new Set(['PPR', 'DM', 'Landed', 'Refused']);
  return streamsOf(s).flatMap((stream) => {
    const open = (s.stageCounts?.[stream] || []).filter((x) => !done.has(x.status));
    const openTotal = open.reduce((n, x) => n + x.count, 0);
    if (openTotal < MIN_GROUP * 2) return [];
    const top = [...open].sort((a, b) => b.count - a.count)[0];
    const share = pct(top.count, openTotal);
    if (share < 35) return [];
    return [
      {
        id: `stage-bottleneck-${stream.toLowerCase()}`,
        chart: SP_CHART.process,
        topic: `Where open ${stream} cases are waiting`,
        statement: `${top.count} of the ${openTotal} ${stream} cases still in progress (${share}%) are at ${top.label}.`,
        facts: { stream, stage: top.label, casesAtStage: top.count, casesInProgress: openTotal, sharePct: share },
        angle: 'Many open cases are waiting at this one stage.',
        keyFigures: [share, top.count],
        sides: [],
        score: clamp01(0.3 + (share - 35) / 100),
      },
    ];
  });
}

/** The slowest group against the fastest for one variable, within one stream. */
function groupGap(ctx, { key, chart, noun, sensitive = false, idPrefix, minGapPct = 10 }) {
  const s = ctx.summary;
  return streamsOf(s).flatMap((stream) => {
    const groups = s.byGroup?.[key]?.[stream]?.groups || [];
    if (groups.length < 2) return [];
    const sorted = [...groups].sort((a, b) => b.total.median - a.total.median);
    const slow = sorted[0];
    const fast = sorted[sorted.length - 1];
    const slowDays = whole(slow.total.median);
    const fastDays = whole(fast.total.median);
    const longer = slowDays - fastDays;
    const gapPct = pct(longer, fastDays);
    if (gapPct < minGapPct) return [];

    const where = biggestMilestoneGap(slow, fast, s.milestoneDefs || []);
    const facts = {
      stream,
      comparing: noun,
      slowerGroup: slow.label,
      fasterGroup: fast.label,
      ...dur('slowerGroupMedian', slowDays),
      ...dur('fasterGroupMedian', fastDays),
      daysLonger: longer,
      differencePct: gapPct,
      slowerGroupApprovedCases: slow.total.count,
      fasterGroupApprovedCases: fast.total.count,
      groupsCompared: groups.length,
    };
    if (where) {
      Object.assign(facts, {
        milestoneWithBiggestGap: where.milestone,
        milestoneSlowerGroupDay: where.slowDays,
        milestoneFasterGroupDay: where.fastDays,
        milestoneDaysLater: where.gap,
      });
    }
    if (sensitive) facts.sensitive = true;

    return [
      {
        id: `${idPrefix}-gap-${stream.toLowerCase()}`,
        chart,
        topic: `${stream}, by ${noun}: slowest against fastest`,
        statement:
          `Among ${stream} cases by ${noun}, ${slow.label} took longest from submission to approval at a median of ${slowDays} days (${slow.total.count} cases), ` +
          `${longer} days longer than ${fast.label} at ${fastDays} days (${fast.total.count} cases).` +
          (where ? ` ${where.milestone} came ${where.gap} days later: day ${where.slowDays} against day ${where.fastDays}.` : ''),
        facts,
        angle: sensitive
          ? 'Describe the gap and the sample sizes only. Give no reason for it.'
          : where
          ? `Say where the extra time shows up: ${where.milestone} comes later.`
          : 'One group is taking noticeably longer than another.',
        keyFigures: [slowDays, longer],
        sides: [
          { names: [slow.label], dir: 'slow' },
          { names: [fast.label], dir: 'fast' },
        ],
        score: clamp01(0.3 + gapPct / 100) * fewCases(Math.min(slow.total.count, fast.total.count)),
      },
    ];
  });
}

const qNationalityGap = (ctx) =>
  groupGap(ctx, {
    key: 'nationality',
    chart: SP_CHART.stepsNationality,
    noun: 'nationality',
    idPrefix: 'nationality',
    sensitive: true,
    minGapPct: 15,
  });

const qOfficeGap = (ctx) =>
  groupGap(ctx, { key: 'office', chart: SP_CHART.stepsOffice, noun: 'visa office', idPrefix: 'office' });

/** Whether children, an interview, or being named unaccompanied goes with a different wait. */
function factor(ctx, { key, idPrefix, yesText, noText }) {
  const s = ctx.summary;
  return streamsOf(s).flatMap((stream) => {
    const groups = s.byGroup?.[key]?.[stream]?.groups || [];
    const yes = groups.find((g) => g.label === 'Yes');
    const no = groups.find((g) => g.label === 'No');
    if (!yes || !no) return [];
    const yesDays = whole(yes.total.median);
    const noDays = whole(no.total.median);
    const diff = yesDays - noDays;
    const diffPct = pct(Math.abs(diff), noDays);
    if (diffPct < 10) return [];
    return [
      {
        id: `${idPrefix}-effect-${stream.toLowerCase()}`,
        chart: SP_CHART.stepsFactors,
        topic: `${stream}: ${yesText}`,
        statement:
          `Approved ${stream} cases with ${yesText} took a median of ${yesDays} days from submission to approval (${yes.total.count} cases), ` +
          `against ${noDays} days with ${noText} (${no.total.count} cases).`,
        facts: {
          stream,
          ...dur(`${idPrefix}Median`, yesDays),
          [`${idPrefix}ApprovedCases`]: yes.total.count,
          ...dur('withoutMedian', noDays),
          withoutApprovedCases: no.total.count,
          daysDifference: Math.abs(diff),
          differencePct: diffPct,
          direction: diff > 0 ? 'longer' : 'shorter',
        },
        angle: `${yesText[0].toUpperCase()}${yesText.slice(1)} goes with a ${diff > 0 ? 'longer' : 'shorter'} wait.`,
        keyFigures: [yesDays, Math.abs(diff)],
        // As in Citizenship: "interview" also matches inside "no interview", so
        // direction is left to the reviewer rather than checked in code.
        sides: [],
        score: clamp01(0.4 + diffPct / 100) * fewCases(yes.total.count),
      },
    ];
  });
}

const qChildren = (ctx) => factor(ctx, { key: 'children', idPrefix: 'children', yesText: 'children', noText: 'no children' });
const qInterview = (ctx) => factor(ctx, { key: 'interview', idPrefix: 'interview', yesText: 'an interview', noText: 'no interview' });
const qUnaccompanied = (ctx) =>
  factor(ctx, {
    key: 'unaccompanied',
    idPrefix: 'unaccompanied',
    yesText: 'the applicant named as an unaccompanied spouse',
    noText: 'the applicant not named',
  });

/** The step between two dates that takes longest, per stream. */
function qLongestStep(ctx) {
  const s = ctx.summary;
  return streamsOf(s).flatMap((stream) => {
    const b = s.byStream[stream];
    const total = whole(b.daysToApproval.median);
    const steps = b.steps.filter((x) => x.count >= MIN_GROUP && x.median !== null && x.id !== 'approvalToLanding');
    if (!total || !steps.length) return [];
    const top = [...steps].sort((a, c) => c.median - a.median)[0];
    const days = whole(top.median);
    const share = pct(days, total);
    if (share < 25) return [];
    return [
      {
        id: `longest-step-${stream.toLowerCase()}`,
        chart: SP_CHART.milestones,
        topic: `${stream}: the longest single step`,
        statement: `For ${stream} cases, ${top.label} takes a median of ${days} days (${top.count} cases), against ${total} days from submission to approval.`,
        facts: { stream, step: top.label, ...dur('stepMedian', days), stepCases: top.count, ...dur('approvalMedian', total), stepSharePct: share },
        angle: 'This single step accounts for a large part of the whole wait.',
        keyFigures: [days, share],
        sides: [],
        score: clamp01(0.3 + share / 200),
      },
    ];
  });
}

/** In the order a reader meets the charts. */
const QUESTIONS = [
  qStreamGap,
  qWaiting,
  qLongestStep,
  qBottleneck,
  qLongestStretch,
  qNationalityGap,
  qOfficeGap,
  qChildren,
  qInterview,
  qUnaccompanied,
  qOutliers,
];

/** Questions asked once for the whole report; the rest are asked per stream. */
const ACROSS_STREAMS = new Set([qStreamGap, qOutliers]);

/**
 * @param {object[]} records the report's filtered rows, extreme cases included
 * @param {object} summary analyzeSpousal() output, run with excludeOutliers
 * @returns {{ findings: object[], asked: number }}
 */
export function buildSpousalFindings(records, summary) {
  const ctx = { records, summary };
  const findings = [];
  for (const q of QUESTIONS) {
    try {
      findings.push(...q(ctx));
    } catch (err) {
      // One broken question must not cost the report the rest.
      console.warn(`[findings] ${q.name} failed: ${err.message}`);
    }
  }
  return {
    findings: findings
      .map((f) => ({ ...f, score: Math.round(f.score * 100) / 100 }))
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_FINDINGS),
    // Most questions are asked once per stream, so count them that way: the
    // progress line reads "N of M questions notable".
    asked: QUESTIONS.reduce((n, q) => n + (ACROSS_STREAMS.has(q) ? 1 : streamsOf(summary).length), 0),
  };
}
