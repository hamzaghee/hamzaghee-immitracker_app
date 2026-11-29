/**
 * Report Configuration filters for Spousal Sponsorship: Inland/Outland and the
 * principal applicant's visa office. Both match on values as relabel.js leaves
 * them (Kuala Lumpur already joined back into one office).
 */

import { F } from './fieldMap.js';

export const SPOUSAL_STREAMS = {
  all: { label: 'Inland and Outland', value: null },
  outland: { label: 'Outland', value: 'Outland' },
  inland: { label: 'Inland', value: 'Inland' },
};

/** The tracker's own visa office list, in its order, with its "Other". */
const OFFICE_VALUES = [
  'Abidjan', 'Abu Dhabi', 'Accra', 'Amman', 'Ankara', 'Beijing', 'Beirut', 'Berlin', 'Bogota',
  'Bucharest', 'Buenos Aires', 'Buffalo', 'Cairo', 'Caracas', 'Colombo', 'Dakar', 'Dar-es-Salaam',
  'Detroit', 'Guatemala', 'Havana', 'Hong Kong', 'Islamabad', 'Kiev', 'Kingston', 'Kuala Lumpur',
  'Lima', 'London', 'Los Angeles', 'Manila', 'Mexico City', 'Mississauga', 'Moscow', 'Nairobi',
  'New Delhi', 'New York', 'Ottawa', 'Paris', 'Port of Spain', 'Port-au-Prince', 'Pretoria', 'Rabat',
  'Rome', 'Santiago', 'Santo Domingo', 'Sao Paulo', 'Seoul', 'Singapore', 'Sydney', 'Taipei',
  'Tel Aviv', 'Tokyo', 'Vienna', 'Warsaw', 'Washington', 'Other',
];

export const ALL_OFFICES = 'all';

const badRequest = (message) => Object.assign(new Error(message), { status: 400 });

/** [{ value, label }] for the two setup-page dropdowns. */
export const listSpousalStreams = () =>
  Object.entries(SPOUSAL_STREAMS).map(([value, { label }]) => ({ value, label }));

export const listVisaOffices = () => [
  { value: ALL_OFFICES, label: 'All visa offices' },
  ...OFFICE_VALUES.map((o) => ({ value: o, label: o })),
];

/** Validates the two filter values, returning them with display labels. */
export function normaliseSpousalFilters({ spousalStream = 'all', office = ALL_OFFICES } = {}) {
  if (!Object.hasOwn(SPOUSAL_STREAMS, spousalStream)) {
    throw badRequest(
      `Unknown stream: ${spousalStream}. Expected one of ${Object.keys(SPOUSAL_STREAMS).join(', ')}.`
    );
  }
  if (office !== ALL_OFFICES && !OFFICE_VALUES.includes(office)) {
    throw badRequest(`Unknown visa office: ${office}.`);
  }
  return {
    spousalStream,
    spousalStreamLabel: SPOUSAL_STREAMS[spousalStream].label,
    office,
    officeLabel: office === ALL_OFFICES ? 'All visa offices' : office,
  };
}

/**
 * @param {object[]} records relabelled spousal records
 * @param {{ spousalStream?: string, office?: string }} filters
 */
export function filterSpousal(records, filters = {}) {
  const { spousalStream, office } = normaliseSpousalFilters(filters);
  const stream = SPOUSAL_STREAMS[spousalStream].value;
  return records.filter(
    (r) => (!stream || r[F.stream] === stream) && (office === ALL_OFFICES || r[F.office] === office)
  );
}
