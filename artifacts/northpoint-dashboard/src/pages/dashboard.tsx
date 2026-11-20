import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { keepPreviousData } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import {
  AverageWeeksControl,
  DEFAULT_AVERAGE_WEEKS,
} from "@/components/attendance-comparison";
import { Lock, RefreshCw } from "lucide-react";
import {
  getGetAttendanceQueryKey,
  useGetAttendance,
  useGetFoundation,
} from "@workspace/api-client-react";
import { QUALITY_LABEL, QUALITY_TONE, attendancePolling, fmtCount } from "@/lib/attendance";
import { Skeleton } from "@/components/ui/skeleton";
import {
  KV,
  PageHeader,
  Panel,
  QueryError,
  RefreshButton,
  StatusPill,
  formatDate,
  usePageTitle,
} from "@/components/kit";
import { useAuth } from "@workspace/replit-auth-web";
import { MinistrySummaryCard } from "@/components/ministry-data";
import { DATA_MINISTRIES } from "@/lib/ministry-data";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";

type DashboardAttendanceSummaryProps = {
  week: string;
  total: number | null;
  quality: string;
  recordedServices: number;
  expectedServices: number;
  knownSubtotal: number | null;
  chartData: Array<{ week: string; value: number | null; average8: number | null }>;
  averageValue: number | null;
  averageWindowWeeks: number;
  yearChange: number | null;
  yearComparisonStatus: string;
  averageWeeks: number;
  stale: boolean;
  onAverageChange: (weeks: number) => void;
  serviceProgrammingLink: ReactNode;
};

export function DashboardAttendanceSummary({
  week,
  total,
  quality,
  recordedServices,
  expectedServices,
  knownSubtotal,
  chartData,
  averageValue,
  averageWindowWeeks,
  yearChange,
  yearComparisonStatus,
  averageWeeks,
  stale,
  onAverageChange,
  serviceProgrammingLink,
}: DashboardAttendanceSummaryProps) {
  const partialComparison =
    yearComparisonStatus === "partial_current" || yearComparisonStatus === "partial_baseline";
  const changeTone =
    yearChange === null
      ? "text-muted-foreground"
      : yearChange < 0
        ? "bg-red-50 text-red-700"
        : yearChange > 0
          ? "bg-emerald-50 text-emerald-700"
          : "bg-muted text-muted-foreground";
  const changeSign =
    yearChange !== null && yearChange > 0 ? "+" : yearChange !== null && yearChange < 0 ? "−" : "";
  const qualityLabel =
    quality === "partial"
      ? "Partial count"
      : (QUALITY_LABEL[quality as keyof typeof QUALITY_LABEL] ?? "Unavailable");

  return (
    <div className="flex min-h-[270px] flex-col" data-testid="card-adult-attendance-summary">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-display text-[14px] font-semibold">Adult attendance</p>
          <p
            className="mt-1 font-mono text-[10.5px] text-muted-foreground"
            data-testid="text-adult-week"
          >
            Sunday · {formatDate(week)}
          </p>
        </div>
        <div
          className="h-12 w-28 shrink-0"
          role="img"
          aria-label="Year-to-date adult attendance actuals and eight-week average"
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData}>
              <XAxis dataKey="week" hide />
              <Tooltip
                labelFormatter={(value) => `Week of ${value}`}
                formatter={(value, name) => [
                  typeof value === "number" ? fmtCount(value) : "Unavailable",
                  name === "8-week average" ? "8-week average" : "Actual",
                ]}
              />
              <Line
                dataKey="value"
                name="Actual"
                stroke="hsl(var(--primary))"
                strokeWidth={2}
                dot={false}
                connectNulls={false}
              />
              <Line
                dataKey="average8"
                name="8-week average"
                stroke="hsl(var(--chart-3))"
                strokeWidth={1.5}
                dot={false}
                connectNulls={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
      <p
        className="mt-3 font-display text-[28px] font-semibold leading-none tabular-nums"
        data-testid="text-adult-kpi"
      >
        {total !== null ? fmtCount(total) : "No total"}
      </p>
      <div
        className={`mt-2 flex flex-wrap items-center gap-2 text-[11.5px] ${stale ? "opacity-60" : ""}`}
      >
        <span className="text-muted-foreground">
          {averageValue !== null
            ? `${averageWindowWeeks}-wk avg · ${averageValue.toLocaleString(undefined, { maximumFractionDigits: 1 })}`
            : "Average unavailable"}
        </span>
        {yearChange !== null ? (
          <span
            className={`inline-flex items-center rounded-md px-2 py-1 font-semibold tabular-nums ${changeTone}`}
            data-testid="badge-dashboard-yoy"
          >
            {changeSign}
            {Math.abs(yearChange).toFixed(1)}% YoY
            {partialComparison && <span className="ml-1 text-amber-800">· partial</span>}
          </span>
        ) : (
          <span className="text-muted-foreground" data-testid="badge-dashboard-yoy">
            {yearComparisonStatus === "zero_baseline"
              ? "YoY n/a · zero baseline"
              : "YoY unavailable"}
            {partialComparison && " · partial"}
          </span>
        )}
      </div>
      {quality !== "complete" && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11.5px] text-muted-foreground">
          <StatusPill
            status={QUALITY_TONE[quality as keyof typeof QUALITY_TONE]}
            label={qualityLabel}
            testId="status-dashboard-data"
          />
          <span>
            {recordedServices} of {expectedServices} services recorded
          </span>
          {total === null && knownSubtotal !== null && (
            <span>Known subtotal {fmtCount(knownSubtotal)}</span>
          )}
        </div>
      )}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t pt-3">
        <AverageWeeksControl
          value={averageWeeks}
          onChange={onAverageChange}
          updating={stale}
          testId="select-dashboard-average-weeks"
        />
        {serviceProgrammingLink}
      </div>
    </div>
  );
}

