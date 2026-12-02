import type {
  GivingHealth,
  GivingHealthComparison,
  GivingHealthCohorts,
  GivingHealthIndicator,
  GivingHealthIndicatorKey,
  GivingHealthIndicatorStatus,
} from "@workspace/api-zod";
import type { SourceFact } from "./ministry-calculation";
import { chicagoDate, shiftDate } from "./attendance-calculation";

export type GivingFundMapping = {
  externalId: string;
  effectiveFrom: string;
  effectiveTo: string | null;
};

export type GivingHealthEvidence = {
  facts: SourceFact[];
  fundMappings: GivingFundMapping[];
  anchor: string;
  coverageStart: string | null;
  coverageEnd: string | null;
  historyComplete: boolean;
  sourceReady: boolean;
  sourceIssue?: string | null;
};

/**
 * Code-owned policy. Keep this separate from the evaluator so a future,
 * explicitly approved policy source can reuse the calculation contract.
 */
export type GivingHealthPolicy = {
  quarterlyCohortsToCompare: number;
  minimumTimingParticipantsPerQuarter: number;
  minimumTimingConversionsPerWindow: number;
  compositeHealthyCount: number;
  compositeAtRiskCount: number;
};

export const GIVING_HEALTH_POLICY: GivingHealthPolicy = {
  quarterlyCohortsToCompare: 3,
  minimumTimingParticipantsPerQuarter: 3,
  minimumTimingConversionsPerWindow: 3,
  compositeHealthyCount: 3,
  compositeAtRiskCount: 3,
};

const DEFINITIONS: Record<GivingHealthIndicatorKey, string> = {
  general_giving_dollars:
    "General Giving is healthy when both matched month-to-date and year-to-date giving are higher than their comparison periods.",
  general_giving_people:
    "General Giving is healthy when more distinct people give than in both the matched previous month and the same period last year.",
  first_time_givers:
    "First-time giving is healthy when more people make their first recorded Northpoint gift than in both matched comparison periods.",
  second_gift_timing:
    "This is healthy when recent first-time-giver quarterly cohorts return sooner for a second gift and a larger share has made one by the same follow-up age.",
  recurring_setup_timing:
    "This is healthy when recent first-time-giver quarterly cohorts start recurring giving sooner and a larger share has set up a schedule by the same follow-up age.",
};

const TITLES: Record<GivingHealthIndicatorKey, string> = {
  general_giving_dollars: "General Giving dollars",
  general_giving_people: "General Giving people",
  first_time_givers: "First-time givers",
  second_gift_timing: "First gift to second gift",
  recurring_setup_timing: "First gift to recurring setup",
};

const link = (fact: SourceFact, key: string) => {
  const data = fact.relationships[key]?.data;
  return data && !Array.isArray(data) ? data.id : null;
};

function explicitlyUnlinked(fact: SourceFact, key: string) {
  return fact.relationships[key]?.data === null;
}

function sourceDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const time = Date.parse(value);
  return Number.isFinite(time) ? chicagoDate(new Date(time)) : null;
}

