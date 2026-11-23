import type { PoolClient } from "pg";
import { z } from "zod";
import {
  CreateScorecardDraftBody,
  CreateScorecardResponseBody,
  CreateScorecardResponseResponse,
  CreateScorecardTemplateBody,
  CreateScorecardTemplateResponse,
  GetAdminScorecardHistoryDetailsResponse,
  GetAdminScorecardsResponse,
  GetScorecardsResponse,
  ImportScorecardHistoryBody,
  ImportScorecardHistoryResponse,
  ImportScorecardSheetBody,
  ImportScorecardSheetResponse,
  PublishScorecardVersionBody,
  PublishScorecardVersionParams,
  PublishScorecardVersionResponse,
  UpdateScorecardVersionBody,
  UpdateScorecardVersionResponse,
} from "@workspace/api-zod";
import type { Principal } from "./auth";
import { AccessError, validCalendarDate } from "./administration";
import { recordAudit } from "./audit";
import { attendanceTransaction } from "./attendance";
import {
  questionsIn,
  summarizeScorecard,
  validateDefinition,
  validateImportedAnswers,
  validateManualAnswers,
  type ImportedAnswer,
  type ScorecardDefinition,
  type StoredSubmission,
} from "./scorecard-calculation";

const scorecardMinistries = [
  "service-programming",
  "waumba-land",
  "upstreet",
  "transit",
  "insideout",
] as const;
type ScorecardMinistry = (typeof scorecardMinistries)[number];

type TemplateInput = z.infer<typeof CreateScorecardTemplateBody>;
type ManualInput = z.infer<typeof CreateScorecardResponseBody>;
type SheetInput = z.infer<typeof ImportScorecardSheetBody>;
type HistoryInput = z.infer<typeof ImportScorecardHistoryBody>;
type HistoryResponseDetailInput = NonNullable<HistoryInput["responses"]>[number];
type VersionUpdate = z.infer<typeof UpdateScorecardVersionBody>;
type PublishInput = z.infer<typeof PublishScorecardVersionBody>;
type ApiVersion = z.infer<typeof UpdateScorecardVersionResponse>;
type ApiManualResult = z.infer<typeof CreateScorecardResponseResponse>;
type ApiSheetResult = z.infer<typeof ImportScorecardSheetResponse>;
type ApiHistoryResult = z.infer<typeof ImportScorecardHistoryResponse>;
type ApiHistoryDetails = z.infer<typeof GetAdminScorecardHistoryDetailsResponse>;

type VersionRow = {
  id: string;
  templateId: string;
  name: string;
  version: number;
  effectiveFrom: string;
  definition: unknown;
};
type ResponseRow = {
  id: string;
  templateVersionId: string;
  occurrenceId: string;
  sourceKind: "manual" | "sheet";
  responseCount: number;
  answers: unknown;
  submittedBy: string;
  createdAt: Date | string;
};
type HistoryRow = {
  id: string;
  templateVersionId: string;
  serviceDate: string;
  audienceGroup: HistoryInput["batches"][number]["audienceGroup"];
  responseCount: number;
  answers: unknown;
  sourceName: string;
  sourceHash: string;
  sourceRefs: string[];
  submittedBy: string;
  createdAt: Date | string;
};
type HistoryResponseRow = {
  id: string;
  serviceDate: string;
  templateVersionId: string;
  templateName: string;
  version: number;
  audienceGroup: HistoryInput["batches"][number]["audienceGroup"];
  sourceRef: string;
  submittedAtLocal: string;
  answers: unknown;
  comment: string | null;
};

const audienceGroupLabels: Record<HistoryRow["audienceGroup"], string> = {
  online: "Online",
  first_service: "1st Service · In Person",
  second_service: "2nd Service · In Person",
  guest_services_or_production_volunteer: "Guest Services or Production Volunteer",
};

function localTimestampIsValid(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!match || !validCalendarDate(value.slice(0, 10))) return false;
  const [, , , , hours, minutes, seconds] = match;
  return Number(hours) <= 23 && Number(minutes) <= 59 && Number(seconds) <= 59;
}

function sundayForLocalTimestamp(value: string) {
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - date.getUTCDay());
  return date.toISOString().slice(0, 10);
}

function historyAnswerSignature(answers: Array<{ questionId: string; distribution: Array<{ value: number; count: number }> }>) {
  return answers
    .map((answer) => ({
      questionId: answer.questionId,
      distribution: [...answer.distribution]
        .map(({ value, count }) => ({ value, count }))
        .sort((a, b) => a.value - b.value),
    }))
    .sort((a, b) => a.questionId.localeCompare(b.questionId));
}

function responseAnswerSignature(responses: HistoryResponseDetailInput[]) {
  const counts = new Map<string, Map<number, number>>();
  for (const response of responses) {
    for (const answer of response.answers) {
      const byValue = counts.get(answer.questionId) ?? new Map<number, number>();
      byValue.set(answer.value, (byValue.get(answer.value) ?? 0) + 1);
      counts.set(answer.questionId, byValue);
    }
  }
  return [...counts.entries()]
    .map(([questionId, byValue]) => ({
      questionId,
      distribution: [...byValue.entries()]
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => a.value - b.value),
    }))
    .sort((a, b) => a.questionId.localeCompare(b.questionId));
}

const legacyCandidates = [
  {
    source: "Northpoint legacy scorecard workbook",
    sheet: "2019 Scorecard Chart Data",
    fields: ["Engagement", "Welcome", "Music"],
    status: "needs_owner_review",
    note: "Candidate source fields only. Confirm the original rubric and formulas before mapping or publishing.",
  },
  {
    source: "Northpoint legacy scorecard workbook",
    sheet: "2020 Scorecard",
    fields: [
      "WL Score",
      "US Score",
      "Transit Engage",
      "Transit Involve",
      "Transit Challenge",
      "Transit Score",
      "InsideOut Engage",
      "InsideOut Involve",
      "InsideOut Challenge",
      "InsideOut Score",
      "Connection Overall Connection Score",
    ],
    status: "needs_owner_review",
    note: "Candidate source fields only. No historic values, weights, label mappings, or formulas are applied.",
  },
];

