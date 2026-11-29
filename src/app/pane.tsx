/** A scrollable content pane: its width (for the chart grid) and a remembered scroll position per log and page. */
import { createContext, useContext, useLayoutEffect, useState, RefObject } from 'react';

export const PaneContext = createContext<{ width: number }>({ width: 1600 });

/** Width of the pane the component is in (not of the window), so side-by-side panes lay out like narrow windows. */
export function usePaneWidth(): number {
  return useContext(PaneContext).width;
}

export function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

const positions = new Map<string, number>();

/**
 * Remember where each page of each log was scrolled to, and go back there when it is shown again. Pages are
 * computed asynchronously, so the position is restored as soon as the content is tall enough (or after a few
 * seconds at most); any user scroll during that time wins.
 */
export function useScrollMemory(ref: RefObject<HTMLElement | null>, key: string) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const target = positions.get(key) ?? 0;
    let restoring = target > 0;
    el.scrollTop = 0;
    const done = () => { restoring = false; };
    const tryRestore = () => {
      if (!restoring) return;
      if (el.scrollHeight - el.clientHeight >= target - 1) { el.scrollTop = target; done(); }
    };
    const onScroll = () => { if (!restoring) positions.set(key, el.scrollTop); };
    const ro = new ResizeObserver(tryRestore);
    for (const c of Array.from(el.children)) ro.observe(c);
    tryRestore();
    const timer = window.setTimeout(() => { if (restoring) { el.scrollTop = target; done(); } }, 5000);
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('wheel', done, { passive: true });
    el.addEventListener('pointerdown', done);
    el.addEventListener('keydown', done);
    return () => {
      ro.disconnect(); window.clearTimeout(timer);
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('wheel', done);
      el.removeEventListener('pointerdown', done);
      el.removeEventListener('keydown', done);
    };
  }, [ref, key]);
}

/** Forget the positions of a closed log. */
export function forgetScroll(logId: string) {
  for (const k of [...positions.keys()]) if (k.includes(`:${logId}:`)) positions.delete(k);
}
