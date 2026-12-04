/**
 * A tiny line chart of decisions per day. Decorative strokes, but the numbers are in
 * the accessible name, so a screen reader hears "Nov 26: 1, Nov 27: 0, …".
 */
const dayLabel = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const label = (day: string) => dayLabel.format(new Date(`${day}T00:00:00Z`));

export function Sparkline({ days }: { days: { day: string; created: number }[] }) {
  const first = days[0];
  const last = days.at(-1);
  if (!first || !last) return null;
  const width = 140;
  const height = 40;
  const pad = 4;
  const max = Math.max(1, ...days.map((day) => day.created));
  const step = (width - pad * 2) / Math.max(1, days.length - 1);
  const points = days.map((day, index) => ({
    key: day.day,
    x: pad + index * step,
    y: height - pad - (day.created / max) * (height - pad * 2),
  }));
  const line = points.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${pad},${height - pad} ${line} ${(width - pad).toFixed(1)},${height - pad}`;
  const summary = days.map((day) => `${label(day.day)}: ${day.created}`).join(', ');

  return (
    <figure className="mt-3">
      <svg
        role="img"
        aria-label={`Decisions created per day. ${summary}`}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="block h-10 w-full overflow-visible"
      >
        <polygon points={area} className="fill-accent-soft" />
        <polyline
          points={line}
          fill="none"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          className="stroke-accent-ink"
        />
        {points.map(({ key, x, y }) => (
          <circle key={key} cx={x} cy={y} r="2" className="fill-accent-ink" />
        ))}
      </svg>
      <figcaption
        aria-hidden="true"
        className="mt-1 flex justify-between text-caption text-muted tabular-nums"
      >
        <span>{label(first.day)}</span>
        <span>{label(last.day)}</span>
      </figcaption>
    </figure>
  );
}