const versionColumns = `id,template_id AS "templateId",version,status,effective_from::text AS "effectiveFrom",
  definition,created_by AS "createdBy",created_at AS "createdAt",published_by AS "publishedBy",
  published_at AS "publishedAt",publish_note AS "publishNote"`;

function ensureDefinition(raw: unknown): ScorecardDefinition {
  const parsed = CreateScorecardTemplateBody.safeParse({
    ministry: "service-programming",
    name: "Definition validation",
    definition: raw,
  });
  if (!parsed.success) throw new AccessError(400, "Invalid scorecard template definition");
  const definition = parsed.data.definition as ScorecardDefinition;
  const issue = validateDefinition(definition);
  if (issue) throw new AccessError(400, issue);
  return definition;
}

function jsonValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isUniqueViolation(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}

function sourceName(value: string) {
  const sanitized = value
    .replace(/[\\/]/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 160);
  if (!sanitized) throw new AccessError(400, "Choose a valid source file name");
  return sanitized;
}

async function activeVersionForOccurrence(
  c: PoolClient,
  versionId: string,
  occurrenceId: string,
) {
  const result = await c.query<{
    id: string;
    templateId: string;
    version: number;
    status: string;
    effectiveFrom: string | null;
    definition: unknown;
    serviceDate: string;
    ministryId: string;
  }>(
    `SELECT v.id,v.template_id AS "templateId",v.version,v.status,v.effective_from::text AS "effectiveFrom",
      v.definition,s.service_date::text AS "serviceDate",s.ministry_id AS "ministryId"
     FROM scorecard_template_versions v
     JOIN scorecard_templates t ON t.id=v.template_id
     JOIN service_occurrences s ON s.id=$2
     WHERE v.id=$1 AND t.archived_at IS NULL`,
    [versionId, occurrenceId],
  );
  const row = result.rows[0];
  if (!row) throw new AccessError(404, "Scorecard version or service occurrence not found");
  if (row.status !== "published" || !row.effectiveFrom || row.effectiveFrom > row.serviceDate)
    throw new AccessError(409, "Use the published scorecard version effective on the service date");
  const current = await c.query<{ id: string }>(
    `SELECT id FROM scorecard_template_versions
     WHERE template_id=$1 AND status='published' AND effective_from <= $2::date
     ORDER BY effective_from DESC,version DESC LIMIT 1`,
    [row.templateId, row.serviceDate],
  );
  if (current.rows[0]?.id !== row.id)
    throw new AccessError(409, "The scorecard version changed; reload before saving");
  const occurrenceMinistry = await c.query<{ ministryId: string }>(
    "SELECT ministry_id AS \"ministryId\" FROM service_occurrences WHERE id=$1",
    [occurrenceId],
  );
  const templateMinistry = await c.query<{ ministryId: string }>(
    "SELECT ministry_id AS \"ministryId\" FROM scorecard_templates WHERE id=$1",
    [row.templateId],
  );
  if (occurrenceMinistry.rows[0]?.ministryId !== templateMinistry.rows[0]?.ministryId)
    throw new AccessError(400, "The scorecard and service occurrence must belong to the same ministry");
  row.definition = ensureDefinition(row.definition);
  return row;
}

async function validateSupersedes(
  c: PoolClient,
  supersedesId: string | null | undefined,
  actorId: string,
  versionId: string,
  occurrenceId: string,
  sourceKind: "manual" | "sheet",
  allowOtherSubmitters = false,
) {
  if (!supersedesId) return null;
  const previous = await c.query(
    `SELECT id FROM scorecard_responses r
     WHERE r.id=$1 AND ($6::boolean OR r.submitted_by=$2) AND r.template_version_id=$3
       AND r.occurrence_id=$4 AND r.source_kind=$5
       AND NOT EXISTS (SELECT 1 FROM scorecard_responses child WHERE child.supersedes_id=r.id)
     FOR UPDATE`,
    [supersedesId, actorId, versionId, occurrenceId, sourceKind, allowOtherSubmitters],
  );
  if (!previous.rowCount)
    throw new AccessError(409, "Only your current response of the same type can be replaced");
  return supersedesId;
}

export async function createScorecardTemplate(p: Principal, raw: unknown) {
  const parsed = CreateScorecardTemplateBody.strict().safeParse(raw);
  if (!parsed.success) throw new AccessError(400, "Invalid scorecard template");
  const input: TemplateInput = parsed.data;
  if (!scorecardMinistries.includes(input.ministry as ScorecardMinistry))
    throw new AccessError(400, "Choose a ministry with a defined Phase 6 scorecard");
  const definition = ensureDefinition(input.definition);

  return attendanceTransaction(p, true, true, async (c) => {
    const ministry = await c.query<{ id: string; code: string; name: string }>(
      "SELECT id,code,name FROM ministries WHERE code=$1",
      [input.ministry],
    );
    if (!ministry.rowCount) throw new AccessError(404, "Ministry not found");
    const duplicate = await c.query(
      "SELECT 1 FROM scorecard_templates WHERE ministry_id=$1 AND lower(name)=lower($2)",
      [ministry.rows[0]!.id, input.name.trim()],
    );
    if (duplicate.rowCount) throw new AccessError(409, "A scorecard with that name already exists");
    try {
      const template = await c.query<{ id: string; createdAt: Date }>(
        `INSERT INTO scorecard_templates(ministry_id,name,created_by)
         VALUES($1,$2,$3) RETURNING id,created_at AS "createdAt"`,
        [ministry.rows[0]!.id, input.name.trim(), p.userId],
      );
      const version = await c.query(
        `INSERT INTO scorecard_template_versions(template_id,version,status,definition,created_by)
         VALUES($1,1,'draft',$2::jsonb,$3) RETURNING ${versionColumns}`,
        [template.rows[0]!.id, JSON.stringify(definition), p.userId],
      );
      await recordAudit(p.userId!, "scorecard.template.created", "scorecard_template", template.rows[0]!.id, "success", c);
      return CreateScorecardTemplateResponse.parse(
        jsonValue({
          id: template.rows[0]!.id,
          ministry: ministry.rows[0]!.code,
          ministryName: ministry.rows[0]!.name,
          name: input.name.trim(),
          createdAt: template.rows[0]!.createdAt,
          archivedAt: null,
          versions: [version.rows[0]],
        }),
      );
    } catch (error) {
      if (isUniqueViolation(error))
        throw new AccessError(409, "A scorecard draft or template with that name already exists");
      throw error;
    }
  });
}

