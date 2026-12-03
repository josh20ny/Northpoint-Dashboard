import type { KidsStudentHealth, KidsStudentHealthIndicator } from "@workspace/api-client-react";
import { StatusPill } from "@/components/kit";

const statusLabels: Record<KidsStudentHealth["status"], string> = {
  healthy: "Healthy",
  watch: "Watch",
  at_risk: "At Risk",
  insufficient_data: "Insufficient data",
};

const indicatorStatusLabels: Record<KidsStudentHealthIndicator["status"], string> = {
  healthy: "Healthy",
  watch: "Watch",
  at_risk: "At Risk",
  insufficient_data: "Insufficient data",
};

const formatNumber = (value: number | null, maximumFractionDigits = 1) =>
  value === null ? "Unavailable" : value.toLocaleString("en-US", { maximumFractionDigits });

function formatValue(value: number | null, unit: KidsStudentHealthIndicator["unit"]) {
  if (value === null) return "Unavailable";
  const number = formatNumber(value, unit === "people" ? 0 : 1);
  if (unit === "percent") return `${number}%`;
  if (unit === "days") return `${number} ${value === 1 ? "day" : "days"}`;
  return `${number} people`;
}

function formatChange(indicator: KidsStudentHealthIndicator) {
  if (indicator.difference === null) return "Unavailable";
  const difference = Math.abs(indicator.difference) < 0.05 ? 0 : indicator.difference;
  const sign = difference > 0 ? "+" : difference < 0 ? "−" : "";
  const amount = formatValue(Math.abs(difference), indicator.unit);
  return indicator.unit === "percent"
    ? `${sign}${formatNumber(Math.abs(difference), 1)} percentage points`
    : `${sign}${amount}`;
}

function SampleContext({ indicator }: { indicator: KidsStudentHealthIndicator }) {
  if (indicator.currentSampleSize === null || indicator.referenceSampleSize === null) return null;
  if (indicator.key === "attendance") {
    return (
      <p className="mt-2 text-[10px] text-muted-foreground">
        Recent: {indicator.currentSampleSize}/4 Sundays with totals · Reference:{" "}
        {indicator.referenceSampleSize}/4
      </p>
    );
  }
  if (
    indicator.currentConversions === null ||
    indicator.referenceConversions === null ||
    indicator.currentShare === null ||
    indicator.referenceShare === null
  ) {
    return null;
  }
  return (
    <dl className="mt-2 grid grid-cols-2 gap-2 border-t pt-2 text-[10px]">
      <div>
        <dt className="text-muted-foreground">Recent conversion</dt>
        <dd className="mt-0.5 font-mono tabular-nums">
          {indicator.currentConversions} / {indicator.currentSampleSize} ·{" "}
          {formatValue(indicator.currentShare, "percent")}
        </dd>
      </div>
      <div>
        <dt className="text-muted-foreground">Reference conversion</dt>
        <dd className="mt-0.5 font-mono tabular-nums">
          {indicator.referenceConversions} / {indicator.referenceSampleSize} ·{" "}
          {formatValue(indicator.referenceShare, "percent")}
        </dd>
      </div>
    </dl>
  );
}

function IndicatorCard({ indicator }: { indicator: KidsStudentHealthIndicator }) {
  return (
    <article
      className="rounded-lg border bg-background/70 p-3.5"
      data-testid={`card-kids-student-indicator-${indicator.key}`}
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
          <dt className="text-[10px] leading-4 text-muted-foreground">Recent</dt>
          <dd className="mt-0.5 font-mono text-[14px] font-medium tabular-nums">
            {formatValue(indicator.currentValue, indicator.unit)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[10px] leading-4 text-muted-foreground">Reference</dt>
          <dd className="mt-0.5 font-mono text-[14px] font-medium tabular-nums">
            {formatValue(indicator.referenceValue, indicator.unit)}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-[10px] leading-4 text-muted-foreground">Difference</dt>
          <dd className="mt-0.5 font-mono text-[11px] tabular-nums">{formatChange(indicator)}</dd>
        </div>
      </dl>
      <SampleContext indicator={indicator} />
    </article>
  );
}

function readableDate(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function KidsStudentHealthCard({ health }: { health: KidsStudentHealth }) {
  return (
    <div data-testid="card-kids-student-health">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-4 sm:px-5">
        <div className="max-w-3xl">
          <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
            Overall ministry health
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
          className="border-b bg-amber-50/70 px-4 py-3 text-[11px] leading-relaxed text-amber-950 sm:px-5"
          role="status"
          data-testid="text-kids-student-source-quality"
        >
          {health.pendingReviewCount > 0
            ? `${health.pendingReviewCount.toLocaleString("en-US")} relevant Check-In records still need review. Unresolved records are excluded. Eligible indicators show provisional statuses that may change after review. Sunday attendance uses every available weekly total, including partial values.`
            : health.sourceQuality === "missing"
              ? "The Check-In source is not ready, so Check-In-based indicators cannot be scored. Sunday attendance can still use published partial totals when available."
              : "Some source history or ministry attribution is incomplete. Sunday attendance uses available totals, including partial values; affected statuses are provisional and may change as the source is corrected."}
        </div>
      )}

      <div className="border-b px-4 py-3 sm:px-5">
        <p className="text-[10.5px] font-medium text-muted-foreground">Matched-age cohorts</p>
        <p className="mt-1 text-[11px] leading-relaxed">
          Recent first visits: {readableDate(health.cohortCurrentStart)}–{" "}
          {readableDate(health.cohortCurrentEnd)} · Previous:{" "}
          {readableDate(health.cohortReferenceStart)}– {readableDate(health.cohortReferenceEnd)}
        </p>
        <p className="mt-0.5 text-[10px] text-muted-foreground">
          Each first-time group is followed for the same {health.matchedAgeDays} days.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3">
        {health.indicators.map((indicator) => (
          <IndicatorCard key={indicator.key} indicator={indicator} />
        ))}
      </div>

      <footer className="border-t bg-muted/55 px-4 py-3 sm:px-5">
        <p className="text-[11.5px] leading-[1.55] text-foreground">{health.definition}</p>
        <p className="mt-1 text-[10.5px] leading-4 text-muted-foreground">
          First-time means the earliest eligible attendee Check-In (regular or guest) across Waumba
          Land, UpStreet, Transit, and InsideOut in available linked history. Returns and regular
          attendance can include any linked PCO Check-In. Regular means attending at least two of
          any three Sundays.
        </p>
      </footer>
    </div>
  );
}
