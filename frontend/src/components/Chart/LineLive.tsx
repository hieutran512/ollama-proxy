import { useMemo } from 'react';
import { Line } from 'react-chartjs-2';
import { ensureChartRegistered } from './chartSetup';

ensureChartRegistered();

export type LineLiveSeries = {
  label: string;
  color: string;
  fill?: boolean;
  data: Array<{ ts: number; value: number | null }>;
};

export type LineLiveProps = {
  series: LineLiveSeries[];
  height?: number;
  yMin?: number;
  yMax?: number;
  yLabel?: string;
};

export function LineLive(props: LineLiveProps): JSX.Element {
  const { series, height = 160, yMin, yMax, yLabel } = props;

  const labels = useMemo(() => {
    const longest = series.reduce<typeof series[number]['data']>(
      (acc, s) => (s.data.length > acc.length ? s.data : acc),
      [],
    );
    return longest.map((p) => new Date(p.ts).toLocaleTimeString());
  }, [series]);

  const datasets = useMemo(
    () =>
      series.map((s) => ({
        label: s.label,
        data: s.data.map((p) => p.value),
        borderColor: s.color,
        backgroundColor: s.fill === true ? `${s.color}33` : 'transparent',
        fill: s.fill === true,
        tension: 0.25,
        pointRadius: 0,
        borderWidth: 1.5,
        spanGaps: true,
      })),
    [series],
  );

  return (
    <div style={{ position: 'relative', height }}>
      <Line
        data={{ labels, datasets }}
        options={{
          animation: false,
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: { legend: { display: series.length > 1, labels: { color: '#8b949e' } }, tooltip: { enabled: true } },
          scales: {
            x: {
              ticks: { color: '#8b949e', maxTicksLimit: 6 },
              grid: { color: 'rgba(140,150,160,0.08)' },
            },
            y: {
              ...(yMin !== undefined ? { min: yMin } : {}),
              ...(yMax !== undefined ? { max: yMax } : {}),
              ticks: { color: '#8b949e' },
              grid: { color: 'rgba(140,150,160,0.08)' },
              ...(yLabel !== undefined
                ? { title: { display: true, text: yLabel, color: '#8b949e' } }
                : {}),
            },
          },
        }}
      />
    </div>
  );
}
