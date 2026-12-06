import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import type { ConnectionHealth } from "@workspace/api-client-react";
import { ConnectionHealthCard } from "../artifacts/northpoint-dashboard/src/components/connection-health-card";
import { toneFor } from "../artifacts/northpoint-dashboard/src/components/kit";

const appRequire = createRequire(
  new URL("../artifacts/northpoint-dashboard/package.json", import.meta.url),
);
const React = appRequire("react");
const { renderToStaticMarkup } = appRequire("react-dom/server");

const health: ConnectionHealth = {
  week: "2026-11-29",
  status: "healthy",
  definition:
    "Connection is healthy when more people express interest in a group, they join sooner, and active groups and distinct participants grow year over year.",
  reason: "At least three of the four Connection indicators are Healthy.",
  sourceQuality: "complete",
  sourceNote: "All four indicators have complete source evidence.",
  cohortCurrentStart: "2026-06-01",
  cohortCurrentEnd: "2026-08-30",
  cohortReferenceStart: "2026-03-02",
  cohortReferenceEnd: "2026-05-31",
  matchedAgeDays: 90,
  indicators: [
    {
      key: "group_interest",
      title: "People expressing group interest",
      status: "healthy",
      definition: "More distinct people should complete the form.",
      reason: "12 more people expressed interest.",
      unit: "people",
      currentLabel: "Recent: Aug 31–Nov 29",
      referenceLabel: "Previous: Jun 1–Aug 30",
      currentValue: 12,
      referenceValue: 8,
      difference: 4,
      currentSampleSize: 12,
      referenceSampleSize: 8,
      currentConversions: null,
      referenceConversions: null,
      currentShare: null,
      referenceShare: null,
    },
    {
      key: "time_to_join",
      title: "Time from interest to joining",
      status: "healthy",
      definition: "The median time should decrease.",
      reason: "Median time decreased by 10 days.",
      unit: "days",
      currentLabel: "Jun 1–Aug 30 · 90-day follow-up",
      referenceLabel: "Mar 2–May 31 · 90-day follow-up",
      currentValue: 10,
      referenceValue: 20,
      difference: -10,
      currentSampleSize: 5,
      referenceSampleSize: 5,
      currentConversions: 3,
      referenceConversions: 3,
      currentShare: 60,
      referenceShare: 60,
    },
    {
      key: "group_count",
      title: "Active groups",
      status: "healthy",
      definition: "Active groups should increase year over year.",
      reason: "Active groups increased.",
      unit: "groups",
      currentLabel: "As of 2026-11-29",
      referenceLabel: "As of 2025-11-30",
      currentValue: 12,
      referenceValue: 10,
      difference: 2,
      currentSampleSize: null,
      referenceSampleSize: null,
      currentConversions: null,
      referenceConversions: null,
      currentShare: null,
      referenceShare: null,
    },
    {
      key: "group_participants",
      title: "Distinct active group participants",
      status: "healthy",
      definition: "Distinct group participants should increase year over year.",
      reason: "Participants increased.",
      unit: "people",
      currentLabel: "As of 2026-11-29",
      referenceLabel: "As of 2025-11-30",
      currentValue: 150,
      referenceValue: 120,
      difference: 30,
      currentSampleSize: null,
      referenceSampleSize: null,
      currentConversions: null,
      referenceConversions: null,
      currentShare: null,
      referenceShare: null,
    },
  ],
};

describe("Connection health card", () => {
  it("shows all four signals, matched periods, the definition, and timing conversion evidence", () => {
    const html = renderToStaticMarkup(React.createElement(ConnectionHealthCard, { health }));
    expect(html).toContain("Overall Connection health");
    expect(html).toContain("People expressing group interest");
    expect(html).toContain("Time from interest to joining");
    expect(html).toContain("Active groups");
    expect(html).toContain("Distinct active group participants");
    expect(html).toContain("Jun 1–Aug 30 · 90-day follow-up");
    expect(html).toContain("3 joined");
    expect(html).toContain("60.0% joined within 90 days");
    expect(html).toContain("five interested people and three joins");
    expect(html).toContain("Connection is healthy when more people express interest");
  });

  it("makes missing source coverage visible and uses the existing status colors", () => {
    const html = renderToStaticMarkup(
      React.createElement(ConnectionHealthCard, {
        health: {
          ...health,
          status: "insufficient_data",
          sourceQuality: "missing",
          sourceNote: "A completed People sync is required.",
        },
      }),
    );
    expect(html).toContain("A completed People sync is required.");
    expect(html).toContain('data-testid="text-connection-health-source-quality"');
    expect(toneFor("at_risk")).toBe("bad");
    expect(toneFor("watch")).toBe("warn");
    expect(toneFor("healthy")).toBe("ok");
    expect(toneFor("insufficient_data")).not.toBe("bad");
  });
});
