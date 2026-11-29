import { fmt, niceTicks, truncate, useTooltip, useWidth, ChartPlaceholder, Tooltip, SERIES } from './primitives.jsx';

/**
 * Milestone strips — the Spousal step-by-step charts. One row per group: a
 * track from submission to the group's median approval, with a dot at the
 * median day each milestone is reached. The exported report draws the same
 * thing (server/src/report/charts.js, milestoneStrip).
 *
 * data: [{ label, end, endCount, points: [{ id, label, slot, value, count }] }]
 *
 * Milestones are measured from submission rather than stacked end to end,
 * because IRCC runs several of them at once; a dot can sit before the one
 * listed ahead of it.
 */
export default function MilestoneStripChart({ data, gutter = 150, band = 28 }) {
  const [ref, width] = useWidth();
  const { tip, show, hide } = useTooltip();

  if (!data.length) {
    return (
      <div className="chart-wrap" ref={ref}>
        <p className="empty-note">No group has enough approved cases for this selection.</p>
      </div>
    );
  }
  if (!width) return <ChartPlaceholder innerRef={ref} height={data.length * band + 32} />;

  const padTop = 6;
  const plotH = data.length * band;
  const h = plotH + padTop + 24;
  const g = Math.max(48, Math.min(gutter, width * 0.38));
  const plotW = Math.max(60, width - g - 96);
  const all = data.flatMap((d) => [d.end, ...d.points.map((p) => p.value)]).filter((v) => v != null);
  const { ticks, max } = niceTicks(Math.max(0, ...all));
  const sx = (v) => g + (max ? (v / max) * plotW : 0);

  const tipAt = (e, title, value, sub) => {
    const r = e.currentTarget.ownerSVGElement.getBoundingClientRect();
    show(e.clientX - r.left, e.clientY - r.top, title, value, sub);
  };

  return (
    <div className="chart-wrap" ref={ref}>
      <svg className="chart" width={width} height={h} role="img">
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={sx(t)}
              x2={sx(t)}
              y1={padTop}
              y2={padTop + plotH}
              stroke={t === 0 ? 'var(--baseline)' : 'var(--gridline)'}
              strokeWidth="1"
            />
            <text className="axis-label" x={sx(t)} y={padTop + plotH + 15} textAnchor="middle">
              {fmt(t)}
            </text>
          </g>
        ))}

        {data.map((d, i) => {
          const cy = padTop + i * band + band / 2;
          const end = d.end ?? 0;
          return (
            <g key={d.label}>
              <text className="cat-label" x={g - 10} y={cy + 4} textAnchor="end">
                {truncate(d.label, Math.max(6, Math.floor(g / 7)))}
                <title>{d.label}</title>
              </text>
              <line x1={sx(0)} x2={sx(end)} y1={cy} y2={cy} stroke="var(--baseline)" strokeWidth="2" />
              {d.points
                .filter((p) => p.value != null)
                .map((p) => (
                  <circle
                    key={p.id}
                    className="hit-seg"
                    cx={sx(p.value)}
                    cy={cy}
                    r="5"
                    fill={SERIES[p.slot]}
                    stroke="var(--surface-1)"
                    strokeWidth="1.5"
                    onMouseMove={(e) => tipAt(e, `${d.label} · ${p.label}`, `${fmt(Math.round(p.value))} days from submission`, `${fmt(p.count)} cases`)}
                    onMouseLeave={hide}
                  />
                ))}
              <rect
                className="hit-seg"
                x={sx(end) - 2}
                y={cy - 8}
                width="4"
                height="16"
                rx="1"
                fill="var(--text-primary)"
                onMouseMove={(e) => tipAt(e, `${d.label} · Approval`, `${fmt(Math.round(end))} days from submission`, `${fmt(d.endCount)} approved cases`)}
                onMouseLeave={hide}
              />
              {/* Right of the furthest mark, so a late dot never covers the label. */}
              <text className="value-label" x={sx(Math.max(end, ...d.points.map((p) => p.value ?? 0))) + 10} y={cy + 4}>
                {fmt(Math.round(end))}d · {fmt(d.endCount)}
              </text>
            </g>
          );
        })}
      </svg>
      <Tooltip tip={tip} />
    </div>
  );
}
