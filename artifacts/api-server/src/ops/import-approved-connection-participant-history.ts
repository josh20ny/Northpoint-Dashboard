/**
 * Backfill Connection's dated active-participant series from the accepted
 * Historical - Connection workbook where PCO has no roster snapshot.
 *
 * The 2026 historical column must match the owner-identified Connection!D
 * operating series before any year is imported. PCO remains authoritative for
 * dates it actually observed. Run without flags for a preview; pass --apply to
 * add audited workbook publications in development.
 */
import { pool } from "@workspace/db";
import {
  createMapping,
  reviewMapping,
  stageMapping,
} from "../lib/imports";
import { importMinistryHistory } from "../lib/ministry-data";

const apply = process.argv.includes("--apply");
const sheetName = "Historical - Connection";
const headerRow = 27;
const startRow = 28;
const endRow = 79;
const dateColumn = "B";
const columns = "CDEFGHIJK".split("");
const years = Array.from({ length: 9 }, (_, index) => 2018 + index);
const approvalNote =
  "Owner requested PCO-first historical participant reporting. The 2026 " +
  "Historical - Connection values match the owner-identified Connection!D " +
  "active-participant series on 33 overlapping dates with no differences. " +
  "Use this accepted workbook series only to fill dates without a comparable " +
  "PCO roster snapshot; PCO remains authoritative where available.";

type Actor = Parameters<typeof createMapping>[0];
type MappingInput = Parameters<typeof createMapping>[2];
type ExistingMapping = {
  id: string;
  status: string;
  definition: MappingInput;
  staged_rows: number;
};
type YearPlan = {
  year: number;
  column: string;
  status: "create" | "approve" | "stage" | "reuse";
};

class ParticipantHistoryError extends Error {}

function expectedDefinition(year: number, valueColumn: string): MappingInput {
  return {
    sheet: sheetName,
    valueColumn,
    dateColumn,
    startRow,
    endRow,
    target: "group_participants",
    unit: "people",
    ministry: "connection",
    semantics:
      "Owner-identified active Connection participants from the accepted " +
      "workbook. Historical gap-fill only; PCO dated roster snapshots take " +
      "precedence. Not group-meeting attendance.",
    priority: "accepted_workbook_history",
    confidence: "high",
    legacyLabel: `Historical active group participants ${year}`,
    supersedes: null,
  };
}

function sameDefinition(actual: MappingInput, expected: MappingInput) {
  return (
    actual.sheet === expected.sheet &&
    actual.valueColumn === expected.valueColumn &&
    actual.dateColumn === expected.dateColumn &&
    actual.startRow === expected.startRow &&
    actual.endRow === expected.endRow &&
    actual.target === expected.target &&
    actual.unit === expected.unit &&
    actual.ministry === expected.ministry &&
    actual.semantics === expected.semantics &&
    actual.priority === expected.priority &&
    actual.confidence === expected.confidence &&
    actual.legacyLabel === expected.legacyLabel &&
    (actual.supersedes ?? null) === null
  );
}

