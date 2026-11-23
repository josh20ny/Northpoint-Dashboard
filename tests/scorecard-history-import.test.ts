import { describe, expect, it } from "vitest";
import { normalizeWeeklyHistoryRows } from "../artifacts/northpoint-dashboard/src/lib/scorecard-history-import";

const headers = [
  "Timestamp",
  "Did you watch online or attend in person?",
  "Rate the Welcome/Opening on a Scale of 1 to 4",
  "Rate Music on a scale of 1-4",
  "Rate the Vision Moment on a scale of 1-4",
  "Rate the Message on a scale of 1-4",
  "Rate the Production Quality on a scale of 1-4",
  "How did you FEEL walking away from the experience?",
  "Comments, ideas, notes or reasons?",
];

function excelDate(year: number, month: number, day: number, hour = 12) {
  return Date.UTC(year, month - 1, day, hour) / 86_400_000 + 25_569;
}

describe("weekly scorecard history normalization", () => {
  it("maps timestamps to the prior Sunday and preserves audience groups and decimal ratings", () => {
    const preview = normalizeWeeklyHistoryRows([
      headers,
      [excelDate(2026, 11, 16), "1st Service - In Person", 3.3, 3, 4, 3, 3, 4, "Comfortable service"],
      [excelDate(2026, 11, 17), "2nd Service - In Person", 4, 3.5, 3, 4, 4, 3, "Clear message"],
      [excelDate(2026, 11, 15), "Online", 2, 3, 3, 4, 3, 3, ""],
      [excelDate(2026, 11, 16), "", 3, 3, 3, 3, 3, 3, "not ingested"],
      ["", "", "", "", "", "", "", "", "comment-only; ignored"],
    ]);

    expect(preview).toMatchObject({
      responseCount: 3,
      excludedRows: 1,
      firstSunday: "2026-11-15",
      lastSunday: "2026-11-15",
    });
    expect(preview.batches).toHaveLength(3);
    expect(preview.responses).toHaveLength(3);
    expect(preview.batches.map((batch) => batch.audienceGroup).sort()).toEqual([
      "first_service",
      "online",
      "second_service",
    ]);
    const first = preview.batches.find((batch) => batch.audienceGroup === "first_service")!;
    expect(first.sourceRows).toEqual(["row:2"]);
    expect(first.answers.find((answer) => answer.questionId === "welcome")?.distribution).toEqual([
      { value: 3.3, count: 1 },
    ]);
    expect(preview.responses.find((response) => response.audienceGroup === "first_service")).toMatchObject({
      serviceDate: "2026-11-15",
      sourceRef: "row:2",
      submittedAtLocal: "2026-11-16T12:00:00",
      answers: [
        { questionId: "welcome", value: 3.3 },
        { questionId: "music", value: 3 },
        { questionId: "vision", value: 4 },
        { questionId: "message", value: 3 },
        { questionId: "production", value: 3 },
        { questionId: "walk_away", value: 4 },
      ],
      comment: "Comfortable service",
    });
    expect(preview.batches.find((batch) => batch.audienceGroup === "second_service")?.serviceDate).toBe(
      "2026-11-15",
    );
  });

  it("rejects unknown audience labels rather than silently discarding them", () => {
    expect(() =>
      normalizeWeeklyHistoryRows([
        headers,
        [excelDate(2026, 11, 15), "Some other service", 3, 3, 3, 3, 3, 3, ""],
      ]),
    ).toThrow("Unrecognized audience");
  });

  it("rejects populated ratings outside the published scale", () => {
    expect(() =>
      normalizeWeeklyHistoryRows([
        headers,
        [excelDate(2026, 11, 15), "Online", 5, 3, 3, 3, 3, 3, ""],
      ]),
    ).toThrow("between 1 and 4");
  });

  it("keeps missing ratings blank and parses textual local timestamps", () => {
    const preview = normalizeWeeklyHistoryRows([
      headers,
      ["11/22/2026 11:05:09 AM", "Online", 4, "", 3, "", 2, 4, "Saved as text"],
    ]);
    expect(preview.responses).toEqual([{
      serviceDate: "2026-11-22",
      audienceGroup: "online",
      sourceRef: "row:2",
      submittedAtLocal: "2026-11-22T11:05:09",
      answers: [
        { questionId: "welcome", value: 4 },
        { questionId: "vision", value: 3 },
        { questionId: "production", value: 2 },
        { questionId: "walk_away", value: 4 },
      ],
      comment: "Saved as text",
    }]);
    expect(preview.batches[0]?.answers.find((answer) => answer.questionId === "music")).toBeUndefined();
  });
});
