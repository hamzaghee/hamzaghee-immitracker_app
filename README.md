# Immitracker — Express Entry Analytics

A Node backend and Vite/React frontend that replicate the
`Immitracker - Express Entry_Local V.1.0` n8n workflow as a live application.

The n8n workflow read a JSON export from disk, relabeled its opaque field ids,
filtered to the last 18 months, aggregated it, asked an LLM for prose, and
wrote a static `dashboard.html`. Here the same pipeline runs as an HTTP API and
the static HTML is replaced by a React dashboard that queries it.

```
n8n                                    this project
─────────────────────────────────      ─────────────────────────────────────
Read/Write Files from Disk        →    server/src/dataStore.js
Relabel Rows                      →    server/src/pipeline/relabel.js
Filter 18 months                  →    server/src/pipeline/filter.js
Analysis - Code                   →    server/src/pipeline/analyze.js
Analysis - LLM + Output Parser    →    server/src/pipeline/insights.js  (optional — see AI analysis)
Webpage Coder + write dashboard   →    web/  (React, live)
```

## Running it

Two terminals. Node 18+ required (developed on Node 26).

```bash
cd server && npm install && npm start
```

```bash
cd web && npm install && npm run dev
```

Then open <http://localhost:5173>. The API listens on port 3001; Vite proxies
`/api` to it.

> On Windows, if `node` is not on your PATH:
> `$env:Path = "C:\Program Files\nodejs;$env:Path"`

## Deployment modes

One codebase, two deployments, differing only by environment variables.

| | `APP_MODE=demo` | `APP_MODE=production` |
|---|---|---|
| Data | synthetic sample, seeded at boot | empty until the operator uploads |
| Uploads / delete | disabled (**403**) | enabled |
| Password | none | required |

`APP_MODE` defaults to **`production`**: if it is missing or misspelled the app
fails closed rather than open. Production mode refuses to start without
`APP_PASSWORD` and `SESSION_SECRET` — silently falling back to a default
password would look protected while being trivially accessible.

The demo's sample dataset (`server/demo/sample-dataset.json`, ~800 records) is
entirely synthetic — invented usernames, distributions merely shaped like a real
export. Regenerate with `node server/demo/generate-sample.mjs`. It is flagged
non-removable, so a visitor cannot delete it and leave the demo empty for
everyone after.

### Authentication

A single shared password, not user accounts. The gate is **middleware on
`/api/*`**, not just a screen — a login page alone would leave every endpoint
reachable by anyone with the URL. Sessions are signed cookies
(`HttpOnly`, `SameSite=Lax`, `Secure` behind TLS); the password is compared with
`timingSafeEqual`, and sign-in attempts are capped at 8 per 15 minutes.

### Docker

```bash
docker build -t immitracker .
```

The image serves the API and the built frontend from one container and runs as a
**non-root user** (uid 1000). Run it with:

```bash
docker run -p 3001:3001 -e APP_MODE=demo -e PUPPETEER_NO_SANDBOX=1 \
  -e GOOGLE_API_KEY=... immitracker
```

`PUPPETEER_NO_SANDBOX=1` is needed in containers — see the sandbox note under
PDF rendering for what that trades away and why it is acceptable for this
workload.

### Environment

| Variable | Purpose |
|---|---|
| `APP_MODE` | `demo` or `production` (default) |
| `APP_PASSWORD`, `SESSION_SECRET` | required in production |
| `GOOGLE_API_KEY` | Generative Language API key; without it the report still renders, minus the written commentary |
| `GOOGLE_API_KEY_DEMO` | `docker compose` only: becomes the demo service's `GOOGLE_API_KEY`, so the demo never uses the production key. On other hosts, set the demo deployment's own `GOOGLE_API_KEY` instead |
| `LLM_MODEL` | default `gemini-flash-lite-latest`; a `models/` prefix is accepted |
| `LLM_FALLBACK_MODELS` | comma-separated models tried in order when the one before is busy or answers unusably; at most three; empty disables — see below |
| `LLM_USE_SCHEMA=0` | escape hatch only; Gemma **requires** the schema — see below |
| `TRUST_PROXY` | set to `1` behind a proxy, or the rate limiter treats every visitor as one client |
| `PUPPETEER_NO_SANDBOX` | set to `1` on Railway and most containers — see the sandbox note below |
| `PORT` | assigned by the host |

