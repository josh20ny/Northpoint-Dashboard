import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { useAuth } from "@workspace/replit-auth-web";
import {
  getGetAttendanceQueryKey,
  useGetAttendance,
  type AttendanceRevision,
  type AttendanceWorkspace,
  type MinistryChartSeries,
} from "@workspace/api-client-react";
import { ListOrdered, RefreshCw, Rows3 } from "lucide-react";
import { Panel, QueryError, RefreshButton, StatusPill, formatDate } from "@/components/kit";
import { Skeleton } from "@/components/ui/skeleton";
import { CollapsibleSection } from "@/components/collapsible-section";
import { AttendanceSummaryCard } from "@/components/attendance-summary-card";
import { MinistryTrendChart } from "@/components/ministry-trend-chart";
import {
  EmptyRecord,
  RestrictedState,
  SectionHeading,
  TextField,
} from "@/components/admin-controls";
import { DEFAULT_AVERAGE_WEEKS } from "@/components/attendance-comparison";
import { keepPreviousData } from "@tanstack/react-query";
import {
  WeeklyAttendanceEntry,
  defaultEntryDate,
  type EntryTarget,
} from "@/components/weekly-attendance-entry";
import {
  SLOTS,
  attendancePolling,
  currentRevision,
  fmtCount,
  slotLabel,
  type SlotValue,
} from "@/lib/attendance";

const MAX_DAYS = 731;
function rangeError(start: string, end: string) {
  if (!start && !end) return null;
  if (!start || !end) return "Enter both dates.";
  const s = Date.parse(start);
  const e = Date.parse(end);
  if (Number.isNaN(s) || Number.isNaN(e)) return "Enter valid dates.";
  if (s > e) return "Start must be on or before end.";
  if ((e - s) / 86400000 > MAX_DAYS) return "Range is limited to 2 years.";
  return null;
}

