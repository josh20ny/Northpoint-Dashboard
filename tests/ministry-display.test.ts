import { describe, expect, it } from "vitest";
import type { MinistryMetric } from "@workspace/api-zod";
import {
  buildSeries,
  scopeLabel,
  seriesScopeLabel,
  isGuestServicesSeries,
  selectSundayTotal,
  collapseInsideOutSummarySeries,
  givingLeadSeries,
  type Series,
} from "../artifacts/northpoint-dashboard/src/lib/ministry-data";

function metric(week: string, source: string): MinistryMetric {
  return {
    measure: "attendance_headcount",
    title: "Attendance (workbook headcount)",
    scope: "service-1",
    week,
    value: 20,
    unit: "attendances",
    quality: "complete",
    denominator: null,
    flags: [],
    source,
    sourceAsOf: `${week}T12:00:00.000Z`,
    definitionVersion: "source-native-v3",
  };
}

describe("ministry service scope labels", () => {
  it("orders Giving's primary cards and keeps unavailable units in the same row", () => {
    const series = (measure: string, unit: string): Series => ({
      key: `${measure}::all::week::${unit}`,
      measure,
      scope: "all",
      period: "week",
      title: measure,
      unit,
      byWeek: new Map(),
    });
    const lead = givingLeadSeries(
      [series("first_time_givers", "giving_units"), series("giving_total", "USD_minor")],
      "2026-11-15",
    );

    expect(lead.map((item) => item.measure)).toEqual([
      "giving_total",
      "giving_units",
      "first_time_givers",
    ]);
    expect(lead[1]?.byWeek.get("2026-11-15")).toMatchObject({
      value: null,
      quality: "missing",
      flags: ["general_giving_unit_unavailable"],
    });
  });

  it("keeps first-time givers in the Giving top row when the API omits that series", () => {
    const total: Series = {
      key: "giving_total::all::week::USD_minor",
      measure: "giving_total",
      scope: "all",
      period: "week",
      title: "General Giving",
      unit: "USD_minor",
      byWeek: new Map(),
    };

    const lead = givingLeadSeries([total], "2026-11-15");

    expect(lead.map((item) => item.measure)).toEqual([
      "giving_total",
      "giving_units",
      "first_time_givers",
    ]);
    expect(lead[2]?.byWeek.get("2026-11-15")).toMatchObject({
      value: null,
      quality: "missing",
      flags: ["first_time_givers_unavailable"],
    });
  });

  it("never promotes a service-only row to the Sunday-wide headline", () => {
    const serviceRows = [
      { measure: "attendance", scope: "service-1", week: "2026-11-15", value: 29 },
      { measure: "attendance", scope: "service-2", week: "2026-11-15", value: 43 },
    ];
    expect(selectSundayTotal(serviceRows, "attendance", "2026-11-15")).toBeUndefined();
    expect(
      selectSundayTotal(
        [...serviceRows, { measure: "attendance", scope: "all", week: "2026-11-15", value: 68 }],
        "attendance",
        "2026-11-15",
      ),
    ).toMatchObject({ scope: "all", value: 68 });
  });

  it("collapses InsideOut's evening card only when it duplicates the Sunday total", () => {
    const makeSeries = (scope: string, value: number) => ({
      key: `attendance|${scope}|week|people`,
      measure: "attendance",
      scope,
      period: "week" as const,
      title: "Weekly unique participants",
      unit: "people",
      byWeek: new Map([
        [
          "2026-11-15",
          {
            ...metric("2026-11-15", "pco"),
            measure: "attendance",
            title: "Weekly unique participants",
            scope,
            period: "week" as const,
            value,
            unit: "people",
          },
        ],
      ]),
    });

    const same = collapseInsideOutSummarySeries(
      [makeSeries("all", 83), makeSeries("service-3", 83)],
      "2026-11-15",
    );
    expect(same.series).toHaveLength(1);
    expect(same.combinedTotalKey).toBe("attendance|all|week|people");

    const different = collapseInsideOutSummarySeries(
      [makeSeries("all", 83), makeSeries("service-3", 82)],
      "2026-11-15",
    );
    expect(different.series).toHaveLength(2);
    expect(different.combinedTotalKey).toBeNull();
  });

  it("does not substitute legacy group headcounts for distinct active participants", () => {
    const legacyRows = [
      {
        measure: "workbook_total_group_attendance",
        scope: "all",
        week: "2026-11-15",
        value: 900,
      },
      {
        measure: "group_attendance",
        scope: "all",
        week: "2026-11-15",
        value: 212,
      },
    ];
    expect(selectSundayTotal(legacyRows, "group_participants", "2026-11-15")).toBeUndefined();
  });

  it("shows LU weekly, Safety and shared Kids’ Check-In scheduling without workbook totals", () => {
    for (const measure of ["scheduled", "accepted"]) {
      expect(isGuestServicesSeries({ measure, scope: "guest-services" })).toBe(true);
      expect(isGuestServicesSeries({ measure, scope: "safety-team" })).toBe(true);
      expect(isGuestServicesSeries({ measure, scope: "kids-checkin" })).toBe(true);
      expect(isGuestServicesSeries({ measure, scope: "all" })).toBe(false);
    }
    expect(
      isGuestServicesSeries({ measure: "guest_services_volunteers", scope: "guest-services" }),
    ).toBe(false);
  });
  it("keeps shared Kids’ Check-In and the Guest Services teams distinctly labelled", () => {
    expect(scopeLabel("kids-checkin", "pco")).toBe("Kids’ Check-In · shared team");
    expect(scopeLabel("guest-services", "pco")).toBe("Guest Services · LU weekly team");
    expect(scopeLabel("safety-team", "pco")).toBe("Guest Services · Safety team");
    expect(scopeLabel("transit-weekend", "pco")).toBe("Transit Weekend · separate team");
  });
  it("uses the approved fund category names for PCO and workbook history", () => {
    for (const source of ["pco", "workbook"])
      for (const [scope, label] of Object.entries({
        strategic: "Strategic",
        building: "Building",
        care: "Care",
        mosaic: "Mosaic",
        for: "FOR",
      }))
        expect(scopeLabel(scope, source)).toBe(label);
  });
  it("labels Fuel campaigns individually without assigning an unspecified workbook category", () => {
    for (const year of [2023, 2024, 2025, 2026, 2027])
      expect(scopeLabel(`fuel-${year}`, "pco")).toBe(`Fuel ${year}`);
    expect(scopeLabel("fuel", "workbook")).toBe("Fuel (campaign unspecified)");
  });
  it("labels the current 9:30 first service and keeps workbook history distinct", () => {
    expect(scopeLabel("service-1", "workbook")).toBe("9:30 AM (workbook)");
    expect(scopeLabel("service-1", "pco")).toBe("9:30 AM (PCO)");
    expect(scopeLabel("service-1")).toBe("First service");
  });

  it("identifies workbook history and both PCO service-time eras", () => {
    const weeks = ["2026-11-01", "2026-11-08", "2026-12-06"];
    const [series] = buildSeries([
      metric(weeks[0]!, "workbook"),
      metric(weeks[1]!, "pco"),
      metric(weeks[2]!, "pco"),
    ]);

    expect(seriesScopeLabel(series!, weeks)).toBe(
      "First service · 9:30 AM workbook / 9:00 AM PCO through Nov 29, 2026 / 9:30 AM PCO from Dec 6, 2026",
    );
  });

  it("keeps source-labeled workbook metrics as separate titled series", () => {
    const measures = [
      ["workbook_total_group_attendance", "Total group attendance · workbook"],
      ["workbook_group_member_attendance", "Group member attendance · workbook"],
      ["workbook_group_count_2025", "Group count · 2025 workbook"],
      ["workbook_group_count_2026", "Group count · 2026 workbook"],
    ] as const;
    const series = buildSeries(
      measures.map(([measure, title]) => ({
        ...metric("2026-11-01", "workbook"),
        measure,
        title,
      })),
    );

    expect(series.map(({ measure, title }) => [measure, title])).toEqual(
      expect.arrayContaining(measures.map(([measure, title]) => [measure, title])),
    );
    expect(series).toHaveLength(measures.length);
  });
});
