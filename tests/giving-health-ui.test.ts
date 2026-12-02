import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import type { GivingHealth } from "@workspace/api-client-react";
import { GivingHealthCard } from "../artifacts/northpoint-dashboard/src/components/giving-health-card";

const appRequire = createRequire(
  new URL("../artifacts/northpoint-dashboard/package.json", import.meta.url),
);
const React = appRequire("react");
const { renderToStaticMarkup } = appRequire("react-dom/server");

const health: GivingHealth = {
  week: "2026-11-29",
  status: "healthy",
  definition: "Giving is Healthy when at least three of its five indicators are Healthy.",
  reason: "4 of 5 indicators are Healthy.",
  indicators: [
    {
      key: "general_giving_dollars",
      title: "General Giving dollars",
      status: "healthy",
      definition: "General Giving is healthy when both matched dollar comparisons are higher.",
      reason: "Both comparisons are higher than their matched reference periods.",
      comparisons: [
        {
          label: "Matched MTD vs prior month",
          unit: "USD",
          currentValue: 1200,
          referenceValue: 500,
          change: 700,
          percentChange: 140,
        },
      ],
      cohorts: null,
    },
    {
      key: "second_gift_timing",
      title: "First gift to second gift",
      status: "healthy",
      definition: "Recent cohorts return sooner for a second gift.",
      reason: "Recent cohorts reached the event sooner.",
      comparisons: [
        {
          label: "Average time among people who converted",
          unit: "days",
          currentValue: 2,
          referenceValue: 7,
          change: -5,
          percentChange: -71.4,
        },
        {
          label: "Cohort share by matched age",
          unit: "percent",
          currentValue: 80,
          referenceValue: 50,
          change: 30,
          percentChange: 60,
        },
      ],
      cohorts: {
        commonAgeDays: 59,
        currentParticipants: 30,
        currentConverted: 24,
        referenceParticipants: 30,
        referenceConverted: 15,
        currentMonths: ["2026-08", "2026-09", "2026-10"],
        referenceMonths: ["2026-05", "2026-06", "2026-07"],
      },
    },
  ],
};

describe("Giving health card", () => {
  it("shows aggregate status, definitions, reference comparisons, and matched-age cohort context", () => {
    const html = renderToStaticMarkup(React.createElement(GivingHealthCard, { health }));
    expect(html).toContain("Overall giving health");
    expect(html).toContain("Healthy");
    expect(html).toContain("General Giving is healthy");
    expect(html).toContain("$1,200.00");
    expect(html).toContain("$500.00");
    expect(html).toContain("140.0%");
    expect(html).toContain("Matched-age cohort");
    expect(html).toContain("59 days");
    expect(html).toContain("Recent: Aug, Sep, Oct");
    expect(html).toContain("Previous: May, Jun, Jul");
    expect(html).toContain("24 / 30 participants");
    expect(html).toContain("15 / 30 participants");
    expect(html).not.toMatch(/person-[a-z0-9]+|donor-[a-z0-9]+/i);
  });
});
