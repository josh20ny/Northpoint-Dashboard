import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import type { ServiceProgrammingHealth } from "@workspace/api-client-react";
import { ServiceProgrammingHealthCard } from "../artifacts/northpoint-dashboard/src/components/service-programming-health-card";
import { toneFor } from "../artifacts/northpoint-dashboard/src/components/kit";

const appRequire = createRequire(
  new URL("../artifacts/northpoint-dashboard/package.json", import.meta.url),
);
const React = appRequire("react");
const { renderToStaticMarkup } = appRequire("react-dom/server");

const health: ServiceProgrammingHealth = {
  week: "2026-11-29",
  status: "at_risk",
  definition:
    "The Service Programming Division is healthy when adult Sunday attendance is trending upward over time and is consistently growing year over year.",
  reason: "Recent momentum and year-over-year attendance are both negative.",
  recentTrend: {
    direction: "negative",
    currentAverage: 653.75,
    referenceAverage: 760.25,
    change: -106.5,
    percentChange: -14,
    currentWeeks: 4,
    referenceWeeks: 4,
    positiveWeeks: null,
    negativeWeeks: null,
    comparableWeeks: null,
    reason: "4 of 4 latest Sundays and 4 of 4 preceding Sundays are complete.",
  },
  yearOverYear: {
    direction: "negative",
    currentAverage: 653.75,
    referenceAverage: 767.75,
    change: -114,
    percentChange: -14.848,
    currentWeeks: 4,
    referenceWeeks: 4,
    positiveWeeks: 0,
    negativeWeeks: 4,
    comparableWeeks: 4,
    reason: "0 of 4 matched weeks are above last year; 4 are below.",
  },
};

describe("Service Programming health card", () => {
  it("shows the status, both comparisons, denominators, and definition", () => {
    const html = renderToStaticMarkup(
      React.createElement(ServiceProgrammingHealthCard, { health }),
    );
    expect(html).toContain("At Risk");
    expect(html).toContain("Recent momentum");
    expect(html).toContain("Year over year");
    expect(html).toContain("653.8");
    expect(html).toContain("760.3");
    expect(html).toContain("0 of 4 matched weeks");
    expect(html).toContain("The Service Programming Division is healthy");
    expect(html).toContain("Both indicators positive means Healthy");
    expect(html).toContain("both negative means At Risk");
  });

  it("uses red for At Risk and yellow for Watch", () => {
    expect(toneFor("at_risk")).toBe("bad");
    expect(toneFor("watch")).toBe("warn");
    expect(toneFor("healthy")).toBe("ok");
    expect(toneFor("insufficient_data")).not.toBe("bad");
  });
});
