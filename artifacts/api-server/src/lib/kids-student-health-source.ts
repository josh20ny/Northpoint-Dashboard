import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import type { KidsStudentHealth } from "@workspace/api-zod";
import type { Principal } from "./auth";
import { attendanceTransaction } from "./attendance";
import { completedSunday } from "./attendance-calculation";
import { compileMinistryFacts, type SourceFact, type SourceMapping } from "./ministry-calculation";
import {
  createCheckInSourceDetailsResolver,
  findCheckInReviewCandidates,
  type CheckInResolutionAction,
} from "./ministry-checkin-review";
import { readCheckInResolutions } from "./ministry-checkin-review-store";
import {
  checkInTemplateIds,
  loadCheckInFactsForWindow,
  loadCheckInGradeFacts,
} from "./ministry-checkin-source";
import {
  evaluateKidsStudentHealth,
  type KidsStudentAnyCheckIn,
  type KidsStudentAttendanceWeek,
  type KidsStudentFirstVisit,
  type KidsStudentHealthEvidence,
} from "./kids-student-health";

type AttendanceMetric = {
  ministry: string;
  measure: string;
  scope: string;
  week: string;
  value: number | null;
  quality: string;
  period?: "week" | "month";
};

type SourceRun = {
  id: string;
  status: string;
  error: string | null;
  coverageStart: string | null;
  finishedAt: string | null;
};

type Publication = {
  id: string;
  valid: boolean;
  coverageStart: string | null;
  coverageEnd: string | null;
};

type NormalizedRow = {
  normalized: {
    sourceType: string;
    sourceId: string;
    attributes: SourceFact["attributes"];
    sourceRelationships: SourceFact["relationships"];
    sourceCollection: string | null;
  };
};

const KIDS_STUDENT_MINISTRIES = new Set(["waumba-land", "upstreet", "transit", "insideout"]);
const KIDS_HEALTH_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const KIDS_HEALTH_CACHE_MAX_ENTRIES = 32;

type KidsHealthCacheEntry = {
  expiresAt: number;
  result: Promise<KidsStudentHealth>;
};

const kidsHealthCache = new Map<string, KidsHealthCacheEntry>();

type KidsHealthCacheSignatureInput = {
  account: string;
  role: Principal["role"];
  ministry: string;
  anchor: string;
  metrics: AttendanceMetric[];
  run: SourceRun | null;
  publication: Pick<Publication, "id" | "coverageStart" | "coverageEnd"> | null;
  backfill: { available: boolean; coverageStart: string | null };
  checkInMappings: SourceMapping[];
  groupMappings: SourceMapping[];
  groupsRun: { id: string; finishedAt: string } | null;
  resolutions: ReadonlyMap<string, CheckInResolutionAction>;
};

export function fingerprintKidsStudentHealthCache(input: KidsHealthCacheSignatureInput): string {
  // Version every input that can change the aggregate result; never cache by ministry and week alone.
  const resolutionVersion = [...input.resolutions.entries()].sort(([a], [b]) => a.localeCompare(b));
  const run = input.run
    ? {
        id: input.run.id,
        status: input.run.status,
        hasError: Boolean(input.run.error),
        coverageStart: input.run.coverageStart,
        finishedAt: input.run.finishedAt,
      }
    : null;
  const fingerprint = JSON.stringify({
    account: input.account,
    role: input.role,
    ministry: input.ministry,
    anchor: input.anchor,
    metrics: input.metrics,
    run,
    publication: input.publication,
    backfill: input.backfill,
    checkInMappings: input.checkInMappings,
    groupMappings: input.groupMappings,
    groupsRun: input.groupsRun,
    resolutionVersion,
  });
  return createHash("sha256").update(fingerprint).digest("hex");
}

function laterDate(first: string | null, second: string | null) {
  if (!first) return second;
  if (!second) return first;
  return first > second ? first : second;
}

function relationId(fact: SourceFact | undefined, key: string): string | null {
  const data = fact?.relationships[key]?.data;
  if (!data) return null;
  return (Array.isArray(data) ? data : [data])[0]?.id ?? null;
}

function relationIds(fact: SourceFact | undefined, key: string): string[] {
  const data = fact?.relationships[key]?.data;
  if (!data) return [];
  return (Array.isArray(data) ? data : [data]).map((item) => item.id);
}

