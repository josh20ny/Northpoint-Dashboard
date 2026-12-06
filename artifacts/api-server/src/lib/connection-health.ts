import type { ConnectionHealth, ConnectionHealthIndicator } from "@workspace/api-zod";
import { chicagoDate, shiftDate } from "./attendance-calculation";

export const CONNECTION_HEALTH_DEFINITION =
  "Connection is healthy when more people express interest in a group, they join sooner, and active groups and distinct participants grow year over year.";

export type ConnectionHealthPolicy = {
  interestWindowWeeks: number;
  timingCohortWeeks: number;
  matchedFollowupDays: number;
  minimumParticipants: number;
  minimumConversions: number;
  yearComparisonWeeks: number;
  compositeCount: number;
  definition: string;
};

export const CONNECTION_HEALTH_POLICY: ConnectionHealthPolicy = {
  interestWindowWeeks: 13,
  timingCohortWeeks: 13,
  matchedFollowupDays: 90,
  minimumParticipants: 5,
  minimumConversions: 3,
  yearComparisonWeeks: 52,
  compositeCount: 3,
  definition: CONNECTION_HEALTH_DEFINITION,
};

export type ConnectionHealthSubmission = {
  personId: string | null;
  submittedAt: string;
};

export type ConnectionHealthMembership = {
  personId: string;
  joinedAt: string;
};

export type ConnectionHealthMetric = {
  measure: "group_count" | "group_participants";
  week: string;
  value: number | null;
  quality: string;
};

export type ConnectionHealthEvidence = {
  week: string;
  submissions: ConnectionHealthSubmission[];
  memberships: ConnectionHealthMembership[];
  metrics: ConnectionHealthMetric[];
  formSourceReady: boolean;
  groupsSourceReady: boolean;
};

type HealthStatus = ConnectionHealthIndicator["status"];
type IndicatorKey = ConnectionHealthIndicator["key"];
type IndicatorUnit = ConnectionHealthIndicator["unit"];

const statusFromChange = (current: number, reference: number): HealthStatus =>
  current > reference ? "healthy" : current < reference ? "at_risk" : "watch";

