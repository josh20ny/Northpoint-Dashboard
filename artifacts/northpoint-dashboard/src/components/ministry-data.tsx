import { useMemo, useState, type FormEvent } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import { useAuth } from "@workspace/replit-auth-web";
import {
  getGetGivingTransactionsQueryKey,
  getGetMinistryDataQueryKey,
  useGetGivingTransactions,
  useGetMinistryData,
  type GetMinistryDataParams,
  type MinistryDataWorkspace,
} from "@workspace/api-client-react";
import { RefreshCw } from "lucide-react";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { AverageWeeksControl, DEFAULT_AVERAGE_WEEKS } from "@/components/attendance-comparison";
import { MinistryTrendChart } from "@/components/ministry-trend-chart";
import { Skeleton } from "@/components/ui/skeleton";
import { Panel, QueryError, formatDate } from "@/components/kit";
import { MinistryHealthSection } from "@/components/ministry-health-section";
import {
  SERVING_MEASURES,
  buildSeries,
  collapseInsideOutSummarySeries,
  currencyOf,
  formatMetricValue,
  formatMonthLabel,
  monthsDesc,
  scopeLabel,
  formatMinor,
  isGuestServicesSeries,
  ministryPolling,
  selectSundayTotal,
  sundaysDesc,
  validateRange,
  type Series,
} from "@/lib/ministry-data";

const slugId = (s: string) => s.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
const reportScope = (scope: string, ministry?: string, measure?: string) => {
  if (ministry === "giving") {
    const key = scope.toLowerCase().replace(/_/g, "-");
    if (["general", "general-fund", "generalfund"].includes(key)) return "General fund";
    if (["all", "all-funds", "all-fund", "allfunds"].includes(key)) {
      if (measure === "giving_total") return "General fund";
      if (measure === "recurring_schedules") return "Active schedules";
      if (["giving_units", "giving_unit_count"].includes(measure ?? "")) return "All funds";
      if (["first_time_givers", "lapsed_givers"].includes(measure ?? "")) return "Giving units";
      return "All funds";
    }
    return scopeLabel(scope);
  }
  if (ministry === "connection") {
    const groupScope: Record<string, string> = {
      group_participants: "Eligible Groups mapping",
      group_attendance: "Mapped group meetings",
      group_memberships: "Active groups",
      group_leaders: "Active groups",
      group_count: "Active groups",
      coaches: "Group coaching roles",
    };
    if (measure && groupScope[measure]) return groupScope[measure];
  }
  if (ministry === "insideout" && ["service-1", "service-2", "service-3"].includes(scope)) return "Evening service";
  return ({
  all: "Sunday total",
  "service-1": "First service",
  "service-2": "Second service",
  "service-3": "Third service",
  }[scope] ?? scopeLabel(scope));
};
const reportTitle = (series: Series, ministry?: string) => {
  if (ministry === "connection") {
    return ({
      group_participants: "Distinct group participants",
      group_attendance: "Reported meeting attendance",
      group_memberships: "Membership records",
      group_leaders: "Group leaders",
      group_count: "Group count",
      coaches: "Group coaches",
    }[series.measure] ?? series.title);
  }
  if (ministry === "giving") {
    if (["giving_units", "giving_unit_count"].includes(series.measure)) return "Giving units";
    if (series.measure === "recurring_schedules") return "Active recurring schedules";
    if (series.measure === "first_time_givers") return "First-time giving units";
    if (series.measure === "lapsed_givers") return "Known lapsed giving units";
  }
  return series.title;
};

const ATTENDANCE_MEASURES = new Set([
  "attendance",
  "group_attendance",
  "group_participants",
]);

function RangeControl({
  ministry,
  onApply,
  active,
  busy,
}: {
  ministry: string;
  onApply: (p: GetMinistryDataParams | undefined) => void;
  active: boolean;
  busy: boolean;
}) {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const err = validateRange(start, end);
    setError(err);
    if (!err) onApply({ start, end });
  };
  const id = slugId(ministry);
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3" aria-label="Date range">
      <label className="grid gap-1 text-[12px] font-medium">
        Start Sunday
        <input
          type="date"
          value={start}
          onChange={(e) => setStart(e.target.value)}
          data-testid={`input-range-start-${id}`}
          className="h-9 rounded-md border border-input bg-background px-2 text-[13px]"
        />
      </label>
      <label className="grid gap-1 text-[12px] font-medium">
        End Sunday
        <input
          type="date"
          value={end}
          onChange={(e) => setEnd(e.target.value)}
          data-testid={`input-range-end-${id}`}
          className="h-9 rounded-md border border-input bg-background px-2 text-[13px]"
        />
      </label>
      <button
        type="submit"
        disabled={busy}
        data-testid={`button-range-apply-${id}`}
        className="h-9 rounded-md bg-primary px-3 text-[12.5px] font-medium text-primary-foreground disabled:opacity-60"
      >
        Show range
      </button>
      {active && (
        <button
          type="button"
          onClick={() => {
            setError(null);
            onApply(undefined);
          }}
          data-testid={`button-range-reset-${id}`}
          className="h-9 rounded-md border px-3 text-[12.5px]"
        >
          Last 13 weeks
        </button>
      )}
      {error && (
        <p role="alert" className="w-full text-[12px] text-destructive" data-testid={`text-range-error-${id}`}>
          {error}
        </p>
      )}
    </form>
  );
}

