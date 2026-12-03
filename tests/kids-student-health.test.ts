import { describe, expect, it } from "vitest";
import {
  evaluateKidsStudentHealth,
  KIDS_STUDENT_HEALTH_POLICY,
  type KidsStudentHealthEvidence,
  type KidsStudentFirstVisit,
} from "../artifacts/api-server/src/lib/kids-student-health";

const anchor = "2026-11-29";
const ministry = "upstreet";

function addDays(date: string, days: number) {
  const shifted = new Date(`${date}T12:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

function sundays(start: string, count: number) {
  return Array.from({ length: count }, (_, index) => addDays(start, index * 7));
}

function firstVisit(personId: string, serviceDate: string, sourceMinistry = ministry) {
  return {
    personId,
    ministry: sourceMinistry,
    serviceDate,
    occurredAt: `${serviceDate}T14:00:00.000Z`,
    checkInId: `checkin-${personId}-${sourceMinistry}`,
  } satisfies KidsStudentFirstVisit;
}

function evidence(): KidsStudentHealthEvidence {
  const firstVisits: KidsStudentFirstVisit[] = [];
  const anyCheckIns: KidsStudentHealthEvidence["anyCheckIns"] = [];
  const referenceCohortDates = sundays("2026-03-22", 12);
  const currentCohortDates = sundays("2026-06-28", 12);

  for (const [cohort, dates, converts, lag] of [
    ["reference", referenceCohortDates, 6, 14],
    ["current", currentCohortDates, 9, 7],
  ] as const) {
    dates.forEach((date, index) => {
      const personId = `${cohort}-cohort-person-${index}`;
      firstVisits.push(firstVisit(personId, date));
      anyCheckIns.push({ personId, serviceDate: date });
      if (index < converts) {
        const returnDate = addDays(date, lag);
        anyCheckIns.push({ personId, serviceDate: returnDate });
      }
    });
  }

  sundays("2026-06-07", 12).forEach((date, index) => {
    const personId = `reference-volume-person-${index}`;
    firstVisits.push(firstVisit(personId, date));
    anyCheckIns.push({ personId, serviceDate: date });
  });
  sundays("2026-09-06", 15).forEach((date, index) => {
    const personId = `current-volume-person-${index}`;
    firstVisits.push(firstVisit(personId, date));
    anyCheckIns.push({ personId, serviceDate: date });
  });
  sundays("2026-10-04", 8).forEach((date, weekIndex) => {
    for (let personIndex = 0; personIndex < 3; personIndex++) {
      const personId = `current-recent-person-${weekIndex}-${personIndex}`;
      firstVisits.push(firstVisit(personId, date));
      anyCheckIns.push({ personId, serviceDate: date });
    }
  });

  const attendance = sundays("2026-10-11", 8).map((week, index) => ({
    week,
    value: index < 4 ? 100 : 110,
    quality: "complete",
  }));
  return {
    ministry,
    anchor,
    attendance,
    firstVisits,
    anyCheckIns,
    coverageStart: "2018-01-01",
    coverageEnd: anchor,
    historyComplete: true,
    sourceReady: true,
    pendingReviewCount: 0,
    sourceIssue: null,
  };
}

describe("code-defined kids and student health policy", () => {
  it("scores the five approved indicators and matched 60-day cohorts", () => {
    const result = evaluateKidsStudentHealth(evidence());
    expect(result).toMatchObject({
      week: anchor,
      status: "healthy",
      matchedAgeDays: 60,
      sourceQuality: "complete",
      indicators: [
        { key: "attendance", status: "healthy", currentValue: 110, referenceValue: 100 },
        { key: "first_time_visits", status: "healthy", currentValue: 39, referenceValue: 23 },
        {
          key: "return_share",
          status: "healthy",
          currentConversions: 8,
          referenceConversions: 5,
        },
        {
          key: "time_to_second",
          status: "healthy",
          currentMedianDays: 7,
          referenceMedianDays: 14,
        },
        {
          key: "time_to_regular",
          status: "healthy",
          currentMedianDays: 7,
          referenceMedianDays: 14,
        },
      ],
    });
    expect(KIDS_STUDENT_HEALTH_POLICY).toMatchObject({
      minimumAttendanceWeeks: 1,
      comparisonWindowWeeks: 13,
      matchedFollowupDays: 60,
      minimumParticipants: 10,
      minimumConversions: 3,
      regularAttendanceVisits: 2,
      regularAttendanceSundayWindow: 3,
    });
  });

  it("does not reset first-time status when someone ages into another ministry", () => {
    const source = evidence();
    const baseline = evaluateKidsStudentHealth(source).indicators.find(
      (item) => item.key === "first_time_visits",
    )?.currentValue;
    source.firstVisits.push(
      firstVisit("age-up-person", "2026-10-04", "waumba-land"),
      firstVisit("age-up-person", "2026-10-11", "upstreet"),
    );
    const result = evaluateKidsStudentHealth(source);
    const firstTime = result.indicators.find((item) => item.key === "first_time_visits");
    expect(firstTime?.currentValue).toBe(baseline);
  });

  it("requires a falling return share with worsening time before marking second visits At Risk", () => {
    const slowerButMoreReturn = evidence();
    const dates = sundays("2026-06-28", 12);
    for (let index = 1; index <= 8; index++) {
      const personId = `current-cohort-person-${index}`;
      slowerButMoreReturn.anyCheckIns = slowerButMoreReturn.anyCheckIns.filter(
        (visit) => visit.personId !== personId || visit.serviceDate === dates[index],
      );
      slowerButMoreReturn.anyCheckIns.push({
        personId,
        serviceDate: addDays(dates[index]!, 21),
      });
    }
    expect(
      evaluateKidsStudentHealth(slowerButMoreReturn).indicators.find(
        (item) => item.key === "time_to_second",
      )?.status,
    ).toBe("watch");

    const slowerAndFewerReturns = evidence();
    for (let index = 1; index <= 8; index++) {
      const personId = `current-cohort-person-${index}`;
      slowerAndFewerReturns.anyCheckIns = slowerAndFewerReturns.anyCheckIns.filter(
        (visit) => visit.personId !== personId || visit.serviceDate === dates[index],
      );
      if (index <= 3) {
        slowerAndFewerReturns.anyCheckIns.push({
          personId,
          serviceDate: addDays(dates[index]!, 21),
        });
      }
    }
    expect(
      evaluateKidsStudentHealth(slowerAndFewerReturns).indicators.find(
        (item) => item.key === "time_to_second",
      )?.status,
    ).toBe("at_risk");
  });

  it("does not count a same-day Check-In as a return and shows values below evidence floors", () => {
    const source = evidence();
    source.anyCheckIns.push(
      { personId: "same-day-only", serviceDate: "2026-07-05" },
      { personId: "same-day-only", serviceDate: "2026-07-05" },
    );
    source.firstVisits.push(firstVisit("same-day-only", "2026-07-05"));
    const result = evaluateKidsStudentHealth(source);
    const returnShare = result.indicators.find((item) => item.key === "return_share");
    expect(returnShare?.currentConversions).toBe(8);
    expect(returnShare?.currentSampleSize).toBe(24);
    expect(returnShare?.currentValue).toBeCloseTo((8 / 24) * 100);

    const sparse = evaluateKidsStudentHealth({
      ...source,
      firstVisits: source.firstVisits.filter(
        (visit) =>
          !visit.personId.startsWith("current-cohort-person") &&
          !visit.personId.startsWith("reference-cohort-person"),
      ),
    });
    const timing = sparse.indicators.find((item) => item.key === "time_to_second");
    expect(timing?.status).toBe("insufficient_data");
    expect(timing?.currentConversions).toBe(0);
    expect(sparse.status).toBe("insufficient_data");
  });

  it("shows evidence-qualified statuses while marking pending-review data partial", () => {
    const result = evaluateKidsStudentHealth({
      ...evidence(),
      pendingReviewCount: 4,
      sourceIssue: "Check-In history still has unresolved review items.",
    });
    expect(result.sourceQuality).toBe("partial");
    expect(result.pendingReviewCount).toBe(4);
    expect(result.indicators.map((item) => item.status)).toEqual([
      "healthy",
      "healthy",
      "healthy",
      "healthy",
      "healthy",
    ]);
    expect(result.status).toBe("healthy");
    expect(JSON.stringify(result)).not.toMatch(/cohort-person|checkin-/);
  });

  it("scores any available partial Sunday totals and marks the result provisional", () => {
    const source = evidence();
    source.attendance = source.attendance
      .filter((_, index) => index === 0 || index === 4)
      .map((week) => ({ ...week, quality: "partial" }));
    const result = evaluateKidsStudentHealth(source);
    const attendance = result.indicators.find((item) => item.key === "attendance");

    expect(attendance).toMatchObject({
      status: "healthy",
      currentValue: 110,
      referenceValue: 100,
      currentSampleSize: 1,
      referenceSampleSize: 1,
    });
    expect(attendance?.reason).toContain("1 recent and 1 reference partial totals");
    expect(result.sourceQuality).toBe("partial");
  });

  it("averages all available partial totals without filling missing weeks with zero", () => {
    const source = evidence();
    const weeklyTotals = [172, 163, 225, 162, 156, 126, 144, 156];
    source.attendance = source.attendance.map((week, index) => ({
      ...week,
      value: weeklyTotals[index]!,
      quality: "partial",
    }));
    const result = evaluateKidsStudentHealth(source);
    const attendance = result.indicators.find((item) => item.key === "attendance");

    expect(attendance).toMatchObject({
      status: "at_risk",
      currentValue: 145.5,
      referenceValue: 180.5,
      difference: -35,
      currentSampleSize: 4,
      referenceSampleSize: 4,
    });
    expect(attendance?.reason).toContain("4 recent and 4 reference partial totals");
    expect(result.sourceQuality).toBe("partial");
  });

  it("keeps the composite insufficient when an independent indicator lacks evidence", () => {
    const source = evidence();
    const result = evaluateKidsStudentHealth({
      ...source,
      attendance: [],
      pendingReviewCount: 4,
      sourceIssue: "Check-In history still has unresolved review items.",
    });
    expect(result.status).toBe("insufficient_data");
    expect(result.reason).toContain("sunday attendance");
    expect(result.indicators.find((item) => item.key === "first_time_visits")?.status).toBe(
      "healthy",
    );
  });
});