function sourceInstant(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function dayNumber(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return Math.floor(Date.UTC(year!, month! - 1, day!) / 86_400_000);
}

function daysBetween(from: string, to: string) {
  return dayNumber(to) - dayNumber(from);
}

function monthStart(date: string) {
  return `${date.slice(0, 7)}-01`;
}

function monthShift(date: string, count: number) {
  const [year, month] = date.slice(0, 7).split("-").map(Number);
  const shifted = new Date(Date.UTC(year!, month! - 1 + count, 1, 12));
  return shifted.toISOString().slice(0, 10);
}

function daysInMonth(date: string) {
  const [year, month] = date.slice(0, 7).split("-").map(Number);
  return new Date(Date.UTC(year!, month!, 0, 12)).getUTCDate();
}

function addCalendarDays(date: string, count: number) {
  return shiftDate(date, count);
}

function matchedRanges(anchor: string) {
  const elapsedMonthDays = Number(anchor.slice(8, 10));
  const currentMonthStart = monthStart(anchor);
  const previousMonthStart = monthShift(anchor, -1);
  const monthDays = Math.min(elapsedMonthDays, daysInMonth(previousMonthStart));
  const previousYear = Number(anchor.slice(0, 4)) - 1;
  const month = Number(anchor.slice(5, 7));
  const day = Number(anchor.slice(8, 10));
  const previousYearMonthStart = `${previousYear}-${String(month).padStart(2, "0")}-01`;
  const previousYearMonthDays = Math.min(elapsedMonthDays, daysInMonth(previousYearMonthStart));
  const currentYearStart = `${anchor.slice(0, 4)}-01-01`;
  const previousYearStart = `${previousYear}-01-01`;
  const previousYearMonthCutoff = `${previousYear}-${String(month).padStart(2, "0")}-${String(Math.min(day, daysInMonth(previousYearMonthStart))).padStart(2, "0")}`;
  const yearDays = Math.min(
    daysBetween(currentYearStart, anchor) + 1,
    daysBetween(previousYearStart, previousYearMonthCutoff) + 1,
  );

  return {
    mtdCurrentMonthMatch: {
      start: currentMonthStart,
      end: addCalendarDays(currentMonthStart, monthDays - 1),
    },
    mtdPreviousMonth: {
      start: previousMonthStart,
      end: addCalendarDays(previousMonthStart, monthDays - 1),
    },
    mtdCurrentYearMatch: {
      start: currentMonthStart,
      end: addCalendarDays(currentMonthStart, previousYearMonthDays - 1),
    },
    mtdPreviousYear: {
      start: previousYearMonthStart,
      end: addCalendarDays(previousYearMonthStart, previousYearMonthDays - 1),
    },
    ytdCurrent: {
      start: currentYearStart,
      end: addCalendarDays(currentYearStart, yearDays - 1),
    },
    ytdPreviousYear: {
      start: previousYearStart,
      end: addCalendarDays(previousYearStart, yearDays - 1),
    },
  };
}

function covered(evidence: GivingHealthEvidence, range: { start: string; end: string }) {
  return (
    evidence.sourceReady &&
    !!evidence.coverageStart &&
    !!evidence.coverageEnd &&
    evidence.coverageStart <= range.start &&
    evidence.coverageEnd >= range.end
  );
}

function integer(value: unknown): number | null {
  const result =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : Number.NaN;
  return Number.isSafeInteger(result) ? result : null;
}

function donationParentId(fact: SourceFact) {
  return fact.sourceCollection?.match(/\/donations\/([^/]+)\/designations(?:\/|$)/)?.[1] ?? null;
}

function mappingActiveOnDate(mappings: GivingFundMapping[], date: string) {
  return mappings.some(
    (mapping) =>
      mapping.effectiveFrom <= date &&
      (mapping.effectiveTo === null || date <= mapping.effectiveTo),
  );
}

function mappedFund(fundId: string, date: string, mappings: GivingFundMapping[]) {
  return mappings.some(
    (mapping) =>
      mapping.externalId === fundId &&
      mapping.effectiveFrom <= date &&
      (mapping.effectiveTo === null || date <= mapping.effectiveTo),
  );
}

type GivingPeriodSummary = {
  cents: number;
  people: Set<string>;
  dollarsComplete: boolean;
  peopleComplete: boolean;
};

function summarizeGeneralGivingPeriod(
  facts: SourceFact[],
  mappings: GivingFundMapping[],
  range: { start: string; end: string },
): GivingPeriodSummary {
  const donations = facts.filter((fact) => fact.type === "Donation");
  const designations = new Map<string, SourceFact[]>();
  for (const fact of facts) {
    if (fact.type !== "Designation") continue;
    const donationId = donationParentId(fact);
    if (!donationId) continue;
    const rows = designations.get(donationId) ?? [];
    rows.push(fact);
    designations.set(donationId, rows);
  }

  let cents = 0;
  let dollarsComplete = true;
  let peopleComplete = true;
  const people = new Set<string>();
  for (let date = range.start; date <= range.end; date = addCalendarDays(date, 1)) {
    if (!mappingActiveOnDate(mappings, date)) {
      dollarsComplete = false;
      peopleComplete = false;
    }
  }

  for (const donation of donations) {
    if (
      donation.attributes.payment_status !== "succeeded" ||
      donation.attributes.refunded !== false
    )
      continue;
    const date = sourceDate(donation.attributes.received_at);
    if (!date) {
      dollarsComplete = false;
      peopleComplete = false;
      continue;
    }
    if (date < range.start || date > range.end) continue;
    const rows = designations.get(donation.id) ?? [];
    const amount = integer(donation.attributes.amount_cents);
    const currency = donation.attributes.amount_currency;
    let allocated = 0;
    let allocationsComplete = rows.length > 0 && amount !== null && typeof currency === "string";
    let gaveToGeneralGiving = false;
    let generalGivingCents = 0;

    for (const row of rows) {
      const rowAmount = integer(row.attributes.amount_cents);
      const fundId = link(row, "fund");
      if (
        rowAmount === null ||
        rowAmount < 0 ||
        !fundId ||
        row.attributes.amount_currency !== currency
      ) {
        allocationsComplete = false;
        continue;
      }
      allocated += rowAmount;
      if (rowAmount > 0 && mappedFund(fundId, date, mappings)) {
        gaveToGeneralGiving = true;
        generalGivingCents += rowAmount;
      }
    }

    if (!Number.isSafeInteger(allocated) || amount === null || allocated !== amount)
      allocationsComplete = false;
    if (!allocationsComplete) {
      dollarsComplete = false;
      peopleComplete = false;
      continue;
    }
    if (!gaveToGeneralGiving) continue;

    if (currency !== "USD") {
      dollarsComplete = false;
      const personId = link(donation, "person");
      if (personId) people.add(personId);
      else peopleComplete = false;
      continue;
    }
    cents += generalGivingCents;
    if (!Number.isSafeInteger(cents)) dollarsComplete = false;

    const personId = link(donation, "person");
    if (personId) people.add(personId);
    else peopleComplete = false;
  }

  return { cents, people, dollarsComplete, peopleComplete };
}

function percentChange(current: number, reference: number): number | null {
  return reference === 0 ? null : ((current - reference) / Math.abs(reference)) * 100;
}

function comparison(
  label: string,
  unit: string,
  currentValue: number | null,
  referenceValue: number | null,
): GivingHealthComparison {
  const change =
    currentValue === null || referenceValue === null ? null : currentValue - referenceValue;
  return {
    label,
    unit,
    currentValue,
    referenceValue,
    change,
    percentChange:
      change === null || currentValue === null || referenceValue === null
        ? null
        : percentChange(currentValue, referenceValue),
  };
}

function insufficientComparison(label: string, unit: string): GivingHealthComparison {
  return comparison(label, unit, null, null);
}

function growthStatus(comparisons: GivingHealthComparison[]): GivingHealthIndicatorStatus {
  const changes = comparisons.map((item) => item.change);
  if (changes.some((value) => value === null)) return "insufficient_data";
  if (changes.every((value) => value! > 0)) return "healthy";
  if (changes.every((value) => value! < 0)) return "at_risk";
  return "watch";
}

function growthReason(status: GivingHealthIndicatorStatus, insufficientReason: string) {
  if (status === "insufficient_data") return insufficientReason;
  if (status === "healthy")
    return "Both comparisons are higher than their matched reference periods.";
  if (status === "at_risk")
    return "Both comparisons are lower than their matched reference periods.";
  return "The comparisons are mixed or unchanged, so this indicator is Watch.";
}

function indicator(
  key: GivingHealthIndicatorKey,
  status: GivingHealthIndicatorStatus,
  reason: string,
  comparisons: GivingHealthComparison[],
  cohorts: GivingHealthCohorts | null = null,
): GivingHealthIndicator {
  return {
    key,
    title: TITLES[key],
    status,
    definition: DEFINITIONS[key],
    reason,
    comparisons,
    cohorts,
  };
}

function buildGrowthIndicator(
  key: "general_giving_dollars" | "general_giving_people" | "first_time_givers",
  comparisons: GivingHealthComparison[],
  complete: boolean,
  insufficientReason: string,
) {
  const resolved = complete
    ? comparisons
    : comparisons.map((item) => insufficientComparison(item.label, item.unit));
  const status = growthStatus(resolved);
  return indicator(key, status, growthReason(status, insufficientReason), resolved);
}

type GiftEvent = { date: string; instant: number | null };
type RecurringEvent = { date: string; instant: number | null };
type GivingUnitIndex = {
  units: Map<
    string,
    {
      personIds: string[];
      firstDate: string | null;
      firstInstant: number | null;
      gifts: GiftEvent[];
      schedules: RecurringEvent[];
    }
  >;
  personDatesComplete: boolean;
  giftLinksComplete: boolean;
  jointLinksComplete: boolean;
  recurringLinksComplete: boolean;
};

function indexGivingUnits(facts: SourceFact[]): GivingUnitIndex {
  const parents = new Map<string, string>();
  const root = (id: string): string => {
    if (!parents.has(id)) parents.set(id, id);
    const parent = parents.get(id)!;
    if (parent === id) return id;
    const result = root(parent);
    parents.set(id, result);
    return result;
  };
  const join = (first: string, second: string) => {
    const firstRoot = root(first);
    const secondRoot = root(second);
    if (firstRoot !== secondRoot)
      parents.set(
        firstRoot < secondRoot ? secondRoot : firstRoot,
        firstRoot < secondRoot ? firstRoot : secondRoot,
      );
  };

  const firstDates = new Map<string, string>();
  const firstInstants = new Map<string, number>();
  let personDatesComplete = true;
  let giftLinksComplete = true;
  let jointLinksComplete = true;
  let recurringLinksComplete = true;
  const validDonations: Array<{ fact: SourceFact; date: string; instant: number | null }> = [];
  const schedules: Array<{ personId: string; event: RecurringEvent }> = [];

  for (const fact of facts) {
    if (fact.type === "Person") {
      root(fact.id);
      const firstDate = sourceDate(fact.attributes.first_donated_at);
      const firstInstant = sourceInstant(fact.attributes.first_donated_at);
      if (firstDate) firstDates.set(fact.id, firstDate);
      if (firstInstant !== null) firstInstants.set(fact.id, firstInstant);
    } else if (fact.type === "JointGiver") {
      const primary = link(fact, "primary");
      const joint = link(fact, "joint_giver");
      if (fact.attributes.linkage_unavailable === true || !primary || !joint) {
        jointLinksComplete = false;
        continue;
      }
      join(primary, joint);
    } else if (
      fact.type === "Donation" &&
      fact.attributes.payment_status === "succeeded" &&
      fact.attributes.refunded === false
    ) {
      const date = sourceDate(fact.attributes.received_at);
      const personId = link(fact, "person");
      if (!date) {
        giftLinksComplete = false;
        continue;
      }
      if (!personId) {
        // PCO may explicitly report an unassigned/anonymous gift. It cannot be
        // attributed to a person or family, but that is not a failed link sync.
        if (!explicitlyUnlinked(fact, "person")) giftLinksComplete = false;
        continue;
      }
      root(personId);
      validDonations.push({
        fact,
        date,
        instant: sourceInstant(fact.attributes.received_at),
      });
    } else if (fact.type === "RecurringDonation") {
      const personId = link(fact, "person");
      const date = sourceDate(fact.attributes.created_at);
      if (!personId || !date) {
        recurringLinksComplete = false;
        continue;
      }
      root(personId);
      schedules.push({
        personId,
        event: { date, instant: sourceInstant(fact.attributes.created_at) },
      });
    }
  }

  for (const donation of validDonations) {
    const personId = link(donation.fact, "person")!;
    if (!firstDates.has(personId)) personDatesComplete = false;
  }

  const units = new Map<
    string,
    {
      personIds: string[];
      firstDate: string | null;
      firstInstant: number | null;
      gifts: GiftEvent[];
      schedules: RecurringEvent[];
    }
  >();
  for (const id of parents.keys()) {
    const unitId = root(id);
    const unit = units.get(unitId) ?? {
      personIds: [],
      firstDate: null,
      firstInstant: null,
      gifts: [],
      schedules: [],
    };
    unit.personIds.push(id);
    const firstDate = firstDates.get(id) ?? null;
    const firstInstant = firstInstants.get(id) ?? null;
    if (firstDate && (!unit.firstDate || firstDate < unit.firstDate)) {
      unit.firstDate = firstDate;
      unit.firstInstant = firstInstant;
    } else if (
      firstDate &&
      firstDate === unit.firstDate &&
      firstInstant !== null &&
      (unit.firstInstant === null || firstInstant < unit.firstInstant)
    ) {
      unit.firstInstant = firstInstant;
    }
    units.set(unitId, unit);
  }
  for (const donation of validDonations) {
    const personId = link(donation.fact, "person")!;
    units.get(root(personId))?.gifts.push({
      date: donation.date,
      instant: donation.instant,
    });
  }
  for (const schedule of schedules)
    units.get(root(schedule.personId))?.schedules.push(schedule.event);

  for (const unit of units.values()) {
    unit.personIds.sort();
    unit.gifts.sort((a, b) => a.date.localeCompare(b.date) || (a.instant ?? 0) - (b.instant ?? 0));
    unit.schedules.sort(
      (a, b) => a.date.localeCompare(b.date) || (a.instant ?? 0) - (b.instant ?? 0),
    );
  }

  return {
    units,
    personDatesComplete,
    giftLinksComplete,
    jointLinksComplete,
    recurringLinksComplete,
  };
}

function firstGiftToSecondGift(unit: {
  firstDate: string | null;
  gifts: GiftEvent[];
}): number | null {
  if (!unit.firstDate) return null;
  const gifts = unit.gifts.filter((event) => event.date >= unit.firstDate!);
  const firstOnOrAfter = gifts.findIndex((event) => event.date === unit.firstDate);
  const second = firstOnOrAfter >= 0 ? gifts[firstOnOrAfter + 1] : gifts[0];
  return second ? Math.max(0, daysBetween(unit.firstDate, second.date)) : null;
}

function firstGiftToRecurringSetup(unit: {
  firstDate: string | null;
  firstInstant: number | null;
  schedules: RecurringEvent[];
}): number | null {
  if (!unit.firstDate) return null;
  const first = unit.schedules.find((event) => {
    if (event.date < unit.firstDate!) return false;
    if (event.date === unit.firstDate && event.instant !== null && unit.firstInstant !== null)
      return event.instant > unit.firstInstant;
    return event.date > unit.firstDate!;
  });
  return first ? Math.max(0, daysBetween(unit.firstDate, first.date)) : null;
}

type TimingCohort = {
  period: string;
  participants: Array<{ firstDate: string; eventDays: number | null }>;
  maxAgeDays: number;
  covered: boolean;
};

function quarterForDate(date: string) {
  const quarter = Math.ceil(Number(date.slice(5, 7)) / 3);
  return `${date.slice(0, 4)}-Q${quarter}`;
}

function quarterStart(period: string) {
  const [year, quarter] = period.split("-Q");
  const month = (Number(quarter) - 1) * 3 + 1;
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

function quarterEnd(period: string) {
  return addCalendarDays(monthShift(quarterStart(period), 3), -1);
}

function shiftQuarter(period: string, count: number) {
  return quarterForDate(monthShift(quarterStart(period), count * 3));
}

function latestCompleteQuarter(anchor: string) {
  const current = quarterForDate(anchor);
  return quarterEnd(current) <= anchor ? current : shiftQuarter(current, -1);
}

function timingCohorts(
  index: GivingUnitIndex,
  eventForUnit: (unit: {
    firstDate: string | null;
    gifts: GiftEvent[];
    schedules: RecurringEvent[];
  }) => number | null,
  anchor: string,
  coverageStart: string,
  policy: GivingHealthPolicy,
) {
  const latestQuarter = latestCompleteQuarter(anchor);
  const periods = Array.from({ length: policy.quarterlyCohortsToCompare * 2 }, (_, index) =>
    shiftQuarter(latestQuarter, -index),
  );
  const selectedPeriods = new Set(periods);
  const byPeriod = new Map<string, Array<{ firstDate: string; eventDays: number | null }>>();
  for (const unit of index.units.values()) {
    if (!unit.firstDate || unit.firstDate > anchor) continue;
    const period = quarterForDate(unit.firstDate);
    if (!selectedPeriods.has(period)) continue;
    const rows = byPeriod.get(period) ?? [];
    rows.push({ firstDate: unit.firstDate, eventDays: eventForUnit(unit) });
    byPeriod.set(period, rows);
  }

  return periods.map((period) => {
    const participants = byPeriod.get(period) ?? [];
    const end = quarterEnd(period);
    const maxAgeDays = participants.length
      ? Math.min(
          ...participants.map((person) => Math.max(0, daysBetween(person.firstDate, anchor))),
        )
      : Math.max(0, daysBetween(end, anchor));
    return {
      period,
      participants,
      maxAgeDays,
      covered: quarterStart(period) >= coverageStart && end <= anchor,
    };
  });
}

function cohortOutcome(cohort: TimingCohort, ageDays: number) {
  const converted = cohort.participants
    .map((person) =>
      person.eventDays !== null && person.eventDays <= ageDays ? person.eventDays : null,
    )
    .filter((days): days is number => days !== null);
  return {
    participants: cohort.participants.length,
    converted: converted.length,
    averageDays: converted.length
      ? converted.reduce((sum, days) => sum + days, 0) / converted.length
      : null,
  };
}

function quarterlyCohortComparison(cohorts: TimingCohort[]) {
  const commonAgeDays = Math.min(...cohorts.map((cohort) => cohort.maxAgeDays));
  return {
    selected: cohorts,
    outcomes: cohorts.map((cohort) => cohortOutcome(cohort, commonAgeDays)),
    commonAgeDays,
  };
}

function timingIndicator(
  key: "second_gift_timing" | "recurring_setup_timing",
  index: GivingUnitIndex,
  evidence: GivingHealthEvidence,
  policy: GivingHealthPolicy,
) {
  const complete =
    evidence.sourceReady &&
    evidence.historyComplete &&
    !!evidence.coverageStart &&
    !!evidence.coverageEnd &&
    evidence.coverageEnd >= evidence.anchor &&
    index.personDatesComplete &&
    index.giftLinksComplete &&
    index.jointLinksComplete &&
    (key !== "recurring_setup_timing" || index.recurringLinksComplete);
  if (!complete) {
    const reason = !evidence.historyComplete
      ? "Complete Giving history is not available for equal-age cohort comparisons."
      : !index.giftLinksComplete || !index.personDatesComplete || !index.jointLinksComplete
        ? "Some gifts or person/family links are incomplete, so cohort outcomes cannot be compared safely."
        : key === "recurring_setup_timing" && !index.recurringLinksComplete
          ? "Some recurring schedules lack a person or creation date."
          : "The latest Giving source period is incomplete.";
    return indicator(key, "insufficient_data", reason, [
      insufficientComparison("Average time", "days"),
      insufficientComparison("Conversion share by matched age", "percent"),
    ]);
  }

  const eventForUnit =
    key === "second_gift_timing"
      ? (unit: { firstDate: string | null; gifts: GiftEvent[]; schedules: RecurringEvent[] }) =>
          firstGiftToSecondGift(unit)
      : (unit: {
          firstDate: string | null;
          firstInstant: number | null;
          gifts: GiftEvent[];
          schedules: RecurringEvent[];
        }) => firstGiftToRecurringSetup(unit);
  const cohorts = timingCohorts(
    index,
    eventForUnit,
    evidence.anchor,
    evidence.coverageStart!,
    policy,
  );
  const result = quarterlyCohortComparison(cohorts);
  const recentOutcomes = result.outcomes.slice(0, policy.quarterlyCohortsToCompare);
  const previousOutcomes = result.outcomes.slice(policy.quarterlyCohortsToCompare);
  const recentParticipants = recentOutcomes.reduce((sum, outcome) => sum + outcome.participants, 0);
  const previousParticipants = previousOutcomes.reduce(
    (sum, outcome) => sum + outcome.participants,
    0,
  );
  const recentConverted = recentOutcomes.reduce((sum, outcome) => sum + outcome.converted, 0);
  const previousConverted = previousOutcomes.reduce((sum, outcome) => sum + outcome.converted, 0);
  const recentAverage =
    recentConverted > 0
      ? recentOutcomes.reduce((sum, outcome) => sum + outcome.averageDays! * outcome.converted, 0) /
        recentConverted
      : null;
  const previousAverage =
    previousConverted > 0
      ? previousOutcomes.reduce(
          (sum, outcome) => sum + outcome.averageDays! * outcome.converted,
          0,
        ) / previousConverted
      : null;
  const recentShare = recentParticipants ? (recentConverted / recentParticipants) * 100 : null;
  const previousShare = previousParticipants
    ? (previousConverted / previousParticipants) * 100
    : null;
  const averageComparison = comparison(
    "Average time among people who set up by matched age",
    "days",
    recentAverage === null ? null : Number(recentAverage.toFixed(2)),
    previousAverage === null ? null : Number(previousAverage.toFixed(2)),
  );
  const shareComparison = comparison(
    "Conversion share by matched age",
    "percent",
    recentShare === null ? null : Number(recentShare.toFixed(2)),
    previousShare === null ? null : Number(previousShare.toFixed(2)),
  );
  const currentCohorts = result.selected.slice(0, policy.quarterlyCohortsToCompare);
  const referenceCohorts = result.selected.slice(policy.quarterlyCohortsToCompare);
  const cohortsData: GivingHealthCohorts = {
    commonAgeDays: result.commonAgeDays,
    currentParticipants: recentParticipants,
    currentConverted: recentConverted,
    referenceParticipants: previousParticipants,
    referenceConverted: previousConverted,
    currentPeriods: currentCohorts.map((cohort) => cohort.period).sort(),
    referencePeriods: referenceCohorts.map((cohort) => cohort.period).sort(),
  };
  const recentAverageAvailable = recentAverage !== null;
  const previousAverageAvailable = previousAverage !== null;
  const evidenceIssues: string[] = [];
  if (cohorts.some((cohort) => !cohort.covered))
    evidenceIssues.push("complete source coverage is not available for all six quarters");
  if (
    cohorts.some(
      (cohort) => cohort.participants.length < policy.minimumTimingParticipantsPerQuarter,
    )
  )
    evidenceIssues.push(
      `at least one quarter has fewer than ${policy.minimumTimingParticipantsPerQuarter} first-time givers`,
    );
  if (recentConverted < policy.minimumTimingConversionsPerWindow)
    evidenceIssues.push(
      `the recent three-quarter window has fewer than ${policy.minimumTimingConversionsPerWindow} observed setups`,
    );
  if (previousConverted < policy.minimumTimingConversionsPerWindow)
    evidenceIssues.push(
      `the previous three-quarter window has fewer than ${policy.minimumTimingConversionsPerWindow} observed setups`,
    );
  if (!recentAverageAvailable || !previousAverageAvailable)
    evidenceIssues.push(
      "an average time cannot be calculated for a window with no observed setups",
    );

  let status: GivingHealthIndicatorStatus = evidenceIssues.length ? "insufficient_data" : "watch";
  if (
    !evidenceIssues.length &&
    recentAverage !== null &&
    previousAverage !== null &&
    recentShare !== null &&
    previousShare !== null
  ) {
    if (recentAverage < previousAverage && recentShare > previousShare) status = "healthy";
    else if (recentAverage > previousAverage && recentShare < previousShare) status = "at_risk";
  }
  const reason =
    status === "insufficient_data"
      ? `Available quarterly figures are shown, but ${evidenceIssues.join("; ")}.`
      : status === "healthy"
        ? "Recent givers set up sooner and a larger share had set up by the matched age."
        : status === "at_risk"
          ? "Recent givers took longer to set up and a smaller share had set up by the matched age."
          : "Average setup time and conversion share are mixed or nearly unchanged.";
  return indicator(key, status, reason, [averageComparison, shareComparison], cohortsData);
}

function allIndicatorsInsufficient(anchor: string, reason: string): GivingHealth {
  const keys: GivingHealthIndicatorKey[] = [
    "general_giving_dollars",
    "general_giving_people",
    "first_time_givers",
    "second_gift_timing",
    "recurring_setup_timing",
  ];
  const units: Record<GivingHealthIndicatorKey, string[]> = {
    general_giving_dollars: ["USD", "USD"],
    general_giving_people: ["people", "people"],
    first_time_givers: ["people", "people"],
    second_gift_timing: ["days", "percent"],
    recurring_setup_timing: ["days", "percent"],
  };
  const labels: Record<GivingHealthIndicatorKey, string[]> = {
    general_giving_dollars: ["Matched MTD vs prior month", "YTD vs same cutoff last year"],
    general_giving_people: ["Matched MTD vs prior month", "Matched MTD vs same period last year"],
    first_time_givers: ["Matched MTD vs prior month", "Matched MTD vs same period last year"],
    second_gift_timing: [
      "Average time among people who converted",
      "Conversion share by matched age",
    ],
    recurring_setup_timing: [
      "Average time among people who converted",
      "Conversion share by matched age",
    ],
  };
  return {
    week: anchor,
    status: "insufficient_data",
    definition: "Giving is Healthy when at least three of its five indicators are Healthy.",
    reason,
    indicators: keys.map((key) =>
      indicator(
        key,
        "insufficient_data",
        reason,
        units[key].map((unit, index) => insufficientComparison(labels[key][index]!, unit)),
      ),
    ),
  };
}

export function evaluateGivingHealth(
  evidence: GivingHealthEvidence,
  policy: GivingHealthPolicy = GIVING_HEALTH_POLICY,
): GivingHealth {
  if (!evidence.sourceReady)
    return allIndicatorsInsufficient(
      evidence.anchor,
      evidence.sourceIssue ?? "A complete, reviewed Giving source scan is not available.",
    );

  const ranges = matchedRanges(evidence.anchor);
  const generalGiving = {
    mtdCurrentMonthMatch: summarizeGeneralGivingPeriod(
      evidence.facts,
      evidence.fundMappings,
      ranges.mtdCurrentMonthMatch,
    ),
    mtdPreviousMonth: summarizeGeneralGivingPeriod(
      evidence.facts,
      evidence.fundMappings,
      ranges.mtdPreviousMonth,
    ),
    mtdCurrentYearMatch: summarizeGeneralGivingPeriod(
      evidence.facts,
      evidence.fundMappings,
      ranges.mtdCurrentYearMatch,
    ),
    mtdPreviousYear: summarizeGeneralGivingPeriod(
      evidence.facts,
      evidence.fundMappings,
      ranges.mtdPreviousYear,
    ),
    ytdCurrent: summarizeGeneralGivingPeriod(
      evidence.facts,
      evidence.fundMappings,
      ranges.ytdCurrent,
    ),
    ytdPreviousYear: summarizeGeneralGivingPeriod(
      evidence.facts,
      evidence.fundMappings,
      ranges.ytdPreviousYear,
    ),
  };
  const dollarComplete =
    covered(evidence, ranges.mtdCurrentMonthMatch) &&
    covered(evidence, ranges.mtdPreviousMonth) &&
    covered(evidence, ranges.ytdCurrent) &&
    covered(evidence, ranges.ytdPreviousYear) &&
    generalGiving.mtdCurrentMonthMatch.dollarsComplete &&
    generalGiving.mtdPreviousMonth.dollarsComplete &&
    generalGiving.ytdCurrent.dollarsComplete &&
    generalGiving.ytdPreviousYear.dollarsComplete;
  const peopleComplete =
    covered(evidence, ranges.mtdCurrentMonthMatch) &&
    covered(evidence, ranges.mtdPreviousMonth) &&
    covered(evidence, ranges.mtdCurrentYearMatch) &&
    covered(evidence, ranges.mtdPreviousYear) &&
    generalGiving.mtdCurrentMonthMatch.peopleComplete &&
    generalGiving.mtdPreviousMonth.peopleComplete &&
    generalGiving.mtdCurrentYearMatch.peopleComplete &&
    generalGiving.mtdPreviousYear.peopleComplete;
  const dollars = buildGrowthIndicator(
    "general_giving_dollars",
    [
      comparison(
        "Matched MTD vs prior month",
        "USD",
        dollarComplete ? Number((generalGiving.mtdCurrentMonthMatch.cents / 100).toFixed(2)) : null,
        dollarComplete ? Number((generalGiving.mtdPreviousMonth.cents / 100).toFixed(2)) : null,
      ),
      comparison(
        "YTD vs same cutoff last year",
        "USD",
        dollarComplete ? Number((generalGiving.ytdCurrent.cents / 100).toFixed(2)) : null,
        dollarComplete ? Number((generalGiving.ytdPreviousYear.cents / 100).toFixed(2)) : null,
      ),
    ],
    dollarComplete,
    "General Giving mapping, allocation or date coverage is incomplete for one or more comparison periods.",
  );
  const people = buildGrowthIndicator(
    "general_giving_people",
    [
      comparison(
        "Matched MTD vs prior month",
        "people",
        peopleComplete ? generalGiving.mtdCurrentMonthMatch.people.size : null,
        peopleComplete ? generalGiving.mtdPreviousMonth.people.size : null,
      ),
      comparison(
        "Matched MTD vs same period last year",
        "people",
        peopleComplete ? generalGiving.mtdCurrentYearMatch.people.size : null,
        peopleComplete ? generalGiving.mtdPreviousYear.people.size : null,
      ),
    ],
    peopleComplete,
    "General Giving people or date coverage is incomplete for one or more comparison periods.",
  );

  const index = indexGivingUnits(evidence.facts);
  const firstTimeComplete =
    evidence.historyComplete &&
    covered(evidence, ranges.mtdCurrentMonthMatch) &&
    covered(evidence, ranges.mtdPreviousMonth) &&
    covered(evidence, ranges.mtdCurrentYearMatch) &&
    covered(evidence, ranges.mtdPreviousYear) &&
    index.personDatesComplete &&
    index.giftLinksComplete &&
    index.jointLinksComplete;
  const firstTimeCount = (range: { start: string; end: string }) =>
    [...index.units.values()].filter(
      (unit) =>
        unit.firstDate !== null && unit.firstDate >= range.start && unit.firstDate <= range.end,
    ).length;
  const firstTime = buildGrowthIndicator(
    "first_time_givers",
    [
      comparison(
        "Matched MTD vs prior month",
        "people",
        firstTimeComplete ? firstTimeCount(ranges.mtdCurrentMonthMatch) : null,
        firstTimeComplete ? firstTimeCount(ranges.mtdPreviousMonth) : null,
      ),
      comparison(
        "Matched MTD vs same period last year",
        "people",
        firstTimeComplete ? firstTimeCount(ranges.mtdCurrentYearMatch) : null,
        firstTimeComplete ? firstTimeCount(ranges.mtdPreviousYear) : null,
      ),
    ],
    firstTimeComplete,
    !evidence.historyComplete
      ? "Complete Giving history is not available to confirm first recorded gifts."
      : !index.personDatesComplete || !index.giftLinksComplete || !index.jointLinksComplete
        ? "Some gifts or person/family links are incomplete, so first-time counts may be underreported."
        : "First-time giver source coverage is incomplete for one or more comparison periods.",
  );
  const secondGift = timingIndicator("second_gift_timing", index, evidence, policy);
  const recurringSetup = timingIndicator("recurring_setup_timing", index, evidence, policy);
  const indicators = [dollars, people, firstTime, secondGift, recurringSetup];
  const insufficient = indicators.some((item) => item.status === "insufficient_data");
  const healthy = indicators.filter((item) => item.status === "healthy").length;
  const atRisk = indicators.filter((item) => item.status === "at_risk").length;
  const status: GivingHealthIndicatorStatus = insufficient
    ? "insufficient_data"
    : healthy >= policy.compositeHealthyCount
      ? "healthy"
      : atRisk >= policy.compositeAtRiskCount
        ? "at_risk"
        : "watch";
  return {
    week: evidence.anchor,
    status,
    definition: "Giving is Healthy when at least three of its five indicators are Healthy.",
    reason:
      status === "insufficient_data"
        ? "At least one indicator lacks adequate evidence, so the overall status is not scored."
        : status === "healthy"
          ? `${healthy} of 5 indicators are Healthy.`
          : status === "at_risk"
            ? `${atRisk} of 5 indicators are At Risk.`
            : "No status reaches the approved majority; the overall result is Watch.",
    indicators,
  };
}
