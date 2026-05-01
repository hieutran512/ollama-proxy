export type GaugeBarProps = {
  label: string;
  value: number | null;
  max: number;
  unit?: string;
  warnAt?: number;
  dangerAt?: number;
  /** Short hint shown under the gauge when value is null (e.g. 'no sensor driver'). */
  missingHint?: string;
};

export function GaugeBar(props: GaugeBarProps): JSX.Element {
  const { label, value, max, unit = '', warnAt, dangerAt, missingHint } = props;
  const ratio = value !== null && max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const cls =
    dangerAt !== undefined && value !== null && value >= dangerAt
      ? 'danger'
      : warnAt !== undefined && value !== null && value >= warnAt
      ? 'warn'
      : '';
  const showHint = value === null && missingHint !== undefined;

  return (
    <div className="stat" style={{ minWidth: 180 }}>
      <span className="label">{label}</span>
      <span className="value">
        {value !== null ? value.toFixed(value >= 100 ? 0 : 1) : '—'}
        <span className="muted" style={{ fontSize: 12, marginLeft: 4 }}>
          {unit}
        </span>
      </span>
      {showHint ? (
        <span className="muted" style={{ fontSize: 11, marginTop: 6 }}>
          {missingHint}
        </span>
      ) : (
        <div className="bar" style={{ marginTop: 6 }}>
          <div className={`bar-fill ${cls}`} style={{ width: `${ratio * 100}%` }} />
        </div>
      )}
    </div>
  );
}