export function reviewCouldAffectKidsStudentHealth(
  candidate: ReturnType<typeof findCheckInReviewCandidates>[number],
  factsById: Map<string, SourceFact>,
  mappings: SourceMapping[],
  coverageStart: string,
  anchor: string,
): boolean {
  if (candidate.issueReasons.every((reason) => reason === "possible_duplicate_checkin")) {
    return false;
  }
  if (candidate.assumedMinistry && KIDS_STUDENT_MINISTRIES.has(candidate.assumedMinistry))
    return true;
  const fact = factsById.get(candidate.checkInId);
  const eventTimes = new Set(relationIds(fact, "event_times"));
  const locations = new Set(candidate.locationIds);
  return mappings.some((mapping) => {
    if (!KIDS_STUDENT_MINISTRIES.has(mapping.ministry)) return false;
    if (!["attendance", "service_session"].includes(mapping.measure)) return false;
    if (mapping.effectiveFrom > anchor) return false;
    if (mapping.effectiveTo && mapping.effectiveTo < coverageStart) return false;
    if (
      candidate.serviceDate &&
      (candidate.serviceDate < mapping.effectiveFrom ||
        (mapping.effectiveTo && candidate.serviceDate > mapping.effectiveTo))
    ) {
      return false;
    }
    return (
      (mapping.objectType === "Event" && mapping.externalId === candidate.eventId) ||
      (mapping.objectType === "Location" && locations.has(mapping.externalId)) ||
      (mapping.objectType === "EventTime" && eventTimes.has(mapping.externalId))
    );
  });
}

export function collectKidsStudentAnyCheckIns(
  facts: SourceFact[],
  resolutions: ReadonlyMap<string, CheckInResolutionAction>,
  pendingReviewIds: ReadonlySet<string>,
  anchor: string,
): KidsStudentAnyCheckIn[] {
  const visits: KidsStudentAnyCheckIn[] = [];
  const sourceDetails = createCheckInSourceDetailsResolver(facts);
  for (const fact of facts) {
    if (
      fact.type !== "CheckIn" ||
      resolutions.get(fact.id) === "exclude" ||
      pendingReviewIds.has(fact.id)
    ) {
      continue;
    }
    const personId = relationId(fact, "person");
    if (!personId) continue;
    const serviceDate = sourceDetails(fact).serviceDate;
    if (!serviceDate || serviceDate > anchor) continue;
    visits.push({ personId, serviceDate });
  }
  return visits;
}

function factFromRow(row: NormalizedRow): SourceFact {
  return {
    type: row.normalized.sourceType,
    id: row.normalized.sourceId,
    attributes: row.normalized.attributes ?? {},
    relationships: row.normalized.sourceRelationships ?? {},
    sourceCollection: row.normalized.sourceCollection ?? null,
  };
}

async function latestCheckInRun(c: PoolClient, account: string) {
  const result = await c.query<SourceRun>(
    `SELECT id,status,error,coverage_start::text AS "coverageStart",
            finished_at::text AS "finishedAt"
     FROM pco_sync_runs
     WHERE account_ref=$1 AND product='check_ins'
     ORDER BY started_at DESC,id DESC LIMIT 1`,
    [account],
  );
  return result.rows[0] ?? null;
}

async function latestCheckInPublication(
  c: PoolClient,
  account: string,
  callerRole: Principal["role"],
) {
  const result = await c.query<Omit<Publication, "valid">>(
    `SELECT id,coverage_start::text AS "coverageStart",
            coverage_end::text AS "coverageEnd"
     FROM ministry_publications
     WHERE product='check_ins' AND account_ref=$1 AND source_kind='pco'
     ORDER BY created_at DESC,id DESC LIMIT 1`,
    [account],
  );
  const publication = result.rows[0];
  if (!publication) return null;
  await c.query("SELECT set_config('np.role',$1,true)", [callerRole]);
  try {
    const validation = await c.query<{ valid: boolean }>(
      "SELECT np_ministry_publication_valid($1) AS valid",
      [publication.id],
    );
    return { ...publication, valid: validation.rows[0]?.valid === true };
  } finally {
    await c.query("SELECT set_config('np.role','admin',true)");
  }
}

async function latestCheckInPublicationVersion(
  c: PoolClient,
  account: string,
): Promise<Pick<Publication, "id" | "coverageStart" | "coverageEnd"> | null> {
  const result = await c.query<Pick<Publication, "id" | "coverageStart" | "coverageEnd">>(
    `SELECT id,coverage_start::text AS "coverageStart",
            coverage_end::text AS "coverageEnd"
     FROM ministry_publications
     WHERE product='check_ins' AND account_ref=$1 AND source_kind='pco'
     ORDER BY created_at DESC,id DESC LIMIT 1`,
    [account],
  );
  return result.rows[0] ?? null;
}

