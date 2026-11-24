import type { MetricHealthEvaluation, MetricHealthRuleInput } from "@workspace/api-zod";

type MetricPoint = {
  ministry: string;
  measure: string;
  title: string;
  scope: string;
  week: string;
  value: number | null;
  unit: string;
  quality: string;
  denominator: number | null;
  sourceAsOf: string | null;
};

type RuleVersion = MetricHealthRuleInput & {
  id: string;
  version: number;
  effectiveFrom: string | null;
};

export function formatHealthNumber(value: number, unit: string): string {
  if (unit === "USD_minor") {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(value / 100);
  }
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value);
}

export function evaluateMetricHealth(
  rule: RuleVersion | null,
  identity: Pick<MetricPoint, "ministry" | "measure" | "title" | "scope" | "unit" | "week">,
  point: MetricPoint | undefined,
  previous: MetricPoint | undefined,
  whatChanged: string | null = null,
): MetricHealthEvaluation {
  const currentValue = point?.value ?? null;
  const referenceValue =
    rule?.referenceMode === "target" ? rule.targetValue : (previous?.value ?? null);
  const difference =
    currentValue !== null && referenceValue !== null ? currentValue - referenceValue : null;
  const freshness = point?.sourceAsOf ? new Date(point.sourceAsOf) : null;
  const base = {
    ...identity,
    currentValue,
    referenceValue,
    difference,
    freshness,
    ruleId: rule?.id ?? null,
    ruleVersion: rule?.version ?? null,
    effectiveFrom: rule?.effectiveFrom ?? null,
    whatChanged,
  };
  if (!rule) {
    return {
      ...base,
      status: "unconfigured",
      reason: "No health rule was effective for this reporting period.",
    };
  }
  if (!point) {
    return {
      ...base,
      status: "missing",
      reason: "No reported value is available; missing is not zero.",
    };
  }
  if (["stale", "invalidated"].includes(point.quality)) {
    return { ...base, status: "stale", reason: "The selected value is stale or no longer valid." };
  }
  if (point.quality === "partial") {
    return {
      ...base,
      status: "partial",
      reason: "The selected value is partial and is not scored.",
    };
  }
  if (point.quality === "insufficient") {
    return {
      ...base,
      status: "insufficient_data",
      reason: "The source marked this period as insufficient data.",
    };
  }
  if (point.value === null || ["missing", "unrecorded", "future"].includes(point.quality)) {
    return {
      ...base,
      status: "missing",
      reason: "No reported value is available; missing is not zero.",
    };
  }
  if (!["complete", "verified"].includes(point.quality)) {
    return {
      ...base,
      status: "insufficient_data",
      reason: "The selected value does not have usable evidence.",
    };
  }
  if (
    rule.minimumEvidence > 0 &&
    (point.denominator === null || point.denominator < rule.minimumEvidence)
  ) {
    return {
      ...base,
      status: "insufficient_data",
      reason:
        point.denominator === null
          ? `Evidence count is unavailable; at least ${rule.minimumEvidence} is required.`
          : `Only ${point.denominator} evidence items are available; ${rule.minimumEvidence} are required.`,
    };
  }

  const value = point.value;
  const assessed = rule.direction === "target" ? Math.abs(value - (rule.targetValue ?? 0)) : value;
  const status =
    rule.direction === "higher"
      ? assessed >= rule.greenThreshold
        ? "healthy"
        : assessed >= rule.yellowThreshold
          ? "watch"
          : "at_risk"
      : rule.direction === "lower"
        ? assessed <= rule.greenThreshold
          ? "healthy"
          : assessed <= rule.yellowThreshold
            ? "watch"
            : "at_risk"
        : assessed <= rule.greenThreshold
          ? "healthy"
          : assessed <= rule.yellowThreshold
            ? "watch"
            : "at_risk";
  const reason =
    rule.direction === "target"
      ? `Distance from target is ${formatHealthNumber(assessed, point.unit)}; healthy through ${formatHealthNumber(rule.greenThreshold, point.unit)}, watch through ${formatHealthNumber(rule.yellowThreshold, point.unit)}.`
      : rule.direction === "higher"
        ? `Value is ${formatHealthNumber(value, point.unit)}; healthy at or above ${formatHealthNumber(rule.greenThreshold, point.unit)}, watch at or above ${formatHealthNumber(rule.yellowThreshold, point.unit)}.`
        : `Value is ${formatHealthNumber(value, point.unit)}; healthy at or below ${formatHealthNumber(rule.greenThreshold, point.unit)}, watch at or below ${formatHealthNumber(rule.yellowThreshold, point.unit)}.`;
  return { ...base, status, reason };
}

export function sundayRange(start: string, end: string): string[] {
  const dates: string[] = [];
  for (let value = start; value <= end;) {
    dates.push(value);
    const next = new Date(`${value}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 7);
    value = next.toISOString().slice(0, 10);
  }
  return dates;
}

export function nextEffectiveRule<T extends { effectiveFrom: string | null; version: number }>(
  rules: T[],
  week: string,
): T | null {
  return (
    rules
      .filter((rule) => rule.effectiveFrom !== null && rule.effectiveFrom <= week)
      .sort(
        (a, b) =>
          (b.effectiveFrom ?? "").localeCompare(a.effectiveFrom ?? "") || b.version - a.version,
      )[0] ?? null
  );
}
