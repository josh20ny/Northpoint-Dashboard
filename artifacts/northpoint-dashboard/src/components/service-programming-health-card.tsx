import type { ServiceProgrammingHealth } from "@workspace/api-client-react";
import { StatusPill } from "@/components/kit";

const statusLabels: Record<ServiceProgrammingHealth["status"], string> = {
  healthy: "Healthy",
  watch: "Watch",
  at_risk: "At Risk",
  insufficient_data: "Not enough data",
};

const directionLabels = {
  positive: "Positive",
  negative: "Negative",
  neutral: "Mixed or neutral",
  insufficient_data: "Not enough data",
} as const;

function directionStatus(direction: ServiceProgrammingHealth["recentTrend"]["direction"]) {
  if (direction === "positive") return "healthy";
  if (direction === "negative") return "at_risk";
  if (direction === "neutral") return "watch";
  return "insufficient_data";
}

function formatAverage(value: number | null) {
  return value === null
    ? "Unavailable"
    : value.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

function formatPercent(value: number | null) {
  if (value === null) return "Unavailable";
  const rounded = Math.abs(value) < 0.05 ? 0 : value;
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(1)}%`;
}

function ComparisonCard({
  title,
  description,
  signal,
  currentLabel,
  referenceLabel,
}: {
  title: string;
  description: string;
  signal: ServiceProgrammingHealth["recentTrend"];
  currentLabel: string;
  referenceLabel: string;
}) {
  return (
    <article className="rounded-lg border bg-background/70 p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-[12px] font-semibold leading-4">{title}</h3>
          <p className="mt-1 text-[10.5px] leading-4 text-muted-foreground">{description}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <StatusPill
            status={directionStatus(signal.direction)}
            label={directionLabels[signal.direction]}
          />
          <span className="font-mono text-[11px] font-medium tabular-nums">
            {formatPercent(signal.percentChange)}
          </span>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 border-t pt-2.5">
        <div className="min-w-0">
          <dt className="text-[10px] leading-4 text-muted-foreground">{currentLabel}</dt>
          <dd className="mt-0.5 font-mono text-[15px] font-medium tabular-nums">
            {formatAverage(signal.currentAverage)}
          </dd>
          <span className="text-[10px] text-muted-foreground">people on average</span>
        </div>
        <div className="min-w-0">
          <dt className="text-[10px] leading-4 text-muted-foreground">{referenceLabel}</dt>
          <dd className="mt-0.5 font-mono text-[15px] font-medium tabular-nums">
            {formatAverage(signal.referenceAverage)}
          </dd>
          <span className="text-[10px] text-muted-foreground">people on average</span>
        </div>
      </dl>
      <p className="mt-2 text-[10.5px] leading-4 text-muted-foreground">{signal.reason}</p>
    </article>
  );
}

export function ServiceProgrammingHealthCard({ health }: { health: ServiceProgrammingHealth }) {
  return (
    <div data-testid="card-service-programming-health">
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-4 sm:px-5">
        <div className="max-w-xl">
          <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
            Adult Sunday attendance
          </p>
          <div className="mt-1.5">
            <StatusPill status={health.status} label={statusLabels[health.status]} />
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-muted-foreground">{health.reason}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 px-4 pb-4 sm:grid-cols-2 sm:px-5">
        <ComparisonCard
          title="Recent momentum"
          description="Latest four completed Sundays vs the preceding four-week average"
          signal={health.recentTrend}
          currentLabel="Latest 4-week average"
          referenceLabel="Previous 4-week average"
        />
        <ComparisonCard
          title="Year over year"
          description="Same-numbered Sundays compared with the prior year"
          signal={health.yearOverYear}
          currentLabel="Matched current-year average"
          referenceLabel="Matched prior-year average"
        />
      </div>

      <footer className="border-t bg-muted/55 px-4 py-3 sm:px-5">
        <p className="text-[11.5px] leading-[1.55] text-foreground">{health.definition}</p>
        <p className="mt-1 text-[10.5px] leading-4 text-muted-foreground">
          Both indicators positive means Healthy; both negative means At Risk; mixed or neutral
          means Watch. Year-over-year signals need at least three of the latest four comparable
          Sundays to move in the same direction, with the matched average confirming it.
        </p>
      </footer>
    </div>
  );
}