export async function createScorecardDraft(p: Principal, templateId: string, raw: unknown) {
  const parsed = CreateScorecardDraftBody.strict().safeParse(raw);
  if (!parsed.success) throw new AccessError(400, "Invalid scorecard draft");
  const definition = ensureDefinition(parsed.data.definition);
  return attendanceTransaction(p, true, true, async (c) => {
    const template = await c.query("SELECT id FROM scorecard_templates WHERE id=$1", [templateId]);
    if (!template.rowCount) throw new AccessError(404, "Scorecard template not found");
    const existingDraft = await c.query(
      "SELECT 1 FROM scorecard_template_versions WHERE template_id=$1 AND status='draft'",
      [templateId],
    );
    if (existingDraft.rowCount) throw new AccessError(409, "Finish or publish the existing draft first");
    const next = await c.query<{ version: number }>(
      "SELECT coalesce(max(version),0)::int+1 AS version FROM scorecard_template_versions WHERE template_id=$1",
      [templateId],
    );
    const result = await c.query(
      `INSERT INTO scorecard_template_versions(template_id,version,status,definition,created_by)
       VALUES($1,$2,'draft',$3::jsonb,$4) RETURNING ${versionColumns}`,
      [templateId, next.rows[0]!.version, JSON.stringify(definition), p.userId],
    );
    await recordAudit(p.userId!, "scorecard.draft.created", "scorecard_template_version", result.rows[0]!.id, "success", c);
    return jsonValue(result.rows[0]) as ApiVersion;
  });
}

export async function updateScorecardVersion(p: Principal, versionId: string, raw: unknown) {
  const parsed = UpdateScorecardVersionBody.strict().safeParse(raw);
  if (!parsed.success) throw new AccessError(400, "Invalid scorecard draft");
  const definition = ensureDefinition(parsed.data.definition);
  return attendanceTransaction(p, true, true, async (c) => {
    const current = await c.query<{ status: string }>(
      "SELECT status FROM scorecard_template_versions WHERE id=$1",
      [versionId],
    );
    if (!current.rowCount) throw new AccessError(404, "Scorecard draft not found");
    if (current.rows[0]!.status !== "draft")
      throw new AccessError(409, "Published scorecard versions are immutable");
    const updated = await c.query(
      `UPDATE scorecard_template_versions SET definition=$2::jsonb
       WHERE id=$1 AND status='draft' RETURNING ${versionColumns}`,
      [versionId, JSON.stringify(definition)],
    );
    if (!updated.rowCount) throw new AccessError(409, "The scorecard draft changed; reload before saving");
    await recordAudit(p.userId!, "scorecard.draft.updated", "scorecard_template_version", versionId, "success", c);
    return jsonValue(updated.rows[0]) as ApiVersion;
  });
}

export async function publishScorecardVersion(p: Principal, versionId: string, raw: unknown) {
  const params = PublishScorecardVersionParams.safeParse({ versionId });
  const parsed = PublishScorecardVersionBody.strict().safeParse(raw);
  if (!params.success || !parsed.success)
    throw new AccessError(400, "Choose a valid effective date and publication note");
  const input: PublishInput = parsed.data;
  const effectiveFrom = input.effectiveFrom;
  if (!validCalendarDate(effectiveFrom))
    throw new AccessError(400, "Choose a valid effective date and publication note");
  return attendanceTransaction(p, true, true, async (c) => {
    const draft = await c.query<{ templateId: string; status: string }>(
      "SELECT template_id AS \"templateId\",status FROM scorecard_template_versions WHERE id=$1",
      [versionId],
    );
    if (!draft.rowCount) throw new AccessError(404, "Scorecard draft not found");
    if (draft.rows[0]!.status !== "draft")
      throw new AccessError(409, "Published scorecard versions are immutable");
    const latest = await c.query<{ effectiveFrom: string }>(
      `SELECT effective_from::text AS "effectiveFrom" FROM scorecard_template_versions
       WHERE template_id=$1 AND status='published' ORDER BY effective_from DESC LIMIT 1`,
      [draft.rows[0]!.templateId],
    );
    if (
      latest.rows[0] &&
      effectiveFrom <= latest.rows[0].effectiveFrom
    )
      throw new AccessError(409, "A new version must begin after the latest published effective date");
    const result = await c.query(
      `UPDATE scorecard_template_versions
       SET status='published',effective_from=$2::date,published_by=$3,published_at=now(),publish_note=$4
       WHERE id=$1 AND status='draft' RETURNING ${versionColumns}`,
      [versionId, effectiveFrom, p.userId, input.publishNote.trim()],
    );
    if (!result.rowCount) throw new AccessError(409, "The scorecard draft changed; reload before publishing");
    await recordAudit(p.userId!, "scorecard.template.published", "scorecard_template_version", versionId, "success", c);
    return jsonValue(result.rows[0]) as z.infer<typeof PublishScorecardVersionResponse>;
  });
}

