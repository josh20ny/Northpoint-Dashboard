import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import type { MinistryChartSeries } from "@workspace/api-client-react";
import { MinistryTrendChart } from "../artifacts/northpoint-dashboard/src/components/ministry-trend-chart";

const appRequire = createRequire(
  new URL("../artifacts/northpoint-dashboard/package.json", import.meta.url),
);
const React = appRequire("react");
const { renderToStaticMarkup } = appRequire("react-dom/server");

const series: MinistryChartSeries = {
  measure: "attendance",
  title: "Weekly unique participants",
  scope: "all",
  period: "week",
  unit: "people",
  points: [
    {
      week: "2026-11-08",
      value: 110,
      quality: "complete",
      priorWeek: "2025-11-09",
      priorValue: 99,
      priorQuality: "complete",
      average8: 102,
      average8RecordedWeeks: 8,
      average8Quality: "complete",
      sourceAsOf: null,
      priorSourceAsOf: null,
    },
    {
      week: "2026-11-15",
      value: 117,
      quality: "partial",
      priorWeek: "2025-11-16",
      priorValue: 100,
      priorQuality: "partial",
      average8: 105,
      average8RecordedWeeks: 7,
      average8Quality: "partial",
      sourceAsOf: null,
      priorSourceAsOf: null,
    },
  ],
};

describe("interactive ministry trend chart", () => {
  it("offers toggle controls for all three solid trend lines", () => {
    const html = renderToStaticMarkup(
      React.createElement(MinistryTrendChart, { title: "Attendance trends", series }),
    );

    expect(html).toContain('data-testid="toggle-trend-value"');
    expect(html).toContain('data-testid="toggle-trend-priorValue"');
    expect(html).toContain('data-testid="toggle-trend-average8"');
    expect(html).toContain('aria-label="Hide Current YTD"');
    expect(html).toContain("Prior-year YTD");
    expect(html).toContain("8-week average");
    expect(html).toContain("Partial values shown; missing weeks remain blank.");
    expect(html).not.toContain("stroke-dasharray");
  });

  it("explains when year-to-date trend data is unavailable", () => {
    const html = renderToStaticMarkup(
      React.createElement(MinistryTrendChart, { title: "Attendance trends" }),
    );
    expect(html).toContain("Year-to-date trend data is unavailable.");
  });
});
