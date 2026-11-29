import AnalysisSections, { SectionCard } from './AnalysisSections.jsx';
import BarChart from './BarChart.jsx';
import LineChart from './LineChart.jsx';
import DonutChart from './DonutChart.jsx';
import GroupedBarChart from './GroupedBarChart.jsx';
import MilestoneStripChart from './MilestoneStripChart.jsx';
import ChartCard from './ChartCard.jsx';
import StatTile from './StatTile.jsx';
import ProcessLine from './ProcessLine.jsx';
import { fmt, SERIES } from './primitives.jsx';
import { joinNotes } from '@shared/reportData.js';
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
  timelineColumns,
  timelineTableRows,
  stripPanels,
  factorPanels,
  factorOmitted,
  stripColumns,
  stripTableRows,
  measuredLabel,
} from '@shared/spousalReport.js';

const stripLegend = [
  ...STRIP_MARKS.map((m) => ({ label: m.label, color: SERIES[m.slot] })),
  { label: 'Approval (median, approved cases)', color: 'var(--text-primary)' },
];

const days = (v) => (v === null || v === undefined ? '—' : Math.round(v));

/**
 * The Spousal Sponsorship report body — everything below the report bar.
 * Mirrors server/src/report/spousalHtml.js; a change to one needs the same
 * change to the other.
 *
 * Every timing is shown per stream: Inland and Outland are different
 * processes, and a blended figure would describe neither.
 */