async function main() {
  const c = await pool.connect();
  let actor: Actor;
  let batchId: string;
  let snapshotDate: string;
  let mappingRows: ExistingMapping[];
  let mappingPlan: YearPlan[];
  let overlap: { equal: number; different: number; total: number };

  try {
    await c.query("BEGIN READ ONLY");
    await c.query("SELECT set_config('np.role','admin',true)");
    const batch = await c.query<{
      id: string;
      snapshot_date: string;
      actor_id: string;
      catalog: { sheets: { name: string; maxRow: number }[] };
    }>(
      `SELECT b.id,b.snapshot_date::text,b.catalog,u.id AS actor_id
       FROM import_batches b
       JOIN workbook_source_authorities a
         ON a.batch_id=b.id AND a.sha256=b.sha256
       JOIN users u ON u.id=b.created_by AND u.role='admin' AND u.status='active'
       WHERE b.state='active'
         AND EXISTS (
           SELECT 1 FROM jsonb_array_elements(b.catalog->'sheets') s(value)
           WHERE s.value->>'name'=$1
         )
       ORDER BY b.created_at DESC LIMIT 2`,
      [sheetName],
    );
    if (batch.rowCount !== 1)
      throw new ParticipantHistoryError(
        "Expected exactly one accepted active workbook with the Connection history sheet",
      );
    batchId = batch.rows[0]!.id;
    snapshotDate = batch.rows[0]!.snapshot_date;
    actor = { userId: batch.rows[0]!.actor_id, role: "admin" };
    await c.query("SELECT set_config('np.user_id',$1,true)", [actor.userId]);

    const sheet = batch.rows[0]!.catalog.sheets.find((item) => item.name === sheetName);
    if (!sheet || sheet.maxRow < endRow)
      throw new ParticipantHistoryError("The accepted Connection history sheet is incomplete");

    const headers = await c.query<{ coordinate: string; label: string }>(
      `SELECT coordinate,COALESCE(cell->>'value',cell->>'cachedValue') AS label
       FROM import_cells WHERE batch_id=$1 AND sheet=$2
         AND coordinate ~ '^[C-K]27$' ORDER BY coordinate`,
      [batchId, sheetName],
    );
    if (
      headers.rows.length !== years.length ||
      years.some((year, index) => {
        const header = headers.rows[index];
        return header?.coordinate !== `${columns[index]}${headerRow}` ||
          Number(header.label) !== year;
      })
    )
      throw new ParticipantHistoryError("Connection history year columns differ from the reviewed crosswalk");

    const axis = await c.query<{ first_row: number | null; last_row: number | null; rows: number; dates: number }>(
      `SELECT min(regexp_replace(coordinate,'[^0-9]','','g')::int) AS first_row,
              max(regexp_replace(coordinate,'[^0-9]','','g')::int) AS last_row,
              count(*)::int AS rows,
              count(DISTINCT cell->>'cachedValue')::int AS dates
       FROM import_cells WHERE batch_id=$1 AND sheet=$2
         AND coordinate ~ '^B[0-9]+$'
         AND regexp_replace(coordinate,'[^0-9]','','g')::int BETWEEN $3 AND $4
         AND cell->>'cachedValue' IS NOT NULL`,
      [batchId, sheetName, startRow, endRow],
    );
    if (
      axis.rows[0]?.first_row !== startRow ||
      axis.rows[0]?.last_row !== endRow ||
      axis.rows[0]?.rows !== endRow - startRow + 1 ||
      axis.rows[0]?.dates !== axis.rows[0]?.rows
    )
      throw new ParticipantHistoryError("The Connection history date axis is not 52 unique Sundays");

    mappingRows = (
      await c.query<ExistingMapping>(
        `SELECT m.id,m.status,m.definition,
          (SELECT count(*)::int FROM import_staged_rows r WHERE r.mapping_id=m.id) AS staged_rows
         FROM import_mappings m WHERE m.batch_id=$1`,
        [batchId],
      )
    ).rows;

    const findApprovedMapping = (sheetName: string, column: string, target: string) => {
      const found = mappingRows.filter((row) =>
        row.status === "approved" &&
        row.definition.sheet === sheetName &&
        row.definition.valueColumn === column &&
        row.definition.target === target
      );
      if (found.length !== 1 || found[0]!.staged_rows === 0)
        throw new ParticipantHistoryError(
          `The approved ${sheetName}!${column} cross-check mapping is unavailable`,
        );
      return found[0]!;
    };

    const operating = findApprovedMapping("Connection", "D", "workbook_total_group_attendance");
    const historical2026 = findApprovedMapping(sheetName, "K", "member_attendance");
    const overlapResult = await c.query<{ equal: number; different: number; total: number }>(
      `WITH selected AS (
         SELECT m.definition->>'sheet' AS sheet,
                m.definition->>'valueColumn' AS column_name,
                s.data->>'sundayDate' AS sunday,
                NULLIF(s.data->>'value','')::numeric AS value
         FROM import_staged_rows s
         JOIN import_mappings m ON m.id=s.mapping_id
         WHERE m.id=ANY($1::uuid[])
       ), d AS (
         SELECT sunday,value FROM selected WHERE sheet='Connection' AND column_name='D'
       ), h AS (
         SELECT sunday,value FROM selected WHERE sheet='Historical - Connection' AND column_name='K'
       )
       SELECT count(*) FILTER (
                WHERE d.value IS NOT NULL AND h.value IS NOT NULL AND d.value=h.value
              )::int AS equal,
              count(*) FILTER (
                WHERE d.value IS NOT NULL AND h.value IS NOT NULL AND d.value<>h.value
              )::int AS different,
              count(*) FILTER (
                WHERE d.value IS NOT NULL AND h.value IS NOT NULL
              )::int AS total
       FROM d JOIN h USING (sunday)`,
      [[operating.id, historical2026.id]],
    );
    overlap = overlapResult.rows[0]!;
    if (overlap.total < 30 || overlap.equal !== overlap.total || overlap.different !== 0)
      throw new ParticipantHistoryError(
        `The 2026 participant-series cross-check did not pass (matched ${overlap.equal}/${overlap.total}, differences ${overlap.different})`,
      );

    mappingPlan = years.map((year, index) => {
      const definition = expectedDefinition(year, columns[index]!);
      const current = mappingRows.filter((row) =>
        row.status !== "superseded" &&
        row.definition.sheet === sheetName &&
        row.definition.valueColumn === definition.valueColumn &&
        row.definition.target === definition.target
      );
      if (!current.length) return { year, column: definition.valueColumn, status: "create" };
      if (current.length !== 1 || !sameDefinition(current[0]!.definition, definition))
        throw new ParticipantHistoryError(
          `The ${year} participant mapping differs from the reviewed definition; refusing to replace it`,
        );
      const found = current[0]!;
      if (found.status === "draft") return { year, column: definition.valueColumn, status: "approve" };
      if (found.status !== "approved")
        throw new ParticipantHistoryError(`The ${year} participant mapping is not approvable`);
      return {
        year,
        column: definition.valueColumn,
        status: found.staged_rows ? "reuse" : "stage",
      };
    });
    await c.query("COMMIT");
  } catch (error) {
    await c.query("ROLLBACK");
    throw error;
  } finally {
    c.release();
  }

  if (!apply) {
    console.log(JSON.stringify({
      mode: "preview",
      source: sheetName,
      snapshotDate,
      target: "connection.group_participants",
      unit: "people",
      scope: "all",
      seriesMatch: overlap,
      years: mappingPlan,
      pcoSyncTouched: false,
      metricsPublished: false,
    }));
    return;
  }

  const publications: {
    year: number;
    publicationId: string;
    weekRows: number;
    issues: string[];
    reused: boolean;
  }[] = [];
  for (const plan of mappingPlan) {
    const definition = expectedDefinition(plan.year, plan.column);
    const existing = mappingRows.find((row) =>
      row.status !== "superseded" &&
      row.definition.sheet === sheetName &&
      row.definition.valueColumn === plan.column &&
      row.definition.target === definition.target
    );
    const mappingId = existing
      ? existing.id
      : (await createMapping(actor, batchId, definition)).id;
    if (!existing || existing.status === "draft")
      await reviewMapping(actor, batchId, mappingId, "approved", approvalNote);
    if (!existing?.staged_rows) await stageMapping(actor, batchId, mappingId);
    const imported = await importMinistryHistory(actor, {
      batchId,
      mappingId,
      ministry: "connection",
      measure: "group_participants",
      scope: "all",
      year: plan.year,
    });
    publications.push({
      year: plan.year,
      publicationId: imported.publicationId,
      weekRows: imported.values,
      issues: imported.issues,
      reused: imported.reused,
    });
  }

  const verify = await pool.connect();
  let sourceCounts: Record<string, number>;
  let pcoAnchor: { value: number; quality: string; source: string } | undefined;
  try {
    await verify.query("BEGIN READ ONLY");
    await verify.query("SELECT set_config('np.role','admin',true)");
    await verify.query("SELECT set_config('np.user_id',$1,true)", [actor.userId]);
    const validity = await verify.query<{ publication_id: string; valid: boolean }>(
      `SELECT id AS publication_id,np_ministry_publication_valid(id) AS valid
       FROM ministry_publications WHERE id=ANY($1::uuid[])`,
      [publications.map((row) => row.publicationId)],
    );
    if (
      validity.rows.length !== publications.length ||
      validity.rows.some((row) => row.valid !== true)
    )
      throw new ParticipantHistoryError("A participant history publication failed validation");

    const visible = await verify.query<{
      source: string;
      points: number;
      anchor_value: number | null;
      anchor_quality: string | null;
    }>(
      `WITH revisions AS (
         SELECT v.*,p.source_kind,p.product,p.source_as_of,p.created_at,
           row_number() OVER (
             PARTITION BY v.measure,v.scope,v.period,v.week,v.unit,p.product,p.source_kind
             ORDER BY p.source_as_of DESC,p.created_at DESC,p.id DESC
           ) AS revision
         FROM ministry_metric_values v
         JOIN ministry_publications p ON p.id=v.publication_id
         WHERE v.ministry='connection' AND v.measure='group_participants'
           AND v.scope='all' AND v.period='week'
           AND v.week BETWEEN '2026-01-04'::date AND '2026-11-15'::date
           AND np_ministry_publication_valid(p.id)
           AND (p.source_kind<>'pco' OR p.account_ref=(
             SELECT account_ref FROM pco_connections
             WHERE id='planning_center' AND state='connected'
           ))
           AND NOT (
             p.product='groups'
             AND v.quality='missing'
             AND v.flags @> '[\"no_eligible_observations\"]'::jsonb
             AND v.week <> (
               date_trunc('week',p.source_as_of AT TIME ZONE 'America/Chicago')::date + 6
             )
           )
       ), current_rows AS (
         SELECT * FROM revisions WHERE revision=1
       ), chosen AS (
         SELECT *,row_number() OVER (
           PARTITION BY measure,scope,period,week,unit
           ORDER BY CASE source_kind WHEN 'pco' THEN 0 ELSE 1 END,
             CASE WHEN quality='complete' THEN 0 WHEN quality='partial' THEN 1 ELSE 2 END,
             created_at DESC
         ) AS preference
         FROM current_rows
       )
       SELECT source_kind AS source,
         count(*) FILTER (WHERE value IS NOT NULL)::int AS points,
         max(value::float8) FILTER (WHERE week='2026-11-15'::date) AS anchor_value,
         max(quality) FILTER (WHERE week='2026-11-15'::date) AS anchor_quality
       FROM chosen WHERE preference=1
       GROUP BY source_kind`,
    );
    sourceCounts = Object.fromEntries(visible.rows.map((row) => [row.source, row.points]));
    const anchor = visible.rows.find((row) => row.source === "pco" && row.anchor_value !== null);
    if (anchor) {
      pcoAnchor = {
        value: anchor.anchor_value!,
        quality: anchor.anchor_quality!,
        source: anchor.source,
      };
    }
    if (!pcoAnchor || (sourceCounts.workbook ?? 0) < 30)
      throw new ParticipantHistoryError(
        "YTD resolution did not preserve the PCO snapshot and accepted workbook gap-fill",
      );
    await verify.query("COMMIT");
  } catch (error) {
    await verify.query("ROLLBACK");
    throw error;
  } finally {
    verify.release();
  }

  console.log(JSON.stringify({
    mode: "imported",
    source: sheetName,
    snapshotDate,
    target: "connection.group_participants",
    seriesMatch: overlap,
    publications: publications.map(({ year, weekRows, issues, reused }) => ({
      year,
      weekRows,
      issues,
      reused,
    })),
    publicationsValid: true,
    visibleYtdParticipantPoints: Object.values(sourceCounts).reduce((sum, count) => sum + count, 0),
    ytdSources: sourceCounts,
    pcoSnapshot: {
      week: "2026-11-15",
      value: pcoAnchor.value,
      quality: pcoAnchor.quality,
      source: pcoAnchor.source,
    },
    pcoSyncTouched: false,
  }));
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : "Connection participant history import failed");
    process.exitCode = 1;
  })
  .finally(() => pool.end());
