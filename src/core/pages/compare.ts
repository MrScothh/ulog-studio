/**
 * Compare flights: what changed between them (parameters), how the results moved (metrics with the change against a
 * reference flight, coloured better/worse), and overlaid spectra and curves aligned on takeoff.
 */
import type { ULog } from '../ulog';
import type { PageSpec, PlotSpec, FreqPlotSpec, MetricsSpec, MetricRow, Section } from '../types';
import { quietSpectra, motorImbalance, hoverThrust, attitudeErrorRms, tiltStats, loopTiming, loggedRate } from '../analysis/flight';
import { airborneIntervals, armedIntervals, flightModes, versionString, Axis } from '../px4';
import { diffParams, ParamSet, fmtParam } from '../analysis/params';
import { configFromParams, lagAt } from '../analysis/filters';
import { findDoublets, identify, loopResponse, gainsFromParams, loopOptions, PlantFit } from '../analysis/plantid';
import { motorBattery } from '../analysis/battery';
import { interp } from '../dsp';
import { PARAM_META } from '../px4';

export interface CompareEntry { id: string; name: string; log: ULog; fits?: Map<string, PlantFit | undefined> }

/** Short, unique label for a flight: "log_12" from "log_12_2026-…", else the first 20 characters. */
export function shortNames(names: string[]): string[] {
  const base = names.map((n) => n.match(/^(log_\d+)[_-]/)?.[1] ?? (n.length > 20 ? `${n.slice(0, 19)}…` : n));
  return base.map((b, i) => (base.indexOf(b) !== i || base.lastIndexOf(b) !== i ? `${b} (${i + 1})` : b));
}

/** Phase and gain margin of an axis from the stick doublets of the flight (undefined when not identifiable). */
function margins(log: ULog, axis: Axis, fits: Map<string, PlantFit | undefined>) {
  const d = findDoublets(log).filter((x) => x.axis === axis);
  if (!d.length || loggedRate(log, 'vehicle_angular_velocity') < 100) return undefined;
  const w: [number, number] = [d[0].t0, d[d.length - 1].t1];
  const key = `${axis}:${w[0].toFixed(2)}:${w[1].toFixed(2)}`;
  if (!fits.has(key)) fits.set(key, identify(log, axis, w[0], w[1]));
  const fit = fits.get(key);
  if (!fit || fit.r2 < 0.8) return undefined;
  return loopResponse(fit, gainsFromParams(log.params, axis), configFromParams(log), loopOptions(log.params, axis)).margins;
}

const TUNING = /^(IMU_GYRO_|IMU_DGYRO_|MC_(ROLL|PITCH|YAW)RATE_|MC_(ROLL|PITCH|YAW)_P$|MC_YAW_TQ_CUTOFF|MC_BAT_SCALE_EN|MC_AIRMODE|MPC_THR_HOVER|MPC_THR_CURVE|THR_MDL_FAC|CA_ROTOR|MOT_|DSHOT_|PWM_MAIN_|SDLOG_PROFILE|IMU_GYRO_RATEMAX|SENS_IMU_|CAL_GYRO\d_PRIO)/;

