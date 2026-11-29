/** Shared time range (zoom) per log, so every time plot zooms together. */
import { useSyncExternalStore } from 'react';

type Range = [number, number] | null;
const ranges = new Map<string, Range>();
const listeners = new Map<string, Set<() => void>>();

export const timeSync = {
  get(logId: string): Range { return ranges.get(logId) ?? null; },
  set(logId: string, r: Range) {
    const cur = ranges.get(logId) ?? null;
    if (cur === r || (cur && r && Math.abs(cur[0] - r[0]) < 1e-9 && Math.abs(cur[1] - r[1]) < 1e-9)) return;
    ranges.set(logId, r);
    listeners.get(logId)?.forEach((l) => l());
  },
  subscribe(logId: string, l: () => void) {
    let s = listeners.get(logId);
    if (!s) { s = new Set(); listeners.set(logId, s); }
    s.add(l);
    return () => { s!.delete(l); };
  },
};

export function useTimeRange(logId: string): Range {
  return useSyncExternalStore((l) => timeSync.subscribe(logId, l), () => timeSync.get(logId));
}

/** Cursor position (seconds) shared by the plots, map, top view, replay and timeline of one log. */
interface Cursor { t: number | null; src: 'plot' | 'ext'; listeners: Set<() => void> }
const cursors = new Map<string, Cursor>();
const cur = (logId: string): Cursor => {
  let c = cursors.get(logId);
  if (!c) { c = { t: null, src: 'plot', listeners: new Set() }; cursors.set(logId, c); }
  return c;
};
export const cursorSync = {
  get: (logId: string) => cur(logId).t,
  /** 'plot' = set by a uPlot chart (charts sync natively); 'ext' = map, XY view or timeline (charts follow). */
  source: (logId: string) => cur(logId).src,
  set(logId: string, t: number | null, src: 'plot' | 'ext' = 'plot') {
    const c = cur(logId);
    if (t !== c.t || src !== c.src) { c.t = t; c.src = src; c.listeners.forEach((l) => l()); }
  },
  subscribe(logId: string, l: () => void) { const c = cur(logId); c.listeners.add(l); return () => { c.listeners.delete(l); }; },
};
export function useCursorT(logId: string): number | null {
  return useSyncExternalStore((l) => cursorSync.subscribe(logId, l), () => cursorSync.get(logId));
}
