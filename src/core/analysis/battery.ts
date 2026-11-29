/**
 * The batteries logged by PX4 (battery_status, one instance per monitored battery: BAT1, BAT2, …) and what each
 * one powers.
 *
 * Vehicles differ: one pack for everything; an avionics/sensors battery on BAT1 and the motor pack on BAT2 (not
 * always connected or monitored); a monitored pack without current sensor. Voltage-based analyses of the
 * propulsion (hover thrust normalised on voltage, "minimum under load") need the battery that powers the motors,
 * current and energy need a current sensor.
 *
 * Detection, per battery, from the log itself:
 *  - a battery that powers the motors sags when the motors spin up: voltage drop at takeoff, and short-term
 *    (> 0.2 Hz) negative correlation between voltage and thrust while airborne;
 *  - with several batteries, the one with the clearest motor load is the motor battery, the others avionics;
 *  - current is measured when current_a is not stuck at zero while armed (90th percentile > 0.1 A).
 * Each role can be overridden (the UI remembers it per vehicle and battery number).
 */
import type { ULog } from '../ulog';
import { airborneIntervals, armedIntervals } from '../px4';
import { interp, median, butterworth, filtfilt, uniformGrid, minMax } from '../dsp';

export type BatteryRole = 'motors' | 'avionics';

export interface BatteryInfo {
  /** topic key (battery_status, battery_status_1, …) */
  key: string;
  /** battery number as in the parameters (BAT1, BAT2, …) */
  num: number;
  label: string;
  /** role used by the analyses (override, else detected, else assumed) */
  role: BatteryRole;
  detected?: BatteryRole;
  overridden: boolean;
  /** one sentence: why the detection says so */
  evidence: string;
  currentMeasured: boolean;
  cells: number;
  takeoffDropV?: number;
  corr?: number;
  /** strength of the motor-load evidence (higher = clearer), for choosing among several batteries */
  load: number;
}

type Detected = Omit<BatteryInfo, 'role' | 'overridden' | 'label'>;

const overrides = new WeakMap<ULog, Map<number, BatteryRole>>();
const cache = new WeakMap<ULog, Detected[]>();

/** Override what battery `num` powers (undefined = automatic). */
export function setBatteryRole(log: ULog, num: number, role: BatteryRole | undefined) {
  let m = overrides.get(log);
  if (!m) { m = new Map(); overrides.set(log, m); }
  if (role) m.set(num, role); else m.delete(num);
}

function batteryKeys(log: ULog): string[] {
  const out: string[] = [];
  for (let i = 0; i < 8; i++) { const k = i ? `battery_status_${i}` : 'battery_status'; if (log.has(k)) out.push(k); }
  return out;
}

