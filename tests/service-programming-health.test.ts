import { describe, expect, it } from "vitest";
import {
  evaluateServiceProgrammingHealth,
  SERVICE_PROGRAMMING_HEALTH_POLICY,
} from "../artifacts/api-server/src/lib/service-programming-health";
import { comparisonDates } from "../artifacts/api-server/src/lib/attendance-comparisons";
import type { AttendanceWeek } from "../lib/api-zod/src/index";

const sundays = [
  "2026-10-11",
  "2026-10-18",
  "2026-10-25",
  "2026-11-01",
  "2026-11-08",
  "2026-11-15",
  "2026-11-22",
  "2026-11-29",
];

function weeks(
  current: Array<number | null>,
  priorYear: Array<number | null>,
  qualities: Array<AttendanceWeek["quality"]> = sundays.map(() => "complete"),
): AttendanceWeek[] {
  return sundays.map((week, index) => ({
    week,
    value: qualities[index] === "complete" ? current[index]! : null,
    knownSubtotal: null,
    recordedServices: qualities[index] === "complete" ? 2 : 0,
    expectedServices: 2,
    quality: qualities[index]!,
    lastUpdatedAt: null,
    priorWeek: comparisonDates(week, 1).prior,
    priorValue: priorYear[index] ?? null,
    yearComparisonStatus: priorYear[index] === null ? "missing_baseline" : "available",
  }));
}

describe("code-defined Service Programming health policy", () => {
  it("is healthy only when both recent and consistent year-over-year indicators are positive", () => {
    const values = weeks(
      [700, 710, 720, 730, 800, 810, 820, 830],
      [600, 610, 620, 630, 700, 710, 720, 900],
    );
    const result = evaluateServiceProgrammingHealth(values, "2026-11-29");
    expect(result).toMatchObject({
      status: "healthy",
      recentTrend: { direction: "positive", currentWeeks: 4, referenceWeeks: 4 },
      yearOverYear: {
        direction: "positive",
        positiveWeeks: 3,
        negativeWeeks: 1,
        comparableWeeks: 4,
      },
    });
  });

  it("marks At Risk only when both indicators are negative", () => {
    const values = weeks(
      [800, 810, 820, 830, 700, 710, 720, 730],
      [900, 910, 920, 930, 800, 810, 820, 830],
    );
    const result = evaluateServiceProgrammingHealth(values, "2026-11-29");
    expect(result).toMatchObject({
      status: "at_risk",
      recentTrend: { direction: "negative" },
      yearOverYear: { direction: "negative", negativeWeeks: 4 },
    });
  });

  it("uses Watch for mixed indicators, flat momentum, and fewer than three positive YoY weeks", () => {
    const mixed = weeks(
      [800, 810, 820, 830, 700, 710, 720, 730],
      [600, 610, 620, 630, 680, 690, 730, 740],
    );
    expect(evaluateServiceProgrammingHealth(mixed, "2026-11-29").status).toBe("watch");

    const neutral = weeks(
      [700, 710, 720, 730, 700, 710, 720, 730],
      [600, 610, 620, 630, 680, 690, 730, 740],
    );
    expect(evaluateServiceProgrammingHealth(neutral, "2026-11-29")).toMatchObject({
      status: "watch",
      recentTrend: { direction: "neutral" },
      yearOverYear: { direction: "neutral", positiveWeeks: 2 },
    });
  });

  it("requires at least three complete Sundays in both recent windows", () => {
    const values = weeks(
      [700, 710, null, 730, 800, null, 820, 830],
      [600, 610, 620, 630, 700, 710, 720, 730],
      [
        "complete",
        "complete",
        "unrecorded",
        "complete",
        "complete",
        "unrecorded",
        "unrecorded",
        "complete",
      ],
    );
    expect(evaluateServiceProgrammingHealth(values, "2026-11-29")).toMatchObject({
      status: "insufficient_data",
      recentTrend: { direction: "insufficient_data", currentWeeks: 2, referenceWeeks: 3 },
    });
  });

  it("keeps unavailable prior-year baselines out of the comparison rather than treating them as zero", () => {
    const values = weeks(
      [700, 710, 720, 730, 800, 810, 820, 830],
      [600, null, 620, null, 700, null, 720, null],
    );
    expect(evaluateServiceProgrammingHealth(values, "2026-11-29")).toMatchObject({
      status: "insufficient_data",
      yearOverYear: { direction: "insufficient_data", comparableWeeks: 2 },
    });
  });

  it("uses one unambiguous approved workbook baseline and rejects conflicting ones", () => {
    const values = weeks(
      [700, 710, 720, 730, 800, 810, 820, 830],
      [600, null, 620, null, 700, null, 720, null],
    );
    const baselineValues = new Map([
      [comparisonDates("2026-11-15", 1).prior!, [710]],
      [comparisonDates("2026-11-29", 1).prior!, [730]],
    ]);
    expect(
      evaluateServiceProgrammingHealth(values, "2026-11-29", baselineValues).yearOverYear,
    ).toMatchObject({ direction: "positive", positiveWeeks: 4, comparableWeeks: 4 });
    baselineValues.set(comparisonDates("2026-11-29", 1).prior!, [730, 731]);
    baselineValues.set(comparisonDates("2026-11-15", 1).prior!, [710, 711]);
    expect(evaluateServiceProgrammingHealth(values, "2026-11-29", baselineValues)).toMatchObject({
      status: "insufficient_data",
      yearOverYear: { direction: "insufficient_data", comparableWeeks: 2 },
    });
  });

  it("exposes fixed code-owned policy values for server use", () => {
    expect(SERVICE_PROGRAMMING_HEALTH_POLICY).toMatchObject({
      recentWindowWeeks: 4,
      minimumCompleteWeeks: 3,
      minimumPositiveYearWeeks: 3,
    });
  });
});
