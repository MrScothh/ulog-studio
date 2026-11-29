import { useEffect, useState } from 'react';
import { Spinner, MessageBar, MessageBarBody, makeStyles, tokens, Dropdown, Option, Caption1, Body1Strong, Subtitle2 } from '@fluentui/react-components';
import type { PageSpec, LogSummary, BatterySummary } from '../core/types';
import { getPage, PageKey, setBatteryRole, BatteryRole } from '../app/store';
import { PageView } from '../components/Sections';

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', gap: '20px' },
  panel: {
    display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px 14px',
    border: `1px solid ${tokens.colorNeutralStroke2}`, borderRadius: tokens.borderRadiusLarge, backgroundColor: tokens.colorNeutralBackground1,
  },
  rows: { display: 'flex', flexDirection: 'column', gap: '10px' },
  row: { display: 'flex', flexDirection: 'column', gap: '4px' },
  rowHead: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' },
  hint: { color: tokens.colorNeutralForeground3 },
});

const ROLE_TEXT: Record<BatteryRole, string> = { motors: 'Powers the motors', avionics: 'Avionics & sensors only' };

/** What each monitored battery powers: detected from the log, can be set by hand (remembered per vehicle). */
function BatteryRoles({ log }: { log: LogSummary }) {
  const s = useStyles();
  const [busy, setBusy] = useState<number | null>(null);
  if (!log.batteries.length) return null;
  const choose = async (b: BatterySummary, v: string) => {
    setBusy(b.num);
    try { await setBatteryRole(log.id, b.num, v === 'auto' ? null : (v as BatteryRole)); } finally { setBusy(null); }
  };
  return (
    <div className={s.panel}>
      <Subtitle2>What each battery powers</Subtitle2>
      <div className={s.rows}>
        {log.batteries.map((b) => {
          const autoText = `Automatic: ${b.detected ? ROLE_TEXT[b.detected].toLowerCase() : `assumed ${b.role === 'motors' ? 'motors' : 'avionics & sensors'}`}`;
          const value = b.overridden ? b.role : 'auto';
          return (
            <div key={b.num} className={s.row}>
              <div className={s.rowHead}>
                <Body1Strong style={{ minWidth: 40 }}>{b.label}</Body1Strong>
                <Dropdown size="small" aria-label={`What ${b.label} powers`} disabled={busy !== null} value={value === 'auto' ? autoText : ROLE_TEXT[b.role]} selectedOptions={[value]} style={{ minWidth: 280, maxWidth: 360 }}
                  onOptionSelect={(_, d) => { if (d.optionValue && d.optionValue !== value) void choose(b, d.optionValue); }}>
                  <Option value="auto" text={autoText}>{autoText}</Option>
                  <Option value="motors" text={ROLE_TEXT.motors}>{ROLE_TEXT.motors}</Option>
                  <Option value="avionics" text={ROLE_TEXT.avionics}>{ROLE_TEXT.avionics}</Option>
                </Dropdown>
              </div>
              <Caption1 className={s.hint}>{busy === b.num ? 'Updating…' : `Log data: ${b.evidence}${b.currentMeasured ? '' : ' Current not measured.'}`}</Caption1>
            </div>
          );
        })}
      </div>
      <Caption1 className={s.hint}>The battery that powers the motors is used for the propulsion analyses (hover thrust normalised on voltage, minimum under load). Choices are remembered for this vehicle and apply to its other logs; a battery missing from a log (for example BAT2 not connected) is simply ignored.</Caption1>
    </div>
  );
}

export function StandardPage({ log, page }: { log: LogSummary; page: PageKey }) {
  const s = useStyles();
  const [spec, setSpec] = useState<PageSpec | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const roles = log.batteries.map((b) => `${b.num}${b.role}`).join();
  useEffect(() => {
    let alive = true;
    setSpec(null); setErr(null);
    getPage(log.id, page).then((p) => alive && setSpec(p)).catch((e) => alive && setErr(String(e?.message ?? e)));
    return () => { alive = false; };
  }, [log.id, page, roles]);
  if (err) return <MessageBar intent="error"><MessageBarBody>Analysis failed: {err}</MessageBarBody></MessageBar>;
  return (
    <div className={s.root}>
      {page === 'power' && <BatteryRoles log={log} />}
      {spec ? <PageView page={spec} /> : <Spinner label="Analysing…" style={{ marginTop: 48 }} />}
    </div>
  );
}