export default function AttendanceDetails({
  supportingSections,
}: {
  supportingSections?: ReactNode;
} = {}) {
  const { user, enabled, isLoading: authLoading, csrfToken } = useAuth();
  const [draftStart, setDraftStart] = useState("");
  const [draftEnd, setDraftEnd] = useState("");
  const [range, setRange] = useState<{ start?: string; end?: string } | undefined>(undefined);
  const [averageWeeks, setAverageWeeks] = useState(DEFAULT_AVERAGE_WEEKS);
  const params = { averageWeeks };
  const q = useGetAttendance(params, {
    query: {
      enabled: !!user,
      queryKey: getGetAttendanceQueryKey(params),
      placeholderData: keepPreviousData,
      ...attendancePolling,
    },
  });
  const historyParams = { ...(range ?? {}), averageWeeks };
  const historyQuery = useGetAttendance(historyParams, {
    query: {
      enabled: !!user && !!range,
      queryKey: getGetAttendanceQueryKey(historyParams),
      placeholderData: keepPreviousData,
      ...attendancePolling,
    },
  });
  const w = q.data;
  const historyWorkspace = range ? historyQuery.data : w;
  const stale = q.isPlaceholderData;
  const [editTarget, setEditTarget] = useState<EntryTarget | null>(null);
  const [entryOpen, setEntryOpen] = useState(false);
  const entryDetailsRef = useRef<HTMLDetailsElement | null>(null);
  const filterError = rangeError(draftStart, draftEnd);
  // Seed only: the entry form owns its own single-week query.
  const seedRef = useRef<{ userId: string; date: string } | null>(null);
  if (user && w && seedRef.current?.userId !== user.id)
    seedRef.current = { userId: user.id, date: defaultEntryDate(w.latestCompletedWeek) };
  const seed = user && seedRef.current?.userId === user.id ? seedRef.current.date : null;

  const header = (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="font-display text-xl font-semibold">Adult attendance</h2>
        <p className="mt-1 text-[13px] text-muted-foreground">
          Seated auditorium counts by service, with every edit kept.
        </p>
      </div>
      {user && <RefreshButton busy={q.isFetching || historyQuery.isFetching} onClick={() => {
        void q.refetch();
        if (range) void historyQuery.refetch();
      }} />}
    </div>
  );

  if (authLoading)
    return (
      <>
        {header}
        <Skeleton className="h-40 w-full" />
      </>
    );
  if (!enabled)
    return (
      <>
        {header}
        <RestrictedState
          title="Authentication is not enabled"
          detail="Attendance is shown only to signed-in staff."
        />
      </>
    );
  if (!user)
    return (
      <>
        {header}
        <RestrictedState
          title="Log in to continue"
          detail="Attendance is limited to invited Northpoint Austin staff."
        />
      </>
    );

  const applyFilter = (e: FormEvent) => {
    e.preventDefault();
    if (filterError) return;
    setRange(draftStart && draftEnd ? { start: draftStart, end: draftEnd } : undefined);
  };

  const openEntry = (date: string, slot: SlotValue) => {
    setEditTarget({ date, slot, nonce: Date.now() });
    setEntryOpen(true);
    window.requestAnimationFrame(() =>
      entryDetailsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };

  const rangeControls = (
    <form
      onSubmit={applyFilter}
      className="flex flex-wrap items-end gap-3 rounded-lg border bg-card px-4 py-3"
      aria-label="Date range"
    >
      <div className="w-40">
        <TextField
          name="range-start"
          label="Start (Sunday)"
          type="date"
          hint="Use Sunday dates."
          value={draftStart}
          onChange={setDraftStart}
        />
      </div>
      <div className="w-40">
        <TextField
          name="range-end"
          label="End (Sunday)"
          type="date"
          value={draftEnd}
          onChange={setDraftEnd}
        />
      </div>
      <button
        type="submit"
        data-testid="button-apply-range"
        disabled={!!filterError}
        className="h-10 rounded-md bg-primary px-3.5 text-[13px] font-semibold text-primary-foreground disabled:opacity-50"
      >
        Apply
      </button>
      {range && (
        <button
          type="button"
          data-testid="button-reset-range"
          onClick={() => {
            setDraftStart("");
            setDraftEnd("");
            setRange(undefined);
          }}
          className="h-10 rounded-md border px-3 text-[13px]"
        >
          Default range
        </button>
      )}
      {filterError && (
        <p role="alert" className="w-full text-[12px] text-destructive">
          {filterError}
        </p>
      )}
    </form>
  );

  return (
    <>
      <section aria-label="Adult attendance" data-testid="section-ministry-attendance">
        {w && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-[12.5px] text-muted-foreground" data-testid="text-range">
              <p>
                {formatDate(w.start)} to {formatDate(w.end)} · Latest completed Sunday{" "}
                <strong className="text-foreground">{formatDate(w.latestCompletedWeek)}</strong>
              </p>
              <p>
                Updated {formatDate(w.asOf, true)} · {w.timezone}
              </p>
            </div>
            <RefreshButton
              busy={q.isFetching || historyQuery.isFetching}
              onClick={() => {
                void q.refetch();
                if (range) void historyQuery.refetch();
              }}
            />
          </div>
        )}

        {q.isRefetchError && w && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-[13px] text-amber-950"
          >
            <span>Refresh failed. Showing data from {formatDate(w.asOf, true)}.</span>
            <button
              type="button"
              onClick={() => void q.refetch()}
              className="inline-flex h-8 items-center gap-2 rounded-md border border-amber-400 px-2.5 text-[12px] font-medium hover:bg-amber-100"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Retry
            </button>
          </div>
        )}

        {q.isError && !w ? (
          <QueryError
            title="Attendance unavailable"
            error={q.error}
            onRetry={() => void q.refetch()}
          />
        ) : q.isLoading || !w ? (
          <div className="space-y-4">
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : (
          <div className="min-w-0 space-y-5 [overflow-wrap:anywhere]">
            <AttendanceSummaryCard
              w={w}
              stale={stale}
              showCell={user.role === "admin"}
              averageWeeks={averageWeeks}
              onAverageChange={setAverageWeeks}
            />
            <AttendanceChart workspace={w} />
          </div>
        )}
      </section>
      {supportingSections && (
        <div className="mt-5 space-y-5" data-testid="section-ministry-supporting">
          {supportingSections}
        </div>
      )}
      {w && (
        <section
          className="mt-5 space-y-5"
          aria-label="Attendance history"
          data-testid="section-attendance-history"
        >
          <div>{rangeControls}</div>
          {range && historyQuery.isRefetchError && historyWorkspace && (
            <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-950">
              History refresh failed. Showing the last loaded history range.
            </p>
          )}
          {range && historyQuery.isError && !historyWorkspace ? (
            <QueryError title="Attendance history unavailable" error={historyQuery.error} onRetry={() => void historyQuery.refetch()} />
          ) : range && !historyWorkspace ? (
            <div className="space-y-3"><Skeleton className="h-12 w-full" /><Skeleton className="h-56 w-full" /></div>
          ) : historyWorkspace ? (
            <div className={historyQuery.isPlaceholderData ? "opacity-60" : undefined} aria-busy={historyQuery.isFetching}>
              {range && <p className="mb-2 text-[11.5px] text-muted-foreground">History · {historyWorkspace.start} to {historyWorkspace.end}{historyQuery.isPlaceholderData ? " · Updating range" : ""}</p>}
              <WeeklyTable w={historyWorkspace} onEdit={openEntry} />
              <CollapsibleSection title="Edit history" description="Review saved corrections and prior revisions." testId="section-edit-history">
                <RevisionLog revisions={historyWorkspace.revisions} truncated={historyWorkspace.historyTruncated} />
              </CollapsibleSection>
            </div>
          ) : null}
        </section>
      )}
      {(seed || (user.role === "admin" && w)) && (
        <CollapsibleSection
          title="Manual entry and settings"
          description="Record or correct both auditorium service counts together."
          testId="section-attendance-entry"
          open={entryOpen}
          onOpenChange={(open) => {
            setEntryOpen(open);
            if (!open) setEditTarget(null);
          }}
          detailsRef={entryDetailsRef}
        >
          <div className="space-y-5">
            {seed && (
              <WeeklyAttendanceEntry
                key={`${user.id}:latest`}
                initialDate={seed}
                csrfToken={csrfToken}
                target={editTarget}
              />
            )}
          </div>
        </CollapsibleSection>
      )}
    </>
  );
}