export async function createManualScorecardResponse(p: Principal, raw: unknown) {
  const parsed = CreateScorecardResponseBody.strict().safeParse(raw);
  if (!parsed.success) throw new AccessError(400, "Invalid scorecard response");
  const input: ManualInput = parsed.data;
  const answers = input.answers as Array<{ questionId: string; value: string | number | boolean }>;
  return attendanceTransaction(p, p.role === "admin", true, async (c) => {
    await c.query("SELECT set_config('np.role','admin',true)");
    const active = await activeVersionForOccurrence(c, input.templateVersionId, input.occurrenceId);
    const definition = active.definition as ScorecardDefinition;
    const answerError = validateManualAnswers(definition, answers);
    if (answerError) throw new AccessError(400, answerError);
    const supersedesId = await validateSupersedes(
      c,
      input.supersedesId,
      p.userId!,
      input.templateVersionId,
      input.occurrenceId,
      "manual",
    );
    await c.query("SELECT set_config('np.role',$1,true)", [p.role]);
    try {
      const result = await c.query(
        `INSERT INTO scorecard_responses
          (template_version_id,occurrence_id,source_kind,response_count,answers,submitted_by,supersedes_id)
         VALUES($1,$2,'manual',1,$3::jsonb,$4,$5)
         RETURNING id,template_version_id AS "templateVersionId",occurrence_id AS "occurrenceId",
           created_at AS "createdAt",supersedes_id AS "supersedesId"`,
        [
          input.templateVersionId,
          input.occurrenceId,
          JSON.stringify(answers),
          p.userId,
          supersedesId,
        ],
      );
      const saved = CreateScorecardResponseResponse.parse(jsonValue(result.rows[0]));
      await recordAudit(
        p.userId!,
        supersedesId ? "scorecard.response.corrected" : "scorecard.response.created",
        "scorecard_response",
        saved.id,
        "success",
        c,
      );
      return saved;
    } catch (error) {
      if (isUniqueViolation(error))
        throw new AccessError(409, "A response already exists; reload it before making a correction");
      throw error;
    }
  });
}

export async function importScorecardSheet(p: Principal, raw: unknown) {
  const parsed = ImportScorecardSheetBody.strict().safeParse(raw);
  if (!parsed.success) throw new AccessError(400, "Invalid scorecard sheet import");
  const input: SheetInput = parsed.data;
  const cleanName = sourceName(input.sourceName);
  const answers = input.answers as ImportedAnswer[];
  return attendanceTransaction(p, true, true, async (c) => {
    await c.query("SELECT set_config('np.role','admin',true)");
    const active = await activeVersionForOccurrence(c, input.templateVersionId, input.occurrenceId);
    const definition = active.definition as ScorecardDefinition;
    const answerError = validateImportedAnswers(definition, answers, input.responseCount);
    if (answerError) throw new AccessError(400, answerError);
    const supersedesId = await validateSupersedes(
      c,
      input.supersedesId,
      p.userId!,
      input.templateVersionId,
      input.occurrenceId,
      "sheet",
      true,
    );
    try {
      const result = await c.query(
        `INSERT INTO scorecard_responses
          (template_version_id,occurrence_id,source_kind,source_name,source_hash,response_count,answers,submitted_by,supersedes_id)
         VALUES($1,$2,'sheet',$3,$4,$5,$6::jsonb,$7,$8)
         RETURNING id,template_version_id AS "templateVersionId",occurrence_id AS "occurrenceId",
           created_at AS "createdAt",supersedes_id AS "supersedesId"`,
        [
          input.templateVersionId,
          input.occurrenceId,
          cleanName,
          input.sourceHash,
          input.responseCount,
          JSON.stringify(answers),
          p.userId,
          supersedesId,
        ],
      );
      const saved = ImportScorecardSheetResponse.parse(jsonValue(result.rows[0]));
      await recordAudit(
        p.userId!,
        supersedesId ? "scorecard.sheet.corrected" : "scorecard.sheet.imported",
        "scorecard_response",
        saved.id,
        "success",
        c,
      );
      return saved as ApiSheetResult;
    } catch (error) {
      if (isUniqueViolation(error))
        throw new AccessError(409, "This file was already imported; choose its current entry to replace it");
      throw error;
    }
  });
}

