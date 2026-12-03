import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import type { KidsStudentHealth } from "@workspace/api-client-react";
import { KidsStudentHealthCard } from "../artifacts/northpoint-dashboard/src/components/kids-student-health-card";

const appRequire = createRequire(
  new URL("../artifacts/northpoint-dashboard/package.json", import.meta.url),
);
const React = appRequire("react");
const { renderToStaticMarkup } = appRequire("react-dom/server");

const health: KidsStudentHealth = {
  week: "2026-11-29",
  status: "insufficient_data",
  definition:
    "A ministry is healthy when Sunday attendance is stable or growing and people return sooner.",
  reason: "At least one indicator lacks complete reviewed evidence.",
  cohortCurrentStart: "2026-06-28",
  cohortCurrentEnd: "2026-09-27",
  cohortReferenceStart: "2026-03-22",
  cohortReferenceEnd: "2026-06-21",
  matchedAgeDays: 60,
  sourceQuality: "partial",
  pendingReviewCount: 4,
  indicators: [
    {
      key: "attendance",
      title: "Sunday attendance",
      status: "at_risk",
      definition: "Healthy when the latest four-Sunday average is stable or higher.",
      reason:
        "The recent four-week average is lower. The averages include 4 recent and 4 reference partial totals; this result is provisional and may change after review.",
      unit: "people",
      currentValue: 145.5,
      referenceValue: 180.5,
      difference: -35,
      currentSampleSize: 4,
      referenceSampleSize: 4,
      currentConversions: null,
      referenceConversions: null,
      currentShare: null,
      referenceShare: null,
      currentMedianDays: null,
      referenceMedianDays: null,
    },
    {
      key: "first_time_visits",
      title: "First-time visits",
      status: "healthy",
      definition: "Healthy when more people make their first Check-In across these ministries.",
      reason: "More people made their first eligible Check-In in the recent 13 weeks.",
      unit: "people",
      currentValue: 18,
      referenceValue: 15,
      difference: 3,
      currentSampleSize: 18,
      referenceSampleSize: 15,
      currentConversions: null,
      referenceConversions: null,
      currentShare: null,
      referenceShare: null,
      currentMedianDays: null,
      referenceMedianDays: null,
    },
    {
      key: "return_share",
      title: "First-time people returning",
      status: "healthy",
      definition: "Healthy when more first-time people return within 60 days.",
      reason: "A larger share returned within the same follow-up age.",
      unit: "percent",
      currentValue: 70,
      referenceValue: 55,
      difference: 15,
      currentSampleSize: 20,
      referenceSampleSize: 20,
      currentConversions: 14,
      referenceConversions: 11,
      currentShare: 70,
      referenceShare: 55,
      currentMedianDays: null,
      referenceMedianDays: null,
    },
  ],
};

describe("kids and student ministry health card", () => {
  it("shows plain-language health rules, matched cohorts, and review context", () => {
    const html = renderToStaticMarkup(React.createElement(KidsStudentHealthCard, { health }));
    expect(html).toContain("Overall ministry health");
    expect(html).toContain("Insufficient data");
    expect(html).toContain("Healthy");
    expect(html).toContain("Healthy when more people make their first Check-In");
    expect(html).toContain("Recent first visits: Jun 28, 2026");
    expect(html).toContain("60 days");
    expect(html).toContain("4 relevant Check-In records still need review");
    expect(html).toContain(
      "Sunday attendance uses every available weekly total, including partial values",
    );
    expect(html).toContain("Recent: 4/4 Sundays with totals");
    expect(html).toContain("4 recent and 4 reference partial totals");
    expect(html).toContain("14 / 20 · 70%");
    expect(html).toContain("attending at least two of any three Sundays");
    expect(html).not.toMatch(/private-person-id|checkin-[a-z0-9]+/i);
  });
});
