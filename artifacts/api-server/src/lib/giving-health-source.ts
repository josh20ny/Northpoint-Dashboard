import type { PoolClient } from "pg";
import type { GivingHealth } from "@workspace/api-zod";
import type { Principal } from "./auth";
import { attendanceTransaction } from "./attendance";
import type { SourceFact } from "./ministry-calculation";
import {
  evaluateGivingHealth,
  type GivingFundMapping,
  type GivingHealthEvidence,
} from "./giving-health";

type GivingSourceRun = {
  id: string;
  status: string;
  error: string | null;
  coverageStart: string | null;
};

type GivingPublication = {
  id: string;
  valid: boolean;
  coverageStart: string | null;
  coverageEnd: string | null;
};

type PersistedGivingFact = {
  objectType: string;
  externalId: string;
  normalized: {
    sourceType: string;
    sourceId: string;
    attributes: SourceFact["attributes"];
    sourceRelationships: SourceFact["relationships"];
    sourceCollection: string | null;
  };
};

const SOURCE_TYPES = [
  "Donation",
  "Designation",
  "Person",
  "JointGiver",
  "RecurringDonation",
] as const;
const SOURCE_PAGE_SIZE = 5_000;
const SOURCE_LIMIT = 500_000;

function laterDate(first: string | null, second: string | null) {
  if (!first) return second;
  if (!second) return first;
  return first > second ? first : second;
}

async function loadGivingFacts(
  c: PoolClient,
  account: string,
  runId: string,
  hasBackfill: boolean,
): Promise<SourceFact[] | null> {
  const facts: SourceFact[] = [];
  let afterType = "";
  let afterId = "";
  while (true) {
    const page = await c.query<PersistedGivingFact>(
      `SELECT object_type AS "objectType",external_id AS "externalId",normalized
       FROM pco_source_entities
       WHERE account_ref=$1 AND product='giving' AND object_type=ANY($2::text[])
         AND (
           (object_type='RecurringDonation' AND observed_run_id IS NOT NULL)
           OR (
             missing_run_id IS NULL
             AND (observed_run_id=$3 OR ($4 AND observed_run_id IS NOT NULL))
           )
         )
         AND (object_type,external_id)>($5,$6)
       ORDER BY object_type,external_id LIMIT $7`,
      [account, [...SOURCE_TYPES], runId, hasBackfill, afterType, afterId, SOURCE_PAGE_SIZE + 1],
    );
    if (!page.rows.length) break;
    if (facts.length + page.rows.length > SOURCE_LIMIT) return null;
    for (const row of page.rows) {
      const normalized = row.normalized;
      facts.push({
        type: normalized.sourceType,
        id: normalized.sourceId,
        attributes: normalized.attributes,
        relationships: normalized.sourceRelationships,
        sourceCollection: normalized.sourceCollection,
      });
    }
    const last = page.rows.at(-1)!;
    afterType = last.objectType;
    afterId = last.externalId;
    if (page.rows.length <= SOURCE_PAGE_SIZE) break;
  }
  return facts;
}

async function latestGivingRun(c: PoolClient, account: string) {
  const result = await c.query<GivingSourceRun>(
    `SELECT id,status,error,coverage_start::text AS "coverageStart"
     FROM pco_sync_runs
     WHERE account_ref=$1 AND product='giving'
     ORDER BY started_at DESC,id DESC LIMIT 1`,
    [account],
  );
  return result.rows[0] ?? null;
}

async function givingMappings(c: PoolClient, account: string) {
  const result = await c.query<GivingFundMapping>(
    `SELECT external_id AS "externalId",effective_from::text AS "effectiveFrom",
            effective_to::text AS "effectiveTo"
     FROM ministry_source_mappings
     WHERE account_ref=$1 AND product='giving' AND object_type='Fund'
       AND ministry='giving' AND measure='giving_total' AND scope='all'
       AND enabled
       AND id NOT IN (
         SELECT supersedes_id FROM ministry_source_mappings WHERE supersedes_id IS NOT NULL
       )
     ORDER BY effective_from,external_id`,
    [account],
  );
  return result.rows;
}

