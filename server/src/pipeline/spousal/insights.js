/**
 * The Spousal Sponsorship report's text: the computed analyses, and what the
 * AI writer needs to know about this report type.
 *
 * The generation itself — writing, the code check, the reviewer — is shared
 * with the other reports (../insights.js). What differs is handed to it as a
 * `writer`: the prompt, the headline fact sheet, the chart descriptions and
 * the glossary.
 *
 * Every timing is given per stream. Inland and Outland are different
 * processes, so the model never sees a blended figure it could quote.
 */

import { daysToMonths, DAYS_PER_MONTH } from '../analyze.js';
import { periodLabel } from '../insights.js';
import { SP_CHART, streamsOf, asOfLabel } from '../../../../shared/spousalReport.js';

const PERSONA =
  'You are a Canadian immigration expert analyst. You provide impartial, ' +
  'objective insight drawn solely from the data provided in this report. ' +
  'Never invent, extrapolate or infer figures that are not given to you.';

const months = (days) => {
  const m = daysToMonths(days);
  return m === null ? 'n/a' : `${m.toFixed(1)} months`;
};
const n = (x) => Number(x || 0).toLocaleString('en-CA');
const round1 = (x) => Math.round(x * 10) / 10;

/**
 * Analyses computed from the summary. Never fail, never hallucinate.
 *
 * @param {object} s analyzeSpousal() output
 * @param {{ from?: string, to?: string }} config
 */
export function spousalComputedSections(s, config = {}) {
  const out = [];
  const streams = streamsOf(s);
  const excluded = s.outliers?.count || 0;

  const timed = streams.filter((st) => s.byStream[st].daysToApproval.count);
  if (timed.length) {
    const lines = timed.map((st) => {
      const t = s.byStream[st].daysToApproval;
      return `${n(Math.round(t.median))} days (${months(t.median)}) for ${st}, across ${n(t.count)} approved cases`;
    });
    out.push({
      id: 'analysis-1',
      title: 'Application to approval',
      source: 'computed',
      body:
        `Over ${periodLabel(config)}, the median time from submission to approval (PPR or Portal 2) was ` +
        `${lines.join(', and ')}. ` +
        'Inland and Outland are separate processes, so they are always measured separately.' +
        (excluded
          ? ` ${excluded === 1 ? 'One extreme case is' : `${n(excluded)} extreme cases are`} left out of this and every other processing time, because ${excluded === 1 ? 'it' : 'they'} would distort the figures.`
          : ''),
    });
  }

  const waiting = streams.filter((st) => s.byStream[st].waiting.count);
  if (waiting.length) {
    const lines = waiting.map((st) => {
      const w = s.byStream[st].waiting;
      return (
        `${n(w.count)} ${st} cases had waited a median of ${n(Math.round(w.median))} days` +
        (w.notUpdatedRecently ? `, and ${n(w.notUpdatedRecently)} of them had not been updated in 50 days or more` : '')
      );
    });
    out.push({
      id: 'analysis-2',
      title: 'Cases still waiting',
      source: 'computed',
      body:
        `By ${asOfLabel(s)}, the last date in the data, ${lines.join('; ')}. ` +
        'Approved cases in a recent period are mostly the ones that finished quickly, so these waits are the other half of the picture. ' +
        'A case nobody has updated in weeks may already have finished.',
    });
  }

  const extremes = streams
    .map((st) => ({ st, slow: s.slowestCases?.[st]?.[0], quick: s.quickestCases?.[st]?.[0] }))
    .filter((x) => x.slow && x.quick);
  if (extremes.length) {
    out.push({
      id: 'analysis-3',
      title: 'Fastest and slowest individual cases',
      source: 'computed',
      body: extremes
        .map(
          ({ st, slow, quick }) =>
            `${st}: the slowest case was ${slow.label} at ${n(slow.days)} days (${months(slow.days)}), the fastest ${quick.label} at ${n(quick.days)} days (${months(quick.days)}).`
        )
        .join(' '),
    });
  }

  return out;
}

