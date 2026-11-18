import { describe, expect, it } from "vitest";
import type { AttendanceRevision } from "@workspace/api-zod";
import { calculateAttendanceChart } from "../artifacts/api-server/src/lib/attendance-chart";

function service(date: string, slot: string, count: number): AttendanceRevision {
  return {
    id: `${date}-${slot}`,
    definitionId: "definition",
    serviceDate: date,
    slot,
    count,
    occurrenceId: null,
    status: "recorded",
    note: "Synthetic chart fixture",
    source: "manual",
    reviewMethod: null,
    createdAt: `${date}T18:00:00.000Z`,
    previousId: null,
    valid: true,
  };
}
function week(date: string, first: number, second: number) {
  return [
    service(date, "adult_service_1", first),
    service(date, "adult_service_2", second),
  ];
}

describe("adult attendance year-to-date chart", () => {
  it("aligns prior-year Sundays and computes the independent eight-week average", () => {
    const chart = calculateAttendanceChart(
      [
        ...week("2025-01-19", 30, 30),
        ...week("2026-01-04", 40, 60),
        ...week("2026-01-11", 0, 0),
        ...week("2026-01-18", 20, 30),
      ],
      "2026-01-25",
      "2026-02-01",
      "2025-01-01",
    );
    expect(chart).toHaveLength(4);
    expect(chart.find((point) => point.week === "2026-01-18")).toMatchObject({
      value: 50,
      priorWeek: "2025-01-19",
      priorValue: 60,
      average8: 50,
      average8RecordedWeeks: 3,
    });
    expect(chart.find((point) => point.week === "2026-01-25")).toMatchObject({
      value: null,
      quality: "missing",
      average8: 50,
    });
  });
});