async function checkInBackfillCoverage(c: PoolClient, account: string) {
  const result = await c.query<{ available: boolean; coverageStart: string | null }>(
    `SELECT EXISTS(
       SELECT 1 FROM pco_sync_runs
       WHERE account_ref=$1 AND product='check_ins' AND mode='backfill'
         AND status='complete' AND error IS NULL
     ) AS available,
     MIN(coverage_start)::text AS "coverageStart"
     FROM pco_sync_runs
     WHERE account_ref=$1 AND product='check_ins' AND mode='backfill'
       AND status='complete' AND error IS NULL`,
    [account],
  );
  return {
    available: result.rows[0]?.available ?? false,
    coverageStart: result.rows[0]?.coverageStart ?? null,
  };
}

async function latestCompleteGroupsRun(c: PoolClient, account: string) {
  const result = await c.query<{ id: string; finishedAt: string }>(
    `SELECT id,finished_at::text AS "finishedAt"
     FROM pco_sync_runs
     WHERE account_ref=$1 AND product='groups' AND status='complete' AND error IS NULL
     ORDER BY started_at DESC,id DESC LIMIT 1`,
    [account],
  );
  return result.rows[0] ?? null;
}

async function sourceMappings(c: PoolClient, account: string, product: string) {
  const result = await c.query<SourceMapping>(
    `SELECT id,product,object_type AS "objectType",external_id AS "externalId",
            ministry,measure,scope,effective_from::text AS "effectiveFrom",
            effective_to::text AS "effectiveTo"
     FROM ministry_source_mappings
     WHERE account_ref=$1 AND product=$2 AND enabled
       AND id NOT IN (
         SELECT supersedes_id FROM ministry_source_mappings WHERE supersedes_id IS NOT NULL
       )
     ORDER BY id`,
    [account, product],
  );
  return result.rows;
}

async function kidsHealthCacheKey(
  principal: Principal,
  ministry: string,
  anchor: string,
  metrics: AttendanceMetric[],
): Promise<string | null> {
  return attendanceTransaction(principal, false, false, async (c) => {
    await c.query("SELECT set_config('np.role','admin',true)");
    try {
      const connection = await c.query<{ accountRef: string }>(
        "SELECT account_ref AS \"accountRef\" FROM pco_connections WHERE id='planning_center'",
      );
      const account = connection.rows[0]?.accountRef;
      if (!account) return null;

      const run = await latestCheckInRun(c, account);
      const publication = await latestCheckInPublicationVersion(c, account);
      const backfill = await checkInBackfillCoverage(c, account);
      const checkInMappings = await sourceMappings(c, account, "check_ins");
      const groupMappings = await sourceMappings(c, account, "groups");
      const groupsRun = await latestCompleteGroupsRun(c, account);
      const resolutions = await readCheckInResolutions(c, account);
      return fingerprintKidsStudentHealthCache({
        account,
        role: principal.role,
        ministry,
        anchor,
        metrics,
        run,
        publication,
        backfill,
        checkInMappings,
        groupMappings,
        groupsRun,
        resolutions,
      });
    } finally {
      await c.query("SELECT set_config('np.role',$1,true)", [principal.role]);
    }
  });
}

async function groupSnapshot(c: PoolClient, account: string) {
  const groupMappings = await sourceMappings(c, account, "groups");
  const classificationMappings = groupMappings.filter(
    (mapping) =>
      ["Group", "GroupType"].includes(mapping.objectType) &&
      mapping.measure === "student_group_classification",
  );
  const latest = await latestCompleteGroupsRun(c, account);
  if (!latest)
    return {
      facts: [] as SourceFact[],
      mappings: classificationMappings,
      at: null,
      issue: "A complete Groups membership snapshot is not available.",
    };
  const sources = await c.query<NormalizedRow>(
    `SELECT jsonb_build_object(
       'sourceType',object_type,
       'sourceId',external_id,
       'attributes',CASE
         WHEN object_type='Group' THEN jsonb_build_object(
           'archived_at',normalized->'attributes'->'archived_at')
         ELSE jsonb_build_object(
           'joined_at',normalized->'attributes'->'joined_at',
           'role',normalized->'attributes'->'role')
       END,
       'sourceRelationships',normalized->'sourceRelationships',
       'sourceCollection',normalized->'sourceCollection'
     ) AS normalized
     FROM pco_source_entities
     WHERE account_ref=$1 AND product='groups' AND object_type IN ('Group','Membership')
       AND observed_run_id=$2 AND missing_run_id IS NULL
     LIMIT 200001`,
    [account, latest.id],
  );
  if (sources.rows.length > 200000)
    return {
      facts: [] as SourceFact[],
      mappings: classificationMappings,
      at: new Date(latest.finishedAt),
      issue: "The Groups membership snapshot exceeds the safe matching limit.",
    };
  return {
    facts: sources.rows.map(factFromRow),
    mappings: classificationMappings,
    at: new Date(latest.finishedAt),
    issue: null,
  };
}