export async function importScorecardHistory(p: Principal, raw: unknown) {
  const parsed = ImportScorecardHistoryBody.strict().safeParse(raw);
  if (!parsed.success) throw new AccessError(400, "Invalid weekly scorecard history import");
  const input: HistoryInput = parsed.data;
  const cleanName = sourceName(input.sourceName);
  const totalResponses = input.batches.reduce((sum, batch) => sum + batch.responseCount, 0);
  const responseDetails = input.responses ?? [];
  const detailsByGroup = new Map<string, HistoryResponseDetailInput[]>();
  const groups = new Set<string>();
  for (const batch of input.batches) {
    if (!validCalendarDate(batch.serviceDate))
      throw new AccessError(400, "Historical service dates must be valid calendar dates");
    const parsedDate = new Date(`${batch.serviceDate}T00:00:00Z`);
    if (parsedDate.getUTCDay() !== 0)
      throw new AccessError(400, "Historical survey rows must be assigned to a Sunday");
    if (batch.responseCount !== batch.sourceRows.length)
      throw new AccessError(400, "Keep one source row reference for each historical response");
    if (new Set(batch.sourceRows).size !== batch.sourceRows.length)
      throw new AccessError(400, "A historical source row can only be included once per group");
    const key = `${batch.serviceDate}:${batch.audienceGroup}`;
    if (groups.has(key)) throw new AccessError(400, "A Sunday audience group can only appear once per import");
    groups.add(key);
    for (const answer of batch.answers) {
      const values = answer.distribution.map((item) => item.value);
      if (new Set(values).size !== values.length)
        throw new AccessError(400, "Combine repeated ratings into one value count");
      if (answer.distribution.reduce((sum, item) => sum + item.count, 0) > batch.responseCount)
        throw new AccessError(400, "A rating count cannot exceed its audience response count");
    }
  }
  if (input.responses !== undefined && responseDetails.length !== totalResponses)
    throw new AccessError(400, "Provide one individual detail row for every imported response");
  const batchByGroup = new Map(
    input.batches.map((batch) => [`${batch.serviceDate}:${batch.audienceGroup}`, batch]),
  );
  const seenSourceRows = new Set<string>();
  for (const detail of responseDetails) {
    if (!validCalendarDate(detail.serviceDate) || new Date(`${detail.serviceDate}T00:00:00Z`).getUTCDay() !== 0)
      throw new AccessError(400, "Individual historical responses must reference a Sunday");
    if (!localTimestampIsValid(detail.submittedAtLocal) ||
      sundayForLocalTimestamp(detail.submittedAtLocal) !== detail.serviceDate)
      throw new AccessError(400, "Each response timestamp must map to its assigned Sunday");
    const key = `${detail.serviceDate}:${detail.audienceGroup}`;
    const batch = batchByGroup.get(key);
    if (!batch || !batch.sourceRows.includes(detail.sourceRef))
      throw new AccessError(400, "Each individual response must match a source row in its Sunday group");
    if (seenSourceRows.has(detail.sourceRef))
      throw new AccessError(400, "A source row can only be included once in the individual response details");
    seenSourceRows.add(detail.sourceRef);
    const groupDetails = detailsByGroup.get(key) ?? [];
    groupDetails.push(detail);
    detailsByGroup.set(key, groupDetails);
    const answerIds = detail.answers.map((answer) => answer.questionId);
    if (new Set(answerIds).size !== answerIds.length)
      throw new AccessError(400, "A response can only contain one rating per question");
  }
  if (input.responses !== undefined) {
    for (const batch of input.batches) {
      const key = `${batch.serviceDate}:${batch.audienceGroup}`;
      const details = detailsByGroup.get(key) ?? [];
      if (details.length !== batch.responseCount ||
        JSON.stringify([...batch.sourceRows].sort()) !==
          JSON.stringify(details.map((detail) => detail.sourceRef).sort()))
        throw new AccessError(400, "Individual response rows must match the Sunday group source references");
    }
  }

  return attendanceTransaction(p, true, true, async (c) => {
    await c.query("SELECT set_config('np.role','admin',true)");
    const versionResult = await c.query<{
      id: string;
      effectiveFrom: string | null;
      status: string;
      definition: unknown;
      ministry: string;
    }>(
      `SELECT v.id,v.effective_from::text AS "effectiveFrom",v.status,v.definition,m.code AS ministry
       FROM scorecard_template_versions v
       JOIN scorecard_templates t ON t.id=v.template_id
       JOIN ministries m ON m.id=t.ministry_id
       WHERE v.id=$1 AND t.archived_at IS NULL`,
      [input.templateVersionId],
    );
    const version = versionResult.rows[0];
    if (!version) throw new AccessError(404, "Scorecard history version not found");
    if (
      version.ministry !== "service-programming" ||
      version.status !== "published" ||
      !version.effectiveFrom
    )
      throw new AccessError(409, "Choose a published SPD aggregate-history version");
    const definition = ensureDefinition(version.definition);
    if (definition.evidenceMode !== "sheet")
      throw new AccessError(409, "The selected version does not accept aggregate history");

    const questionMap = new Map(questionsIn(definition).map((question) => [question.id, question]));
    for (const batch of input.batches) {
      if (batch.serviceDate < version.effectiveFrom)
        throw new AccessError(409, "A historical response predates its published scorecard version");
      const normalizedAnswers: ImportedAnswer[] = batch.answers.map((answer) => {
        const question = questionMap.get(answer.questionId);
        if (!question || question.responseType === "text")
          throw new AccessError(400, `Question “${answer.questionId}” is not an aggregate scorecard field`);
        return {
          questionId: answer.questionId,
          distribution: answer.distribution.map((item) => ({
            ...item,
            sourceRef: batch.sourceRows[0]!,
          })),
        };
      });
      const answerError = validateImportedAnswers(definition, normalizedAnswers, batch.responseCount);
      if (answerError) throw new AccessError(400, answerError);
      if (input.responses !== undefined) {
        const detailAnswers = (detailsByGroup.get(`${batch.serviceDate}:${batch.audienceGroup}`) ?? [])
          .flatMap((detail) => detail.answers);
        for (const answer of detailAnswers) {
          const question = questionMap.get(answer.questionId);
          if (!question || question.responseType === "text")
            throw new AccessError(400, `Question “${answer.questionId}” is not a numeric scorecard field`);
        }
        if (JSON.stringify(responseAnswerSignature(detailsByGroup.get(`${batch.serviceDate}:${batch.audienceGroup}`) ?? [])) !==
          JSON.stringify(historyAnswerSignature(batch.answers)))
          throw new AccessError(400, "Individual response ratings must match the aggregate rating distributions");
      }
    }

    const existingHistory = await c.query<{
      id: string;
      serviceDate: string;
      audienceGroup: HistoryInput["batches"][number]["audienceGroup"];
      responseCount: number;
      answers: Array<{ questionId: string; distribution: Array<{ value: number; count: number }> }>;
      sourceRefs: string[];
    }>(
      `SELECT id,service_date::text AS "serviceDate",audience_group AS "audienceGroup",
        response_count AS "responseCount",answers,source_refs AS "sourceRefs"
       FROM scorecard_history WHERE template_version_id=$1 AND source_hash=$2`,
      [input.templateVersionId, input.sourceHash],
    );

    const historyByGroup = new Map<string, string>();
    let importedGroups = 0;
    if (existingHistory.rowCount) {
      if (input.responses === undefined || !input.responses.length)
        throw new AccessError(409, "This workbook was already imported for this scorecard version");
      if (existingHistory.rows.length !== input.batches.length)
        throw new AccessError(409, "The existing workbook groups do not match the response details");
      for (const batch of input.batches) {
        const existing = existingHistory.rows.find(
          (row) => row.serviceDate === batch.serviceDate && row.audienceGroup === batch.audienceGroup,
        );
        if (!existing ||
          existing.responseCount !== batch.responseCount ||
          JSON.stringify([...existing.sourceRefs].sort()) !== JSON.stringify([...batch.sourceRows].sort()) ||
          JSON.stringify(historyAnswerSignature(existing.answers)) !== JSON.stringify(historyAnswerSignature(batch.answers)))
          throw new AccessError(409, "The existing aggregate history does not match these response details");
        historyByGroup.set(`${batch.serviceDate}:${batch.audienceGroup}`, existing.id);
      }
    } else {
      try {
        for (const batch of input.batches) {
          const normalizedAnswers: ImportedAnswer[] = batch.answers.map((answer) => ({
            questionId: answer.questionId,
            distribution: answer.distribution.map((item) => ({
              ...item,
              sourceRef: batch.sourceRows[0]!,
            })),
          }));
          const result = await c.query<{ id: string }>(
            `INSERT INTO scorecard_history
              (template_version_id,service_date,audience_group,response_count,answers,
               source_name,source_hash,source_refs,submitted_by)
             VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9)
             RETURNING id`,
            [
              input.templateVersionId,
              batch.serviceDate,
              batch.audienceGroup,
              batch.responseCount,
              JSON.stringify(normalizedAnswers),
              cleanName,
              input.sourceHash,
              batch.sourceRows,
              p.userId,
            ],
          );
          historyByGroup.set(`${batch.serviceDate}:${batch.audienceGroup}`, result.rows[0]!.id);
          importedGroups += 1;
        }
      } catch (error) {
        if (isUniqueViolation(error))
          throw new AccessError(409, "This Sunday audience group already has history in this version");
        throw error;
      }
    }

    let importedResponseDetails = 0;
    if (responseDetails.length) {
      const parentIds = [...historyByGroup.values()];
      const existingDetails = await c.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM scorecard_history_responses WHERE history_id=ANY($1::uuid[])",
        [parentIds],
      );
      if (Number(existingDetails.rows[0]?.count ?? 0) > 0)
        throw new AccessError(409, "Individual responses were already imported for this workbook");
      try {
        for (const detail of responseDetails) {
          const historyId = historyByGroup.get(`${detail.serviceDate}:${detail.audienceGroup}`);
          if (!historyId) throw new AccessError(409, "A response detail has no matching Sunday history group");
          await c.query(
            `INSERT INTO scorecard_history_responses
              (history_id,source_ref,submitted_at_local,answers,comment)
             VALUES($1,$2,$3,$4::jsonb,$5)`,
            [
              historyId,
              detail.sourceRef,
              detail.submittedAtLocal,
              JSON.stringify(detail.answers),
              detail.comment,
            ],
          );
          importedResponseDetails += 1;
        }
      } catch (error) {
        if (isUniqueViolation(error))
          throw new AccessError(409, "A source row already exists in the individual response history");
        throw error;
      }
    }

    if (importedGroups)
      await recordAudit(
        p.userId!,
        "scorecard.history.imported",
        "scorecard_history",
        historyByGroup.values().next().value ?? null,
        "success",
        c,
      );
    if (importedResponseDetails)
      await recordAudit(
        p.userId!,
        "scorecard.history.response_details_imported",
        "scorecard_history",
        historyByGroup.values().next().value ?? null,
        "success",
        c,
      );
    return ImportScorecardHistoryResponse.parse({
      templateVersionId: input.templateVersionId,
      sourceHash: input.sourceHash,
      importedGroups,
      totalResponses,
      importedResponseDetails,
    });
  });
}