export default function Dashboard() {
  usePageTitle("Dashboard");
  const { enabled, user } = useAuth();
  const queryClient = useQueryClient();
  const [averageWeeks, setAverageWeeks] = useState(DEFAULT_AVERAGE_WEEKS);
  const attParams = { averageWeeks };
  const att = useGetAttendance(attParams, {
    query: {
      enabled: !!user,
      queryKey: getGetAttendanceQueryKey(attParams),
      placeholderData: keepPreviousData,
      ...attendancePolling,
    },
  });
  const stale = att.isPlaceholderData;
  const aw = att.data;
  const latest = aw?.weeks.find((x) => x.week === aw.latestCompletedWeek);
  const q = useGetFoundation();
  const f = q.data;
  const loading = q.isLoading;
  const refreshOverview = () => {
    void q.refetch();
    void att.refetch();
    void queryClient.invalidateQueries({
      predicate: (query) => typeof query.queryKey[0] === "string" && query.queryKey[0].startsWith("/api/v1/ministry-data/"),
    });
  };

  return (
    <>
      <PageHeader
        eyebrow="Northpoint Church"
        title="Weekly overview"
        description={aw ? `Reporting Sunday · ${formatDate(aw.latestCompletedWeek)}` : "Previous completed Sunday"}
        actions={<RefreshButton busy={q.isFetching || att.isFetching} onClick={refreshOverview} />}
      />

      {q.isError ? (
        <QueryError
          title="Foundation status unavailable"
          error={q.error}
          onRetry={() => q.refetch()}
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
          <Panel className="np-grid-bg relative overflow-hidden" delay={60}>
            <div className="min-h-[260px] bg-gradient-to-br from-card via-card/95 to-card/70 p-4">
              <div>
                {!user ? (
                  <>
                    <StatusPill
                      status="placeholder"
                      label="Sign in required"
                      testId="status-dashboard-data"
                    />
                    <h2 className="mt-4 max-w-md text-xl font-semibold tracking-tight">
                      Adult attendance
                    </h2>
                    <p className="mt-2 max-w-md text-[14px] leading-relaxed text-muted-foreground">
                      Sign in to view weekly counts.
                    </p>
                  </>
                ) : att.isError && !aw ? (
                  <QueryError
                    title="Attendance unavailable"
                    error={att.error}
                    onRetry={() => void att.refetch()}
                  />
                ) : !aw ? (
                  <div className="space-y-3">
                    <Skeleton className="h-5 w-32" />
                    <Skeleton className="h-12 w-40" />
                    <Skeleton className="h-4 w-64" />
                  </div>
                ) : (
                  <>
                    {att.isRefetchError && (
                      <div
                        role="alert"
                        data-testid="status-dashboard-stale"
                        className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-950"
                      >
                        <span>
                          Refresh failed. Showing saved data from {formatDate(aw.asOf, true)}; it
                          may be out of date.
                        </span>
                        <button
                          type="button"
                          data-testid="button-dashboard-retry"
                          onClick={() => void att.refetch()}
                          className="inline-flex h-8 items-center gap-2 rounded-md border border-amber-400 px-2.5 text-[12px] font-medium hover:bg-amber-100"
                        >
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Retry
                        </button>
                      </div>
                    )}
                    <DashboardAttendanceSummary
                      week={aw.latestCompletedWeek}
                      total={latest?.value ?? null}
                      quality={latest?.quality ?? "missing"}
                      recordedServices={latest?.recordedServices ?? 0}
                      expectedServices={latest?.expectedServices ?? 2}
                      knownSubtotal={latest?.knownSubtotal ?? null}
                      chartData={aw.charts}
                      averageValue={aw.rollingAverage.value}
                      averageWindowWeeks={aw.rollingAverage.windowWeeks}
                      yearChange={aw.yearComparison.percentChange}
                      yearComparisonStatus={aw.yearComparison.status}
                      averageWeeks={averageWeeks}
                      onAverageChange={setAverageWeeks}
                      stale={stale}
                      serviceProgrammingLink={
                        <Link
                          href="/ministries/service-programming"
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border bg-card px-3.5 text-[13px] font-medium hover:bg-secondary"
                          data-testid="link-attendance"
                        >
                          Service Programming
                        </Link>
                      }
                    />
                  </>
                )}
              </div>
            </div>
          </Panel>

          <Panel title="Reporting context" delay={120}>
            {loading ? (
              <div className="space-y-3 p-5">
                {[0, 1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} className="h-5 w-full" />
                ))}
              </div>
            ) : f ? (
              <dl>
                <KV
                  label="Attendance Sunday"
                  value={
                    aw
                      ? formatDate(aw.latestCompletedWeek)
                      : user
                        ? "Unavailable"
                        : "Sign in required"
                  }
                  testId="text-week-ending"
                />
                <KV label="Status checked" value={formatDate(f.asOf, true)} testId="text-as-of" />
                <KV label="Timezone" value={f.timezone} testId="text-timezone" />
              </dl>
            ) : null}
          </Panel>

          {user && (
            <Panel className="lg:col-span-2" title="Ministries · previous completed Sunday" delay={150}>
              <div className="grid auto-rows-fr gap-3 p-5 sm:grid-cols-2 xl:grid-cols-3" data-testid="section-ministry-summaries">
                {DATA_MINISTRIES.map((m) => (
                  <div key={m.slug} className="flex h-full flex-col gap-2 rounded-xl border bg-card p-2.5" data-testid={`card-overview-${m.slug}`}>
                    <Link href={`/ministries/${m.slug}`} className="flex shrink-0 items-center justify-between rounded-md px-2 py-1.5 text-[13px] font-semibold hover:bg-secondary/50" data-testid={`link-summary-${m.slug}`}>
                      {m.name}<span aria-hidden className="text-primary">Open report →</span>
                    </Link>
                    <MinistrySummaryCard slug={m.slug} name={m.name} reportingWeek={aw?.latestCompletedWeek} />
                  </div>
                ))}
              </div>
              <p className="border-t px-5 py-2.5 text-[11.5px] text-muted-foreground">
                Each ministry shows its own latest completed Sunday. Missing figures are not counted as zero.
              </p>
            </Panel>
          )}

          <Panel className="lg:col-span-2" delay={180}>
            <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
              <Lock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <p className="flex-1 text-[13.5px] text-muted-foreground">
                {enabled
                  ? "No weekly report is available yet."
                  : "Authentication is not enabled. No church records are shown."}
              </p>
              <Link
                href="/administration"
                className="text-[13px] font-medium text-primary underline-offset-4 hover:underline"
                data-testid="link-admin"
              >
                Access details
              </Link>
            </div>
          </Panel>
        </div>
      )}
    </>
  );
}
