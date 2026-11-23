import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { createScorecardsRouter } from "../artifacts/api-server/src/routes/scorecards";
import type { Principal } from "../artifacts/api-server/src/lib/auth";
import { AccessError } from "../artifacts/api-server/src/lib/administration";

const repo = vi.hoisted(() => ({
  adminScorecardWorkspace: vi.fn(),
  createManualScorecardResponse: vi.fn(),
  createScorecardDraft: vi.fn(),
  createScorecardTemplate: vi.fn(),
  importScorecardHistory: vi.fn(),
  importScorecardSheet: vi.fn(),
  publishScorecardVersion: vi.fn(),
  readScorecardHistoryDetails: vi.fn(),
  readScorecards: vi.fn(),
  updateScorecardVersion: vi.fn(),
}));

vi.mock("../artifacts/api-server/src/lib/scorecards", () => repo);
vi.mock("../artifacts/api-server/src/lib/audit", () => ({ recordAudit: vi.fn() }));

const id = "11111111-1111-4111-8111-111111111111";
const versionId = "22222222-2222-4222-8222-222222222222";
const occurrenceId = "33333333-3333-4333-8333-333333333333";

function app(role: Principal["role"] | null, csrfSession = false) {
  const server = express();
  server.use(express.json());
  if (csrfSession)
    server.use((_req, res, next) => {
      res.locals.session = { csrfToken: "synthetic-csrf" };
      next();
    });
  server.use(
    createScorecardsRouter({
      name: "synthetic",
      enabled: true,
      async authenticate() {
        return role
          ? {
              userId: id,
              role,
              identity: {
                provider: "replit",
                subject: "fixture",
                verifiedEmail: "fixture@example.invalid",
              },
            }
          : null;
      },
    }),
  );
  server.use(
    (error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) =>
      res.status(error instanceof AccessError ? error.status : 500).json({ error: "test error" }),
  );
  return server;
}

beforeEach(() => {
  vi.clearAllMocks();
  repo.readScorecards.mockResolvedValue({
    ministry: "insideout",
    ministryName: "InsideOut",
    occurrences: [],
    trends: [],
    historical: [],
    asOf: "2026-11-20T12:00:00.000Z",
  });
  repo.adminScorecardWorkspace.mockResolvedValue({
    templates: [],
    legacyCandidates: [],
    auditEvents: [],
    recentSources: [],
    asOf: "2026-11-20T12:00:00.000Z",
  });
  repo.createManualScorecardResponse.mockResolvedValue({
    id,
    templateVersionId: versionId,
    occurrenceId,
    createdAt: "2026-11-20T12:00:00.000Z",
    supersedesId: null,
  });
  repo.importScorecardSheet.mockResolvedValue({
    id,
    templateVersionId: versionId,
    occurrenceId,
    createdAt: "2026-11-20T12:00:00.000Z",
    supersedesId: null,
  });
  repo.importScorecardHistory.mockResolvedValue({
    templateVersionId: versionId,
    sourceHash: "a".repeat(64),
    importedGroups: 1,
    totalResponses: 1,
    importedResponseDetails: 0,
  });
  repo.readScorecardHistoryDetails.mockResolvedValue({
    serviceDate: "2026-11-15",
    responses: [],
  });
});

