import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PoolClient } from "pg";
import type { Principal } from "../artifacts/api-server/src/lib/auth";

describe.skipIf(process.env.RUN_DATABASE_TESTS !== "1")(
  "metric health registry on an isolated database",
  () => {
    let client: PoolClient;
    let db: typeof import("../lib/db/src/index");
    let repo: typeof import("../artifacts/api-server/src/lib/metric-health");
    let admin: Principal;
    const readerRole = `metric_health_reader_${randomUUID().replaceAll("-", "")}`;
    const ruleInput = {
      ministry: "connection",
      measure: "group_count",
      scope: "all",
      direction: "higher" as const,
      referenceMode: "previous_week" as const,
      targetValue: null,
      greenThreshold: 12,
      yellowThreshold: 8,
      minimumEvidence: 4,
    };

    beforeAll(async () => {
      db = await import("../lib/db/src/index");
      client = await db.pool.connect();
      await client.query(`CREATE ROLE "${readerRole}" NOLOGIN NOSUPERUSER NOBYPASSRLS`);
      await client.query(`GRANT SELECT ON metric_health_rules TO "${readerRole}"`);
      vi.spyOn(db.pool, "connect").mockImplementation(
        async () =>
          ({
            query: async (sql: string, values?: unknown[]) => {
              if (sql === "BEGIN") return client.query("SAVEPOINT metric_health_operation");
              if (sql === "COMMIT")
                return client.query("RELEASE SAVEPOINT metric_health_operation");
              if (sql === "ROLLBACK") {
                await client.query("ROLLBACK TO SAVEPOINT metric_health_operation");
                return client.query("RELEASE SAVEPOINT metric_health_operation");
              }
              return client.query(sql, values);
            },
            release() {},
          }) as never,
      );
      repo = await import("../artifacts/api-server/src/lib/metric-health");
    });

    beforeEach(async () => {
      await client.query("BEGIN");
      const makeAdmin = async (): Promise<Principal> => {
        const id = randomUUID();
        const email = `${id}@example.invalid`;
        await client.query(
          "INSERT INTO users(id,provider,auth_subject,email,role) VALUES($1,'replit',$2,$3,'admin')",
          [id, id, email],
        );
        return {
          userId: id,
          role: "admin",
          identity: {
            provider: "replit",
            subject: id,
            verifiedEmail: email,
          },
        };
      };
      admin = await makeAdmin();
    });

    afterEach(async () => {
      await client.query("ROLLBACK");
    });

    afterAll(async () => {
      vi.restoreAllMocks();
      if (client) {
        await client.query(`REVOKE SELECT ON metric_health_rules FROM "${readerRole}"`);
        await client.query(`DROP ROLE "${readerRole}"`);
      }
      client?.release();
      await db?.pool.end();
    });

    it("versions drafts, enforces publication immutability and hides drafts from staff", async () => {
      const first = await repo.createMetricHealthRule(admin, ruleInput);
      expect(first).toMatchObject({ version: 1, status: "draft", effectiveFrom: null });
      const published = await repo.publishMetricHealthRule(admin, first.id, {
        effectiveFrom: "2026-11-15",
        note: "Owner-approved test threshold",
      });
      expect(published).toMatchObject({ version: 1, status: "published" });

      const next = await repo.createMetricHealthRuleDraft(admin, published.id);
      expect(next).toMatchObject({ version: 2, status: "draft", ruleKey: published.ruleKey });
      const revised = await repo.updateMetricHealthRule(admin, next.id, {
        ...ruleInput,
        greenThreshold: 15,
        yellowThreshold: 9,
      });
      expect(revised.greenThreshold).toBe(15);
      await repo.publishMetricHealthRule(admin, revised.id, {
        effectiveFrom: "2026-11-22",
        note: "Second owner-approved test version",
      });
      const pendingDraft = await repo.createMetricHealthRuleDraft(admin, revised.id);
      expect(pendingDraft).toMatchObject({ version: 3, status: "draft" });

      await client.query("SELECT set_config('np.role','staff',true)");
      await client.query(`SET LOCAL ROLE "${readerRole}"`);
      const visible = await client.query<{ status: string }>(
        "SELECT status FROM metric_health_rules ORDER BY version",
      );
      expect(visible.rows).toEqual([{ status: "published" }, { status: "published" }]);
      await client.query("RESET ROLE");

      await client.query("SAVEPOINT metric_health_immutable_probe");
      await expect(
        client.query("UPDATE metric_health_rules SET publish_note='edited' WHERE id=$1", [
          first.id,
        ]),
      ).rejects.toThrow(/immutable/);
      await client.query("ROLLBACK TO SAVEPOINT metric_health_immutable_probe");
      await client.query("RELEASE SAVEPOINT metric_health_immutable_probe");

      await client.query("SELECT set_config('np.role','admin',true)");
      const adminList = await repo.listMetricHealthRules(admin);
      expect(adminList.rules.map((rule) => rule.version)).toEqual([3, 2, 1]);
    });
  },
);