function daysBetween(from: string, to: string) {
  return (Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function periodsForVolume(anchor: string, weeks: number) {
  const days = weeks * 7 - 1;
  const currentEnd = anchor;
  const currentStart = shiftDate(currentEnd, -days);
  const referenceEnd = shiftDate(currentStart, -1);
  const referenceStart = shiftDate(referenceEnd, -days);
  return { currentStart, currentEnd, referenceStart, referenceEnd };
}

function latestSundayOnOrBefore(day: string) {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  return shiftDate(day, -weekday);
}

function periodsForTiming(anchor: string, policy: ConnectionHealthPolicy) {
  // Advance the 13-week cohorts weekly, but only compare cohorts whose final
  // submitted Sunday has had at least the full 90-day follow-up.
  const currentEnd = latestSundayOnOrBefore(shiftDate(anchor, -policy.matchedFollowupDays));
  const days = policy.timingCohortWeeks * 7 - 1;
  const currentStart = shiftDate(currentEnd, -days);
  const referenceEnd = shiftDate(currentStart, -1);
  const referenceStart = shiftDate(referenceEnd, -days);
  return { currentStart, currentEnd, referenceStart, referenceEnd };
}

function dateRange(start: string, end: string) {
  return `${displayDate(start)}–${displayDate(end)}`;
}

function displayDate(value: string) {
  return new Date(`${value}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function emptyIndicator(
  key: IndicatorKey,
  title: string,
  definition: string,
  unit: IndicatorUnit,
  currentLabel: string,
  referenceLabel: string,
  reason: string,
): ConnectionHealthIndicator {
  return {
    key,
    title,
    status: "insufficient_data",
    definition,
    reason,
    unit,
    currentLabel,
    referenceLabel,
    currentValue: null,
    referenceValue: null,
    difference: null,
    currentSampleSize: null,
    referenceSampleSize: null,
    currentConversions: null,
    referenceConversions: null,
    currentShare: null,
    referenceShare: null,
  };
}

function metricAt(
  metrics: ConnectionHealthMetric[],
  measure: ConnectionHealthMetric["measure"],
  week: string,
) {
  return metrics.find((metric) => metric.measure === measure && metric.week === week);
}

function compareSnapshot(
  key: "group_count" | "group_participants",
  title: string,
  definition: string,
  unit: IndicatorUnit,
  currentWeek: string,
  referenceWeek: string,
  metrics: ConnectionHealthMetric[],
): ConnectionHealthIndicator {
  const current = metricAt(metrics, key, currentWeek);
  const reference = metricAt(metrics, key, referenceWeek);
  const currentLabel = `As of ${displayDate(currentWeek)}`;
  const referenceLabel = `As of ${displayDate(referenceWeek)}`;
  if (!current || !reference || current.value === null || reference.value === null) {
    return {
      ...emptyIndicator(
        key,
        title,
        definition,
        unit,
        currentLabel,
        referenceLabel,
        `A complete ${title.toLowerCase()} snapshot is not available for both dates.`,
      ),
      currentValue: current?.value ?? null,
      referenceValue: reference?.value ?? null,
    };
  }
  if (current.quality !== "complete" || reference.quality !== "complete") {
    return {
      ...emptyIndicator(
        key,
        title,
        definition,
        unit,
        currentLabel,
        referenceLabel,
        `Both dates need complete source coverage; current is ${current.quality} and reference is ${reference.quality}.`,
      ),
      currentValue: current.value,
      referenceValue: reference.value,
      difference: current.value - reference.value,
    };
  }
  const difference = current.value - reference.value;
  return {
    ...emptyIndicator(
      key,
      title,
      definition,
      unit,
      currentLabel,
      referenceLabel,
      difference > 0
        ? `${title} increased by ${difference.toLocaleString("en-US")} since the reference Sunday.`
        : difference < 0
          ? `${title} decreased by ${Math.abs(difference).toLocaleString("en-US")} since the reference Sunday.`
          : `${title} is unchanged from the reference Sunday.`,
    ),
    status: statusFromChange(current.value, reference.value),
    currentValue: current.value,
    referenceValue: reference.value,
    difference,
  };
}

type CohortSummary = {
  participants: number;
  conversions: number;
  share: number | null;
  medianDays: number | null;
  unlinked: number;
};

function summarizeCohort(
  submissions: ConnectionHealthSubmission[],
  memberships: ConnectionHealthMembership[],
  start: string,
  end: string,
  followupDays: number,
): CohortSummary {
  const people = new Map<string, string>();
  let unlinked = 0;
  for (const submission of submissions) {
    const submittedDay = chicagoDate(new Date(submission.submittedAt));
    if (submittedDay < start || submittedDay > end) continue;
    if (!submission.personId) {
      unlinked += 1;
      continue;
    }
    const earlier = people.get(submission.personId);
    if (!earlier || submittedDay < earlier) people.set(submission.personId, submittedDay);
  }

  const membershipsByPerson = new Map<string, string[]>();
  for (const membership of memberships) {
    const days = membershipsByPerson.get(membership.personId) ?? [];
    days.push(membership.joinedAt);
    membershipsByPerson.set(membership.personId, days);
  }
  for (const days of membershipsByPerson.values()) days.sort();

  const lags: number[] = [];
  for (const [personId, submittedDay] of people) {
    const limit = shiftDate(submittedDay, followupDays);
    const joinedAt = membershipsByPerson
      .get(personId)
      ?.find((joined) => joined >= submittedDay && joined <= limit);
    if (joinedAt) lags.push(daysBetween(submittedDay, joinedAt));
  }
  return {
    participants: people.size + unlinked,
    conversions: lags.length,
    share: people.size + unlinked > 0 ? (lags.length / (people.size + unlinked)) * 100 : null,
    medianDays: median(lags),
    unlinked,
  };
}

function timedIndicator(
  periods: ReturnType<typeof periodsForTiming>,
  evidence: ConnectionHealthEvidence,
  policy: ConnectionHealthPolicy,
): ConnectionHealthIndicator {
  const current = summarizeCohort(
    evidence.submissions,
    evidence.memberships,
    periods.currentStart,
    periods.currentEnd,
    policy.matchedFollowupDays,
  );
  const reference = summarizeCohort(
    evidence.submissions,
    evidence.memberships,
    periods.referenceStart,
    periods.referenceEnd,
    policy.matchedFollowupDays,
  );
  const currentLabel = `${dateRange(periods.currentStart, periods.currentEnd)} · 90-day follow-up`;
  const referenceLabel = `${dateRange(periods.referenceStart, periods.referenceEnd)} · 90-day follow-up`;
  const enough =
    current.participants >= policy.minimumParticipants &&
    reference.participants >= policy.minimumParticipants &&
    current.conversions >= policy.minimumConversions &&
    reference.conversions >= policy.minimumConversions;
  const difference =
    current.medianDays === null || reference.medianDays === null
      ? null
      : current.medianDays - reference.medianDays;
  const status: HealthStatus =
    !enough ||
    current.unlinked > 0 ||
    reference.unlinked > 0 ||
    !evidence.formSourceReady ||
    !evidence.groupsSourceReady
      ? "insufficient_data"
      : difference === null
        ? "insufficient_data"
        : difference < 0
          ? "healthy"
          : difference > 0
            ? "at_risk"
            : "watch";
  const reason = !evidence.formSourceReady
    ? "A complete Planning Center form scan with valid submission dates is required."
    : !evidence.groupsSourceReady
      ? "A complete Groups membership scan with valid join dates is required."
      : current.unlinked > 0 || reference.unlinked > 0
        ? "Some form responses in these cohorts are not linked to a person, so their join timing cannot be evaluated."
        : !enough
          ? `Each cohort needs at least ${policy.minimumParticipants} people and ${policy.minimumConversions} joins; recent has ${current.participants} people and ${current.conversions} joins, reference has ${reference.participants} and ${reference.conversions}.`
          : difference! < 0
            ? `Median time to join decreased by ${Math.abs(difference!)} days.`
            : difference! > 0
              ? `Median time to join increased by ${difference} days.`
              : "Median time to join is unchanged.";
  return {
    ...emptyIndicator(
      "time_to_join",
      "Time from interest to joining",
      "The median time from the group-interest form to an eligible PCO group membership should decrease.",
      "days",
      currentLabel,
      referenceLabel,
      reason,
    ),
    status,
    currentValue: current.medianDays,
    referenceValue: reference.medianDays,
    difference,
    currentSampleSize: current.participants,
    referenceSampleSize: reference.participants,
    currentConversions: current.conversions,
    referenceConversions: reference.conversions,
    currentShare: current.share,
    referenceShare: reference.share,
  };
}

function volumeIndicator(
  periods: ReturnType<typeof periodsForVolume>,
  evidence: ConnectionHealthEvidence,
): ConnectionHealthIndicator {
  const count = (start: string, end: string) => {
    const people = new Set<string>();
    let unlinked = 0;
    for (const submission of evidence.submissions) {
      const day = chicagoDate(new Date(submission.submittedAt));
      if (day < start || day > end) continue;
      if (submission.personId) people.add(submission.personId);
      else unlinked += 1;
    }
    return { people: people.size, unlinked };
  };
  const current = count(periods.currentStart, periods.currentEnd);
  const reference = count(periods.referenceStart, periods.referenceEnd);
  const currentLabel = `Recent: ${dateRange(periods.currentStart, periods.currentEnd)}`;
  const referenceLabel = `Previous: ${dateRange(periods.referenceStart, periods.referenceEnd)}`;
  const difference = current.people - reference.people;
  const enough = evidence.formSourceReady && current.unlinked === 0 && reference.unlinked === 0;
  return {
    ...emptyIndicator(
      "group_interest",
      "People expressing group interest",
      "More distinct people should complete the group-interest form than in the previous 13 weeks.",
      "people",
      currentLabel,
      referenceLabel,
      !evidence.formSourceReady
        ? "A complete Planning Center form scan with valid submission dates is required."
        : !enough
          ? "Some submissions are not linked to a person, so distinct people cannot be counted reliably."
          : difference > 0
            ? ` ${difference.toLocaleString("en-US")} more people expressed interest than in the previous 13 weeks.`
            : difference < 0
              ? `${Math.abs(difference).toLocaleString("en-US")} fewer people expressed interest than in the previous 13 weeks.`
              : "The number of people expressing interest is unchanged.",
    ),
    status: enough ? statusFromChange(current.people, reference.people) : "insufficient_data",
    currentValue: evidence.formSourceReady ? current.people : null,
    referenceValue: evidence.formSourceReady ? reference.people : null,
    difference: evidence.formSourceReady ? difference : null,
    currentSampleSize: current.people,
    referenceSampleSize: reference.people,
  };
}

export function evaluateConnectionHealth(
  evidence: ConnectionHealthEvidence,
  policy: ConnectionHealthPolicy = CONNECTION_HEALTH_POLICY,
): ConnectionHealth {
  const volumePeriods = periodsForVolume(evidence.week, policy.interestWindowWeeks);
  const timingPeriods = periodsForTiming(evidence.week, policy);
  const referenceWeek = shiftDate(evidence.week, -policy.yearComparisonWeeks * 7);
  const indicators: ConnectionHealthIndicator[] = [
    volumeIndicator(volumePeriods, evidence),
    timedIndicator(timingPeriods, evidence, policy),
    compareSnapshot(
      "group_count",
      "Active groups",
      "The number of active groups should increase compared with the same Sunday 52 weeks earlier.",
      "groups",
      evidence.week,
      referenceWeek,
      evidence.metrics,
    ),
    compareSnapshot(
      "group_participants",
      "Distinct active group participants",
      "The number of distinct people in eligible active groups should increase compared with the same Sunday 52 weeks earlier.",
      "people",
      evidence.week,
      referenceWeek,
      evidence.metrics,
    ),
  ];
  const insufficient = indicators.filter((indicator) => indicator.status === "insufficient_data");
  const healthy = indicators.filter((indicator) => indicator.status === "healthy").length;
  const atRisk = indicators.filter((indicator) => indicator.status === "at_risk").length;
  const status: ConnectionHealth["status"] = insufficient.length
    ? "insufficient_data"
    : healthy >= policy.compositeCount
      ? "healthy"
      : atRisk >= policy.compositeCount
        ? "at_risk"
        : "watch";
  const sourceQuality: ConnectionHealth["sourceQuality"] = !evidence.formSourceReady
    ? "missing"
    : !evidence.groupsSourceReady || insufficient.length > 0
      ? "partial"
      : "complete";
  const sourceNote = !evidence.formSourceReady
    ? "A completed People sync with valid dates for the approved group-interest form is required."
    : !evidence.groupsSourceReady
      ? "A complete Groups membership sync with valid join dates is required for time-to-join."
      : insufficient.length
        ? `${insufficient.map((indicator) => indicator.title).join(", ")} need more complete history or evidence.`
        : "All four indicators have complete source evidence.";
  const reason =
    status === "healthy"
      ? "At least three of the four Connection indicators are Healthy."
      : status === "at_risk"
        ? "At least three of the four Connection indicators are At Risk."
        : status === "watch"
          ? "The Connection indicators are mixed or unchanged."
          : `Overall health is not scored because ${insufficient.map((indicator) => indicator.title).join(", ")} lack sufficient evidence.`;
  return {
    week: evidence.week,
    status,
    definition: policy.definition,
    reason,
    sourceQuality,
    sourceNote,
    cohortCurrentStart: timingPeriods.currentStart,
    cohortCurrentEnd: timingPeriods.currentEnd,
    cohortReferenceStart: timingPeriods.referenceStart,
    cohortReferenceEnd: timingPeriods.referenceEnd,
    matchedAgeDays: policy.matchedFollowupDays,
    indicators,
  };
}
