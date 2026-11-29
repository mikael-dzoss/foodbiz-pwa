import { formatCalendarDate, formatMoney, type SupportedLocale, type TrendPoint } from "@/domain";

export interface TrendChartProps {
  points: readonly TrendPoint[];
  locale: SupportedLocale;
  ariaLabel: string;
  series: { revenue: string; costs: string; profit: string; legend: string };
}

const WIDTH = 320;
const HEIGHT = 170;
const PAD = { left: 8, right: 8, top: 10, bottom: 22 };
const KEYS = ["revenue", "costs", "profit"] as const;
type SeriesKey = (typeof KEYS)[number];

/** Colour comes from tokens; the dash pattern keeps the series apart without relying on colour. */
const STYLE: Record<SeriesKey, { stroke: string; fill: string; dash?: string }> = {
  revenue: { stroke: "stroke-primary", fill: "fill-primary" },
  costs: { stroke: "stroke-warning", fill: "fill-warning", dash: "5 3" },
  profit: { stroke: "stroke-info", fill: "fill-info", dash: "1.5 3" },
};

/**
 * Dependency-free SVG line chart of revenue, costs and profit. It is decorative to assistive tech
 * (`role="img"` with a summary label): the same numbers are in the data table next to it.
 */
export function TrendChart({ points, locale, ariaLabel, series }: TrendChartProps) {
  const values = points.flatMap((p) => KEYS.map((k) => p[k]));
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const span = max - min || 1;
  const innerW = WIDTH - PAD.left - PAD.right;
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) =>
    PAD.left + (points.length > 1 ? (i / (points.length - 1)) * innerW : innerW / 2);
  const y = (v: number) => PAD.top + ((max - v) / span) * innerH;
  const labelAt = [0, Math.floor((points.length - 1) / 2), points.length - 1].filter(
    (i, n, all) => all.indexOf(i) === n,
  );
  const dense = points.length > 14;

  return (
    <div className="mx-auto max-w-md" data-testid="trend-chart">
      <ul
        aria-label={series.legend}
        className="text-muted-foreground mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs"
      >
        {KEYS.map((key) => (
          <li key={key} className="flex items-center gap-1.5" data-testid={`legend-${key}`}>
            <svg width="22" height="6" aria-hidden="true">
              <line
                x1="0"
                y1="3"
                x2="22"
                y2="3"
                strokeWidth="2.5"
                strokeDasharray={STYLE[key].dash}
                className={STYLE[key].stroke}
              />
            </svg>
            {series[key]}
          </li>
        ))}
      </ul>
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-auto w-full"
      >
        {/* Zero line, and the top of the scale */}
        <line
          x1={PAD.left}
          x2={WIDTH - PAD.right}
          y1={y(0)}
          y2={y(0)}
          className="stroke-border"
          strokeWidth="1"
        />
        {max > 0 && (
          <>
            <line
              x1={PAD.left}
              x2={WIDTH - PAD.right}
              y1={y(max)}
              y2={y(max)}
              className="stroke-border"
              strokeDasharray="2 4"
              strokeWidth="1"
            />
            <text x={PAD.left} y={y(max) - 2} className="fill-muted-foreground text-caption">
              {formatMoney(max, locale)}
            </text>
          </>
        )}
        {KEYS.map((key) => (
          <g key={key}>
            <polyline
              fill="none"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              strokeDasharray={STYLE[key].dash}
              className={STYLE[key].stroke}
              points={points.map((p, i) => `${x(i)},${y(p[key])}`).join(" ")}
            />
            {!dense &&
              points.map((p, i) => (
                <circle key={p.start} cx={x(i)} cy={y(p[key])} r="2" className={STYLE[key].fill} />
              ))}
          </g>
        ))}
        {labelAt.map((i, n) => (
          <text
            key={i}
            x={x(i)}
            y={HEIGHT - 6}
            textAnchor={
              n === 0 && labelAt.length > 1
                ? "start"
                : i === points.length - 1 && n > 0
                  ? "end"
                  : "middle"
            }
            className="fill-muted-foreground text-caption"
          >
            {formatCalendarDate(points[i].start, locale, "short")}
          </text>
        ))}
      </svg>
    </div>
  );
}
