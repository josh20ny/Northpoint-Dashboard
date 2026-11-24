import { Router, type IRouter } from "express";
import {
  GetMinistryHealthParams,
  GetMinistryHealthQueryParams,
  GetMinistryHealthResponse,
  GetMetricHealthRulesResponse,
  CreateMetricHealthRuleBody,
  CreateMetricHealthRuleResponse,
  CreateMetricHealthRuleDraftParams,
  CreateMetricHealthRuleDraftResponse,
  UpdateMetricHealthRuleParams,
  UpdateMetricHealthRuleBody,
  UpdateMetricHealthRuleResponse,
  PreviewMetricHealthRuleParams,
  PreviewMetricHealthRuleBody,
  PreviewMetricHealthRuleResponse,
  PublishMetricHealthRuleParams,
  PublishMetricHealthRuleBody,
  PublishMetricHealthRuleResponse,
} from "@workspace/api-zod";
import { requirePermission, sessionAuthProvider, type AuthProvider } from "../lib/auth";
import { requireCsrf } from "../lib/security";
import {
  createMetricHealthRule,
  createMetricHealthRuleDraft,
  listMetricHealthRules,
  previewMetricHealthRule,
  publishMetricHealthRule,
  readMinistryHealth,
  updateMetricHealthRule,
} from "../lib/metric-health";

export function createMetricHealthRouter(provider: AuthProvider = sessionAuthProvider): IRouter {
  const r = Router();
  r.get(
    "/v1/ministry-health/:ministry",
    requirePermission("attendance:aggregate", provider),
    async (req, res): Promise<void> => {
      const path = GetMinistryHealthParams.safeParse(req.params);
      const query = GetMinistryHealthQueryParams.strict().safeParse(req.query);
      if (!path.success || !query.success) {
        res.status(400).json({ error: "Invalid ministry health request" });
        return;
      }
      res.json(
        GetMinistryHealthResponse.parse(
          await readMinistryHealth(
            res.locals.principal,
            path.data.ministry,
            query.data.start,
            query.data.end,
          ),
        ),
      );
    },
  );

  const admin = "/v1/admin/metric-health-rules";
  r.use(admin, requirePermission("system:manage", provider), requireCsrf);
  r.get(admin, async (_req, res): Promise<void> => {
    res.json(GetMetricHealthRulesResponse.parse(await listMetricHealthRules(res.locals.principal)));
  });
  r.post(admin, async (req, res): Promise<void> => {
    const body = CreateMetricHealthRuleBody.strict().safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: "Invalid health rule" });
      return;
    }
    res
      .status(201)
      .json(
        CreateMetricHealthRuleResponse.parse(
          await createMetricHealthRule(res.locals.principal, body.data),
        ),
      );
  });
  r.post(`${admin}/:ruleId/draft`, async (req, res): Promise<void> => {
    const params = CreateMetricHealthRuleDraftParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid health rule ID" });
      return;
    }
    res
      .status(201)
      .json(
        CreateMetricHealthRuleDraftResponse.parse(
          await createMetricHealthRuleDraft(res.locals.principal, params.data.ruleId),
        ),
      );
  });
  r.patch(`${admin}/:ruleId`, async (req, res): Promise<void> => {
    const params = UpdateMetricHealthRuleParams.safeParse(req.params);
    const body = UpdateMetricHealthRuleBody.strict().safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Invalid health rule draft" });
      return;
    }
    res.json(
      UpdateMetricHealthRuleResponse.parse(
        await updateMetricHealthRule(res.locals.principal, params.data.ruleId, body.data),
      ),
    );
  });
  r.post(`${admin}/:ruleId/preview`, async (req, res): Promise<void> => {
    const params = PreviewMetricHealthRuleParams.safeParse(req.params);
    const body = PreviewMetricHealthRuleBody.strict().safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Invalid health rule preview" });
      return;
    }
    res.json(
      PreviewMetricHealthRuleResponse.parse(
        await previewMetricHealthRule(res.locals.principal, params.data.ruleId, body.data),
      ),
    );
  });
  r.post(`${admin}/:ruleId/publish`, async (req, res): Promise<void> => {
    const params = PublishMetricHealthRuleParams.safeParse(req.params);
    const body = PublishMetricHealthRuleBody.strict().safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Invalid health rule publication" });
      return;
    }
    res.json(
      PublishMetricHealthRuleResponse.parse(
        await publishMetricHealthRule(res.locals.principal, params.data.ruleId, body.data),
      ),
    );
  });
  return r;
}

export default createMetricHealthRouter();
