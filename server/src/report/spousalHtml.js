/**
 * Standalone HTML report for Spousal Sponsorship — the counterpart of
 * citizenshipHtml.js, built from the same building blocks, styles and chart
 * builders so the report types look like one product.
 *
 * Same contract as html.js: one self-contained document, no external
 * requests, and exactly what Puppeteer renders to PDF. Its layout mirrors
 * web/src/components/SpousalReport.jsx; a change to one needs the same
 * change to the other.
 */

import { esc, fmt, PALETTE } from '../../../shared/chartGeometry.js';
import {
  SP_CHART,
  STRIP_MARKS,
  STREAM_COLOR_SLOT,
  streamsOf,
  finishNote,
  waitingNote,
  spOutlierNote,
  MILESTONE_NOTE,
  groupNote,
  coverageFor,
  spProcessStages,
  SP_PROCESS_NOTE,
  shareOf,
  timelineRows,
  stripPanels,
  factorPanels,
  factorOmitted,
} from '../../../shared/spousalReport.js';
import { joinNotes } from '../../../shared/reportData.js';
import { cspMeta, tooltipScript } from './interactive.js';
import { hBar, lineChart, donut, groupedBar, milestoneStrip } from './charts.js';
import {
  tile,
  card,
  insightLookup,
  legendOf,
  headerSection,
  analysisSection,
  processSection,
  styles,
} from './html.js';

const days = (v) => (v === null || v === undefined ? '—' : Math.round(v));

/** The headline tiles. Approved, refused and in progress add up to the total. */
function tilesSection(s) {
  const pctOf = (n) => `${(s.totalRecordsAnalyzed ? (n / s.totalRecordsAnalyzed) * 100 : 0).toFixed(1)}% of cases`;
  return `<div class="tiles four">
    ${tile({ label: 'Cases Submitted', value: s.totalRecordsAnalyzed, foot: 'In the selected period' })}
    ${tile({ label: 'Approved', value: s.approvedCount, foot: `${pctOf(s.approvedCount)} · PPR or a later step` })}
    ${tile({ label: 'Refused', value: s.refusedCount, foot: pctOf(s.refusedCount) })}
    ${tile({ label: 'In Progress', value: s.inProgressCount, foot: pctOf(s.inProgressCount) })}
  </div>`;
}

/** One stream's processing-time tiles: approval, still waiting, and the single steps. */
function streamTiles(s, stream) {
  const b = s.byStream[stream];
  const t = b.daysToApproval;
  const w = b.waiting;
  return `<h3 class="stream-head">${esc(stream)}</h3>
  <div class="milestones">
    ${tile({
      featured: true,
      label: 'Submission → Approval',
      value: days(t.median),
      unit: t.median === null ? '' : 'days',
      foot: `Median of ${fmt(t.count)} approved cases${t.mean === null ? '' : ` · average ${fmt(Math.round(t.mean))} days`}`,
    })}
    ${tile({
      label: 'Still waiting, so far',
      value: days(w.median),
      unit: w.median === null ? '' : 'days',
      foot: `Median of ${fmt(w.count)} unfinished cases`,
    })}
    ${b.steps
      .map((st) => tile({ label: st.label, value: days(st.median), unit: st.median === null ? '' : 'days', foot: `Median · ${fmt(st.count)} cases` }))
      .join('')}
  </div>`;
}

function milestonesSection(s, insightFor) {
  const streams = streamsOf(s);
  const waiting = streams.map((st) => waitingNote(s, st)).filter(Boolean);
  return `<h2>Processing Time</h2>
  ${streams.map((st) => streamTiles(s, st)).join('')}
  <p class="tile-note"><span class="tile-note-swatch"></span>${esc(finishNote(s))}</p>
  ${waiting.map((w) => `<p class="card-note milestone-note">${esc(w)}</p>`).join('')}
  ${spOutlierNote(s) ? `<p class="card-note milestone-note">${esc(spOutlierNote(s))}</p>` : ''}
  ${insightFor(SP_CHART.milestones) ? `<div class="milestone-insight">${insightFor(SP_CHART.milestones)}</div>` : ''}
  ${streams
    .map((st, i) =>
      processSection(s, i === streams.length - 1 ? insightFor : () => '', {
        data: spProcessStages(s, st),
        note: SP_PROCESS_NOTE,
        chart: SP_CHART.process,
        title: `Where ${st} applications are now`,
      })
    )
    .join('')}`;
}

