import { createRequire } from "node:module";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  useMinistryData: vi.fn(),
  queryKey: vi.fn(() => ["ministry-data"]),
  user: { id: "staff-fixture", role: "staff" },
}));

vi.mock("../lib/api-client-react/src/index", () => ({
  getGetMinistryDataQueryKey: mocks.queryKey,
  getGetGivingTransactionsQueryKey: vi.fn(),
  useGetMinistryData: mocks.useMinistryData,
  useGetGivingTransactions: vi.fn(),
}));
vi.mock("../lib/replit-auth-web/src/index", () => ({
  useAuth: () => ({ user: mocks.user }),
}));

const appRequire = createRequire(
  new URL("../artifacts/northpoint-dashboard/package.json", import.meta.url),
);
const React = appRequire("react");
const { renderToStaticMarkup } = appRequire("react-dom/server");
import { MinistrySummaryCard } from "../artifacts/northpoint-dashboard/src/components/ministry-data";

const week = "2026-11-15";
function workspace(slug: "upstreet" | "connection", options: { withTotal?: boolean } = {}) {
  const connection = slug === "connection";
  const measure = connection ? "group_participants" : "attendance";
  const metrics = connection
    ? [
        {
          measure,
          title: "Distinct group participants",
          scope: "all",
          week,
          value: 811,
          unit: "people",
          quality: "complete",
          denominator: null,
          flags: [],
          source: null,
          sourceAsOf: null,
          definitionVersion: null,
        },
        {
          measure: "group_count",
          title: "Active groups",
          scope: "all",
          week,
          value: 196,
          unit: "groups",
          quality: "complete",
          denominator: null,
          flags: [],
          source: null,
          sourceAsOf: null,
          definitionVersion: null,
        },
        {
          measure: "group_attendance",
          title: "Reported meeting attendance",
          scope: "all",
          week,
          value: 212,
          unit: "attendances",
          quality: "complete",
          denominator: null,
          flags: [],
          source: null,
          sourceAsOf: null,
          definitionVersion: null,
        },
      ]
    : [
        ...(options.withTotal === false
          ? []
          : [
              {
                measure,
                title: "Attendance",
                scope: "all",
                week,
                value: 117,
                unit: "people",
                quality: "complete",
                denominator: null,
                flags: [],
                source: null,
                sourceAsOf: null,
                definitionVersion: null,
              },
            ]),
        {
          measure,
          title: "Attendance",
          scope: "service-1",
          week,
          value: 51,
          unit: "people",
          quality: "complete",
          denominator: null,
          flags: [],
          source: null,
          sourceAsOf: null,
          definitionVersion: null,
        },
        {
          measure,
          title: "Attendance",
          scope: "service-2",
          week,
          value: 88,
          unit: "people",
          quality: "complete",
          denominator: null,
          flags: [],
          source: null,
          sourceAsOf: null,
          definitionVersion: null,
        },
      ];
  return {
    ministry: slug,
    start: week,
    end: week,
    latestCompletedWeek: week,
    timezone: "America/Chicago",
    asOf: `${week}T18:00:00.000Z`,
    metrics,
    kpis: [],
    issues: [],
    comparisons: [
      {
        measure,
        title: connection ? "Distinct group participants" : "Attendance",
        scope: "all",
        period: "week",
        unit: "people",
        week,
        currentValue: connection ? 811 : options.withTotal === false ? null : 117,
        currentQuality: "complete",
        windowWeeks: 4,
        averageStart: "2026-10-25",
        averageValue: 105,
        recordedWeeks: 4,
        priorWeek: "2025-11-16",
        priorValue: 100,
        priorQuality: "complete",
        change: 17,
        percentChange: 17,
        status: "available",
        sourceAsOf: null,
        priorSourceAsOf: null,
      },
    ],
    charts: [
      {
        measure,
        title: connection ? "Distinct group participants" : "Attendance",
        scope: "all",
        period: "week",
        unit: "people",
        points: [
          {
            week: "2026-11-08",
            value: connection ? 800 : 110,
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
            week,
            value: connection ? 811 : options.withTotal === false ? null : 117,
            quality: "complete",
            priorWeek: "2025-11-16",
            priorValue: 100,
            priorQuality: "complete",
            average8: 105,
            average8RecordedWeeks: 8,
            average8Quality: "complete",
            sourceAsOf: null,
            priorSourceAsOf: null,
          },
        ],
      },
    ],
  };
}

function renderCard(slug: "upstreet" | "connection", data = workspace(slug)) {
  mocks.useMinistryData.mockReturnValue({
    data,
    isError: false,
    isLoading: false,
    isRefetchError: false,
    isPlaceholderData: false,
    isFetching: false,
    refetch: vi.fn(),
  });
  return renderToStaticMarkup(
    React.createElement(MinistrySummaryCard, {
      slug,
      name: slug === "upstreet" ? "UpStreet" : "Connection",
      reportingWeek: week,
    }),
  );
}

describe("Home ministry summary cards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the Sunday total as the headline and keeps service counts secondary", () => {
    const html = renderCard("upstreet");
    expect(html.match(/data-testid="text-summary-value-upstreet">([^<]+)/)?.[1]).toBe("117");
    expect(html).toContain("First service 51");
    expect(html).toContain("Second service 88");
    expect(html).toContain("year-to-date actuals and rolling eight-week average");
    expect(html).toContain("select-average-upstreet");
    expect(html).toContain('value="6"');
    expect(mocks.useMinistryData).toHaveBeenCalledWith(
      "upstreet",
      { start: week, end: week, averageWeeks: 4 },
      expect.any(Object),
    );
    expect(html).toContain("min-h-[270px]");
  });

  it("does not promote a first-service count when the Sunday total is missing", () => {
    const html = renderCard("upstreet", workspace("upstreet", { withTotal: false }));
    expect(html).not.toContain('data-testid="text-summary-value-upstreet"');
    expect(html).toContain("Sunday-wide total unavailable; service counts are shown separately.");
    expect(html).toContain("First service 51");
    expect(html).toContain("Second service 88");
  });

  it("shows Connection participants, groups, meeting attendance, and PCO-first disclosure", () => {
    const html = renderCard("connection");
    expect(html.match(/data-testid="text-summary-value-connection">([^<]+)/)?.[1]).toBe("811");
    expect(html).toContain("Active groups · 196");
    expect(html).toContain("Reported meeting attendance · 212");
    expect(html).toContain("PCO snapshots first; workbook fills dates without a snapshot.");
  });
});
