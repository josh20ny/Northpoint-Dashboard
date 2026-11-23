import { Router, type IRouter } from "express";
import {
  CreateScorecardDraftBody,
  CreateScorecardDraftParams,
  CreateScorecardDraftResponse,
  CreateScorecardResponseBody,
  CreateScorecardResponseResponse,
  CreateScorecardTemplateBody,
  CreateScorecardTemplateResponse,
  GetAdminScorecardHistoryDetailsParams,
  GetAdminScorecardHistoryDetailsResponse,
  GetAdminScorecardsResponse,
  GetScorecardsParams,
  GetScorecardsResponse,
  ImportScorecardHistoryBody,
  ImportScorecardHistoryResponse,
  ImportScorecardSheetBody,
  ImportScorecardSheetResponse,
  PublishScorecardVersionBody,
  PublishScorecardVersionParams,
  PublishScorecardVersionResponse,
  UpdateScorecardVersionBody,
  UpdateScorecardVersionParams,
  UpdateScorecardVersionResponse,
} from "@workspace/api-zod";
import { requirePermission, sessionAuthProvider, type AuthProvider } from "../lib/auth";
import { AccessError } from "../lib/administration";
import { requireCsrf } from "../lib/security";
import {
  adminScorecardWorkspace,
  createManualScorecardResponse,
  createScorecardDraft,
  createScorecardTemplate,
  importScorecardHistory,
  importScorecardSheet,
  publishScorecardVersion,
  readScorecardHistoryDetails,
  readScorecards,
  updateScorecardVersion,
} from "../lib/scorecards";

export function createScorecardsRouter(provider: AuthProvider = sessionAuthProvider): IRouter {
  const r = Router();

  r.get("/v1/scorecards/:ministry", requirePermission("attendance:aggregate", provider), async (req, res) => {
    const path = GetScorecardsParams.safeParse(req.params);
    if (!path.success) throw new AccessError(400, "Invalid scorecard ministry");
    res.json(
      GetScorecardsResponse.parse(await readScorecards(res.locals.principal, path.data.ministry)),
    );
  });

  r.post(
    "/v1/scorecard-responses",
    requirePermission("attendance:write", provider),
    requireCsrf,
    async (req, res) => {
      const body = CreateScorecardResponseBody.strict().safeParse(req.body);
      if (!body.success) throw new AccessError(400, "Invalid scorecard response");
      res.status(201).json(
        CreateScorecardResponseResponse.parse(
          await createManualScorecardResponse(res.locals.principal, body.data),
        ),
      );
    },
  );

  const adminTemplates = "/v1/admin/scorecards";
  r.use(adminTemplates, requirePermission("system:manage", provider), requireCsrf);
  r.get(adminTemplates, async (_req, res) => {
    res.json(GetAdminScorecardsResponse.parse(await adminScorecardWorkspace(res.locals.principal)));
  });
  r.post(adminTemplates, async (req, res) => {
    const body = CreateScorecardTemplateBody.strict().safeParse(req.body);
    if (!body.success) throw new AccessError(400, "Invalid scorecard template");
    res.status(201).json(
      CreateScorecardTemplateResponse.parse(
        await createScorecardTemplate(res.locals.principal, body.data),
      ),
    );
  });
  r.post(`${adminTemplates}/:templateId/drafts`, async (req, res) => {
    const params = CreateScorecardDraftParams.safeParse(req.params);
    const body = CreateScorecardDraftBody.strict().safeParse(req.body);
    if (!params.success || !body.success) throw new AccessError(400, "Invalid scorecard draft");
    res.status(201).json(
      CreateScorecardDraftResponse.parse(
        await createScorecardDraft(res.locals.principal, params.data.templateId, body.data),
      ),
    );
  });

  const adminVersions = "/v1/admin/scorecard-versions";
  r.use(adminVersions, requirePermission("system:manage", provider), requireCsrf);
  r.patch(`${adminVersions}/:versionId`, async (req, res) => {
    const params = UpdateScorecardVersionParams.safeParse(req.params);
    const body = UpdateScorecardVersionBody.strict().safeParse(req.body);
    if (!params.success || !body.success) throw new AccessError(400, "Invalid scorecard draft");
    res.json(
      UpdateScorecardVersionResponse.parse(
        await updateScorecardVersion(res.locals.principal, params.data.versionId, body.data),
      ),
    );
  });
  r.post(`${adminVersions}/:versionId/publish`, async (req, res) => {
    const params = PublishScorecardVersionParams.safeParse(req.params);
    const body = PublishScorecardVersionBody.strict().safeParse(req.body);
    if (!params.success || !body.success) throw new AccessError(400, "Invalid publication");
    res.json(
      PublishScorecardVersionResponse.parse(
        await publishScorecardVersion(res.locals.principal, params.data.versionId, body.data),
      ),
    );
  });

  r.post(
    "/v1/admin/scorecard-imports",
    requirePermission("system:manage", provider),
    requireCsrf,
    async (req, res) => {
      const body = ImportScorecardSheetBody.strict().safeParse(req.body);
      if (!body.success) throw new AccessError(400, "Invalid scorecard sheet import");
      res.status(201).json(
        ImportScorecardSheetResponse.parse(
          await importScorecardSheet(res.locals.principal, body.data),
        ),
      );
    },
  );
  r.post(
    "/v1/admin/scorecard-history-imports",
    requirePermission("system:manage", provider),
    requireCsrf,
    async (req, res) => {
      const body = ImportScorecardHistoryBody.strict().safeParse(req.body);
      if (!body.success) throw new AccessError(400, "Invalid weekly scorecard history import");
      res.status(201).json(
        ImportScorecardHistoryResponse.parse(
          await importScorecardHistory(res.locals.principal, body.data),
        ),
      );
    },
  );
  r.get(
    "/v1/admin/scorecard-history-details/:ministry/:serviceDate",
    requirePermission("system:manage", provider),
    async (req, res) => {
      const params = GetAdminScorecardHistoryDetailsParams.safeParse(req.params);
      if (!params.success) throw new AccessError(400, "Invalid historical scorecard detail request");
      res.json(GetAdminScorecardHistoryDetailsResponse.parse(
        await readScorecardHistoryDetails(
          res.locals.principal,
          params.data.ministry,
          params.data.serviceDate,
        ),
      ));
    },
  );
  return r;
}

export default createScorecardsRouter();