/** A strip-chart card: one panel per stream, with the figures printed underneath. */
function stripCard(title, desc, panels, note, insight, P) {
  const legend = legendOf([
    ...STRIP_MARKS.map((m) => ({ label: m.label, color: P.series[m.slot] })),
    { label: 'Approval (median, approved cases)', color: P.textPrimary },
  ]);
  if (!panels.length) return card(title, desc, '<p class="empty">No group has enough approved cases for this selection.</p>', '', note, insight);
  const body = panels
    .map(({ stream, rows }) => {
      const table = `<table class="data"><thead><tr><th>${esc(stream)}</th>${STRIP_MARKS.map((m) => `<th class="num">${esc(m.label)}</th>`).join('')}<th class="num">Approval</th><th class="num">Cases</th></tr></thead><tbody>${rows
        .map(
          (r) =>
            `<tr><td>${esc(r.label)}</td>${r.points.map((x) => `<td class="num">${x.value === null ? '—' : fmt(Math.round(x.value))}</td>`).join('')}<td class="num">${fmt(Math.round(r.end))}</td><td class="num">${fmt(r.endCount)}</td></tr>`
        )
        .join('')}</tbody></table>`;
      return `<h4 class="panel-head">${esc(stream)}</h4>${milestoneStrip(rows, { palette: P })}${table}`;
    })
    .join('');
  return card(title, desc, body + legend, '', note, insight);
}

function chartsSection(s, P, insightFor) {
  const opts = { palette: P };
  const total = s.totalRecordsAnalyzed;
  const timing = spOutlierNote(s);
  const g = s.byGroup || {};
  const streams = streamsOf(s);

  const timeline = timelineRows(s, P.series);
  const timelineTable = `<table class="data"><thead><tr><th>Milestone</th>${streams
    .map((st) => `<th class="num">${esc(st)} median days</th><th class="num">${esc(st)} cases</th>`)
    .join('')}</tr></thead><tbody>${timeline
    .map(
      (r) =>
        `<tr><td>${esc(r.fullLabel)}</td>${r.values.map((v) => `<td class="num">${v.value === null ? '—' : fmt(Math.round(v.value))}</td><td class="num">${fmt(v.count)}</td>`).join('')}</tr>`
    )
    .join('')}</tbody></table>`;
  const streamLegend = legendOf(streams.map((st) => ({ label: st, color: P.series[STREAM_COLOR_SLOT[st]] })));

  const monthly = Object.entries(s.monthlyApplications || {}).map(([label, v]) => ({ label, value: v.Outland + v.Inland }));
  const streamShares = (s.streamShares || []).filter((r) => r.count).map((r) => ({ label: r.label, value: r.count, color: P.series[STREAM_COLOR_SLOT[r.label]] }));
  const nationalities = (s.topNationalities || []).map((r) => ({ label: r.label, value: r.count }));
  const offices = shareOf(s.topOffices, s.coverage?.office || 0);
  const caseBars = (arr) => (arr || []).map((c) => ({ label: c.label, value: c.days }));

  return `
  <h2>Milestones</h2>
  ${card('Processing timeline', 'Median days from submission to reaching each milestone', groupedBar(timeline.map((r) => ({ label: r.label, fullLabel: r.fullLabel, values: r.values.map((v) => ({ ...v, value: v.value === null ? null : Math.round(v.value) })) })), opts) + timelineTable, streamLegend, joinNotes(MILESTONE_NOTE, timing), insightFor(SP_CHART.timeline))}
  ${stripCard('By nationality', 'The 10 nationalities with the most approved cases, in each stream', stripPanels(g.nationality), joinNotes(groupNote(g.nationality, s.minGroup), coverageFor(s, 'nationality'), timing), insightFor(SP_CHART.stepsNationality), P)}
  ${stripCard('By visa office', "The principal applicant's visa office, in each stream", stripPanels(g.office), joinNotes(groupNote(g.office, s.minGroup), coverageFor(s, 'office'), timing), insightFor(SP_CHART.stepsOffice), P)}
  ${stripCard('Children, interview and unaccompanied spouse', 'With and without each, in each stream', factorPanels(g), joinNotes(groupNote(factorOmitted(g), s.minGroup), coverageFor(s, 'factors'), timing), insightFor(SP_CHART.stepsFactors), P)}

  <h2>Who Is Applying</h2>
  ${card('Monthly applications', 'Cases by the month the application was submitted', lineChart(monthly, { ...opts, gradientId: 'g-apps' }), '', '', insightFor(SP_CHART.monthlyApplications))}
  ${card('Inland and Outland', 'Cases by stream', donut(streamShares, opts), legendOf(streamShares.map((d) => ({ label: `${d.label} — ${fmt(d.value)}`, color: d.color }))), '', insightFor(SP_CHART.streams))}
  ${card('Top 10 nationalities', 'Principal applicant nationality', hBar(nationalities, { ...opts, gutter: 170 }), '', coverageFor(s, 'nationality'), insightFor(SP_CHART.nationalities))}
  ${card('Top visa offices', 'Share of the cases that name a visa office', hBar(offices, { ...opts, gutter: 170, suffix: '%' }), '', coverageFor(s, 'office'), insightFor(SP_CHART.offices))}

  <h2>Individual Cases</h2>
  ${streams
    .map((st) => card(`5 slowest ${st} cases`, 'Longest submission to approval', hBar(caseBars(s.slowestCases?.[st]), { ...opts, gutter: 230, suffix: 'd' }), '', timing, st === streams[0] ? insightFor(SP_CHART.slowest) : ''))
    .join('')}
  ${streams
    .map((st) => card(`5 quickest ${st} cases`, 'Shortest submission to approval', hBar(caseBars(s.quickestCases?.[st]), { ...opts, gutter: 230, suffix: 'd' }), '', timing, st === streams[0] ? insightFor(SP_CHART.quickest) : ''))
    .join('')}`;
}

