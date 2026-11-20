import { randomUUID } from "node:crypto";
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import type { PoolClient } from "pg";
import type { Principal } from "../artifacts/api-server/src/lib/auth";
import { digest } from "../artifacts/api-server/src/lib/planning-center-client";
import { normalized } from "../artifacts/api-server/src/lib/planning-center-source";
import type { SourceEntity } from "../artifacts/api-server/src/lib/planning-center-source";
import { loadCheckInReviewDates } from "../artifacts/api-server/src/lib/ministry-checkin-review-dates";
import { reportingWeekEnding } from "../artifacts/api-server/src/lib/reporting-calendar";

describe.skipIf(process.env.RUN_DATABASE_TESTS !== "1")(
  "ministry storage and non-owner isolation (rollback only)",
  () => {
    let c: PoolClient,
      db: typeof import("../lib/db/src/index"),
      repo: typeof import("../artifacts/api-server/src/lib/ministry-data");
    let admin: Principal, staff: Principal, leadership: Principal, account: string, runId: string;
    let observedQueries = 0;
    async function seedSource(
      entity: SourceEntity,
      collection: string,
      product = "giving",
      sourceRun = runId,
      ingestedAt?: string,
    ) {
      const rawId = randomUUID();
      await c.query(
        ingestedAt
          ? `INSERT INTO raw_source_records(
               id,provider,account_ref,object_type,external_id,payload_json,payload_hash,ingested_at
             ) VALUES($1,'planning_center',$2,$3,$4,$5,$6,$7::timestamptz)`
          : `INSERT INTO raw_source_records(id,provider,account_ref,object_type,external_id,payload_json,payload_hash)
             VALUES($1,'planning_center',$2,$3,$4,$5,$6)`,
        [
          rawId,
          account,
          `${product}:${entity.type}`,
          entity.id,
          JSON.stringify(entity),
          digest(JSON.stringify(entity)),
          ...(ingestedAt ? [ingestedAt] : []),
        ],
      );
      await c.query(
        `INSERT INTO pco_source_entities(account_ref,product,object_type,external_id,raw_id,sync_run_id,observed_run_id,normalized)
        VALUES($1,$2,$3,$4,$5,$6,$6,$7)`,
        [account, product, entity.type, entity.id, rawId, sourceRun, JSON.stringify(normalized(entity, collection))],
      );
    }
    const seedGivingSource = (
      entity: SourceEntity,
      collection: string,
      sourceRun = runId,
    ) => seedSource(entity, collection, "giving", sourceRun);
    const seedGeneralDesignation = (donation: SourceEntity) => seedGivingSource({
      type: "Designation",
      id: `designation-${donation.id}`,
      attributes: { amount_cents: donation.attributes.amount_cents, amount_currency: "USD" },
      relationships: { fund: { data: { type: "Fund", id: "101" } } },
    }, `/giving/v2/donations/${donation.id}/designations`);
    beforeAll(async () => {
      db = await import("../lib/db/src/index");
      c = await db.pool.connect();
      vi.spyOn(db.pool, "connect").mockImplementation(
        async () =>
          ({
            query: async (sql: string, args?: unknown[]) => {
              observedQueries++;
              if (sql === "BEGIN") return c.query("SAVEPOINT ministry_operation");
              if (sql === "COMMIT") return c.query("RELEASE SAVEPOINT ministry_operation");
              if (sql === "ROLLBACK") {
                await c.query("ROLLBACK TO SAVEPOINT ministry_operation");
                return c.query("RELEASE SAVEPOINT ministry_operation");
              }
              return c.query(sql, args);
            },
            release() {},
          }) as never,
      );
      repo = await import("../artifacts/api-server/src/lib/ministry-data");
    });
    beforeEach(async () => {
      await c.query("BEGIN");
      await c.query("SELECT set_config('np.role','admin',true)");
      const actor = async (role: Principal["role"]): Promise<Principal> => {
        const id = randomUUID(),
          email = `${id}@example.invalid`;
        await c.query(
          "INSERT INTO users(id,provider,auth_subject,email,role) VALUES($1::uuid,'replit',$1::text,$2,$3)",
          [id, email, role],
        );
        return {
          userId: id,
          role,
          identity: { provider: "replit", subject: id, verifiedEmail: email },
        };
      };
      admin = await actor("admin");
      staff = await actor("staff");
      leadership = await actor("leadership");
      // Use only the organization identifier, never credentials or token fields.
      // All synthetic source/publication rows are inside this rollback transaction.
      const connection = await c.query(
        "SELECT account_ref FROM pco_connections WHERE id='planning_center'",
      );
      account = `publication-fixture-${randomUUID()}`;
      if (!connection.rows[0]?.account_ref) {
        await c.query(
          "INSERT INTO pco_connections(id,account_ref,account_name,state,scopes,connected_by) VALUES('planning_center',$1,'Synthetic fixture','disconnected','[]',$2)",
          [account, admin.userId],
        );
      } else {
        // The publisher deliberately includes previously observed backfill
        // facts. Keep this rollback-only fixture outside the real organization.
        await c.query(
          "UPDATE pco_connections SET account_ref=$1 WHERE id='planning_center'",
          [account],
        );
      }
      runId = randomUUID();
      await c.query(
        `INSERT INTO pco_sync_runs(id,account_ref,product,mode,status,queue,started_by,started_at,finished_at)
      VALUES($1,$2,'giving','backfill','complete','[]',$3,now()+interval '1 second',now())`,
        [runId, account, admin.userId],
      );
      const entity: SourceEntity = {
        type: "Donation",
        id: "998877665544",
        attributes: {
          amount_cents: 12500,
          amount_currency: "USD",
          received_at: "2026-11-08T15:00:00Z",
          payment_status: "succeeded",
          refunded: false,
        },
        relationships: {
          person: { data: { type: "Person", id: "887766554433" } },
          recurring_donation: { data: null },
        },
      };
      const rawId = randomUUID();
      await c.query(
        `INSERT INTO raw_source_records(id,provider,account_ref,object_type,external_id,payload_json,payload_hash)
      VALUES($1,'planning_center',$2,'giving:Donation',$3,$4,$5)`,
        [rawId, account, entity.id, JSON.stringify(entity), digest(JSON.stringify(entity))],
      );
      await c.query(
        `INSERT INTO pco_source_entities(account_ref,product,object_type,external_id,raw_id,sync_run_id,observed_run_id,normalized)
      VALUES($1,'giving','Donation',$2,$3,$4,$4,$5)`,
        [
          account,
          entity.id,
          rawId,
          runId,
          JSON.stringify(normalized(entity, "/giving/v2/donations")),
        ],
      );
      observedQueries = 0;
      await repo.ministryDataAdmin(admin);
      // Assert alias/pool interception BEFORE any mutation repository call.
      expect(observedQueries).toBeGreaterThan(0);
      await seedGivingSource({
        type: "Fund", id: "101",
        attributes: { name: "General Giving", default: true }, relationships: {},
      }, "/giving/v2/funds");
      await seedGeneralDesignation(entity);
      await repo.createMinistryMapping(admin, {
        product: "giving", objectType: "Fund", externalId: "101",
        ministry: "giving", measure: "giving_total", scope: "all",
        effectiveFrom: "2013-01-01", effectiveTo: null, enabled: true,
        note: "Synthetic owner-approved General Giving fixture",
      });
    });
    afterEach(async () => {
      await c.query("ROLLBACK");
    });
    afterAll(async () => {
      vi.restoreAllMocks();
      c?.release();
      await db?.pool.end();
    });
    const publish = () =>
      repo.publishMinistryData(admin, {
        product: "giving",
        start: "2026-11-08",
        end: "2026-11-08",
      });
    it("preserves a dated Groups snapshot when a later scan has no snapshot that week", async () => {
      const earlierRun = randomUUID();
      const laterRun = randomUUID();
      const earlierGroup = `snapshot-group-${randomUUID()}`;
      const laterGroup = `snapshot-group-${randomUUID()}`;
      await c.query(
        `INSERT INTO pco_sync_runs(id,account_ref,product,mode,status,queue,started_by,started_at,finished_at)
         VALUES($1,$2,'groups','backfill','complete','[]',$3,'2026-11-13T22:00:00Z','2026-11-13T22:09:00Z')`,
        [earlierRun, account, admin.userId],
      );
      await seedSource(
        {
          type: "Group",
          id: earlierGroup,
          attributes: { archived_at: null },
          relationships: {},
        },
        "/groups/v2/groups",
        "groups",
        earlierRun,
      );
      await repo.publishMinistryData(admin, {
        product: "groups",
        start: "2026-11-08",
        end: "2026-11-15",
      });

      await c.query(
        `INSERT INTO pco_sync_runs(id,account_ref,product,mode,status,queue,started_by,started_at,finished_at,coverage_start,coverage_end)
         VALUES($1,$2,'groups','current','complete','[]',$3,'2026-11-16T22:00:00Z','2026-11-16T22:46:00Z','2026-11-08','2026-11-22')`,
        [laterRun, account, admin.userId],
      );
      await seedSource(
        {
          type: "Group",
          id: laterGroup,
          attributes: { archived_at: null },
          relationships: {},
        },
        "/groups/v2/groups",
        "groups",
        laterRun,
      );
      await repo.publishMinistryData(admin, {
        product: "groups",
        start: "2026-11-08",
        end: "2026-11-22",
      });

      const currentPlaceholder = await c.query(
        `SELECT v.quality FROM ministry_metric_values v
         JOIN ministry_publications p ON p.id=v.publication_id
         WHERE p.product='groups' AND p.account_ref=$1 AND p.source_as_of='2026-11-16T22:46:00Z'
           AND v.measure='group_count' AND v.week='2026-11-15'`,
        [account],
      );
      expect(currentPlaceholder.rows[0]?.quality).toBe("missing");
      const history = await repo.readMinistryData(
        admin,
        "connection",
        "2026-11-08",
        "2026-11-22",
      );
      expect(
        history.metrics.find(
          (metric) => metric.measure === "group_count" && metric.week === "2026-11-15",
        ),
      ).toMatchObject({ value: 1, quality: "complete", sourceAsOf: "2026-11-13T22:09:00.000Z" });
      expect(
        history.metrics.find(
          (metric) => metric.measure === "group_count" && metric.week === "2026-11-22",
        ),
      ).toMatchObject({ value: 1, quality: "complete" });
    });
    it("does not let an empty Groups replay mask an earlier valid snapshot", async () => {
      const earlierRun = randomUUID();
      const emptyRun = randomUUID();
      const groupId = `snapshot-group-${randomUUID()}`;
      await c.query(
        `INSERT INTO pco_sync_runs(id,account_ref,product,mode,status,queue,started_by,started_at,finished_at)
         VALUES($1,$2,'groups','backfill','complete','[]',$3,'2026-11-13T22:00:00Z','2026-11-13T22:09:00Z')`,
        [earlierRun, account, admin.userId],
      );
      await seedSource(
        {
          type: "Group",
          id: groupId,
          attributes: { archived_at: null },
          relationships: {},
        },
        "/groups/v2/groups",
        "groups",
        earlierRun,
      );
      await repo.publishMinistryData(admin, {
        product: "groups",
        start: "2026-11-15",
        end: "2026-11-15",
      });

      await c.query("SELECT set_config('np.user_id',$1,true)", [admin.userId]);
      const emptyPublication = await c.query<{ id: string }>(
        `INSERT INTO ministry_publications(
           product,account_ref,source_key,source_kind,definition_version,source_as_of,
           coverage_start,coverage_end,created_at
         )
         VALUES('groups',$1,$2,'pco','source-native-v9','2026-11-13T22:09:00Z',
           '2026-11-15','2026-11-15',clock_timestamp())
         RETURNING id`,
        [account, digest(`empty-groups-${randomUUID()}`)],
      );
      await c.query(
        `INSERT INTO ministry_publication_evidence(publication_id,evidence,created_by)
         VALUES($1,$2,$3)`,
        [
          emptyPublication.rows[0]!.id,
          JSON.stringify({ runId: randomUUID(), sourceRows: 0, issues: [] }),
          admin.userId,
        ],
      );
      await c.query(
        `INSERT INTO ministry_metric_values(
           publication_id,ministry,measure,scope,week,period,value,unit,quality,denominator,flags
         )
         VALUES($1,'connection','group_count','all','2026-11-15','week',NULL,'groups',
           'missing',NULL,'["no_eligible_observations"]'::jsonb)`,
        [emptyPublication.rows[0]!.id],
      );

      const history = await repo.readMinistryData(
        admin,
        "connection",
        "2026-11-15",
        "2026-11-15",
      );
      expect(
        history.metrics.find(
          (metric) => metric.measure === "group_count" && metric.week === "2026-11-15",
        ),
      ).toMatchObject({ value: 1, quality: "complete", source: "pco" });

      await c.query(
        `INSERT INTO pco_sync_runs(id,account_ref,product,mode,status,queue,started_by,started_at,finished_at)
         VALUES($1,$2,'groups','current','complete','[]',$3,'2026-11-14T22:00:00Z','2026-11-14T22:09:00Z')`,
        [emptyRun, account, admin.userId],
      );
      await expect(
        repo.publishMinistryData(admin, {
          product: "groups",
          start: "2026-11-15",
          end: "2026-11-15",
        }),
      ).rejects.toMatchObject({ status: 409 });
    });
    it("reconstructs a dated Groups snapshot from its raw PCO observations", async () => {
      const historicalRun = randomUUID();
      const laterRun = randomUUID();
      const groupTypeId = `eligible-type-${randomUUID()}`;
      const groupId = `snapshot-group-${randomUUID()}`;
      const membershipId = `snapshot-membership-${randomUUID()}`;
      const snapshotSunday = reportingWeekEnding(new Date(Date.now() + 60_000));
      await c.query(
        `INSERT INTO pco_sync_runs(id,account_ref,product,mode,status,queue,started_by,started_at,finished_at)
         VALUES($1,$2,'groups','backfill','complete','[]',$3,now()-interval '2 minutes',
           date_trunc('second',now())+interval '1 minute 999 microseconds')`,
        [historicalRun, account, admin.userId],
      );
      await seedSource(
        {
          type: "GroupType",
          id: groupTypeId,
          attributes: { name: "Groups" },
          relationships: {},
        },
        "/groups/v2/group_types",
        "groups",
        historicalRun,
      );
      const historicalFinishedAt = (
        await c.query<{ finished_at: string }>(
          "SELECT finished_at::text AS finished_at FROM pco_sync_runs WHERE id=$1",
          [historicalRun],
        )
      ).rows[0]!.finished_at;
      await seedSource(
        {
          type: "Group",
          id: groupId,
          attributes: { archived_at: null },
          relationships: { group_type: { data: { type: "GroupType", id: groupTypeId } } },
        },
        "/groups/v2/groups",
        "groups",
        historicalRun,
      );
      await seedSource(
        {
          type: "Membership",
          id: membershipId,
          attributes: { role: "member", joined_at: "2026-11-08T00:00:00Z" },
          relationships: {
            group: { data: { type: "Group", id: groupId } },
            person: { data: { type: "Person", id: "snapshot-person" } },
          },
        },
        `/groups/v2/groups/${groupId}/memberships`,
        "groups",
        historicalRun,
        historicalFinishedAt,
      );
      await c.query(
        `INSERT INTO pco_source_observations(run_id,entity_id)
         SELECT $1,id FROM pco_source_entities
         WHERE account_ref=$2 AND product='groups' AND sync_run_id=$1`,
        [historicalRun, account],
      );
      await repo.createMinistryMapping(admin, {
        product: "groups",
        objectType: "GroupType",
        externalId: groupTypeId,
        ministry: "connection",
        measure: "group_attendance",
        scope: "all",
        effectiveFrom: "2026-11-01",
        effectiveTo: null,
        enabled: true,
        note: "Synthetic approved Groups category",
      });

      await c.query(
        `INSERT INTO pco_sync_runs(id,account_ref,product,mode,status,queue,started_by,started_at,finished_at)
         VALUES($1,$2,'groups','current','complete','[]',$3,now()+interval '2 minutes',now()+interval '3 minutes')`,
        [laterRun, account, admin.userId],
      );
      await c.query(
        `INSERT INTO pco_source_observations(run_id,entity_id)
         SELECT $1,id FROM pco_source_entities
         WHERE account_ref=$2 AND product='groups' AND sync_run_id=$3`,
        [laterRun, account, historicalRun],
      );
      await c.query(
        `UPDATE pco_source_entities
         SET observed_run_id=$1,
             normalized=CASE WHEN object_type='Group'
               THEN jsonb_set(normalized,'{attributes,archived_at}',to_jsonb('2026-11-16'::text),true)
               ELSE normalized END
         WHERE account_ref=$2 AND product='groups' AND sync_run_id=$3`,
        [laterRun, account, historicalRun],
      );
      const later = (
        await c.query<{ finished_at: Date }>(
          "SELECT finished_at FROM pco_sync_runs WHERE id=$1",
          [laterRun],
        )
      ).rows[0]!;
      const mappingId = (
        await c.query<{ id: string }>(
          `SELECT id FROM ministry_source_mappings
           WHERE account_ref=$1 AND product='groups' AND object_type='GroupType'
             AND external_id=$2 AND measure='group_attendance' AND enabled
           ORDER BY created_at DESC LIMIT 1`,
          [account, groupTypeId],
        )
      ).rows[0]!.id;
      await c.query("SELECT set_config('np.user_id',$1,true)", [admin.userId]);
      const newerPublication = await c.query<{ id: string }>(
        `INSERT INTO ministry_publications(
           product,account_ref,source_key,source_kind,definition_version,source_as_of,
           coverage_start,coverage_end,created_at
         )
         VALUES('groups',$1,$2,'pco','source-native-v9',$3,$4,$4,clock_timestamp())
         RETURNING id`,
        [account, digest(`newer-groups-${randomUUID()}`), later.finished_at, snapshotSunday],
      );
      await c.query(
        `INSERT INTO ministry_publication_evidence(publication_id,evidence,created_by)
         VALUES($1,$2,$3)`,
        [
          newerPublication.rows[0]!.id,
          JSON.stringify({
            runId: laterRun,
            mappingIds: [mappingId],
            issues: [],
            sourceRows: 1,
          }),
          admin.userId,
        ],
      );
      await c.query(
        `INSERT INTO ministry_metric_values(
           publication_id,ministry,measure,scope,week,period,value,unit,quality,denominator,flags
         )
         VALUES($1,'connection','group_attendance','all',$2,'week',212,'attendances',
           'complete',NULL,'[]'::jsonb)`,
        [newerPublication.rows[0]!.id, snapshotSunday],
      );

      const published = await repo.publishMinistryData(
        admin,
        { product: "groups", start: snapshotSunday, end: snapshotSunday },
        historicalRun,
      );
      expect(published.reused).toBe(false);
      const participant = await c.query(
        `SELECT value::text,quality FROM ministry_metric_values
         WHERE publication_id=$1 AND measure='group_participants' AND week=$2::date`,
        [published.publicationId, snapshotSunday],
      );
      expect(participant.rows[0]).toMatchObject({ value: "1", quality: "complete" });
      const history = await repo.readMinistryData(
        admin,
        "connection",
        snapshotSunday,
        snapshotSunday,
      );
      expect(
        history.metrics.find(
          (metric) => metric.measure === "group_attendance" && metric.week === snapshotSunday,
        ),
      ).toMatchObject({ value: 212, quality: "complete" });
      expect(
        history.metrics.find(
          (metric) => metric.measure === "group_participants" && metric.week === snapshotSunday,
        ),
      ).toMatchObject({ value: 1, quality: "complete" });
      const staffHistory = await repo.readMinistryData(
        staff,
        "connection",
        snapshotSunday,
        snapshotSunday,
      );
      expect(staffHistory.metrics.find(
        (metric) => metric.measure === "group_participants" && metric.week === snapshotSunday,
      )).toMatchObject({ value: 1, quality: "complete", source: null });
      expect(JSON.stringify(staffHistory)).not.toContain("snapshot-person");
    });
    it("clears the auto-refresh review marker only after a complete Admin republish", async () => {
      await publish();
      await c.query(
        "UPDATE pco_sync_runs SET error='Source scan completed; ministry publication needs Admin review' WHERE id=$1",
        [runId],
      );
      const result = await publish();
      expect(result.reused).toBe(true);
      const status = await c.query("SELECT error FROM pco_sync_runs WHERE id=$1", [runId]);
      expect(status.rows[0].error).toBeNull();
    });
    it("publishes shared serving scopes without child-ministry duplication or person identifiers", async () => {
      await c.query("UPDATE pco_sync_runs SET product='serving' WHERE id=$1", [runId]);
      const rel = (type: string, id: string) => ({ data: { type, id } });
      for (const [id, scope, status] of [
        ["111", "kids-checkin", "C"], ["112", "guest-services", "U"], ["113", "safety-team", "C"],
      ]) {
        await seedSource({ type: "ServiceType", id, attributes: { name: scope }, relationships: {} }, "/services/v2/service_types", "serving");
        await seedSource({
          type: "Plan", id: `9${id}`, attributes: {}, relationships: {},
        }, `/services/v2/service_types/${id}/plans`, "serving");
        await seedSource({
          type: "PlanTime", id: `8${id}`,
          attributes: { starts_at: "2026-11-08T15:00:00Z", time_type: "service" }, relationships: {},
        }, `/services/v2/service_types/${id}/plans/9${id}/plan_times`, "serving");
        await seedSource({
          type: "PlanPerson", id: `7${id}`, attributes: { status },
          relationships: {
            person: rel("Person", "543219999"), plan: rel("Plan", `9${id}`),
            team: rel("Team", `6${id}`), service_type: rel("ServiceType", id),
            service_times: { data: [{ type: "PlanTime", id: `8${id}` }] },
          },
        }, `/services/v2/service_types/${id}/plans/9${id}/team_members`, "serving");
        for (const measure of ["scheduled", "accepted"]) {
          await repo.createMinistryMapping(admin, {
            product: "serving", objectType: "ServiceType", externalId: id,
            ministry: "shared-teams", measure, scope,
            effectiveFrom: "2026-11-01", effectiveTo: null,
            note: "Owner-approved separate shared teams fixture",
          });
        }
      }
      const bad = {
        product: "serving" as const, objectType: "ServiceType", externalId: "111",
        ministry: "upstreet", measure: "accepted", scope: "kids-checkin",
        effectiveFrom: "2026-11-01", effectiveTo: null, note: "Must remain separate",
      };
      await expect(repo.createMinistryMapping(admin, bad)).rejects.toMatchObject({ status: 400 });
      await expect(repo.createMinistryMapping(admin, {
        ...bad, ministry: "shared-teams", scope: "all",
      })).rejects.toMatchObject({ status: 400 });
      await expect(repo.createMinistryMapping(admin, {
        ...bad, ministry: "shared-teams", measure: "attendance",
      })).rejects.toMatchObject({ status: 400 });
      const childBefore = await repo.readMinistryData(admin, "upstreet", "2026-11-08", "2026-11-08");
      await repo.publishMinistryData(admin, { product: "serving", start: "2026-11-08", end: "2026-11-08" });
      for (const actor of [admin, staff, leadership]) {
        const result = await repo.readMinistryData(actor, "shared-teams", "2026-11-08", "2026-11-08");
        expect(result.metrics).toHaveLength(6);
        expect(result.metrics.every(row => row.quality === "complete")).toBe(true);
        expect(result.metrics.find(row => row.scope === "guest-services" && row.measure === "accepted")?.value).toBe(0);
        expect(result.kpis.map(row => row.key)).toEqual(["scheduled", "accepted"]);
        expect(JSON.stringify(result)).not.toMatch(/543219999|sourceRelationships|team_members/);
        expect(JSON.stringify(result.metrics)).not.toMatch(/PlanPerson/);
        expect((await repo.readMinistryData(actor, "upstreet", "2026-11-08", "2026-11-08")).metrics).toEqual(childBefore.metrics);
        await expect(repo.ministryDataAdmin(staff)).rejects.toMatchObject({ status: 403 });
      }
    });
    it("publishes separate Fuel campaigns without merging General Giving or exposing donor identifiers", async () => {
      for (const year of [2023, 2024, 2026, 2027]) {
        await seedGivingSource({
          type: "Fund", id: String(year), attributes: { name: `Fuel ${year}` }, relationships: {},
        }, "/giving/v2/funds");
        await repo.createMinistryMapping(admin, {
          product: "giving", objectType: "Fund", externalId: String(year),
          ministry: "giving", measure: "fund_giving", scope: `fuel-${year}`,
          effectiveFrom: "2013-01-01", effectiveTo: null, enabled: true,
          note: "Synthetic separate campaign fixture", supersedesId: null,
        });
      }
      const input = {
        product: "giving" as const, objectType: "Fund", externalId: "2023",
        ministry: "giving", measure: "fund_giving", scope: "fuel",
        effectiveFrom: "2013-01-01", effectiveTo: null, enabled: true,
        note: "Must not merge campaigns", supersedesId: null,
      };
      await expect(repo.createMinistryMapping(admin, input)).rejects.toMatchObject({ status: 400 });
      await expect(repo.createMinistryMapping(admin, {
        ...input, scope: "fuel-2025",
      })).rejects.toMatchObject({ status: 400 });
      await expect(repo.createMinistryMapping(admin, {
        ...input, scope: "fuel-2023", measure: "refund_total",
      })).rejects.toMatchObject({ status: 400 });
      await seedGivingSource({
        type: "Donation", id: "1019999",
        attributes: {
          amount_cents: 3000, amount_currency: "USD",
          received_at: "2026-11-08T15:00:00Z",
          payment_status: "succeeded", refunded: false,
        },
        relationships: { person: { data: null }, recurring_donation: { data: null } },
      }, "/giving/v2/donations");
      for (const [year, amount] of [[2023, 1000], [2027, 2000]]) {
        await seedGivingSource({
          type: "Designation", id: `designation-fuel-${year}`,
          attributes: { amount_cents: amount, amount_currency: "USD" },
          relationships: { fund: { data: { type: "Fund", id: String(year) } } },
        }, "/giving/v2/donations/1019999/designations");
      }
      await publish();
      for (const actor of [admin, staff, leadership]) {
        const workspace = await repo.readMinistryData(actor, "giving", "2026-11-08", "2026-11-08");
        const campaigns = workspace.metrics.filter(row => row.measure === "fund_giving");
        expect(campaigns).toEqual(expect.arrayContaining([
          expect.objectContaining({ scope: "fuel-2023", value: 1000, quality: "complete" }),
          expect.objectContaining({ scope: "fuel-2027", value: 2000, quality: "complete" }),
          expect.objectContaining({ scope: "fuel-2024", value: 0, quality: "complete" }),
          expect.objectContaining({ scope: "fuel-2026", value: 0, quality: "complete" }),
        ]));
        expect(campaigns.some(row => row.scope === "fuel")).toBe(false);
        expect(workspace.metrics.find(row => row.measure === "giving_total")?.value).toBe(12500);
        expect(workspace.metrics.find(row => row.measure === "all_fund_giving")?.value).toBe(15500);
        expect(JSON.stringify(workspace)).not.toMatch(/1019999|887766554433|personId|recurringId/);
      }
    });
    it("publishes exact cents, reuses replay and safely exposes the same totals to every role", async () => {
      const first = await publish(),
        second = await publish();
      expect(first.reused).toBe(false);
      expect(second).toMatchObject({ reused: true, publicationId: first.publicationId });
      for (const actor of [admin, staff, leadership]) {
        const result = await repo.readMinistryData(actor, "giving", "2026-11-08", "2026-11-08");
        expect(result.metrics.find((m) => m.measure === "giving_total")).toMatchObject({
          value: 12500,
          unit: "USD_minor",
          quality: "complete",
        });
        expect(JSON.stringify(result)).not.toMatch(
          /887766554433|998877665544|personId|recurringId|token/,
        );
      }
      const tx = await repo.givingTransactions(admin, 1);
      expect(tx.transactions.find((t) => t.id === "998877665544")).toMatchObject({
        personId: "887766554433",
        amountMinor: 12500,
      });
      await expect(repo.givingTransactions(staff, 1)).rejects.toMatchObject({ status: 403 });
    });
    it("publishes complete Giving backfill through a newer current scan's narrower coverage window", async () => {
      const currentRunId = randomUUID();
      await c.query(
        `INSERT INTO pco_sync_runs(id,account_ref,product,mode,status,queue,started_by,started_at,finished_at,coverage_start,coverage_end)
        VALUES($1,$2,'giving','current','complete','[]',$3,now()+interval '2 seconds',now(),'2026-11-01',NULL)`,
        [currentRunId, account, admin.userId],
      );
      const olderDonation: SourceEntity = {
        type: "Donation",
        id: "1010001",
        attributes: {
          amount_cents: 6000,
          amount_currency: "USD",
          received_at: "2026-10-25T15:00:00Z",
          payment_status: "succeeded",
          refunded: false,
        },
        relationships: {
          person: { data: null },
          recurring_donation: { data: null },
        },
      };
      const boundaryDonation: SourceEntity = {
        ...olderDonation,
        id: "1010002",
        attributes: {
          ...olderDonation.attributes,
          amount_cents: 2500,
          received_at: "2026-11-01T15:00:00Z",
        },
      };
      for (const donation of [olderDonation, boundaryDonation]) {
        const rawId = randomUUID();
        await c.query(
          `INSERT INTO raw_source_records(id,provider,account_ref,object_type,external_id,payload_json,payload_hash)
          VALUES($1,'planning_center',$2,'giving:Donation',$3,$4,$5)`,
          [
            rawId,
            account,
            donation.id,
            JSON.stringify(donation),
            digest(JSON.stringify(donation)),
          ],
        );
        await c.query(
          `INSERT INTO pco_source_entities(account_ref,product,object_type,external_id,raw_id,sync_run_id,observed_run_id,normalized)
          VALUES($1,'giving','Donation',$2,$3,$4,$4,$5)`,
          [
            account,
            donation.id,
            rawId,
            runId,
            JSON.stringify(normalized(donation, "/giving/v2/donations")),
          ],
        );
        await seedGeneralDesignation(donation);
      }

      const publication = await repo.publishMinistryData(admin, {
        product: "giving",
        start: "2026-10-25",
        end: "2026-11-08",
      });
      const publishedTotals = await c.query<{
        week: string;
        value: string | null;
        quality: string;
      }>(
        `SELECT week::text,value::text,quality FROM ministry_metric_values
        WHERE publication_id=$1 AND measure='giving_total' ORDER BY week`,
        [publication.publicationId],
      );
      expect(publishedTotals.rows).toEqual([
        { week: "2026-10-25", value: "6000", quality: "complete" },
        { week: "2026-11-01", value: "2500", quality: "complete" },
        { week: "2026-11-08", value: "12500", quality: "complete" },
      ]);
    });
    it("keeps other funds out of the main General Giving trend for every authorized role", async () => {
      const gift: SourceEntity = {
        type: "Donation", id: "1019999",
        attributes: {
          amount_cents: 7500, amount_currency: "USD",
          received_at: "2026-11-08T15:00:00Z",
          payment_status: "succeeded", refunded: false,
        },
        relationships: { person: { data: null }, recurring_donation: { data: null } },
      };
      await seedGivingSource(gift, "/giving/v2/donations");
      await seedGivingSource({
        type: "Designation", id: "designation-other-fund",
        attributes: { amount_cents: 7500, amount_currency: "USD" },
        relationships: { fund: { data: { type: "Fund", id: "202" } } },
      }, "/giving/v2/donations/1019999/designations");
      await publish();
      for (const actor of [admin, staff, leadership]) {
        const workspace = await repo.readMinistryData(actor, "giving", "2026-11-08", "2026-11-08");
        expect(workspace.metrics.find((row) => row.measure === "giving_total"))
          .toMatchObject({ title: "General Giving", value: 12500, quality: "complete" });
        expect(workspace.metrics.find((row) => row.measure === "all_fund_giving"))
          .toMatchObject({ title: "Received giving (all funds)", value: 20000, quality: "complete" });
        expect(JSON.stringify(workspace)).not.toMatch(/1019999|887766554433|personId/);
      }
    });
    it("audits Check-In include decisions and applies them on the next publication without exposing person data", async () => {
      const checkInRunId = randomUUID();
      const checkInId = `test-checkin-${randomUUID()}`;
      const knownCheckInId = `test-checkin-${randomUUID()}`;
      const knownPersonId = `test-person-${randomUUID()}`;
      const periodId = `test-period-${randomUUID()}`;
      const timeId = `test-time-${randomUUID()}`;
      const eventId = `test-event-${randomUUID()}`;
      const locationId = `test-location-${randomUUID()}`;
      await c.query(
        `INSERT INTO pco_sync_runs(id,account_ref,product,mode,status,queue,started_by,started_at,finished_at)
        VALUES($1,$2,'check_ins','incremental','complete','[]',$3,now()+interval '2 seconds',now())`,
        [checkInRunId, account, admin.userId],
      );
      const rows: SourceEntity[] = [
        {
          type: "CheckIn",
          id: checkInId,
          attributes: { kind: "Guest" },
          relationships: {
            person: { data: null },
            event_period: { data: { type: "EventPeriod", id: periodId } },
            event_times: { data: [{ type: "EventTime", id: timeId }] },
            locations: { data: [{ type: "Location", id: locationId }] },
          },
        },
        {
          type: "CheckIn",
          id: knownCheckInId,
          attributes: { kind: "Regular" },
          relationships: {
            person: { data: { type: "Person", id: knownPersonId } },
            event_period: { data: { type: "EventPeriod", id: periodId } },
            event_times: { data: [{ type: "EventTime", id: timeId }] },
            locations: { data: [{ type: "Location", id: locationId }] },
          },
        },
        {
          type: "Person",
          id: knownPersonId,
          attributes: { grade: "Kindergarten" },
          relationships: {},
        },
        {
          type: "EventPeriod",
          id: periodId,
          attributes: { starts_at: "2026-11-08T15:00:00Z" },
          relationships: { event: { data: { type: "Event", id: eventId } } },
        },
        {
          type: "EventTime",
          id: timeId,
          attributes: { starts_at: "2026-11-08T15:00:00Z" },
          relationships: { event: { data: { type: "Event", id: eventId } } },
        },
      ];
      for (const entity of rows) {
        const rawId = randomUUID();
        await c.query(
          `INSERT INTO raw_source_records(id,provider,account_ref,object_type,external_id,payload_json,payload_hash)
          VALUES($1,'planning_center',$2,$3,$4,$5,$6)`,
          [
            rawId,
            account,
            `check_ins:${entity.type}`,
            entity.id,
            JSON.stringify(entity),
            digest(JSON.stringify(entity)),
          ],
        );
        await c.query(
          `INSERT INTO pco_source_entities(account_ref,product,object_type,external_id,raw_id,sync_run_id,observed_run_id,normalized)
          VALUES($1,'check_ins',$2,$3,$4,$5,$5,$6)`,
          [
            account,
            entity.type,
            entity.id,
            rawId,
            checkInRunId,
            JSON.stringify(normalized(entity, `/check-ins/v2/${entity.type}`)),
          ],
        );
      }
      await c.query(
        `INSERT INTO ministry_source_mappings(product,object_type,external_id,account_ref,ministry,measure,scope,effective_from,note,created_by)
        VALUES('check_ins','Event',$2,$1,'upstreet','attendance','service-1','2022-01-01','Synthetic Check-In mapping',$3)`,
        [account, eventId, admin.userId],
      );

      const review = await repo.getCheckInReview(admin, 1, "2026-11-08");
      expect(review).toMatchObject({ unresolved: 1, total: 1 });
      expect(review.items[0]).toMatchObject({
        checkInId,
        serviceDate: "2026-11-08",
        eventId,
        locationIds: [locationId],
        issueReasons: ["missing_person_profile"],
        canInclude: true,
      });
      expect(JSON.stringify(review)).not.toContain("personId");
      const pending = await repo.publishMinistryData(admin, {
        product: "check_ins",
        start: "2026-11-08",
        end: "2026-11-08",
      });
      expect(pending.issues).toContain("unresolved_checkins_pending:1");
      expect(await loadCheckInReviewDates(c, account)).toContain("2026-11-08");
      const partialWorkspace = await repo.readMinistryData(
        staff,
        "upstreet",
        "2026-11-08",
        "2026-11-08",
      );
      expect(
        partialWorkspace.metrics.find((metric) => metric.measure === "attendance"),
      ).toMatchObject({ value: 1, quality: "partial" });
      expect(JSON.stringify(partialWorkspace)).not.toContain(checkInId);

      await expect(repo.resolveCheckIn(admin, checkInId, "include")).resolves.toEqual({
        checkInId,
        action: "include",
      });
      const resolution = (
        await c.query(
          "SELECT action,target_type,target_id FROM audit_events WHERE target_id=$1 ORDER BY timestamp DESC LIMIT 1",
          [`${account}:${checkInId}`],
        )
      ).rows[0];
      expect(resolution).toMatchObject({
        action: "ministry.checkin_include",
        target_type: "pco_checkin_resolution",
        target_id: `${account}:${checkInId}`,
      });
      expect((await repo.getCheckInReview(admin, 1, "2026-11-08")).items[0].resolution).toBe("include");
      expect(await loadCheckInReviewDates(c, account)).not.toContain("2026-11-08");

      const published = await repo.publishMinistryData(admin, {
        product: "check_ins",
        start: "2026-11-08",
        end: "2026-11-08",
      });
      expect(published.reused).toBe(false);
      const workspace = await repo.readMinistryData(staff, "upstreet", "2026-11-08", "2026-11-08");
      expect(workspace.metrics.find((metric) => metric.measure === "attendance")).toMatchObject({
        value: 2,
        quality: "complete",
      });
    });
    it("discovers Sunday exceptions with sorted linkage, earliest service dates and resolved-record exclusion", async () => {
      const checkInRun = randomUUID();
      await c.query(
        `INSERT INTO pco_sync_runs(id,account_ref,product,mode,status,queue,started_by,finished_at)
         VALUES($1,$2,'check_ins','current','complete','[]',$3,now())`,
        [checkInRun, account, admin.userId],
      );
      const context = (type: string, id: string, starts_at: string): SourceEntity => ({
        type, id, attributes: { starts_at },
        relationships: { event: { data: { type: "Event", id: "event" } } },
      });
      const linked = (type: string, ids: string[]) => ({
        data: ids.map((id) => ({ type, id })),
      });
      const checkIn = (id: string, person: string | null, period: string, times: string[], rooms: string[]): SourceEntity => ({
        type: "CheckIn", id, attributes: { kind: "Regular" },
        relationships: {
          person: { data: person ? { type: "Person", id: person } : null },
          event_period: { data: { type: "EventPeriod", id: period } },
          event_times: linked("EventTime", times),
          locations: linked("Location", rooms),
        },
      });
      const rows = [
        context("EventPeriod", "sunday", "2026-11-08T16:00:00Z"),
        context("EventPeriod", "saturday", "2026-11-07T16:00:00Z"),
        context("EventTime", "time-now", "2026-11-08T16:00:00Z"),
        context("EventTime", "time-early", "2026-11-01T16:00:00Z"),
        checkIn("20", "person-1", "sunday", ["time-now", "time-early"], ["room-a", "room-b"]),
        checkIn("21", "person-1", "sunday", ["time-early", "time-now"], ["room-b", "room-a"]),
        checkIn("30", null, "sunday", ["time-now"], []),
        checkIn("40", null, "saturday", [], []),
        checkIn("50", null, "missing-period", [], []),
        checkIn("60", "person-2", "sunday", ["time-now"], []),
      ];
      for (const row of rows)
        await seedSource(row, "/check-ins/v2/test", "check_ins", checkInRun);
      expect(await loadCheckInReviewDates(c, account)).toEqual([
        "2026-11-08", "2026-11-01", null,
      ]);
      expect(await loadCheckInReviewDates(c, `${account}-other`)).toEqual([]);
      await repo.resolveCheckIn(admin, "21", "exclude");
      expect(await loadCheckInReviewDates(c, account)).toEqual(["2026-11-08", null]);
      await repo.resolveCheckIn(admin, "30", "include");
      expect(await loadCheckInReviewDates(c, account)).toEqual([null]);
    });
    it("publishes a Friday–Sunday Check-In window with the latest Groups snapshot without publishing group totals", async () => {
      // The bounded loader intentionally includes earlier observed Check-Ins.
      // Isolate this fixture's organization within the rollback transaction so
      // the test cannot read the development organization's staged attendance.
      account = `publication-fixture-${randomUUID()}`;
      await c.query(
        "UPDATE pco_connections SET account_ref=$1 WHERE id='planning_center'",
        [account],
      );
      const groupsRunId = randomUUID();
      const checkInRunId = randomUUID();
      const groupId = `test-group-${randomUUID()}`;
      const membershipId = `test-membership-${randomUUID()}`;
      const personId = `test-person-${randomUUID()}`;
      const eventId = `test-event-${randomUUID()}`;
      const eventTimeId = `test-event-time-${randomUUID()}`;
      const periodId = `test-period-${randomUUID()}`;
      const checkInId = `test-checkin-${randomUUID()}`;
      await c.query(
        `INSERT INTO pco_sync_runs(id,account_ref,product,mode,status,queue,started_by,started_at,finished_at)
        VALUES($1,$2,'groups','current','complete','[]',$3,now()+interval '4 seconds','2026-11-10T12:00:00Z')`,
        [groupsRunId, account, admin.userId],
      );
      await c.query(
        `INSERT INTO pco_sync_runs(id,account_ref,product,mode,status,queue,started_by,started_at,finished_at,coverage_start,coverage_end)
        VALUES($1,$2,'check_ins','incremental','complete','[]',$3,now()+interval '5 seconds','2026-11-10T12:01:00Z','2026-11-06','2026-11-08')`,
        [checkInRunId, account, admin.userId],
      );

      const staged: { product: string; runId: string; entity: SourceEntity; path: string }[] = [
        {
          product: "groups",
          runId: groupsRunId,
          entity: { type: "Group", id: groupId, attributes: { archived_at: null } },
          path: "/groups/v2/groups",
        },
        {
          product: "groups",
          runId: groupsRunId,
          entity: {
            type: "Membership",
            id: membershipId,
            attributes: { joined_at: "2026-01-01T00:00:00Z", role: "member" },
            relationships: {
              group: { data: { type: "Group", id: groupId } },
              person: { data: { type: "Person", id: personId } },
            },
          },
          path: `/groups/v2/groups/${groupId}/memberships`,
        },
        {
          product: "check_ins",
          runId: checkInRunId,
          entity: {
            type: "Event",
            id: eventId,
            attributes: { name: "Synthetic student service" },
          },
          path: "/check-ins/v2/events",
        },
        {
          product: "check_ins",
          runId: checkInRunId,
          entity: {
            type: "EventPeriod",
            id: periodId,
            attributes: { starts_at: "2026-11-08T15:00:00Z" },
            relationships: { event: { data: { type: "Event", id: eventId } } },
          },
          path: "/check-ins/v2/event_periods",
        },
        {
          product: "check_ins",
          runId: checkInRunId,
          entity: {
            type: "EventTime",
            id: eventTimeId,
            attributes: { starts_at: "2026-11-08T15:00:00Z" },
            relationships: { event: { data: { type: "Event", id: eventId } } },
          },
          path: "/check-ins/v2/event_times",
        },
        {
          product: "check_ins",
          runId: checkInRunId,
          entity: {
            type: "CheckIn",
            id: checkInId,
            attributes: { kind: "Guest" },
            relationships: {
              person: { data: { type: "Person", id: personId } },
              event_period: { data: { type: "EventPeriod", id: periodId } },
              event_times: { data: [{ type: "EventTime", id: eventTimeId }] },
              locations: { data: [] },
            },
          },
          path: "/check-ins/v2/check_ins",
        },
      ];
      for (const { product, runId: sourceRunId, entity, path } of staged) {
        const rawId = randomUUID();
        await c.query(
          `INSERT INTO raw_source_records(id,provider,account_ref,object_type,external_id,payload_json,payload_hash)
          VALUES($1,'planning_center',$2,$3,$4,$5,$6)`,
          [
            rawId,
            account,
            `${product}:${entity.type}`,
            entity.id,
            JSON.stringify(entity),
            digest(JSON.stringify(entity)),
          ],
        );
        await c.query(
          `INSERT INTO pco_source_entities(account_ref,product,object_type,external_id,raw_id,sync_run_id,observed_run_id,normalized)
          VALUES($1,$2,$3,$4,$5,$6,$6,$7)`,
          [
            account,
            product,
            entity.type,
            entity.id,
            rawId,
            sourceRunId,
            JSON.stringify(normalized(entity, path)),
          ],
        );
      }
      await c.query(
        `INSERT INTO ministry_source_mappings(product,object_type,external_id,account_ref,ministry,measure,scope,effective_from,note,created_by)
        VALUES
          ('check_ins','EventTime',$2,$1,'transit','service_session','service-1','2026-01-01','Synthetic service-time route',$3),
          ('groups','Group',$4,$1,'transit','student_group_classification','all','2026-01-01','Synthetic student ministry',$3)`,
        [account, eventTimeId, admin.userId, groupId],
      );

      await repo.publishMinistryData(admin, {
        product: "check_ins",
        start: "2026-11-08",
        end: "2026-11-08",
      });
      const workspace = await repo.readMinistryData(admin, "transit", "2026-11-08", "2026-11-08");
      expect(
        workspace.metrics.find(
          (metric) => metric.measure === "attendance" && metric.scope === "service-1",
        ),
      ).toMatchObject({ value: 1, quality: "complete" });
      expect(workspace.metrics.some((metric) => metric.measure === "group_attendance")).toBe(false);
      expect(JSON.stringify(workspace)).not.toContain(personId);
      expect(JSON.stringify(workspace)).not.toContain(checkInId);
      expect(JSON.stringify(workspace)).not.toContain(groupId);
    });
    it("publishes historical Check-Ins only when a completed tracked history is staged", async () => {
      account = `publication-fixture-${randomUUID()}`;
      await c.query(
        "UPDATE pco_connections SET account_ref=$1 WHERE id='planning_center'",
        [account],
      );
      const backfillRunId = randomUUID();
      const historyRunId = randomUUID();
      const eventId = `test-event-${randomUUID()}`;
      const eventTimeId = `test-event-time-${randomUUID()}`;
      const periodId = `test-period-${randomUUID()}`;
      const checkInId = `test-checkin-${randomUUID()}`;
      const personId = `test-person-${randomUUID()}`;
      await c.query(
        `INSERT INTO pco_sync_runs
         (id,account_ref,product,mode,status,queue,started_by,started_at,finished_at,lifecycle_version)
         VALUES($1,$2,'check_ins','backfill','complete','[]',$3,now()-interval '4 seconds',
           now()-interval '3 seconds',0)`,
        [backfillRunId, account, admin.userId],
      );
      await c.query(
        `INSERT INTO pco_sync_runs
         (id,account_ref,product,mode,status,queue,started_by,started_at,finished_at,
          coverage_start,coverage_end,lifecycle_version)
         VALUES($1,$2,'check_ins','incremental','complete','[]',$3,now()+interval '1 second',
           now()+interval '2 seconds','2026-11-06','2026-11-08',1)`,
        [historyRunId, account, admin.userId],
      );

      const eventTime = "2022-04-03T21:30:00Z";
      const sources: { entity: SourceEntity; path: string }[] = [
        {
          entity: {
            type: "Event",
            id: eventId,
            attributes: { name: "Synthetic historical service" },
          },
          path: "/check-ins/v2/events",
        },
        {
          entity: {
            type: "EventPeriod",
            id: periodId,
            attributes: { starts_at: eventTime },
            relationships: { event: { data: { type: "Event", id: eventId } } },
          },
          path: "/check-ins/v2/event_periods",
        },
        {
          entity: {
            type: "EventTime",
            id: eventTimeId,
            attributes: { starts_at: eventTime },
            relationships: { event: { data: { type: "Event", id: eventId } } },
          },
          path: "/check-ins/v2/event_times",
        },
        {
          entity: {
            type: "Person",
            id: personId,
            attributes: { first_name: "Test", last_name: "Student" },
          },
          path: `/check-ins/v2/people/${personId}`,
        },
        {
          entity: {
            type: "CheckIn",
            id: checkInId,
            attributes: { kind: "Regular" },
            relationships: {
              person: { data: { type: "Person", id: personId } },
              event_period: { data: { type: "EventPeriod", id: periodId } },
              event_times: { data: [{ type: "EventTime", id: eventTimeId }] },
              locations: { data: [] },
            },
          },
          path: "/check-ins/v2/check_ins",
        },
      ];
      for (const { entity, path } of sources)
        await seedSource(entity, path, "check_ins", historyRunId);
      await c.query(
        `INSERT INTO ministry_source_mappings
         (account_ref,product,object_type,external_id,ministry,measure,scope,effective_from,note,created_by)
         VALUES($1,'check_ins','EventTime',$2,'insideout','service_session','service-3',
           '2022-04-03','Synthetic historical service-time route',$3)`,
        [account, eventTimeId, admin.userId],
      );

      const publication = await repo.publishMinistryData(admin, {
        product: "check_ins",
        start: "2022-04-03",
        end: "2022-04-03",
      });
      const workspace = await repo.readMinistryData(
        admin,
        "insideout",
        "2022-04-03",
        "2022-04-03",
      );
      expect(publication.reused).toBe(false);
      expect(
        workspace.metrics.find(
          (metric) => metric.measure === "attendance" && metric.scope === "service-3",
        ),
      ).toMatchObject({ value: 1 });
    });
    it("invalidates a prior publication after mapping interpretation changes without rewriting it", async () => {
      const publication = await publish();
      await c.query("SELECT set_config('np.role','admin',true)");
      await c.query(
        `INSERT INTO ministry_source_mappings(product,object_type,external_id,account_ref,ministry,measure,scope,effective_from,note,created_by)
      VALUES('giving','Fund','101',$1,'giving','fund_giving','strategic','2026-01-01','Synthetic mapping revision',$2)`,
        [account, admin.userId],
      );
      const result = await repo.readMinistryData(staff, "giving", "2026-11-08", "2026-11-08");
      expect(result.metrics.find((m) => m.measure === "giving_total")).toMatchObject({
        value: null,
        quality: "invalidated",
      });
      await c.query("SELECT set_config('np.role','admin',true)");
      expect(
        (
          await c.query(
            "SELECT value::int FROM ministry_metric_values WHERE publication_id=$1 AND measure='giving_total'",
            [publication.publicationId],
          )
        ).rows[0].value,
      ).toBe(12500);
    });
    it("denies nonowner raw/evidence access but permits safe aggregate rows and boolean validity", async () => {
      const publication = await publish();
      const role = `ministry_rls_${randomUUID().replaceAll("-", "")}`;
      await c.query(`CREATE ROLE "${role}" NOLOGIN`);
      await c.query(`GRANT USAGE ON SCHEMA public TO "${role}"`);
      await c.query(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO "${role}"`);
      await c.query(`SET LOCAL ROLE "${role}"`);
      await c.query("SELECT set_config('np.role','staff',true),set_config('np.user_id',$1,true)", [
        staff.userId,
      ]);
      expect(
        (
          await c.query("SELECT * FROM ministry_publication_evidence WHERE publication_id=$1", [
            publication.publicationId,
          ])
        ).rowCount,
      ).toBe(0);
      expect(
        (
          await c.query(
            "SELECT * FROM pco_source_entities WHERE account_ref=$1 AND external_id='998877665544'",
            [account],
          )
        ).rowCount,
      ).toBe(0);
      expect(
        (
          await c.query(
            "SELECT value::int FROM ministry_metric_values WHERE publication_id=$1 AND measure='giving_total'",
            [publication.publicationId],
          )
        ).rows[0].value,
      ).toBe(12500);
      expect(
        (
          await c.query("SELECT np_ministry_publication_valid($1) AS valid", [
            publication.publicationId,
          ])
        ).rows[0].valid,
      ).toBe(true);
      expect((await c.query("SELECT current_setting('np.role') AS role")).rows[0].role).toBe(
        "staff",
      );
      await c.query("RESET ROLE");
    });
    it("preserves immutable publication/evidence and refuses incomplete source runs", async () => {
      const publication = await publish();
      for (const table of [
        "ministry_publications",
        "ministry_metric_values",
        "ministry_publication_evidence",
      ]) {
        await c.query("SAVEPOINT immutable_check");
        await expect(
          c.query(
            `DELETE FROM ${table} WHERE ${table === "ministry_publications" ? "id" : "publication_id"}=$1`,
            [publication.publicationId],
          ),
        ).rejects.toThrow(/immutable/);
        await c.query("ROLLBACK TO SAVEPOINT immutable_check");
      }
      await c.query("UPDATE pco_sync_runs SET status='failed' WHERE id=$1", [runId]);
      await expect(publish()).rejects.toMatchObject({ status: 409 });
    });
    it("persists editable formula versions, rejects stale edits and invalidates old Giving figures", async () => {
      const policies = await import("../artifacts/api-server/src/lib/giving-policy");
      const original = await policies.readGivingPolicy(admin);
      const publication = await publish();
      const input = {
        minimumGifts: original.minimumGifts === 24 ? 4 : original.minimumGifts + 1,
        toleranceDays: original.toleranceDays,
        missedExpected: original.missedExpected,
        grouping: original.grouping,
        cadences: original.cadences,
        note: "Synthetic rollback-only formula edit",
        previousId: original.id,
      };
      const saved = await policies.saveGivingPolicy(admin, input);
      expect(saved.id).not.toBe(original.id);
      expect(await policies.readGivingPolicy(admin)).toMatchObject({
        id: saved.id,
        minimumGifts: input.minimumGifts,
        origin: "admin_version",
      });
      await expect(policies.saveGivingPolicy(admin, input)).rejects.toMatchObject({ status: 409 });
      await expect(
        policies.saveGivingPolicy(staff, { ...input, previousId: saved.id }),
      ).rejects.toMatchObject({ status: 403 });
      const publicData = await repo.readMinistryData(staff, "giving", "2026-11-08", "2026-11-08");
      expect(publicData.metrics.find((m) => m.measure === "giving_total")).toMatchObject({
        value: null,
        quality: "invalidated",
      });
      await c.query("SELECT set_config('np.role','admin',true)");
      expect(
        (
          await c.query(
            "SELECT evidence->>'givingPolicyId' AS policy FROM ministry_publication_evidence WHERE publication_id=$1",
            [publication.publicationId],
          )
        ).rows[0].policy,
      ).toBe(original.id);
      const health = await policies.givingHealth(admin, 1);
      expect(health.units).toEqual([]);
      expect(health.issues.join(" ")).toMatch(/changed/);
    });
    it("imports accepted workbook dollars, then keeps partial PCO authoritative over that overlap", async () => {
      const batchId = randomUUID(),
        mappingId = randomUUID(),
        sha = digest(batchId);
      await c.query("SELECT set_config('np.role','admin',true)");
      await c.query(
        `INSERT INTO import_batches(id,sha256,filename,snapshot_date,object_path,catalog,created_by)
      VALUES($1,$2,'Synthetic rollback-only Giving.xlsx','2026-11-10','/synthetic/giving','{}',$3)`,
        [batchId, sha, admin.userId],
      );
      await c.query(
        `INSERT INTO workbook_source_authorities(batch_id,sha256,basis,origin)
      VALUES($1,$2,'Synthetic rollback-only accepted source','owner_instruction')`,
        [batchId, sha],
      );
      await c.query(
        `INSERT INTO import_mappings(id,batch_id,definition,status,review_note,reviewed_by)
      VALUES($1,$2,$3,'draft',NULL,NULL)`,
        [
          mappingId,
          batchId,
          JSON.stringify({
            sheet: "Giving",
            valueColumn: "B",
            dateColumn: "A",
            startRow: 2,
            endRow: 2,
            target: "giving_total",
            ministry: "giving",
            unit: "USD",
          }),
        ],
      );
      await c.query(
        `UPDATE import_mappings SET status='approved',review_note='Synthetic rollback-only source semantics',reviewed_by=$2 WHERE id=$1`,
        [mappingId, admin.userId],
      );
      await c.query(
        "INSERT INTO import_staged_rows(mapping_id,source_row,data) VALUES($1,'2',$2)",
        [
          mappingId,
          JSON.stringify({
            sundayDate: "2026-11-08",
            value: 123.45,
            calculationStatus: "cached_unverified",
            flags: ["external_reference"],
            coordinate: "B2",
            dateCoordinate: "A2",
          }),
        ],
      );
      const input = {
        batchId,
        mappingId,
        ministry: "giving",
        measure: "giving_total",
        scope: "all",
        year: null,
      };
      const imported = await repo.importMinistryHistory(admin, input);
      expect(imported).toMatchObject({ values: 1, reused: false });
      expect(await repo.importMinistryHistory(admin, input)).toMatchObject({
        publicationId: imported.publicationId,
        reused: true,
      });
      let workspace = await repo.readMinistryData(staff, "giving", "2026-11-08", "2026-11-08");
      expect(workspace.metrics.find((m) => m.measure === "giving_total")).toMatchObject({
        value: 12345,
        unit: "USD_minor",
        source: null,
        sourceAsOf: null,
        definitionVersion: null,
        flags: [],
        quality: "complete",
      });
      expect(
        workspace.comparisons.every(
          (comparison) => comparison.sourceAsOf === null && comparison.priorSourceAsOf === null,
        ),
      ).toBe(true);
      expect(
        workspace.charts.every((series) =>
          series.points.every((point) => point.sourceAsOf === null && point.priorSourceAsOf === null),
        ),
      ).toBe(true);
      expect(JSON.stringify(workspace).toLowerCase()).not.toContain("workbook");
      expect(
        (
          await repo.readMinistryData(admin, "giving", "2026-11-08", "2026-11-08")
        ).metrics.find((m) => m.measure === "giving_total"),
      ).toMatchObject({ source: "workbook", sourceAsOf: expect.any(String) });
      await publish();
      workspace = await repo.readMinistryData(staff, "giving", "2026-11-08", "2026-11-08");
      expect(workspace.metrics.find((m) => m.measure === "giving_total")).toMatchObject({
        value: 12500,
        source: null,
      });
      expect(
        (
          await repo.readMinistryData(admin, "giving", "2026-11-08", "2026-11-08")
        ).metrics.find((m) => m.measure === "giving_total"),
      ).toMatchObject({ source: "pco", sourceAsOf: expect.any(String) });

      const partialRunId = randomUUID();
      await c.query(
        `INSERT INTO pco_sync_runs(id,account_ref,product,mode,status,queue,started_by,started_at,finished_at)
         VALUES($1,$2,'giving','current','complete','[]',$3,now()+interval '2 seconds',now()+interval '3 seconds')`,
        [partialRunId, account, admin.userId],
      );
      await seedGivingSource(
        {
          type: "Donation",
          id: "998877665545",
          attributes: {
            amount_cents: 5000,
            amount_currency: "USD",
            received_at: "2026-11-08T16:00:00Z",
            payment_status: "succeeded",
            refunded: false,
          },
          relationships: {
            person: { data: { type: "Person", id: "887766554434" } },
            recurring_donation: { data: null },
          },
        },
        "/giving/v2/donations",
        partialRunId,
      );
      await publish();
      workspace = await repo.readMinistryData(staff, "giving", "2026-11-08", "2026-11-08");
      expect(workspace.metrics.find((m) => m.measure === "giving_total")).toMatchObject({
        value: null,
        source: null,
        sourceAsOf: null,
        quality: "partial",
      });
    });
    it("uses compatible workbook gaps but preserves an observed PCO zero and corrected PCO publication", async () => {
      const date = "2026-11-15";
      const batchId = randomUUID();
      const mappingId = randomUUID();
      const sha = digest(batchId);
      const otherFundId = randomUUID().replace(/\D/g, "");
      const otherFundGiftId = randomUUID().replace(/\D/g, "");
      await c.query("SELECT set_config('np.role','admin',true)");
      await c.query(
        `INSERT INTO import_batches(id,sha256,filename,snapshot_date,object_path,catalog,created_by)
         VALUES($1,$2,'Synthetic rollback-only source matrix.xlsx',$3,'/synthetic/source-matrix','{}',$4)`,
        [batchId, sha, date, admin.userId],
      );
      await c.query(
        `INSERT INTO workbook_source_authorities(batch_id,sha256,basis,origin)
         VALUES($1,$2,'Synthetic rollback-only accepted source matrix','owner_instruction')`,
        [batchId, sha],
      );
      await c.query(
        `INSERT INTO import_mappings(id,batch_id,definition,status,review_note,reviewed_by)
         VALUES($1,$2,$3,'approved','Synthetic compatible General Giving rows',$4)`,
        [
          mappingId,
          batchId,
          JSON.stringify({
            sheet: "Historical - Giving",
            valueColumn: "B",
            dateColumn: "A",
            startRow: 2,
            endRow: 3,
            target: "giving_total",
            ministry: "giving",
            unit: "USD",
          }),
          admin.userId,
        ],
      );
      await c.query(
        `INSERT INTO import_staged_rows(mapping_id,source_row,data)
         VALUES($1,'2',$2),($1,'3',$3)`,
        [
          mappingId,
          JSON.stringify({
            sundayDate: "2026-11-01",
            value: 50,
            calculationStatus: "cached_unverified",
            flags: ["external_reference"],
            coordinate: "B2",
            dateCoordinate: "A2",
          }),
          JSON.stringify({
            sundayDate: date,
            value: 123.45,
            calculationStatus: "cached_unverified",
            flags: ["external_reference"],
            coordinate: "B3",
            dateCoordinate: "A3",
          }),
        ],
      );
      const workbook = await repo.importMinistryHistory(admin, {
        batchId,
        mappingId,
        ministry: "giving",
        measure: "giving_total",
        scope: "all",
        year: null,
      });
      expect(workbook.values).toBe(2);

      await seedGivingSource({
        type: "Fund",
        id: otherFundId,
        attributes: { name: "Other fund" },
        relationships: {},
      }, "/giving/v2/funds");
      const otherFundGift: SourceEntity = {
        type: "Donation",
        id: otherFundGiftId,
        attributes: {
          amount_cents: 1000,
          amount_currency: "USD",
          received_at: "2026-11-15T16:00:00Z",
          payment_status: "succeeded",
          refunded: false,
        },
        relationships: { person: { data: null }, recurring_donation: { data: null } },
      };
      await seedGivingSource(otherFundGift, "/giving/v2/donations");
      await seedGivingSource({
        type: "Designation",
        id: `designation-${otherFundGiftId}`,
        attributes: { amount_cents: 1000, amount_currency: "USD" },
        relationships: { fund: { data: { type: "Fund", id: otherFundId } } },
      }, `/giving/v2/donations/${otherFundGiftId}/designations`);

      const observedZero = await repo.publishMinistryData(admin, {
        product: "giving",
        start: date,
        end: date,
      });
      const gap = await repo.readMinistryData(staff, "giving", "2026-11-01", "2026-11-01");
      expect(gap.metrics.find((metric) => metric.measure === "giving_total")).toMatchObject({
        value: 5000,
        quality: "complete",
        source: null,
      });
      const zero = await repo.readMinistryData(admin, "giving", date, date);
      expect(zero.metrics.find((metric) => metric.measure === "giving_total")).toMatchObject({
        value: 0,
        quality: "complete",
        source: "pco",
      });
      const staffZero = await repo.readMinistryData(staff, "giving", date, date);
      expect(staffZero.metrics.find((metric) => metric.measure === "giving_total")).toMatchObject({
        value: 0,
        quality: "complete",
        source: null,
      });

      const storedSources = await c.query(
        `SELECT p.source_kind,v.value::text AS value,v.quality
         FROM ministry_metric_values v
         JOIN ministry_publications p ON p.id=v.publication_id
         WHERE p.id=ANY($1::uuid[]) AND v.measure='giving_total' AND v.week=$2::date
         ORDER BY p.source_kind`,
        [[workbook.publicationId, observedZero.publicationId], date],
      );
      expect(storedSources.rows).toEqual([
        { source_kind: "pco", value: "0", quality: "complete" },
        { source_kind: "workbook", value: "12345", quality: "complete" },
      ]);

      const correctedGift: SourceEntity = {
        type: "Donation",
        id: randomUUID().replace(/\D/g, ""),
        attributes: {
          amount_cents: 2500,
          amount_currency: "USD",
          received_at: "2026-11-15T17:00:00Z",
          payment_status: "succeeded",
          refunded: false,
        },
        relationships: { person: { data: null }, recurring_donation: { data: null } },
      };
      const correctedRunId = randomUUID();
      await c.query(
        `INSERT INTO pco_sync_runs(
           id,account_ref,product,mode,status,queue,started_by,started_at,finished_at,coverage_start,coverage_end
         )
         VALUES($1,$2,'giving','current','complete','[]',$3,now()+interval '4 seconds',
           now()+interval '5 seconds',$4,$4)`,
        [correctedRunId, account, admin.userId, date],
      );
      await seedGivingSource(correctedGift, "/giving/v2/donations", correctedRunId);
      await seedGivingSource({
        type: "Designation",
        id: `designation-${correctedGift.id}`,
        attributes: { amount_cents: 2500, amount_currency: "USD" },
        relationships: { fund: { data: { type: "Fund", id: "101" } } },
      }, `/giving/v2/donations/${correctedGift.id}/designations`, correctedRunId);
      const corrected = await repo.publishMinistryData(admin, {
        product: "giving",
        start: date,
        end: date,
      });
      expect(corrected.reused).toBe(false);
      const correctedWorkspace = await repo.readMinistryData(admin, "giving", date, date);
      expect(correctedWorkspace.metrics.find((metric) => metric.measure === "giving_total")).toMatchObject({
        value: 2500,
        quality: "complete",
        source: "pco",
      });
    });
  },
);