export async function adminScorecardWorkspace(p: Principal) {
  return attendanceTransaction(p, true, false, async (c) => {
    const templates = await c.query<{
      id: string;
      ministry: string;
      ministryName: string;
      name: string;
      createdAt: Date | string;
      archivedAt: Date | string | null;
    }>(
      `SELECT t.id,m.code AS ministry,m.name AS "ministryName",t.name,t.created_at AS "createdAt",
        t.archived_at AS "archivedAt"
       FROM scorecard_templates t JOIN ministries m ON m.id=t.ministry_id
       WHERE t.archived_at IS NULL
       ORDER BY m.code,t.name,t.id`,
    );
    const versions = await c.query(
      `SELECT v.id,v.template_id AS "templateId",v.version,v.status,
         v.effective_from::text AS "effectiveFrom",v.definition,v.created_by AS "createdBy",
         v.created_at AS "createdAt",v.published_by AS "publishedBy",
         v.published_at AS "publishedAt",v.publish_note AS "publishNote"
       FROM scorecard_template_versions v
       JOIN scorecard_templates t ON t.id=v.template_id
       WHERE t.archived_at IS NULL
       ORDER BY v.template_id,v.version DESC`,
    );
    const versionsByTemplate = new Map<string, unknown[]>();
    for (const row of versions.rows) {
      const list = versionsByTemplate.get(row.templateId) ?? [];
      const definition = ensureDefinition(row.definition);
      list.push({ ...row, definition });
      versionsByTemplate.set(row.templateId, list);
    }
    const audit = await c.query(
      `SELECT e.id,coalesce(u.email,e.actor_user_id::text,'System') AS actor,e.action,
        e.target_id AS "targetId",e.outcome,e.timestamp AS "createdAt"
       FROM audit_events e LEFT JOIN users u ON u.id=e.actor_user_id
       WHERE e.target_type IN ('scorecard_template','scorecard_template_version','scorecard_response')
          OR e.action LIKE 'scorecard.%'
       ORDER BY e.timestamp DESC,e.id DESC LIMIT 100`,
    );
    const sources = await c.query(
      `WITH sources AS (
         SELECT r.id,r.template_version_id AS "templateVersionId",r.occurrence_id AS "occurrenceId",
           NULL::text AS "serviceDate",NULL::text AS "audienceGroup",
           r.source_kind AS "sourceKind",r.source_name AS "sourceName",r.source_hash AS "sourceHash",
           r.response_count AS "responseCount",coalesce(u.email,r.submitted_by::text) AS "submittedBy",
           r.created_at AS "createdAt",
           coalesce((
             SELECT jsonb_agg(DISTINCT item->>'sourceRef')
             FROM jsonb_array_elements(r.answers) AS answer
             CROSS JOIN LATERAL jsonb_array_elements(coalesce(answer->'distribution','[]'::jsonb)) AS item
             WHERE item ? 'sourceRef'
           ),'[]'::jsonb) AS "sourceRefs"
         FROM scorecard_responses r JOIN users u ON u.id=r.submitted_by
         WHERE NOT EXISTS(SELECT 1 FROM scorecard_responses child WHERE child.supersedes_id=r.id)
         UNION ALL
         SELECT h.id,h.template_version_id AS "templateVersionId",NULL::uuid AS "occurrenceId",
           h.service_date::text AS "serviceDate",h.audience_group AS "audienceGroup",
           'weekly_history'::text AS "sourceKind",h.source_name AS "sourceName",h.source_hash AS "sourceHash",
           h.response_count AS "responseCount",coalesce(u.email,h.submitted_by::text) AS "submittedBy",
           h.created_at AS "createdAt",to_jsonb(h.source_refs) AS "sourceRefs"
         FROM scorecard_history h JOIN users u ON u.id=h.submitted_by
          JOIN scorecard_template_versions v ON v.id=h.template_version_id
          JOIN scorecard_templates t ON t.id=v.template_id AND t.archived_at IS NULL
       )
       SELECT * FROM sources ORDER BY "createdAt" DESC,id DESC LIMIT 100`,
    );
    const result = {
      templates: templates.rows.map((row) => ({
        ...row,
        versions: versionsByTemplate.get(row.id) ?? [],
      })),
      legacyCandidates,
      auditEvents: audit.rows,
      recentSources: sources.rows,
      asOf: new Date().toISOString(),
    };
    return GetAdminScorecardsResponse.parse(jsonValue(result));
  });
}

