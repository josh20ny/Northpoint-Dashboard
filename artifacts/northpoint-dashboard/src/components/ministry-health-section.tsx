import { useAuth } from "@workspace/replit-auth-web";
import {
  getGetMinistryHealthQueryKey,
  useGetMinistryHealth,
  type MetricHealthEvaluation,
} from "@workspace/api-client-react";
import { Panel, QueryError, StatusPill, formatDate } from "@/components/kit";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMetricValue } from "@/lib/ministry-data";
import { ServiceProgrammingHealthCard } from "@/components/service-programming-health-card";
import { GivingHealthCard } from "@/components/giving-health-card";
import { KidsStudentHealthCard } from "@/components/kids-student-health-card";
import { ConnectionHealthCard } from "@/components/connection-health-card";

const KIDS_STUDENT_MINISTRIES = new Set(["waumba-land", "upstreet", "transit", "insideout"]);

const statusLabel: Record<MetricHealthEvaluation["status"], string> = {
  unconfigured: "Unconfigured",
  healthy: "Healthy",
  watch: "Watch",
  at_risk: "At risk",
  insufficient_data: "Insufficient data",
  missing: "Missing",
  partial: "Partial",
  stale: "Stale",
};

const ruleChange = (item: MetricHealthEvaluation) =>
  item.whatChanged ??
  (item.ruleVersion
    ? `Rule v${item.ruleVersion} remains in effect${item.effectiveFrom ? ` from ${formatDate(item.effectiveFrom)}` : ""}.`
    : "No rule is configured for this period.");

