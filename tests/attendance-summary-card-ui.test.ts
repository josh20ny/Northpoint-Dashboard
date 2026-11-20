import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import type { AttendanceWorkspace } from "../lib/api-client-react/src/index";
import { AttendanceSummaryCard } from "../artifacts/northpoint-dashboard/src/components/attendance-summary-card";

const appRequire = createRequire(
  new URL("../artifacts/northpoint-dashboard/package.json", import.meta.url),
);
const React = appRequire("react");
const { renderToStaticMarkup } = appRequire("react-dom/server");

const workspace = {
  definition: null,
  weeks: [
    {
      week: "2026-11-15",
      value: 537,
      knownSubtotal: 537,
      quality: "complete",
      recordedServices: 2,
      expectedServices: 2,
      lastUpdatedAt: "2026-11-16T12:58:00.000Z",
    },
  ],
  revisions: [
    {
      id: "service-one",
      previousId: null,
      serviceDate: "2026-11-15",
      slot: "adult_service_1",
      valid: true,
      status: "recorded",
      count: 200,
      createdAt: "2026-11-16T12:58:00.000Z",
    },
    {
      id: "service-two",
      previousId: null,
      serviceDate: "2026-11-15",
      slot: "adult_service_2",
      valid: true,
      status: "recorded",
      count: 337,
      createdAt: "2026-11-16T12:58:00.000Z",
    },
  ],
  latestCompletedWeek: "2026-11-15",
  rollingAverage: { value: 670.5, windowWeeks: 4 },
  yearComparison: {
    status: "available",
    percentChange: -26.7,
    baselineWeek: "2025-11-16",
    baselineValue: 733,
    sourceCell: "Historical-Adults!P80",
  },
  definitionText:
    "People seated in the auditorium attending the service; excludes volunteers and people on stage.",
} as unknown as AttendanceWorkspace;

describe("Service Programming attendance summary card", () => {
  it("uses the shared metric-card layout and keeps its available service data", () => {
    const html = renderToStaticMarkup(
      React.createElement(AttendanceSummaryCard, {
        w: workspace,
        stale: false,
        showCell: true,
        averageWeeks: 4,
        onAverageChange: () => undefined,
      }),
    );

    expect(html).toContain("<h2");
    expect(html).toContain(">Attendance</h2>");
    expect(html).toContain("card-metric-service-programming-attendance");
    expect(html).toContain('data-testid="text-latest-total">537</p>');
    expect(html).toContain("4-wk avg · 670.5");
    expect(html).toContain("−26.7% YoY");
    expect(html).toContain("Adult service 1");
    expect(html).toContain(">200</p>");
    expect(html).toContain("Adult service 2");
    expect(html).toContain(">337</p>");
    expect(html).toContain("min-h-[270px]");
    expect(html).not.toContain("Context");
  });
});
