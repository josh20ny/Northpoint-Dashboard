import type { KidsStudentHealth, KidsStudentHealthIndicator } from "@workspace/api-zod";

export const KIDS_STUDENT_HEALTH_DEFINITION =
  "A ministry is healthy when Sunday attendance is stable or growing, first-time attendee visits are increasing, first-time people are returning, the time to a second visit is decreasing or steady at one week, and the time to regular attendance is decreasing.";

export type KidsStudentHealthPolicy = {
  attendanceWindowWeeks: number;
  minimumAttendanceWeeks: number;
  comparisonWindowWeeks: number;
  matchedFollowupDays: number;
  minimumParticipants: number;
  minimumConversions: number;
  regularAttendanceVisits: number;
  regularAttendanceSundayWindow: number;
  compositeHealthyCount: number;
  compositeAtRiskCount: number;
};

/** Keep the adjustable attendance cadence in one code-owned policy object. */
export const KIDS_STUDENT_HEALTH_POLICY: KidsStudentHealthPolicy = {
  attendanceWindowWeeks: 4,
  minimumAttendanceWeeks: 1,
  comparisonWindowWeeks: 13,
  matchedFollowupDays: 60,
  minimumParticipants: 10,
  minimumConversions: 3,
  regularAttendanceVisits: 2,
  regularAttendanceSundayWindow: 3,
  compositeHealthyCount: 3,
  compositeAtRiskCount: 3,
};

export type KidsStudentAttendanceWeek = {
  week: string;
  value: number | null;
  quality: string;
};

export type KidsStudentFirstVisit = {
  personId: string;
  ministry: string;
  serviceDate: string;
  occurredAt: string;
  checkInId: string;
};

export type KidsStudentAnyCheckIn = {
  personId: string;
  serviceDate: string;
};

export type KidsStudentHealthEvidence = {
  ministry: string;
  anchor: string;
  attendance: KidsStudentAttendanceWeek[];
  firstVisits: KidsStudentFirstVisit[];
  anyCheckIns: KidsStudentAnyCheckIn[];
  coverageStart: string | null;
  coverageEnd: string | null;
  historyComplete: boolean;
  sourceReady: boolean;
  pendingReviewCount: number;
  sourceIssue: string | null;
};

const MINISTRIES = new Set(["waumba-land", "upstreet", "transit", "insideout"]);

