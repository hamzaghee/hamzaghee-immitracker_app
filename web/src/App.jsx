import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchDatasets,
  fetchReportOptions,
  fetchSession,
  startReport,
  fetchReportStatus,
  fetchReportResult,
  downloadReport,
  AuthRequiredError,
} from './api.js';
import PasswordGate from './components/PasswordGate.jsx';
import ReportConfig from './components/ReportConfig.jsx';
import ProgressView from './components/ProgressView.jsx';
import AnalysisSections, { SectionCard } from './components/AnalysisSections.jsx';
import BarChart from './components/BarChart.jsx';
import LineChart from './components/LineChart.jsx';
import DonutChart from './components/DonutChart.jsx';
import GroupedBarChart from './components/GroupedBarChart.jsx';
import ChartCard from './components/ChartCard.jsx';
import StatTile from './components/StatTile.jsx';
import ProcessLine from './components/ProcessLine.jsx';
import CitizenshipReport from './components/CitizenshipReport.jsx';
import SpousalReport from './components/SpousalReport.jsx';
import { streamColor, fmt } from './components/primitives.jsx';
import logo from '@shared/brand/immitracker-logo.svg';
import {
  shareRows,
  meanRows,
  crsRows,
  crsNotes,
  coverageNote,
  outlierNote,
  joinNotes,
  CHART,
  DRAW_CATEGORY_LEAD,
  END_TO_END_NOTE,
} from '@shared/reportData.js';

const POLL_MS = 1500;

const toSorted = (obj) =>
  Object.entries(obj || {})
    .sort((a, b) => b[1] - a[1])
    .map(([label, value]) => ({ label, value }));

/**
 * Same, but swapping ISO country codes for their names.
 *
 * The summary keeps code-keyed maps (the pinned-output comparison depends on
 * that) and ships a `countryNames` lookup alongside for display.
 */
const toSortedNamed = (obj, names) =>
  Object.entries(obj || {})
    .sort((a, b) => b[1] - a[1])
    .map(([code, value]) => ({ label: names?.[code] || code, value }));