/** The headline figures, for the executive summary. Percentages and months precomputed. */
function factSheet(s, config) {
  const share = (x, of = s.totalRecordsAnalyzed) => {
    const p = of ? (x / of) * 100 : 0;
    return p >= 10 ? Math.round(p) : round1(p);
  };
  return {
    program: 'Spousal Sponsorship',
    stream: config.spousalStreamLabel || 'Inland and Outland',
    visaOffice: config.officeLabel || 'All visa offices',
    period: periodLabel(config),
    casesSubmitted: s.totalRecordsAnalyzed,
    approvedCases: s.approvedCount,
    approvedPct: share(s.approvedCount),
    refusedCases: s.refusedCount,
    stillInProgressCases: s.inProgressCount,
    stillInProgressPct: share(s.inProgressCount),
    definitions:
      'Approved means the case has a PPR or Portal 2 date, a later date (stamped passport, landing, eCoPR), or a PPR, Landed or Decision made status. ' +
      'Approved, refused and still in progress add up to the cases submitted. Inland and Outland are separate processes; never combine their figures.',
    byStream: Object.fromEntries(
      streamsOf(s).map((st) => {
        const b = s.byStream[st];
        const t = b.daysToApproval;
        return [
          st,
          {
            casesSubmitted: b.cases,
            approvedCases: b.approved,
            stillInProgressCases: b.inProgress,
            applicationToApproval: t.count
              ? { medianDays: Math.round(t.median), medianMonths: daysToMonths(t.median), approvedCases: t.count }
              : null,
            stillWaiting: b.waiting.count
              ? {
                  cases: b.waiting.count,
                  medianDaysWaitedSoFar: Math.round(b.waiting.median),
                  notUpdatedIn50Days: b.waiting.notUpdatedRecently,
                }
              : null,
          },
        ];
      })
    ),
    extremeCasesExcludedFromTimes: s.outliers?.count || 0,
  };
}

const CHART_DESCRIPTIONS = {
  [SP_CHART.milestones]: 'Processing time: median days from submission to approval, Inland and Outland, and the time between key steps',
  [SP_CHART.process]: 'Where applications are now: cases by current status, Inland and Outland',
  [SP_CHART.timeline]: 'Processing timeline: median days from submission to each milestone, Inland against Outland',
  [SP_CHART.monthlyApplications]: 'Monthly applications: cases by the month they were submitted',
  [SP_CHART.streams]: 'Inland and Outland applications',
  [SP_CHART.nationalities]: 'Top 10 nationalities',
  [SP_CHART.offices]: 'Top visa offices',
  [SP_CHART.stepsNationality]: 'Milestones by nationality, for each stream',
  [SP_CHART.stepsOffice]: 'Milestones by visa office, for each stream',
  [SP_CHART.stepsFactors]: 'Milestones with and without children, an interview, or being named an unaccompanied spouse',
  [SP_CHART.slowest]: 'The 5 slowest cases in each stream',
  [SP_CHART.quickest]: 'The 5 quickest cases in each stream',
};

export const SPOUSAL_GLOSSARY = [
  ['IRCC', 'Immigration, Refugees and Citizenship Canada, the government department that processes applications.'],
  ['Spousal sponsorship', 'A Canadian citizen or permanent resident (the sponsor) sponsors their spouse or partner (the principal applicant, PA) for permanent residence.'],
  ['PA', 'Principal applicant: the spouse or partner being sponsored.'],
  ['Outland', 'An application processed through a visa office abroad. The PA may live inside or outside Canada.'],
  ['Inland', 'An application processed in Canada, for a PA already living in Canada with the sponsor. A separate process from Outland, and much slower.'],
  ['Submission', 'The date the application was received. Processing times are counted from here.'],
  ['AOR', 'Acknowledgement of Receipt: IRCC confirms it has received the application.'],
  ['Sponsor approval', 'IRCC approves the sponsor as eligible to sponsor. It is a step, not the final approval of the application.'],
  ['Biometrics', 'Fingerprints and a photo, given after a biometrics invitation letter.'],
  ['Medicals', 'The immigration medical exam the PA must pass.'],
  ['Eligibility', 'IRCC checks the relationship and the PA\'s eligibility.'],
  ['Pre-arrival', 'Pre-arrival services information sent to the PA; it does not mean a decision.'],
  ['Background check', 'Security and criminality checks.'],
  ['Visa office', 'The office processing the PA\'s application.'],
  ['Interview', 'Some applicants are asked to attend an interview with IRCC. Most are not.'],
  ['Unaccompanied spouse', 'Whether the PA was named, as a non-accompanying family member, on the sponsor\'s own earlier immigration application.'],
  ['PPR', 'Passport request, Outland: IRCC asks for the passport to issue the visa. It means the application is approved, but it is not yet permanent residence.'],
  ['Portal 2', 'Inland: the email inviting the PA to confirm permanent residence. It means the application is approved, but it is not yet permanent residence.'],
  ['Approval', 'In this report, the PPR or Portal 2 date. When that is blank, the first later date recorded is used: stamped passport, then landing or eCoPR.'],
  ['Landing / eCoPR', 'The PA becomes a permanent resident: landing in Canada (Outland) or the electronic Confirmation of Permanent Residence (Inland).'],
  ['Refused', 'IRCC refused the application.'],
  ['Still waiting', 'Cases with no approval or refusal yet, and how long they have waited so far, up to the last date in the data.'],
];

const glossaryText = () => SPOUSAL_GLOSSARY.map(([term, meaning]) => `- ${term}: ${meaning}`).join('\n');

