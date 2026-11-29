/**
 * Spousal Sponsorship report datasets, shared by the React dashboard and the
 * exported report — the counterpart of citizenshipReport.js.
 *
 * Shaping happens once here so the on-screen figures and the downloaded ones
 * cannot drift apart.
 */

import { fmt, PALETTE } from './chartGeometry.js';
import { coverageNote, processStages } from './reportData.js';

/** Stable chart ids. AI notes are attached to a chart by id. */
export const SP_CHART = {
  milestones: 'milestones',
  process: 'process',
  timeline: 'timeline',
  monthlyApplications: 'monthly-applications',
  streams: 'streams',
  nationalities: 'nationalities',
  offices: 'offices',
  stepsNationality: 'steps-nationality',
  stepsOffice: 'steps-office',
  stepsFactors: 'steps-factors',
  slowest: 'slowest-cases',
  quickest: 'quickest-cases',
};

export const STREAMS = ['Outland', 'Inland'];

/** Stream colours, fixed by stream so a filter never repaints one. */
export const STREAM_COLOR_SLOT = { Outland: 0, Inland: 1 };

/**
 * The milestones a strip chart marks, with their colour slot. Approval is the
 * end of each row and drawn as its own marker. The table views and the
 * timeline chart show every milestone; the strips keep to four so the dots
 * stay readable.
 */
export const STRIP_MARKS = [
  { id: 'aor', label: 'AOR', slot: 0 },
  { id: 'sponsorApproval', label: 'Sponsor approval', slot: 1 },
  { id: 'medicalPassed', label: 'Medicals passed', slot: 2 },
  { id: 'background', label: 'Background check done', slot: 3 },
];

const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;
const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : 0);

/** The streams present in this report, in fixed order. */
export const streamsOf = (s) => STREAMS.filter((x) => s?.streams?.includes(x));

/* ---------------- notes ---------------- */

const MEASURED = {
  ppr: 'PPR / Portal 2 date',
  passport: 'stamped passport',
  landing: 'landing or eCoPR',
};
export const measuredLabel = (source) => MEASURED[source] || source;

