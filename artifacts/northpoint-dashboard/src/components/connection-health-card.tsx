import type { ConnectionHealth, ConnectionHealthIndicator } from "@workspace/api-client-react";
import { StatusPill } from "@/components/kit";

const statusLabels: Record<ConnectionHealth["status"], string> = {
  healthy: "Healthy",
  watch: "Watch",
  at_risk: "At Risk",
  insufficient_data: "Insufficient data",
};

const indicatorStatusLabels: Record<ConnectionHealthIndicator["status"], string> = {
  healthy: "Healthy",
  watch: "Watch",
  at_risk: "At Risk",
  insufficient_data: "Insufficient data",
};

function readableDate(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "America/Chicago",
  });
}

function formatValue(value: number | null, unit: ConnectionHealthIndicator["unit"]) {
  if (value === null) return "Unavailable";
  const number = value.toLocaleString("en-US", {
    maximumFractionDigits: unit === "days" ? 1 : 0,
  });
  if (unit === "days") return `${number} ${value === 1 ? "day" : "days"}`;
  if (unit === "groups") return `${number} ${value === 1 ? "group" : "groups"}`;
  return `${number} ${value === 1 ? "person" : "people"}`;
}

function formatChange(indicator: ConnectionHealthIndicator) {
  if (indicator.difference === null) return "Unavailable";
  const difference = Math.abs(indicator.difference) < 0.05 ? 0 : indicator.difference;
  const sign = difference > 0 ? "+" : difference < 0 ? "−" : "";
  const value = formatValue(Math.abs(difference), indicator.unit);
  return `${sign}${value}`;
}

function IndicatorCard({ indicator }: { indicator: ConnectionHealthIndicator }) {
  return (
    <article
      className="rounded-lg border bg-background/70 p-3.5"
      data-testid={`card-connection-health-indicator-${indicator.key}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-[12px] font-semibold leading-4">{indicator.title}</h3>
        <StatusPill status={indicator.status} label={indicatorStatusLabels[indicator.status]} />
      </div>
      <p className="mt-1.5 text-[11px] leading-[1.55] text-muted-foreground">
        {indicator.definition}
      </p>
      <p className="mt-2 text-[11px] leading-[1.55] text-foreground">{indicator.reason}</p>
      <dl className="mt-3 grid grid-cols-2 gap-2 border-t pt-2.5">
        <div className="min-w-0">
          <dt className="text-[10px] leading-4 text-muted-foreground">{indicator.currentLabel}</dt>
          <dd className="mt-0.5 font-mono text-[14px] font-medium tabular-nums">
            {formatValue(indicator.currentValue, indicator.unit)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[10px] leading-4 text-muted-foreground">
            {indicator.referenceLabel}
          </dt>
          <dd className="mt-0.5 font-mono text-[14px] font-medium tabular-nums">
            {formatValue(indicator.referenceValue, indicator.unit)}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-[10px] leading-4 text-muted-foreground">Difference</dt>
          <dd className="mt-0.5 font-mono text-[11px] tabular-nums">{formatChange(indicator)}</dd>
        </div>
      </dl>
      {indicator.key === "time_to_join" &&
        indicator.currentSampleSize !== null &&
        indicator.referenceSampleSize !== null && (
          <dl className="mt-2 grid grid-cols-2 gap-2 border-t pt-2 text-[10px]">
            <div>
              <dt className="text-muted-foreground">Recent cohort</dt>
              <dd className="mt-0.5 font-mono tabular-nums">
                {indicator.currentSampleSize} people
                {indicator.currentConversions !== null &&
                  ` · ${indicator.currentConversions} joined`}
              </dd>
              {indicator.currentShare !== null && (
                <dd className="mt-0.5 text-muted-foreground">
                  {indicator.currentShare.toFixed(1)}% joined within 90 days
                </dd>
              )}
            </div>
            <div>
              <dt className="text-muted-foreground">Earlier cohort</dt>
              <dd className="mt-0.5 font-mono tabular-nums">
                {indicator.referenceSampleSize} people
                {indicator.referenceConversions !== null &&
                  ` · ${indicator.referenceConversions} joined`}
              </dd>
              {indicator.referenceShare !== null && (
                <dd className="mt-0.5 text-muted-foreground">
                  {indicator.referenceShare.toFixed(1)}% joined within 90 days
                </dd>
              )}
            </div>
          </dl>
        )}
    </article>
  );
}

export function ConnectionHealthCard({ health }: { health: ConnectionHealth }) {
  return (
    <div data-testid="card-connection-health">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-4 sm:px-5">
        <div className="max-w-3xl">
          <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
            Overall Connection health
          </p>
          <div className="mt-1.5">
            <StatusPill status={health.status} label={statusLabels[health.status]} />
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-foreground">{health.reason}</p>
          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
            {health.definition}
          </p>
        </div>
        <span className="font-mono text-[11px] text-muted-foreground">
          Week of {readableDate(health.week)}
        </span>
      </header>

      {health.sourceQuality !== "complete" && (
        <div
          className="border-b bg-amber-50/70 px-4 py-3 text-[11px] leading-relaxed text-amber-950"
          role="status"
          data-testid="text-connection-health-source-quality"
        >
          {health.sourceNote}
        </div>
      )}

      <div className="border-b px-4 py-3 sm:px-5">
        <p className="text-[10.5px] font-medium text-muted-foreground">Matched-age cohorts</p>
        <p className="mt-1 text-[11px] leading-relaxed">
          Recent interest: {readableDate(health.cohortCurrentStart)}–
          {readableDate(health.cohortCurrentEnd)} · Previous:{" "}
          {readableDate(health.cohortReferenceStart)}–{readableDate(health.cohortReferenceEnd)}
        </p>
        <p className="mt-0.5 text-[10px] text-muted-foreground">
          Each form response has {health.matchedAgeDays} days of follow-up. Timing status needs at
          least five interested people and three joins in each cohort.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 sm:p-5">
        {health.indicators.map((indicator) => (
          <IndicatorCard key={indicator.key} indicator={indicator} />
        ))}
      </div>

      <footer className="border-t bg-muted/55 px-4 py-3 sm:px-5">
        <p className="text-[11.5px] leading-[1.55] text-foreground">{health.definition}</p>
        <p className="mt-1 text-[10.5px] leading-4 text-muted-foreground">
          Three or more Healthy indicators means Healthy; three or more At Risk means At Risk.
          Otherwise the result is Watch. If any indicator lacks reliable evidence, overall health is
          Insufficient data. Group totals compare the same Sunday 52 weeks earlier.
        </p>
      </footer>
    </div>
  );
}