function shiftDate(value: string, days: number): string {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function dayNumber(value: string): number {
  const [year, month, day] = value.split("-").map(Number);
  return Date.UTC(year!, month! - 1, day!) / 86_400_000;
}

function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

function latestSundayOnOrBefore(value: string): string {
  const day = new Date(`${value}T12:00:00Z`).getUTCDay();
  return shiftDate(value, -day);
}

function isSunday(value: string): boolean {
  return new Date(`${value}T12:00:00Z`).getUTCDay() === 0;
}

function average(values: number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function percent(numerator: number, denominator: number): number | null {
  return denominator > 0 ? (numerator / denominator) * 100 : null;
}

function uniqueFirstVisits(visits: KidsStudentFirstVisit[]) {
  const byPerson = new Map<string, KidsStudentFirstVisit[]>();
  for (const visit of visits) {
    if (!MINISTRIES.has(visit.ministry)) continue;
    const rows = byPerson.get(visit.personId) ?? [];
    rows.push(visit);
    byPerson.set(visit.personId, rows);
  }
  const result: KidsStudentFirstVisit[] = [];
  for (const rows of byPerson.values()) {
    rows.sort(
      (a, b) =>
        a.occurredAt.localeCompare(b.occurredAt) ||
        a.checkInId.localeCompare(b.checkInId) ||
        a.ministry.localeCompare(b.ministry),
    );
    const first = rows[0]!;
    const sameInstantDifferentMinistries = rows.some(
      (row) => row.occurredAt === first.occurredAt && row.ministry !== first.ministry,
    );
    if (!sameInstantDifferentMinistries) result.push(first);
  }
  return result;
}

function visitDaysByPerson(visits: KidsStudentAnyCheckIn[]) {
  const result = new Map<string, Set<string>>();
  for (const visit of visits) {
    const days = result.get(visit.personId) ?? new Set<string>();
    days.add(visit.serviceDate);
    result.set(visit.personId, days);
  }
  return result;
}

function secondVisitLag(firstDate: string, dates: Set<string>, ageDays: number): number | null {
  const second = [...dates].sort().find((date) => {
    const age = daysBetween(firstDate, date);
    return age > 0 && age <= ageDays;
  });
  return second ? daysBetween(firstDate, second) : null;
}

function regularAttendanceLag(
  firstDate: string,
  dates: Set<string>,
  ageDays: number,
  policy: KidsStudentHealthPolicy,
): number | null {
  const sundayDates = [...dates]
    .filter(
      (date) => date >= firstDate && isSunday(date) && daysBetween(firstDate, date) <= ageDays,
    )
    .sort();
  for (let index = 0; index < sundayDates.length; index++) {
    const windowStart = sundayDates[index]!;
    const windowEnd = shiftDate(windowStart, 7 * (policy.regularAttendanceSundayWindow - 1));
    const inWindow = sundayDates.filter((date) => date >= windowStart && date <= windowEnd);
    if (inWindow.length >= policy.regularAttendanceVisits)
      return daysBetween(firstDate, inWindow[policy.regularAttendanceVisits - 1]!);
  }
  return null;
}

function baseIndicator(
  key: KidsStudentHealthIndicator["key"],
  title: string,
  definition: string,
  unit: KidsStudentHealthIndicator["unit"],
): KidsStudentHealthIndicator {
  return {
    key,
    title,
    status: "insufficient_data",
    definition,
    reason: "There is not enough complete evidence to classify this indicator.",
    unit,
    currentValue: null,
    referenceValue: null,
    difference: null,
    currentSampleSize: null,
    referenceSampleSize: null,
    currentConversions: null,
    referenceConversions: null,
    currentShare: null,
    referenceShare: null,
    currentMedianDays: null,
    referenceMedianDays: null,
  };
}

function setValues(
  indicator: KidsStudentHealthIndicator,
  currentValue: number | null,
  referenceValue: number | null,
) {
  indicator.currentValue = currentValue;
  indicator.referenceValue = referenceValue;
  indicator.difference =
    currentValue === null || referenceValue === null ? null : currentValue - referenceValue;
}

function sourceIsComplete(
  evidence: KidsStudentHealthEvidence,
  referenceStart: string,
  anchor: string,
): boolean {
  return (
    evidence.sourceReady &&
    evidence.historyComplete &&
    !!evidence.coverageStart &&
    !!evidence.coverageEnd &&
    evidence.coverageStart <= referenceStart &&
    evidence.coverageEnd >= anchor
  );
}

function makeIndicator(
  key: KidsStudentHealthIndicator["key"],
  title: string,
  definition: string,
  unit: KidsStudentHealthIndicator["unit"],
): KidsStudentHealthIndicator {
  return baseIndicator(key, title, definition, unit);
}

export function evaluateKidsStudentHealth(
  evidence: KidsStudentHealthEvidence,
  policy: KidsStudentHealthPolicy = KIDS_STUDENT_HEALTH_POLICY,
): KidsStudentHealth {
  const anchor = evidence.anchor;
  const weeks = Array.from({ length: policy.attendanceWindowWeeks * 2 }, (_, index) =>
    shiftDate(anchor, -7 * (policy.attendanceWindowWeeks * 2 - 1 - index)),
  );
  const byWeek = new Map(evidence.attendance.map((week) => [week.week, week]));
  const recentWeeks = weeks.slice(-policy.attendanceWindowWeeks).map((week) => byWeek.get(week));
  const referenceWeeks = weeks
    .slice(0, policy.attendanceWindowWeeks)
    .map((week) => byWeek.get(week));
  const reportableAttendance = (
    week: KidsStudentAttendanceWeek | undefined,
  ): week is KidsStudentAttendanceWeek & { value: number } =>
    !!week && week.value !== null && ["complete", "verified", "partial"].includes(week.quality);
  const recentAttendance = recentWeeks.filter(reportableAttendance);
  const referenceAttendance = referenceWeeks.filter(reportableAttendance);
  const recentValues = recentAttendance.map((week) => week.value);
  const referenceValues = referenceAttendance.map((week) => week.value);
  const attendanceCurrent = average(recentValues);
  const attendanceReference = average(referenceValues);
  const recentPartialCount = recentAttendance.filter((week) => week.quality === "partial").length;
  const referencePartialCount = referenceAttendance.filter(
    (week) => week.quality === "partial",
  ).length;
  const attendancePartialNote =
    recentPartialCount + referencePartialCount > 0
      ? ` The averages include ${recentPartialCount} recent and ${referencePartialCount} reference partial totals; this result is provisional and may change after review.`
      : "";

  const matureEnd = latestSundayOnOrBefore(shiftDate(anchor, -policy.matchedFollowupDays));
  const cohortCurrentEnd = matureEnd;
  const cohortCurrentStart = shiftDate(cohortCurrentEnd, -7 * (policy.comparisonWindowWeeks - 1));
  const cohortReferenceEnd = shiftDate(cohortCurrentStart, -7);
  const cohortReferenceStart = shiftDate(
    cohortReferenceEnd,
    -7 * (policy.comparisonWindowWeeks - 1),
  );
  const firstVisits = uniqueFirstVisits(evidence.firstVisits);
  const allVisitDays = visitDaysByPerson(evidence.anyCheckIns);
  const currentWindowStart = shiftDate(anchor, -7 * (policy.comparisonWindowWeeks - 1));
  const referenceWindowEnd = shiftDate(currentWindowStart, -7);
  const referenceWindowStart = shiftDate(
    referenceWindowEnd,
    -7 * (policy.comparisonWindowWeeks - 1),
  );

  const currentFirstVisits = firstVisits.filter(
    (visit) =>
      visit.ministry === evidence.ministry &&
      visit.serviceDate >= currentWindowStart &&
      visit.serviceDate <= anchor,
  );
  const referenceFirstVisits = firstVisits.filter(
    (visit) =>
      visit.ministry === evidence.ministry &&
      visit.serviceDate >= referenceWindowStart &&
      visit.serviceDate <= referenceWindowEnd,
  );
  const currentCohort = firstVisits.filter(
    (visit) =>
      visit.ministry === evidence.ministry &&
      visit.serviceDate >= cohortCurrentStart &&
      visit.serviceDate <= cohortCurrentEnd,
  );
  const referenceCohort = firstVisits.filter(
    (visit) =>
      visit.ministry === evidence.ministry &&
      visit.serviceDate >= cohortReferenceStart &&
      visit.serviceDate <= cohortReferenceEnd,
  );
  const lags = (cohort: KidsStudentFirstVisit[]) =>
    cohort.map((visit) => {
      const dates = allVisitDays.get(visit.personId) ?? new Set<string>();
      return {
        second: secondVisitLag(visit.serviceDate, dates, policy.matchedFollowupDays),
        regular: regularAttendanceLag(visit.serviceDate, dates, policy.matchedFollowupDays, policy),
      };
    });
  const currentLags = lags(currentCohort);
  const referenceLags = lags(referenceCohort);
  const currentSecond = currentLags.flatMap((item) => (item.second === null ? [] : [item.second]));
  const referenceSecond = referenceLags.flatMap((item) =>
    item.second === null ? [] : [item.second],
  );
  const currentRegular = currentLags.flatMap((item) =>
    item.regular === null ? [] : [item.regular],
  );
  const referenceRegular = referenceLags.flatMap((item) =>
    item.regular === null ? [] : [item.regular],
  );
  const currentSecondShare = percent(currentSecond.length, currentCohort.length);
  const referenceSecondShare = percent(referenceSecond.length, referenceCohort.length);
  const currentRegularShare = percent(currentRegular.length, currentCohort.length);
  const referenceRegularShare = percent(referenceRegular.length, referenceCohort.length);
  const sourceComplete = sourceIsComplete(evidence, cohortReferenceStart, anchor);
  const indicators: KidsStudentHealthIndicator[] = [];

  const attendance = makeIndicator(
    "attendance",
    "Sunday attendance",
    "Healthy when the latest four-Sunday average is stable or higher than the preceding four.",
    "people",
  );
  setValues(attendance, attendanceCurrent, attendanceReference);
  attendance.currentSampleSize = recentValues.length;
  attendance.referenceSampleSize = referenceValues.length;
  if (
    recentValues.length < policy.minimumAttendanceWeeks ||
    referenceValues.length < policy.minimumAttendanceWeeks
  ) {
    const evidenceFloor =
      policy.minimumAttendanceWeeks === 1
        ? "At least one reported Sunday total is needed"
        : `At least ${policy.minimumAttendanceWeeks} reported Sunday totals are needed`;
    attendance.reason = `${evidenceFloor} in each four-week window; found ${recentValues.length} and ${referenceValues.length}.`;
  } else if (attendanceCurrent! >= attendanceReference!) {
    attendance.status = "healthy";
    attendance.reason = `The recent four-week average is stable or higher.${attendancePartialNote}`;
  } else {
    attendance.status = "at_risk";
    attendance.reason = `The recent four-week average is lower.${attendancePartialNote}`;
  }
  indicators.push(attendance);

  const firstTime = makeIndicator(
    "first_time_visits",
    "First-time visits",
    "Healthy when more people make their first eligible attendee Check-In across these four ministries.",
    "people",
  );
  setValues(firstTime, currentFirstVisits.length, referenceFirstVisits.length);
  firstTime.currentSampleSize = currentFirstVisits.length;
  firstTime.referenceSampleSize = referenceFirstVisits.length;
  if (!sourceComplete) {
    firstTime.reason =
      evidence.sourceIssue ??
      "Check-In history is incomplete or still has unresolved review items.";
  } else if (
    currentFirstVisits.length < policy.minimumParticipants ||
    referenceFirstVisits.length < policy.minimumParticipants
  ) {
    firstTime.reason = `At least ${policy.minimumParticipants} first-time people are needed in both 13-week windows.`;
  } else if (currentFirstVisits.length > referenceFirstVisits.length) {
    firstTime.status = "healthy";
    firstTime.reason = "More people made their first eligible Check-In in the recent 13 weeks.";
  } else if (currentFirstVisits.length < referenceFirstVisits.length) {
    firstTime.status = "at_risk";
    firstTime.reason = "Fewer people made their first eligible Check-In in the recent 13 weeks.";
  } else {
    firstTime.status = "watch";
    firstTime.reason = "The first-time visit count is unchanged.";
  }
  indicators.push(firstTime);

  const returnShare = makeIndicator(
    "return_share",
    "First-time people returning",
    "Healthy when a larger share of first-time people returns for another distinct-day PCO Check-In within 60 days.",
    "percent",
  );
  setValues(returnShare, currentSecondShare, referenceSecondShare);
  returnShare.currentSampleSize = currentCohort.length;
  returnShare.referenceSampleSize = referenceCohort.length;
  returnShare.currentConversions = currentSecond.length;
  returnShare.referenceConversions = referenceSecond.length;
  returnShare.currentShare = currentSecondShare;
  returnShare.referenceShare = referenceSecondShare;
  if (!sourceComplete) {
    returnShare.reason =
      evidence.sourceIssue ??
      "Check-In history is incomplete or still has unresolved review items.";
  } else if (
    currentCohort.length < policy.minimumParticipants ||
    referenceCohort.length < policy.minimumParticipants ||
    currentSecond.length < policy.minimumConversions ||
    referenceSecond.length < policy.minimumConversions
  ) {
    returnShare.reason = `Both 13-week cohorts need at least ${policy.minimumParticipants} people and ${policy.minimumConversions} returns.`;
  } else if (currentSecondShare! > referenceSecondShare!) {
    returnShare.status = "healthy";
    returnShare.reason = "A larger share returned within the same 60-day follow-up age.";
  } else if (currentSecondShare! < referenceSecondShare!) {
    returnShare.status = "at_risk";
    returnShare.reason = "A smaller share returned within the same 60-day follow-up age.";
  } else {
    returnShare.status = "watch";
    returnShare.reason = "The share returning within 60 days is unchanged.";
  }
  indicators.push(returnShare);

  const timeToSecond = makeIndicator(
    "time_to_second",
    "Time to second visit",
    "Healthy when the median time decreases or stays at one week or less.",
    "days",
  );
  const currentSecondMedian = median(currentSecond);
  const referenceSecondMedian = median(referenceSecond);
  setValues(timeToSecond, currentSecondMedian, referenceSecondMedian);
  timeToSecond.currentSampleSize = currentCohort.length;
  timeToSecond.referenceSampleSize = referenceCohort.length;
  timeToSecond.currentConversions = currentSecond.length;
  timeToSecond.referenceConversions = referenceSecond.length;
  timeToSecond.currentShare = currentSecondShare;
  timeToSecond.referenceShare = referenceSecondShare;
  timeToSecond.currentMedianDays = currentSecondMedian;
  timeToSecond.referenceMedianDays = referenceSecondMedian;
  if (!sourceComplete) {
    timeToSecond.reason =
      evidence.sourceIssue ??
      "Check-In history is incomplete or still has unresolved review items.";
  } else if (
    currentCohort.length < policy.minimumParticipants ||
    referenceCohort.length < policy.minimumParticipants ||
    currentSecond.length < policy.minimumConversions ||
    referenceSecond.length < policy.minimumConversions
  ) {
    timeToSecond.reason = `Both 13-week cohorts need at least ${policy.minimumParticipants} people and ${policy.minimumConversions} second visits.`;
  } else if (currentSecondMedian! <= 7 || currentSecondMedian! < referenceSecondMedian!) {
    timeToSecond.status = "healthy";
    timeToSecond.reason =
      currentSecondMedian! <= 7
        ? "The median time to a second visit is one week or less."
        : "People are reaching a second visit sooner.";
  } else if (
    currentSecondMedian! > referenceSecondMedian! &&
    currentSecondMedian! > 7 &&
    currentSecondShare! < referenceSecondShare!
  ) {
    timeToSecond.status = "at_risk";
    timeToSecond.reason =
      "People are taking longer, the median exceeds one week, and fewer return within 60 days.";
  } else {
    timeToSecond.status = "watch";
    timeToSecond.reason = "The median time to a second visit is mixed or unchanged.";
  }
  indicators.push(timeToSecond);

  const timeToRegular = makeIndicator(
    "time_to_regular",
    "Time to regular attendance",
    "Healthy when people reach two of every three Sundays sooner.",
    "days",
  );
  const currentRegularMedian = median(currentRegular);
  const referenceRegularMedian = median(referenceRegular);
  setValues(timeToRegular, currentRegularMedian, referenceRegularMedian);
  timeToRegular.currentSampleSize = currentCohort.length;
  timeToRegular.referenceSampleSize = referenceCohort.length;
  timeToRegular.currentConversions = currentRegular.length;
  timeToRegular.referenceConversions = referenceRegular.length;
  timeToRegular.currentShare = currentRegularShare;
  timeToRegular.referenceShare = referenceRegularShare;
  timeToRegular.currentMedianDays = currentRegularMedian;
  timeToRegular.referenceMedianDays = referenceRegularMedian;
  if (!sourceComplete) {
    timeToRegular.reason =
      evidence.sourceIssue ??
      "Check-In history is incomplete or still has unresolved review items.";
  } else if (
    currentCohort.length < policy.minimumParticipants ||
    referenceCohort.length < policy.minimumParticipants ||
    currentRegular.length < policy.minimumConversions ||
    referenceRegular.length < policy.minimumConversions
  ) {
    timeToRegular.reason = `Both 13-week cohorts need at least ${policy.minimumParticipants} people and ${policy.minimumConversions} regular attenders.`;
  } else if (currentRegularMedian! < referenceRegularMedian!) {
    timeToRegular.status = "healthy";
    timeToRegular.reason = "People are reaching regular attendance sooner.";
  } else if (currentRegularMedian! > referenceRegularMedian!) {
    timeToRegular.status = "at_risk";
    timeToRegular.reason = "People are taking longer to reach regular attendance.";
  } else {
    timeToRegular.status = "watch";
    timeToRegular.reason = "The median time to regular attendance is unchanged.";
  }
  indicators.push(timeToRegular);

  const insufficient = indicators.some((item) => item.status === "insufficient_data");
  const insufficientIndicators = indicators.filter((item) => item.status === "insufficient_data");
  const healthyCount = indicators.filter((item) => item.status === "healthy").length;
  const atRiskCount = indicators.filter((item) => item.status === "at_risk").length;
  const status: KidsStudentHealth["status"] = insufficient
    ? "insufficient_data"
    : healthyCount >= policy.compositeHealthyCount
      ? "healthy"
      : atRiskCount >= policy.compositeAtRiskCount
        ? "at_risk"
        : "watch";
  const insufficientIndicatorNames = insufficientIndicators
    .map((item) => item.title.toLowerCase())
    .join(", ");
  const reason =
    status === "insufficient_data"
      ? `Overall health is not scored because ${insufficientIndicatorNames} ${insufficientIndicators.length === 1 ? "does" : "do"} not meet its evidence requirements.`
      : `${healthyCount} of 5 indicators are Healthy and ${atRiskCount} are At Risk; the overall result uses an equal-weight majority.`;

  return {
    week: anchor,
    status,
    definition: KIDS_STUDENT_HEALTH_DEFINITION,
    reason,
    cohortCurrentStart,
    cohortCurrentEnd,
    cohortReferenceStart,
    cohortReferenceEnd,
    matchedAgeDays: policy.matchedFollowupDays,
    sourceQuality: !evidence.sourceReady
      ? "missing"
      : sourceComplete &&
          evidence.pendingReviewCount === 0 &&
          recentPartialCount === 0 &&
          referencePartialCount === 0
        ? "complete"
        : "partial",
    pendingReviewCount: evidence.pendingReviewCount,
    indicators,
  };
}
