import { useState } from "react";
import type { MinistryChartSeries } from "@workspace/api-client-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Panel, formatDate } from "@/components/kit";
import { formatMetricValue } from "@/lib/ministry-data";

type TrendKey = "value" | "priorValue" | "average8";
type TrendLine = { key: TrendKey; label: string; color: string };

const TREND_LINES: TrendLine[] = [
  { key: "value", label: "Current YTD", color: "hsl(var(--primary))" },
  { key: "priorValue", label: "Prior-year YTD", color: "hsl(var(--chart-2))" },
  { key: "average8", label: "8-week average", color: "hsl(var(--chart-3))" },
];

export function MinistryTrendChart({
  title,
  series,
}: {
  title: string;
  series?: MinistryChartSeries;
}) {
  const [visible, setVisible] = useState<Record<TrendKey, boolean>>({
    value: true,
    priorValue: true,
    average8: true,
  });
  const points = series?.points ?? [];
  const hasValues = points.some(
    (point) => point.value !== null || point.priorValue !== null || point.average8 !== null,
  );
  const hasPartialValues = points.some(
    (point) =>
      point.quality === "partial" ||
      point.priorQuality === "partial" ||
      point.average8Quality === "partial",
  );

  return (
    <Panel
      title={title}
      meta={
        <span className="text-[11px] text-muted-foreground">Year to date · aligned Sundays</span>
      }
    >
      <div className="space-y-3 p-5" data-testid="chart-ministry-trends">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Show or hide trend lines">
            {TREND_LINES.map((line) => (
              <button
                key={line.key}
                type="button"
                aria-pressed={visible[line.key]}
                aria-label={`${visible[line.key] ? "Hide" : "Show"} ${line.label}`}
                onClick={() =>
                  setVisible((current) => ({ ...current, [line.key]: !current[line.key] }))
                }
                className={`inline-flex h-8 items-center gap-2 rounded-md border px-2.5 text-[11.5px] font-medium ${
                  visible[line.key]
                    ? "bg-background text-foreground"
                    : "text-muted-foreground opacity-60"
                }`}
                data-testid={`toggle-trend-${line.key}`}
              >
                <span
                  className="h-0.5 w-4 rounded-full"
                  style={{ backgroundColor: line.color }}
                  aria-hidden
                />
                {line.label}
              </button>
            ))}
          </div>
          {hasPartialValues && (
            <p className="text-[11px] text-amber-800">
              Partial values shown; missing weeks remain blank.
            </p>
          )}
        </div>
        {hasValues && series ? (
          <>
            <div
              className="h-[320px] w-full sm:h-[380px]"
              role="img"
              aria-label={`${title}: current year-to-date, prior-year year-to-date, and eight-week average`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={points} margin={{ top: 12, right: 16, left: 4, bottom: 6 }}>
                  <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" />
                  <XAxis
                    dataKey="week"
                    tickFormatter={(week) => formatDate(String(week))}
                    minTickGap={28}
                    tick={{ fontSize: 11 }}
                    tickLine={false}
                    axisLine={{ stroke: "hsl(var(--border))" }}
                  />
                  <YAxis
                    width={74}
                    tickFormatter={(value) => formatMetricValue(Number(value), series.unit)}
                    tick={{ fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    labelFormatter={(week) => `Week of ${formatDate(String(week))}`}
                    formatter={(value, name) => [
                      formatMetricValue(typeof value === "number" ? value : null, series.unit),
                      name,
                    ]}
                    contentStyle={{
                      borderRadius: 8,
                      borderColor: "hsl(var(--border))",
                      background: "hsl(var(--background))",
                    }}
                  />
                  {TREND_LINES.map((line) =>
                    visible[line.key] ? (
                      <Line
                        key={line.key}
                        type="monotone"
                        dataKey={line.key}
                        name={line.label}
                        stroke={line.color}
                        strokeWidth={line.key === "value" ? 2.5 : 2}
                        dot={false}
                        activeDot={{ r: 4 }}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                    ) : null,
                  )}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <table className="sr-only">
              <caption>{title} weekly trend data</caption>
              <thead>
                <tr>
                  <th scope="col">Sunday</th>
                  <th scope="col">Current YTD</th>
                  <th scope="col">Prior-year YTD</th>
                  <th scope="col">8-week average</th>
                </tr>
              </thead>
              <tbody>
                {points.map((point) => (
                  <tr key={point.week}>
                    <th scope="row">{formatDate(point.week)}</th>
                    <td>{formatMetricValue(point.value, series.unit)}</td>
                    <td>
                      {formatMetricValue(point.priorValue, series.unit)}
                      {point.priorWeek ? ` · aligned ${formatDate(point.priorWeek)}` : ""}
                    </td>
                    <td>{formatMetricValue(point.average8, series.unit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <p className="rounded-md border border-dashed px-4 py-12 text-center text-[13px] text-muted-foreground">
            Year-to-date trend data is unavailable.
          </p>
        )}
      </div>
    </Panel>
  );
}