export default function App() {
  // phase: 'config' | 'progress' | 'report'
  const [phase, setPhase] = useState('config');
  const [options, setOptions] = useState(null);
  const [datasets, setDatasets] = useState([]);
  const [dataset, setDataset] = useState('');
  const [job, setJob] = useState(null);
  const [result, setResult] = useState(null);
  const [overrides, setOverrides] = useState({ hidden: [], text: {} });
  const [error, setError] = useState(null);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [busy, setBusy] = useState(false);
  // The configuration last submitted, so the progress page can name the report type.
  const [submitted, setSubmitted] = useState(null);
  const [downloading, setDownloading] = useState(null);
  const pollRef = useRef(null);

  const refreshDatasets = useCallback(async () => {
    const { datasets: list, defaultId } = await fetchDatasets();
    setDatasets(list);
    setDataset((cur) => (cur && list.some((d) => d.id === cur) ? cur : defaultId || list[0]?.id || ''));
  }, []);

  /** Loads everything the app needs once past the gate. */
  const bootstrap = useCallback(async () => {
    try {
      const session = await fetchSession();
      if (!session.authenticated) {
        setNeedsAuth(true);
        return;
      }
      setNeedsAuth(false);
      await Promise.all([fetchReportOptions().then(setOptions), refreshDatasets()]);
    } catch (e) {
      if (e instanceof AuthRequiredError) setNeedsAuth(true);
      else setError(e.message);
    }
  }, [refreshDatasets]);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  // Poll the job while it runs, then pull the result.
  useEffect(() => {
    if (phase !== 'progress' || !job?.id) return undefined;
    let cancelled = false;

    const tick = async () => {
      try {
        const status = await fetchReportStatus(job.id);
        if (cancelled) return;
        setJob(status);
        if (status.status === 'complete') {
          const res = await fetchReportResult(job.id);
          if (cancelled) return;
          setResult(res);
          setOverrides({ hidden: [], text: {} });
          setPhase('report');
        } else if (status.status !== 'failed') {
          pollRef.current = setTimeout(tick, POLL_MS);
        }
      } catch (e) {
        if (!cancelled) setError(e.message);
      }
    };
    tick();

    return () => {
      cancelled = true;
      clearTimeout(pollRef.current);
    };
  }, [phase, job?.id]);

  async function submitConfig(config) {
    setBusy(true);
    setError(null);
    try {
      const started = await startReport(config);
      setSubmitted(config);
      setJob(started);
      setPhase('progress');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  function backToConfig() {
    clearTimeout(pollRef.current);
    setJob(null);
    setResult(null);
    setError(null);
    setPhase('config');
  }

  async function download(format) {
    setDownloading(format);
    setError(null);
    try {
      await downloadReport(job.id, format, overrides);
    } catch (e) {
      setError(`Download failed: ${e.message}`);
    } finally {
      setDownloading(null);
    }
  }

  const s = result?.summary;
  const meta = result?.meta;
  const config = result?.config;
  const programLabel =
    config?.programLabel || options?.reportTypes?.find((t) => t.value === submitted?.reportType)?.label;

  const streams = useMemo(
    () => toSorted(s?.streamDistribution).map((d) => ({ ...d, color: streamColor(d.label) })),
    [s]
  );
  const streamAvg = useMemo(
    () => toSorted(s?.streamVsSubmissionToPPR).map((d) => ({ ...d, color: streamColor(d.label) })),
    [s]
  );
  const countries = useMemo(
    () => toSortedNamed(s?.topCountriesOfResidence, s?.countryNames),
    [s]
  );
  const nationalities = useMemo(
    () => toSortedNamed(s?.topNationalities, s?.countryNames),
    [s]
  );
  const comparison = useMemo(
    () =>
      (s?.streamComparison || []).map((c) => ({
        label: c.label,
        highlighted: config?.stream === c.key,
        values: [
          { name: 'Longest case', value: c.longest },
          { name: 'Shortest case', value: c.shortest },
        ],
      })),
    [s, config]
  );

  const pageTitle = phase === 'config' || !programLabel ? 'Processing Insights' : `${programLabel} Processing Insights`;

  // The browser tab follows the report on screen, so a Citizenship report is
  // not labelled Express Entry.
  useEffect(() => {
    document.title = `${pageTitle} — Immitracker`;
  }, [pageTitle]);

  const header = (
    <header className="masthead">
      <div className="brand">
        <img className="brand-mark" src={logo} alt="Immitracker" />
        <h1>{pageTitle}</h1>
      </div>
    </header>
  );

  if (needsAuth) {
    return <PasswordGate onAuthenticated={bootstrap} />;
  }

  if (error && phase === 'config' && !options) {
    return (
      <div className="app">
        {header}
        <div className="state-msg error">
          <p>
            <strong>Could not reach the API.</strong>
          </p>
          <p>{error}</p>
          <p className="hint">
            Start it with <code>npm start</code> in the <code>server</code> folder.
          </p>
        </div>
      </div>
    );
  }

  if (phase === 'config') {
    return (
      <div className="app">
        {header}
        <ReportConfig
          options={options}
          datasets={datasets}
          dataset={dataset}
          onSelectDataset={setDataset}
          onDatasetsChanged={refreshDatasets}
          onSubmit={submitConfig}
          busy={busy}
          error={error}
          readOnly={options?.uploadsEnabled === false}
        />
      </div>
    );
  }

  if (phase === 'progress') {
    return (
      <div className="app">
        {header}
        <ProgressView status={job} config={config} onCancel={backToConfig} />
      </div>
    );
  }

  /* ---------------- report ---------------- */

  const reportBar = (
    <>
      <div className="report-bar">
        <button className="link-btn" onClick={backToConfig}>
          ← New report
        </button>
        <div className="report-downloads">
          <button className="secondary" disabled={downloading} onClick={() => download('html')}>
            {downloading === 'html' ? 'Preparing…' : 'Download as HTML'}
          </button>
          <button className="primary" disabled={downloading} onClick={() => download('pdf')}>
            {downloading === 'pdf' ? 'Rendering…' : 'Download as PDF'}
          </button>
        </div>
      </div>

      {error ? <p className="dataset-msg error">{error}</p> : null}
      {result.notice ? <p className="note-banner">{result.notice}</p> : null}
    </>
  );

  // Spousal has its own summary shape and layout.
  if (config?.reportType === 'spousal-sponsorship') {
    return (
      <div className="app">
        {header}
        {reportBar}
        <SpousalReport result={result} overrides={overrides} onChange={setOverrides} />
      </div>
    );
  }

  // Citizenship has its own summary shape and layout.
  if (config?.reportType === 'citizenship') {
    return (
      <div className="app">
        {header}
        {reportBar}
        <CitizenshipReport result={result} overrides={overrides} onChange={setOverrides} />
      </div>
    );
  }

  const caseRow = (c) => ({
    key: c.slug || c.caseId,
    case: c.slug || c.caseId,
    nationality: c.nationality,
    stream: c.stream,
    days: c.days,
  });
  const caseCols = [
    { key: 'case', label: 'Case' },
    { key: 'nationality', label: 'Nationality' },
    { key: 'stream', label: 'Stream' },
    { key: 'days', label: 'Days', num: true },
  ];
  const caseBars = (arr) =>
    arr.map((c) => ({ label: c.label, value: c.days, sub: `${c.caseId} · ${c.stream}` }));

  const milestones = [
    ['Submission → AOR', s.daysSubmissionToAor],
    ['AOR → Medicals passed', s.daysAorToMeds],
    ['AOR → Biometrics letter', s.daysAorToBil],
    ['AOR → PPR', s.daysAorToPPR],
    ['Biometrics → PPR', s.daysBilToPPR],
    ['Medicals → PPR', s.daysMedsToPPR],
  ];

  const pctOf = (n) => `${((n / (s.totalRecordsAnalyzed || 1)) * 100).toFixed(1)}% of cases`;

  // AI notes sit under the chart they explain; most charts have none.
  const notesByChart = new Map((result.sections || []).filter((x) => x.chart).map((x) => [x.chart, x]));
  const insightFor = (chart) => {
    const section = notesByChart.get(chart);
    return section ? (
      <SectionCard inline section={section} overrides={overrides} onChange={setOverrides} />
    ) : null;
  };
  const excluded = (chart) => outlierNote(s, chart);

  const drawShare = shareRows(s.drawCategoryCounts, s.drawCategorySpecified);
  const drawNote = coverageNote(DRAW_CATEGORY_LEAD, s.drawCategorySpecified, s.totalRecordsAnalyzed);
  const drawTimes = meanRows(s.processingByDrawCategory);
  const drawTimesSpecified = drawTimes.reduce((n, d) => n + d.count, 0);
  const drawTimesNote = coverageNote(
    DRAW_CATEGORY_LEAD,
    drawTimesSpecified,
    s.daysSubmissionToPPR.count,
    'completed cases'
  );
  const nationalityTimes = meanRows(s.processingByNationality, s.countryNames);
  const crs = s.crsDistribution || {};
  const crsGeneral = crsRows(crs.general?.bands);
  const crsPnp = crsRows(crs.pnp?.bands);
  const crsNote = crsNotes(crs);
  const crsCols = [
    { key: 'label', label: 'CRS band' },
    { key: 'value', label: 'Cases', num: true },
  ];
  // A stream filter can leave one side empty (e.g. a PNP-only report).
  const crsCards = [
    crsGeneral.length && {
      key: 'general',
      title: 'CRS score distribution — FSW & CEC',
      desc: `Cases per 25-point band · median ${fmt(crs.general.median)}`,
      rows: crsGeneral,
      note: crsNote.general,
    },
    crsPnp.length && {
      key: 'pnp',
      title: 'CRS score distribution — PNP',
      desc: `Cases per 50-point band · median ${fmt(crs.pnp.median)}`,
      rows: crsPnp,
      note: crsNote.pnp,
    },
  ].filter(Boolean);

  const shareCols = (label) => [
    { key: 'label', label },
    { key: 'count', label: 'Cases', num: true },
    { key: 'value', label: '%', num: true },
  ];
  const meanCols = (label) => [
    { key: 'label', label },
    { key: 'value', label: 'Avg days', num: true },
    { key: 'count', label: 'Cases', num: true },
  ];
  const withSub = (rows, sub) => rows.map((d) => ({ ...d, sub: sub(d) }));

  const monthlySubs = Object.entries(s.monthlySubmissions).map(([label, value]) => ({ label, value }));
  const monthlyTimes = Object.entries(s.monthlyProcessingTimes).map(([label, v]) => ({
    label,
    value: v.meanDays,
  }));

  return (
    <div className="app">
      {header}
      {reportBar}

      <div className="tile-row">
        <StatTile label="Cases Submitted" value={s.totalRecordsAnalyzed} foot="In the selected period" />
        <StatTile
          label="Approved"
          value={s.approvedCount}
          foot="Cases that have reached PPR status"
        />
        <StatTile label="In Progress" value={s.inProgressCount} foot={pctOf(s.inProgressCount)} />
        <StatTile label="Refused" value={s.refusalCount} foot={pctOf(s.refusalCount)} />
      </div>

      <h2 className="section-title">Processing Milestones</h2>
      <div className="milestone-grid">
        <StatTile
          featured
          label="Submission → PPR"
          value={s.daysSubmissionToPPR.mean}
          unit="days"
          foot={`Average of all completed cases · ${fmt(s.daysSubmissionToPPR.count)} cases`}
        />
        {milestones.map(([label, st]) => (
          <StatTile
            key={label}
            label={label}
            value={st.mean}
            unit="days"
            foot={`Total cases: ${fmt(st.count)}`}
          />
        ))}
      </div>
      <p className="tile-note">
        <span className="tile-note-swatch" aria-hidden="true" />
        {END_TO_END_NOTE}
      </p>
      {excluded(CHART.milestones) ? <p className="card-note milestone-note">{excluded(CHART.milestones)}</p> : null}
      {insightFor(CHART.milestones) ? <div className="milestone-insight">{insightFor(CHART.milestones)}</div> : null}

      <ProcessLine summary={s} insight={insightFor(CHART.process)} />

      <AnalysisSections
        sections={result.sections}
        overrides={overrides}
        onChange={setOverrides}
        qa={result.qa}
      />

      <h2 className="section-title">Charts</h2>

      <div className="grid two">
        <ChartCard
          title="Stream breakdown"
          desc="Share of cases by program category"
          columns={[
            { key: 'label', label: 'Stream' },
            { key: 'value', label: 'Cases', num: true },
          ]}
          rows={streams.map((d) => ({ ...d, key: d.label }))}
          legend={streams.map((d) => ({ label: `${d.label} — ${fmt(d.value)}`, color: d.color }))}
          insight={insightFor(CHART.streams)}
        >
          <DonutChart data={streams} size={210} centerLabel="cases" />
        </ChartCard>

        <ChartCard
          title="Application status"
          desc="Where cases currently sit in the pipeline"
          columns={[
            { key: 'label', label: 'Status' },
            { key: 'value', label: 'Cases', num: true },
          ]}
          rows={toSorted(s.statusBreakdown).map((d) => ({ ...d, key: d.label }))}
          insight={insightFor(CHART.status)}
        >
          <BarChart data={toSorted(s.statusBreakdown)} gutter={135} />
        </ChartCard>
      </div>

      <div className="grid two">
        <ChartCard
          title="Top 10 countries of residence"
          desc="Where applicants were living when they applied"
          columns={[
            { key: 'label', label: 'Country' },
            { key: 'value', label: 'Cases', num: true },
          ]}
          rows={countries.map((d) => ({ ...d, key: d.label }))}
          insight={insightFor(CHART.countries)}
        >
          <BarChart data={countries} gutter={170} />
        </ChartCard>

        <ChartCard
          title="Top 10 nationalities"
          desc="Applicant nationality"
          columns={[
            { key: 'label', label: 'Nationality' },
            { key: 'value', label: 'Cases', num: true },
          ]}
          rows={nationalities.map((d) => ({ ...d, key: d.label }))}
          insight={insightFor(CHART.nationalities)}
        >
          <BarChart data={nationalities} gutter={170} />
        </ChartCard>
      </div>

      <ChartCard
        title="Average Submission → PPR by stream"
        desc="Mean elapsed days, coloured by stream"
        columns={[
          { key: 'label', label: 'Stream' },
          { key: 'value', label: 'Avg days', num: true },
        ]}
        rows={streamAvg.map((d) => ({ ...d, key: d.label }))}
        note={excluded(CHART.streamTimes)}
        insight={insightFor(CHART.streamTimes)}
      >
        <BarChart data={streamAvg} gutter={130} valueSuffix="d" />
      </ChartCard>

      <div className="grid" style={{ marginTop: '1.25rem' }}>
        <ChartCard
          title="Cases by draw category"
          desc="Percentage of cases in each Express Entry draw category"
          note={drawNote}
          columns={shareCols('Draw category')}
          rows={drawShare.map((d) => ({ ...d, key: d.label }))}
          insight={insightFor(CHART.drawShare)}
        >
          <BarChart
            data={withSub(drawShare, (d) => `${fmt(d.count)} cases`)}
            gutter={190}
            valueSuffix="%"
          />
        </ChartCard>
      </div>

      <div className="grid two">
        <ChartCard
          title="Average processing time by draw category"
          desc="Mean Submission → PPR of completed cases, busiest category first"
          note={joinNotes(drawTimesNote, excluded(CHART.drawTimes))}
          columns={meanCols('Draw category')}
          rows={drawTimes.map((d) => ({ ...d, key: d.label }))}
          insight={insightFor(CHART.drawTimes)}
        >
          <BarChart
            data={withSub(drawTimes, (d) => `${fmt(d.count)} completed cases`)}
            gutter={190}
            valueSuffix="d"
          />
        </ChartCard>

        <ChartCard
          title="Average processing time by nationality"
          desc="Mean Submission → PPR for the 10 nationalities with the most completed cases"
          columns={meanCols('Nationality')}
          rows={nationalityTimes.map((d) => ({ ...d, key: d.label }))}
          note={excluded(CHART.nationalityTimes)}
          insight={insightFor(CHART.nationalityTimes)}
        >
          <BarChart
            data={withSub(nationalityTimes, (d) => `${fmt(d.count)} completed cases`)}
            gutter={170}
            valueSuffix="d"
          />
        </ChartCard>
      </div>

      {crsCards.length ? (
        <div className={crsCards.length > 1 ? 'grid two' : 'grid'} style={{ marginTop: '1.25rem' }}>
          {crsCards.map((c) => (
            <ChartCard
              key={c.key}
              title={c.title}
              desc={c.desc}
              note={c.note}
              insight={insightFor(c.key === 'pnp' ? CHART.crsPnp : CHART.crsGeneral)}
              columns={crsCols}
              rows={c.rows.map((d) => ({ ...d, key: d.label }))}
            >
              <BarChart data={c.rows} orientation="vertical" height={200} />
            </ChartCard>
          ))}
        </div>
      ) : null}

      <div className="grid two" style={{ marginTop: '1.25rem' }}>
        <ChartCard
          title="Monthly submissions"
          desc="Cases by month of submission"
          columns={[
            { key: 'label', label: 'Month' },
            { key: 'value', label: 'Cases', num: true },
          ]}
          rows={monthlySubs.map((d) => ({ ...d, key: d.label }))}
          insight={insightFor(CHART.monthlySubmissions)}
        >
          <LineChart data={monthlySubs} height={220} />
        </ChartCard>

        <ChartCard
          title="Monthly processing times"
          desc="Average Submission → PPR by month of submission"
          columns={[
            { key: 'label', label: 'Month' },
            { key: 'value', label: 'Avg days', num: true },
          ]}
          rows={monthlyTimes.map((d) => ({ ...d, key: d.label }))}
          note={excluded(CHART.monthlyTimes)}
          insight={insightFor(CHART.monthlyTimes)}
        >
          <LineChart data={monthlyTimes} height={220} valueSuffix="d" />
        </ChartCard>
      </div>

      <ChartCard
        title="Comparison of min & max processing times"
        desc="Longest and shortest Submission → PPR per program, within the selected period"
        columns={[
          { key: 'label', label: 'Program' },
          { key: 'shortest', label: 'Shortest', num: true },
          { key: 'longest', label: 'Longest', num: true },
          { key: 'count', label: 'Cases', num: true },
        ]}
        rows={(s.streamComparison || []).map((c) => ({ ...c, key: c.key })) }
        legend={[
          { label: 'Longest case', color: 'var(--series-2)' },
          { label: 'Shortest case', color: 'var(--series-1)' },
        ]}
        note={excluded(CHART.comparison)}
        insight={insightFor(CHART.comparison)}
      >
        <GroupedBarChart data={comparison} anySelected={config?.stream !== 'all'} />
      </ChartCard>

      <div className="grid two" style={{ marginTop: '1.25rem' }}>
        <ChartCard
          title="5 slowest cases"
          desc="Longest Submission → PPR durations"
          columns={caseCols}
          rows={s.slowestCases.map(caseRow)}
          note={excluded(CHART.slowest)}
          insight={insightFor(CHART.slowest)}
        >
          <BarChart data={caseBars(s.slowestCases)} gutter={190} valueSuffix="d" />
        </ChartCard>

        <ChartCard
          title="5 quickest cases"
          desc="Shortest Submission → PPR durations"
          columns={caseCols}
          rows={s.quickestCases.map(caseRow)}
          note={excluded(CHART.quickest)}
          insight={insightFor(CHART.quickest)}
        >
          <BarChart data={caseBars(s.quickestCases)} gutter={190} valueSuffix="d" />
        </ChartCard>
      </div>

    </div>
  );
}
