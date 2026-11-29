#!/usr/bin/env node
/**
 * Converts a tracker pull taken from the myimmitracker.com website into the
 * raw export format the app takes as input (an array of case objects keyed by
 * opaque field ids, with MongoDB extended-JSON dates).
 *
 * The website's /cases endpoint serves values formatted for display. This
 * undoes that formatting:
 *
 *   website                         raw export
 *   ──────────────────────────────  ──────────────────────────────────────
 *   "Sep  8, 2026"                  { "$date": <UTC midnight, ms> }
 *   username: ["name", "case-123"]  username: "name", _slugs: "case-123"
 *   "India" (country columns)       "IN"  (from the column's own code list)
 *   comments_count: "3 comments"    comments_count: 3
 *   state: "Active" / "Inactive"    state: "active"; the website's activity
 *                                   flag (no update for N days) is kept as
 *                                   `activity`
 *
 * Dropped, because the website only gives them in a form that cannot be
 * turned back into the original: `updated` ("about 7 hours"), and the
 * viewer-specific `watched` and `dashboard`. The export's internal ids
 * (_id, user_id, tracker_id) are not served at all. Nothing in the app reads
 * any of these.
 *
 * Input: the JSON saved from the browser, { pulled_at, source, columns, values }
 * where `columns` is the page's data-tracker column list.
 *
 * Usage: node server/scripts/convert-tracker-pull.mjs <pull.json> <out.json>
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

/** "Sep  8, 2026" -> { $date: Date.UTC(2026, 8, 8) }. Throws on anything else. */
export function toExportDate(text) {
  const m = /^([A-Z][a-z]{2}) +(\d{1,2}), (\d{4})$/.exec(String(text).trim());
  if (!m || MONTHS[m[1]] === undefined) throw new Error(`Unrecognised date: ${JSON.stringify(text)}`);
  return { $date: Date.UTC(Number(m[3]), MONTHS[m[1]], Number(m[2])) };
}

/**
 * @param {{ columns: object[], values: object[] }} pull
 * @returns {object[]} records in the raw export format
 */
export function convertPull(pull) {
  const dateFields = new Set(pull.columns.filter((c) => c.type === 'date').map((c) => c.field));

  // Select columns whose options are [code, name] pairs (the country lists):
  // the website shows the name, the export stores the code.
  const nameToCode = new Map();
  for (const c of pull.columns) {
    const pairs = (c.filterValues || []).filter((v) => Array.isArray(v) && v.length === 2);
    if (pairs.length && pairs.length === c.filterValues.length) {
      nameToCode.set(c.field, new Map(pairs.map(([code, name]) => [name, code])));
    }
  }

  return pull.values.map((row) => {
    const out = {};
    for (const [key, value] of Object.entries(row)) {
      if (value === null || value === undefined || value === '') continue;
      if (key === 'username') {
        const [name, slug] = Array.isArray(value) ? value : [value, ''];
        out.username = name;
        if (slug) out._slugs = slug;
      } else if (key === 'c_at' || dateFields.has(key)) {
        out[key] = toExportDate(value);
      } else if (nameToCode.has(key)) {
        out[key] = nameToCode.get(key).get(value) ?? value;
      } else if (key === 'comments_count') {
        out.comments_count = Number.parseInt(value, 10) || 0;
      } else if (key === 'state') {
        out.state = 'active';
        out.activity = value;
      } else if (key === 'updated' || key === 'watched' || key === 'dashboard') {
        continue;
      } else {
        out[key] = value;
      }
    }
    return out;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , inPath, outPath] = process.argv;
  if (!inPath || !outPath) {
    console.error('Usage: node convert-tracker-pull.mjs <pull.json> <out.json>');
    process.exit(1);
  }
  const pull = JSON.parse(readFileSync(inPath, 'utf8'));
  const records = convertPull(pull);
  writeFileSync(outPath, JSON.stringify(records));
  console.log(`${records.length} cases written to ${outPath}`);
}