## Loading data

**The server starts with no data.** It never reads a file from the project
folder — everything comes from a file you upload. On first run the dashboard
shows an upload prompt and nothing else.

Drop a `.json` export on the prompt, or from the command line:

```bash
curl -F "file=@my-export.json" http://localhost:3001/api/datasets
```

Uploads persist in `server/uploads/` across restarts. Remove one with the
**Remove** link, or wipe them all with **Clear all** (shown once you have two or
more) to get back to the empty state.

## Citizenship reports

Exports from the **Canadian Citizenship Processing Tracker** are recognised on
upload by their field ids (`server/src/pipeline/citizenship/detect.js`), and the
dataset is tagged with its tracker. Each report type runs only on its own
tracker's export: the setup page switches the report type to match the dataset,
and `POST /api/reports` refuses a mismatch with `code: "DATASET_MISMATCH"`.

The report measures the process from start to finish — each step, the total,
and both across province, application type, nationality, IRCC office and the
extra checks (interview, fingerprint request, urgent processing). The rules
behind its figures:

- **The finish line is the decision.** The tracker records no refusals, and
  most applicants leave the decision date blank, so the first later date filled
  in stands in for it: oath letter, then oath ceremony, then certificate. The
  report says how many cases were measured to each.
- **Durations come from the dates**, not the tracker's own "Days from …"
  columns. On the 25 publicly visible cases the two agree on all 76 spans that
  both cover.
- **Groups need 5 decided cases** to appear in a step-by-step chart, and step
  averages need not add up to the total, since each comes from the cases that
  recorded both of its dates.
- **No processing time is broken down by month.** Monthly applications are
  shown as volume only.
- **No comparison with IRCC estimates** — left for a later stage.

The filters are application type and province, and the period is on the
*Application Sent* date. `/api/summary`, `/api/cases` and `/api/insights` remain
Express Entry only. The demo ships a synthetic sample of each tracker;
regenerate the citizenship one with
`node server/demo/generate-citizenship-sample.mjs`.

## Spousal Sponsorship reports

