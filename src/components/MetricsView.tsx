import { Fragment } from 'react';
import { makeStyles, tokens, mergeClasses, Caption1, Tooltip } from '@fluentui/react-components';
import { ArrowDownRegular, ArrowUpRegular, InfoRegular } from '@fluentui/react-icons';
import type { MetricsSpec, MetricRow } from '../core/types';
import { useChartCtx } from '../charts/ChartContext';
import { seriesColor, withAlpha } from '../charts/theme';
import { saveCsv } from '../app/platform';

const useStyles = makeStyles({
  panel: {
    backgroundColor: tokens.colorNeutralBackground1, border: `1px solid ${tokens.colorNeutralStroke2}`, borderRadius: tokens.borderRadiusLarge,
    padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0,
  },
  head: { display: 'flex', alignItems: 'center', gap: '12px', minHeight: '28px' },
  title: { fontSize: tokens.fontSizeBase300, fontWeight: tokens.fontWeightSemibold, flexGrow: 1 },
  link: { cursor: 'pointer', color: tokens.colorBrandForeground1 },
  wrap: { overflowX: 'auto' },
  table: { borderCollapse: 'separate', borderSpacing: 0, width: '100%', fontVariantNumeric: 'tabular-nums' },
  th: {
    position: 'sticky', top: 0, textAlign: 'left', padding: '6px 10px', fontWeight: tokens.fontWeightSemibold, whiteSpace: 'nowrap',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`, backgroundColor: tokens.colorNeutralBackground1, fontSize: tokens.fontSizeBase200,
  },
  flight: { display: 'inline-flex', alignItems: 'center', gap: '6px' },
  swatch: { width: '10px', height: '10px', borderRadius: '2px', flexShrink: 0 },
  refTag: { color: tokens.colorNeutralForeground3, fontWeight: tokens.fontWeightRegular },
  group: {
    padding: '10px 10px 4px 10px', fontSize: tokens.fontSizeBase200, fontWeight: tokens.fontWeightSemibold, color: tokens.colorNeutralForeground2,
    textTransform: 'uppercase', letterSpacing: '0.04em',
  },
  label: { padding: '6px 10px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, minWidth: '220px', verticalAlign: 'top' },
  labelInner: { display: 'inline-flex', alignItems: 'center', gap: '4px' },
  unit: { color: tokens.colorNeutralForeground3, marginLeft: '4px' },
  hintIcon: { color: tokens.colorNeutralForeground3, fontSize: '14px', cursor: 'help' },
  cell: { padding: '6px 10px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, minWidth: '130px', verticalAlign: 'top' },
  refCell: { backgroundColor: tokens.colorNeutralBackground2 },
  valueLine: { display: 'flex', alignItems: 'baseline', gap: '8px', whiteSpace: 'nowrap' },
  value: { fontWeight: tokens.fontWeightSemibold },
  text: { whiteSpace: 'normal', overflowWrap: 'anywhere', fontSize: tokens.fontSizeBase200 },
  na: { color: tokens.colorNeutralForeground4 },
  bar: { height: '4px', borderRadius: '2px', marginTop: '4px' },
  delta: { display: 'inline-flex', alignItems: 'center', gap: '1px', fontSize: tokens.fontSizeBase200, padding: '0 5px', borderRadius: tokens.borderRadiusMedium },
  good: { color: tokens.colorPaletteGreenForeground1, backgroundColor: tokens.colorPaletteGreenBackground1 },
  bad: { color: tokens.colorPaletteRedForeground1, backgroundColor: tokens.colorPaletteRedBackground1 },
  neutral: { color: tokens.colorNeutralForeground3 },
  note: { color: tokens.colorNeutralForeground3 },
});

const ABS_UNITS = new Set(['°', 'dB', 'ms', 'Hz', 's', 'V']);

function fmtVal(v: number, digits = 2) {
  return v.toFixed(digits);
}

function Delta({ row, v, r }: { row: MetricRow; v: number; r: number }) {
  const s = useStyles();
  const d = v - r;
  // absolute change for angles, times, frequencies… and whenever the reference is zero
  const abs = (row.unit !== undefined && ABS_UNITS.has(row.unit)) || Math.abs(r) < 1e-9;
  const rel = Math.abs(r) > 1e-9 ? d / Math.abs(r) : d === 0 ? 0 : Infinity * Math.sign(d);
  if (abs ? Math.abs(d) < 0.5 * 10 ** -(row.digits ?? 2) : Math.abs(rel) < 0.005) return <span className={mergeClasses(s.delta, s.neutral)}>=</span>;
  const better = row.better === 'lower' ? rel < -0.05 : row.better === 'higher' ? rel > 0.05 : false;
  const worse = row.better === 'lower' ? rel > 0.05 : row.better === 'higher' ? rel < -0.05 : false;
  const unit = !row.unit ? '' : row.unit === '°' ? '°' : ` ${row.unit}`;
  const txt = abs ? `${d > 0 ? '+' : '−'}${fmtVal(Math.abs(d), row.digits)}${unit}` : `${d > 0 ? '+' : '−'}${Math.abs(rel * 100).toFixed(Math.abs(rel) < 0.1 ? 1 : 0)} %`;
  return (
    <span className={mergeClasses(s.delta, better ? s.good : worse ? s.bad : s.neutral)} title={better ? 'Better than the reference' : worse ? 'Worse than the reference' : 'Change against the reference'}>
      {d > 0 ? <ArrowUpRegular fontSize={12} /> : <ArrowDownRegular fontSize={12} />}{txt}
    </span>
  );
}

/** Several flights side by side: value, a bar to compare magnitudes, and the change against the reference flight. */
export function MetricsView({ spec }: { spec: MetricsSpec }) {
  const s = useStyles();
  const { theme } = useChartCtx();
  const csv = () => {
    const head = ['Group', 'Metric', 'Unit', ...spec.flights];
    const rows = spec.groups.flatMap((g) => g.rows.map((r) => [g.title, r.label, r.unit ?? '', ...spec.flights.map((_, i) => (r.values ? r.values[i] ?? '' : r.text?.[i] ?? ''))]));
    saveCsv([head, ...rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n'), `${spec.id}.csv`);
  };
  return (
    <section className={s.panel} aria-label={spec.title}>
      <div className={s.head}>
        <span className={s.title}>{spec.title}</span>
        <Caption1 as="span" className={s.link} onClick={csv} role="button" tabIndex={0}>CSV</Caption1>
      </div>
      <div className={s.wrap}>
        <table className={s.table}>
          <thead>
            <tr>
              <th className={s.th}>Metric</th>
              {spec.flights.map((f, i) => (
                <th key={i} className={mergeClasses(s.th, i === spec.ref && s.refCell)}>
                  <span className={s.flight}><span className={s.swatch} style={{ backgroundColor: seriesColor(theme, i % 8) }} />{f}{i === spec.ref && <span className={s.refTag}>· reference</span>}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {spec.groups.map((g) => <Fragment key={g.title}>{groupRows(g.title, g.rows, spec)}</Fragment>)}
          </tbody>
        </table>
      </div>
      {spec.note && <Caption1 className={s.note}>{spec.note}</Caption1>}
    </section>
  );

  function groupRows(title: string, rows: MetricRow[], sp: MetricsSpec) {
    return (
      <>
        <tr><td className={s.group} colSpan={sp.flights.length + 1}>{title}</td></tr>
        {rows.map((r) => {
          const vals = r.values;
          const max = vals ? Math.max(0, ...vals.filter((v): v is number => v !== null)) : 0;
          const showBars = !!vals && max > 0 && vals.every((v) => v === null || v >= 0) && vals.filter((v) => v !== null).length > 1;
          const refV = vals?.[sp.ref] ?? null;
          return (
            <tr key={r.label}>
              <td className={s.label}>
                <span className={s.labelInner}>{r.label}{r.unit && <span className={s.unit}>[{r.unit}]</span>}
                  {r.hint && <Tooltip content={r.hint} relationship="description" withArrow><InfoRegular className={s.hintIcon} aria-label={r.hint} /></Tooltip>}
                </span>
              </td>
              {sp.flights.map((_, i) => {
                const c = seriesColor(theme, i % 8);
                if (!vals) {
                  const t = r.text?.[i];
                  return <td key={i} className={mergeClasses(s.cell, i === sp.ref && s.refCell)}><span className={mergeClasses(s.text, !t && s.na)}>{t ?? '–'}</span></td>;
                }
                const v = vals[i];
                return (
                  <td key={i} className={mergeClasses(s.cell, i === sp.ref && s.refCell)}>
                    {v === null ? <span className={s.na}>–</span> : (
                      <>
                        <div className={s.valueLine}>
                          <span className={s.value}>{fmtVal(v, r.digits)}</span>
                          {i !== sp.ref && refV !== null && <Delta row={r} v={v} r={refV} />}
                        </div>
                        {showBars && <div className={s.bar} style={{ width: `${Math.max(2, (v / max) * 100)}%`, backgroundColor: withAlpha(c, 0.75) }} />}
                      </>
                    )}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </>
    );
  }
}
