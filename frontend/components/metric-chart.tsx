"use client";

import React, { useMemo, useRef, useState } from "react";

export type ChartSeries = {
  label: string;
  color: string;
  values: (number | null)[];
  /** Fill the area under the line. */
  area?: boolean;
  dashed?: boolean;
};

type Props = {
  title: string;
  times: Date[];
  series: ChartSeries[];
  format: (v: number) => string;
  /** Fixed max (e.g. 100 for percentages); otherwise derived from data. */
  max?: number;
  /** Horizontal reference line, e.g. core count for load. */
  baseline?: { value: number; label: string };
  longRange?: boolean;
  loading?: boolean;
  height?: number;
};

const W = 640;
const PAD = { l: 52, r: 12, t: 12, b: 26 };

function fmtTime(d: Date, long: boolean) {
  return long
    ? d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
    : d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

/** Lightweight dependency-free SVG line/area chart with hover crosshair. */
export function MetricChart({ title, times, series: allSeries, format, max, baseline, longRange = false, loading, height = 200 }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  // Legend toggles; at least one series always stays visible.
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const series = useMemo(() => allSeries.filter((s) => !hidden.has(s.label)), [allSeries, hidden]);
  const toggle = (label: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else if (allSeries.length - next.size > 1) next.add(label);
      return next;
    });
  const svgRef = useRef<SVGSVGElement>(null);
  const H = height;
  const innerW = W - PAD.l - PAD.r;
  const innerH = H - PAD.t - PAD.b;

  const yMax = useMemo(() => {
    if (max !== undefined) return max;
    let m = baseline?.value ?? 0;
    for (const s of series) for (const v of s.values) if (v !== null && v > m) m = v;
    return m > 0 ? m * 1.1 : 1;
  }, [series, max, baseline]);

  const anyData = allSeries.some((s) => s.values.some((v) => v !== null));
  const hasData = series.some((s) => s.values.some((v) => v !== null));
  const n = times.length;
  const x = (i: number) => PAD.l + (n <= 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const y = (v: number) => PAD.t + innerH - (Math.min(v, yMax) / yMax) * innerH;

  const paths = series.map((s) => {
    let d = "";
    let area = "";
    let segStart = -1;
    s.values.forEach((v, i) => {
      if (v === null) {
        if (segStart >= 0 && s.area) area += `L${x(i - 1)},${PAD.t + innerH}Z`;
        segStart = -1;
        return;
      }
      if (segStart < 0) {
        d += `M${x(i)},${y(v)}`;
        if (s.area) area += `M${x(i)},${PAD.t + innerH}L${x(i)},${y(v)}`;
        segStart = i;
      } else {
        d += `L${x(i)},${y(v)}`;
        if (s.area) area += `L${x(i)},${y(v)}`;
      }
    });
    if (segStart >= 0 && s.area) area += `L${x(n - 1)},${PAD.t + innerH}Z`;
    return { d, area };
  });

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || n === 0) return;
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.round(((px - PAD.l) / innerW) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * yMax);
  const xTicks = n > 1 ? [0, Math.floor((n - 1) / 2), n - 1] : n === 1 ? [0] : [];

  return (
    <div className="card chart-card">
      <div className="chart-head">
        <h3 className="chart-title">{title}</h3>
        <div className="chart-legend">
          {allSeries.map((s) => {
            const off = hidden.has(s.label);
            return (
              <button
                type="button"
                key={s.label}
                onClick={() => toggle(s.label)}
                aria-pressed={!off}
                title={off ? `Show ${s.label}` : `Hide ${s.label}`}
                style={{ background: "none", border: 0, padding: 0, font: "inherit", color: "inherit", cursor: "pointer", opacity: off ? 0.4 : 1, textDecoration: off ? "line-through" : undefined }}
              >
                <i style={{ background: s.color }} />
                {s.label}
              </button>
            );
          })}
        </div>
      </div>
      {loading ? (
        <div className="chart-skeleton" style={{ height: H }} />
      ) : !hasData ? (
        <div className="chart-empty muted" style={{ height: H }}>
          {anyData
            ? "The visible series have no data in this range. Turn other series back on in the legend."
            : "No telemetry retained for this time range yet. Data appears once the agent reports; long ranges show 5-minute rollups."}
        </div>
      ) : (
        <div className="chart-wrap">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            className="chart-svg"
            style={{ height: H }}
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={() => setHover(null)}
            role="img"
            aria-label={`${title} chart`}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="chart-grid" />
                <text x={PAD.l - 6} y={y(t) + 3} textAnchor="end" className="chart-axis">
                  {format(t)}
                </text>
              </g>
            ))}
            {xTicks.map((i) => (
              <text key={i} x={x(i)} y={H - 8} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} className="chart-axis">
                {fmtTime(times[i], longRange)}
              </text>
            ))}
            {baseline && (
              <line x1={PAD.l} x2={W - PAD.r} y1={y(baseline.value)} y2={y(baseline.value)} className="chart-baseline" />
            )}
            {series.map((s, i) =>
              s.area ? <path key={`a${s.label}`} d={paths[i].area} fill={s.color} opacity={0.14} /> : null,
            )}
            {series.map((s, i) => (
              <path
                key={s.label}
                d={paths[i].d}
                fill="none"
                stroke={s.color}
                strokeWidth={1.8}
                strokeDasharray={s.dashed ? "4 3" : undefined}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {hover !== null && (
              <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={PAD.t + innerH} className="chart-cross" />
            )}
          </svg>
          {hover !== null && times[hover] && (
            <div className="chart-tip" style={{ left: `${(x(hover) / W) * 100}%`, transform: `translateX(${hover > n / 2 ? "-105%" : "5%"})` }}>
              <div className="muted">{fmtTime(times[hover], true)}</div>
              {series.map((s) => (
                <div key={s.label}>
                  <i style={{ background: s.color }} />
                  {s.label}: <b>{s.values[hover] === null ? "—" : format(s.values[hover] as number)}</b>
                </div>
              ))}
              {baseline && (
                <div className="muted">
                  {baseline.label}: {format(baseline.value)}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