export default function SpousalReport({ result, overrides, onChange }) {
  const s = result.summary;
  const total = s.totalRecordsAnalyzed;
  const timing = spOutlierNote(s);
  const g = s.byGroup || {};
  const streams = streamsOf(s);

  // AI notes sit under the chart they explain; most charts have none.
  const notesByChart = new Map((result.sections || []).filter((x) => x.chart).map((x) => [x.chart, x]));
  const insightFor = (chart) => {
    const section = notesByChart.get(chart);
    return section ? <SectionCard inline section={section} overrides={overrides} onChange={onChange} /> : null;
  };

  const pctOf = (n) => `${((n / (total || 1)) * 100).toFixed(1)}% of cases`;

  const timeline = timelineRows(s, SERIES);
  const timelineBars = timeline.map((r) => ({
    label: r.label,
    values: r.values.map((v) => ({ ...v, value: v.value === null ? null : Math.round(v.value) })),
  }));
  const streamLegend = streams.map((st) => ({ label: st, color: SERIES[STREAM_COLOR_SLOT[st]] }));

  const monthly = Object.entries(s.monthlyApplications || {}).map(([label, v]) => ({ label, value: v.Outland + v.Inland }));
  const streamShares = (s.streamShares || [])
    .filter((r) => r.count)
    .map((r) => ({ label: r.label, value: r.count, color: SERIES[STREAM_COLOR_SLOT[r.label]] }));
  const nationalities = (s.topNationalities || []).map((r) => ({ label: r.label, value: r.count }));
  const offices = shareOf(s.topOffices, s.coverage?.office || 0);

  const caseCols = [
    { key: 'case', label: 'Case' },
    { key: 'nationality', label: 'Nationality' },
    { key: 'office', label: 'Visa office' },
    { key: 'measured', label: 'Measured to' },
    { key: 'days', label: 'Days', num: true },
  ];
  const caseRow = (c) => ({
    key: c.caseId,
    case: c.caseId,
    nationality: c.nationality,
    office: c.office,
    measured: measuredLabel(c.measuredTo),
    days: c.days,
  });
  const caseBars = (arr) =>
    (arr || []).map((c) => ({
      label: c.label,
      value: c.days,
      sub: [c.office, `measured to ${measuredLabel(c.measuredTo)}`].filter(Boolean).join(' · '),
    }));

  const strips = (title, desc, panels, groupLabel, note, chart) => (
    <ChartCard
      title={title}
      desc={desc}
      columns={stripColumns(groupLabel)}
      rows={stripTableRows(panels)}
      legend={stripLegend}
      note={note}
      insight={insightFor(chart)}
    >
      {panels.length ? (
        panels.map(({ stream, rows }) => (
          <div key={stream} className="strip-panel">
            <h4 className="panel-head">{stream}</h4>
            <MilestoneStripChart data={rows} gutter={170} />
          </div>
        ))
      ) : (
        <p className="empty-note">No group has enough approved cases for this selection.</p>
      )}
    </ChartCard>
  );

  return (
    <>
      <div className="tile-row four">
        <StatTile label="Cases Submitted" value={total} foot="In the selected period" />
        <StatTile label="Approved" value={s.approvedCount} foot={`${pctOf(s.approvedCount)} · PPR or a later step`} />
        <StatTile label="Refused" value={s.refusedCount} foot={pctOf(s.refusedCount)} />
        <StatTile label="In Progress" value={s.inProgressCount} foot={pctOf(s.inProgressCount)} />
      </div>

      <h2 className="section-title">Processing Time</h2>
      {streams.map((stream) => {
        const b = s.byStream[stream];
        const t = b.daysToApproval;
        const w = b.waiting;
        return (
          <div key={stream}>
            <h3 className="stream-head">{stream}</h3>
            <div className="milestone-grid">
              <StatTile
                featured
                label="Submission → Approval"
                value={days(t.median)}
                unit={t.median === null ? '' : 'days'}
                foot={`Median of ${fmt(t.count)} approved cases${t.mean === null ? '' : ` · average ${fmt(Math.round(t.mean))} days`}`}
              />
              <StatTile
                label="Still waiting, so far"
                value={days(w.median)}
                unit={w.median === null ? '' : 'days'}
                foot={`Median of ${fmt(w.count)} unfinished cases`}
              />
              {b.steps.map((st) => (
                <StatTile
                  key={st.id}
                  label={st.label}
                  value={days(st.median)}
                  unit={st.median === null ? '' : 'days'}
                  foot={`Median · ${fmt(st.count)} cases`}
                />
              ))}
            </div>
          </div>
        );
      })}
      <p className="tile-note">
        <span className="tile-note-swatch" aria-hidden="true" />
        {finishNote(s)}
      </p>
      {streams.map((st) => waitingNote(s, st)).filter(Boolean).map((w) => (
        <p key={w} className="card-note milestone-note">
          {w}
        </p>
      ))}
      {timing ? <p className="card-note milestone-note">{timing}</p> : null}
      {insightFor(SP_CHART.milestones) ? <div className="milestone-insight">{insightFor(SP_CHART.milestones)}</div> : null}

      {streams.map((st, i) => (
        <ProcessLine
          key={st}
          summary={s}
          title={`Where ${st} applications are now`}
          data={spProcessStages(s, st)}
          note={SP_PROCESS_NOTE}
          insight={i === streams.length - 1 ? insightFor(SP_CHART.process) : null}
        />
      ))}

      <AnalysisSections sections={result.sections} overrides={overrides} onChange={onChange} qa={result.qa} />

      <h2 className="section-title">Milestones</h2>
      <ChartCard
        title="Processing timeline"
        desc="Median days from submission to reaching each milestone"
        columns={timelineColumns(s)}
        rows={timelineTableRows(timeline)}
        legend={streamLegend}
        note={joinNotes(MILESTONE_NOTE, timing)}
        insight={insightFor(SP_CHART.timeline)}
      >
        <GroupedBarChart data={timelineBars} />
      </ChartCard>
      <div className="grid" style={{ marginTop: '1.25rem' }}>
        {strips('By nationality', 'The 10 nationalities with the most approved cases, in each stream', stripPanels(g.nationality), 'Nationality', joinNotes(groupNote(g.nationality, s.minGroup), coverageFor(s, 'nationality'), timing), SP_CHART.stepsNationality)}
      </div>
      <div className="grid" style={{ marginTop: '1.25rem' }}>
        {strips('By visa office', "The principal applicant's visa office, in each stream", stripPanels(g.office), 'Visa office', joinNotes(groupNote(g.office, s.minGroup), coverageFor(s, 'office'), timing), SP_CHART.stepsOffice)}
      </div>
      <div className="grid" style={{ marginTop: '1.25rem' }}>
        {strips('Children, interview and unaccompanied spouse', 'With and without each, in each stream', factorPanels(g), 'Group', joinNotes(groupNote(factorOmitted(g), s.minGroup), coverageFor(s, 'factors'), timing), SP_CHART.stepsFactors)}
      </div>

      <h2 className="section-title">Who Is Applying</h2>
      <div className="grid two">
        <ChartCard
          title="Monthly applications"
          desc="Cases by the month the application was submitted"
          columns={[
            { key: 'label', label: 'Month' },
            { key: 'value', label: 'Cases', num: true },
          ]}
          rows={monthly.map((d) => ({ ...d, key: d.label }))}
          insight={insightFor(SP_CHART.monthlyApplications)}
        >
          <LineChart data={monthly} height={220} />
        </ChartCard>

        <ChartCard
          title="Inland and Outland"
          desc="Cases by stream"
          columns={[
            { key: 'label', label: 'Stream' },
            { key: 'value', label: 'Cases', num: true },
          ]}
          rows={streamShares.map((d) => ({ ...d, key: d.label }))}
          legend={streamShares.map((d) => ({ label: `${d.label} — ${fmt(d.value)}`, color: d.color }))}
          insight={insightFor(SP_CHART.streams)}
        >
          <DonutChart data={streamShares} size={210} centerLabel="cases" />
        </ChartCard>
      </div>

      <div className="grid two">
        <ChartCard
          title="Top 10 nationalities"
          desc="Principal applicant nationality"
          columns={[
            { key: 'label', label: 'Nationality' },
            { key: 'value', label: 'Cases', num: true },
          ]}
          rows={nationalities.map((d) => ({ ...d, key: d.label }))}
          note={coverageFor(s, 'nationality')}
          insight={insightFor(SP_CHART.nationalities)}
        >
          <BarChart data={nationalities} gutter={170} />
        </ChartCard>

        <ChartCard
          title="Top visa offices"
          desc="Share of the cases that name a visa office"
          columns={[
            { key: 'label', label: 'Visa office' },
            { key: 'count', label: 'Cases', num: true },
            { key: 'value', label: '%', num: true },
          ]}
          rows={offices.map((d) => ({ ...d, key: d.label }))}
          note={coverageFor(s, 'office')}
          insight={insightFor(SP_CHART.offices)}
        >
          <BarChart data={offices.map((d) => ({ ...d, sub: `${fmt(d.count)} cases` }))} gutter={170} valueSuffix="%" />
        </ChartCard>
      </div>

      <h2 className="section-title">Individual Cases</h2>
      {[
        ['slowest', '5 slowest', 'Longest submission to approval', s.slowestCases, SP_CHART.slowest],
        ['quickest', '5 quickest', 'Shortest submission to approval', s.quickestCases, SP_CHART.quickest],
      ].map(([key, title, desc, byStream, chart]) => (
        <div className="grid two" key={key}>
          {streams.map((st, i) => (
            <ChartCard
              key={st}
              title={`${title} ${st} cases`}
              desc={desc}
              columns={caseCols}
              rows={(byStream?.[st] || []).map(caseRow)}
              note={timing}
              insight={i === 0 ? insightFor(chart) : null}
            >
              <BarChart data={caseBars(byStream?.[st])} gutter={220} valueSuffix="d" />
            </ChartCard>
          ))}
        </div>
      ))}
    </>
  );
}