export function comparePage(entries: CompareEntry[], paramSets: ParamSet[], refIndex = 0): PageSpec {
  const names = shortNames(entries.map((e) => e.name));
  const ref = Math.min(Math.max(0, refIndex), Math.max(0, entries.length - 1));
  const n = entries.length;
  const col = (fn: (e: CompareEntry, i: number) => number | undefined | null): (number | null)[] => entries.map((e, i) => { const v = fn(e, i); return v === undefined || v === null || !Number.isFinite(v) ? null : v; });
  const txt = (fn: (e: CompareEntry) => string | undefined): (string | null)[] => entries.map((e) => fn(e) ?? null);

  // ---- per-flight analyses (once)
  const per = entries.map((e) => {
    const log = e.log;
    const qs = quietSpectra(log);
    const air = airborneIntervals(log);
    const fits = e.fits ?? new Map<string, PlantFit | undefined>();
    const cfg = configFromParams(log);
    const lag = lagAt(cfg, [10])[0];
    return {
      log, qs, air, ht: hoverThrust(log), mi: motorImbalance(log), ae: attitudeErrorRms(log, qs.q.windows), ts: tiltStats(log, qs.q.windows),
      lt: loopTiming(log), lag, mRoll: margins(log, 'roll', fits), mPitch: margins(log, 'pitch', fits), mb: motorBattery(log),
    };
  });

  // ---- results
  const modesText = (log: ULog) => {
    const arms = armedIntervals(log);
    const m = new Map<string, number>();
    for (const f of flightModes(log)) for (const [a, b] of arms) { const o = Math.min(b, f.t1) - Math.max(a, f.t0); if (o > 0) m.set(f.name, (m.get(f.name) ?? 0) + o); }
    return [...m.entries()].filter(([, v]) => v > 3).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v.toFixed(0)} s`).join(', ') || '–';
  };
  // vibration in 30–75 Hz needs the gyro logged at 150 Hz or more (otherwise it is cut or aliased)
  const vibOk = (i: number) => (per[i].qs.gyro?.fs ?? 0) >= 150;
  const vib = (i: number, k: string) => (vibOk(i) ? per[i].qs.metrics[k] : undefined);
  const groups: MetricsSpec['groups'] = [
    { title: 'Flight', rows: [
      { label: 'Firmware', text: txt((e) => versionString(e.log.infoNumber('ver_sw_release'))) },
      { label: 'Airborne time', unit: 's', values: col((_, i) => per[i].air.reduce((s, [a, b]) => s + b - a, 0)), digits: 0 },
      { label: 'Flight modes (armed)', text: txt((e) => modesText(e.log)) },
      { label: 'Quiet hover analysed', unit: 's', values: col((_, i) => per[i].qs.q.totalS), digits: 0, hint: 'Airborne, sticks centred, speed < 2.5 m/s: vibration and tracking are measured here only.' },
      { label: 'Wind proxy: mean tilt in quiet hover', unit: '°', values: col((_, i) => per[i].ts?.quietTilt), digits: 1, hint: 'Tilt needed to hold position: higher with more wind. Compare flights in similar conditions.' },
    ] },
    { title: 'Vibration & noise (quiet hover)', rows: [
      { label: 'Gyro logged at', unit: 'Hz', values: col((_, i) => per[i].qs.gyro?.fs), digits: 0, hint: 'Vibration above half this rate is invisible or folded to a false frequency. Below 150 Hz the 30–75 Hz vibration is not shown.' },
      { label: 'Gyro vibration 30–75 Hz, roll', unit: '°/s', values: col((_, i) => vib(i, 'vib_roll')), digits: 2, better: 'lower' },
      { label: 'Gyro vibration 30–75 Hz, pitch', unit: '°/s', values: col((_, i) => vib(i, 'vib_pitch')), digits: 2, better: 'lower' },
      { label: 'Dominant vibration, roll / pitch', text: entries.map((_, i) => { const m = per[i].qs.metrics; return !vibOk(i) ? 'gyro logged too slowly' : m.peak_roll || m.peak_pitch ? `${m.peak_roll?.toFixed(0) ?? '–'} / ${m.peak_pitch?.toFixed(0) ?? '–'} Hz` : null; }) },
      { label: 'Accelerometer vibration metric', unit: 'm/s²', values: col((_, i) => per[i].qs.metrics.accel_vib_metric), digits: 1, better: 'lower', hint: 'PX4 guidance: below 15 m/s² is acceptable, below 30 still flyable.' },
      { label: 'Accel Z above 30 Hz', unit: 'm/s²', values: col((_, i) => per[i].qs.metrics.accZ_vib), digits: 2, better: 'lower' },
    ] },
    { title: 'Control', rows: [
      { label: 'Oscillation 2–6 Hz, roll', unit: '°/s', values: col((_, i) => per[i].qs.metrics.osc_roll), digits: 2, better: 'lower', hint: 'Slow wobble in quiet hover: too much or too little gain, or wind.' },
      { label: 'Oscillation 2–6 Hz, pitch', unit: '°/s', values: col((_, i) => per[i].qs.metrics.osc_pitch), digits: 2, better: 'lower' },
      { label: 'Attitude error RMS, roll', unit: '°', values: col((_, i) => per[i].ae?.roll), digits: 2, better: 'lower' },
      { label: 'Attitude error RMS, pitch', unit: '°', values: col((_, i) => per[i].ae?.pitch), digits: 2, better: 'lower' },
      { label: 'Rate loop phase margin, roll', unit: '°', values: col((_, i) => per[i].mRoll?.pm), digits: 0, better: 'higher', hint: 'From the stick doublets of each flight (Rate loop page); empty when there are none.' },
      { label: 'Rate loop phase margin, pitch', unit: '°', values: col((_, i) => per[i].mPitch?.pm), digits: 0, better: 'higher' },
      { label: 'Rate loop gain margin, roll', unit: 'dB', values: col((_, i) => per[i].mRoll?.gm), digits: 1, better: 'higher' },
      { label: 'Rate loop gain margin, pitch', unit: 'dB', values: col((_, i) => per[i].mPitch?.gm), digits: 1, better: 'higher' },
      { label: 'Gyro filter delay at 10 Hz, P/I', unit: 'ms', values: col((_, i) => per[i].lag.msP), digits: 1 },
      { label: 'Gyro filter delay at 10 Hz, D', unit: 'ms', values: col((_, i) => per[i].lag.msD), digits: 1 },
    ] },
    { title: 'Thrust & motors', rows: [
      { label: 'Hover thrust', values: col((_, i) => per[i].ht?.meanHt), digits: 3 },
      { label: 'Hover thrust normalised on motor voltage', values: col((_, i) => per[i].ht?.meanNorm), digits: 3, hint: 'Hover thrust × motor battery voltage / reference voltage: comparable between flights with different battery charge.' },
      { label: 'Motor battery, mean in hover', unit: 'V', values: col((_, i) => (per[i].ht?.v ? per[i].ht!.v!.reduce((a, b) => a + b, 0) / per[i].ht!.v!.length : undefined)), digits: 1 },
      { label: 'Largest motor deviation from the mean', unit: '%', values: col((_, i) => (per[i].mi ? Math.max(...per[i].mi!.devPct.map(Math.abs)) : undefined)), digits: 0, better: 'lower' },
      { label: 'Motor saturation (airborne time)', unit: '%', values: col((_, i) => per[i].mi?.saturationPct), digits: 1, better: 'lower' },
      { label: 'Max tilt', unit: '°', values: col((_, i) => per[i].ts?.maxTilt), digits: 0 },
    ] },
    { title: 'System', rows: [
      { label: 'Logger dropouts', values: col((e) => e.log.dropouts.length), digits: 0, better: 'lower' },
      { label: 'Time lost in dropouts', unit: 'ms', values: col((e) => e.log.dropouts.reduce((s, d) => s + d.durationMs, 0)), digits: 0, better: 'lower' },
      { label: 'Controller topics logged at', unit: 'Hz', values: col((e) => loggedRate(e.log, 'vehicle_angular_velocity')), digits: 0 },
      { label: 'CPU load while armed', unit: '%', values: col((_, i) => per[i].lt.cpu?.mean), digits: 0, better: 'lower' },
    ] },
  ];
  // drop rows that are empty for every flight
  for (const g of groups) g.rows = g.rows.filter((r) => (r.values ?? r.text ?? []).some((v) => v !== null && v !== undefined && v !== '–'));
  const metrics: MetricsSpec = {
    kind: 'metrics', id: 'cmp-metrics', title: `${n} flight${n === 1 ? '' : 's'} · changes against ${names[ref]}`, flights: names, ref,
    groups: groups.filter((g) => g.rows.length),
    note: 'Green / red: better / worse than the reference flight by more than 5 %. Vibration and tracking are measured on quiet hover only.',
  };

  // ---- what changed: tuning parameters first
  const sets: ParamSet[] = entries.map((e, i) => ({ name: names[i], values: new Map(e.log.params), source: 'log' as const }));
  const diff = diffParams([...sets, ...paramSets], { includeMissing: true, ignorePrefixes: ['CAL_ACC', 'CAL_GYRO0', 'CAL_GYRO1', 'CAL_GYRO2', 'CAL_MAG', 'CAL_BARO', 'LND_FLIGHT_T', 'COM_FLIGHT_UUID', 'SYS_RESTART', 'SYS_AUTOSTART'] });
  const tuning = diff.filter((d) => TUNING.test(d.name));
  const other = diff.filter((d) => !TUNING.test(d.name));
  const setNames = [...names, ...paramSets.map((p) => p.name)];
  const changed: PlotSpec[] = [];
  if (n >= 2 || paramSets.length) {
    changed.push(tuning.length ? {
      kind: 'table', id: 'cmp-changed', title: `${tuning.length} tuning parameter${tuning.length === 1 ? '' : 's'} differ`,
      columns: ['Parameter', ...setNames, 'Description'],
      rows: tuning.map((d) => [d.name, ...d.values.map((v) => fmtParam(d.name, v)), PARAM_META[d.name]?.s ?? '']),
      note: other.length ? `${other.length} other parameters differ as well: see "All parameter differences" below.` : undefined,
    } : { kind: 'text', id: 'cmp-nochange', tone: 'info', text: `No filter, gain or motor parameter differs between these flights${other.length ? ` (${other.length} other parameters do: see below)` : ''}. Differences in the results come from the flights themselves (wind, payload, battery, manoeuvres).` });
  }

  // ---- overlays
  const plots: PlotSpec[] = [];
  for (const [ax, label] of [['roll', 'Roll'], ['pitch', 'Pitch']] as const) {
    const avail = per.map((p, i) => ({ i, s: ax === 'roll' ? p.qs.gyro?.s[0] : p.qs.gyro?.s[1] })).filter((x) => x.s);
    if (!avail.length) continue;
    const base = avail[0].s!.f;
    plots.push({
      kind: 'freq', id: `cmp-psd-${ax}`, title: `${label} gyro spectrum, quiet hover`, xLabel: 'Hz', yLabel: '(°/s)²/Hz', x: base, logY: true,
      series: avail.map(({ i, s }) => ({ label: names[i], y: Float32Array.from(interp(base, s!.f, s!.p).map((v, k) => (base[k] > s!.f[s!.f.length - 1] ? NaN : v))), color: i % 8, width: i === ref ? 2 : 1.5 })),
    } as FreqPlotSpec);
  }
  // hover thrust and motor battery voltage against time since takeoff
  const sinceTakeoff = (pick: (i: number) => { t: ArrayLike<number>; y: ArrayLike<number> } | undefined, id: string, title: string, yLabel: string) => {
    const tr = per.map((p, i) => ({ i, d: pick(i), t0: p.air[0]?.[0] })).filter((x) => x.d && x.t0 !== undefined && x.d.t.length > 3);
    if (!tr.length) return;
    const tmax = Math.max(...tr.map((x) => x.d!.t[x.d!.t.length - 1] - x.t0!));
    const grid = Float64Array.from({ length: Math.max(2, Math.ceil(tmax) + 1) }, (_, k) => k);
    plots.push({
      kind: 'freq', id, title, xLabel: 's since takeoff', yLabel, x: grid,
      series: tr.map(({ i, d, t0 }) => {
        const tt = Float64Array.from(d!.t, (v) => v - t0!);
        const y = interp(grid, tt, d!.y);
        return { label: names[i], y: Float32Array.from(y, (v, k) => (grid[k] < tt[0] || grid[k] > tt[tt.length - 1] ? NaN : v)), color: i % 8, width: i === ref ? 2 : 1.5 };
      }),
    } as FreqPlotSpec);
  };
  sinceTakeoff((i) => (per[i].ht ? { t: per[i].ht!.t, y: per[i].ht!.ht } : undefined), 'cmp-hover', 'Hover thrust since takeoff', 'thrust');
  sinceTakeoff((i) => {
    const mb = per[i].mb;
    const b = mb ? per[i].log.topic(mb.key) : undefined;
    return b ? { t: b.t, y: b.cols['voltage_v'] } : undefined;
  }, 'cmp-vbat', 'Motor battery voltage since takeoff', 'V');

  const sections: Section[] = [];
  if (changed.length) sections.push({ id: 'changed', title: 'What changed', description: 'Filter, gain, motor and logging parameters that differ between the flights (and the .params files you selected).', items: changed });
  sections.push({ id: 'results', title: 'Results', description: `Same measurements on every flight. Pick the reference flight above; the others show their change against it.`, items: [metrics] });
  if (plots.length) sections.push({ id: 'curves', title: 'Spectra and curves', description: 'Each flight in its own colour, the reference one thicker.', items: plots });
  sections.push({
    id: 'params', title: 'All parameter differences', collapsed: true,
    description: 'Every parameter that differs (calibration values and counters left out).',
    items: [{ kind: 'table', id: 'pdiff', title: `${diff.length} parameters differ`, columns: ['Parameter', ...setNames, 'Description'], rows: diff.map((d) => [d.name, ...d.values.map((v) => fmtParam(d.name, v)), d.desc]), searchable: true, maxHeight: 560 }],
  });
  return { id: 'compare', sections };
}

export type { MetricRow };