function noEvidence(
  ministry: string,
  anchor: string,
  attendance: KidsStudentAttendanceWeek[],
  sourceIssue: string,
): KidsStudentHealthEvidence {
  return {
    ministry,
    anchor,
    attendance,
    firstVisits: [],
    anyCheckIns: [],
    coverageStart: null,
    coverageEnd: null,
    historyComplete: false,
    sourceReady: false,
    pendingReviewCount: 0,
    sourceIssue,
  };
}

function attendanceEvidence(
  rows: AttendanceMetric[],
  ministry: string,
): KidsStudentAttendanceWeek[] {
  return rows
    .filter(
      (row) =>
        row.ministry === ministry &&
        row.measure === "attendance" &&
        row.scope === "all" &&
        row.period === "week",
    )
    .map((row) => ({ week: row.week, value: row.value, quality: row.quality }));
}

async function readKidsStudentHealthInTransaction(
  c: PoolClient,
  principal: Principal,
  ministry: string,
  anchor: string,
  metrics: AttendanceMetric[],
): Promise<KidsStudentHealth> {
  const attendance = attendanceEvidence(metrics, ministry);
  const connection = await c.query<{ accountRef: string }>(
    "SELECT account_ref AS \"accountRef\" FROM pco_connections WHERE id='planning_center'",
  );
  const account = connection.rows[0]?.accountRef;
  if (!account)
    return evaluateKidsStudentHealth(
      noEvidence(ministry, anchor, attendance, "Planning Center Check-In data is not connected."),
    );

  const run = await latestCheckInRun(c, account);
  if (!run || run.status !== "complete" || run.error || !run.finishedAt)
    return evaluateKidsStudentHealth(
      noEvidence(ministry, anchor, attendance, "The latest Check-In source run is not complete."),
    );

  const publication = await latestCheckInPublication(c, account, principal.role);
  if (!publication?.valid || !publication.coverageStart || !publication.coverageEnd)
    return evaluateKidsStudentHealth(
      noEvidence(
        ministry,
        anchor,
        attendance,
        "The current Check-In publication is missing or failed validation.",
      ),
    );

  const mappings = await sourceMappings(c, account, "check_ins");
  if (!mappings.length)
    return evaluateKidsStudentHealth(
      noEvidence(ministry, anchor, attendance, "Check-In source mappings are not available."),
    );

  const [backfill, grades, resolutions, groups] = await Promise.all([
    checkInBackfillCoverage(c, account),
    loadCheckInGradeFacts(c, account),
    readCheckInResolutions(c, account),
    groupSnapshot(c, account),
  ]);
  const coverageStart = backfill.available
    ? laterDate(backfill.coverageStart, publication.coverageStart)
    : laterDate(run.coverageStart, publication.coverageStart);
  if (!coverageStart)
    return evaluateKidsStudentHealth(
      noEvidence(
        ministry,
        anchor,
        attendance,
        "The Check-In history does not have a reliable coverage start date.",
      ),
    );

  let facts: SourceFact[];
  let undatedFacts: SourceFact[];
  try {
    facts = await loadCheckInFactsForWindow(
      c,
      account,
      coverageStart,
      anchor,
      checkInTemplateIds(mappings),
    );
    undatedFacts = await loadCheckInFactsForWindow(
      c,
      account,
      null,
      null,
      checkInTemplateIds(mappings),
      true,
    );
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("safe source limit")) throw error;
    return evaluateKidsStudentHealth(
      noEvidence(
        ministry,
        anchor,
        attendance,
        "The retained Check-In history exceeds the safe calculation limit.",
      ),
    );
  }

  const allReviewFacts = [...facts, ...undatedFacts];
  const factsById = new Map(
    allReviewFacts.filter((fact) => fact.type === "CheckIn").map((fact) => [fact.id, fact]),
  );
  const unresolvedReviews = findCheckInReviewCandidates(allReviewFacts, grades, true).filter(
    (candidate) => !resolutions.has(candidate.checkInId),
  );
  const relevantUnresolvedReviews = unresolvedReviews.filter((candidate) =>
    reviewCouldAffectKidsStudentHealth(candidate, factsById, mappings, coverageStart, anchor),
  );
  const startWeek = completedSunday(new Date(`${coverageStart}T12:00:00Z`));
  const compiled = compileMinistryFacts(
    "check_ins",
    facts,
    mappings,
    startWeek,
    anchor,
    new Date(run.finishedAt),
    resolutions,
    groups.facts,
    groups.mappings,
    groups.at,
    grades,
    backfill.available,
    true,
  );

  const firstVisits: KidsStudentFirstVisit[] = (compiled.checkInVisits ?? []).map((visit) => ({
    personId: visit.personId,
    ministry: visit.ministry,
    serviceDate: visit.serviceDate,
    occurredAt: visit.occurredAt,
    checkInId: visit.checkInId,
  }));
  const unresolvedReviewIds = new Set(unresolvedReviews.map((candidate) => candidate.checkInId));
  const anyCheckIns = collectKidsStudentAnyCheckIns(
    facts,
    resolutions,
    unresolvedReviewIds,
    anchor,
  );

  const hasRoutingGaps = compiled.issues.some((issue) =>
    [
      "unmapped_student_group_membership",
      "unmapped_student_group_classification",
      "ambiguous_student_service_mapping",
    ].includes(issue),
  );
  const sourceIssue =
    relevantUnresolvedReviews.length > 0
      ? "Some Check-Ins mapped to these ministries still need review; those records are excluded from the current health calculations."
      : !backfill.available
        ? "Complete Check-In history is not available for both comparison periods."
        : groups.issue
          ? groups.issue
          : hasRoutingGaps
            ? "Some Check-Ins could not be attributed with confidence."
            : !coverageStart || coverageStart > anchor
              ? "Check-In history does not cover the selected week."
              : null;
  const sourceReady = !groups.issue && !!publication.valid;
  return evaluateKidsStudentHealth({
    ministry,
    anchor,
    attendance,
    firstVisits,
    anyCheckIns,
    coverageStart,
    coverageEnd: publication.coverageEnd,
    historyComplete: backfill.available && !hasRoutingGaps,
    sourceReady,
    pendingReviewCount: relevantUnresolvedReviews.length,
    sourceIssue,
  });
}

