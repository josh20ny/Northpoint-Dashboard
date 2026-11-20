import { describe, expect, it } from "vitest";
import { ministryAnalytics } from "../artifacts/api-server/src/lib/ministry-data";
import type { MinistryComparison } from "@workspace/api-zod";

type InputRow = Parameters<typeof ministryAnalytics>[0][number];
const row = (
  week: string,
  value: number | null,
  quality = "complete",
  sourceAsOf = `${week}T12:00:00.000Z`,
): InputRow => ({
  measure: "attendance",
  scope: "all",
  week,
  period: "week",
  value,
  unit: "people",
  quality,
  sourceAsOf,
});
const comparison = (rows: InputRow[], anchor: string, weeks = 4) =>
  ministryAnalytics(rows, "upstreet", anchor, weeks).comparisons.find(
    (item) => item.measure === "attendance" && item.scope === "all",
  )!;

describe("server-side ministry comparisons and charts", () => {
  it("averages complete values including zero and reports the actual denominator", () => {
    const result = comparison(
      [
        row("2025-12-21", 20),
        row("2025-12-28", 0),
        row("2026-01-04", 30, "partial"),
        row("2026-01-11", 40),
        row("2025-01-12", 20),
      ],
      "2026-01-11",
    );
    expect(result).toMatchObject({
      windowWeeks: 4,
      averageStart: "2025-12-21",
      averageValue: 20,
      recordedWeeks: 3,
      currentValue: 40,
      priorWeek: "2025-01-12",
      priorValue: 20,
      change: 20,
      percentChange: 100,
      status: "available",
    } satisfies Partial<MinistryComparison>);
  });

  it("keeps a zero prior-year baseline numeric without inventing a percentage", () => {
    const result = comparison([row("2026-01-11", 3), row("2025-01-12", 0)], "2026-01-11");
    expect(result).toMatchObject({
      status: "zero_baseline",
      change: 3,
      percentChange: null,
    });
  });

  it("labels partial percentage comparisons and does not bridge chart gaps", () => {
    const rows = [
      row("2026-01-04", null, "missing"),
      row("2026-01-11", 12, "partial"),
      row("2025-01-05", 10),
      row("2025-01-12", 10),
    ];
    const result = comparison(rows, "2026-01-11");
    expect(result.status).toBe("partial_current");
    expect(result.change).toBeNull();
    expect(result.percentChange).toBe(20);
    const points = ministryAnalytics(rows, "upstreet", "2026-01-11", 4).charts[0]!.points;
    expect(points.find((point) => point.week === "2026-01-04")).toMatchObject({
      value: null,
      quality: "missing",
    });
    expect(points.find((point) => point.week === "2026-01-11")).toMatchObject({
      value: 12,
      quality: "partial",
    });
  });

  it("leaves the aligned baseline unavailable when a year has a 53rd Sunday", () => {
    const result = comparison([row("2023-12-31", 50)], "2023-12-31");
    expect(result).toMatchObject({
      status: "alignment_unavailable",
      priorWeek: null,
      priorValue: null,
      change: null,
    });
  });

  it("computes eight-week lines from recorded partial counts without treating gaps as zero", () => {
    const rows = [
      row("2026-01-04", 8),
      row("2026-01-11", 0),
      row("2026-01-18", 20),
      row("2026-01-25", 99, "partial"),
    ];
    const points = ministryAnalytics(rows, "upstreet", "2026-01-25", 1).charts[0]!.points;
    expect(points.at(-1)).toMatchObject({
      week: "2026-01-25",
      value: 99,
      average8: 127 / 4,
      average8RecordedWeeks: 4,
      average8Quality: "partial",
    });
    expect(ministryAnalytics(rows, "upstreet", "2026-01-25", 1).comparisons[0]).toMatchObject({
      windowWeeks: 1,
      averageValue: null,
      recordedWeeks: 0,
    });
  });

  it("keeps the eight-week chart window fixed when the comparison window changes", () => {
    const weeks = [
      "2025-12-07",
      "2025-12-14",
      "2025-12-21",
      "2025-12-28",
      "2026-01-04",
      "2026-01-11",
      "2026-01-18",
      "2026-01-25",
    ];
    const rows = weeks.map((week, index) => row(week, index + 1));
    const fourWeek = ministryAnalytics(rows, "upstreet", "2026-01-25", 4);
    const sixWeek = ministryAnalytics(rows, "upstreet", "2026-01-25", 6);

    expect(fourWeek.comparisons[0]).toMatchObject({
      windowWeeks: 4,
      averageValue: 6.5,
      recordedWeeks: 4,
    });
    expect(sixWeek.comparisons[0]).toMatchObject({
      windowWeeks: 6,
      averageValue: 5.5,
      recordedWeeks: 6,
    });
    expect(fourWeek.charts[0]?.points.at(-1)).toMatchObject({
      average8: 4.5,
      average8RecordedWeeks: 8,
    });
    expect(sixWeek.charts[0]?.points.at(-1)).toMatchObject({
      average8: 4.5,
      average8RecordedWeeks: 8,
    });
  });
});
