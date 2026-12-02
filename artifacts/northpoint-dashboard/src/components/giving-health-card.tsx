import type { GivingHealth } from "@workspace/api-client-react";
import { StatusPill } from "@/components/kit";

type GivingComparison = GivingHealth["indicators"][number]["comparisons"][number];

const healthLabels: Record<GivingHealth["status"], string> = {
  healthy: "Healthy",
  watch: "Watch",
  at_risk: "At Risk",
  insufficient_data: "Insufficient data",
};

const indicatorLabels: Record<GivingHealth["indicators"][number]["status"], string> = {
  healthy: "Healthy",
  watch: "Watch",
  at_risk: "At Risk",
  insufficient_data: "Insufficient data",
};

function unitKind(unit: string) {
  const normalized = unit.trim().toLowerCase();
  if (["usd", "dollar", "dollars", "$"].includes(normalized)) return "currency";
  if (["people", "person", "participants", "givers", "count"].includes(normalized)) return "count";
  if (["day", "days"].includes(normalized)) return "days";
  if (
    [
      "%",
      "percent",
      "percentage",
      "percentage_share",
      "percentage share",
      "percent_share",
      "percent share",
      "percentage_point",
      "percentage_points",
      "percentage point",
      "percentage points",
      "share",
    ].includes(normalized)
  ) {
    return "share";
  }
  return "other";
}

function displayValue(value: number | null, unit: string) {
  if (value === null) return "Unavailable";
  const kind = unitKind(unit);
  if (kind === "currency") {
    return value.toLocaleString("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 2,
    });
  }
  const formatted = value.toLocaleString("en-US", {
    maximumFractionDigits: kind === "count" ? 0 : 2,
  });
  if (kind === "count") return `${formatted} people`;
  if (kind === "days") return `${formatted} ${Math.abs(value) === 1 ? "day" : "days"}`;
  if (kind === "share") return `${formatted}%`;
  return unit ? `${formatted} ${unit}` : formatted;
}

function displayAbsoluteChange(value: number | null, unit: string) {
  if (value === null) return "Unavailable";
  const rounded = Math.abs(value) < 0.000001 ? 0 : value;
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  const amount = displayValue(Math.abs(rounded), unit);
  return unitKind(unit) === "share"
    ? `${sign}${Math.abs(rounded).toLocaleString("en-US", { maximumFractionDigits: 2 })} percentage points`
    : `${sign}${amount}`;
}

function displayRelativeChange(value: number) {
  const rounded = Math.abs(value) < 0.05 ? 0 : value;
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(1)}%`;
}

function ComparisonRows({ comparison }: { comparison: GivingComparison }) {
  return (
    <div className="border-t pt-2.5">
      <p className="mb-2 text-[10.5px] font-medium leading-4 text-muted-foreground">
        {comparison.label}
      </p>
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 text-[10.5px]">
        <dt className="text-muted-foreground">Current</dt>
        <dd className="text-right font-mono tabular-nums">
          {displayValue(comparison.currentValue, comparison.unit)}
        </dd>
        <dt className="text-muted-foreground">Reference</dt>
        <dd className="text-right font-mono tabular-nums">
          {displayValue(comparison.referenceValue, comparison.unit)}
        </dd>
        <dt className="text-muted-foreground">Absolute change</dt>
        <dd className="text-right font-mono tabular-nums">
          {displayAbsoluteChange(comparison.change, comparison.unit)}
          {comparison.percentChange !== null && (
            <span className="mt-0.5 block font-sans text-[9.5px] text-muted-foreground">
              Relative: {displayRelativeChange(comparison.percentChange)}
            </span>
          )}
        </dd>
      </dl>
    </div>
  );
}

function CohortContext({ health }: { health: GivingHealth["indicators"][number] }) {
  if (
    !health.cohorts ||
    (health.key !== "second_gift_timing" && health.key !== "recurring_setup_timing")
  ) {
    return null;
  }
  const {
    commonAgeDays,
    currentParticipants,
    currentConverted,
    referenceParticipants,
    referenceConverted,
    currentPeriods,
    referencePeriods,
  } = health.cohorts;
  const quarterLabel = (period: string) => {
    const [year, quarter] = period.split("-Q");
    return `Q${quarter} ${year}`;
  };

  return (
    <div className="mt-3 border-t pt-2.5" data-testid={`text-giving-cohort-${health.key}`}>
      <p className="text-[10.5px] font-medium leading-4 text-muted-foreground">
        Matched-age quarterly cohorts · {commonAgeDays} {commonAgeDays === 1 ? "day" : "days"}
      </p>
      <p className="mt-1 text-[10px] leading-4 text-muted-foreground">
        Recent: {currentPeriods.map(quarterLabel).join(", ")} · Previous:{" "}
        {referencePeriods.map(quarterLabel).join(", ")}
      </p>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-[10px]">
        <div>
          <dt className="text-muted-foreground">Current converted</dt>
          <dd className="mt-0.5 font-mono tabular-nums">
            {currentConverted.toLocaleString("en-US")} /{" "}
            {currentParticipants.toLocaleString("en-US")} participants
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Reference converted</dt>
          <dd className="mt-0.5 font-mono tabular-nums">
            {referenceConverted.toLocaleString("en-US")} /{" "}
            {referenceParticipants.toLocaleString("en-US")} participants
          </dd>
        </div>
      </dl>
    </div>
  );
}

export function GivingHealthCard({ health }: { health: GivingHealth }) {
  return (
    <div data-testid="card-giving-health">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-4 sm:px-5">
        <div className="max-w-2xl">
          <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
            Overall giving health
          </p>
          <div className="mt-1.5">
            <StatusPill status={health.status} label={healthLabels[health.status]} />
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-foreground">{health.reason}</p>
          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
            {health.definition}
          </p>
        </div>
        <span className="font-mono text-[11px] text-muted-foreground">
          Week of{" "}
          {new Date(`${health.week}T12:00:00`).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          })}
        </span>
      </header>

      <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3">
        {health.indicators.map((indicator) => (
          <article
            key={indicator.key}
            className="rounded-lg border bg-background/70 p-3.5"
            data-testid={`card-giving-indicator-${indicator.key}`}
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-[12px] font-semibold leading-4">{indicator.title}</h3>
              <StatusPill status={indicator.status} label={indicatorLabels[indicator.status]} />
            </div>
            <p className="mt-1.5 text-[11px] leading-[1.55] text-muted-foreground">
              {indicator.definition}
            </p>
            <p className="mt-2 text-[11px] leading-[1.55] text-foreground">{indicator.reason}</p>

            {indicator.comparisons.length > 0 && (
              <div className="mt-3 space-y-3">
                {indicator.comparisons.map((comparison) => (
                  <ComparisonRows key={comparison.label} comparison={comparison} />
                ))}
              </div>
            )}
            <CohortContext health={indicator} />
          </article>
        ))}
      </div>
      <footer className="border-t bg-muted/55 px-4 py-3 sm:px-5">
        <p className="text-[10.5px] leading-relaxed text-muted-foreground">
          Giving health is shown in aggregate. This view does not display donor identities.
        </p>
      </footer>
    </div>
  );
}
