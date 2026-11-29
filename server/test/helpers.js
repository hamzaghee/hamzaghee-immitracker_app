/**
 * Loads the synthetic sample datasets the demo runs on. They are committed and
 * contain no real applicant data, so the tests run anywhere, CI included.
 *
 * Every period is fixed, never relative to today: the samples are frozen, and a
 * window that rolls with the clock would make results drift week to week.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { relabelRows } from '../src/pipeline/relabel.js';
import { relabelCitizenship } from '../src/pipeline/citizenship/relabel.js';
import { relabelSpousal } from '../src/pipeline/spousal/relabel.js';

const demoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../demo');

export const readSample = (file) => JSON.parse(fs.readFileSync(path.join(demoDir, file), 'utf8'));

export const PERIOD = { from: '2025-01-01', to: '2026-12-31' };

let ee;
let cz;
export const expressEntryRecords = () => (ee ??= relabelRows(readSample('sample-dataset.json')));
export const citizenshipRecords = () => (cz ??= relabelCitizenship(readSample('citizenship-sample-dataset.json')));

let sp;
export const spousalRecords = () => (sp ??= relabelSpousal(readSample('spousal-sample-dataset.json')));
