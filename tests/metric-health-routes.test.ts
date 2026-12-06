import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { createMetricHealthRouter } from "../artifacts/api-server/src/routes/metric-health";
import type { Principal } from "../artifacts/api-server/src/lib/auth";
import { AccessError } from "../artifacts/api-server/src/lib/administration";

const repo = vi.hoisted(() => ({
  createMetricHealthRule: vi.fn(),
  createMetricHealthRuleDraft: vi.fn(),
  listMetricHealthRules: vi.fn(),
  previewMetricHealthRule: vi.fn(),
  publishMetricHealthRule: vi.fn(),
  readMinistryHealth: vi.fn(),
  updateMetricHealthRule: vi.fn(),
}));
vi.mock("../artifacts/api-server/src/lib/metric-health", () => repo);
vi.mock("../artifacts/api-server/src/lib/audit", () => ({ recordAudit: vi.fn() }));

const userId = "11111111-1111-4111-8111-111111111111";
const ruleId = "22222222-2222-4222-8222-222222222222";
const now = "2026-11-24T12:00:00.000Z";
const input = {
  ministry: "connection",
  measure: "group_participants",
  scope: "all",
  direction: "higher",
  referenceMode: "previous_week",
  targetValue: null,
  greenThreshold: 100,
  yellowThreshold: 70,
  minimumEvidence: 10,
};
const record = {
  ...input,
  id: ruleId,
  ruleKey: "33333333-3333-4333-8333-333333333333",
  version: 1,
  status: "draft",
  effectiveFrom: null,
  createdBy: userId,
  createdAt: now,
  publishedBy: null,
  publishedAt: null,
  publishNote: null,
};

function app(role: Principal["role"] | null, withSession = false) {
  const server = express();
  server.use(express.json());
  if (withSession)
    server.use((_req, res, next) => {
      res.locals.session = { csrfToken: "health-csrf" };
      next();
    });
  server.use(
    createMetricHealthRouter({
      name: "test",
      enabled: true,
      async authenticate() {
        return role
          ? {
              userId,
              role,
              identity: {
                provider: "replit",
                subject: "test-subject",
                verifiedEmail: "test@example.invalid",
              },
            }
          : null;
      },
    }),
  );
  server.use(
    (error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) =>
      res.status(error instanceof AccessError ? error.status : 500).json({ error: error.message }),
  );
  return server;
}

beforeEach(() => {
  vi.clearAllMocks();
  repo.readMinistryHealth.mockResolvedValue({
    ministry: "connection",
    start: "2026-11-01",
    end: "2026-11-22",
    latestCompletedWeek: "2026-11-22",
    evaluations: [],
    serviceProgramming: null,
    givingHealth: null,
    kidsStudentHealth: null,
    connectionHealth: null,
  });
  repo.listMetricHealthRules.mockResolvedValue({ rules: [record], asOf: now });
  repo.createMetricHealthRule.mockResolvedValue(record);
});