describe("scorecard route authorization and validation", () => {
  it("requires a signed-in staff account for scorecard summaries", async () => {
    expect((await request(app(null)).get("/v1/scorecards/insideout")).status).toBe(401);
    const response = await request(app("staff")).get("/v1/scorecards/insideout");
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ ministry: "insideout", occurrences: [], trends: [] });
    expect(repo.readScorecards).toHaveBeenCalledWith(expect.objectContaining({ role: "staff" }), "insideout");
  });

  it("keeps template history and sheet imports Admin-only", async () => {
    expect((await request(app("staff")).get("/v1/admin/scorecards")).status).toBe(403);
    const deniedImport = await request(app("staff", true))
      .post("/v1/admin/scorecard-imports")
      .send({});
    const deniedHistoryImport = await request(app("staff", true))
      .post("/v1/admin/scorecard-history-imports")
      .send({});
    expect(deniedImport.status).toBe(403);
    expect(deniedHistoryImport.status).toBe(403);
    expect(repo.adminScorecardWorkspace).not.toHaveBeenCalled();
    expect(repo.importScorecardSheet).not.toHaveBeenCalled();
    expect(repo.importScorecardHistory).not.toHaveBeenCalled();
  });

  it("requires CSRF before creating a manual response", async () => {
    const response = await request(app("staff"))
      .post("/v1/scorecard-responses")
      .send({
        templateVersionId: versionId,
        occurrenceId,
        answers: [{ questionId: "clarity", value: 3 }],
      });
    expect(response.status).toBe(403);
    expect(repo.createManualScorecardResponse).not.toHaveBeenCalled();
  });

  it("allows an authorized staff member to submit a typed manual response", async () => {
    const oldOrigin = process.env.AUTH_ORIGIN;
    process.env.AUTH_ORIGIN = "https://northpoint.test";
    try {
      const response = await request(app("staff", true))
        .post("/v1/scorecard-responses")
        .set("Origin", "https://northpoint.test")
        .set("X-CSRF-Token", "synthetic-csrf")
        .send({
          templateVersionId: versionId,
          occurrenceId,
          answers: [{ questionId: "clarity", value: 3 }],
        });
      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({ templateVersionId: versionId, occurrenceId });
      expect(repo.createManualScorecardResponse).toHaveBeenCalledWith(
        expect.objectContaining({ role: "staff" }),
        expect.objectContaining({ templateVersionId: versionId }),
      );
    } finally {
      if (oldOrigin === undefined) delete process.env.AUTH_ORIGIN;
      else process.env.AUTH_ORIGIN = oldOrigin;
    }
  });

  it("requires Admin plus CSRF for weekly history import", async () => {
    const oldOrigin = process.env.AUTH_ORIGIN;
    process.env.AUTH_ORIGIN = "https://northpoint.test";
    try {
      const response = await request(app("admin", true))
        .post("/v1/admin/scorecard-history-imports")
        .set("Origin", "https://northpoint.test")
        .set("X-CSRF-Token", "synthetic-csrf")
        .send({
          templateVersionId: versionId,
          sourceName: "weekly.xlsx",
          sourceHash: "a".repeat(64),
          batches: [{
            serviceDate: "2026-11-15",
            audienceGroup: "online",
            responseCount: 1,
            sourceRows: ["row:2"],
            answers: [],
          }],
        });
      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({ importedGroups: 1, totalResponses: 1 });
      expect(repo.importScorecardHistory).toHaveBeenCalledWith(
        expect.objectContaining({ role: "admin" }),
        expect.objectContaining({ sourceName: "weekly.xlsx" }),
      );
    } finally {
      if (oldOrigin === undefined) delete process.env.AUTH_ORIGIN;
      else process.env.AUTH_ORIGIN = oldOrigin;
    }
  });

  it("limits individual historical response details to Admins", async () => {
    expect(
      (await request(app("staff")).get("/v1/admin/scorecard-history-details/service-programming/2026-11-15")).status,
    ).toBe(403);
    const response = await request(app("admin"))
      .get("/v1/admin/scorecard-history-details/service-programming/2026-11-15");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ serviceDate: "2026-11-15", responses: [] });
    expect(repo.readScorecardHistoryDetails).toHaveBeenCalledWith(
      expect.objectContaining({ role: "admin" }),
      "service-programming",
      "2026-11-15",
    );
  });

  it("preserves the ministry not-found response for unsupported scorecard paths", async () => {
    repo.readScorecards.mockRejectedValueOnce(new AccessError(404, "Scorecard ministry not found"));
    expect((await request(app("staff")).get("/v1/scorecards/giving")).status).toBe(404);
    expect(repo.readScorecards).toHaveBeenCalledWith(expect.objectContaining({ role: "staff" }), "giving");
  });
});
