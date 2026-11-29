import { useEffect, useRef, useState } from 'react';
import { makeStyles, tokens, Checkbox, Button, Spinner, Subtitle2, Caption1, Switch, MessageBar, MessageBarBody, Badge, Body1Strong, mergeClasses } from '@fluentui/react-components';
import type { PageSpec, LogSummary } from '../core/types';
import { useChartCtx } from '../charts/ChartContext';
import { seriesColor } from '../charts/theme';
import { useStore } from '../app/store';
import { engine } from '../app/engineClient';
import { PageView } from '../components/Sections';

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', gap: '20px' },
  panel: { display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px 14px', border: `1px solid ${tokens.colorNeutralStroke2}`, borderRadius: tokens.borderRadiusLarge, backgroundColor: tokens.colorNeutralBackground1 },
  list: { display: 'flex', flexWrap: 'wrap', gap: '2px 18px' },
  actions: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' },
  hint: { color: tokens.colorNeutralForeground3 },
  panelHead: { display: 'flex', alignItems: 'center', gap: '12px', minHeight: '24px' },
  cards: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '8px' },
  card: {
    display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 10px 6px 4px', borderRadius: tokens.borderRadiusMedium,
    border: `1px solid ${tokens.colorNeutralStroke2}`, backgroundColor: tokens.colorNeutralBackground2, minWidth: 0,
  },
  cardOn: { backgroundColor: tokens.colorNeutralBackground1, border: `1px solid ${tokens.colorNeutralStroke1}` },
  cardRef: { border: `1px solid ${tokens.colorBrandStroke1}` },
  cardText: { display: 'flex', flexDirection: 'column', minWidth: 0, flexGrow: 1 },
  meta: { color: tokens.colorNeutralForeground3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  swatch: { width: '12px', height: '12px', borderRadius: '3px', flexShrink: 0, border: '2px solid' },
});

function Selector({ sel, setSel, includeFiles }: { sel: Set<string>; setSel: (s: Set<string>) => void; includeFiles: boolean }) {
  const s = useStyles();
  const logs = useStore((x) => x.logs);
  const files = useStore((x) => x.paramFiles);
  const toggle = (k: string, v: boolean) => { const n = new Set(sel); if (v) n.add(k); else n.delete(k); setSel(n); };
  return (
    <>
      <div className={s.list}>
        {logs.map((l) => <Checkbox key={l.id} label={`${l.fileName}${l.utcStart ? ` (${new Date(l.utcStart).toLocaleString()})` : ''}`} checked={sel.has(l.id)} onChange={(_, d) => toggle(l.id, !!d.checked)} />)}
      </div>
      {includeFiles && (files.length ? (
        <div className={s.list}>
          {files.map((f) => <Checkbox key={f.name} label={`${f.name} (${f.count} params)`} checked={sel.has(`file:${f.name}`)} onChange={(_, d) => toggle(`file:${f.name}`, !!d.checked)} />)}
        </div>
      ) : <Caption1 className={s.hint}>Drop QGroundControl .params files anywhere in the window to compare them too.</Caption1>)}
    </>
  );
}

/** A flight as a selectable card: colour (same as in the charts), name, date, duration, firmware, reference choice. */
function FlightCard({ log, index, on, isRef, onToggle, onRef }: { log: LogSummary; index: number; on: boolean; isRef: boolean; onToggle: (v: boolean) => void; onRef: () => void }) {
  const s = useStyles();
  const { theme } = useChartCtx();
  const air = log.airborne.reduce((t, [a0, b0]) => t + b0 - a0, 0);
  return (
    <div className={mergeClasses(s.card, on && s.cardOn, isRef && on && s.cardRef)}>
      <Checkbox checked={on} onChange={(_, d) => onToggle(!!d.checked)} aria-label={`Compare ${log.fileName}`} />
      <span className={s.swatch} style={{ backgroundColor: on ? seriesColor(theme, index % 8) : 'transparent', borderColor: seriesColor(theme, index % 8) }} />
      <div className={s.cardText}>
        <Body1Strong title={log.fileName}>{shortName(log.fileName)}</Body1Strong>
        <Caption1 className={s.meta}>{log.utcStart ? new Date(log.utcStart).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'no date'}</Caption1>
        <Caption1 className={s.meta}>{fmtDuration(air)} airborne · {log.swVersion ?? '?'}</Caption1>
      </div>
      {on && (isRef ? <Badge appearance="tint" color="brand">Reference</Badge>
        : <Button size="small" appearance="subtle" onClick={onRef} style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>Set as reference</Button>)}
    </div>
  );
}

