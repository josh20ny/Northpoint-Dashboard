import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/api-client-react/src/index", () => ({
  getGetAttendanceQueryKey: vi.fn(() => ["attendance"]),
  useGetAttendance: vi.fn(),
  useGetFoundation: vi.fn(),
}));
vi.mock("../lib/replit-auth-web/src/index", () => ({
  useAuth: () => ({ enabled: true, user: { id: "staff-fixture", role: "staff" } }),
}));
vi.mock("../artifacts/northpoint-dashboard/src/components/ministry-data", () => ({
  MinistrySummaryCard: () => null,
}));

const appRequire = createRequire(
  new URL("../artifacts/northpoint-dashboard/package.json", import.meta.url),
);
const React = appRequire("react");
const { renderToStaticMarkup } = appRequire("react-dom/server");
import { DashboardAttendanceSummary } from "../artifacts/northpoint-dashboard/src/pages/dashboard";

function renderSummary(yearChange: number) {
  return renderToStaticMarkup(
    React.createElement(DashboardAttendanceSummary, {
      week: "2026-11-15",
      total: 537,
      quality: "complete",
      recordedServices: 2,
      expectedServices: 2,
      knownSubtotal: null,
      chartData: [{ week: "2026-11-15", value: 537, average8: 612 }],
      averageValue: 670.5,
      averageWindowWeeks: 4,
      yearChange,
      yearComparisonStatus: "available",
      averageWeeks: 4,
      stale: false,
      onAverageChange: () => undefined,
      serviceProgrammingLink: React.createElement(
        "a",
        { href: "/ministries/service-programming", "data-testid": "link-attendance" },
        "Service Programming",
      ),
    }),
  );
}

describe("dashboard adult attendance summary", () => {
  it("uses the same compact card hierarchy and comparison treatment as ministry cards", () => {
    const html = renderSummary(-26.7);

    expect(html).toContain('data-testid="card-adult-attendance-summary"');
    expect(html).toContain('data-testid="text-adult-kpi">537</p>');
    expect(html).toContain("4-wk avg · 670.5");
    expect(html).toContain("−26.7% YoY");
    expect(html).toContain("bg-red-50 text-red-700");
    expect(html).toContain("min-h-[270px]");
    expect(html).not.toContain("rounded-lg border bg-background/60 p-4");
    expect(html).not.toContain("text-[48px]");
    expect(html).toContain("Service Programming");
  });

  it("uses green for positive year-over-year attendance growth", () => {
    const html = renderSummary(8.2);
    expect(html).toContain("+8.2% YoY");
    expect(html).toContain("bg-emerald-50 text-emerald-700");
  });
});