/** A finding as the model sees it — no score, nothing it should not cite. */
const forModel = (f) => ({
  id: f.id,
  chart: f.chart,
  topic: f.topic,
  statement: f.statement,
  angle: f.angle,
  key_figures: f.keyFigures,
  facts: f.facts,
});

function buildPrompt(s, config, findings) {
  const charts = [...new Set(findings.map((f) => f.chart).filter(Boolean))];
  return `${PERSONA}

You are writing the commentary for a report on Canadian spousal sponsorship processing times (${config.spousalStreamLabel || 'Inland and Outland'}, ${config.officeLabel || 'All visa offices'}, ${periodLabel(config)}). It is read by couples going through the process, not by analysts.

The report measures how long sponsorship takes from submission to approval, how long each milestone takes to reach, and how both differ between groups of applicants. Code has already gone through the data and picked out the FINDINGS below. Each has a plain statement that is true, an angle suggesting what it means for a reader, its key figures, and the facts behind it. Your job is to turn the interesting ones into short, natural commentary that explains what a reader would not see from the chart alone.

RULES
- Use only figures that appear in the facts of the findings you cite (or, for the executive summary, in REPORT FACTS). Do not work out new numbers: no new averages, medians, differences, ratios or percentages.
- Inland and Outland are separate processes. Always say which one a figure is for, and never combine or average them.
- Durations: write the days figure, and if you mention months use the months figure given. Never convert days to months yourself (one month is ${DAYS_PER_MONTH} days).
- Processing times are medians. Call them "median" or "typical", never "average".
- Figures are already rounded the way the report prints them. Write each one exactly as given. Use two or three figures per note at most.
- Do not restate the statement. Lead with what it means for the reader, using the angle as a guide, then back it up with a figure or two.
- Any text that uses a finding must state at least one of that finding's key_figures, and name the specific stream, milestone or group it is about.
- Never link the month or season an application was submitted to how long it took. The report does not treat the calendar as a factor.
- Make no comparison with IRCC's published processing times or any government estimate.
- PPR and Portal 2 mean the application is approved. Never call them permanent residence: that comes at landing or eCoPR.
- Explain why something happened only where the facts support it, and word anything beyond the facts as a possibility: "may", "might", "likely". Never state what IRCC intended or prioritised as fact.
- A finding whose facts include "sensitive": true involves nationality. Describe the pattern only. Do not suggest any reason for it.
- Mention it when a finding rests on few cases.
- Never call a difference "significant" or "statistically significant": the report runs no significance tests. Say how big it is instead.
- Use every term as the GLOSSARY defines it.
- Name exactly the groups a finding compares. Never write "other offices" or "everyone else" when the finding names one group.
- Every comparison gives a figure for both sides. Never end on "compared with [group]" without that side's number.
- When you give case counts, put each one right after its own group's figure ("219 days across 8 cases"), never bunched at the end.
- Never express a duration as a multiple ("twice as fast", "three times longer"). Compare durations with the day figures, or the days difference when one is given.
- Skip any finding a reader would see straight away from the chart, with nothing more to add. A few good notes beat many thin ones.

WHAT TO WRITE
1. executive_summary: two to four sentences from REPORT FACTS: cases submitted; how many are approved, refused and still in progress, with percentages where given; and the median submission to approval for each stream, in days and months. Follow the definitions given.
2. key_takeaways: the three to five most interesting findings in the whole report, one short headline sentence each, with the ids of the findings each one uses. Each names the stream and what it is about, states the key figure, and gives the figure for what it is compared with too.
3. chart_notes: at most one note per chart, one to three sentences, placed under the chart its findings belong to. Charts with findings: ${charts.length ? charts.map((c) => `${c} (${CHART_DESCRIPTIONS[c] || c})`).join('; ') : 'none'}.

STYLE
Plain English, short sentences, the way you would explain it to a friend going through the process. No headings, no bullet points, no markdown. AOR and PPR are fine; avoid other jargon.
Examples of the tone wanted. The brackets are placeholders: never copy them, and never use a figure that is not in the facts.
- "For Outland couples, most of the wait comes after the medicals: they are typically passed by day [N], but approval comes at day [N]."
- "Inland applications through [office] typically reached approval in [N] days, against [N] days through [office]."

GLOSSARY
${glossaryText()}

REPORT FACTS
${JSON.stringify(factSheet(s, config), null, 2)}

FINDINGS
${JSON.stringify(findings.map(forModel), null, 2)}`;
}

/** What generateInsights() needs to write and check a Spousal report. */
export const SPOUSAL_WRITER = {
  buildPrompt,
  factSheet,
  chartDescriptions: CHART_DESCRIPTIONS,
  glossary: glossaryText(),
};