async function hasCompleteBackfill(c: PoolClient, account: string) {
  const result = await c.query<{ available: boolean; coverageStart: string | null }>(
    `SELECT EXISTS(
       SELECT 1 FROM pco_sync_runs
       WHERE account_ref=$1 AND product='giving' AND mode='backfill'
         AND status='complete' AND error IS NULL
     ) AS available,
     MIN(coverage_start)::text AS "coverageStart"
     FROM pco_sync_runs
     WHERE account_ref=$1 AND product='giving' AND mode='backfill'
       AND status='complete' AND error IS NULL`,
    [account],
  );
  return {
    available: result.rows[0]?.available ?? false,
    coverageStart: result.rows[0]?.coverageStart ?? null,
  };
}

async function latestGivingPublication(
  c: PoolClient,
  account: string,
  callerRole: Principal["role"],
) {
  const result = await c.query<Omit<GivingPublication, "valid">>(
    `SELECT id,
            coverage_start::text AS "coverageStart",
            coverage_end::text AS "coverageEnd"
     FROM ministry_publications
     WHERE product='giving' AND account_ref=$1 AND source_kind='pco'
     ORDER BY created_at DESC,id DESC LIMIT 1`,
    [account],
  );
  const publication = result.rows[0];
  if (!publication) return null;

  // The validator requires the authenticated user's actual role and user ID.
  // Keep those claims in place for validation, then restore the trusted
  // Admin-RLS read context used by the rest of this transaction.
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

function noSourceEvidence(anchor: string, sourceIssue?: string): GivingHealthEvidence {
  return {
    facts: [],
    fundMappings: [],
    anchor,
    coverageStart: null,
    coverageEnd: null,
    historyComplete: false,
    sourceReady: false,
    sourceIssue: sourceIssue ?? null,
  };
}

async function readGivingHealthInTransaction(
  c: PoolClient,
  anchor: string,
  callerRole: Principal["role"],
): Promise<GivingHealth> {
  const connection = await c.query<{ accountRef: string }>(
    "SELECT account_ref AS \"accountRef\" FROM pco_connections WHERE id='planning_center'",
  );
  const account = connection.rows[0]?.accountRef;
  if (!account) return evaluateGivingHealth(noSourceEvidence(anchor));

  const run = await latestGivingRun(c, account);
  if (!run || run.status !== "complete" || run.error)
    return evaluateGivingHealth(noSourceEvidence(anchor));

  const publication = await latestGivingPublication(c, account, callerRole);
  if (!publication?.valid || !publication.coverageStart || !publication.coverageEnd)
    return evaluateGivingHealth(
      noSourceEvidence(anchor, "Current Giving source validation is incomplete."),
    );

  const backfill = await hasCompleteBackfill(c, account);
  const facts = await loadGivingFacts(c, account, run.id, backfill.available);
  if (!facts)
    return evaluateGivingHealth(
      noSourceEvidence(
        anchor,
        "The retained Giving history exceeds the supported calculation limit.",
      ),
    );

  const fundMappings = await givingMappings(c, account);
  const coverageStart = backfill.available
    ? laterDate(backfill.coverageStart, publication.coverageStart)
    : laterDate(run.coverageStart, publication.coverageStart);
  return evaluateGivingHealth({
    facts,
    fundMappings,
    anchor,
    coverageStart,
    coverageEnd: publication.coverageEnd,
    historyComplete: backfill.available,
    sourceReady: true,
  });
}

/**
 * Giving source rows are Admin-RLS protected. After attendanceTransaction
 * validates the active staff principal, temporarily use the server's existing
 * trusted source-read context, calculate locally, and return aggregates only.
 */
export async function readGivingHealth(
  principal: Principal,
  anchor: string,
): Promise<GivingHealth> {
  return attendanceTransaction(principal, false, false, async (c) => {
    await c.query("SELECT set_config('np.role','admin',true)");
    try {
      return await readGivingHealthInTransaction(c, anchor, principal.role);
    } finally {
      await c.query("SELECT set_config('np.role',$1,true)", [principal.role]);
    }
  });
}