export async function readScorecardHistoryDetails(
  p: Principal,
  ministry: string,
  serviceDate: string,
): Promise<ApiHistoryDetails> {
  if (ministry !== "service-programming")
    throw new AccessError(404, "Historical scorecard details not found");
  if (!validCalendarDate(serviceDate) || new Date(`${serviceDate}T00:00:00Z`).getUTCDay() !== 0)
    throw new AccessError(400, "Choose a valid Sunday service date");
  return attendanceTransaction(p, true, false, async (c) => {
    await c.query("SELECT set_config('np.role','admin',true)");
    const result = await c.query<HistoryResponseRow>(
      `SELECT r.id,h.service_date::text AS "serviceDate",h.template_version_id AS "templateVersionId",
        t.name AS "templateName",v.version,h.audience_group AS "audienceGroup",
        r.source_ref AS "sourceRef",r.submitted_at_local AS "submittedAtLocal",
        r.answers,r.comment
       FROM scorecard_history_responses r
       JOIN scorecard_history h ON h.id=r.history_id
       JOIN scorecard_template_versions v ON v.id=h.template_version_id
       JOIN scorecard_templates t ON t.id=v.template_id
       JOIN ministries m ON m.id=t.ministry_id
       WHERE m.code=$1 AND h.service_date=$2
         AND t.archived_at IS NULL AND v.status='published'
         AND v.effective_from <= h.service_date
       ORDER BY h.template_version_id,h.audience_group,r.submitted_at_local,r.source_ref
       LIMIT 20001`,
      [ministry, serviceDate],
    );
    if (result.rows.length > 20000)
      throw new AccessError(409, "Narrow the date range before viewing individual survey responses");
    return GetAdminScorecardHistoryDetailsResponse.parse(jsonValue({
      serviceDate,
      responses: result.rows.map((row) => ({
        ...row,
        audienceLabel: audienceGroupLabels[row.audienceGroup],
      })),
    }));
  });
}