export function MinistryHealthSection({ ministry }: { ministry: string }) {
  const { user } = useAuth();
  const query = useGetMinistryHealth(ministry, undefined, {
    query: {
      enabled: !!user,
      queryKey: getGetMinistryHealthQueryKey(ministry),
      staleTime: 30000,
      refetchOnMount: "always",
      refetchOnWindowFocus: true,
    },
  });
  const workspace = query.data;
  const current =
    workspace?.evaluations.filter((item) => item.week === workspace.latestCompletedWeek) ?? [];
  const latestTimeline = workspace?.evaluations ?? [];
  const histories = new Map<string, MetricHealthEvaluation[]>();
  for (const item of latestTimeline) {
    const key = `${item.measure}|${item.scope}`;
    histories.set(key, [...(histories.get(key) ?? []), item]);
  }

  return (
    <Panel
      title="Health metrics"
      meta={
        <span className="font-mono text-[11px] text-muted-foreground">
          {workspace ? `Week of ${formatDate(workspace.latestCompletedWeek)}` : "Published rules"}
        </span>
      }
    >
      {!user ? (
        <p className="px-5 py-4 text-[13px] text-muted-foreground">
          Sign in to view health metrics.
        </p>
      ) : query.isError && !workspace ? (
        <div className="p-4">
          <QueryError
            title="Health metrics unavailable"
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        </div>
      ) : !workspace ? (
        <div className="space-y-2 p-4" aria-label="Loading health metrics">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : ministry === "connection" ? (
        <>
          {workspace.connectionHealth ? (
            <ConnectionHealthCard health={workspace.connectionHealth} />
          ) : (
            <p role="alert" className="px-5 py-4 text-[13px] text-muted-foreground">
              Connection health is unavailable for this week.
            </p>
          )}
          {query.isRefetchError && (
            <p role="alert" className="px-5 py-3 text-[12px] text-amber-800">
              Refresh failed. Showing the last loaded result.
            </p>
          )}
        </>
      ) : ministry === "service-programming" ? (
        <>
          {workspace.serviceProgramming ? (
            <ServiceProgrammingHealthCard health={workspace.serviceProgramming} />
          ) : (
            <p role="alert" className="px-5 py-4 text-[13px] text-muted-foreground">
              Service Programming health is unavailable for this week.
            </p>
          )}
          {query.isRefetchError && (
            <p role="alert" className="px-5 py-3 text-[12px] text-amber-800">
              Refresh failed. Showing the last loaded result.
            </p>
          )}
        </>
      ) : ministry === "giving" ? (
        <>
          {workspace.givingHealth ? (
            <GivingHealthCard health={workspace.givingHealth} />
          ) : (
            <p role="alert" className="px-5 py-4 text-[13px] text-muted-foreground">
              Giving health is unavailable for this week.
            </p>
          )}
          {query.isRefetchError && (
            <p role="alert" className="px-5 py-3 text-[12px] text-amber-800">
              Refresh failed. Showing the last loaded result.
            </p>
          )}
        </>
      ) : KIDS_STUDENT_MINISTRIES.has(ministry) ? (
        <>
          {workspace.kidsStudentHealth ? (
            <KidsStudentHealthCard health={workspace.kidsStudentHealth} />
          ) : (
            <p role="alert" className="px-5 py-4 text-[13px] text-muted-foreground">
              Ministry health is unavailable for this week.
            </p>
          )}
          {query.isRefetchError && (
            <p role="alert" className="px-5 py-3 text-[12px] text-amber-800">
              Refresh failed. Showing the last loaded result.
            </p>
          )}
        </>
      ) : current.length === 0 ? (
        <div className="p-5" data-testid={`status-health-unconfigured-${ministry}`}>
          <StatusPill status="unconfigured" label="Unconfigured" />
          <p className="mt-2 text-[13px] text-muted-foreground">
            No code-defined health policy has been approved for this ministry yet. No score is
            inferred.
          </p>
          {query.isRefetchError && (
            <p role="alert" className="mt-2 text-[12px] text-amber-800">
              Refresh failed. Showing the last loaded result.
            </p>
          )}
        </div>
      ) : (
        <div className="divide-y" aria-busy={query.isFetching}>
          {current.map((item) => {
            const history = (histories.get(`${item.measure}|${item.scope}`) ?? [])
              .slice(-12)
              .reverse();
            return (
              <article
                key={`${item.measure}|${item.scope}`}
                className="px-4 py-4 sm:px-5"
                data-testid={`card-health-${item.measure}-${item.scope}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-[13px] font-semibold">{item.title}</h3>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {item.scope === "all" ? "Sunday total" : item.scope}
                    </p>
                  </div>
                  <StatusPill status={item.status} label={statusLabel[item.status]} />
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-[12px] sm:grid-cols-4">
                  <div>
                    <dt className="text-muted-foreground">Current</dt>
                    <dd className="mt-0.5 font-mono font-medium tabular-nums">
                      {formatMetricValue(item.currentValue, item.unit)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Reference</dt>
                    <dd className="mt-0.5 font-mono tabular-nums">
                      {formatMetricValue(item.referenceValue, item.unit)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Difference</dt>
                    <dd className="mt-0.5 font-mono tabular-nums">
                      {item.difference === null
                        ? "Unavailable"
                        : `${item.difference > 0 ? "+" : ""}${formatMetricValue(item.difference, item.unit)}`}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Data freshness</dt>
                    <dd className="mt-0.5">
                      {item.freshness ? formatDate(item.freshness, true) : "Unavailable"}
                    </dd>
                  </div>
                </dl>
                <p
                  className="mt-3 text-[12px] text-muted-foreground"
                  data-testid="text-health-reason"
                >
                  {item.reason}
                </p>
                <p
                  className="mt-1 text-[11px] text-muted-foreground"
                  data-testid="text-health-change"
                >
                  What changed: {ruleChange(item)}
                </p>
                {item.ruleVersion !== null && (
                  <p className="mt-1 font-mono text-[10.5px] text-muted-foreground">
                    Rule v{item.ruleVersion}
                    {item.effectiveFrom ? ` · effective ${formatDate(item.effectiveFrom)}` : ""}
                  </p>
                )}
                {history.length > 1 && (
                  <details className="mt-3 text-[11px]">
                    <summary className="cursor-pointer font-medium">
                      Recent rule and status history
                    </summary>
                    <ol className="mt-2 space-y-1 border-l pl-3 text-muted-foreground">
                      {history.map((entry) => (
                        <li key={`${entry.week}-${entry.ruleVersion ?? "none"}`}>
                          {formatDate(entry.week)} · {statusLabel[entry.status]}
                          {entry.ruleVersion ? ` · v${entry.ruleVersion}` : ""}
                          {entry.whatChanged ? ` · ${entry.whatChanged}` : ""}
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </article>
            );
          })}
          {query.isRefetchError && (
            <p role="alert" className="px-5 py-3 text-[12px] text-amber-800">
              Refresh failed. Showing the last loaded result.
            </p>
          )}
        </div>
      )}
    </Panel>
  );
}