/** Under the headline tiles: what "approval" was measured to, per stream. */
export function finishNote(s) {
  const parts = streamsOf(s).map((stream) => {
    const f = s.byStream[stream].finishSources || {};
    const later = [
      f.passport ? `stamped passport (${fmt(f.passport)})` : '',
      f.landing ? `landing or eCoPR (${fmt(f.landing)})` : '',
    ].filter(Boolean);
    return later.length ? `${stream}: ${later.join(', ')}` : '';
  }).filter(Boolean);
  const base = 'Measured from the application date to the PPR or Portal 2 date, for approved cases.';
  return parts.length
    ? `${base} Where that date is blank the first later date is used — ${parts.join('; ')}.`
    : base;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-11-28" -> "Nov 28, 2026": the last date in the data, as the report prints it. */
export function asOfLabel(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s?.asOf || '');
  return m ? `${MONTH_NAMES[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : '';
}

/** Under the "still waiting" tile. */
export function waitingNote(s, stream) {
  const b = s.byStream[stream];
  const w = b.waiting;
  if (!w.count) return '';
  const past = w.pastApprovalMedian
    ? `${plural(w.pastApprovalMedian, 'has', 'have')} already waited longer than the approved median. `
    : '';
  const stale = w.notUpdatedRecently
    ? `${plural(w.notUpdatedRecently, 'case has', 'cases have')} not been updated in 50 days or more, so some may have finished without saying so.`
    : '';
  return `${stream}: of ${plural(w.count, 'unfinished case', 'unfinished cases')} (measured to ${asOfLabel(s)}), ${past}${stale}`.trim();
}

/** Applies to every chart built from processing times. */
export function spOutlierNote(s) {
  const o = s?.outliers;
  if (!o?.count) return '';
  const parts = streamsOf(s)
    .filter((stream) => o.byStream?.[stream]?.count)
    .map((stream) => {
      const x = o.byStream[stream];
      return `${fmt(x.count)} ${stream} (over ${fmt(x.upperFenceDays)} days${x.lowerFenceDays ? ` or under ${fmt(x.lowerFenceDays)}` : ''})`;
    });
  return `Excludes ${plural(o.count, 'extreme case', 'extreme cases')} that would distort processing times: ${parts.join(', ')}.`;
}

export const MILESTONE_NOTE =
  'Each milestone is the median number of days from submission to reaching it, over the cases that recorded that date. IRCC runs several steps at once, so they are measured from submission rather than from each other.';

/** Under a strip chart: the sample rule and any groups it left out. */
export function groupNote(byStream, minGroup) {
  const omitted = STREAMS.reduce((n, s) => n + (byStream?.[s]?.omittedGroups || 0), 0);
  return `${MILESTONE_NOTE} Groups with fewer than ${fmt(minGroup)} approved cases are not shown${
    omitted ? ` (${plural(omitted, 'group', 'groups')})` : ''
  }.`;
}

const LEADS = {
  nationality: 'Not all applicants give their nationality.',
  office: 'Not all applicants name their visa office.',
  factors: 'Not all applicants say whether they have children, had an interview or were mentioned as an unaccompanied spouse.',
};

export const coverageFor = (s, key) => {
  if (key === 'factors') {
    const c = s.coverage || {};
    return coverageNote(LEADS.factors, Math.max(c.children || 0, c.interview || 0, c.unaccompanied || 0), s.totalRecordsAnalyzed);
  }
  return coverageNote(LEADS[key], s.coverage?.[key] ?? 0, s.totalRecordsAnalyzed);
};

export const SP_PROCESS_NOTE =
  'Cases by their current status. Many applicants stop updating once they hear back, so the later stages are undercounted here; the Approved tile also counts anyone with a PPR, passport, landing or eCoPR date.';

const APPROVED = new Set(['PPR', 'DM', 'Landed']);

/**
 * One stream's process line. Refused sits beside the line, as in Express
 * Entry; the retired "Decision made" status is shown only where it is used.
 */
export function spProcessStages(s, stream) {
  const all = s.stageCounts?.[stream] || [];
  const refused = all.find((x) => x.status === 'Refused')?.count || 0;
  const stages = all.filter((x) => x.status !== 'Refused' && (x.status !== 'DM' || x.count > 0));
  return processStages(
    {
      stageCounts: stages,
      totalRecordsAnalyzed: s.byStream?.[stream]?.cases || 0,
      refusalCount: refused,
      otherStatusCount: 0,
    },
    { done: APPROVED, withRefused: true }
  );
}

/* ---------------- rows ---------------- */

/** [{ label, count }] -> [{ label, value, count }] with value as % of total. */
export const shareOf = (rows, total) =>
  (rows || []).map((r) => ({ label: r.label, count: r.count, value: pct(r.count, total) }));

const SHORT_MILESTONE = {
  sponsorApproval: 'Sponsor',
  biometrics: 'Biometrics',
  medicalPassed: 'Medicals',
  eligibility: 'Eligibility',
  preArrival: 'Pre-arrival',
  background: 'Background',
  approval: 'Approval',
};

/**
 * The timeline: each milestone with its median days from submission, one bar
 * per stream. [{ label, values: [{ name, value, count, color }] }]
 */
export function timelineRows(s, palette = PALETTE.series) {
  return (s.milestoneDefs || []).map((m) => ({
    // Eight milestones share the axis, so the chart uses short names; the
    // table view carries the full ones.
    label: SHORT_MILESTONE[m.id] || m.label,
    fullLabel: m.label,
    values: streamsOf(s).map((stream) => {
      const x = s.byStream[stream].milestones[m.id];
      return { name: stream, value: x?.medianDays ?? null, count: x?.count ?? 0, color: palette[STREAM_COLOR_SLOT[stream]] };
    }),
  }));
}

export const timelineColumns = (s) => [
  { key: 'label', label: 'Milestone' },
  ...streamsOf(s).flatMap((stream) => [
    { key: `${stream}-days`, label: `${stream} median days`, num: true },
    { key: `${stream}-count`, label: `${stream} cases`, num: true },
  ]),
];

export const timelineTableRows = (rows) =>
  rows.map((r) => ({
    key: r.fullLabel,
    label: r.fullLabel,
    ...Object.fromEntries(r.values.flatMap((v) => [[`${v.name}-days`, v.value], [`${v.name}-count`, v.count]])),
  }));

/**
 * One stream's breakdown as strip rows:
 * [{ label, end, endCount, points: [{ id, label, slot, value, count }] }]
 * where `end` is the median days to approval.
 */
export function stripRows(breakdown, relabel = (l) => l) {
  return (breakdown?.groups || []).map((g) => ({
    label: relabel(g.label),
    end: g.total.median,
    endCount: g.total.count,
    points: STRIP_MARKS.map((m) => ({
      id: m.id,
      label: m.label,
      slot: m.slot,
      value: g.milestones[m.id]?.medianDays ?? null,
      count: g.milestones[m.id]?.count ?? 0,
    })),
  }));
}

/** Both streams' strips for one variable: [{ stream, rows }], streams with no rows left out. */
export const stripPanels = (byStream, relabel) =>
  STREAMS.map((stream) => ({ stream, rows: stripRows(byStream?.[stream], relabel) })).filter((p) => p.rows.length);

const FACTOR_LABELS = {
  children: { Yes: 'Has children', No: 'No children' },
  interview: { Yes: 'Interview', No: 'No interview' },
  unaccompanied: { Yes: 'Named unaccompanied spouse', No: 'Not named unaccompanied' },
};

/** Children, interview and unaccompanied spouse as one chart per stream, each "yes" above its "no". */
export function factorPanels(byGroup) {
  return STREAMS.map((stream) => ({
    stream,
    rows: Object.entries(FACTOR_LABELS).flatMap(([key, labels]) =>
      stripRows(byGroup?.[key]?.[stream], (l) => labels[l] || l).sort((a, b) => {
        const no = (r) => /^(No |Not )/.test(r.label);
        return no(a) === no(b) ? 0 : no(a) ? 1 : -1;
      })
    ),
  })).filter((p) => p.rows.length);
}

/** Combined omitted-group counts for the factors chart note. */
export const factorOmitted = (byGroup) =>
  Object.fromEntries(
    STREAMS.map((stream) => [
      stream,
      { omittedGroups: ['children', 'interview', 'unaccompanied'].reduce((n, k) => n + (byGroup?.[k]?.[stream]?.omittedGroups || 0), 0) },
    ])
  );

/** Table columns and rows for a strip chart's table view: every panel, stream in a column. */
export const stripColumns = (groupLabel) => [
  { key: 'stream', label: 'Stream' },
  { key: 'label', label: groupLabel },
  ...STRIP_MARKS.map((m) => ({ key: m.id, label: m.label, num: true })),
  { key: 'end', label: 'Approval', num: true },
  { key: 'endCount', label: 'Approved cases', num: true },
];

export const stripTableRows = (panels) =>
  panels.flatMap(({ stream, rows }) =>
    rows.map((r) => ({
      key: `${stream}-${r.label}`,
      stream,
      label: r.label,
      end: r.end,
      endCount: r.endCount,
      ...Object.fromEntries(r.points.map((p) => [p.id, p.value])),
    }))
  );