Exports from the **Consolidated Spousal Sponsorship Tracker** are recognised the
same way (`server/src/pipeline/detect.js`). One field id is shared with Express
Entry (its "Current Status" is Spousal's "Nationality"), but a spousal export
matches about 30 spousal ids against that one, so detection is unaffected.

The rules behind the report's figures:

- **Inland and Outland are always measured separately.** They are different
  processes: for applications since 2023 the median to approval is about 150
  days Outland and 450 Inland. Every timing figure, chart and AI finding is per
  stream; nothing blends the two.
- **The finish line is approval**: the "Portal 2 Email / PPR Date". When it is
  blank, the first later date filled in stands in: stamped passport, then
  landing or eCoPR (whichever came first). The report says how many cases were
  measured to each. PPR is approval, not permanent residence.
- **Milestones are measured from submission**, not from each other. IRCC runs
  steps in parallel (hundreds of Outland cases had their medical request before
  sponsor approval), so the step-by-step charts are *milestone strips*: a dot at
  the median day each milestone is reached, ending at approval.
- **Medians, not averages.** The tiles also show the average for reference.
- **"DM" (decision made)**, a retired status still on some cases, counts as
  approved. Refusals are rare (7 of 2,632 cases), so they are a count only.
- **Still waiting**: unfinished cases and how long they have waited, measured to
  the last date in the data. In a recent period the approved cases are mostly
  the quick ones, so this is the other half of the picture. The report also
  counts how many unfinished cases the tracker marks Inactive (no update in 50
  days), since some of those have probably finished without saying so.
- Extreme durations are judged within each stream, by the same rule as the
  other reports. Groups need 5 approved cases. No processing time is broken
  down by month, and nothing is compared with IRCC estimates.

The filters are Inland/Outland and the principal applicant's visa office, and
the period (default 24 months, since an Inland case takes over a year) is on
the *Application Submitted* date. Regenerate the demo sample with
`node server/demo/generate-spousal-sample.mjs`.

The AI fact check has three code rules added for this report: a figure from a
per-stream finding must name its stream, a median may not be called an average,
and PPR or Portal 2 may not be described as permanent residence.

## Pulling a tracker from the website

The tracker pages serve their cases to a signed-in browser, 100 at a time, from
`/ca/trackers/<tracker-slug>/cases?start=N`; without a `filter` parameter that
includes the cases the site marks Inactive. Saved as
`{ columns, values }` (the columns come from the page's `data-tracker`
attribute), a pull converts to the export format the app reads:

```bash
node server/scripts/convert-tracker-pull.mjs pull.json spousal_cases.json
```

The website formats values for display, so the script turns them back: dates to
`{"$date": …}` at UTC midnight, country names to codes, the username pair to
`username` and `_slugs`. The site's Active/Inactive flag is kept as
`activity`. Checked against a database export of the same tracker: all 22,411
overlapping values agree.

## Tests

```bash
cd server && npm test
```

The tests run on the synthetic sample datasets in `server/demo/`, so they need
no real export, no network and no API key. They cover all three report pipelines
(counts that must add up, filters that must keep only what was chosen, findings
whose figures must come from their own facts), the rules agreed for the
Citizenship and Spousal reports, the website-pull converter, the safety of the
downloaded report's tooltip script, and every rule of the AI fact check, each
with a passage that must be removed and one that must be kept. The model
fallback chain is tested against a stubbed API: which failures move on to the
next model and which stop at once. Periods are fixed dates, never relative to
today, so results do not drift as the calendar moves.

The port was originally checked against a captured n8n run (1,061 records, every
aggregate identical, August 2026). That check needed the n8n export and a real
applicant export, and the app has since moved on from the workflow on purpose,
so these tests replaced it.

## API

| Route | Purpose |
|---|---|
| `GET /api/summary` | The dashboard payload (the "Analysis - Code" output plus a `meta` block) |
| `GET /api/cases` | Paginated case rows — `stream`, `status`, `limit`, `offset`, `sort`, `dir` |
| `GET /api/health` | Mode, dataset registry, LLM and PDF availability |
| `GET /api/insights` | Analysis for an arbitrary slice: the findings, computed sections always, generated ones when a key is set and they pass the fact check |
| `GET /api/datasets` | List uploaded datasets, newest first |
| `POST /api/datasets` | Upload a new export (`multipart/form-data`, field `file`) |
| `DELETE /api/datasets/:id` | Remove one dataset |
| `DELETE /api/datasets` | Remove every dataset (the "Clear all" action) |

`/api/summary`, `/api/cases` and `/api/insights` accept:

- `months` — lookback window. Default `18`; `all` disables the window.
- `dateField` — the anchor date. Default `Submitted`; `AOR Date` also works.
- `dataset` — which dataset to analyse. Defaults to the most recent upload.

With nothing uploaded these return **409** with `code: "NO_DATASET"` — the server
is healthy, there is simply nothing to analyse. The dashboard reads that as
"show the upload prompt".

**With default parameters the analysis reproduces the n8n numbers exactly** for a
given dataset. The dashboard shows an `n8n default` badge whenever the current
slice is that default, and `custom` otherwise.

Further environment: `UPLOAD_DIR`, `MAX_UPLOAD_MB` (default 250),
`MAX_CACHED_DATASETS` (default 3). See Deployment modes above for the rest.

## AI analysis

The written analysis is built in three steps, so the model explains the data
rather than inventing it:

1. **Find (code).** `pipeline/findings.js` runs a bank of questions over the
   report slice: which months stand apart and why (one extreme case, or a
   cohort from one invitation round), whether recent months only look fast
   because their slow cases are unfinished, which draw categories and
   nationalities differ, what the slowest cases share, whether an additional
   document request goes with a longer wait, and so on. Each question has a
   rule for what counts as notable and a minimum sample. Only the notable
   answers go on, strongest first.
2. **Write (model).** The model turns those findings into an executive summary,
   three to five key takeaways, and at most one short note per chart, placed
   under the chart it explains. It may skip anything the chart already makes
   obvious, so most charts have no note. Figures reach it already rounded the
   way the report prints them, and both model calls get a glossary of the
   report's terms (`pipeline/glossary.js`).
3. **Check.** `pipeline/factCheck.js` checks every generated passage twice and
   removes what fails. First in code: it must cite real findings, sit under one
   of their charts, state each finding's headline number, contain no number
   that is not in its sources, keep every comparison the right way round and
   between the right groups, never give a processing time as a multiple
   ("1.4 times the speed"), never call PPR permanent residence, and offer no
   cause at all for a nationality pattern. The most damaging errors are
   caught here rather than left to a model. Then a
   **separate model call**, with its own reviewer prompt, compares each passage
   with its sources for reversed comparisons, unsupported claims, causes stated
   as fact, and causes suggested for nationality patterns. If the reviewer
   cannot run, nothing generated is published. The report page shows what was
   removed and why; the export does not.

**Extreme cases** are taken out of every processing-time figure rather than
shown alongside: anything more than three interquartile ranges beyond the
middle half of completed cases (`pipeline/outliers.js`, needs at least 20
completed cases). They still count as cases. Each chart they would have changed
says what was excluded, and the analysis can comment on them. `/api/summary`
leaves them in, as the n8n workflow did.

## Choosing a model

Measured against this API with the real report prompt and schema, 7 runs each
(October 2026):

| Model | Result |
|---|---|
| `gemini-flash-lite-latest` | 7/7, ~4s — **the default** |
| `gemini-3.5-flash-lite` | 6/7, ~4s — fallback 1 |
| `gemini-3.1-flash-lite` | 4/7, ~2s, otherwise 503 — fallback 2 |
| `gemini-3.7-flash` | 2/7, ~110s, otherwise 503 or timeout — fallback 3 |
| `gemini-flash-latest` | 1/7; 503 or timeout |
| `gemma-4-31b-it`, `gemma-4-26b-a4b-it` | 0/7; 500, 503 or timeout throughout (but see below) |
| `gemini-pro-latest` | 429 — no free-tier quota |
| `gemini-2.5-flash`, `-flash-lite`, `-pro` | 404 — no longer available to new keys |

Gemma has since recovered. The Railway deployments run `gemma-4-31b-it` first,
with the three fallbacks above behind it. In November 2026 a Spousal report on
the Railway demo was written by Gemma, and its fact check fell back to
`gemini-3.5-flash-lite`, in 51 seconds all told. That is one run, not a
re-measurement, so the table above stands as the October picture.

The next model in the chain is tried, without any message to the user, when a
model:

- is **busy**: 429, a 5xx error, no response within 60s, or a dropped
  connection; or
- **answers unusably**: text that is not JSON, a reply cut short or blocked
  (any finish reason other than `STOP`), or an empty reply. Another model may
  well answer properly.

The report's progress step records which model answered each call. The writer
and the fact check share a four-minute budget. A bad key (400/403) or a retired
model (404) stops at once instead, since every model would fail the same way
and the fallbacks would only hide the configuration error. If every model in
the chain fails, the reason given says whether they were all busy or whether
none gave a usable answer.

Three things worth knowing:

- **Gemma requires `responseSchema`.** With `responseMimeType` alone it returns
  its reasoning as prose instead of JSON and the parse fails. This is the
  opposite of what is often assumed, so leave `LLM_USE_SCHEMA` unset.
- **Model ids churn.** Pinned versions get retired and return 404. If generation
  starts failing, list what your key can actually see:
  `curl -H "x-goog-api-key: $KEY" https://generativelanguage.googleapis.com/v1beta/models`
- **`-latest` ids are aliases.** `gemini-flash-lite-latest` follows Google's
  newest Flash-Lite release, so it is not retired the way pinned ids are, but
  its output can shift when Google repoints it. Set `LLM_MODEL` to a pinned id
  such as `gemini-3.5-flash-lite` if consistency matters more.

Whatever happens here, the report still renders — the written commentary is the
only part that depends on the model.

## Using a local model

The analysis can run on a model on your own machine instead of Gemini: any
server with an OpenAI-compatible API (llama.cpp's `llama-server`, LM Studio,
Ollama, vLLM). Set in `.env`:

```
LLM_PROVIDER=openai
LLM_API_BASE=http://host.docker.internal:8080/v1   # http://127.0.0.1:8080/v1 outside Docker
LLM_MODEL=Swift-1.5-Qwen3.8-27B                    # the name shown on the report
LLM_ATTEMPT_TIMEOUT_MS=400000
LLM_BUDGET_MS=900000
```

Both calls, the writer and the fact-check reviewer, then go to that server, and
nothing is sent to Google. The output is held to the same JSON schema (sent as
`response_format`) and passes the same fact check. Reasoning models are told not
to think first (`LLM_THINKING=1` turns it back on), because thinking multiplies
the time on a single GPU.

Measured with Swift-1.5-Qwen3.8-27B (Q4_K_M) under llama.cpp, Citizenship
sample, November 2026: about 55 s to write and 50 s to review, 10 of 11 passages
kept. The timeouts above leave room for a larger report; the Gemini defaults
(60 s per call, 4 minutes in total) are too short for a local model.

## Rate limiting

Generating a report runs a language model and rendering a PDF drives a browser,
so the endpoints that cost real work are capped at **10 requests per minute and
100 per 24 hours** per client: report creation, both downloads, dataset upload
and delete, and `/api/insights`. Exceeding either returns **429** with
`code: "RATE_LIMITED"` and a `Retry-After` header.

**Job-status polling is on a separate, much larger budget** (300/minute). The
report page polls roughly every 1.5s while the model works, so a single
two-minute report is ~80 status calls on its own — counting those against the
10/minute budget would break normal use within seconds of the first report.

Tunable via `RATE_LIMIT_PER_MINUTE`, `RATE_LIMIT_PER_DAY`,
`RATE_LIMIT_POLL_PER_MINUTE`.

Two deployment notes:

- Counting is **per-IP and in-memory**, which is correct for a single instance.
  Running several instances multiplies the effective budget; that needs a shared
  store such as Redis.
- `TRUST_PROXY` is **unset by default**, so clients are identified by socket
  address. Set it to the number of proxies in front of the app when deploying
  behind one — a permissive setting with no proxy present lets a caller spoof
  `X-Forwarded-For` and reset their own counter.

## PDF rendering

Puppeteer renders the same HTML the download serves. The browser is reused for
speed but health-checked before every render and relaunched if its connection
has dropped. Each report renders in its own browser context with scripting
disabled and all network requests blocked — the document is self-contained, so
an outbound request would be a bug or an exfiltration attempt.

### The sandbox, and why it is off in containers

Chromium's sandbox is **on by default**, but it needs unprivileged user
namespaces. Most container runtimes do not grant those, and Railway gives no
control over container capabilities at all, so **`PUPPETEER_NO_SANDBOX=1` is
required there**. Without it every PDF fails with `No usable sandbox!`.

That is a real reduction in defence, so it is worth being precise about what it
costs *here*. The sandbox exists to contain a hostile web page escaping the
renderer. This renderer never meets one:

- the HTML is generated by this server, not fetched
- JavaScript is disabled (`setJavaScriptEnabled(false)`)
- every network request is blocked, so nothing external can load
- no user-supplied URL or third-party content is ever rendered

What remains is a parser bug in Chromium triggered by our own markup — far
narrower than the threat the sandbox is designed for. The container also runs as
a **non-root user**, so a renderer compromise still lands unprivileged.

If you deploy somewhere that *can* grant `--cap-add=SYS_ADMIN` or a suitable
seccomp profile, leave the sandbox on and drop the variable.

Concurrent renders are capped (`PDF_MAX_CONCURRENT`, default 2).

On startup the server clears browser processes stranded by a previous forced
shutdown. Matching is by executable path under Puppeteer's own cache directory,
never by process name — a name match would also hit your everyday Chrome.

## Upload validation

A file is rejected if it is not valid JSON, is not an array of objects (an
object wrapping a `data` or `records` array is also accepted), is empty, or
exceeds the size limit — rejected uploads are not persisted. A file that parses
but contains none of the 32 known Immitracker field ids is accepted with a
visible warning, since the charts would otherwise just be silently empty.

Memory, measured rather than estimated: a 46 MB export takes peak RSS from
~60 MB to **~240 MB**. Parsed records are cached for at most
`MAX_CACHED_DATASETS` datasets at a time (least-recently-used dropped first,
then re-read from disk on next use), so peak is roughly
`60 MB + 180 MB × datasets + ~400 MB while a PDF renders`. A 1 GB instance is
enough; 2 GB is comfortable.

## Two deliberate deviations from the workflow

**1. Month bucketing uses UTC.** The n8n code called `getFullYear()` /
`getMonth()` on UTC-midnight timestamps. n8n ran in a UTC container so that was
correct there, but the same code on a machine in `America/Toronto` rolls each
date back into the previous month. `analyze.js` uses the UTC accessors, which
reproduces the numbers n8n actually produced.

**2. The three milestone charts are stat tiles.** The workflow rendered AOR→Meds,
AOR→BIL and Meds→PPR as single-bar bar charts. A one-bar bar chart is just a
number wearing a chart costume, so each is a tile showing mean, median and
sample size.

## A caveat about the 18-month window

The n8n default filters on `Submitted`, and many exports populate that field far
less often than `AOR Date`. In the reference export only **3,319 of 14,636**
cases carry a `Submitted` value, so the default view describes about **1,060**
cases — roughly 7% of the file — while `AOR Date` is present on **14,504**. The
filter row lets you switch the anchor. The default is left as the workflow had
it so the app matches n8n out of the box; the header states the reachable count
for whichever anchor is selected.

The window is also *rolling* — measured from today — so the case count drifts
down by one as older submissions age past the 18-month boundary.

## Notes on the dashboard

Charts are hand-rolled SVG — no charting dependency. The categorical palette was
run through a colorblind-safety validator and passes every gate in both light
and dark mode. Because three light-mode series colours fall below 3:1 contrast
against the surface, **every chart has a table-view twin** (the `Chart` /`Table`
toggle on each card), so no value is reachable by colour alone.

The downloaded HTML has the dashboard's tooltips too. It is the same document
the PDF is printed from, so the hover text lives in the markup: an SVG
`<title>` on every chart mark, a `title` attribute on each process-line stage.
One small inline script (`server/src/report/interactive.js`) turns those into
styled tooltips in the browser. The PDF renderer runs with JavaScript off, so
the script never runs there, and wherever scripts are blocked the browser's
native tooltip still shows the same text.

The script only ever sets text (`textContent`), never HTML, since the labels
come from tracker data. The document's Content-Security-Policy allows that one
script by its SHA-256 hash, no other script, and no network request at all. The
tests check the script is the approved one, fetches nothing, and that a hostile
label stays inert text.

Stream colours are fixed per stream, not assigned by rank, so changing the
filter never repaints a stream that survives it.