describe("metric health authorization and contract validation", () => {
  it("serves health outcomes to signed-in aggregate readers without exposing editor APIs", async () => {
    expect((await request(app(null)).get("/v1/ministry-health/connection")).status).toBe(401);
    const staff = await request(app("staff")).get("/v1/ministry-health/connection");
    expect(staff.status).toBe(200);
    expect(staff.body).toMatchObject({ ministry: "connection", evaluations: [] });
    expect(repo.readMinistryHealth).toHaveBeenCalledWith(
      expect.objectContaining({ role: "staff" }),
      "connection",
      undefined,
      undefined,
    );
    repo.readMinistryHealth.mockResolvedValueOnce({
      ministry: "service-programming",
      start: "2026-11-01",
      end: "2026-11-29",
      latestCompletedWeek: "2026-11-29",
      evaluations: [],
      serviceProgramming: {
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
      },
      givingHealth: null,
      kidsStudentHealth: null,
      connectionHealth: null,
    });
    const serviceProgramming = await request(app("staff")).get(
      "/v1/ministry-health/service-programming",
    );
    expect(serviceProgramming.status).toBe(200);
    expect(serviceProgramming.body.serviceProgramming).toMatchObject({
      status: "at_risk",
      recentTrend: { direction: "negative", currentWeeks: 4, referenceWeeks: 4 },
      yearOverYear: { direction: "negative", positiveWeeks: 0, negativeWeeks: 4 },
    });
    repo.readMinistryHealth.mockResolvedValueOnce({
      ministry: "giving",
      start: "2026-11-01",
      end: "2026-11-29",
      latestCompletedWeek: "2026-11-29",
      evaluations: [],
      serviceProgramming: null,
      givingHealth: {
        week: "2026-11-29",
        status: "insufficient_data",
        definition: "Giving is Healthy when at least three of its five indicators are Healthy.",
        reason:
          "At least one indicator lacks adequate evidence, so the overall status is not scored.",
        indicators: [
          {
            key: "first_time_givers",
            title: "First-time givers",
            status: "insufficient_data",
            definition: "First-time giving is healthy when both comparisons are positive.",
            reason: "Some source links are incomplete.",
            comparisons: [
              {
                label: "Matched MTD vs prior month",
                unit: "people",
                currentValue: null,
                referenceValue: null,
                change: null,
                percentChange: null,
              },
            ],
            cohorts: null,
          },
        ],
      },
      kidsStudentHealth: null,
      connectionHealth: null,
    });
    const giving = await request(app("staff")).get("/v1/ministry-health/giving");
    expect(giving.status).toBe(200);
    expect(giving.body.givingHealth.status).toBe("insufficient_data");
    expect(JSON.stringify(giving.body)).not.toMatch(/person-123|donor-name|schedule-123/);
    repo.readMinistryHealth.mockResolvedValueOnce({
      ministry: "waumba-land",
      start: "2026-11-01",
      end: "2026-11-29",
      latestCompletedWeek: "2026-11-29",
      evaluations: [],
      serviceProgramming: null,
      givingHealth: null,
      kidsStudentHealth: {
        week: "2026-11-29",
        status: "insufficient_data",
        definition: "Shared student-ministry definition.",
        reason: "Source review is incomplete.",
        cohortCurrentStart: "2026-06-28",
        cohortCurrentEnd: "2026-09-20",
        cohortReferenceStart: "2026-03-22",
        cohortReferenceEnd: "2026-06-14",
        matchedAgeDays: 60,
        sourceQuality: "partial",
        pendingReviewCount: 2,
        indicators: [
          {
            key: "first_time_visits",
            title: "First-time visits",
            status: "insufficient_data",
            definition: "More first-time people in the recent period.",
            reason: "Two source rows still need review.",
            unit: "people",
            currentValue: 12,
            referenceValue: 10,
            difference: 2,
            currentSampleSize: 12,
            referenceSampleSize: 10,
            currentConversions: null,
            referenceConversions: null,
            currentShare: null,
            referenceShare: null,
            currentMedianDays: null,
            referenceMedianDays: null,
          },
        ],
      },
      connectionHealth: null,
    });
    const kids = await request(app("staff")).get("/v1/ministry-health/waumba-land");
    expect(kids.status).toBe(200);
    expect(kids.body.kidsStudentHealth).toMatchObject({
      status: "insufficient_data",
      pendingReviewCount: 2,
      indicators: [{ currentValue: 12, referenceValue: 10 }],
    });
    expect(JSON.stringify(kids.body)).not.toMatch(/person-123|private-checkin-id/);
    repo.readMinistryHealth.mockResolvedValueOnce({
      ministry: "connection",
      start: "2026-11-01",
      end: "2026-11-29",
      latestCompletedWeek: "2026-11-29",
      evaluations: [],
      serviceProgramming: null,
      givingHealth: null,
      kidsStudentHealth: null,
      connectionHealth: {
        week: "2026-11-29",
        status: "watch",
        definition: "People join groups and group participation grows.",
        reason: "The Connection indicators are mixed or unchanged.",
        sourceQuality: "complete",
        sourceNote: "All four indicators have complete source evidence.",
        cohortCurrentStart: "2026-06-01",
        cohortCurrentEnd: "2026-08-30",
        cohortReferenceStart: "2026-03-02",
        cohortReferenceEnd: "2026-05-31",
        matchedAgeDays: 90,
        indicators: [],
      },
    });
    const connection = await request(app("staff")).get("/v1/ministry-health/connection");
    expect(connection.status).toBe(200);
    expect(connection.body.connectionHealth).toMatchObject({
      status: "watch",
      matchedAgeDays: 90,
      sourceQuality: "complete",
    });
    expect(JSON.stringify(connection.body)).not.toMatch(/person-123|submission-123|membership-123/);
    expect((await request(app("leadership")).get("/v1/ministry-health/connection")).status).toBe(
      200,
    );
    repo.readMinistryHealth.mockRejectedValueOnce(
      new AccessError(404, "Ministry data not available"),
    );
    expect((await request(app("staff")).get("/v1/ministry-health/unknown")).status).toBe(404);
  });

  it("restricts rule definitions and changes to Admins", async () => {
    expect((await request(app("staff")).get("/v1/admin/metric-health-rules")).status).toBe(403);
    expect((await request(app("leadership")).get("/v1/admin/metric-health-rules")).status).toBe(
      403,
    );
    expect(repo.listMetricHealthRules).not.toHaveBeenCalled();
    const admin = await request(app("admin")).get("/v1/admin/metric-health-rules");
    expect(admin.status).toBe(200);
    expect(admin.body.rules).toHaveLength(1);
  });

  it("requires Admin, CSRF and valid input to create an unconfigured draft", async () => {
    expect(
      (await request(app("admin")).post("/v1/admin/metric-health-rules").send(input)).status,
    ).toBe(403);
    expect(
      (await request(app("staff", true)).post("/v1/admin/metric-health-rules").send(input)).status,
    ).toBe(403);
    expect(repo.createMetricHealthRule).not.toHaveBeenCalled();

    const previousOrigin = process.env.AUTH_ORIGIN;
    process.env.AUTH_ORIGIN = "https://northpoint.test";
    try {
      const response = await request(app("admin", true))
        .post("/v1/admin/metric-health-rules")
        .set("Origin", "https://northpoint.test")
        .set("X-CSRF-Token", "health-csrf")
        .send(input);
      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({ id: ruleId, status: "draft", version: 1 });
      expect(repo.createMetricHealthRule).toHaveBeenCalledWith(
        expect.objectContaining({ role: "admin" }),
        expect.objectContaining({ measure: "group_participants" }),
      );
    } finally {
      if (previousOrigin === undefined) delete process.env.AUTH_ORIGIN;
      else process.env.AUTH_ORIGIN = previousOrigin;
    }
  });

  it("rejects malformed rules before the service is called", async () => {
    const previousOrigin = process.env.AUTH_ORIGIN;
    process.env.AUTH_ORIGIN = "https://northpoint.test";
    try {
      const response = await request(app("admin", true))
        .post("/v1/admin/metric-health-rules")
        .set("Origin", "https://northpoint.test")
        .set("X-CSRF-Token", "health-csrf")
        .send({ ...input, minimumEvidence: -1 });
      expect(response.status).toBe(400);
      expect(repo.createMetricHealthRule).not.toHaveBeenCalled();
    } finally {
      if (previousOrigin === undefined) delete process.env.AUTH_ORIGIN;
      else process.env.AUTH_ORIGIN = previousOrigin;
    }
  });
});
