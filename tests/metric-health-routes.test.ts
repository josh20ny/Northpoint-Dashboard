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
