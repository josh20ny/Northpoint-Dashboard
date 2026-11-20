import type { AttendanceWorkspace } from "@workspace/api-client-react";
import { AverageWeeksControl } from "@/components/attendance-comparison";
import { Panel, StatusPill, formatDate } from "@/components/kit";
import { YoYBadge } from "@/components/yoy-badge";
import {
  QUALITY_LABEL,
  QUALITY_TONE,
  SLOTS,
  currentRevision,
  fmtCount,
} from "@/lib/attendance";

export function AttendanceSummaryCard({
  w,
  stale,
  showCell,
  averageWeeks,
  onAverageChange,
}: {
  w: AttendanceWorkspace;
  stale: boolean;
  showCell: boolean;
  averageWeeks: number;
  onAverageChange: (weeks: number) => void;
}) {
  const latest = [...w.weeks].reverse().find((x) => x.week <= w.latestCompletedWeek);
  return (
    <Panel
      title="Attendance"
      meta={
        <span className="font-mono text-[11px] text-muted-foreground">
          Week of {formatDate(w.latestCompletedWeek)}
        </span>
      }
    >
      <div className="space-y-3 p-5">
        <div className="grid auto-rows-fr gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <div
            className={`flex min-h-[270px] flex-col rounded-lg border bg-background/60 p-4 ${stale ? "opacity-60" : ""}`}
            data-testid="card-metric-service-programming-attendance"
          >
            <p className="text-[12.5px] font-medium">Adult attendance</p>
            <p className="font-mono text-[11px] text-muted-foreground">Sunday total</p>
            <p
              className="mt-2 font-display text-[26px] font-semibold tabular-nums"
              data-testid="text-latest-total"
            >
              {latest?.value !== null && latest?.value !== undefined
                ? fmtCount(latest.value)
                : "No total"}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
              <span>
                {w.rollingAverage.value !== null
                  ? `${w.rollingAverage.windowWeeks}-wk avg · ${w.rollingAverage.value.toLocaleString(undefined, { maximumFractionDigits: 1 })}`
                  : "Average unavailable"}
              </span>
              <YoYBadge
                value={w.yearComparison.percentChange}
                status={w.yearComparison.status}
                testId="badge-yoy-service-programming-attendance"
                title={
                  w.yearComparison.baselineWeek && w.yearComparison.baselineValue !== null
                    ? `Compared with ${formatDate(w.yearComparison.baselineWeek)} · ${fmtCount(w.yearComparison.baselineValue)}${showCell && w.yearComparison.sourceCell ? ` · ${w.yearComparison.sourceCell}` : ""}`
                    : undefined
                }
              />
            </div>
            {latest && latest.quality !== "complete" && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[11.5px] text-muted-foreground">
                <StatusPill
                  status={QUALITY_TONE[latest.quality]}
                  label={
                    latest.quality === "partial" ? "Partial count" : QUALITY_LABEL[latest.quality]
                  }
                  testId="status-latest-quality"
                />
                <span>
                  {latest.recordedServices} of {latest.expectedServices} services recorded
                </span>
                {latest.value === null && latest.knownSubtotal !== null && (
                  <span>Known subtotal {fmtCount(latest.knownSubtotal)}</span>
                )}
              </div>
            )}
            {latest && (
              <div className="mt-3 grid max-w-sm grid-cols-2 gap-3 border-t pt-3 text-[11.5px]">
                {SLOTS.map((slot) => {
                  const revision = currentRevision(
                    w.revisions,
                    latest.week,
                    slot.value,
                    w.definition?.id,
                  );
                  return (
                    <div key={slot.value}>
                      <p className="text-muted-foreground">{slot.label}</p>
                      <p className="mt-0.5 font-mono font-semibold tabular-nums">
                        {revision?.status === "recorded" ? fmtCount(revision.count) : "Not recorded"}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="mt-auto border-t pt-2">
              <AverageWeeksControl
                value={averageWeeks}
                onChange={onAverageChange}
                updating={stale}
                testId="select-average-weeks"
              />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap justify-between gap-2 text-[11.5px] text-muted-foreground">
          <p>{w.definitionText}</p>
          <p data-testid="text-freshness">
            Last count entered ·{" "}
            {latest?.lastUpdatedAt ? formatDate(latest.lastUpdatedAt, true) : "None"}
          </p>
        </div>
      </div>
    </Panel>
  );
}