function detectOne(log: ULog, key: string, inst: number): Detected | undefined {
  const b = log.topic(key);
  const V = b?.cols['voltage_v'];
  if (!b || !V || b.count < 5 || minMax(V)[1] < 1) return undefined;
  const P = log.params;
  const idCol = b.cols['id'];
  const num = idCol && idCol[0] > 0 ? idCol[0] : inst + 1;
  const cells = (P.get(`BAT${num}_N_CELLS`) ?? 0) || (b.cols['cell_count'] ? minMax(b.cols['cell_count'])[1] : 0) || Math.max(1, Math.round(median(Array.from(V).filter((v) => v > 1)) / 3.9));
  const arms = armedIntervals(log);
  const I = b.cols['current_a'];
  let currentMeasured = false;
  if (I) {
    const armed: number[] = [];
    for (let i = 0; i < b.count; i++) if (arms.some(([a, c]) => b.t[i] >= a && b.t[i] <= c)) armed.push(Math.abs(I[i]));
    if (armed.length >= 3) { armed.sort((x, y) => x - y); currentMeasured = armed[Math.floor(armed.length * 0.9)] > 0.1; }
  }
  const air = airborneIntervals(log);
  const medIn = (a: number, c: number) => {
    const v: number[] = [];
    for (let i = 0; i < b.count; i++) if (b.t[i] >= a && b.t[i] < c && V[i] > 1) v.push(V[i]);
    return v.length >= 2 ? median(v) : NaN;
  };
  let drop: number | undefined;
  for (const [a] of air) {
    const d = medIn(a - 2.5, a - 0.2) - medIn(a + 1, a + 3.5);
    if (Number.isFinite(d)) { drop = d; break; }
  }
  let corr: number | undefined;
  const vt = log.topic('vehicle_thrust_setpoint');
  const fsB = b.count / Math.max(1, b.t[b.count - 1] - b.t[0]);
  if (vt && fsB >= 1) {
    const fs = 10;
    let sxy = 0, sxx = 0, syy = 0;
    for (const [a, c] of air) {
      if (c - a < 15) continue;
      const g = uniformGrid(a + 3, c - 2, fs);
      const v = interp(g, b.t, V);
      const th = interp(g, vt.t, vt.cols['xyz[2]']).map((x) => -x);
      const hp = butterworth(2, Math.min(0.2, fsB / 4), fs, 'high');
      const vh = filtfilt(hp, v), thh = filtfilt(hp, th);
      for (let i = 0; i < vh.length; i++) { sxy += vh[i] * thh[i]; sxx += thh[i] ** 2; syy += vh[i] ** 2; }
    }
    if (sxx > 0 && syy > 0) corr = sxy / Math.sqrt(sxx * syy);
  }
  const perCell = drop !== undefined ? drop / cells : undefined;
  let detected: BatteryRole | undefined;
  if ((perCell !== undefined && perCell >= 0.03) || (corr !== undefined && corr <= -0.3)) detected = 'motors';
  else if ((perCell === undefined || perCell < 0.012) && (corr === undefined || Math.abs(corr) < 0.15) && (perCell !== undefined || corr !== undefined)) detected = 'avionics';
  const parts: string[] = [];
  if (perCell !== undefined) parts.push(`the voltage drops ${drop!.toFixed(2)} V (${(perCell * 1000).toFixed(0)} mV per cell) at takeoff`);
  if (corr !== undefined) parts.push(`${corr <= -0.3 ? 'dips' : Math.abs(corr) < 0.15 ? 'does not move' : 'moves a little'} when the thrust rises (correlation ${corr.toFixed(2)})`);
  const evidence = parts.length
    ? `${parts.join(' and ')}: ${detected === 'motors' ? 'loaded by the motors' : detected === 'avionics' ? 'not loaded by the motors' : 'not conclusive'}.`
    : 'No takeoff with data from this battery: its role cannot be detected.';
  const load = Math.max(perCell !== undefined ? perCell / 0.03 : 0, corr !== undefined ? -corr / 0.3 : 0);
  return { key, num, detected, evidence, currentMeasured, cells, takeoffDropV: drop, corr, load };
}

function detected(log: ULog): Detected[] {
  let d = cache.get(log);
  if (!d) {
    d = batteryKeys(log).map((k, i) => detectOne(log, k, i)).filter((x): x is Detected => !!x).sort((a, b) => a.num - b.num);
    cache.set(log, d);
  }
  return d;
}

/** Every monitored battery with the role the analyses use. */
export function batteries(log: ULog): BatteryInfo[] {
  const d = detected(log);
  const o = overrides.get(log);
  // with several batteries and no clear detection, the one with the strongest motor load powers the motors
  const strongest = d.length > 1 ? d.reduce((a, b) => (b.load > a.load ? b : a)) : undefined;
  return d.map((x) => {
    const ov = o?.get(x.num);
    const assumed: BatteryRole = x.detected ?? (d.length === 1 || x === strongest ? 'motors' : 'avionics');
    const role = ov ?? assumed;
    return { ...x, label: `BAT${x.num}`, role, overridden: ov !== undefined };
  });
}

/** The battery that powers the motors, if one is logged. */
export function motorBattery(log: ULog): BatteryInfo | undefined {
  return batteries(log).find((b) => b.role === 'motors');
}

export function roleText(role: BatteryRole): string {
  return role === 'motors' ? 'motors' : 'avionics & sensors';
}
