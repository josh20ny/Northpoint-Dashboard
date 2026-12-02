import type { ServiceProgrammingHealth, ServiceProgrammingHealthSignal } from "@workspace/api-zod";

export const SERVICE_PROGRAMMING_HEALTH_DEFINITION =
  "The Service Programming Division is healthy when adult Sunday attendance is trending upward over time and is consistently growing year over year.";

export type ServiceProgrammingHealthPolicy = {
  recentWindowWeeks: number;
  minimumCompleteWeeks: number;
  minimumPositiveYearWeeks: number;
  definition: string;
};

export const SERVICE_PROGRAMMING_HEALTH_POLICY: ServiceProgrammingHealthPolicy = {
  recentWindowWeeks: 4,
  minimumCompleteWeeks: 3,
  minimumPositiveYearWeeks: 3,
  definition: SERVICE_PROGRAMMING_HEALTH_DEFINITION,
};

type AttendanceHealthWeek = {
  week: string;
  value: number | null;
  quality: string;
  priorWeek?: string | null;
  priorValue?: number | null;
  yearComparisonStatus?: string;
};

type ReferenceValues = Map<string, number[]>;

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function percentChange(current: number | null, reference: number | null) {
  return current === null || reference === null || reference === 0
    ? null
    : ((current - reference) / reference) * 100;
}

function signal(
  direction: ServiceProgrammingHealthSignal["direction"],
  currentAverage: number | null,
  referenceAverage: number | null,
  currentWeeks: number,
  referenceWeeks: number,
  reason: string,
  counts: Pick<
    ServiceProgrammingHealthSignal,
    "positiveWeeks" | "negativeWeeks" | "comparableWeeks"
  > = { positiveWeeks: null, negativeWeeks: null, comparableWeeks: null },
): ServiceProgrammingHealthSignal {
  const change =
    currentAverage === null || referenceAverage === null ? null : currentAverage - referenceAverage;
  return {
    direction,
    currentAverage,
    referenceAverage,
    change,
    percentChange: percentChange(currentAverage, referenceAverage),
    currentWeeks,
    referenceWeeks,
    ...counts,
    reason,
  };
}

function completeValues(weeks: AttendanceHealthWeek[]) {
  return weeks
    .filter(
      (week): week is AttendanceHealthWeek & { value: number } =>
        week.quality === "complete" && week.value !== null,
    )
    .map((week) => week.value);
}

function currentAndPriorYearValue(
  week: AttendanceHealthWeek,
  references: ReferenceValues,
): number | null {
  if (week.quality !== "complete" || week.value === null || !week.priorWeek) return null;
  if (week.priorValue != null) return week.priorValue;
  if (week.yearComparisonStatus !== "missing_baseline") return null;
  const values = [...new Set(references.get(week.priorWeek) ?? [])];
  return values.length === 1 ? values[0]! : null;
}

/**
 * Evaluates the current code-defined policy. Passing policy separately keeps the
 * calculation independent from its configuration source, so a future approved
 * user-adjustable source can reuse this evaluator without changing attendance math.
 */
export function evaluateServiceProgrammingHealth(
  weeks: AttendanceHealthWeek[],
  anchor: string,
  references: ReferenceValues = new Map(),
  policy: ServiceProgrammingHealthPolicy = SERVICE_PROGRAMMING_HEALTH_POLICY,
): ServiceProgrammingHealth {
  const completedTimeline = weeks
    .filter((week) => week.week <= anchor)
    .sort((a, b) => a.week.localeCompare(b.week));
  const anchorIndex = completedTimeline.findIndex((week) => week.week === anchor);
  const recentBlock =
    anchorIndex >= 0 ? completedTimeline.slice(Math.max(0, anchorIndex - 3), anchorIndex + 1) : [];
  const previousBlock =
    anchorIndex >= 0
      ? completedTimeline.slice(Math.max(0, anchorIndex - 7), Math.max(0, anchorIndex - 3))
      : [];
  const recentValues = completeValues(recentBlock);
  const previousValues = completeValues(previousBlock);
  const recentAverage = average(recentValues);
  const previousAverage = average(previousValues);
  const enoughRecent =
    recentValues.length >= policy.minimumCompleteWeeks &&
    previousValues.length >= policy.minimumCompleteWeeks;
  const recentDirection: ServiceProgrammingHealthSignal["direction"] = !enoughRecent
    ? "insufficient_data"
    : recentAverage! > previousAverage!
      ? "positive"
      : recentAverage! < previousAverage!
        ? "negative"
        : "neutral";
  const recentTrend = signal(
    recentDirection,
    recentAverage,
    previousAverage,
    recentValues.length,
    previousValues.length,
    enoughRecent
      ? `${recentValues.length} of 4 latest Sundays and ${previousValues.length} of 4 preceding Sundays are complete.`
      : `At least 3 complete Sundays are needed in each window; found ${recentValues.length} of 4 and ${previousValues.length} of 4.`,
  );

  const matched = recentBlock.flatMap((week) => {
    const baseline = currentAndPriorYearValue(week, references);
    return week.quality === "complete" && week.value !== null && baseline !== null
      ? [{ current: week.value, baseline }]
      : [];
  });
  const matchedCurrentAverage = average(matched.map((week) => week.current));
  const matchedBaselineAverage = average(matched.map((week) => week.baseline));
  const positiveWeeks = matched.filter((week) => week.current > week.baseline).length;
  const negativeWeeks = matched.filter((week) => week.current < week.baseline).length;
  const enoughYearOverYear = matched.length >= policy.minimumCompleteWeeks;
  const yearOverYearDirection: ServiceProgrammingHealthSignal["direction"] = !enoughYearOverYear
    ? "insufficient_data"
    : matchedCurrentAverage! > matchedBaselineAverage! &&
        positiveWeeks >= policy.minimumPositiveYearWeeks
      ? "positive"
      : matchedCurrentAverage! < matchedBaselineAverage! &&
          negativeWeeks >= policy.minimumPositiveYearWeeks
        ? "negative"
        : "neutral";
  const yearOverYear = signal(
    yearOverYearDirection,
    matchedCurrentAverage,
    matchedBaselineAverage,
    matched.length,
    matched.length,
    enoughYearOverYear
      ? `${positiveWeeks} of ${matched.length} matched weeks are above last year; ${negativeWeeks} are below.`
      : `At least 3 matched Sundays are needed for a year-over-year signal; found ${matched.length} of 4.`,
    {
      positiveWeeks,
      negativeWeeks,
      comparableWeeks: matched.length,
    },
  );

  const status: ServiceProgrammingHealth["status"] =
    recentDirection === "insufficient_data" || yearOverYearDirection === "insufficient_data"
      ? "insufficient_data"
      : recentDirection === "positive" && yearOverYearDirection === "positive"
        ? "healthy"
        : recentDirection === "negative" && yearOverYearDirection === "negative"
          ? "at_risk"
          : "watch";
  const reason =
    status === "healthy"
      ? "Recent momentum and year-over-year attendance are both positive."
      : status === "at_risk"
        ? "Recent momentum and year-over-year attendance are both negative."
        : status === "watch"
          ? "The recent and year-over-year attendance signals are mixed or neutral."
          : "There is not enough complete and comparable attendance history to classify health.";

  return {
    week: anchor,
    status,
    definition: policy.definition,
    reason,
    recentTrend,
    yearOverYear,
  };
}