function AttendanceChart({ workspace }: { workspace: AttendanceWorkspace }) {
  const points: MinistryChartSeries["points"] = workspace.charts
    .filter((point) => point.week <= workspace.latestCompletedWeek)
    .map((point) => ({
      ...point,
      priorQuality: point.priorValue === null ? "missing" : "complete",
      average8Quality:
        point.average8 === null
          ? "missing"
          : point.average8RecordedWeeks < 8
            ? "partial"
            : "complete",
    }));

  const series: MinistryChartSeries = {
    measure: "adult_attendance",
    title: "Adult attendance",
    scope: "all",
    period: "week",
    unit: "people",
    points,
  };

  return <MinistryTrendChart title="Attendance trends" series={series} />;
}

function SlotCell({ rev }: { rev?: AttendanceRevision }) {
  if (!rev) return <span className="text-muted-foreground">Missing</span>;
  if (!rev.valid) return <StatusPill status="error" label="Invalidated" />;
  if (rev.status === "unrecorded") return <span className="text-muted-foreground">Unrecorded</span>;
  return <span className="font-mono">{fmtCount(rev.count)}</span>;
}

function WeeklyTable({
  w,
  onEdit,
}: {
  w: AttendanceWorkspace;
  onEdit: (date: string, slot: SlotValue) => void;
}) {
  const defId = w.definition?.id;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const today = `${parts.find((p) => p.type === "year")?.value}-${parts.find((p) => p.type === "month")?.value}-${parts.find((p) => p.type === "day")?.value}`;
  const rows = [...w.weeks].filter((row) => row.week <= today).reverse();
  const currentYear = Number((rows[0]?.week ?? w.latestCompletedWeek).slice(0, 4));
  const latestAlignedWeek = rows.find((row) => row.priorWeek)?.priorWeek;
  const priorYear = latestAlignedWeek ? Number(latestAlignedWeek.slice(0, 4)) : currentYear - 1;
  const comparisonStatusText = (status: string | undefined) => ({
    missing_current: "Current total missing",
    partial_current: "Current total partial",
    missing_baseline: "Prior-year total missing",
    partial_baseline: "Prior-year total partial",
    zero_baseline: "Prior-year total was zero",
    alignment_unavailable: "No aligned prior-year week",
  }[status ?? ""] ?? "Comparison unavailable");
  const signedCount = (value: number) => value > 0 ? `+${fmtCount(value)}` : value < 0 ? fmtCount(value) : "+0";
  const signedPercent = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(1)}%`;
  return (
    <Panel className="p-5 sm:p-6">
      <SectionHeading
        icon={Rows3}
        title="Weekly history"
        detail="Newest first. Totals appear only when both services are recorded."
      />
      {rows.length === 0 ? (
        <EmptyRecord>No weeks in this range.</EmptyRecord>
      ) : (
        <div className="max-w-full overflow-x-auto rounded-md border [contain:inline-size_paint]">
          <table className="w-full text-[13px]">
            <caption className="sr-only">Adult attendance by week</caption>
            <thead className="bg-muted/50 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2">
                  Sunday
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  {priorYear} total
                </th>
                {SLOTS.map((s) => (
                  <th key={s.value} scope="col" className="px-3 py-2 text-right">
                    {s.label}
                  </th>
                ))}
                <th scope="col" className="px-3 py-2 text-right">
                  {currentYear} total
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  YoY change
                </th>
                <th scope="col" className="px-3 py-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((row) => (
                <tr key={row.week} data-testid={`row-week-${row.week}`}>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-[12px]">{row.week}</td>
                  <td className="px-3 py-2 text-right font-mono">
                    {row.priorValue !== null && row.priorValue !== undefined
                      ? <span title={row.priorWeek ? `Aligned Sunday: ${row.priorWeek}` : undefined}>{fmtCount(row.priorValue)}</span>
                      : <span className="font-sans text-[11px] text-muted-foreground">{comparisonStatusText(row.yearComparisonStatus)}</span>}
                  </td>
                  {SLOTS.map((s) => (
                    <td key={s.value} className="px-3 py-2 text-right">
                      <SlotCell rev={currentRevision(w.revisions, row.week, s.value, defId)} />
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right font-mono font-semibold">
                    {row.value !== null ? (
                      fmtCount(row.value)
                    ) : row.knownSubtotal !== null ? (
                      <span
                        className="font-normal text-muted-foreground"
                        title="Known subtotal, not a total"
                      >
                        {fmtCount(row.knownSubtotal)} known
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {row.yearComparisonStatus === "available" && row.yearChange !== null && row.yearChange !== undefined ? (
                      <span className={row.yearChange > 0 ? "font-semibold text-emerald-800 dark:text-emerald-300" : "font-semibold text-destructive"}>
                        <span>{signedCount(row.yearChange)}</span>
                        {row.yearPercentChange !== null && row.yearPercentChange !== undefined && (
                          <span className="ml-1.5 text-[11px] font-medium">({signedPercent(row.yearPercentChange)})</span>
                        )}
                      </span>
                    ) : (
                      <span className="font-sans text-[11px] text-muted-foreground">{comparisonStatusText(row.yearComparisonStatus)}</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    {row.quality !== "future" &&
                      w.definition &&
                      w.isCurrentDefinition &&
                      SLOTS.map((s, i) => (
                        <button
                          key={s.value}
                          type="button"
                          data-testid={`button-edit-${row.week}-${s.value}`}
                          onClick={() => onEdit(row.week, s.value)}
                          className="ml-1 h-7 rounded-md border px-2 text-[11.5px] hover:bg-secondary"
                          aria-label={`Edit ${s.label} for ${row.week}`}
                        >
                          Edit {i + 1}
                        </button>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function RevisionLog({
  revisions,
  truncated,
}: {
  revisions: AttendanceRevision[];
  truncated: boolean;
}) {
  return (
    <Panel className="p-5 sm:p-6">
      <SectionHeading
        icon={ListOrdered}
        title="Edit history"
        detail="All revisions, newest first."
      />
      {truncated && (
        <p
          className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-950"
          data-testid="status-history-truncated"
        >
          History is truncated. Narrow the date range to see every revision.
        </p>
      )}
      {revisions.length === 0 ? (
        <EmptyRecord>No revisions in this range.</EmptyRecord>
      ) : (
        <div className="max-h-[420px] max-w-full overflow-auto rounded-md border [contain:inline-size_paint]">
          <table className="w-full text-[12.5px]">
            <caption className="sr-only">Attendance revisions</caption>
            <thead className="sticky top-0 bg-muted text-left text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2">
                  Saved
                </th>
                <th scope="col" className="px-3 py-2">
                  Date
                </th>
                <th scope="col" className="px-3 py-2">
                  Service
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Count
                </th>
                <th scope="col" className="px-3 py-2">Review</th>
                <th scope="col" className="px-3 py-2">
                  Note
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {revisions.map((r) => (
                <tr key={r.id} className={r.valid ? undefined : "text-muted-foreground"}>
                  <td className="whitespace-nowrap px-3 py-2">{formatDate(r.createdAt, true)}</td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono">{r.serviceDate}</td>
                  <td className="px-3 py-2">{slotLabel(r.slot)}</td>
                  <td className="px-3 py-2 text-right font-mono">
                    {r.status === "recorded" ? fmtCount(r.count) : "Unrecorded"}
                  </td>
                  <td className="px-3 py-2">
                    {r.valid ? "Saved" : "Invalidated"}
                    {!r.valid && (
                      <span className="ml-1.5">
                        <StatusPill status="error" label="Invalid" />
                      </span>
                    )}
                    {r.previousId && <span className="ml-1.5 text-[10.5px]">Corrected</span>}
                  </td>
                  <td className="max-w-[280px] px-3 py-2">{r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
