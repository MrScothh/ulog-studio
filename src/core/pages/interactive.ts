/** Interactive pages: parameter diff here; gyro filters and rate loop in tuning.ts, flight comparison in compare.ts. */
import type { PageSpec } from '../types';
import { diffParams, ParamSet, fmtParam } from '../analysis/params';

// filters and rate loop live in tuning.ts
export { filtersPage, rateLoopPage } from './tuning';
export type { FiltersRequest, RateLoopRequest } from './tuning';

// compare lives in compare.ts
export { comparePage } from './compare';
export type { CompareEntry } from './compare';

export function paramDiffPage(sets: ParamSet[], includeMissing: boolean): PageSpec {
  const diff = diffParams(sets, { includeMissing, ignorePrefixes: ['LND_FLIGHT_T', 'COM_FLIGHT_UUID'] });
  return {
    id: 'pdiff',
    sections: [{ id: 'pdiff', title: 'Parameter diff', items: [{ kind: 'table', id: 'pdiff-t', title: `${diff.length} parameters differ across ${sets.length} sets`, columns: ['Parameter', ...sets.map((s) => s.name), 'Group', 'Description'], rows: diff.map((d) => [d.name, ...d.values.map((v) => fmtParam(d.name, v)), d.group, d.desc]), searchable: true, maxHeight: 640 }] }],
  };
}