function YoYBadge({
  value,
  partial = false,
  status,
  testId,
  title,
}: {
  value: number | null | undefined;
  partial?: boolean;
  status?: string;
  testId?: string;
  title?: string;
}) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    const label =
      status === "zero_baseline"
        ? "YoY n/a · zero baseline"
        : status === "partial_current" || status === "partial_baseline"
          ? "YoY unavailable · partial"
          : "YoY unavailable";
    return (
      <span
        className="text-[11.5px] text-muted-foreground"
        data-testid={testId}
        title={title ?? "A comparable year-over-year percentage is unavailable."}
      >
        {label}
      </span>
    );
  }
  const tone =
    value < 0
      ? "bg-red-50 text-red-700"
      : value > 0
        ? "bg-emerald-50 text-emerald-700"
        : "bg-muted text-muted-foreground";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-1 text-[12px] font-semibold tabular-nums ${tone}`}
      data-testid={testId}
      title={title}
    >
      {sign}{Math.abs(value).toFixed(1)}% YoY
      {partial && <span className="ml-1 text-amber-800">· partial</span>}
    </span>
  );
}

function SummaryCards({
  series,
  week,
  workspace,
  ministry,
}: {
  series: Series[];
  week: string;
  workspace?: MinistryDataWorkspace;
  ministry?: string;
}) {
  const display = ministry === "insideout"
    ? collapseInsideOutSummarySeries(series, week)
    : { series, combinedTotalKey: null };
  return (
    <div className="grid auto-rows-fr gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {display.series.map((s) => {
        const cur = s.byWeek.get(week);
        const cv = cur?.value ?? null;
        const cmp = workspace?.comparisons.find((x) =>
          x.measure === s.measure && x.scope === s.scope && x.period === s.period && x.week === week
        );
        const partialComparison =
          cur?.quality === "partial" ||
          cmp?.status === "partial_current" ||
          cmp?.status === "partial_baseline";
        const id = slugId(s.key);
        return (
          <div key={s.key} className="flex h-full flex-col rounded-lg border bg-background/60 p-4" data-testid={`card-metric-${id}`}>
            <p className="text-[12.5px] font-medium">{reportTitle(s, ministry)}</p>
            <p className="font-mono text-[11px] text-muted-foreground">
              {s.key === display.combinedTotalKey
                ? "Sunday total · Evening service"
                : reportScope(s.scope, ministry, s.measure)}
              {currencyOf(s.unit) ? ` · ${currencyOf(s.unit)}` : ""}
            </p>
            <p className="mt-2 font-display text-[26px] font-semibold tabular-nums" data-testid={`text-metric-value-${id}`}>
              {formatMetricValue(cv, s.unit)}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
              {cmp?.averageValue !== null && cmp?.averageValue !== undefined
                ? <span>{cmp.windowWeeks}-wk avg · {formatMetricValue(cmp.averageValue, s.unit)}</span>
                : <span>Average unavailable</span>}
              <YoYBadge
                value={cmp?.percentChange}
                partial={partialComparison}
                status={cmp?.status}
                testId={`badge-yoy-${id}`}
                title={cmp?.priorWeek && cmp.priorValue !== null
                  ? `Compared with ${formatDate(cmp.priorWeek)} · ${formatMetricValue(cmp.priorValue, s.unit)}`
                  : undefined}
              />
            </div>
            {cur && cur.quality !== "complete" && (
              <p className="mt-2 text-[11px] text-amber-800">{cur.quality === "partial" ? "Partial" : "Unavailable"}</p>
            )}
            {cur && cur.denominator !== null && ["giving_units", "group_participants"].includes(cur.measure) && (
              <p className="mt-1 text-[11px] text-muted-foreground">{cur.denominator.toLocaleString("en-US")} included</p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function HistoryTable({ series, weeks, label, ministry }: { series: Series[]; weeks: string[]; label: string; ministry?: string }) {
  const isMonthly = series[0]?.period === "month";
  const periodName = isMonthly ? "Month" : "Sunday";
  const periodLabel = (date: string) => isMonthly ? formatMonthLabel(date) : date;
  return (
    <>
    <div className="sm:hidden" data-testid={`history-mobile-${slugId(label)}`}>
      {weeks.map((week) => (
        <section key={week} className="border-b px-4 py-3 last:border-0" aria-label={isMonthly ? periodLabel(week) : `Week of ${week}`}>
          <h3 className="mb-2 font-mono text-[12px] font-medium">{periodLabel(week)}</h3>
          <dl className="space-y-3">
            {series.map((s) => {
              const metric = s.byWeek.get(week);
              return (
                <div key={s.key} className="flex items-start justify-between gap-4">
                  <dt className="min-w-0 text-[12px]">
                    {reportTitle(s, ministry)}
                  <span className="block text-[11px] text-muted-foreground">{reportScope(s.scope, ministry, s.measure)}</span>
                  </dt>
                  <dd className="shrink-0 text-right text-[13px] tabular-nums" data-testid={`history-value-${slugId(s.key)}-${week}`}>
                    {formatMetricValue(metric?.value ?? null, s.unit)}
                    {metric && metric.quality !== "complete" && (
                      <span className="block text-[10.5px] text-muted-foreground">{metric.quality === "partial" ? "Partial" : "Unavailable"}</span>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      ))}
    </div>
    <div className="hidden overflow-x-auto sm:block">
      <table className="w-full min-w-[480px] text-[12.5px]" aria-label={label}>
        <thead>
          <tr className="border-b bg-muted/40 text-left">
            <th scope="col" className="px-4 py-2 font-medium">{periodName}</th>
            {series.map((s) => (
              <th key={s.key} scope="col" className="px-4 py-2 text-right font-medium">
                {reportTitle(s, ministry)}
                <span className="block font-mono text-[10.5px] font-normal text-muted-foreground">{reportScope(s.scope, ministry, s.measure)}{currencyOf(s.unit) ? ` · ${currencyOf(s.unit)}` : ""}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((w) => (
            <tr key={w} className="border-b last:border-0" data-testid={`row-week-${w}`}>
              <th scope="row" className="px-4 py-2 text-left font-mono text-[12px] font-normal">{periodLabel(w)}</th>
              {series.map((s) => {
                const m = s.byWeek.get(w);
                const v = m?.value ?? null;
                return (
                  <td
                    key={s.key}
                    className={`px-4 py-2 text-right tabular-nums ${v === null ? "text-muted-foreground" : ""}`}
                    title={m
                      ? `${m.quality === "partial" ? "Partial value" : m.quality === "complete" ? "Complete value" : "Value unavailable"}${m.sourceAsOf ? ` · reported ${m.sourceAsOf}` : ""}`
                      : "No value published"}
                  >
                    {formatMetricValue(v, s.unit)}
                    {m && m.quality !== "complete" && v !== null && (
                      <span className="ml-1 text-[10.5px] text-muted-foreground">({m.quality === "partial" ? "partial" : "review"})</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

/** Ministry data view. mode "serving" shows serving facts only (secondary data). */
export function MinistryDataView({ ministry, mode = "full" }: { ministry: string; mode?: "full" | "serving" }) {
  const { user } = useAuth();
  const [range, setRange] = useState<GetMinistryDataParams | undefined>(undefined);
  const q = useGetMinistryData(ministry, undefined, {
    query: {
      enabled: !!user,
      queryKey: getGetMinistryDataQueryKey(ministry),
      placeholderData: keepPreviousData,
      ...ministryPolling,
    },
  });
  const historyQuery = useGetMinistryData(ministry, range, {
    query: {
      enabled: !!user && !!range,
      queryKey: getGetMinistryDataQueryKey(ministry, range),
      placeholderData: keepPreviousData,
      ...ministryPolling,
    },
  });
  const shared = useGetMinistryData("shared-teams", undefined, {
    query: {
      enabled: !!user && ministry === "connection",
      queryKey: getGetMinistryDataQueryKey("shared-teams"),
      placeholderData: keepPreviousData,
      ...ministryPolling,
    },
  });
  const sharedHistoryQuery = useGetMinistryData("shared-teams", range, {
    query: {
      enabled: !!user && ministry === "connection" && !!range,
      queryKey: getGetMinistryDataQueryKey("shared-teams", range),
      placeholderData: keepPreviousData,
      ...ministryPolling,
    },
  });
  const staffMetrics = (metrics: MinistryDataWorkspace["metrics"]) =>
    metrics.filter((m) =>
      !/workbook|legacy|\bwb\b/i.test(`${m.title} ${m.measure}`) &&
      m.measure !== "attendance_headcount" &&
      m.measure !== "member_attendance" &&
      m.measure !== "volunteer_headcount"
    );
  const guestServing = useMemo(
    () => buildSeries(staffMetrics(shared.data?.metrics ?? [])).filter(isGuestServicesSeries),
    [shared.data],
  );
  const ws = q.data;
  const historyWs = range ? historyQuery.data : ws;
  const guestHistoryWs = range ? sharedHistoryQuery.data : shared.data;
  const historyAll = useMemo(() => buildSeries(staffMetrics(historyWs?.metrics ?? [])), [historyWs]);
  const historyWeeks = useMemo(
    () => historyWs ? sundaysDesc(historyWs.start, historyWs.end) : [],
    [historyWs],
  );
  const guestHistorySeries = useMemo(
    () => buildSeries(staffMetrics(guestHistoryWs?.metrics ?? [])).filter(isGuestServicesSeries),
    [guestHistoryWs],
  );
  const all = useMemo(() => buildSeries(staffMetrics(ws?.metrics ?? [])), [ws]);
  const primary = all.filter((s) => !SERVING_MEASURES.has(s.measure));
  const serving = ministry === "connection" ? [] : all.filter((s) => SERVING_MEASURES.has(s.measure));
  const allowedMeasures: Record<string, string[]> = {
    giving: [
      "giving_total",
      "all_fund_giving",
      "refund_total",
      "fund_giving",
      "recurring_schedules",
      "first_time_givers",
      "lapsed_givers",
      "giving_units",
      "giving_unit_count",
    ],
    connection: ["group_participants", "group_count", "group_leaders", "group_memberships", "group_attendance", "coaches"],
    "waumba-land": ["attendance", "first_known", "first_time_checkins"],
    upstreet: ["attendance", "first_known", "first_time_checkins"],
    transit: ["attendance", "first_known", "first_time_checkins"],
    insideout: ["attendance", "first_known", "first_time_checkins"],
    "service-programming": ["attendance"],
  };
  const approvedPrimary = primary.filter((s) => (allowedMeasures[ministry] ?? []).includes(s.measure));
  const historyPrimary = historyAll.filter((s) => !SERVING_MEASURES.has(s.measure));
  const historyApprovedPrimary = historyPrimary.filter((s) => (allowedMeasures[ministry] ?? []).includes(s.measure));
  const historyServing = ministry === "connection" ? [] : historyAll.filter((s) => SERVING_MEASURES.has(s.measure));
  const monthly = historyApprovedPrimary.filter((s) => s.period === "month");
  const monthlyPeriods = useMemo(() => monthsDesc(monthly), [historyWs]);
  const weeklyPrimary = approvedPrimary.filter((s) => s.period === "week");
  const historyWeeklyPrimary = historyApprovedPrimary.filter((s) => s.period === "week");
  const isGiving = ministry === "giving";
  const givingUnits = isGiving
    ? weeklyPrimary.find((s) => s.measure === "giving_units") ??
      weeklyPrimary.find((s) => s.measure === "giving_unit_count")
    : undefined;
  const historyGivingUnits = isGiving
    ? historyWeeklyPrimary.find((s) => s.measure === "giving_units") ??
      historyWeeklyPrimary.find((s) => s.measure === "giving_unit_count")
    : undefined;
  const firstTime = weeklyPrimary.filter((s) => ["first_known", "first_time_checkins"].includes(s.measure));
  const lead = weeklyPrimary.filter((s) =>
    isGiving ? s.measure === "giving_total" || s.key === givingUnits?.key : ministry === "connection"
      ? s.measure === "group_participants"
      : ATTENDANCE_MEASURES.has(s.measure),
  );
  const other = weeklyPrimary.filter((s) =>
    isGiving ? s.measure !== "giving_total" && s.key !== givingUnits?.key : ministry === "connection"
      ? s.measure !== "group_participants"
      : ministry.startsWith("waumba") || ["upstreet", "transit", "insideout"].includes(ministry)
        ? false
        : !ATTENDANCE_MEASURES.has(s.measure),
  );
  const historyLead = historyWeeklyPrimary.filter((s) =>
    isGiving ? s.measure === "giving_total" || s.key === historyGivingUnits?.key : ministry === "connection"
      ? s.measure === "group_participants"
      : ATTENDANCE_MEASURES.has(s.measure),
  );
  const historyOther = historyWeeklyPrimary.filter((s) =>
    isGiving ? s.measure !== "giving_total" && s.key !== historyGivingUnits?.key : ministry === "connection"
      ? s.measure !== "group_participants"
      : ministry.startsWith("waumba") || ["upstreet", "transit", "insideout"].includes(ministry)
        ? false
        : !ATTENDANCE_MEASURES.has(s.measure),
  );
  const trendMeasure = isGiving
    ? "giving_total"
    : ministry === "connection"
      ? "group_participants"
      : "attendance";
  const trendSeries = ws?.charts.find(
    (chart) => chart.measure === trendMeasure && chart.scope === "all" && chart.period === "week",
  );
  const trendTitle = isGiving
    ? "General Giving trends"
    : ministry === "connection"
      ? "Group participation trends"
      : "Attendance trends";
  const id = slugId(ministry);

  if (!user) return <p className="text-[13px] text-muted-foreground">Sign in to view ministry data.</p>;
  if (q.isError && !ws) return <QueryError title="Ministry data unavailable" error={q.error} onRetry={() => void q.refetch()} />;
  if (!ws)
    return (
      <div className="space-y-3" data-testid={`status-ministry-data-loading-${id}`}>
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );

  const stale = q.isPlaceholderData;
  const header = (
    <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
      <div className="text-[12.5px] text-muted-foreground">
        <p data-testid={`text-ministry-range-${id}`}>
          {formatDate(ws.start)} to {formatDate(ws.end)} · Latest completed Sunday{" "}
          <strong className="text-foreground" data-testid={`text-latest-week-${id}`}>{formatDate(ws.latestCompletedWeek)}</strong>
        </p>
        <p>Updated {formatDate(ws.asOf, true)} · {ws.timezone}{stale ? " · Updating" : ""}</p>
      </div>
    </div>
  );
  const refetchBanner = q.isRefetchError && (
    <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-950">
      <span>Refresh failed. Showing data from {formatDate(ws.asOf, true)}.</span>
      <button type="button" onClick={() => void q.refetch()} data-testid={`button-ministry-retry-${id}`} className="inline-flex h-8 items-center gap-2 rounded-md border border-amber-400 px-2.5 text-[12px] font-medium hover:bg-amber-100">
        <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Retry
      </button>
    </div>
  );
  const servingDefinition = (
    <p className="text-[12px] text-muted-foreground" data-testid={`text-serving-definition-${id}`}>
      Scheduled includes all assignments; accepted includes confirmed responses only. Neither proves attendance, and team counts can overlap.
    </p>
  );
  const rangeControl = (
    <div className="rounded-lg border bg-card px-4 py-3">
      <p className="mb-2 text-[12px] font-medium">History date range</p>
      <RangeControl ministry={ministry} onApply={setRange} active={!!range} busy={historyQuery.isFetching || sharedHistoryQuery.isFetching} />
    </div>
  );
  const historyFailure = range && historyQuery.isError && !historyWs
    ? <QueryError title="Ministry history unavailable" error={historyQuery.error} onRetry={() => void historyQuery.refetch()} />
    : null;
  const historyLoading = range && !historyWs && !historyQuery.isError
    ? <div className="space-y-2"><Skeleton className="h-8 w-full" /><Skeleton className="h-40 w-full" /></div>
    : null;

  if (mode === "serving")
    return (
      <div className={`space-y-5 ${stale ? "opacity-60" : ""}`}>
        {refetchBanner}
        {header}
        <Panel title="Serving" meta={<span className="font-mono text-[11px] text-muted-foreground">Planning Center Services</span>}>
          <div className="space-y-4 p-5">
            {servingDefinition}
            {serving.length === 0 ? (
              <p className="rounded-lg border border-dashed p-6 text-center text-[13px] text-muted-foreground" data-testid={`status-serving-empty-${id}`}>
                No serving facts are published for this ministry yet. An administrator maps service types or teams, then publishes a completed scan.
              </p>
            ) : (
              <SummaryCards series={serving} week={ws.latestCompletedWeek} workspace={ws} ministry={ministry} />
            )}
          </div>
        </Panel>
        <div className="space-y-4">
          {rangeControl}
          {historyQuery.isRefetchError && historyWs && <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-950">History refresh failed. Showing the last loaded range.</p>}
          {historyFailure}
          {historyLoading}
        {historyWs && historyServing.length > 0 && (
          <Panel title="Serving history" meta={<span className="text-[11px] text-muted-foreground">Newest first</span>}>
            <HistoryTable series={historyServing} weeks={historyWeeks} label="Weekly serving history" ministry={ministry} />
          </Panel>
        )}
        {historyWs && historyServing.length === 0 && <p className="rounded-lg border border-dashed p-5 text-center text-[13px] text-muted-foreground">No serving history is published for this range.</p>}
        </div>
      </div>
    );

  return (
    <div className={`space-y-5 ${stale ? "opacity-60" : ""}`}>
      {refetchBanner}
      {header}
      <Panel
        title={isGiving ? "General Giving" : "Attendance"}
        meta={<span className="font-mono text-[11px] text-muted-foreground">Week of {formatDate(ws.latestCompletedWeek)}</span>}
      >
        <div className="p-5">
          {lead.length === 0 ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-[13px] text-muted-foreground" data-testid={`status-metrics-empty-${id}`}>
              {isGiving
                ? "No giving figures are published in this range. Missing weeks are shown as missing, not zero."
                : "No attendance figures are published in this range. Missing weeks are shown as missing, not zero."}
            </p>
          ) : (
            <SummaryCards series={lead} week={ws.latestCompletedWeek} workspace={ws} ministry={ministry} />
          )}
          {isGiving && !givingUnits && (
            <div className="mt-3 grid auto-rows-fr gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <div
                className="flex min-h-[150px] flex-col rounded-lg border bg-background/60 p-4"
                data-testid="card-giving-units-unavailable"
              >
                <p className="text-[12.5px] font-medium">Giving units</p>
                <p className="font-mono text-[11px] text-muted-foreground">All funds</p>
                <p className="mt-2 font-display text-[22px] font-semibold text-muted-foreground">Unavailable</p>
              </div>
            </div>
          )}
          {ministry === "connection" && other.length > 0 && (
            <div className="mt-4 border-t pt-4">
              <h3 className="mb-3 text-[12.5px] font-semibold">Group activity</h3>
              <SummaryCards series={other} week={ws.latestCompletedWeek} workspace={ws} ministry={ministry} />
              <p className="mt-3 text-[11.5px] text-muted-foreground">Participants are distinct people; meeting attendance counts checked-in attendees, not rosters or RSVPs.</p>
            </div>
          )}
        </div>
      </Panel>
      {firstTime.length > 0 && (
        <Panel title="First-time check-ins" meta={<span className="font-mono text-[11px] text-muted-foreground">Same reporting Sunday</span>}>
          <div className="p-5"><SummaryCards series={firstTime} week={ws.latestCompletedWeek} workspace={ws} ministry={ministry} /></div>
          <p className="border-t px-5 py-3 text-[11.5px] text-muted-foreground">
            First-time status is established from eligible ministry history before the displayed date range. Earlier history may limit this measure.
          </p>
        </Panel>
      )}
      <MinistryTrendChart title={trendTitle} series={trendSeries} />
      {ministry !== "connection" && <Panel title={isGiving ? "Fund and unit detail" : "Other KPIs"} meta={<span className="text-[11px] text-muted-foreground">{isGiving ? "Published measures · shown separately" : "Published and planned measures"}</span>}>
        <div className="space-y-5 p-5">
          {other.length > 0 && <SummaryCards series={other} week={ws.latestCompletedWeek} workspace={ws} ministry={ministry} />}
          {isGiving && <p className="text-[11px] text-muted-foreground">Fund totals, refunds, all-fund receipts and giving units are separate measures.</p>}
          {serving.length > 0 && (
            <div className={other.length > 0 ? "border-t pt-4" : undefined}>
              <div className="mb-3 flex items-center justify-between gap-3">
                <h3 className="text-[12.5px] font-medium">Serving</h3>
                <span className="font-mono text-[10.5px] text-muted-foreground">Planning Center Services</span>
              </div>
              <div className="mb-3">{servingDefinition}</div>
              <SummaryCards series={serving} week={ws.latestCompletedWeek} workspace={ws} ministry={ministry} />
            </div>
          )}
          {other.length === 0 && serving.length === 0 && monthly.length === 0 && (
            <p className="text-[13px] text-muted-foreground">No other KPI figures are published yet.</p>
          )}
        </div>
      </Panel>}
      {ministry === "connection" && (
        <Panel title="Guest Services teams" meta={<span className="font-mono text-[11px] text-muted-foreground">Planning Center Services</span>}>
          <div className="space-y-4 p-5" data-testid="section-connection-guest-services">
            {servingDefinition}
            <p className="text-[12px] text-muted-foreground">
              LU weekly and Safety are separate teams. Kids’ Check-In is shown once as a shared team; scheduled and accepted assignments are not proof of attendance.
            </p>
            {shared.isError && (
              <QueryError
                title={shared.data ? "Guest Services refresh failed; showing the last loaded figures" : "Guest Services data unavailable"}
                error={shared.error}
                onRetry={() => void shared.refetch()}
              />
            )}
            {shared.data ? (
              <div className={shared.isPlaceholderData ? "opacity-60" : undefined} aria-busy={shared.isFetching}>
                <p className="mb-3 text-[12px] text-muted-foreground">
                  {formatDate(shared.data.start)} to {formatDate(shared.data.end)} · Updated {formatDate(shared.data.asOf, true)}
                  {shared.isPlaceholderData ? " · Updating selected dates" : ""}
                </p>
                {guestServing.length ? (
                  <SummaryCards series={guestServing} week={ws.latestCompletedWeek} workspace={shared.data} ministry="shared-teams" />
                ) : (
                  <p className="text-[13px] text-muted-foreground">No Guest Services scheduling figures are published for this range.</p>
                )}
              </div>
            ) : !shared.isError ? <Skeleton className="h-24 w-full" /> : null}
          </div>
        </Panel>
      )}
      {ministry === "connection" && <MinistryHealthSection ministry={ministry} />}
      <section className="space-y-4" aria-label="Ministry history">
        {rangeControl}
        {historyQuery.isRefetchError && historyWs && (
          <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-950">History refresh failed. Showing the last loaded range.</p>
        )}
        {historyFailure}
        {historyLoading}
        {historyWs && (
          <>
            {historyLead.length > 0 || (ministry === "connection" && historyOther.length > 0) ? (
              <Panel title={isGiving ? "General Giving history" : ministry === "connection" ? "Connection history" : "Attendance history"} meta={<span className="text-[11px] text-muted-foreground">Newest first</span>}>
                {isGiving && <p className="border-b px-4 py-3 text-[12px] text-muted-foreground">General Giving follows the approved fund definition for each reporting week. Comparable source values are selected, not added.</p>}
                {ministry === "connection" && <p className="border-b px-4 py-3 text-[12px] text-muted-foreground">Group snapshots are shown only for the date they were observed. A roster count is not copied into earlier Sundays; reported meeting attendance remains separate.</p>}
                <HistoryTable
                  series={ministry === "connection" ? [...historyLead, ...historyOther] : historyLead}
                  weeks={historyWeeks}
                  label={ministry === "connection" ? "Connection history" : isGiving ? "General Giving history" : "Attendance history"}
                  ministry={ministry}
                />
              </Panel>
            ) : null}
            {historyOther.length > 0 && ministry !== "connection" && (
              <Panel title="Other KPI history" meta={<span className="text-[11px] text-muted-foreground">Newest first</span>}>
                <HistoryTable series={historyOther} weeks={historyWeeks} label="Other KPI history" ministry={ministry} />
              </Panel>
            )}
            {monthly.length > 0 && (
              <Panel title={isGiving ? "Monthly Giving history" : "Monthly KPI history"} meta={<span className="text-[11px] text-muted-foreground">Newest first</span>}>
                {isGiving && <p className="border-b px-4 py-3 text-[12px] text-muted-foreground">Monthly figures use the same approved measure and source-selection rules as weekly reporting.</p>}
                <HistoryTable series={monthly} weeks={monthlyPeriods} label={isGiving ? "Monthly Giving history" : "Monthly KPI history"} ministry={ministry} />
              </Panel>
            )}
            {historyServing.length > 0 && (
              <Panel title="Serving history" meta={<span className="text-[11px] text-muted-foreground">Newest first</span>}>
                <HistoryTable series={historyServing} weeks={historyWeeks} label="Serving history" ministry={ministry} />
              </Panel>
            )}
          </>
        )}
        {ministry === "connection" && (
          <>
            {range && sharedHistoryQuery.isRefetchError && guestHistoryWs && <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-950">Guest Services history refresh failed. Showing the last loaded range.</p>}
            {range && sharedHistoryQuery.isError && !guestHistoryWs && <QueryError title="Guest Services history unavailable" error={sharedHistoryQuery.error} onRetry={() => void sharedHistoryQuery.refetch()} />}
            {range && !guestHistoryWs && !sharedHistoryQuery.isError && <div className="space-y-2"><Skeleton className="h-8 w-full" /><Skeleton className="h-32 w-full" /></div>}
            {guestHistoryWs && guestHistorySeries.length > 0 && (
              <Panel title="Guest Services scheduling history" meta={<span className="text-[11px] text-muted-foreground">Newest first</span>}>
                <div className={sharedHistoryQuery.isPlaceholderData ? "opacity-60" : undefined}>
                  <HistoryTable series={guestHistorySeries} weeks={sundaysDesc(guestHistoryWs.start, guestHistoryWs.end)} label="Weekly Guest Services scheduling history" ministry="shared-teams" />
                </div>
              </Panel>
            )}
          </>
        )}
      </section>
    </div>
  );
}

/** Admin-only. Callers must not render this for other roles; the query is also disabled. */
export function GivingTransactions() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [page, setPage] = useState(1);
  const params = { page };
  const q = useGetGivingTransactions(params, {
    query: {
      enabled: isAdmin,
      queryKey: getGetGivingTransactionsQueryKey(params),
      placeholderData: keepPreviousData,
      ...ministryPolling,
    },
  });
  if (!isAdmin) return null;
  const d = q.data;
  return (
    <Panel title="Giving transactions" meta={<span className="text-[11px] text-muted-foreground">Admin only</span>}>
      <p className="border-b px-5 py-3 text-[12px] text-muted-foreground">
        Person IDs are PCO Giving person IDs. They are not matched to people in other Planning Center products.
      </p>
      {q.isError && !d ? (
        <div className="p-5"><QueryError title="Transactions unavailable" error={q.error} onRetry={() => void q.refetch()} /></div>
      ) : !d ? (
        <div className="space-y-2 p-5">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-6 w-full" />)}</div>
      ) : d.transactions.length === 0 ? (
        <p className="p-6 text-center text-[13px] text-muted-foreground" data-testid="status-transactions-empty">No transactions on this page.</p>
      ) : (
        <div className={`overflow-x-auto ${q.isPlaceholderData ? "opacity-60" : ""}`}>
          <table className="w-full min-w-[720px] text-[12.5px]" aria-label="Giving transactions">
            <thead>
              <tr className="border-b bg-muted/40 text-left">
                {["Received", "Amount", "Status", "Refunded", "PCO Giving person ID", "Recurring ID", "Transaction ID"].map((h) => (
                  <th key={h} scope="col" className="px-4 py-2 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.transactions.map((t) => (
                <tr key={t.id} className="border-b last:border-0" data-testid={`row-transaction-${t.id}`}>
                  <td className="px-4 py-2">{t.receivedAt ? formatDate(t.receivedAt, true) : "Unknown"}</td>
                  <td className="px-4 py-2 tabular-nums" data-testid={`text-transaction-amount-${t.id}`}>
                    {t.amountMinor === null ? "Missing" : t.currency ? formatMinor(t.amountMinor, t.currency) : `${t.amountMinor} (minor units, currency unknown)`}
                  </td>
                  <td className="px-4 py-2">{t.status ?? "Unknown"}</td>
                  <td className="px-4 py-2">{t.refunded === null ? "Unknown" : t.refunded ? "Yes" : "No"}</td>
                  <td className="px-4 py-2 font-mono text-[11.5px]">{t.personId ?? "None"}</td>
                  <td className="px-4 py-2 font-mono text-[11.5px]">{t.recurringId ?? "None"}</td>
                  <td className="px-4 py-2 font-mono text-[11.5px]">{t.id}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex items-center justify-between border-t px-5 py-3">
        <span className="text-[11.5px] text-muted-foreground" data-testid="text-transactions-page">
          Page {page}{d ? ` · Updated ${formatDate(d.asOf, true)}` : ""}
        </span>
        <div className="flex gap-2">
          <button type="button" data-testid="button-transactions-previous" disabled={page <= 1 || q.isFetching} onClick={() => setPage((p) => Math.max(1, p - 1))} className="h-8 rounded-md border px-3 text-[12px] disabled:opacity-45">Previous</button>
          <button type="button" data-testid="button-transactions-next" disabled={!d?.hasMore || q.isFetching} onClick={() => setPage((p) => Math.min(10000, p + 1))} className="h-8 rounded-md border px-3 text-[12px] disabled:opacity-45">Next</button>
        </div>
      </div>
    </Panel>
  );
}

/** Dashboard card: values for the query's own latestCompletedWeek. */
export function MinistrySummaryCard({ slug, name, reportingWeek }: { slug: string; name: string; reportingWeek?: string }) {
  const { user } = useAuth();
  const [averageWeeks, setAverageWeeks] = useState(DEFAULT_AVERAGE_WEEKS);
  const params = { ...(reportingWeek ? { start: reportingWeek, end: reportingWeek } : {}), averageWeeks };
  const q = useGetMinistryData(slug, params, {
    query: { enabled: !!user, queryKey: getGetMinistryDataQueryKey(slug, params), ...ministryPolling },
  });
  const ws = q.data;
  const measure = slug === "giving"
    ? "giving_total"
    : slug === "connection"
      ? "group_participants"
      : "attendance";
  const week = reportingWeek ?? ws?.latestCompletedWeek;
  const series = ws?.charts.find((c) => c.measure === measure && c.scope === "all" && c.period === "week");
  const actualWeeks = series?.points.filter((point) => point.value !== null).length ?? 0;
  const hasAverage = series?.points.some((point) => point.average8 !== null) ?? false;
  const averageIsPartial = series?.points.some((point) => point.average8Quality === "partial") ?? false;
  const averageLabel = averageIsPartial ? "8-week average · partial values" : "8-week average";
  const actualLabel = series?.points.some((point) => point.quality === "partial")
    ? "Actual · partial counts"
    : "Actual";
  const chartLabel = actualWeeks === 1
    ? `${name} has one recorded Sunday total; a trend is not yet available.`
    : hasAverage
      ? `${name} year-to-date actuals and ${averageIsPartial ? "partial " : ""}rolling eight-week average.`
      : `${name} year-to-date actuals; rolling average unavailable because values are incomplete.`;
  const metric = ws && week ? selectSundayTotal(ws.metrics, measure, week) : undefined;
  const compare = ws?.comparisons.find((c) => c.measure === measure && c.week === week && c.scope === (metric?.scope ?? "all"));
  const auxiliary = slug === "giving"
    ? ws?.metrics.find((m) => ["giving_units", "giving_unit_count"].includes(m.measure) && m.week === week)
    : slug === "connection"
      ? ws?.metrics.find((m) => m.measure === "group_count" && m.week === week)
      : null;
  const auxiliaryLabel = slug === "giving" ? "Giving units · all funds" : "Active groups";
  const meetingAttendance = slug === "connection"
    ? ws?.metrics.find((m) => m.measure === "group_attendance" && m.week === week)
    : null;
  const serviceMetrics = ["waumba-land", "upstreet", "transit", "insideout"].includes(slug)
    ? ws?.metrics.filter((m) => m.measure === "attendance" && m.week === week && ["service-1", "service-2", "service-3"].includes(m.scope))
    : [];
  const isChildMinistry = ["waumba-land", "upstreet", "transit", "insideout"].includes(slug);
  const unavailableMessage = slug === "connection"
    ? auxiliary || meetingAttendance
      ? "Distinct group participants are unavailable for this Sunday."
      : "No Connection figures are published for this Sunday."
    : isChildMinistry
      ? serviceMetrics?.length
        ? "Sunday-wide total unavailable; service counts are shown separately."
        : "No attendance figures are published for this Sunday."
      : "No figures published for this Sunday.";
  return (
    <div className="relative flex h-full min-h-[270px] flex-col rounded-lg border bg-background/60 p-4" data-testid={`card-ministry-summary-${slug}`}>
      {series && <div className="absolute right-3 top-3 h-12 w-28" role="img" aria-label={chartLabel} data-testid={`chart-summary-${slug}`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={series.points}>
            <XAxis dataKey="week" hide />
            <Tooltip labelFormatter={(v) => `Week of ${v}`} formatter={(v, n) => [formatMetricValue(typeof v === "number" ? v : null, series.unit), n === averageLabel ? averageLabel : actualLabel]} />
            <Line dataKey="value" stroke="hsl(var(--primary))" strokeWidth={2} dot={actualWeeks === 1 ? { r: 2.5 } : false} connectNulls={false} />
            <Line dataKey="average8" name={averageLabel} stroke="hsl(var(--chart-3))" strokeWidth={1.5} dot={false} connectNulls={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>}
      <p className="font-display text-[14px] font-semibold">{name}</p>
      {ws && week && <p className="mt-1 font-mono text-[10.5px] text-muted-foreground" data-testid={`text-summary-week-${slug}`}>Sunday · {formatDate(week)}</p>}
      {slug === "connection" && <p className="mt-1 max-w-[190px] text-[10.5px] leading-tight text-muted-foreground" data-testid="text-summary-source-policy-connection">PCO first · workbook fills gaps</p>}
      {q.isError && !ws ? (
        <div className="mt-2 flex items-center justify-between gap-2 text-[12px] text-destructive">
          <span>Unavailable</span>
          <button type="button" onClick={() => void q.refetch()} data-testid={`button-summary-retry-${slug}`} className="h-7 rounded-md border px-2 text-[11.5px] text-foreground">Retry</button>
        </div>
      ) : !ws ? (
        <div className="mt-3 space-y-2"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-2/3" /></div>
      ) : !metric || metric.value === null ? (
        <div className="mt-3 space-y-2">
          <p className="text-[12.5px] text-muted-foreground">
            {unavailableMessage}
          </p>
          {auxiliary && <p className="text-[12px] text-muted-foreground">
            {auxiliaryLabel} · {formatMetricValue(auxiliary.value, auxiliary.unit)}
          </p>}
          {slug === "giving" && !auxiliary && <p className="text-[12px] text-muted-foreground" data-testid="text-summary-giving-units-unavailable">Giving units · unavailable</p>}
          {meetingAttendance && <p className="text-[12px] text-muted-foreground">Reported meeting attendance · {formatMetricValue(meetingAttendance.value, meetingAttendance.unit)}</p>}
          {!!serviceMetrics?.length && <p className="text-[11.5px] text-muted-foreground">
            {serviceMetrics.map((item) => {
              const label = slug === "insideout"
                ? "Evening service"
                : item.scope === "service-1"
                  ? "First service"
                  : "Second service";
              return `${label} ${formatMetricValue(item.value, item.unit)}${item.quality === "partial" ? " (partial)" : ""}`;
            }).join(" · ")}
          </p>}
        </div>
      ) : (
        <div className="mt-3 flex flex-1 flex-col">
          <p className="font-display text-[28px] font-semibold leading-none tabular-nums" data-testid={`text-summary-value-${slug}`}>{formatMetricValue(metric.value, metric.unit)}</p>
          {auxiliary && <p className="mt-2 text-[12px] text-muted-foreground">
            {auxiliaryLabel} · {formatMetricValue(auxiliary.value, auxiliary.unit)}
            {auxiliary.quality === "partial" ? " · partial" : ""}
          </p>}
          {slug === "giving" && !auxiliary && <p className="mt-2 text-[12px] text-muted-foreground" data-testid="text-summary-giving-units-unavailable">Giving units · unavailable</p>}
          {meetingAttendance && <p className="mt-1 text-[12px] text-muted-foreground">Reported meeting attendance · {formatMetricValue(meetingAttendance.value, meetingAttendance.unit)}</p>}
          {!!serviceMetrics?.length && <p className="mt-2 text-[11.5px] text-muted-foreground">
            {serviceMetrics.map((item) => {
              const label = slug === "insideout"
                ? "Evening service"
                : item.scope === "service-1"
                  ? "First service"
                  : "Second service";
              return `${label} ${formatMetricValue(item.value, item.unit)}${item.quality === "partial" ? " (partial)" : ""}`;
            }).join(" · ")}
          </p>}
          <div className="mt-2 space-y-1 text-[11.5px] text-muted-foreground">
            {compare && <p>{compare.averageValue === null
              ? "Average unavailable"
              : `${compare.windowWeeks}-wk avg · ${formatMetricValue(compare.averageValue, metric.unit)}`}</p>}
            <YoYBadge
              value={compare?.percentChange}
              partial={compare?.status === "partial_current" || compare?.status === "partial_baseline"}
              status={compare?.status}
              testId={`badge-yoy-${slug}`}
              title={compare?.priorWeek && compare.priorValue !== null
                ? `Compared with ${formatDate(compare.priorWeek)} · ${formatMetricValue(compare.priorValue, metric.unit)}`
                : undefined}
            />
          </div>
          {metric.quality !== "complete" && <p className="mt-1 text-[11px] text-amber-800">{metric.quality === "partial" ? "Partial" : "Unavailable"}</p>}
          <div className="mt-auto border-t pt-2">
            <AverageWeeksControl value={averageWeeks} onChange={setAverageWeeks} updating={q.isPlaceholderData} testId={`select-average-${slug}`} />
          </div>
        </div>
      )}
    </div>
  );
}