/** Styles only this report needs. */
const extraStyles = (P) => `
  table.data{width:100%;border-collapse:collapse;margin-top:16px;font-size:12px;line-height:18px}
  table.data th{font-weight:800;color:${P.textSecondary};text-align:left;border-bottom:1px solid ${P.border};padding:4px 8px}
  table.data td{color:${P.textSecondary};border-bottom:1px solid ${P.page};padding:4px 8px}
  table.data .num{text-align:right;font-variant-numeric:tabular-nums}
  .tiles.four{grid-template-columns:repeat(4,minmax(0,1fr))}
  h3.stream-head{margin:20px 0 10px;font-size:15px;color:${P.textPrimary}}
  h4.panel-head{margin:16px 0 4px;font-size:13px;color:${P.textSecondary}}`;

/**
 * @param {object} args
 * @param {object} args.summary   analyzeSpousal() output
 * @param {object[]} args.sections analysis sections, already filtered/overridden
 * @param {object} args.config    the report configuration
 * @param {string} [args.notice]  optional banner, e.g. AI analysis skipped
 * @returns {string} a complete HTML document
 */
export function renderSpousalHtml({ summary, sections = [], config = {}, notice = '' }) {
  const P = PALETTE;
  const insightFor = insightLookup(sections);
  const filters = [config.spousalStreamLabel, config.officeLabel, config.periodLabel].filter(Boolean).join(' · ');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
${cspMeta}
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>Spousal Sponsorship Processing Insights</title>
<style>${styles(P)}${extraStyles(P)}</style>
</head>
<body>
<div class="wrap">
${headerSection({ ...config, programLabel: 'Spousal Sponsorship' })}
${filters ? `<p class="desc">${esc(filters)}</p>` : ''}
${notice ? `<p class="note">${esc(notice)}</p>` : ''}
${tilesSection(summary)}
${milestonesSection(summary, insightFor)}
${analysisSection(sections)}
${chartsSection(summary, P, insightFor)}
</div>
${tooltipScript}
</body>
</html>`;
}