const shortName = (f: string) => { const n = f.replace(/\.ulg$/i, ''); return n.match(/^(log_\d+)[_-]/)?.[1] ?? n; };
const fmtDuration = (t: number) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`;

export function ComparePage() {
  const s = useStyles();
  const logs = useStore((x) => x.logs);
  const files = useStore((x) => x.paramFiles);
  const [sel, setSel] = useState<Set<string>>(new Set(logs.map((l) => l.id)));
  const [selFiles, setSelFiles] = useState<Set<string>>(new Set());
  const [refId, setRefId] = useState<string | undefined>(logs[0]?.id);
  const [page, setPage] = useState<PageSpec | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const req = useRef(0);
  // newly opened logs join the comparison
  useEffect(() => { setSel((old) => new Set([...[...old].filter((k) => logs.some((l) => l.id === k)), ...logs.filter((l) => !old.has(l.id)).map((l) => l.id)])); }, [logs]);
  const chosen = logs.filter((l) => sel.has(l.id));
  const ref = chosen.find((l) => l.id === refId) ?? chosen[0];
  useEffect(() => {
    if (!chosen.length) { setPage(null); return; }
    const id = ++req.current;
    setBusy(true); setErr(null);
    const h = setTimeout(() => {
      engine().compare(chosen.map((l) => l.id), [...selFiles], Math.max(0, chosen.indexOf(ref!)))
        .then((p) => { if (id === req.current) { setPage(p); setBusy(false); } })
        .catch((e) => { if (id === req.current) { setErr(String((e as Error).message ?? e)); setBusy(false); } });
    }, 150);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen.map((l) => l.id).join(), ref?.id, [...selFiles].join()]);
  const toggle = (id: string, v: boolean) => { const n = new Set(sel); if (v) n.add(id); else n.delete(id); setSel(n); };
  const toggleFile = (name: string, v: boolean) => { const n = new Set(selFiles); if (v) n.add(name); else n.delete(name); setSelFiles(n); };
  return (
    <div className={s.root}>
      <div className={s.panel}>
        <div className={s.panelHead}>
          <Subtitle2>Flights</Subtitle2>
          {busy && <Spinner size="tiny" label="Analysing…" />}
        </div>
        {logs.length < 2 && <Caption1 className={s.hint}>Open two or more .ulg files (drag & drop them together) to compare flights. With a single log you still get its summary below.</Caption1>}
        <div className={s.cards}>
          {logs.map((l, i) => <FlightCard key={l.id} log={l} index={chosen.indexOf(l) >= 0 ? chosen.indexOf(l) : i} on={sel.has(l.id)} isRef={ref?.id === l.id} onToggle={(v) => toggle(l.id, v)} onRef={() => setRefId(l.id)} />)}
        </div>
        {files.length > 0 && (
          <div className={s.list}>
            <Caption1 className={s.hint}>Also compare parameters with:</Caption1>
            {files.map((f) => <Checkbox key={f.name} label={`${f.name} (${f.count} params)`} checked={selFiles.has(f.name)} onChange={(_, d) => toggleFile(f.name, !!d.checked)} />)}
          </div>
        )}
      </div>
      {err && <MessageBar intent="error"><MessageBarBody>{err}</MessageBarBody></MessageBar>}
      {page && <PageView page={page} />}
    </div>
  );
}

export function ParamDiffPage() {
  const s = useStyles();
  const logs = useStore((x) => x.logs);
  const files = useStore((x) => x.paramFiles);
  const [sel, setSel] = useState<Set<string>>(new Set([...logs.map((l) => l.id), ...files.map((f) => `file:${f.name}`)]));
  const [missing, setMissing] = useState(false);
  const [page, setPage] = useState<PageSpec | null>(null);
  useEffect(() => { setSel((old) => new Set([...old, ...files.map((f) => `file:${f.name}`)])); }, [files]);
  useEffect(() => {
    const ordered = [...logs.map((l) => l.id), ...files.map((f) => `file:${f.name}`)].filter((k) => sel.has(k));
    if (ordered.length < 2) { setPage(null); return; }
    void engine().paramDiff(ordered, missing).then(setPage);
  }, [sel, missing, logs, files]);
  return (
    <div className={s.root}>
      <div className={s.panel}>
        <Subtitle2>Parameter sets</Subtitle2>
        <Selector sel={sel} setSel={setSel} includeFiles />
        <Switch checked={missing} onChange={(_, d) => setMissing(d.checked)} label="Include parameters missing from some sets" />
      </div>
      {page ? <PageView page={page} /> : <Caption1 className={s.hint}>Select at least two logs or .params files.</Caption1>}
    </div>
  );
}