/**
 * Read person-linked Check-In history only inside the server-side calculation
 * boundary. The evaluator returns counts, rates, and medians; no person keys or
 * source record identifiers leave this function.
 */
export async function readKidsStudentHealth(
  principal: Principal,
  ministry: string,
  anchor: string,
  metrics: AttendanceMetric[],
): Promise<KidsStudentHealth> {
  const cacheKey = await kidsHealthCacheKey(principal, ministry, anchor, metrics);
  if (cacheKey) {
    const cached = kidsHealthCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      kidsHealthCache.delete(cacheKey);
      kidsHealthCache.set(cacheKey, cached);
      return cached.result;
    }
    if (cached) kidsHealthCache.delete(cacheKey);
  }

  const result = attendanceTransaction(principal, false, false, async (c) => {
    await c.query("SELECT set_config('np.role','admin',true)");
    try {
      return await readKidsStudentHealthInTransaction(c, principal, ministry, anchor, metrics);
    } finally {
      await c.query("SELECT set_config('np.role',$1,true)", [principal.role]);
    }
  });
  if (!cacheKey) return result;

  while (kidsHealthCache.size >= KIDS_HEALTH_CACHE_MAX_ENTRIES) {
    const oldest = kidsHealthCache.keys().next().value;
    if (oldest === undefined) break;
    kidsHealthCache.delete(oldest);
  }
  const entry: KidsHealthCacheEntry = {
    expiresAt: Date.now() + KIDS_HEALTH_CACHE_TTL_MS,
    result,
  };
  kidsHealthCache.set(cacheKey, entry);
  try {
    return await result;
  } catch (error) {
    if (kidsHealthCache.get(cacheKey) === entry) kidsHealthCache.delete(cacheKey);
    throw error;
  }
}
