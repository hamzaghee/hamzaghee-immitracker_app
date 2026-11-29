/**
 * Relabels a Spousal Sponsorship tracker export: opaque field ids become the
 * tracker's column headers, MongoDB extended-JSON wrappers become scalars.
 *
 * Nationality and country of residence are stored as two-letter codes and
 * shown as country names, shortened the way the Citizenship report shortens
 * them. The visa office list splits "Kuala Lumpur" into two options, so either
 * half is read as the whole.
 */

import { toScalar } from '../relabel.js';
import { nationalityName } from '../citizenship/relabel.js';
import { spousalFieldToLabel, F } from './fieldMap.js';

const extraLabels = {
  state: 'State',
  updated: 'Last Updated',
  c_at: 'Date Created',
  comments_count: 'Comments',
  activity: 'Activity',
};

const OFFICE_ALIASES = { Kuala: 'Kuala Lumpur', Lumpur: 'Kuala Lumpur' };

/**
 * @param {object[]} rawData source records
 * @returns {object[]} records keyed by spousal tracker labels
 */
export function relabelSpousal(rawData) {
  return rawData.map((r) => {
    const obj = {};

    if (Array.isArray(r.username)) {
      obj['Username'] = r.username[0] || '';
      obj['Case ID'] = r.username[1] || '';
    } else if (r.username !== undefined) {
      obj['Username'] = toScalar(r.username);
      obj['Case ID'] = '';
    }

    for (const key of Object.keys(r)) {
      if (key === 'username') continue;
      const label = spousalFieldToLabel[key] || extraLabels[key] || key;
      obj[label] = toScalar(r[key]);
    }

    if (obj[F.nationality]) obj[F.nationality] = nationalityName(obj[F.nationality]);
    if (obj[F.residence]) obj[F.residence] = nationalityName(obj[F.residence]);
    if (OFFICE_ALIASES[obj[F.office]]) obj[F.office] = OFFICE_ALIASES[obj[F.office]];
    return obj;
  });
}