export async function readScorecards(p: Principal, ministry: string) {
  if (!scorecardMinistries.includes(ministry as ScorecardMinistry))
    throw new AccessError(404, "Scorecard ministry not found");
  return attendanceTransaction(p, false, false, async (c) => {
    const ministryResult = await c.query<{ id: string; code: string; name: string }>(
      "SELECT id,code,name FROM ministries WHERE code=$1",
      [ministry],
    );
    const ministryRow = ministryResult.rows[0];
    if (!ministryRow) throw new AccessError(404, "Scorecard ministry not found");

    await c.query("SELECT set_config('np.role','admin',true)");
    const connection = await c.query<{ accountRef: string }>(
      "SELECT account_ref AS \"accountRef\" FROM pco_connections WHERE id='planning_center' AND state='connected'",
    );
    const accountRef = connection.rows[0]?.accountRef ?? null;
    const occurrenceResult = await c.query(
      `SELECT s.id,s.service_date::text AS "serviceDate",s.start_at AS "startAt",s.timezone,
        s.plan_external_id AS "planExternalId",
        coalesce(plan.normalized->'attributes'->>'title',plan.normalized->'attributes'->>'name') AS "planTitle"
       FROM service_occurrences s
       LEFT JOIN pco_source_entities plan ON $2::text IS NOT NULL
        AND plan.account_ref=$2 AND plan.product='services' AND plan.object_type='Plan'
        AND plan.external_id=s.plan_external_id
        AND plan.observed_run_id IS NOT NULL AND plan.missing_run_id IS NULL
       WHERE s.ministry_id=$1
         AND s.service_date BETWEEN (current_date - interval '18 months')::date
           AND (current_date + interval '90 days')::date
       ORDER BY s.service_date DESC,s.start_at DESC,s.id LIMIT 500`,
      [ministryRow.id, accountRef],
    );
    const occurrenceRows = occurrenceResult.rows as Array<{
      id: string;
      serviceDate: string;
      startAt: Date | string;
      timezone: string;
      planExternalId: string | null;
      planTitle: string | null;
    }>;
    const versionResult = await c.query<VersionRow>(
      `SELECT t.id AS "templateId",t.name,v.id,v.version,v.effective_from::text AS "effectiveFrom",v.definition
       FROM scorecard_templates t JOIN scorecard_template_versions v ON v.template_id=t.id
       WHERE t.ministry_id=$1 AND t.archived_at IS NULL AND v.status='published'
         AND v.effective_from <= (current_date + interval '90 days')::date
       ORDER BY t.id,v.effective_from DESC,v.version DESC`,
      [ministryRow.id],
    );
    const versions = versionResult.rows.map((row) => ({
      ...row,
      definition: ensureDefinition(row.definition),
    }));
    const occurrenceIds = occurrenceRows.map((row) => row.id);
    const versionIds = [...new Set(versions.map((row) => row.id))];
    const responseResult =
      occurrenceIds.length && versionIds.length
        ? await c.query<ResponseRow>(
            `SELECT r.id,r.template_version_id AS "templateVersionId",r.occurrence_id AS "occurrenceId",
              r.source_kind AS "sourceKind",r.response_count AS "responseCount",r.answers,
              r.submitted_by AS "submittedBy",r.created_at AS "createdAt"
             FROM scorecard_responses r
             WHERE r.occurrence_id=ANY($1::uuid[]) AND r.template_version_id=ANY($2::uuid[])
               AND NOT EXISTS(SELECT 1 FROM scorecard_responses child WHERE child.supersedes_id=r.id)
             ORDER BY r.created_at DESC,r.id DESC LIMIT 20001`,
            [occurrenceIds, versionIds],
          )
        : { rows: [] as ResponseRow[], rowCount: 0 };
    if (responseResult.rows.length > 20000)
      throw new AccessError(409, "Narrow the service history before viewing scorecard results");
    const historyResult =
      versionIds.length
        ? await c.query<HistoryRow>(
            `SELECT h.id,h.template_version_id AS "templateVersionId",
              h.service_date::text AS "serviceDate",h.audience_group AS "audienceGroup",
              h.response_count AS "responseCount",h.answers,h.source_name AS "sourceName",
              h.source_hash AS "sourceHash",h.source_refs AS "sourceRefs",
              h.submitted_by AS "submittedBy",h.created_at AS "createdAt"
             FROM scorecard_history h
             JOIN scorecard_template_versions v ON v.id=h.template_version_id
             JOIN scorecard_templates t ON t.id=v.template_id
             WHERE t.ministry_id=$1 AND t.archived_at IS NULL
               AND v.effective_from <= h.service_date
               AND h.template_version_id=ANY($2::uuid[])
               AND h.service_date BETWEEN (current_date - interval '18 months')::date
                 AND (current_date + interval '90 days')::date
             ORDER BY h.service_date DESC,h.audience_group,h.id LIMIT 20001`,
            [ministryRow.id, versionIds],
          )
        : { rows: [] as HistoryRow[], rowCount: 0 };
    if (historyResult.rows.length > 20000)
      throw new AccessError(409, "Narrow the weekly scorecard history before viewing results");
    const versionById = new Map(versions.map((version) => [version.id, version]));
    const historical = historyResult.rows.map((row) => {
      const version = versionById.get(row.templateVersionId);
      if (!version)
        throw new AccessError(409, "A historical response references an unavailable scorecard version");
      const summary = summarizeScorecard(version.definition as ScorecardDefinition, [
        {
          sourceKind: "sheet",
          responseCount: row.responseCount,
          answers: row.answers,
        },
      ]);
      return {
        id: row.id,
        templateId: version.templateId,
        templateName: version.name,
        versionId: row.templateVersionId,
        version: version.version,
        effectiveFrom: version.effectiveFrom,
        serviceDate: row.serviceDate,
        audienceGroup: row.audienceGroup,
        audienceLabel: audienceGroupLabels[row.audienceGroup],
        responseCount: row.responseCount,
        questions: summary.questions,
      };
    });

    const trendRows = new Map<
      string,
      {
        templateId: string;
        templateName: string;
        versionId: string;
        version: number;
        questionId: string;
        prompt: string;
        points: Array<{
          occurrenceId: string;
          serviceDate: string;
            responseCount: number;
          average: number | null;
          quality: "complete" | "partial" | "insufficient" | "missing";
        }>;
      }
    >();
    const occurrences = occurrenceRows.map((occurrence) => {
      const chosen = new Map<string, VersionRow>();
      for (const version of versions) {
        if (version.effectiveFrom <= occurrence.serviceDate) {
          const prior = chosen.get(version.templateId);
          if (
            !prior ||
            version.effectiveFrom > prior.effectiveFrom ||
            (version.effectiveFrom === prior.effectiveFrom && version.version > prior.version)
          )
            chosen.set(version.templateId, version);
        }
      }
      const templates = [...chosen.values()].map((version) => {
        const submissions = responseResult.rows.filter(
          (row) => row.occurrenceId === occurrence.id && row.templateVersionId === version.id,
        );
        const summary = summarizeScorecard(
          version.definition as ScorecardDefinition,
          submissions as StoredSubmission[],
        );
        const mine = submissions
          .filter((row) => row.submittedBy === p.userId && row.sourceKind === "manual")
          .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
        const myResponse = mine
          ? {
              id: mine.id,
              createdAt: mine.createdAt,
              answers: Array.isArray(mine.answers) ? mine.answers : [],
            }
          : null;
        for (const question of questionsIn(version.definition as ScorecardDefinition)) {
          const questionResult = summary.questions.find((item) => item.questionId === question.id)!;
          const key = `${version.id}:${question.id}`;
          const entry = trendRows.get(key) ?? {
            templateId: version.templateId,
            templateName: version.name,
            versionId: version.id,
            version: version.version,
            questionId: question.id,
            prompt: question.prompt,
            points: [],
          };
          let quality: "complete" | "partial" | "insufficient" | "missing";
          if (!questionResult.responses) quality = "missing";
          else if (questionResult.average === null) quality = "insufficient";
          else if (questionResult.responses < summary.responseCount)
            quality = question.missingPolicy === "require_complete" ? "insufficient" : "partial";
          else quality = "complete";
          entry.points.push({
            occurrenceId: occurrence.id,
            serviceDate: occurrence.serviceDate,
            responseCount: questionResult.responses,
            average: questionResult.average,
            quality,
          });
          trendRows.set(key, entry);
        }
        return {
          templateId: version.templateId,
          name: version.name,
          versionId: version.id,
          version: version.version,
          effectiveFrom: version.effectiveFrom,
          definition: version.definition,
          responseCount: summary.responseCount,
          score: summary.score,
          quality: summary.quality,
          questions: summary.questions,
          myResponse,
        };
      });
      return { ...occurrence, templates };
    });
    const trends = [...trendRows.values()].map((trend) => ({
      ...trend,
      points: trend.points.sort(
        (a, b) => a.serviceDate.localeCompare(b.serviceDate) || a.occurrenceId.localeCompare(b.occurrenceId),
      ),
    }));
    return GetScorecardsResponse.parse(
      jsonValue({
        ministry: ministryRow.code,
        ministryName: ministryRow.name,
        occurrences,
        trends,
        historical,
        asOf: new Date().toISOString(),
      }),
    );
  });
}
